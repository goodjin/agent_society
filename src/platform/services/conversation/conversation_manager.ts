// @ts-nocheck
import { mkdir, readFile, writeFile, readdir, unlink } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';

/**
 * 会话上下文管理器
 * 负责管理智能体的会话上下文，包括压缩历史消息和检查上下文长度。
 * 支持基于 token 的上下文长度限制。
 * 支持对话历史持久化到磁盘。
 */
export class ConversationManager {
  /**
   * @param {{maxContextMessages?:number, conversations?:Map, contextLimit?:{maxTokens:number, warningThreshold:number, criticalThreshold:number, hardLimitThreshold:number}, promptTemplates?:{contextStatus?:string, contextExceeded?:string, contextCritical?:string, contextWarning?:string}, conversationsDir?:string, logger?:object, autoCompressionManager?:object}} options
   */
  constructor(options = {}) {
    this.maxContextMessages = options.maxContextMessages ?? 50;
    this.conversations = options.conversations ?? new Map();
    this._turns = options.turns ?? new Map();
    this._contextRecords = options.contextRecords ?? new Map();
    this._compressionSummaries = options.compressionSummaries ?? new Map();
    this._conversationsDir = options.conversationsDir ?? null;
    this._logger = options.logger ?? null;
    this._pendingSaves = new Map(); // 防抖保存

    // 自动压缩管理器（可选）
    this._autoCompressionManager = options.autoCompressionManager ?? null;

    // 上下文 token 限制配置
    this.contextLimit = options.contextLimit ?? {
      maxTokens: 128000,
      warningThreshold: 0.7,
      criticalThreshold: 0.9,
      hardLimitThreshold: 0.95,
    };

    // 提示词模板（由外部加载后注入）
    this.promptTemplates = options.promptTemplates ?? {
      contextStatus:
        '【上下文状态】已使用 {{USED_TOKENS}}/{{MAX_TOKENS}} tokens ({{USAGE_PERCENT}}%)',
      contextExceeded:
        '⚠️ 严重警告：上下文已超过硬性限制({{HARD_LIMIT_THRESHOLD}}%)！必须立即采取行动：\n  1. 调用 compress_context 压缩历史\n  2. 或向上级请求拆分业务\n  3. 或创建子角色分担工作\n  继续请求将导致调用失败！',
      contextCritical:
        '⚠️ 警告：上下文接近硬性限制({{CRITICAL_THRESHOLD}}%)，建议立即：\n  1. 调用 compress_context 压缩历史\n  2. 考虑拆分角色或请求上级拆分业务',
      contextWarning: '提示：上下文使用率较高({{WARNING_THRESHOLD}}%)，请注意管理上下文长度。',
    };

    // 每个智能体的 token 使用统计（基于 LLM 返回的实际值）
    this._tokenUsage = new Map();
    // 渐进式加载配置
    this.progressiveLoadConfig = options.progressiveLoad ?? {
      enabled: false, // 是否启用渐进式加载（默认关闭以保持向后兼容）
      batchSize: 50, // 每次加载的消息数量
      maxHistoryMessages: 500, // 最多加载的历史消息总数（0 表示无限制）
      direction: 'older', // 默认加载方向：'older' 加载更早的消息，'newer' 加载更晚的消息
    };

    // 渐进式加载元数据（记录每个智能体的加载状态）
    this._progressiveLoadMetadata = new Map();

    // 用户通知配置
    this.userNotificationConfig = options.userNotification ?? {
      enabled: true, // 是否启用用户通知
      throttleMs: 60000, // 同类通知的最小间隔（毫秒，默认 1 分钟）
      methods: ['log'], // 通知方式：'log'（日志）、'callback'（回调）
      callback: null, // 回调函数：function(agentId, type, message) {}
    };

    // 通知去重和限流记录
    this._notificationHistory = new Map(); // agentId:type -> { lastTime: timestamp, count: number }

    // 通知消息模板
    this.notificationTemplates = options.notificationTemplates ?? {
      contextExceeded:
        '【严重警告】上下文已超过硬性限制({{USAGE_PERCENT}}%)！\n\n影响：智能体可能无法正常处理新消息。\n\n建议操作：\n1. 手动压缩历史消息\n2. 或考虑创建新的对话会话',
      contextCritical:
        '【警告】上下文接近硬性限制({{USAGE_PERCENT}}%)！\n\n影响：可能影响智能体响应质量。\n\n建议操作：建议压缩历史消息。',
      compressionFailed:
        '【系统提示】自动压缩失败（失败 {{COUNT}} 次）。\n\n影响：历史消息未被压缩，可能影响性能。\n\n建议操作：请检查系统日志或手动压缩。',
      systemPromptMissing:
        '【系统提示】检测到系统提示词丢失，已自动修复。\n\n影响：智能体行为可能受到影响。\n\n建议操作：请确认智能体配置是否正确。',
      systemPromptRepaired:
        '【系统提示】检测到空会话，已生成系统提示词。\n\n影响：新会话已初始化。',
      persistError:
        '【系统提示】对话历史持久化失败（失败 {{COUNT}} 次）。\n\n影响：对话历史可能丢失。\n\n建议操作：请检查存储空间和权限。',
      tokenEstimationAnomaly:
        '【系统提示】Token 估算偏差较大（估算 {{ESTIMATED}}，实际 {{ACTUAL}}，偏差 {{DEVIATION}}%）。\n\n影响：上下文长度管理可能不准确。\n\n建议操作：建议重启以重新校准。',
    };
  }

  /**
   * 设置持久化目录。
   * @param {string} dir
   */
  setConversationsDir(dir) {
    this._conversationsDir = dir;
  }

  /**
   * 设置日志记录器。
   * @param {object} logger
   */
  setLogger(logger) {
    this._logger = logger;
  }

  /**
   * 设置自动压缩管理器。
   * @param {object} manager - AutoCompressionManager 实例
   */
  setAutoCompressionManager(manager) {
    this._autoCompressionManager = manager;
  }

  /**
   * 设置系统提示词生成器。
   * @param {function} generator - 系统提示词生成函数，接收 agentId，返回 Promise<string>
   */
  setSystemPromptGenerator(generator) {
    this._systemPromptGenerator = generator;
  }

  /**
   * @deprecated 已废弃：压缩逻辑已移至 RuntimeLlm._ensureContextWithinLimit()
   * 此方法保留以向后兼容，但不再实际执行压缩
   *
   * 执行自动压缩。
   *
   * 直接传递会话消息数组给压缩管理器处理。
   * 压缩管理器会自己判断是否需要压缩，需要则直接修改消息数组。
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<void>}
   */
  async processAutoCompression(agentId) {
    void this._logger?.warn?.('processAutoCompression 已废弃，不再执行', { agentId });
    return;
    // 检查是否有压缩管理器
    if (!this._autoCompressionManager) {
      if (this._logger) {
        this._logger.debug?.(
          'ConversationManager.processAutoCompression: 未设置压缩管理器，跳过自动压缩',
          { agentId }
        );
      }
      return;
    }

    // 获取会话消息数组
    const conv = this.conversations.get(agentId);
    if (!conv) {
      if (this._logger) {
        this._logger.debug?.(
          'ConversationManager.processAutoCompression: 会话不存在，跳过自动压缩',
          { agentId }
        );
      }
      return;
    }

    try {
      if (this._logger) {
        this._logger.debug?.('ConversationManager.processAutoCompression: 开始自动压缩', {
          agentId,
          messageCount: conv.length,
        });
      }

      // 调用压缩管理器处理，直接传递会话消息数组
      await this._autoCompressionManager.process(conv);

      if (this._logger) {
        this._logger.debug?.('ConversationManager.processAutoCompression: 自动压缩完成', {
          agentId,
          messageCount: conv.length,
        });
      }
    } catch (error) {
      // 捕获异常，确保不影响业务流程
      if (this._logger) {
        this._logger.error?.('ConversationManager.processAutoCompression: 自动压缩异常', {
          agentId,
          error: error.message,
          stack: error.stack,
        });
      }
    }
  }

  /**
   * 加载所有持久化的对话历史。
   * @returns {Promise<{loaded: number, errors: string[]}>}
   */
  async loadAllConversations() {
    if (!this._conversationsDir) {
      return { loaded: 0, errors: ['conversationsDir not set'] };
    }

    const errors = [];
    let loaded = 0;

    try {
      await mkdir(this._conversationsDir, { recursive: true });
      const files = await readdir(this._conversationsDir);

      if (this._logger) {
        void this._logger.debug?.('开始加载对话历史', {
          conversationsDir: this._conversationsDir,
          fileCount: files.length,
        });
      }

      for (const file of files) {
        if (!file.endsWith('.json')) continue;

        const agentId = file.slice(0, -5); // 移除 .json 后缀
        const filePath = path.join(this._conversationsDir, file);

        try {
          const raw = await readFile(filePath, 'utf8');
          const data = JSON.parse(raw);

          if (Array.isArray(data.messages)) {
            this.conversations.set(agentId, data.messages);
            this._turns.set(agentId, Array.isArray(data.turns) ? data.turns : []);
            this._contextRecords.set(
              agentId,
              Array.isArray(data.contextRecords) ? data.contextRecords : []
            );
            this._compressionSummaries.set(
              agentId,
              Array.isArray(data.compressionSummaries) ? data.compressionSummaries : []
            );

            // 恢复 token 使用统计
            if (data.tokenUsage) {
              this._tokenUsage.set(agentId, data.tokenUsage);
            }

            loaded++;

            if (this._logger) {
              void this._logger.debug?.('已加载智能体会话', {
                agentId,
                messageCount: data.messages.length,
                turnCount: this._turns.get(agentId)?.length ?? 0,
                recordCount: this._contextRecords.get(agentId)?.length ?? 0,
                hasTokenUsage: !!data.tokenUsage,
              });
            }
          } else {
            errors.push(`${agentId}: invalid format`);
          }
        } catch (err) {
          errors.push(`${agentId}: ${err.message}`);
        }
      }
    } catch (err) {
      errors.push(`readdir: ${err.message}`);
    }

    if (this._logger) {
      void this._logger.info?.('加载对话历史完成', { loaded, errors: errors.length });
    }

    // 验证数据是否真的被加载到 Map 中
    if (this._logger && loaded > 0) {
      const sampleAgentIds = Array.from(this.conversations.keys()).slice(0, 3);
      void this._logger.info?.('验证会话加载', {
        totalInMap: this.conversations.size,
        sampleAgentIds,
        sampleMessageCounts: sampleAgentIds.map((id) => ({
          agentId: id,
          messageCount: this.conversations.get(id)?.length ?? 0,
        })),
      });
    }

    return { loaded, errors };
  }

  /**
   * 持久化单个智能体的对话历史（带防抖）。
   * @param {string} agentId
   * @returns {Promise<void>}
   */
  async persistConversation(agentId) {
    if (!this._conversationsDir) return;

    // 防抖：取消之前的保存计划
    const pending = this._pendingSaves.get(agentId);
    if (pending) {
      clearTimeout(pending);
    }

    // 延迟 500ms 保存，合并频繁的写入
    this._pendingSaves.set(
      agentId,
      setTimeout(async () => {
        this._pendingSaves.delete(agentId);
        await this._doSaveConversation(agentId);
      }, 500)
    );
  }

  /**
   * 立即持久化单个智能体的对话历史（无防抖）。
   * @param {string} agentId
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async persistConversationNow(agentId) {
    if (!this._conversationsDir) {
      return { ok: false, error: 'conversationsDir not set' };
    }

    // 取消防抖计划
    const pending = this._pendingSaves.get(agentId);
    if (pending) {
      clearTimeout(pending);
      this._pendingSaves.delete(agentId);
    }

    return await this._doSaveConversation(agentId);
  }

  /**
   * 实际执行保存操作。
   * @param {string} agentId
   * @returns {Promise<{ok: boolean, error?: string}>}
   * @private
   */
  async _doSaveConversation(agentId) {
    try {
      await mkdir(this._conversationsDir, { recursive: true });

      const conv = this.conversations.get(agentId);
      if (!conv) {
        if (this._logger) {
          void this._logger.debug?.('会话不存在，跳过保存', { agentId });
        }
        return { ok: true }; // 没有对话，无需保存
      }

      const filePath = path.join(this._conversationsDir, `${agentId}.json`);
      const data = {
        agentId,
        messages: conv,
        turns: this.getConversationTurns(agentId),
        contextRecords: this.getContextRecords(agentId),
        compressionSummaries: this.getCompressionSummaries(agentId),
        tokenUsage: this._tokenUsage.get(agentId) ?? null,
        updatedAt: new Date().toISOString(),
      };

      await writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');

      if (this._logger) {
        void this._logger.info?.('对话历史已持久化', {
          agentId,
          messageCount: conv.length,
          filePath,
          hasTokenUsage: !!data.tokenUsage,
        });
      }

      return { ok: true };
    } catch (err) {
      if (this._logger) {
        void this._logger.error?.('持久化对话历史失败', { agentId, error: err.message });
      }
      return { ok: false, error: err.message };
    }
  }

  /**
   * 删除智能体的持久化对话历史文件。
   * @param {string} agentId
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async deletePersistedConversation(agentId) {
    if (!this._conversationsDir) {
      return { ok: true };
    }

    // 取消防抖计划
    const pending = this._pendingSaves.get(agentId);
    if (pending) {
      clearTimeout(pending);
      this._pendingSaves.delete(agentId);
    }

    try {
      const filePath = path.join(this._conversationsDir, `${agentId}.json`);
      await unlink(filePath);
      return { ok: true };
    } catch (err) {
      if (err.code === 'ENOENT') {
        return { ok: true }; // 文件不存在，视为成功
      }
      return { ok: false, error: err.message };
    }
  }

  /**
   * 等待所有待保存的对话完成。
   * @returns {Promise<void>}
   */
  async flushAll() {
    const promises = [];
    for (const [agentId, timeout] of this._pendingSaves) {
      clearTimeout(timeout);
      promises.push(this._doSaveConversation(agentId));
    }
    this._pendingSaves.clear();
    await Promise.all(promises);
  }

  /**
   * 设置提示词模板。
   * @param {{contextStatus?:string, contextExceeded?:string, contextCritical?:string, contextWarning?:string}} templates
   */
  setPromptTemplates(templates) {
    this.promptTemplates = { ...this.promptTemplates, ...templates };
  }

  /**
   * 更新智能体的 token 使用统计（基于 LLM 返回的实际值）。
   * @param {string} agentId
   * @param {{promptTokens:number, completionTokens:number, totalTokens:number}} usage
   */
  updateTokenUsage(agentId, usage) {
    this._tokenUsage.set(agentId, {
      promptTokens: usage.promptTokens ?? 0,
      completionTokens: usage.completionTokens ?? 0,
      totalTokens: usage.totalTokens ?? 0,
      updatedAt: Date.now(),
    });
  }

  /**
   * 获取智能体的 token 使用统计。
   * @param {string} agentId
   * @returns {{promptTokens:number, completionTokens:number, totalTokens:number, updatedAt:number}|null}
   */
  getTokenUsage(agentId) {
    return this._tokenUsage.get(agentId) ?? null;
  }

  /**
   * 获取智能体的上下文使用百分比。
   * @param {string} agentId
   * @returns {number} 0-1 之间的百分比，如果没有数据则返回 0
   */
  getContextUsagePercent(agentId) {
    const usage = this._tokenUsage.get(agentId);
    if (!usage || !usage.promptTokens) {
      return 0;
    }
    return usage.promptTokens / this.contextLimit.maxTokens;
  }

  /**
   * 获取智能体的上下文状态信息。
   * @param {string} agentId
   * @returns {{usedTokens:number, maxTokens:number, usagePercent:number, status:'normal'|'warning'|'critical'|'exceeded'}}
   */
  getContextStatus(agentId) {
    const usage = this._tokenUsage.get(agentId);
    const usedTokens = usage?.promptTokens ?? 0;
    const maxTokens = this.contextLimit.maxTokens;
    const usagePercent = usedTokens / maxTokens;

    let status = 'normal';
    if (usagePercent >= this.contextLimit.hardLimitThreshold) {
      status = 'exceeded';
    } else if (usagePercent >= this.contextLimit.criticalThreshold) {
      status = 'critical';
    } else if (usagePercent >= this.contextLimit.warningThreshold) {
      status = 'warning';
    }

    return {
      usedTokens,
      maxTokens,
      usagePercent,
      status,
    };
  }

  /**
   * 获取面向管理界面的安全上下文摘要，不返回原始消息内容。
   * @param {string} agentId
   * @returns {{ok:boolean, agentId?:string, context?:object, history?:object, error?:string}}
   */
  getContextPanelStatus(agentId) {
    if (!agentId || typeof agentId !== 'string') {
      return { ok: false, error: 'missing_agent_id' };
    }

    const conv = this.conversations.get(agentId);
    if (!conv) {
      return { ok: false, error: 'conversation_not_found' };
    }

    const status = this.getContextStatus(agentId);
    const tokenUsage = this.getTokenUsage(agentId);
    const stats = this.getConversationStats(agentId);
    const summaries = this._buildSafeHistorySummaries(conv);
    const usagePercentDisplay = Math.round(status.usagePercent * 1000) / 10;

    return {
      ok: true,
      agentId,
      context: {
        usedTokens: status.usedTokens,
        maxTokens: status.maxTokens,
        usagePercent: status.usagePercent,
        usagePercentDisplay,
        status: status.status,
        recommendCompression:
          status.status === 'warning' ||
          status.status === 'critical' ||
          status.status === 'exceeded',
        thresholds: {
          warning: this.contextLimit.warningThreshold,
          critical: this.contextLimit.criticalThreshold,
          hardLimit: this.contextLimit.hardLimitThreshold,
        },
        tokenUsage: tokenUsage
          ? {
              promptTokens: tokenUsage.promptTokens ?? 0,
              completionTokens: tokenUsage.completionTokens ?? 0,
              totalTokens: tokenUsage.totalTokens ?? 0,
              updatedAt: tokenUsage.updatedAt ?? null,
            }
          : null,
      },
      history: {
        messageCount: conv.length,
        messagesByRole: stats.ok ? stats.stats.messagesByRole : {},
        hasToolCalls: stats.ok ? stats.stats.hasToolCalls : false,
        firstMessageTime: stats.ok ? stats.stats.firstMessageTime : null,
        lastMessageTime: stats.ok ? stats.stats.lastMessageTime : null,
        summaries,
      },
    };
  }

  /**
   * 生成不含消息正文的历史摘要。
   * @private
   */
  _buildSafeHistorySummaries(messages) {
    if (!Array.isArray(messages) || messages.length === 0) {
      return [];
    }

    return messages.slice(-5).map((message, index) => ({
      index: Math.max(0, messages.length - 5) + index,
      role: typeof message?.role === 'string' ? message.role : 'unknown',
      contentLength: typeof message?.content === 'string' ? message.content.length : 0,
      timestamp: typeof message?.timestamp === 'string' ? message.timestamp : null,
      hasToolCalls: Array.isArray(message?.tool_calls) && message.tool_calls.length > 0,
      hasToolResponse: !!message?.tool_call_id,
    }));
  }

  /**
   * 检查智能体是否超过硬性上下文限制。
   * @param {string} agentId
   * @returns {boolean}
   */
  isContextExceeded(agentId) {
    const status = this.getContextStatus(agentId);
    return status.status === 'exceeded';
  }

  /**
   * 清除智能体的 token 使用统计。
   * @param {string} agentId
   */
  clearTokenUsage(agentId) {
    this._tokenUsage.delete(agentId);
  }

  /**
   * 估算消息数组的 token 数量（简化版，用于快速判断）
   *
   * 使用简单的启发式方法估算 token 数量：
   * - 英文：约 4 个字符 = 1 个 token
   * - 中文：约 1.5 个字符 = 1 个 token
   *
   * @param {Array} messages - 会话消息数组
   * @returns {number} 估算的 token 数量
   * @private
   */
  _estimateTokens(messages) {
    if (!Array.isArray(messages) || messages.length === 0) {
      return 0;
    }

    let totalChars = 0;
    let structureOverhead = 0;
    let allContent = '';

    for (const message of messages) {
      if (!message || typeof message.content !== 'string') {
        continue;
      }

      const content = message.content;
      totalChars += content.length;
      allContent += content;

      // 消息结构的额外开销
      structureOverhead += 20;

      // 工具调用的额外开销
      if (message.tool_calls && Array.isArray(message.tool_calls)) {
        structureOverhead += message.tool_calls.length * 50;
      }
    }

    // 统计中文字符
    const chineseCharCount = (allContent.match(/[\u4e00-\u9fff]/g) || []).length;
    const chineseRatio = totalChars > 0 ? chineseCharCount / totalChars : 0;

    // 混合比例：中文 1.5 字符/token，英文 4 字符/token
    const avgCharsPerToken = 4 - chineseRatio * 2.5;
    const contentTokens = totalChars > 0 ? Math.ceil(totalChars / avgCharsPerToken) : 0;

    return contentTokens + structureOverhead;
  }

  /**
   * @deprecated 已废弃：压缩逻辑已移至 RuntimeLlm._trimMessagesToLimit()
   * 此方法保留以向后兼容，但不再实际执行压缩
   *
   * 智能 token 控制：自动裁剪消息历史以保持 token 在合理范围内
   *
   * 策略：
   * - 当 token 使用率 > 90% 时触发裁剪
   * - 裁剪目标：降至 50% 以下
   * - 裁剪方法：移除最老的消息（保留系统提示词）
   *
   * @param {string} agentId - 智能体 ID
   * @returns {{trimmed: boolean, originalCount: number, newCount: number, removedCount: number, estimatedTokens: number}}
   */
  trimConversationToTokenLimit(agentId) {
    void this._logger?.warn?.('trimConversationToTokenLimit 已废弃，不再执行', { agentId });
    return { trimmed: false, originalCount: 0, newCount: 0, removedCount: 0, estimatedTokens: 0 };
    // 强制输出日志，记录方法被调用
    console.log(`[trimConversationToTokenLimit] 方法被调用, agentId=${agentId}`);

    const conv = this.conversations.get(agentId);
    if (!conv || conv.length === 0) {
      console.log(`[trimConversationToTokenLimit] 会话不存在或为空, agentId=${agentId}`);
      return { trimmed: false, originalCount: 0, newCount: 0, removedCount: 0, estimatedTokens: 0 };
    }

    const maxTokens = this.contextLimit.maxTokens;
    const triggerThreshold = 0.9; // 90% 触发
    const targetThreshold = 0.5; // 50% 目标

    // 优先使用实际的 token 统计（从上次 LLM 调用返回的）
    const tokenUsage = this._tokenUsage.get(agentId);
    const actualTokens = tokenUsage?.promptTokens;
    let usedTokens, usagePercent, dataSource, estimatedTokens;

    if (actualTokens && actualTokens > 0) {
      // 使用 LLM 返回的准确 token 数
      usedTokens = actualTokens;
      estimatedTokens = actualTokens;
      usagePercent = actualTokens / maxTokens;
      dataSource = 'actual';
      console.log(`[trimConversationToTokenLimit] 使用 LLM 实际 token 统计`, {
        agentId,
        actualTokens,
        usagePercent: (usagePercent * 100).toFixed(1) + '%',
      });
    } else {
      // 如果没有实际统计，使用估算值（并添加安全系数）
      estimatedTokens = this._estimateTokens(conv);
      // 添加 40% 的安全系数，因为估算往往偏小
      usedTokens = Math.ceil(estimatedTokens * 1.4);
      usagePercent = usedTokens / maxTokens;
      dataSource = 'estimated';
      console.log(`[trimConversationToTokenLimit] 使用估算 token（含安全系数）`, {
        agentId,
        estimatedTokens,
        safetyMultiplier: 1.4,
        adjustedTokens: usedTokens,
        usagePercent: (usagePercent * 100).toFixed(1) + '%',
      });
    }

    // 如果未超过触发阈值，无需裁剪
    if (usagePercent <= triggerThreshold) {
      console.log(`[trimConversationToTokenLimit] Token 使用率正常，无需裁剪`, {
        agentId,
        usagePercent: (usagePercent * 100).toFixed(1) + '%',
        threshold: triggerThreshold * 100 + '%',
      });
      return {
        trimmed: false,
        originalCount: conv.length,
        newCount: conv.length,
        removedCount: 0,
        estimatedTokens: usedTokens,
      };
    }

    console.log(`[trimConversationToTokenLimit] Token 使用率过高，开始裁剪`, {
      agentId,
      dataSource,
      usedTokens,
      maxTokens,
      usagePercent: (usagePercent * 100).toFixed(1) + '%',
      triggerThreshold: triggerThreshold * 100 + '%',
      targetThreshold: targetThreshold * 100 + '%',
    });

    const originalCount = conv.length;
    const systemPrompt = conv[0]; // 保留系统提示词（第一条消息）

    if (this._logger) {
      void this._logger.warn?.('Token 使用率过高，开始裁剪历史消息', {
        agentId,
        usagePercent: (usagePercent * 100).toFixed(1) + '%',
        usedTokens,
        maxTokens,
        originalCount,
        triggerThreshold: triggerThreshold * 100 + '%',
        targetThreshold: targetThreshold * 100 + '%',
      });
    }

    // 从第二条消息开始（跳过系统提示词），逐条移除最老的消息
    let workingConv = [...conv];
    let removedCount = 0;
    const targetTokens = maxTokens * targetThreshold;

    // 计算每条消息的平均 token（用于估算）
    const avgTokensPerMessage = usedTokens / conv.length;
    const tokensToKeep = Math.floor(maxTokens * targetThreshold);

    console.log(`[trimConversationToTokenLimit] 裁剪参数`, {
      agentId,
      originalCount: conv.length,
      usedTokens,
      avgTokensPerMessage: avgTokensPerMessage.toFixed(0),
      targetTokens,
      tokensToKeep,
      estimatedMessagesToKeep: Math.floor(tokensToKeep / avgTokensPerMessage),
    });

    // 保留系统提示词，从索引 1 开始检查
    while (workingConv.length > 1) {
      // 至少保留系统提示词
      // 每次移除第二条消息（最老的非系统消息）
      if (workingConv.length > 1) {
        const removed = workingConv.splice(1, 1)[0];
        removedCount++;

        // 使用消息数量来估算（更准确）
        const currentEstimatedTokens = workingConv.length * avgTokensPerMessage;
        const newUsagePercent = currentEstimatedTokens / maxTokens;

        console.log(`[trimConversationToTokenLimit] 裁剪进度`, {
          agentId,
          removedCount,
          newCount: workingConv.length,
          currentEstimatedTokens: currentEstimatedTokens.toFixed(0),
          newUsagePercent: (newUsagePercent * 100).toFixed(1) + '%',
          targetPercent: targetThreshold * 100 + '%',
        });

        if (this._logger) {
          void this._logger.debug?.('裁剪消息', {
            agentId,
            removedRole: removed.role,
            removedContentLength: removed.content?.length ?? 0,
            newCount: workingConv.length,
            currentEstimatedTokens: currentEstimatedTokens.toFixed(0),
            newUsagePercent: (newUsagePercent * 100).toFixed(1) + '%',
          });
        }

        // 如果已降至目标以下，停止裁剪
        if (newUsagePercent <= targetThreshold) {
          console.log(`[trimConversationToTokenLimit] 达到目标，停止裁剪`, {
            agentId,
            newUsagePercent: (newUsagePercent * 100).toFixed(1) + '%',
            targetPercent: targetThreshold * 100 + '%',
          });
          break;
        }
      }
    }

    // 更新会话历史
    this.conversations.set(agentId, workingConv);

    // 【重要修复】使用与裁剪进度中相同的估算方法
    // 裁剪进度中使用：workingConv.length * avgTokensPerMessage
    // 这里也使用相同的方法，确保一致性
    const finalEstimatedTokens = Math.ceil(workingConv.length * avgTokensPerMessage);

    // 更新 token 使用统计，确保后续检查使用的是裁剪后的 token 数
    this._tokenUsage.set(agentId, {
      promptTokens: finalEstimatedTokens,
      completionTokens: 0,
      totalTokens: finalEstimatedTokens,
    });

    if (this._logger) {
      void this._logger.debug?.('Token 使用统计已更新', {
        agentId,
        finalEstimatedTokens,
        messageCount: workingConv.length,
        avgTokensPerMessage: avgTokensPerMessage.toFixed(0),
        originalPromptTokens: usedTokens,
      });
    }

    if (this._logger) {
      void this._logger.info?.('Token 控制裁剪完成', {
        agentId,
        originalCount,
        newCount: workingConv.length,
        removedCount,
        originalTokens: usedTokens,
        finalTokens: finalEstimatedTokens,
        reductionPercent: ((1 - finalEstimatedTokens / usedTokens) * 100).toFixed(1) + '%',
      });
    }

    return {
      trimmed: true,
      originalCount,
      newCount: workingConv.length,
      removedCount,
      estimatedTokens: finalEstimatedTokens,
    };
  }

  /**
   * 获取或创建某个智能体的会话上下文。
   * @param {string} agentId
   * @param {string} systemPrompt
   * @returns {any[]}
   */
  ensureConversation(agentId, systemPrompt) {
    if (!this.conversations.has(agentId)) {
      this.conversations.set(agentId, [{ role: 'system', content: systemPrompt }]);
    }
    return this.conversations.get(agentId);
  }

  /**
   * 获取智能体的会话上下文（如果存在）。
   * @param {string} agentId
   * @returns {any[]|undefined}
   */
  getConversation(agentId) {
    return this.conversations.get(agentId);
  }

  /**
   * 检查智能体是否有会话上下文。
   * @param {string} agentId
   * @returns {boolean}
   */
  hasConversation(agentId) {
    return this.conversations.has(agentId);
  }

  /**
   * 删除智能体的会话上下文。
   * @param {string} agentId
   * @returns {boolean}
   */
  deleteConversation(agentId) {
    const deleted = this.conversations.delete(agentId);
    this._turns.delete(agentId);
    this._contextRecords.delete(agentId);
    this._compressionSummaries.delete(agentId);
    return deleted;
  }

  /**
   * 添加一个已闭合的结构化 turn。
   * @param {string} agentId
   * @param {object} turn
   * @returns {object|null}
   */
  addConversationTurn(agentId, turn) {
    if (!agentId || !turn || typeof turn !== 'object') {
      return null;
    }

    const turns = this._turns.get(agentId) ?? [];
    if (turn.id && turns.some((existing) => existing?.id === turn.id)) {
      return turns.find((existing) => existing?.id === turn.id) ?? null;
    }
    const normalized = {
      ...turn,
      agentId: turn.agentId ?? agentId,
    };
    turns.push(normalized);
    this._turns.set(agentId, turns);
    return normalized;
  }

  appendConversationTurn(agentId, turn) {
    return this.addConversationTurn(agentId, turn);
  }

  /**
   * 获取某个智能体的结构化 turns。
   * @param {string} agentId
   * @returns {object[]}
   */
  getConversationTurns(agentId) {
    return [...(this._turns.get(agentId) ?? [])];
  }

  /**
   * 添加结构化上下文记录。
   * @param {string} agentId
   * @param {object|object[]} records
   * @returns {object[]}
   */
  addContextRecords(agentId, records) {
    if (!agentId) {
      return [];
    }

    const list = Array.isArray(records) ? records : [records];
    const existing = this._contextRecords.get(agentId) ?? [];
    const existingIds = new Set(existing.map((record) => record?.id).filter(Boolean));
    const validRecords = list
      .filter((record) => record && typeof record === 'object')
      .filter((record) => !record.id || !existingIds.has(record.id))
      .map((record) => ({
        ...record,
        agentId: record.agentId ?? agentId,
      }));

    if (validRecords.length === 0) {
      return [];
    }

    existing.push(...validRecords);
    this._contextRecords.set(agentId, existing);
    return validRecords;
  }

  appendContextRecords(agentId, records) {
    return this.addContextRecords(agentId, records);
  }

  /**
   * 查询结构化上下文记录。
   * @param {string} agentId
   * @param {{turnId?:string, kind?:string|string[], taskId?:string, sourceType?:string, source?:{type?:string}}} filters
   * @returns {object[]}
   */
  getContextRecords(agentId, filters = {}) {
    const records = [...(this._contextRecords.get(agentId) ?? [])];
    const sourceType = filters.sourceType ?? filters.source?.type ?? null;
    const kinds = Array.isArray(filters.kind) ? filters.kind : filters.kind ? [filters.kind] : null;

    return records.filter((record) => {
      if (filters.turnId && record.turnId !== filters.turnId) {
        return false;
      }
      if (kinds && !kinds.includes(record.kind)) {
        return false;
      }
      if (filters.taskId && record.taskId !== filters.taskId) {
        return false;
      }
      if (sourceType && record.source?.type !== sourceType) {
        return false;
      }
      return true;
    });
  }

  /**
   * 添加压缩摘要占位记录。
   * @param {string} agentId
   * @param {object|object[]} summaries
   * @returns {object[]}
   */
  addCompressionSummaries(agentId, summaries) {
    if (!agentId) {
      return [];
    }

    const list = Array.isArray(summaries) ? summaries : [summaries];
    const existing = this._compressionSummaries.get(agentId) ?? [];
    const existingKeys = new Set(
      existing.map((summary) => summary?.id ?? summary?.rangeKey).filter(Boolean)
    );
    const validSummaries = list
      .filter((summary) => summary && typeof summary === 'object')
      .filter((summary) => {
        const key = summary.id ?? summary.rangeKey;
        return !key || !existingKeys.has(key);
      })
      .map((summary) => ({
        ...summary,
        agentId: summary.agentId ?? agentId,
      }));

    if (validSummaries.length === 0) {
      return [];
    }

    existing.push(...validSummaries);
    this._compressionSummaries.set(agentId, existing);
    return validSummaries;
  }

  appendCompressionSummary(agentId, summary) {
    return this.addCompressionSummaries(agentId, summary);
  }

  /**
   * 获取压缩摘要占位记录。
   * @param {string} agentId
   * @returns {object[]}
   */
  getCompressionSummaries(agentId) {
    return [...(this._compressionSummaries.get(agentId) ?? [])];
  }

  getAgentSessionLogSummaries(filters = {}) {
    const agentIds = new Set([
      ...this.conversations.keys(),
      ...this._turns.keys(),
      ...this._contextRecords.keys(),
      ...this._compressionSummaries.keys(),
    ]);
    const sessions = [];
    const search = typeof filters.search === 'string' ? filters.search.toLowerCase() : '';

    for (const agentId of agentIds) {
      if (filters.agentId && agentId !== filters.agentId) {
        continue;
      }

      const turns = this.getConversationTurns(agentId);
      const records = this.getContextRecords(agentId);
      const compressionSummaries = this.getCompressionSummaries(agentId);
      const taskIds = new Set([
        ...turns.map((turn) => turn?.taskId).filter(Boolean),
        ...records.map((record) => record?.taskId).filter(Boolean),
      ]);
      const matchingTaskIds = filters.taskId
        ? [...taskIds].filter((taskId) => taskId === filters.taskId)
        : [...taskIds];
      const sessionTaskIds = matchingTaskIds.length > 0 ? matchingTaskIds : [null];

      for (const taskId of sessionTaskIds) {
        const scopedTurns = taskId ? turns.filter((turn) => turn?.taskId === taskId) : turns;
        const scopedRecords = taskId
          ? records.filter((record) => record?.taskId === taskId)
          : records;
        const turnIds = new Set(scopedTurns.map((turn) => turn?.id).filter(Boolean));
        const scopedSummaries = compressionSummaries.filter((summary) => {
          if (!taskId) {
            return true;
          }
          const summaryTurnIds = Array.isArray(summary?.range?.turnIds)
            ? summary.range.turnIds
            : [];
          return summaryTurnIds.some((turnId) => turnIds.has(turnId));
        });

        if (
          scopedTurns.length === 0 &&
          scopedRecords.length === 0 &&
          scopedSummaries.length === 0
        ) {
          continue;
        }

        const sortedTurns = [...scopedTurns].sort((a, b) => {
          const aTime = new Date(a?.startedAt ?? a?.createdAt ?? 0).getTime();
          const bTime = new Date(b?.startedAt ?? b?.createdAt ?? 0).getTime();
          return aTime - bTime;
        });
        const sortedRecords = [...scopedRecords].sort((a, b) => {
          const aTime = new Date(a?.createdAt ?? 0).getTime();
          const bTime = new Date(b?.createdAt ?? 0).getTime();
          return aTime - bTime;
        });
        const firstTurn = sortedTurns[0] ?? null;
        const lastTurn = sortedTurns[sortedTurns.length - 1] ?? null;
        const lastRecord = sortedRecords[sortedRecords.length - 1] ?? null;
        const sessionId = taskId ? `${agentId}::${taskId}` : agentId;
        const summary = {
          sessionId,
          agentId,
          taskId,
          firstTurnSequence: firstTurn?.sequence ?? null,
          lastTurnSequence: lastTurn?.sequence ?? null,
          turnCount: scopedTurns.length,
          recordCount: scopedRecords.length,
          compressionSummaryCount: scopedSummaries.length,
          startedAt: firstTurn?.startedAt ?? firstTurn?.createdAt ?? lastRecord?.createdAt ?? null,
          updatedAt:
            lastTurn?.closedAt ??
            lastTurn?.endedAt ??
            lastTurn?.updatedAt ??
            lastRecord?.createdAt ??
            null,
          lastOutcome: lastTurn?.outcome ?? null,
        };

        if (search) {
          const haystack =
            `${summary.sessionId} ${summary.agentId} ${summary.taskId ?? ''} ${summary.lastOutcome ?? ''}`.toLowerCase();
          if (!haystack.includes(search)) {
            continue;
          }
        }

        sessions.push(summary);
      }
    }

    sessions.sort((a, b) => {
      const aTime = new Date(a.updatedAt ?? a.startedAt ?? 0).getTime();
      const bTime = new Date(b.updatedAt ?? b.startedAt ?? 0).getTime();
      return (Number.isNaN(bTime) ? 0 : bTime) - (Number.isNaN(aTime) ? 0 : aTime);
    });

    return sessions;
  }

  getAgentSessionLogDetail(sessionId, filters = {}) {
    if (!sessionId || typeof sessionId !== 'string') {
      return null;
    }

    const [agentId, taskIdFromSession] = sessionId.split('::');
    if (!agentId) {
      return null;
    }

    const taskId = filters.taskId ?? taskIdFromSession ?? null;
    const turns = this.getConversationTurns(agentId).filter(
      (turn) => !taskId || turn?.taskId === taskId
    );
    const turnIds = new Set(turns.map((turn) => turn?.id).filter(Boolean));
    const records = this.getContextRecords(agentId, {
      taskId: taskId ?? undefined,
      kind: filters.kind,
      turnId: filters.turnId,
    }).filter((record) => !record.turnId || turnIds.size === 0 || turnIds.has(record.turnId));
    const compressionSummaries = this.getCompressionSummaries(agentId).filter((summary) => {
      if (!taskId) {
        return true;
      }
      const summaryTurnIds = Array.isArray(summary?.range?.turnIds) ? summary.range.turnIds : [];
      return summaryTurnIds.some((turnId) => turnIds.has(turnId));
    });
    const session = this.getAgentSessionLogSummaries({ agentId, taskId })[0] ?? {
      sessionId,
      agentId,
      taskId,
      firstTurnSequence: null,
      lastTurnSequence: null,
      turnCount: turns.length,
      recordCount: records.length,
      compressionSummaryCount: compressionSummaries.length,
      startedAt: null,
      updatedAt: null,
      lastOutcome: null,
    };

    return {
      session: { ...session, sessionId },
      turns,
      records,
      compressionSummaries,
    };
  }

  /**
   * 压缩会话上下文，保留系统提示词、摘要和最近的消息。
   * @param {string} agentId 智能体ID
   * @param {string} summary 对被压缩历史的重要内容摘要
   * @param {number} [keepRecentCount=10] 保留最近多少条消息
   * @returns {{ok:boolean, compressed?:boolean, originalCount?:number, newCount?:number, error?:string}}
   */
  compress(agentId, summary, keepRecentCount = 10) {
    const conv = this.conversations.get(agentId);

    if (!conv) {
      return { ok: false, error: 'conversation_not_found' };
    }

    if (!summary || typeof summary !== 'string') {
      return { ok: false, error: 'invalid_summary' };
    }

    const originalCount = conv.length;

    // 如果消息数量不足以压缩，直接返回
    // 需要至少有：系统提示词(1) + 要保留的消息(keepRecentCount) + 至少1条要压缩的消息
    if (conv.length <= keepRecentCount + 1) {
      return { ok: true, compressed: false, originalCount, newCount: originalCount };
    }

    // 保留系统提示词（第一条消息）
    const systemPrompt = conv[0];

    // 保留最近的消息
    const recentMessages = conv.slice(-keepRecentCount);

    // 创建压缩后的上下文
    const compressed = [
      systemPrompt,
      {
        role: 'system',
        content: `[历史摘要] ${summary}`,
      },
      ...recentMessages,
    ];

    this.conversations.set(agentId, compressed);

    return {
      ok: true,
      compressed: true,
      originalCount,
      newCount: compressed.length,
    };
  }

  /**
   * 检查智能体的上下文是否超过限制，如果超过则返回警告信息。
   * @param {string} agentId
   * @returns {{warning:boolean, currentCount?:number, maxCount?:number}}
   */
  checkAndWarn(agentId) {
    const conv = this.conversations.get(agentId);

    if (!conv) {
      return { warning: false };
    }

    if (conv.length > this.maxContextMessages) {
      return {
        warning: true,
        currentCount: conv.length,
        maxCount: this.maxContextMessages,
      };
    }

    return { warning: false };
  }

  /**
   * 获取智能体会话的当前消息数量。
   * @param {string} agentId
   * @returns {number}
   */
  getMessageCount(agentId) {
    const conv = this.conversations.get(agentId);
    return conv ? conv.length : 0;
  }

  /**
   * 生成上下文状态提示文本，用于注入到智能体的消息中。
   * @param {string} agentId
   * @returns {string} 上下文状态提示文本
   */
  buildContextStatusPrompt(agentId) {
    const status = this.getContextStatus(agentId);
    const percentStr = (status.usagePercent * 100).toFixed(1);

    // 使用模板生成基础状态提示
    let prompt =
      '\n\n' +
      this.promptTemplates.contextStatus
        .replace('{{USED_TOKENS}}', String(status.usedTokens))
        .replace('{{MAX_TOKENS}}', String(status.maxTokens))
        .replace('{{USAGE_PERCENT}}', percentStr);

    // 根据状态添加警告提示
    if (status.status === 'exceeded') {
      prompt +=
        '\n' +
        this.promptTemplates.contextExceeded.replace(
          '{{HARD_LIMIT_THRESHOLD}}',
          (this.contextLimit.hardLimitThreshold * 100).toFixed(0)
        );
    } else if (status.status === 'critical') {
      prompt +=
        '\n' +
        this.promptTemplates.contextCritical.replace(
          '{{CRITICAL_THRESHOLD}}',
          (this.contextLimit.criticalThreshold * 100).toFixed(0)
        );
    } else if (status.status === 'warning') {
      prompt +=
        '\n' +
        this.promptTemplates.contextWarning.replace(
          '{{WARNING_THRESHOLD}}',
          (this.contextLimit.warningThreshold * 100).toFixed(0)
        );
    }

    return prompt;
  }

  /**
   * 获取智能体对话历史中最后一个工具调用。
   * @param {string} agentId - 智能体ID
   * @returns {{id: string, function: {name: string, arguments: string}}|null} 最后一个工具调用，如果没有则返回 null
   */
  getLastToolCall(agentId) {
    const conv = this.conversations.get(agentId);

    if (!conv) {
      return null;
    }

    // 从后向前遍历，查找最后一个包含工具调用的 assistant 消息
    for (let i = conv.length - 1; i >= 0; i--) {
      const msg = conv[i];

      if (
        msg.role === 'assistant' &&
        msg.tool_calls &&
        Array.isArray(msg.tool_calls) &&
        msg.tool_calls.length > 0
      ) {
        // 返回最后一个工具调用
        return msg.tool_calls[msg.tool_calls.length - 1];
      }
    }

    return null;
  }

  /**
   * 验证对话历史的一致性，确保没有孤立的工具响应。
   * 孤立的工具响应是指：存在 tool_call_id 但对应的工具调用不存在。
   * @param {string} agentId - 智能体ID
   * @returns {{consistent: boolean, orphanedResponses: string[], error?: string}}
   *   - consistent: 对话历史是否一致
   *   - orphanedResponses: 孤立的工具响应的 tool_call_id 列表
   *   - error: 错误信息（如果有）
   */
  verifyHistoryConsistency(agentId) {
    const conv = this.conversations.get(agentId);

    if (!conv) {
      return { consistent: false, orphanedResponses: [], error: 'conversation_not_found' };
    }

    // 收集所有工具调用的 ID
    const toolCallIds = new Set();
    for (const msg of conv) {
      if (msg.role === 'assistant' && msg.tool_calls && Array.isArray(msg.tool_calls)) {
        for (const call of msg.tool_calls) {
          if (call.id) {
            toolCallIds.add(call.id);
          }
        }
      }
    }

    // 检查所有工具响应是否有对应的工具调用
    const orphanedResponses = [];
    for (const msg of conv) {
      if (msg.role === 'tool' && msg.tool_call_id) {
        if (!toolCallIds.has(msg.tool_call_id)) {
          orphanedResponses.push(msg.tool_call_id);
        }
      }
    }

    const consistent = orphanedResponses.length === 0;

    if (!consistent && this._logger) {
      void this._logger.warn?.('检测到对话历史不一致', {
        agentId,
        orphanedCount: orphanedResponses.length,
        orphanedResponses,
      });
    }

    return { consistent, orphanedResponses };
  }

  /**
   * 获取智能体的历史会话记录（支持分页和筛选）。
   * @param {string} agentId - 智能体ID
   * @param {{limit?:number, offset?:number, includeSystemMessages?:boolean, roles?:string[], startDate?:string, endDate?:string}} options - 查询选项
   *   - limit: 返回的最大消息数量（默认：50）
   *   - offset: 跳过的消息数量（默认：0）
   *   - includeSystemMessages: 是否包含系统消息（默认：false）
   *   - roles: 要包含的角色列表，如 ["user", "assistant"]（默认：所有角色）
   *   - startDate: 开始日期（ISO 8601 格式）
   *   - endDate: 结束日期（ISO 8601 格式）
   * @returns {{ok: boolean, messages?: Array<{role:string, content:string, timestamp?:string}>, total?:number, error?:string}}
   */
  getConversationHistory(agentId, options = {}) {
    const conv = this.conversations.get(agentId);

    if (!conv) {
      return { ok: false, error: 'conversation_not_found' };
    }

    let {
      limit = 50,
      offset = 0,
      includeSystemMessages = false,
      roles = null,
      startDate = null,
      endDate = null,
    } = options;

    // 限制最大返回数量为200
    limit = Math.min(limit, 200);

    // 过滤消息
    let filtered = conv;

    // 1. 按系统消息过滤
    if (!includeSystemMessages) {
      filtered = filtered.filter((msg) => msg.role !== 'system');
    }

    // 2. 按角色过滤
    if (roles && Array.isArray(roles) && roles.length > 0) {
      filtered = filtered.filter((msg) => roles.includes(msg.role));
    }

    // 3. 按时间范围过滤（如果有 timestamp 字段）
    if (startDate || endDate) {
      filtered = filtered.filter((msg) => {
        if (!msg.timestamp) return true;

        const msgTime = new Date(msg.timestamp).getTime();
        const startTime = startDate ? new Date(startDate).getTime() : 0;
        const endTime = endDate ? new Date(endDate).getTime() : Infinity;

        return msgTime >= startTime && msgTime <= endTime;
      });
    }

    const total = filtered.length;

    // 4. 分页
    const paginated = filtered.slice(offset, offset + limit);

    // 5. 格式化输出（移除不必要的字段）
    const messages = paginated.map((msg) => ({
      role: msg.role,
      content: msg.content,
      ...(msg.timestamp && { timestamp: msg.timestamp }),
      ...(msg.tool_calls && { tool_calls: msg.tool_calls }),
      ...(msg.tool_call_id && { tool_call_id: msg.tool_call_id }),
    }));

    if (this._logger) {
      void this._logger.debug?.('查询历史会话记录', {
        agentId,
        total,
        returned: messages.length,
        limit,
        offset,
      });
    }

    return {
      ok: true,
      messages,
      total,
      limit,
      offset,
      hasMore: offset + messages.length < total,
    };
  }

  /**
   * 获取会话历史的统计信息。
   * @param {string} agentId - 智能体ID
   * @returns {{ok: boolean, stats?: {totalMessages:number, messagesByRole:{[key:string]:number}, hasToolCalls:boolean, firstMessageTime?:string, lastMessageTime?:string}, error?:string}}
   */
  getConversationStats(agentId) {
    const conv = this.conversations.get(agentId);

    if (!conv) {
      return { ok: false, error: 'conversation_not_found' };
    }

    const stats = {
      totalMessages: conv.length,
      messagesByRole: {},
      hasToolCalls: false,
      firstMessageTime: null,
      lastMessageTime: null,
    };

    // 统计各角色消息数量
    for (const msg of conv) {
      stats.messagesByRole[msg.role] = (stats.messagesByRole[msg.role] || 0) + 1;

      // 检查是否有工具调用
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        stats.hasToolCalls = true;
      }

      // 记录时间范围
      if (msg.timestamp) {
        const msgTime = new Date(msg.timestamp);
        if (!stats.firstMessageTime || msgTime < new Date(stats.firstMessageTime)) {
          stats.firstMessageTime = msg.timestamp;
        }
        if (!stats.lastMessageTime || msgTime > new Date(stats.lastMessageTime)) {
          stats.lastMessageTime = msg.timestamp;
        }
      }
    }

    return {
      ok: true,
      stats,
    };
  }

  /**
   * 从磁盘直接读取智能体的历史会话记录（绕过内存缓存）。
   * 支持多种文件格式：JSON（ConversationManager 格式）和 JSONL（HTTP 服务器格式）。
   *
   * @param {string} agentId - 智能体ID
   * @param {{limit?:number, offset?:number, includeSystemMessages?:boolean, roles?:string[], startDate?:string, endDate?:string}} options - 查询选项
   * @returns {Promise<{ok:boolean, messages?:Array<any>, total?:number, source?:string, error?:string}>}
   */
  async readHistoryFromDisk(agentId, options = {}) {
    if (!this._conversationsDir) {
      return { ok: false, error: 'conversations_dir_not_set' };
    }

    let {
      limit = 50,
      offset = 0,
      includeSystemMessages = false,
      roles = null,
      startDate = null,
      endDate = null,
    } = options;

    // 限制最大返回数量为200
    limit = Math.min(limit, 200);

    // 尝试读取 JSON 文件（ConversationManager 格式）
    const jsonPath = path.join(this._conversationsDir, `${agentId}.json`);
    if (existsSync(jsonPath)) {
      return await this._readFromJsonFile(jsonPath, {
        limit,
        offset,
        includeSystemMessages,
        roles,
        startDate,
        endDate,
      });
    }

    // 尝试读取 JSONL 文件（HTTP 服务器格式，在 web/messages 目录）
    const runtimeDir = path.dirname(this._conversationsDir);
    const jsonlPath = path.join(runtimeDir, 'web', 'messages', `${agentId}.jsonl`);
    if (existsSync(jsonlPath)) {
      return await this._readFromJsonlFile(jsonlPath, {
        limit,
        offset,
        includeSystemMessages,
        roles,
        startDate,
        endDate,
      });
    }

    return { ok: false, error: 'conversation_file_not_found' };
  }

  /**
   * 从 JSON 文件读取会话历史
   * @private
   */
  async _readFromJsonFile(filePath, options) {
    try {
      const content = await readFile(filePath, 'utf8');
      const data = JSON.parse(content);

      if (!Array.isArray(data.messages)) {
        return { ok: false, error: 'invalid_format' };
      }

      return this._filterAndPaginate(data.messages, options, 'json');
    } catch (error) {
      if (this._logger) {
        void this._logger.error?.('读取 JSON 会话文件失败', {
          filePath,
          error: error.message,
        });
      }
      return { ok: false, error: 'read_failed', details: error.message };
    }
  }

  /**
   * 从 JSONL 文件读取会话历史
   * @private
   */
  async _readFromJsonlFile(filePath, options) {
    try {
      const content = await readFile(filePath, 'utf8');
      const lines = content.trim().split('\n');

      const messages = [];
      for (const line of lines) {
        if (!line.trim()) continue;

        try {
          const msg = JSON.parse(line);
          // JSONL 格式每行是一个消息对象，需要转换为标准格式
          // 假设 JSONL 中的消息已经包含 role 和 content 字段
          messages.push(msg);
        } catch (parseError) {
          // 跳过无法解析的行
          if (this._logger) {
            void this._logger.warn?.('跳过无效的 JSONL 行', {
              error: parseError.message,
            });
          }
        }
      }

      return this._filterAndPaginate(messages, options, 'jsonl');
    } catch (error) {
      if (this._logger) {
        void this._logger.error?.('读取 JSONL 会话文件失败', {
          filePath,
          error: error.message,
        });
      }
      return { ok: false, error: 'read_failed', details: error.message };
    }
  }

  /**
   * 对消息进行筛选和分页
   * @private
   */
  _filterAndPaginate(messages, options, source) {
    let { limit, offset, includeSystemMessages, roles, startDate, endDate } = options;

    let filtered = messages;

    // 1. 按系统消息过滤
    if (!includeSystemMessages) {
      filtered = filtered.filter((msg) => msg.role !== 'system');
    }

    // 2. 按角色过滤
    if (roles && Array.isArray(roles) && roles.length > 0) {
      filtered = filtered.filter((msg) => roles.includes(msg.role));
    }

    // 3. 按时间范围过滤
    if (startDate || endDate) {
      filtered = filtered.filter((msg) => {
        if (!msg.timestamp) return true;

        const msgTime = new Date(msg.timestamp).getTime();
        const startTime = startDate ? new Date(startDate).getTime() : 0;
        const endTime = endDate ? new Date(endDate).getTime() : Infinity;

        return msgTime >= startTime && msgTime <= endTime;
      });
    }

    const total = filtered.length;

    // 4. 分页
    const paginated = filtered.slice(offset, offset + limit);

    return {
      ok: true,
      messages: paginated,
      total,
      limit,
      offset,
      hasMore: offset + paginated.length < total,
      source,
    };
  }

  /**
   * 列出所有可用的智能体会话文件
   * @returns {Promise<{ok:boolean, agentIds?:string[], error?:string}>}
   */
  async listAvailableConversations() {
    if (!this._conversationsDir) {
      return { ok: false, error: 'conversations_dir_not_set' };
    }

    const agentIds = new Set();

    // 扫描 JSON 文件
    try {
      const jsonDir = this._conversationsDir;
      if (existsSync(jsonDir)) {
        const jsonFiles = await readdir(jsonDir);
        for (const file of jsonFiles) {
          if (file.endsWith('.json')) {
            agentIds.add(file.slice(0, -5)); // 移除 .json
          }
        }
      }
    } catch (error) {
      if (this._logger) {
        void this._logger.warn?.('扫描 JSON 会话目录失败', { error: error.message });
      }
    }

    // 扫描 JSONL 文件
    try {
      const runtimeDir = path.dirname(this._conversationsDir);
      const jsonlDir = path.join(runtimeDir, 'web', 'messages');
      if (existsSync(jsonlDir)) {
        const jsonlFiles = await readdir(jsonlDir);
        for (const file of jsonlFiles) {
          if (file.endsWith('.jsonl')) {
            agentIds.add(file.slice(0, -6)); // 移除 .jsonl
          }
        }
      }
    } catch (error) {
      if (this._logger) {
        void this._logger.warn?.('扫描 JSONL 会话目录失败', { error: error.message });
      }
    }

    return {
      ok: true,
      agentIds: Array.from(agentIds),
    };
  }
  // ==================== 渐进式加载 API ====================

  /**
   * 从持久化文件加载会话历史（渐进式加载）
   */
  async loadConversationHistory(agentId, options = {}) {
    if (!this._conversationsDir) {
      return { ok: false, error: 'conversations_dir_not_set' };
    }

    const config = this.progressiveLoadConfig;
    if (!config.enabled) {
      return { ok: false, error: 'progressive_load_not_enabled' };
    }

    const { offset = 0, limit = config.batchSize, direction = 'older' } = options;

    try {
      const filePath = path.join(this._conversationsDir, `${agentId}.json`);
      if (!existsSync(filePath)) {
        return { ok: false, error: 'conversation_file_not_found' };
      }

      const raw = await readFile(filePath, 'utf8');
      const data = JSON.parse(raw);

      if (!Array.isArray(data.messages)) {
        return { ok: false, error: 'invalid_format' };
      }

      const allMessages = data.messages;
      const totalInFile = allMessages.length;
      const metadata = this._getProgressiveLoadMetadata(agentId);

      if (config.maxHistoryMessages > 0 && metadata.loadedCount >= config.maxHistoryMessages) {
        return {
          ok: true,
          messages: [],
          loaded: 0,
          hasMore: false,
          error: 'max_history_limit_reached',
        };
      }

      let messagesToLoad = [];
      let newOffset = offset;

      if (direction === 'older') {
        const currentStart = metadata.loadedRange?.start ?? totalInFile;
        const startFrom = Math.max(0, currentStart - limit);
        messagesToLoad = allMessages.slice(startFrom, currentStart);
        newOffset = startFrom;
      } else {
        const currentEnd = metadata.loadedRange?.end ?? 0;
        const startFrom = currentEnd;
        const endAt = Math.min(totalInFile, startFrom + limit);
        messagesToLoad = allMessages.slice(startFrom, endAt);
        newOffset = startFrom;
      }

      const currentMessages = this.conversations.get(agentId) ?? [];
      const mergedMessages = this._mergeMessages(currentMessages, messagesToLoad, direction);
      const finalMessages = this._ensureSystemPromptFirst(mergedMessages);
      this.conversations.set(agentId, finalMessages);

      this._updateProgressiveLoadMetadata(agentId, {
        loadedCount: finalMessages.length,
        totalInFile,
        loadedRange: {
          start: newOffset,
          end: newOffset + messagesToLoad.length,
        },
        lastLoadTime: Date.now(),
      });

      const hasMore =
        direction === 'older' ? newOffset > 0 : newOffset + messagesToLoad.length < totalInFile;

      if (this._logger) {
        this._logger.debug?.('渐进式加载历史消息', {
          agentId,
          direction,
          loaded: messagesToLoad.length,
          totalInMemory: finalMessages.length,
          totalInFile,
          offset: newOffset,
          hasMore,
        });
      }

      return {
        ok: true,
        messages: messagesToLoad,
        loaded: messagesToLoad.length,
        totalInMemory: finalMessages.length,
        totalInFile,
        hasMore,
        metadata: this._getProgressiveLoadMetadata(agentId),
      };
    } catch (error) {
      if (this._logger) {
        this._logger.error?.('渐进式加载失败', {
          agentId,
          error: error.message,
          stack: error.stack,
        });
      }
      return { ok: false, error: error.message };
    }
  }

  /**
   * 加载更多历史消息的便捷方法
   */
  async loadMoreHistory(agentId, count = null) {
    const config = this.progressiveLoadConfig;
    const limit = count ?? config.batchSize;

    const result = await this.loadConversationHistory(agentId, {
      offset: 0,
      limit,
      direction: 'older',
    });

    if (result.ok) {
      return {
        ok: true,
        loaded: result.loaded,
        hasMore: result.hasMore,
        totalInMemory: result.totalInMemory,
        totalInFile: result.totalInFile,
      };
    }

    return result;
  }

  /**
   * 检查是否还有更多历史消息可以加载
   */
  hasMoreHistory(agentId, options = {}) {
    const config = this.progressiveLoadConfig;
    if (!config.enabled) {
      return { ok: false, error: 'progressive_load_not_enabled' };
    }

    const metadata = this._getProgressiveLoadMetadata(agentId);
    const direction = options.direction ?? 'older';

    if (config.maxHistoryMessages > 0 && metadata.loadedCount >= config.maxHistoryMessages) {
      return { ok: true, hasMore: false };
    }

    if (metadata.totalInFile === 0) {
      return { ok: true, hasMore: false };
    }

    if (direction === 'older') {
      const hasMore = metadata.loadedRange?.start > 0;
      return { ok: true, hasMore };
    } else {
      const hasMore = metadata.loadedRange?.end < metadata.totalInFile;
      return { ok: true, hasMore };
    }
  }

  /**
   * 获取渐进式加载的元数据
   */
  getProgressiveLoadMetadata(agentId) {
    return this._getProgressiveLoadMetadata(agentId);
  }

  /**
   * 重置渐进式加载的元数据
   */
  resetProgressiveLoadMetadata(agentId) {
    this._progressiveLoadMetadata.delete(agentId);
  }

  /**
   * 获取渐进式加载的元数据（内部方法）
   * @private
   */
  _getProgressiveLoadMetadata(agentId) {
    return (
      this._progressiveLoadMetadata.get(agentId) ?? {
        loadedCount: 0,
        totalInFile: 0,
        loadedRange: null,
        lastLoadTime: null,
      }
    );
  }

  /**
   * 更新渐进式加载的元数据（内部方法）
   * @private
   */
  _updateProgressiveLoadMetadata(agentId, updates) {
    const current = this._getProgressiveLoadMetadata(agentId);
    const updated = { ...current, ...updates };
    this._progressiveLoadMetadata.set(agentId, updated);
  }

  /**
   * 合并消息（去重）
   * @private
   */
  _mergeMessages(currentMessages, newMessages, direction) {
    const existingKeys = new Set();
    for (const msg of currentMessages) {
      const key = this._generateMessageKey(msg);
      existingKeys.add(key);
    }

    const uniqueNewMessages = newMessages.filter((msg) => {
      const key = this._generateMessageKey(msg);
      return !existingKeys.has(key);
    });

    if (direction === 'older') {
      return [...uniqueNewMessages, ...currentMessages];
    } else {
      return [...currentMessages, ...uniqueNewMessages];
    }
  }

  /**
   * 生成消息的唯一标识
   * @private
   */
  _generateMessageKey(message) {
    const role = message.role ?? '';
    const content = message.content ?? '';
    const timestamp = message.timestamp ?? '';
    return role + ':' + content.substring(0, 100) + ':' + timestamp;
  }

  /**
   * 确保系统提示词在第一位
   * @private
   */
  _ensureSystemPromptFirst(messages) {
    if (!Array.isArray(messages) || messages.length === 0) {
      return messages;
    }

    const systemPromptIndex = messages.findIndex((msg) => msg.role === 'system');

    if (systemPromptIndex <= 0) {
      return messages;
    }

    const systemPrompt = messages[systemPromptIndex];
    const withoutSystemPrompt = messages.filter((_, index) => index !== systemPromptIndex);
    return [systemPrompt, ...withoutSystemPrompt];
  }

  // ==================== 用户通知 API ====================

  /**
   * 向用户发送边界情况通知
   * @param {string} agentId - 智能体ID
   * @param {string} type - 通知类型
   * @param {object} data - 通知数据（用于填充模板）
   * @returns {{sent: boolean, reason?: string}} 发送结果
   */
  notifyUser(agentId, type, data = {}) {
    // 检查是否启用通知
    if (!this.userNotificationConfig.enabled) {
      return { sent: false, reason: 'notifications_disabled' };
    }

    // 检查通知限流
    const notificationKey = `${agentId}:${type}`;
    const now = Date.now();
    const lastNotification = this._notificationHistory.get(notificationKey);

    if (lastNotification) {
      const timeSinceLastNotification = now - lastNotification.lastTime;
      if (timeSinceLastNotification < this.userNotificationConfig.throttleMs) {
        // 在限流期内，增加计数但不发送通知
        lastNotification.count++;
        return { sent: false, reason: 'throttled', count: lastNotification.count };
      }
    }

    // 获取通知模板
    const template = this.notificationTemplates[type];
    if (!template) {
      if (this._logger) {
        this._logger.warn?.('通知模板未找到', { type });
      }
      return { sent: false, reason: 'template_not_found' };
    }

    // 填充模板
    let message = template;
    for (const [key, value] of Object.entries(data)) {
      const placeholder = `{{${key.toUpperCase()}}}`;
      message = message.replace(new RegExp(placeholder, 'g'), String(value));
    }

    // 记录通知历史
    this._notificationHistory.set(notificationKey, {
      lastTime: now,
      count: 1,
    });

    // 根据配置的方式发送通知
    const methods = this.userNotificationConfig.methods || [];

    // 方式1：记录到日志
    if (methods.includes('log')) {
      if (this._logger) {
        this._logger.warn?.(`[用户通知] ${type}`, {
          agentId,
          type,
          message,
        });
      }
    }

    // 方式2：调用回调函数
    if (
      methods.includes('callback') &&
      typeof this.userNotificationConfig.callback === 'function'
    ) {
      try {
        this.userNotificationConfig.callback(agentId, type, message, data);
      } catch (error) {
        if (this._logger) {
          this._logger.error?.('通知回调函数执行失败', {
            agentId,
            type,
            error: error.message,
          });
        }
      }
    }

    return { sent: true, method: methods.join(',') };
  }

  /**
   * 设置用户通知配置
   * @param {{enabled?:boolean, throttleMs?:number, methods?:string[], callback?:function}} config
   */
  setUserNotificationConfig(config) {
    this.userNotificationConfig = { ...this.userNotificationConfig, ...config };
  }

  /**
   * 设置通知消息模板
   * @param {object} templates
   */
  setNotificationTemplates(templates) {
    this.notificationTemplates = { ...this.notificationTemplates, ...templates };
  }

  /**
   * 获取通知历史记录
   * @param {string} [agentId] - 可选，筛选特定智能体的通知历史
   * @returns {Array<{agentId:string, type:string, lastTime:number, count:number}>}
   */
  getNotificationHistory(agentId = null) {
    const history = [];

    for (const [key, value] of this._notificationHistory.entries()) {
      const [keyAgentId, keyType] = key.split(':');

      if (agentId && keyAgentId !== agentId) {
        continue;
      }

      history.push({
        agentId: keyAgentId,
        type: keyType,
        lastTime: value.lastTime,
        count: value.count,
      });
    }

    return history;
  }

  /**
   * 清除通知历史记录
   * @param {string} [agentId] - 可选，只清除特定智能体的通知历史
   */
  clearNotificationHistory(agentId = null) {
    if (agentId) {
      // 清除特定智能体的所有通知历史
      for (const key of this._notificationHistory.keys()) {
        if (key.startsWith(`${agentId}:`)) {
          this._notificationHistory.delete(key);
        }
      }
    } else {
      // 清除所有通知历史
      this._notificationHistory.clear();
    }
  }
}
