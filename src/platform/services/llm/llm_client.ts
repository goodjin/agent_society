// @ts-nocheck
import OpenAI from "openai";
import { createNoopModuleLogger } from "../../utils/logger/logger.js";
import { ConcurrencyController } from "./concurrency_controller.js";

/**
 * 最小 LLM 客户端：使用 OpenAI SDK 调用本地 LMStudio 的 OpenAI 兼容接口。
 */
export class LlmClient {
  /**
   * @param {{baseURL:string, model:string, apiKey:string, serviceId?:string, name?:string, maxRetries?:number, maxConcurrentRequests?:number, capabilities?: {input: string[], output: string[]}, retryConfig?: {initialDelayMs?:number, maxDelayMs?:number, backoffStrategy?:'exponential'|'linear'|'fixed'}, logger?: {debug:(m:string,d?:any)=>Promise<void>, info:(m:string,d?:any)=>Promise<void>, warn:(m:string,d?:any)=>Promise<void>, error:(m:string,d?:any)=>Promise<void>}, onRetry?: (event: {agentId: string, attempt: number, maxRetries: number, delayMs: number, errorMessage: string, timestamp: string}) => void}} options
   */
  constructor(options) {
    this.baseURL = options.baseURL;
    this.model = options.model;
    this.apiKey = options.apiKey;
    this.groupId = options.groupId ?? null; // MiniMaxi API 需要 groupId
    this.serviceId = options.serviceId ?? null;
    this.name = options.name ?? null;
    this.maxRetries = options.maxRetries ?? 2; // 优化：减少默认重试次数
    this.maxTokens = options.maxTokens ?? undefined; // 最大生成 token 数，undefined 时使用 API 默认值
    this.capabilities = options.capabilities ?? { input: ["text"], output: ["text"] };
    this.log = options.logger ?? createNoopModuleLogger();
    this.defaultHeaders = options.defaultHeaders ?? null; // 自定义默认请求头（如 Kimi 需要 User-Agent）

    // 优化：智能重试配置
    this.retryConfig = {
      initialDelayMs: options.retryConfig?.initialDelayMs ?? 500, // 优化：减少初始延迟
      maxDelayMs: options.retryConfig?.maxDelayMs ?? 2000, // 优化：设置最大延迟上限
      backoffStrategy: options.retryConfig?.backoffStrategy ?? 'exponential'
    };

    // 重试事件回调
    this._onRetry = options.onRetry ?? null;

    // 故障转移回调
    this._onFallback = options.onFallback ?? null;

    // 重试统计
    this._retryStats = {
      totalRetries: 0,
      retryableErrors: 0,
      nonRetryableErrors: 0,
      byErrorType: new Map()
    };

    // 构建 OpenAI 客户端配置
    const clientConfig = {
      apiKey: this.apiKey,
      baseURL: this.baseURL
    };

    // 添加自定义默认请求头（用于 Kimi 等 API）
    if (this.defaultHeaders && typeof this.defaultHeaders === 'object') {
      clientConfig.defaultHeaders = this.defaultHeaders;
    }

    this._client = new OpenAI(clientConfig);

    // 初始化并发控制器，验证配置
    let maxConcurrentRequests = options.maxConcurrentRequests ?? 10;
    if (typeof maxConcurrentRequests !== 'number' || maxConcurrentRequests <= 0) {
      this.log.warn("无效的maxConcurrentRequests配置，使用默认值10", {
        provided: maxConcurrentRequests,
        using: 10
      });
      maxConcurrentRequests = 10;
    }
    this.concurrencyController = new ConcurrencyController(maxConcurrentRequests, this.log);

    // 速率限制配置（仅用于生成类服务：图像、视频、音频）
    this.maxGenerationsPerHour = options.maxGenerationsPerHour ?? null;
    this._generationTimestamps = []; // 存储生成请求的时间戳

    // 存储活跃的 LLM 请求，用于支持中断功能（向后兼容）
    // Map<agentId, AbortController>
    this._activeRequests = new Map();
  }

  /**
   * 检查速率限制（防止生成请求过多）
   * @returns {void}
   * @throws {Error} 如果超过速率限制
   */
  _checkRateLimit() {
    // 如果没有配置速率限制，跳过检查
    if (this.maxGenerationsPerHour === null || this.maxGenerationsPerHour === undefined) {
      return;
    }

    const now = Date.now();
    const oneHourAgo = now - (60 * 60 * 1000);

    // 过滤出最近一小时内的生成记录
    this._generationTimestamps = this._generationTimestamps.filter(timestamp => timestamp > oneHourAgo);

    // 检查是否超过限制
    if (this._generationTimestamps.length >= this.maxGenerationsPerHour) {
      throw new Error(
        `已超过每小时生成限制 (${this.maxGenerationsPerHour}次/小时)，请稍后再试。` +
        `当前已生成 ${this._generationTimestamps.length} 次。`
      );
    }
  }

  /**
   * 判断错误是否可重试
   * @param {Error} error - 错误对象
   * @returns {boolean} 是否可重试
   */
  _isRetryableError(error) {
    if (!error) return false;

    const errorMessage = error.message || '';
    const errorName = error.name || '';
    const errorStatus = error.status;
    const errorCode = error.code;
    const errorType = error.type;

    // 不可重试的错误类型
    const nonRetryablePatterns = [
      // 认证/授权错误
      'authentication',
      'authorization',
      'invalid api key',
      'invalid token',
      'unauthorized',
      'forbidden',

      // 参数错误
      'invalid model',
      'invalid request',
      'validation error',
      'malformed request',
      'missing required',

      // 配置错误
      'not found',
      'does not exist',

      // 内容错误
      'content filter',
      'content policy',
      'inappropriate',
    ];

    // 检查是否匹配不可重试模式
    const lowerMessage = errorMessage.toLowerCase();
    const lowerName = errorName.toLowerCase();

    for (const pattern of nonRetryablePatterns) {
      if (lowerMessage.includes(pattern) || lowerName.includes(pattern)) {
        return false;
      }
    }

    // MiniMax API 特殊错误处理：错误代码 2013 (invalid chat setting) 可能是临时性问题
    // 例如：消息历史长度、token 数量等达到特定阈值时偶发触发
    const isMinimaxiTemporaryError =
      lowerMessage.includes('2013') ||
      (lowerMessage.includes('invalid chat setting') && lowerMessage.includes('invalid params'));

    if (isMinimaxiTemporaryError) {
      this.log.warn('检测到 MiniMax 临时性错误 (2013)，将进行重试', {
        errorMessage: errorMessage.substring(0, 100)
      });
      return true;
    }

    // HTTP 状态码判断
    if (errorStatus) {
      // 4xx 客户端错误（除了 429 速率限制）不重试
      if (errorStatus >= 400 && errorStatus < 500 && errorStatus !== 429) {
        return false;
      }
      // 5xx 服务器错误可以重试
      if (errorStatus >= 500 && errorStatus < 600) {
        return true;
      }
      // 429 速率限制可以重试
      if (errorStatus === 429) {
        return true;
      }
    }

    // 网络错误可重试
    const retryableNetworkCodes = [
      'ECONNRESET',
      'ECONNREFUSED',
      'ETIMEDOUT',
      'ENOTFOUND',
      'EAI_AGAIN',
      'EHOSTUNREACH',
      'EPIPE',
      'ECONNABORTED'
    ];

    if (errorCode && retryableNetworkCodes.includes(errorCode)) {
      return true;
    }

    // OpenAI SDK 错误类型
    if (errorType) {
      const retryableErrorTypes = ['rate_limit_error', 'server_error'];
      if (retryableErrorTypes.includes(errorType.toLowerCase())) {
        return true;
      }
    }

    // 网络相关的错误消息
    const networkErrorPatterns = [
      'network error',
      'connection reset',
      'connection refused',
      'timeout',
      'timed out',
      'temporary failure',
      'service unavailable',
      'gateway timeout',
      'bad gateway'
    ];

    for (const pattern of networkErrorPatterns) {
      if (lowerMessage.includes(pattern)) {
        return true;
      }
    }

    // 默认不重试（保守策略）
    return false;
  }

  /**
   * 计算重试延迟时间（使用配置的退避策略）
   * @param {number} attempt - 重试次数（从 0 开始）
   * @returns {number} 延迟毫秒数
   */
  _calculateRetryDelay(attempt) {
    const { initialDelayMs, maxDelayMs, backoffStrategy } = this.retryConfig;

    let delayMs;
    switch (backoffStrategy) {
      case 'linear':
        // 线性退避：initialDelay * (attempt + 1)
        delayMs = initialDelayMs * (attempt + 1);
        break;
      case 'fixed':
        // 固定延迟
        delayMs = initialDelayMs;
        break;
      case 'exponential':
      default:
        // 指数退避：initialDelay * 2^attempt
        delayMs = initialDelayMs * Math.pow(2, attempt);
        break;
    }

    // 应用最大延迟上限
    return Math.min(delayMs, maxDelayMs);
  }

  /**
   * 记录重试统计
   * @param {Error} error - 错误对象
   * @param {boolean} isRetryable - 是否可重试
   */
  _recordRetryStats(error, isRetryable) {
    this._retryStats.totalRetries++;

    if (isRetryable) {
      this._retryStats.retryableErrors++;
    } else {
      this._retryStats.nonRetryableErrors++;
    }

    // 按错误类型统计
    const errorType = error.name || 'UnknownError';
    const currentCount = this._retryStats.byErrorType.get(errorType) || 0;
    this._retryStats.byErrorType.set(errorType, currentCount + 1);
  }

  /**
   * 获取重试统计信息
   * @returns {object} 统计信息
   */
  getRetryStats() {
    return {
      totalRetries: this._retryStats.totalRetries,
      retryableErrors: this._retryStats.retryableErrors,
      nonRetryableErrors: this._retryStats.nonRetryableErrors,
      byErrorType: Object.fromEntries(this._retryStats.byErrorType)
    };
  }

  /**
   * 重置重试统计
   */
  resetRetryStats() {
    this._retryStats = {
      totalRetries: 0,
      retryableErrors: 0,
      nonRetryableErrors: 0,
      byErrorType: new Map()
    };
  }

  /**
   * 记录一次生成请求（用于速率限制统计）
   */
  _recordGeneration() {
    // 如果配置了速率限制，记录本次生成
    if (this.maxGenerationsPerHour !== null && this.maxGenerationsPerHour !== undefined) {
      this._generationTimestamps.push(Date.now());
    }
  }

  /**
   * 调用聊天补全（支持工具调用、中断和并发控制）。
   * @param {{messages:any[], tools?:any[], temperature?:number, meta?:any}} input
   * @returns {Promise<any>} message
   */
  async chat(input) {
    const agentId = input?.meta?.agentId ?? null;
    const outputCapabilities = this.capabilities?.output ?? [];

    // 检查服务类型
    const isImageGeneration = outputCapabilities.includes("image");
    const isVideoGeneration = outputCapabilities.includes("video");
    const isAudioGeneration = outputCapabilities.includes("audio");

    if (isVideoGeneration) {
      // 视频生成服务（文生视频或图生视频）
      return this._executeVideoGenerationRequest(input);
    }

    if (isAudioGeneration) {
      // 语音生成服务
      return this._executeAudioGenerationRequest(input);
    }

    if (isImageGeneration) {
      // 图像生成服务（文生图或图生图）
      return this._executeImageGenerationRequest(input);
    }

    // 如果没有agentId，回退到原始行为（向后兼容）
    if (!agentId) {
      return this._executeChatRequestLegacy(input);
    }

    // 使用并发控制器执行请求
    return this.concurrencyController.executeRequest(
      agentId,
      () => this._executeChatRequest(input)
    );
  }

  /**
   * 向后兼容的聊天请求执行（不使用并发控制）
   * @param {{messages:any[], tools?:any[], temperature?:number, meta?:any}} input
   * @returns {Promise<any>} message
   */
  async _executeChatRequestLegacy(input) {
    const agentId = input?.meta?.agentId ?? null;
    const abortController = new AbortController();
    
    // 如果有 agentId，将 AbortController 存入活跃请求映射（向后兼容）
    if (agentId) {
      this._activeRequests.set(agentId, abortController);
    }
    
    try {
      return await this._chatWithRetry(input, this.maxRetries, abortController.signal);
    } finally {
      // 无论成功、失败还是中断，都要清理活跃请求映射
      if (agentId) {
        this._activeRequests.delete(agentId);
      }
    }
  }

  /**
   * 执行聊天请求（通过并发控制器调用）
   * @param {{messages:any[], tools?:any[], temperature?:number, meta?:any}} input
   * @returns {Promise<any>} message
   */
  async _executeChatRequest(input) {
    const agentId = input?.meta?.agentId ?? null;
    const abortController = new AbortController();
    
    // 将 AbortController 存入活跃请求映射以支持中断
    if (agentId) {
      this._activeRequests.set(agentId, abortController);
    }
    
    try {
      return await this._chatWithRetry(input, this.maxRetries, abortController.signal);
    } finally {
      // 清理活跃请求映射
      if (agentId) {
        this._activeRequests.delete(agentId);
      }
    }
  }

  /**
   * 带智能重试的聊天补全调用。
   * @param {{messages:any[], tools?:any[], temperature?:number, meta?:any}} input
   * @param {number} maxRetries 最大重试次数
   * @param {AbortSignal} [signal] 中断信号
   * @returns {Promise<any>} message
   */
  async _chatWithRetry(input, maxRetries, signal) {
    const meta = input?.meta ?? null;
    const currentMessage = Array.isArray(input?.messages) && input.messages.length > 0 ? input.messages[input.messages.length - 1] : null;

    // MiniMax API 消息优化：处理消息历史，减少 2013 错误概率
    let optimizedMessages = input.messages;
    if (this.groupId && Array.isArray(input.messages) && input.messages.length > 20) {
      // MiniMax API 对长消息历史较敏感，当消息超过 20 条时进行优化
      // 必须保持 tool_calls 和对应的 tool 消息成对出现，避免 2013 错误

      // 第一步：收集所有 tool_call_id 和它们在消息中的位置
      const toolCallIdToIndex = new Map(); // tool_call_id -> 消息索引
      const toolCallIdToToolIndex = new Map(); // tool_call_id -> tool 消息索引

      for (let i = 0; i < input.messages.length; i++) {
        const msg = input.messages[i];
        if (msg.role === 'assistant' && msg.tool_calls) {
          for (const tc of msg.tool_calls) {
            toolCallIdToIndex.set(tc.id, i);
          }
        }
        if (msg.role === 'tool' && msg.tool_call_id) {
          toolCallIdToToolIndex.set(msg.tool_call_id, i);
        }
      }

      // 第二步：收集需要保留的消息索引
      const indicesToKeep = new Set();

      // 保留所有系统消息
      for (let i = 0; i < input.messages.length; i++) {
        if (input.messages[i].role === 'system') {
          indicesToKeep.add(i);
        }
      }

      // 保留最近 15 条消息的索引
      const recentStartIndex = input.messages.length - 15;
      for (let i = recentStartIndex; i < input.messages.length; i++) {
        indicesToKeep.add(i);
      }

      // 关键修复：对于最近 15 条消息中的每个 tool 消息，确保其对应的 tool_calls 消息也被保留
      for (let i = recentStartIndex; i < input.messages.length; i++) {
        const msg = input.messages[i];
        if (msg.role === 'tool' && msg.tool_call_id) {
          const toolCallIndex = toolCallIdToIndex.get(msg.tool_call_id);
          if (toolCallIndex !== undefined) {
            indicesToKeep.add(toolCallIndex);
          }
        }
      }

      // 关键修复：对于最近 15 条消息中的每个 tool_calls 消息，确保其对应的 tool 消息也被保留
      for (let i = recentStartIndex; i < input.messages.length; i++) {
        const msg = input.messages[i];
        if (msg.role === 'assistant' && msg.tool_calls) {
          for (const tc of msg.tool_calls) {
            const toolIndex = toolCallIdToToolIndex.get(tc.id);
            if (toolIndex !== undefined) {
              indicesToKeep.add(toolIndex);
            }
          }
        }
      }

      // 按原始顺序构建优化后的消息列表
      optimizedMessages = [];
      for (let i = 0; i < input.messages.length; i++) {
        if (indicesToKeep.has(i)) {
          optimizedMessages.push(input.messages[i]);
        }
      }

      // 验证：确保优化后的消息中 tool_calls 和 tool 仍然是配对的
      const validationErrors = [];
      const preservedToolCallIds = new Set();
      const preservedToolMessageIds = new Set();

      for (let i = 0; i < optimizedMessages.length; i++) {
        const msg = optimizedMessages[i];
        if (msg.role === 'assistant' && msg.tool_calls) {
          for (const tc of msg.tool_calls) {
            preservedToolCallIds.add(tc.id);
          }
        }
        if (msg.role === 'tool' && msg.tool_call_id) {
          preservedToolMessageIds.add(msg.tool_call_id);
        }
      }

      // 检查每个 tool 消息是否有对应的 tool_calls
      for (const toolCallId of preservedToolMessageIds) {
        if (!preservedToolCallIds.has(toolCallId)) {
          validationErrors.push(`tool 消息缺少对应的 tool_calls: ${toolCallId}`);
        }
      }

      // 检查每个 tool_calls 是否有对应的 tool 消息（如果有的话）
      for (const toolCallId of preservedToolCallIds) {
        const hasToolMessage = preservedToolMessageIds.has(toolCallId) ||
                               !toolCallIdToToolIndex.has(toolCallId);
        if (!hasToolMessage) {
          // tool_calls 可能还没有 tool 响应，这是正常的
          // 但如果原始消息中有 tool 响应却被删除了，这就是问题
          if (toolCallIdToToolIndex.has(toolCallId)) {
            validationErrors.push(`tool_calls 消息缺少对应的 tool 响应: ${toolCallId}`);
          }
        }
      }

      if (optimizedMessages.length !== input.messages.length) {
        await this.log.warn('MiniMax 消息历史已优化', {
          originalCount: input.messages.length,
          optimizedCount: optimizedMessages.length,
          toolCallsPreserved: preservedToolCallIds.size,
          validationErrors: validationErrors.length > 0 ? validationErrors : undefined,
          meta
        });
      }

      // 如果验证失败，使用原始消息
      if (validationErrors.length > 0) {
        await this.log.error('MiniMax 消息优化验证失败，使用原始消息', {
          errors: validationErrors,
          meta
        });
        optimizedMessages = input.messages;
      }
    }

    const payload = {
      model: this.model,
      messages: optimizedMessages,
      temperature: typeof input.temperature === "number" ? input.temperature : 0.2
    };

    // 只有在有工具时才添加 tools 相关参数
    if (input.tools && input.tools.length > 0) {
      payload.tools = input.tools;
      payload.tool_choice = "auto";
    }

    // 添加额外参数
    if (this.groupId) {
      // MiniMaxi API 需要 group_id，使用 max_tokens 而非 max_new_tokens
      payload.max_tokens = this.maxTokens;
      payload.extra_body = {
        "group_id": this.groupId
      };
      await this.log.debug("MiniMaxi groupId 已添加", {
        groupId: this.groupId,
        model: this.model
      });
    } else {
      // GLM 等其他模型的 thinking 参数和 max_new_tokens
      payload.max_new_tokens = this.maxTokens;
      payload.extra_body = {
        "thinking": {"type": "enabled"}
      };
    }
    // 详细记录请求内容
    await this.log.info("LLM 请求", {
      service: {
        serviceId: this.serviceId,
        name: this.name,
        model: this.model,
        baseURL: this.baseURL
      },
      meta,
      request: {
        model: payload.model,
        temperature: payload.temperature,
        max_tokens: payload.max_tokens,
        max_new_tokens: payload.max_new_tokens,
        tool_choice: payload.tool_choice,
        hasGroupId: !!this.groupId,
        extra_body: payload.extra_body,
        messages_count: input.messages?.length,
        current_message: currentMessage
      },
      tools: Array.isArray(payload.tools) ? {
        count: payload.tools.length,
        tool_names: payload.tools.map((t) => t?.function?.name).filter(Boolean)
      } : { count: 0, tool_names: [] }
    });

    // 使用 debug 级别记录完整的消息内容（避免日志过长）
    await this.log.debug("LLM 请求 - 完整消息", {
      meta,
      messages: optimizedMessages,
      tools: payload.tools
    });

    // 调试：分析消息中的 tool_call/tool 配对关系（用于排查 2013 错误）
    if (this.groupId && Array.isArray(optimizedMessages)) {
      const toolCallAnalysis = {
        totalMessages: optimizedMessages.length,
        toolCallsMessages: 0,
        toolMessages: 0,
        pairs: [],
        unpairedToolCalls: [],
        unpairedToolResponses: []
      };

      const toolCallIds = new Set();

      for (let i = 0; i < optimizedMessages.length; i++) {
        const msg = optimizedMessages[i];
        if (msg.role === 'assistant' && msg.tool_calls) {
          toolCallAnalysis.toolCallsMessages++;
          for (const tc of msg.tool_calls) {
            toolCallIds.add(tc.id);
            toolCallAnalysis.pairs.push({
              type: 'tool_call',
              id: tc.id,
              function: tc.function?.name,
              index: i
            });
          }
        } else if (msg.role === 'tool' && msg.tool_call_id) {
          toolCallAnalysis.toolMessages++;
          const hasCall = toolCallIds.has(msg.tool_call_id);
          if (!hasCall) {
            toolCallAnalysis.unpairedToolResponses.push({
              tool_call_id: msg.tool_call_id,
              index: i
            });
          }
          toolCallAnalysis.pairs.push({
            type: 'tool_response',
            id: msg.tool_call_id,
            has_call: hasCall,
            index: i
          });
        }
      }

      // 检查是否有未配对的 tool_calls（没有 tool 响应）
      const respondedToolCallIds = new Set();
      for (let i = 0; i < optimizedMessages.length; i++) {
        const msg = optimizedMessages[i];
        if (msg.role === 'tool' && msg.tool_call_id) {
          respondedToolCallIds.add(msg.tool_call_id);
        }
      }

      for (let i = 0; i < optimizedMessages.length; i++) {
        const msg = optimizedMessages[i];
        if (msg.role === 'assistant' && msg.tool_calls) {
          for (const tc of msg.tool_calls) {
            if (!respondedToolCallIds.has(tc.id)) {
              toolCallAnalysis.unpairedToolCalls.push({
                id: tc.id,
                function: tc.function?.name,
                index: i
              });
            }
          }
        }
      }

      await this.log.debug("MiniMax 消息 tool_call/tool 配对分析", {
        analysis: toolCallAnalysis,
        hasUnpaired: toolCallAnalysis.unpairedToolCalls.length > 0 ||
                      toolCallAnalysis.unpairedToolResponses.length > 0,
        meta
      });
    }

    let lastError = null;
    for (let attempt = 0; attempt < maxRetries; attempt++) {
      // 检查是否已被中断
      if (signal?.aborted) {
        const abortError = new Error("LLM 请求已被中断");
        abortError.name = "AbortError";
        void this.log.info("LLM 请求在开始前已被中断", { meta, attempt: attempt + 1 });
        throw abortError;
      }

      // 调试：记录 defaultHeaders（用于 Kimi User-Agent 验证）
      if (this.defaultHeaders && Object.keys(this.defaultHeaders).length > 0) {
        await this.log.debug("LLM 请求使用自定义请求头", {
          headers: this.defaultHeaders,
          serviceId: this.serviceId,
          meta
        });
      }

      const startTime = Date.now();
      try {
        // 将 signal 传递给 OpenAI SDK
        const resp = await this._client.chat.completions.create(payload, { signal });
        const latencyMs = Date.now() - startTime;
        const msg = resp.choices?.[0]?.message ?? null;

        // 提取token使用信息
        const usage = resp.usage ?? {};
        const promptTokens = usage.prompt_tokens ?? undefined;
        const completionTokens = usage.completion_tokens ?? undefined;
        const totalTokens = usage.total_tokens ?? undefined;

        // 详细记录响应内容
        await this.log.info("LLM 响应", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            model: this.model
          },
          meta,
          response: {
            latency_ms: latencyMs,
            finish_reason: resp.choices?.[0]?.finish_reason ?? null,
            has_content: typeof msg?.content === "string" && msg.content.length > 0,
            content_preview: typeof msg?.content === "string" ? msg.content.substring(0, 200) + (msg.content.length > 200 ? "..." : "") : null,
            has_tool_calls: Array.isArray(msg?.tool_calls) && msg.tool_calls.length > 0,
            tool_calls_count: msg?.tool_calls?.length ?? 0,
            tool_call_names: msg?.tool_calls?.map(tc => tc?.function?.name).filter(Boolean) ?? [],
            usage: {
              prompt_tokens: promptTokens,
              completion_tokens: completionTokens,
              total_tokens: totalTokens
            }
          }
        });

        // 使用 debug 级别记录完整响应
        await this.log.debug("LLM 响应 - 完整内容", {
          meta,
          full_message: msg,
          full_response: resp
        });

        // 记录LLM调用指标
        await this.log.logLlmMetrics({
          latencyMs,
          promptTokens,
          completionTokens,
          totalTokens,
          success: true,
          model: this.model
        }, meta);

        // 将 token 使用信息附加到消息对象上，供调用者使用
        if (msg) {
          msg._usage = {
            promptTokens: promptTokens ?? 0,
            completionTokens: completionTokens ?? 0,
            totalTokens: totalTokens ?? 0
          };
        }

        return msg;
      } catch (err) {
        const latencyMs = Date.now() - startTime;
        lastError = err;
        const text = err && typeof err.message === "string" ? err.message : String(err ?? "unknown error");
        const errorType = err?.name ?? "UnknownError";

        // 如果是中断错误，直接抛出，不重试
        if (errorType === "AbortError" || signal?.aborted) {
          void this.log.info("LLM 请求已被中断", {
            meta,
            attempt: attempt + 1,
            latencyMs,
            errorMessage: text
          });
          const abortError = new Error("LLM 请求已被中断");
          abortError.name = "AbortError";
          throw abortError;
        }

        // 优化：判断是否可重试
        const isRetryable = this._isRetryableError(err);

        // 记录重试统计
        this._recordRetryStats(err, isRetryable);

        // 记录失败的LLM调用指标
        await this.log.logLlmMetrics({
          latencyMs,
          success: false,
          model: this.model,
          errorType,
          errorMessage: text,
          isRetryable
        }, meta);

        // 触发重试/失败事件（用于前端显示）
        // 注意：attempt 从 0 开始，所以 attempt + 1 表示当前是第几次尝试
        if (this._onRetry && meta?.agentId) {
          const isLastAttempt = attempt >= maxRetries - 1;
          const delayMs = isLastAttempt || !isRetryable ? 0 : this._calculateRetryDelay(attempt);
          try {
            this._onRetry({
              agentId: meta.agentId,
              attempt: attempt + 1,
              maxRetries,
              delayMs,
              errorMessage: text,
              isFinalFailure: isLastAttempt || !isRetryable,
              isRetryable,
              timestamp: new Date().toISOString()
            });
          } catch (retryErr) {
            void this.log.warn("触发重试事件失败", { error: retryErr?.message ?? String(retryErr) });
          }
        }

        // 优化：不可重试的错误立即失败
        if (!isRetryable) {
          // 对于 MiniMax 2013 错误，记录额外诊断信息
          const isMinimaxiError = text.includes('2013') || text.includes('invalid chat setting');
          const errorContext = {
            service: {
              serviceId: this.serviceId,
              name: this.name,
              baseURL: this.baseURL,
              model: this.model
            },
            meta,
            request_context: {
              model: payload.model,
              temperature: payload.temperature,
              messages_count: optimizedMessages.length,
              has_tools: Array.isArray(payload.tools) && payload.tools.length > 0,
              tool_count: payload.tools?.length ?? 0
            },
            error: {
              message: text,
              type: errorType,
              attempt: attempt + 1,
              stack: err?.stack ?? null
            }
          };

          if (isMinimaxiError) {
            errorContext.messageHistory = {
              messageCount: optimizedMessages.length,
              originalMessageCount: input.messages.length,
              hasSystemMessage: optimizedMessages.some(m => m.role === 'system'),
              hasGroupId: !!this.groupId,
              conversationLength: meta?.conversationLength,
              round: meta?.round
            };
          }

          void this.log.error("LLM 请求失败（不可重试错误）", errorContext);
          throw err;
        }

        // 如果是最后一次尝试，不再重试
        if (attempt >= maxRetries - 1) {
          void this.log.error("LLM 请求失败（已达最大重试次数）", {
            service: {
              serviceId: this.serviceId,
              name: this.name,
              baseURL: this.baseURL,
              model: this.model
            },
            meta,
            request_context: {
              model: payload.model,
              temperature: payload.temperature,
              messages_count: optimizedMessages.length,
              has_tools: Array.isArray(payload.tools) && payload.tools.length > 0,
              tool_count: payload.tools?.length ?? 0
            },
            error: {
              message: text,
              type: errorType,
              attempt: attempt + 1,
              maxRetries,
              stack: err?.stack ?? null
            }
          });
          throw err;
        }

        // 优化：使用智能退避策略计算延迟
        const delayMs = this._calculateRetryDelay(attempt);
        void this.log.warn("LLM 调用失败，重试中", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            model: this.model
          },
          meta,
          error: {
            message: text,
            type: errorType,
            attempt: attempt + 1,
            maxRetries,
            delayMs,
            backoffStrategy: this.retryConfig.backoffStrategy,
            stack: err?.stack ?? null
          }
        });

        await this._sleep(delayMs, signal);
      }
    }

    // 理论上不会到达这里，但为了类型安全
    throw lastError;
  }

  /**
   * 执行图像生成请求（支持多种图像生成 API）。
   * @param {{messages:any[], tools?:any[], temperature?:number, meta?:any}} input
   * @returns {Promise<any>} message
   */
  async _executeImageGenerationRequest(input) {
    // 检查速率限制
    this._checkRateLimit();

    const meta = input?.meta ?? null;
    const currentMessage = Array.isArray(input?.messages) && input.messages.length > 0 ? input.messages[input.messages.length - 1] : null;

    // 从消息中提取 prompt（图像生成描述）
    let prompt = "";
    if (currentMessage && typeof currentMessage.content === "string") {
      prompt = currentMessage.content;
    } else if (currentMessage && Array.isArray(currentMessage.content)) {
      // 如果是复杂内容格式，尝试提取文本
      const textParts = currentMessage.content.filter(part => part.type === "text");
      prompt = textParts.map(part => part.text).join("\n");
    }

    if (!prompt || prompt.length === 0) {
      throw new Error("图像生成请求缺少 prompt");
    }

    await this.log.info("LLM 图像生成请求", {
      service: {
        serviceId: this.serviceId,
        name: this.name,
        model: this.model
      },
      meta,
      request: {
        prompt_length: prompt.length,
        prompt_preview: prompt.substring(0, 200) + (prompt.length > 200 ? "..." : ""),
        api_type: this.model.startsWith("cogview") ? "zhipu" : this.model.startsWith("image-") ? "minimax" : "generic"
      }
    });

    let lastError = null;
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const startTime = Date.now();
      try {
        // 判断使用哪种API格式
        const isZhipuAPI = this.model.startsWith("cogview");
        const isMiniMaxAPI = this.model.startsWith("image-");

        let imageUrl;
        let responseResult;

        if (isZhipuAPI) {
          // 智谱 AI CogView API
          imageUrl = await this._callZhipuImageAPI(prompt);
        } else if (isMiniMaxAPI) {
          // MiniMax 图像生成 API
          imageUrl = await this._callMiniMaxImageAPI(prompt);
        } else {
          // 通用格式（兼容 OpenAI 格式）
          imageUrl = await this._callGenericImageAPI(prompt);
        }

        const latencyMs = Date.now() - startTime;

        // 记录本次生成（用于速率限制统计）
        this._recordGeneration();

        await this.log.info("LLM 图像生成成功", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            model: this.model
          },
          meta,
          response: {
            image_url: imageUrl,
            latency_ms: latencyMs
          }
        });

        // 返回一个类似聊天消息的格式，包含工具调用以返回图像
        const msg = {
          role: "assistant",
          content: `图像已生成：${imageUrl}`,
          tool_calls: [{
            id: `call_${Date.now()}`,
            type: "function",
            function: {
              name: "put_artifact",
              arguments: JSON.stringify({
                name: "生成的图像",
                type: "image/jpeg",
                content: "",
                meta: {
                  url: imageUrl
                }
              })
            }
          }]
        };

        return msg;

      } catch (err) {
        const latencyMs = Date.now() - startTime;
        lastError = err;
        const text = err && typeof err.message === "string" ? err.message : String(err ?? "unknown error");
        const errorType = err?.name ?? "UnknownError";

        await this.log.error("LLM 图像生成失败", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            baseURL: this.baseURL,
            model: this.model
          },
          meta,
          request: {
            prompt_length: prompt.length
          },
          error: {
            message: text,
            type: errorType,
            attempt: attempt + 1,
            maxRetries: this.maxRetries,
            latency_ms: latencyMs,
            stack: err?.stack ?? null
          }
        });

        // 如果是最后一次尝试，不再重试
        if (attempt >= this.maxRetries - 1) {
          throw err;
        }

        // 计算指数退避延迟
        const delayMs = Math.pow(2, attempt) * 1000;
        void this.log.warn("LLM 图像生成失败，重试中", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            model: this.model
          },
          meta,
          error: {
            message: text,
            type: errorType,
            attempt: attempt + 1,
            maxRetries: this.maxRetries,
            delay_ms: delayMs
          }
        });

        await this._sleep(delayMs, null);
      }
    }

    // 理论上不会到达这里
    throw lastError;
  }

  /**
   * 调用智谱 AI CogView 图像生成 API
   * @param {string} prompt - 图像描述
   * @returns {Promise<string>} 图像 URL
   */
  async _callZhipuImageAPI(prompt) {
    const response = await fetch(this.baseURL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.model,
        prompt: prompt,
        size: "1024x1024"
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const result = await response.json();

    // 智谱 AI 格式: { created: number, data: [{ url: string }] }
    const imageData = result.data?.[0];
    if (!imageData?.url) {
      throw new Error("智谱 AI API 未返回图像 URL");
    }

    return imageData.url;
  }

  /**
   * 调用 MiniMax 图像生成 API
   * @param {string} prompt - 图像描述
   * @returns {Promise<string>} 图像 URL
   */
  async _callMiniMaxImageAPI(prompt) {
    const response = await fetch(this.baseURL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.model,
        prompt: prompt,
        response_format: "url",
        n: 1,
        prompt_optimizer: true
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const result = await response.json();

    // MiniMax 格式: { base_resp: { status_code, status_msg }, data: { image_urls: string[] }, metadata: {...} }
    if (result.base_resp?.status_code !== 0) {
      throw new Error(`API Error: ${result.base_resp?.status_msg ?? "未知错误"}`);
    }

    const imageUrls = result.data?.image_urls ?? [];
    if (imageUrls.length === 0) {
      throw new Error("MiniMax API 未返回图像 URL");
    }

    return imageUrls[0];
  }

  /**
   * 调用通用图像生成 API（兼容 OpenAI 格式）
   * @param {string} prompt - 图像描述
   * @returns {Promise<string>} 图像 URL
   */
  async _callGenericImageAPI(prompt) {
    const response = await fetch(this.baseURL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.model,
        prompt: prompt,
        n: 1,
        size: "1024x1024"
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const result = await response.json();

    // OpenAI 格式: { data: [{ url: string }] }
    const imageData = result.data?.[0];
    if (!imageData?.url) {
      throw new Error("API 未返回图像 URL");
    }

    return imageData.url;
  }

  /**
   * 执行视频生成请求
   * @param {{messages:any[], tools?:any[], temperature?:number, meta?:any}} input
   * @returns {Promise<any>} message
   */
  async _executeVideoGenerationRequest(input) {
    // 检查速率限制
    this._checkRateLimit();

    const meta = input?.meta ?? null;
    const currentMessage = Array.isArray(input?.messages) && input.messages.length > 0 ? input.messages[input.messages.length - 1] : null;

    // 从消息中提取 prompt
    let prompt = "";
    let imageUrl = null;

    if (currentMessage && typeof currentMessage.content === "string") {
      prompt = currentMessage.content;
    } else if (currentMessage && Array.isArray(currentMessage.content)) {
      const textParts = currentMessage.content.filter(part => part.type === "text");
      prompt = textParts.map(part => part.text).join("\n");

      // 尝试提取图片URL（用于图生视频）
      const imageParts = currentMessage.content.filter(part => part.type === "image_url");
      if (imageParts.length > 0) {
        imageUrl = imageParts[0].image_url;
      }
    }

    if (!prompt || prompt.length === 0) {
      throw new Error("视频生成请求缺少 prompt");
    }

    await this.log.info("LLM 视频生成请求", {
      service: {
        serviceId: this.serviceId,
        name: this.name,
        model: this.model
      },
      meta,
      request: {
        prompt_length: prompt.length,
        prompt_preview: prompt.substring(0, 200) + (prompt.length > 200 ? "..." : ""),
        has_reference_image: !!imageUrl,
        api_type: "zhipu"
      }
    });

    let lastError = null;
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const startTime = Date.now();
      try {
        // 判断是智谱还是MiniMax
        const isZhipuAPI = this.model.startsWith("cogview");

        let videoUrl;
        if (isZhipuAPI) {
          // 智谱视频生成API（简化版本，直接返回）
          videoUrl = await this._callZhipuVideoAPI(prompt, imageUrl);
        } else {
          throw new Error("暂不支持此视频生成模型");
        }

        const latencyMs = Date.now() - startTime;

        // 记录本次生成（用于速率限制统计）
        this._recordGeneration();

        await this.log.info("LLM 视频生成成功", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            model: this.model
          },
          meta,
          response: {
            video_url: videoUrl,
            latency_ms: latencyMs
          }
        });

        // 返回工具调用格式
        const msg = {
          role: "assistant",
          content: `视频已生成：${videoUrl}`,
          tool_calls: [{
            id: `call_${Date.now()}`,
            type: "function",
            function: {
              name: "put_artifact",
              arguments: JSON.stringify({
                name: "生成的视频",
                type: "video/mp4",
                content: "",
                meta: {
                  url: videoUrl
                }
              })
            }
          }]
        };

        return msg;

      } catch (err) {
        const latencyMs = Date.now() - startTime;
        lastError = err;
        const text = err && typeof err.message === "string" ? err.message : String(err ?? "unknown error");
        const errorType = err?.name ?? "UnknownError";

        await this.log.error("LLM 视频生成失败", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            baseURL: this.baseURL,
            model: this.model
          },
          meta,
          request: {
            prompt_length: prompt.length,
            has_reference_image: !!imageUrl
          },
          error: {
            message: text,
            type: errorType,
            attempt: attempt + 1,
            maxRetries: this.maxRetries,
            latency_ms: latencyMs,
            stack: err?.stack ?? null
          }
        });

        if (attempt >= this.maxRetries - 1) {
          throw err;
        }

        const delayMs = Math.pow(2, attempt) * 1000;
        await this._sleep(delayMs, null);
      }
    }

    throw lastError;
  }

  /**
   * 执行语音生成请求
   * @param {{messages:any[], tools?:any[], temperature?:number, meta?:any}} input
   * @returns {Promise<any>} message
   */
  async _executeAudioGenerationRequest(input) {
    // 检查速率限制
    this._checkRateLimit();

    const meta = input?.meta ?? null;
    const currentMessage = Array.isArray(input?.messages) && input.messages.length > 0 ? input.messages[input.messages.length - 1] : null;

    // 从消息中提取文本
    let text = "";
    if (currentMessage && typeof currentMessage.content === "string") {
      text = currentMessage.content;
    } else if (currentMessage && Array.isArray(currentMessage.content)) {
      const textParts = currentMessage.content.filter(part => part.type === "text");
      text = textParts.map(part => part.text).join("\n");
    }

    if (!text || text.length === 0) {
      throw new Error("语音生成请求缺少文本内容");
    }

    await this.log.info("LLM 语音生成请求", {
      service: {
        serviceId: this.serviceId,
        name: this.name,
        model: this.model
      },
      meta,
      request: {
        text_length: text.length,
        text_preview: text.substring(0, 200) + (text.length > 200 ? "..." : ""),
        api_type: "minimax"
      }
    });

    let lastError = null;
    for (let attempt = 0; attempt < this.maxRetries; attempt++) {
      const startTime = Date.now();
      try {
        const audioUrl = await this._callMiniMaxTTS(text);

        const latencyMs = Date.now() - startTime;

        // 记录本次生成（用于速率限制统计）
        this._recordGeneration();

        await this.log.info("LLM 语音生成成功", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            model: this.model
          },
          meta,
          response: {
            audio_url: audioUrl,
            latency_ms: latencyMs
          }
        });

        // 返回工具调用格式
        const msg = {
          role: "assistant",
          content: `语音已生成：${audioUrl}`,
          tool_calls: [{
            id: `call_${Date.now()}`,
            type: "function",
            function: {
              name: "put_artifact",
              arguments: JSON.stringify({
                name: "生成的语音",
                type: "audio/mpeg",
                content: "",
                meta: {
                  url: audioUrl
                }
              })
            }
          }]
        };

        return msg;

      } catch (err) {
        const latencyMs = Date.now() - startTime;
        lastError = err;
        const text = err && typeof err.message === "string" ? err.message : String(err ?? "unknown error");
        const errorType = err?.name ?? "UnknownError";

        await this.log.error("LLM 语音生成失败", {
          service: {
            serviceId: this.serviceId,
            name: this.name,
            baseURL: this.baseURL,
            model: this.model
          },
          meta,
          request: {
            text_length: text.length
          },
          error: {
            message: text,
            type: errorType,
            attempt: attempt + 1,
            maxRetries: this.maxRetries,
            latency_ms: latencyMs,
            stack: err?.stack ?? null
          }
        });

        if (attempt >= this.maxRetries - 1) {
          throw err;
        }

        const delayMs = Math.pow(2, attempt) * 1000;
        await this._sleep(delayMs, null);
      }
    }

    throw lastError;
  }

  /**
   * 调用智谱AI视频生成API
   * @param {string} prompt - 视频描述
   * @param {string|null} imageUrl - 参考图片URL（图生视频时使用）
   * @returns {Promise<string>} 视频URL
   */
  async _callZhipuVideoAPI(prompt, imageUrl = null) {
    const requestBody = {
      model: this.model,
      prompt: prompt
    };

    // 如果有参考图片，添加到请求中
    if (imageUrl) {
      requestBody.image_url = imageUrl;
    }

    const response = await fetch(this.baseURL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify(requestBody)
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const result = await response.json();

    // 智谱视频API返回格式：{ data: [{ url: string }] }
    const videoData = result.data?.[0];
    if (!videoData?.url) {
      throw new Error("智谱视频 API 未返回视频 URL");
    }

    return videoData.url;
  }

  /**
   * 调用MiniMax语音合成API
   * @param {string} text - 要合成的文本
   * @returns {Promise<string>} 音频URL
   */
  async _callMiniMaxTTS(text) {
    const response = await fetch(this.baseURL, {
      method: "POST",
      headers: {
        "Authorization": `Bearer ${this.apiKey}`,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: this.model,
        text: text,
        speed: 1.0,
        vol: 1.0,
        pitch: 0,
        audio_format: "mp3"
      })
    });

    if (!response.ok) {
      const errorText = await response.text();
      throw new Error(`HTTP ${response.status}: ${errorText}`);
    }

    const result = await response.json();

    // MiniMax TTS API返回格式：{ base_resp: { status_code, status_msg }, audio_url: string }
    if (result.base_resp?.status_code !== 0) {
      throw new Error(`API Error: ${result.base_resp?.status_msg ?? "未知错误"}`);
    }

    if (!result.audio_url) {
      throw new Error("MiniMax TTS API 未返回音频 URL");
    }

    return result.audio_url;
  }

  /**
   * 延迟指定毫秒数，支持中断信号。
   * @param {number} ms
   * @param {AbortSignal} [signal] 中断信号
   * @returns {Promise<void>}
   */
  async _sleep(ms, signal) {
    return new Promise((resolve, reject) => {
      const timeoutId = setTimeout(resolve, ms);
      
      if (signal) {
        if (signal.aborted) {
          clearTimeout(timeoutId);
          const error = new Error("Sleep interrupted");
          error.name = "AbortError";
          reject(error);
          return;
        }
        
        const abortHandler = () => {
          clearTimeout(timeoutId);
          const error = new Error("Sleep interrupted");
          error.name = "AbortError";
          reject(error);
        };
        
        signal.addEventListener("abort", abortHandler, { once: true });
      }
    });
  }

  /**
   * 中断指定智能体的 LLM 调用。
   * @param {string} agentId - 智能体 ID
   * @returns {boolean} 是否成功中断（true 表示有活跃请求被中断，false 表示没有活跃请求）
   */
  abort(agentId) {
    let cancelled = false;
    
    // 首先检查传统的活跃请求映射（向后兼容）
    const controller = this._activeRequests.get(agentId);
    if (controller) {
      controller.abort();
      this._activeRequests.delete(agentId);
      cancelled = true;
    }
    
    // 然后检查并发控制器中的请求（活跃请求或队列中的请求）
    if (this.concurrencyController.hasRequest(agentId)) {
      // 同步中止 AbortController
      const activeRequest = this.concurrencyController.activeRequests.get(agentId);
      if (activeRequest && activeRequest.abortController) {
        activeRequest.abortController.abort();
      }
      
      // 异步取消，但不等待结果
      this.concurrencyController.cancelRequest(agentId).catch(() => {
        // 忽略错误
      });
      cancelled = true;
    }
    
    return cancelled;
  }

  /**
   * 检查指定智能体是否有活跃的 LLM 调用。
   * @param {string} agentId - 智能体 ID
   * @returns {boolean} 是否有活跃请求
   */
  hasActiveRequest(agentId) {
    // 检查并发控制器中的活跃请求
    const hasActiveInController = this.concurrencyController.hasActiveRequest(agentId);
    
    // 检查传统的活跃请求映射（向后兼容）
    const hasActiveInLegacy = this._activeRequests.has(agentId);
    
    return hasActiveInController || hasActiveInLegacy;
  }

  /**
   * 更新最大并发请求数
   * @param {number} maxConcurrentRequests - 新的最大并发请求数
   */
  async updateMaxConcurrentRequests(maxConcurrentRequests) {
    await this.concurrencyController.updateMaxConcurrentRequests(maxConcurrentRequests);
  }

  /**
   * 获取并发控制统计信息
   * @returns {object} 统计信息
   */
  getConcurrencyStats() {
    return this.concurrencyController.getStats();
  }
}
