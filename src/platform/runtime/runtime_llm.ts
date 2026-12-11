// @ts-nocheck
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { formatMessageForAgent } from '../utils/message/message_formatter.js';
import { formatTaskBrief } from '../utils/message/task_brief.js';
import { ContextAssembler } from './context_assembler.js';
import { TurnDraftBuilder, closeConversationTurn, ConversationTurnOutcome } from './conversation_turns.js';
import { createContextRecordsFromMessages } from './context_records.js';
import { TurnCompressionManager } from './turn_compression_manager.js';
import { serializeErrorDetails, normalizeErrorNotification } from '../utils/error_details.js';

/**
 * RuntimeLlm: LLM 交互模块
 *
 * 职责：
 * - LLM 调用 (_handleWithLlm, _doLlmProcessing)
 * - 上下文构建 (_buildSystemPromptForAgent, _formatMessageForLlm, _ensureConversation)
 * - 错误处理 (_sendErrorNotificationToParent)
 * - 发送者信息 (_getSenderInfo)
 *
 * 设计原则：
 * - 封装所有 LLM 交互相关逻辑
 * - 通过 Runtime 实例访问必要的服务
 * - 保持接口简洁明确
 *
 * Requirements: 3.2, 7.1, 7.2
 */
/**
 * 把 provider 返回的错误对象格式化为可读文本，避免出现 "[object Object]"。
 * @param {unknown} error
 * @returns {string}
 */
function formatProviderError(error) {
  if (error === null || error === undefined) {return 'unknown provider error';}
  if (typeof error === 'string') {return error;}
  if (error instanceof Error) {return error.message;}
  if (typeof error === 'object') {
    const message = error.message ?? error.error?.message;
    if (typeof message === 'string' && message) {return message;}
    try {
      return JSON.stringify(error);
    } catch {
      return String(error);
    }
  }
  return String(error);
}

export class RuntimeLlm {
  /**
   * @param {any} runtime - Runtime 实例
   */
  constructor(runtime) {
    this.runtime = runtime;
    this._contextAssembler = new ContextAssembler({
      logger: runtime?.log ?? null,
      budget: runtime?.contextBudget ?? runtime?.config?.contextBudget ?? {}
    });
    this._turnDraftBuilder = new TurnDraftBuilder();
    this._turnCompressionManager = runtime?.turnCompressionManager ?? (
      runtime?.turnCompressionSummarizer
        ? new TurnCompressionManager({
          conversationManager: runtime?._conversationManager,
          summarizer: runtime.turnCompressionSummarizer,
          logger: runtime?.log ?? null
        })
        : null
    );
  }

  /**
   * 使用 LLM 处理一条消息，并通过工具调用驱动平台动作。
   * @param {any} ctx - 智能体上下文
   * @param {any} message - 消息对象
   * @returns {Promise<void>}
   */
  async handleWithLlm(ctx, message) {
    const agentId = ctx.agent?.id ?? null;
    if (!agentId) {
      void this.runtime.log.error('智能体ID缺失，无法处理消息');
      return;
    }
    ctx.currentMessage = message;

    const taskId = message?.taskId ?? this.runtime._getTaskIdForAgent?.(agentId) ?? null;
    if (taskId && this.runtime.taskStateManager) {
      this.runtime.taskStateManager.touchTask(taskId);
    }
    const rawWorkspacePath = taskId
      ? this.runtime.workspaceManager?.getWorkspacePath?.(taskId)
        ?? this.runtime._taskWorkspaces?.get?.(taskId)
      : this.runtime.workspaceManager?.getWorkspacePath?.('root');
    const workspacePath = path.resolve(rawWorkspacePath || process.cwd());
    const binding = agentId === 'root'
      ? this.runtime.agentLoopRegistry?.resolveRootBinding?.()
      : (() => {
          const agent = this.runtime.org?.getAgent?.(agentId);
          if (!agent?.agentLoopId || !agent?.agentLoopServiceId) {
            throw new Error(`agent_loop_binding_missing: ${agentId}`);
          }
          return { agentLoopId: agent.agentLoopId, serviceId: agent.agentLoopServiceId };
        })();
    if (!binding) {throw new Error(`agent_loop_binding_missing: ${agentId}`);}
    const adapter = this.runtime.agentLoopRegistry?.getAdapter?.(binding.agentLoopId);
    if (!adapter) {throw new Error(`agent_loop_adapter_unavailable: ${binding.agentLoopId}`);}
    try {
      await adapter.execute({
        runtimeLlm: this,
        ctx,
        message,
        agentId,
        serviceId: binding.serviceId,
        workspacePath,
      });
    } catch (error) {
      if (
        binding.agentLoopId !== 'provider'
        && await this.tryConfiguredProviderFallback(ctx, message, agentId, {
          error,
          reason: 'provider_backend_start_failed',
        })
      ) {return;}
      throw error;
    }
  }

  async handleWithRuntimeManagedProvider(ctx, message, agentId, serviceId) {
    const llmClient = this.runtime.getLlmClientForService?.(serviceId) ?? null;
    if (!llmClient) {
      void this.runtime.log.error('LLM客户端未配置，无法处理消息', { agentId });
      return;
    }

    // 检查上下文是否超过硬性限制
    const contextStatus = this.runtime._conversationManager.getContextStatus(agentId);
    if (contextStatus.status === 'exceeded') {
      void this.runtime.log.error('上下文已超过硬性限制，拒绝 LLM 调用', {
        agentId,
        usedTokens: contextStatus.usedTokens,
        maxTokens: contextStatus.maxTokens,
        usagePercent: `${(contextStatus.usagePercent * 100).toFixed(1)  }%`
      });

      // 向父智能体发送错误通知
      await this.sendErrorNotificationToParent(agentId, message, {
        errorType: 'context_exceeded',
        message: `智能体 ${agentId} 的上下文已超过硬性限制 (${contextStatus.usedTokens}/${contextStatus.maxTokens} tokens)`,
        usedTokens: contextStatus.usedTokens,
        maxTokens: contextStatus.maxTokens,
        usagePercent: contextStatus.usagePercent
      });

      return;
    }

    const isNewConversation = !this.runtime._conversations.has(agentId);
    const systemPrompt = this.buildSystemPromptForAgent(ctx, { isNewConversation });

    // 【Root 智能体特殊处理】使用差异化的上下文构建策略
    let conv;
    if (agentId === 'root' && this.runtime._rootContextBuilder) {
      // 使用 Root 上下文构建器
      const maxTokens = Math.floor(contextStatus.maxTokens * 0.5); // 窗口的 50%
      conv = await this.runtime._rootContextBuilder.buildContext(message, systemPrompt, maxTokens);

      void this.runtime.log.info?.('使用 Root 专用上下文构建器', {
        agentId,
        contextLength: conv.length,
        maxTokens
      });
    } else {
      // 其他智能体使用原有逻辑
      conv = this.ensureConversation(agentId, systemPrompt);
    }

    await this.doLlmProcessing(ctx, message, conv, agentId, llmClient, { pinnedClient: true });
  }

  /**
   * 解析 LLM 未显式调用 send_message 时自动回复的目标。
   *
   * 【规则】
   * - root 是用户的代理，始终回复 user
   * - 其他智能体优先回复触发本轮的发送者（通常是派任务的上级）
   * - 发送者不可达或是自己（如延迟提醒）时回退到父智能体
   * - 都不可达时兜底 user
   *
   * @param {string} agentId - 当前智能体 ID
   * @param {any} message - 触发本轮处理的消息
   * @returns {string} 目标智能体 ID
   */
  resolveAutoReplyTarget(agentId, message) {
    if (!agentId || agentId === 'root') {
      return 'user';
    }
    const agents = this.runtime._agents;
    const isReachable = (id) =>
      typeof id === 'string' && id.length > 0 && id !== agentId && (id === 'user' || Boolean(agents?.has?.(id)));
    const from = message?.from;
    if (isReachable(from)) {
      return from;
    }
    const parentAgentId = this.runtime._agentMetaById?.get?.(agentId)?.parentAgentId ?? null;
    if (isReachable(parentAgentId)) {
      return parentAgentId;
    }
    return 'user';
  }

  async handleWithProviderManagedBackend(ctx, message, agentId, backend, resolvedWorkspacePath = null) {
    const taskStartTime = Date.now();
    const taskId = message?.taskId ?? this.runtime._getTaskIdForAgent?.(agentId) ?? null;
    const turnDraft = this._turnDraftBuilder.create({
      agentId,
      taskId,
      trigger: {
        type: message?.from === 'user' ? 'user_input' : message?.from ? 'agent_input' : 'runtime_resume',
        messageId: message?.id ?? null,
        sourceId: message?.from ?? null
      }
    });
    const isNewConversation = !this.runtime._conversations.has(agentId);
    const systemPrompt = this.buildSystemPromptForAgent(ctx, { isNewConversation });
    const conv = this.ensureConversation(agentId, systemPrompt);
    const turnMessageStartIndex = conv.length;
    const userContent = this.formatMessageForLlm(ctx, message);
    conv.push({ role: 'user', content: userContent });

    const workspacePath = resolvedWorkspacePath || (taskId
      ? this.runtime.workspaceManager?.getWorkspacePath?.(taskId)
        ?? this.runtime._taskWorkspaces?.get?.(taskId)
        ?? process.cwd()
      : process.cwd());
    const input = [{ type: 'text', text: userContent }];
    for (const attachment of message?.payload?.attachments ?? []) {
      const attachmentPath = attachment?.path ?? attachment?.localPath ?? attachment?.absolutePath;
      if (typeof attachmentPath !== 'string' || !attachmentPath) {continue;}
      input.push({
        type: attachment?.type === 'image' ? 'image' : 'file',
        path: attachmentPath,
        ...(attachment?.mimeType ? { mimeType: attachment.mimeType } : {})
      });
    }

    let revokeContext = () => undefined;
    let opened = null;
    // 恢复失败后走“采纳”时携带的近期对话摘要：新会话没有对端上下文，靠它续上。
    let adoptedSummary = '';
    let failureStage = 'open_or_attach';
    try {
      // 走 Agent 宿主的控制方法：打开会话（恢复三态）→ 提示（受理前确认绑定）。
      const hostService = this.runtime.agentHostService;
      if (!hostService) {
        throw new Error('agent_host_unavailable: Agent 宿主未启动');
      }
      opened = await hostService.openOrAttach({
        agentId,
        serviceId: backend.serviceId,
        backend,
        workspacePath,
        systemPrompt,
        metadata: { taskId }
      });
      if (opened.recovery.error) {
        // 恢复失败（例如对端仍把上次会话标记为 active 的残留状态）：
        // 平台自己持有完整会话历史，带摘要走“采纳”接管成新绑定；
        // 一点历史都没有时才显式报错，绝不静默新建。
        adoptedSummary = this._buildAdoptionContextSummary(agentId);
        if (!adoptedSummary) {
          throw new Error(opened.recovery.error, { cause: opened.recovery.errorDetails });
        }
        failureStage = 'adopt_session';
        await hostService.adopt(opened.sessionId, {
          contextSummary: adoptedSummary,
          workspacePath,
          systemPrompt
        });
        void this.runtime.log?.warn?.('会话恢复失败，已带近期摘要采纳新会话', {
          agentId,
          sessionId: opened.sessionId,
          recoveryError: opened.recovery.error,
          transport: backend.transport
        });
      }
      void this.runtime.loggerRoot?.logAgentLifecycleEvent?.('agent_session_opened', {
        agentId,
        sessionId: opened.sessionId,
        recovery: opened.recovery.outcome,
        transport: backend.transport
      });
      revokeContext = this.runtime.bindAgentBackendContext?.(agentId, ctx, taskId) ?? (() => undefined);
      this.runtime._state.setAgentComputeStatus(agentId, 'waiting_llm');
      // 采纳的新会话没有对端上下文：本轮输入前面带上近期摘要，让对话接得上。
      const promptInput = adoptedSummary
        ? [
            {
              ...input[0],
              text: `【会话恢复】前一会话未能接续，以下是近期对话摘要：\n\n${adoptedSummary}\n\n【本轮输入】\n${input[0]?.text ?? ''}`
            },
            ...input.slice(1)
          ]
        : input;
      failureStage = 'prompt';
      const result = await hostService.sendPrompt(opened.sessionId, {
        input: promptInput,
        taskId,
        metadata: {
          messageId: message?.id ?? null,
          sourceId: message?.from ?? null
        }
      });
      if (result.status === 'failed') {
        throw new Error(`Provider turn failed: ${formatProviderError(result.error)}`, {
          cause: result.errorDetails ?? result.error,
        });
      }

      const stopped = ['stopped', 'stopping', 'terminating'].includes(
        this.runtime._state.getAgentComputeStatus(agentId)
      );
      const outcome = stopped || result.status === 'interrupted'
        ? ConversationTurnOutcome.INTERRUPTED
        : result.status === 'completed'
          ? ConversationTurnOutcome.REPLIED
          : ConversationTurnOutcome.FAILED;
      const content = typeof result.content === 'string' ? result.content : '';
      if (content) {conv.push({ role: 'assistant', content });}

      if (result.usage) {
        const promptTokens = result.usage.inputTokens ?? 0;
        const completionTokens = result.usage.outputTokens ?? 0;
        this.runtime._conversationManager.updateTokenUsage(agentId, {
          promptTokens,
          completionTokens,
          totalTokens: result.usage.totalTokens ?? promptTokens + completionTokens
        });
      }

      if (outcome === ConversationTurnOutcome.REPLIED && content.trim()) {
        const targetId = this.resolveAutoReplyTarget(agentId, message);
        const sendResult = ctx.tools.sendMessage({
          to: targetId,
          from: agentId,
          taskId,
          payload: { text: content.trim() }
        });
        void this.runtime.loggerRoot?.logAgentLifecycleEvent?.('agent_message_sent', {
          agentId,
          messageId: sendResult?.messageId ?? null,
          to: targetId,
          taskId,
          autoSent: true,
          transport: backend.transport
        });
      }

      const duration = Date.now() - taskStartTime;
      if (outcome === ConversationTurnOutcome.REPLIED) {
        void this._recordExperience(agentId, message, [], true, content.trim(), duration);
      } else if (outcome === ConversationTurnOutcome.FAILED) {
        await this.sendErrorNotificationToParent(agentId, message, {
          errorType: 'llm_call_failed',
          message: `CLI Agent 调用失败: ${result.error ?? 'provider turn failed'}`
        });
      }
      await this._persistClosedTurn(agentId, turnDraft, conv.slice(turnMessageStartIndex), {
        outcome,
        message,
        metadata: {
          durationMs: duration,
          transport: backend.transport,
          providerSessionId: opened?.providerSessionId ?? null,
          providerTurnId: result.turnId ?? null,
          usage: result.usage ?? null,
          providerStatus: result.status
        }
      });
    } catch (error) {
      const errorType = error?.name ?? 'UnknownError';
      const errorMessage = error?.message ?? String(error);
      const errorDetails = serializeErrorDetails(error, {
        stage: failureStage, agentId, taskId, originalMessageId: message?.id ?? null,
        serviceId: backend.serviceId, transport: backend.transport, workspacePath,
        configuredServiceId: this.runtime.org?.getAgent?.(agentId)?.agentLoopServiceId ?? null,
        sessionId: opened?.sessionId ?? null,
        providerSessionId: opened?.providerSessionId ?? opened?.recovery?.providerSessionId ?? null,
        recoveryError: failureStage === 'adopt_session'
          ? opened?.recovery?.errorDetails ?? opened?.recovery?.error
          : undefined,
        durationMs: Date.now() - taskStartTime,
      });
      const outcome = errorType === 'AbortError'
        ? ConversationTurnOutcome.INTERRUPTED
        : ConversationTurnOutcome.FAILED;
      void this.runtime.log.error('CLI Agent 调用失败', {
        agentId,
        taskId,
        messageId: message?.id ?? null,
        transport: backend.transport,
        error
      });
      if (outcome === ConversationTurnOutcome.FAILED) {
        const fallbackServiceId = this.runtime.getAgentBackendFallbackServiceId?.(agentId) ?? null;
        const fallbackClient = fallbackServiceId
          ? this.runtime.getLlmClientForService?.(fallbackServiceId)
          : null;
        if (fallbackClient) {
          await this._persistClosedTurn(agentId, turnDraft, [], {
            outcome: ConversationTurnOutcome.FAILED,
            message,
            metadata: {
              durationMs: Date.now() - taskStartTime,
              transport: backend.transport,
              providerSessionId: opened?.providerSessionId ?? null,
              errorType,
              errorMessage,
              errorDetails,
              fallbackInitiated: true,
              fallbackServiceId,
              contextBoundary: 'society-persisted-projection-only'
            }
          });
          conv.splice(turnMessageStartIndex);
          revokeContext();
          revokeContext = () => undefined;
          void this.runtime.log.warn('CLI Agent 失败，切换到配置的 API fallback', {
            agentId,
            fallbackServiceId,
            contextBoundary: 'society-persisted-projection-only'
          });
          await this.doLlmProcessing(ctx, message, conv, agentId, fallbackClient, { pinnedClient: true });
          return;
        }
        await this.sendErrorNotificationToParent(agentId, message, {
          errorType: 'llm_call_failed',
          message: `CLI Agent 调用失败: ${errorMessage}`,
          originalError: errorMessage,
          errorName: errorType,
          errorDetails,
        });
      }
      await this._persistClosedTurn(agentId, turnDraft, conv.slice(turnMessageStartIndex), {
        outcome,
        message,
        metadata: {
          durationMs: Date.now() - taskStartTime,
          transport: backend.transport,
          providerSessionId: opened?.providerSessionId ?? null,
          errorType,
          errorMessage,
          errorDetails,
        }
      });
    } finally {
      revokeContext();
      if (!['stopped', 'terminating'].includes(this.runtime._state.getAgentComputeStatus(agentId))) {
        this.runtime._state.setAgentComputeStatus(agentId, 'idle');
      }
    }
  }

  async tryConfiguredProviderFallback(ctx, message, agentId, failure = {}) {
    const fallbackServiceId = this.runtime.getAgentBackendFallbackServiceId?.(agentId) ?? null;
    const fallbackClient = fallbackServiceId
      ? this.runtime.getLlmClientForService?.(fallbackServiceId)
      : null;
    if (!fallbackClient) {return false;}
    const boundaryDraft = this._turnDraftBuilder.create({
      agentId,
      taskId: message?.taskId ?? null,
      trigger: {
        type: message?.from === 'user' ? 'user_input' : message?.from ? 'agent_input' : 'runtime_resume',
        messageId: message?.id ?? null,
        sourceId: message?.from ?? null
      }
    });
    await this._persistClosedTurn(agentId, boundaryDraft, [], {
      outcome: ConversationTurnOutcome.FAILED,
      message,
      metadata: {
        reason: failure.reason ?? 'provider_unavailable',
        errorMessage: failure.error?.message ?? String(failure.error ?? ''),
        errorDetails: serializeErrorDetails(failure.error ?? failure.reason, {
          stage: 'provider_fallback', agentId, fallbackServiceId,
        }),
        fallbackInitiated: true,
        fallbackServiceId,
        contextBoundary: 'society-persisted-projection-only'
      }
    });
    void this.runtime.log.warn('CLI Agent 不可用，使用配置的 API fallback', {
      agentId,
      fallbackServiceId,
      contextBoundary: 'society-persisted-projection-only'
    });
    const isNewConversation = !this.runtime._conversations.has(agentId);
    const systemPrompt = this.buildSystemPromptForAgent(ctx, { isNewConversation });
    const conv = this.ensureConversation(agentId, systemPrompt);
    await this.doLlmProcessing(ctx, message, conv, agentId, fallbackClient, { pinnedClient: true });
    return true;
  }

  /**
   * 执行 LLM 处理循环（内部方法）。
   * @param {any} ctx - 智能体上下文
   * @param {any} message - 消息对象
   * @param {any[]} conv - 对话历史
   * @param {string|null} agentId - 智能体ID
   * @param {any} _llmClient - 要使用的 LLM 客户端（未使用，保留参数兼容性）
   * @returns {Promise<void>}
   * @private
   */
  async doLlmProcessing(ctx, message, conv, agentId, _llmClient, options = {}) {
    // 记录任务开始时间（用于记忆系统）
    const taskStartTime = Date.now();
    const toolExecutionHistory = [];
    const turnDraft = this._turnDraftBuilder.create({
      agentId,
      taskId: message?.taskId ?? null,
      trigger: {
        type: message?.from === 'user' ? 'user_input' : message?.from ? 'agent_input' : 'runtime_resume',
        messageId: message?.id ?? null,
        sourceId: message?.from ?? null
      }
    });
    const turnMessageStartIndex = conv.length;

    // 在用户消息中注入上下文状态提示
    const contextStatusPrompt = this.runtime._conversationManager.buildContextStatusPrompt(agentId);
    const userContent = this.formatMessageForLlm(ctx, message) + contextStatusPrompt;
    conv.push({ role: 'user', content: userContent });

    // 检查上下文长度并在超限时发出警告
    this.checkContextAndWarn(agentId);

    // 【新增】在 LLM 调用前检查并压缩上下文
    await this._ensureContextWithinLimit(agentId, conv);

    // 获取该智能体可用的工具定义（按角色过滤，减少 token 消耗）
    const tools = this.runtime.getToolDefinitionsForAgent(agentId);
    for (let i = 0; i < this.runtime.maxToolRounds; i += 1) {
      let msg = null;
      try {
        const llmMeta = {
          agentId: ctx.agent?.id ?? null,
          roleId: ctx.agent?.roleId ?? null,
          roleName: ctx.agent?.roleName ?? null,
          messageId: message?.id ?? null,
          messageFrom: message?.from ?? null,
          taskId: message?.taskId ?? null,
          round: i + 1
        };
        void this.runtime.log.info('请求 LLM', llmMeta);
        // 设置状态为等待LLM响应
        this.runtime._state.setAgentComputeStatus(agentId, 'waiting_llm');

        const modelMessages = this._contextAssembler.assembleForModel(conv, {
          agentId,
          taskId: message?.taskId ?? null,
          turnId: turnDraft.id,
          turns: this.runtime._conversationManager?.getConversationTurns?.(agentId) ?? [],
          contextRecords: this.runtime._conversationManager?.getContextRecords?.(agentId) ?? [],
          compressionSummaries: this.runtime._conversationManager?.getCompressionSummaries?.(agentId) ?? [],
          currentTurnStartIndex: turnMessageStartIndex,
          systemMessageCount: conv.filter((item) => item?.role === 'system').length,
          ...(this.runtime.contextBudget ?? this.runtime.config?.contextBudget ?? {})
        });

        // 使用故障转移机制进行 LLM 调用
        const callClient = (client) => {
          return client.chat({ messages: modelMessages, tools, meta: {
              ...llmMeta,
              originalConversationLength: conv.length,
              modelConversationLength: modelMessages.length,
              contextAssembly: 'structured_turn_v1'
            } });
        };
        msg = options.pinnedClient
          ? await callClient(_llmClient)
          : await this.runtime.callLlmWithFallback(agentId, callClient, { maxRetries: 3 });

        // 检查智能体状态：如果已被停止，丢弃响应
        const statusAfterLlm = this.runtime._state.getAgentComputeStatus(agentId);
        if (statusAfterLlm === 'stopped') {
          void this.runtime.log.info('智能体已停止，丢弃 LLM 响应', {
            agentId,
            status: statusAfterLlm,
            messageId: message?.id ?? null
          });
          await this._persistClosedTurn(agentId, turnDraft, conv.slice(turnMessageStartIndex), {
            outcome: ConversationTurnOutcome.INTERRUPTED,
            message,
            metadata: { reason: 'agent_stopped_after_llm' }
          });
          return; // 丢弃响应，结束处理
        }

        // LLM响应后设置为处理中
        this.runtime._state.setAgentComputeStatus(agentId, 'processing');
      } catch (err) {
        const failedTurnMessages = conv.slice(turnMessageStartIndex);
        // 改进的异常处理：区分不同类型的错误
        this.runtime._state.setAgentComputeStatus(agentId, 'idle');

        // 打印完整的原始错误信息（包含堆栈和行号）
        void this.runtime.log.error('LLM 调用失败', {
          agentId: ctx.agent?.id ?? null,
          messageId: message?.id ?? null,
          taskId: message?.taskId ?? null,
          round: i + 1,
          error: err // 直接传递原始错误对象，让日志系统处理
        });

        const text = err && typeof err.message === 'string' ? err.message : String(err ?? 'unknown error');
        const errorType = err?.name ?? 'UnknownError';

        // 从对话历史中移除导致失败的用户消息，避免下次调用时再次发送
        if (i === 0 && conv.length > 0 && conv[conv.length - 1].role === 'user') {
          conv.pop();
          void this.runtime.log.info('已从对话历史中移除导致失败的用户消息', {
            agentId: ctx.agent?.id ?? null,
            messageId: message?.id ?? null
          });
        }

        // 根据错误类型决定处理策略
        if (errorType === 'AbortError') {
          // 中断错误：记录日志但不停止整个系统
          void this.runtime.log.info('LLM 调用被用户中断，智能体将继续处理其他消息', {
            agentId: ctx.agent?.id ?? null,
            messageId: message?.id ?? null,
            taskId: message?.taskId ?? null
          });

          // 不发送通知消息（根据需求 2.4）

          await this._persistClosedTurn(agentId, turnDraft, failedTurnMessages, {
            outcome: ConversationTurnOutcome.INTERRUPTED,
            message,
            metadata: { errorType, errorMessage: text }
          });
          return; // 结束当前消息处理，但不停止整个系统
        }
          // 其他错误：记录详细信息，向父智能体发送错误通知，但不停止系统
          void this.runtime.log.error('LLM 调用遇到非中断错误', {
            agentId: ctx.agent?.id ?? null,
            messageId: message?.id ?? null,
            taskId: message?.taskId ?? null,
            errorType,
            errorMessage: text,
            willContinueProcessing: true
          });

          // 向父智能体发送错误通知
          await this.sendErrorNotificationToParent(agentId, message, {
            errorType: 'llm_call_failed',
            message: `LLM 调用失败: ${text}`,
            originalError: text,
            errorName: errorType,
            errorDetails: serializeErrorDetails(err, {
              stage: 'llm_call', agentId, taskId: message?.taskId ?? null,
              originalMessageId: message?.id ?? null,
            }),
          });

          await this._persistClosedTurn(agentId, turnDraft, failedTurnMessages, {
            outcome: ConversationTurnOutcome.FAILED,
            message,
            metadata: { errorType, errorMessage: text, errorDetails: serializeErrorDetails(err) }
          });
          return; // 结束当前消息处理，但不停止整个系统
      }
      if (!msg) {
        this.runtime._state.setAgentComputeStatus(agentId, 'idle');
        await this._persistClosedTurn(agentId, turnDraft, conv.slice(turnMessageStartIndex), {
          outcome: ConversationTurnOutcome.FAILED,
          message,
          metadata: { reason: 'empty_llm_response' }
        });
        return;
      }

      // 更新 token 使用统计（基于 LLM 返回的实际值）
      if (agentId && msg._usage) {
        this.runtime._conversationManager.updateTokenUsage(agentId, msg._usage);
        const status = this.runtime._conversationManager.getContextStatus(agentId);
        void this.runtime.log.debug('更新上下文 token 使用统计', {
          agentId,
          promptTokens: msg._usage.promptTokens,
          completionTokens: msg._usage.completionTokens,
          totalTokens: msg._usage.totalTokens,
          usagePercent: `${(status.usagePercent * 100).toFixed(1)  }%`,
          status: status.status
        });

        // 如果更新后超过硬性限制，记录警告（下次调用时会被拒绝）
        if (status.status === 'exceeded') {
          void this.runtime.log.warn('上下文已超过硬性限制，下次 LLM 调用将被拒绝', {
            agentId,
            usedTokens: status.usedTokens,
            maxTokens: status.maxTokens,
            usagePercent: `${(status.usagePercent * 100).toFixed(1)  }%`
          });
        }
      }

      conv.push(msg);

      const toolCalls = msg.tool_calls ?? [];

      void this.runtime.log.info('处理 LLM 返回的工具调用', {
        agentId: ctx.agent?.id ?? null,
        round: i + 1,
        toolCallsCount: toolCalls.length,
        toolCallsSample: toolCalls.slice(0, 2).map(tc => ({
          id: tc.id,
          type: tc.type,
          hasFunction: !!tc.function,
          functionName: tc.function?.name,
          functionType: typeof tc.function
        })),
        msgToolCallsType: typeof msg.tool_calls,
        msgToolCallsLength: msg.tool_calls?.length
      });

      if (!toolCalls || toolCalls.length === 0) {
        // 检测 LLM 是否在文本中描述了工具调用意图但没有实际调用
        const content = msg.content ?? '';
        const toolIntentPatterns = [
          /我将.*创建/,
          /让我.*创建/,
          /我需要.*创建/,
          /我会.*创建/,
          /首先.*创建/,
          /create_role/i,
          /spawn_agent_with_task/i,
          /send_message/i,
          /我将.*调用/,
          /让我.*调用/,
          /我要.*调用/
        ];
        const hasToolIntent = toolIntentPatterns.some(pattern => pattern.test(content));

        // 检测询问模式（智能体询问是否应该执行某操作）
        const questionPatterns = [
          /需要我.*吗？?/,
          /是否需要.*吗？?/,
          /要我.*吗？?/,
          /我是否应该/,
          /我应该.*吗？?/,
          /要不要.*吗？?/,
          /可以.*吗？?/
        ];
        const hasQuestionPattern = questionPatterns.some(pattern => pattern.test(content));

        if (hasToolIntent && i < this.runtime.maxToolRounds - 1) {
          // LLM 描述了工具调用意图但没有实际调用，添加提示并重试
          void this.runtime.log.warn('检测到 LLM 描述了工具调用意图但未实际调用，添加提示重试', {
            agentId: ctx.agent?.id ?? null,
            round: i + 1,
            contentPreview: content.substring(0, 200)
          });

          conv.push({
            role: 'user',
            content: '【系统提示】你刚才描述了想要执行的操作，但没有实际调用工具函数。请注意：你必须通过 tool_calls 调用工具函数来执行操作，而不是在文本中描述。例如，如果你想创建角色，请直接调用 create_role 工具；如果你想创建智能体，请直接调用 spawn_agent_with_task 工具。请立即调用相应的工具函数来执行你描述的操作。'
          });
          continue; // 继续下一轮，让 LLM 重新生成带 tool_calls 的响应
        }

        if (hasQuestionPattern && i < this.runtime.maxToolRounds - 1) {
          // LLM 在询问是否应该执行操作，这是不必要的询问
          void this.runtime.log.warn('检测到 LLM 发起询问，这违反了立即行动原则', {
            agentId: ctx.agent?.id ?? null,
            round: i + 1,
            contentPreview: content.substring(0, 200)
          });

          conv.push({
            role: 'user',
            content: '【系统提示】检测到你在询问是否应该执行某操作。请注意：根据立即行动原则，你应该直接执行操作而不是询问。判断任务目标明确后，立即调用相应的工具函数执行。例如：需要创建前端工程师就立即调用 create_role 和 spawn_agent_with_task；需要编码就立即使用编码工具。不要询问，直接执行！'
          });
          continue; // 继续下一轮，让 LLM 重新生成直接执行的响应
        }

        // 没有工具调用但有文本内容，自动回复给触发本轮的发送者（root 回复 user）
        if (content.trim()) {
          const currentAgentId = ctx.agent?.id ?? 'unknown';
          const targetId = this.resolveAutoReplyTarget(currentAgentId, message);
          const currentTaskId = ctx.currentMessage?.taskId ?? null;

          void this.runtime.log.info('LLM 返回纯文本无 tool_calls，自动发送消息', {
            agentId: currentAgentId,
            targetId,
            contentPreview: content.substring(0, 100)
          });

          const sendResult = ctx.tools.sendMessage({
            to: targetId,
            from: currentAgentId,
            taskId: currentTaskId,
            payload: { text: content.trim() }
          });

          // 记录智能体发送消息的生命周期事件
          void this.runtime.loggerRoot.logAgentLifecycleEvent('agent_message_sent', {
            agentId: currentAgentId,
            messageId: sendResult?.messageId ?? null,
            to: targetId,
            taskId: currentTaskId,
            autoSent: true
          });
        }

        // 没有工具调用，处理完成，重置为空闲状态
        this.runtime._state.setAgentComputeStatus(agentId, 'idle');

        // 记录任务经历（成功完成）
        const duration = Date.now() - taskStartTime;
        void this._recordExperience(agentId, message, [], true, content.trim(), duration);

        await this._persistClosedTurn(agentId, turnDraft, conv.slice(turnMessageStartIndex), {
          outcome: ConversationTurnOutcome.REPLIED,
          message,
          metadata: {
            durationMs: duration,
            autoSent: Boolean(content.trim())
          }
        });
        return;
      }

      const toolNames = toolCalls.map((c) => c?.function?.name).filter(Boolean);
      void this.runtime.log.info('LLM 返回工具调用', {
        agentId: ctx.agent?.id ?? null,
        count: toolCalls.length,
        toolNames
      });

      // ==================== 并行工具调用优化 ====================
      // 分析工具调用之间的依赖关系，将独立的工具调用分组并行执行

      // 第一步：解析所有工具调用参数
      const parsedCalls = [];
      for (const call of toolCalls) {
        // 检查工具调用对象是否有效
        const toolName = call.function?.name;
        if (!toolName || typeof toolName !== 'string' || toolName.trim() === '') {
          void this.runtime.log.warn('跳过无效的工具调用对象（缺少工具名称）', {
            agentId: ctx.agent?.id ?? null,
            callId: call.id,
            callType: call?.type,
            callFunctionType: typeof call?.function,
            callFunctionName: call?.function?.name,
            callFunctionNameType: typeof call?.function?.name,
            call: JSON.stringify(call)
          });
          // 返回错误结果，继续处理其他工具调用
          conv.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify({
              error: '无效的工具调用',
              details: '工具调用对象缺少 function.name 字段'
            })
          });
          continue;
        }

        let args = {};
        try {
          // 验证工具调用参数的 JSON 格式有效性
          if (call.function?.arguments) {
            const argsString = call.function.arguments;

            // 尝试验证 JSON 格式
            try {
              JSON.parse(argsString);
            } catch (jsonErr) {
              const validationError = new Error(
                `工具调用参数 JSON 格式无效: ${jsonErr.message}\n`
                + `工具名称: ${toolName ?? 'unknown'}\n`
                + `参数内容: ${argsString.substring(0, 200)}${argsString.length > 200 ? '...' : ''}`
              );
              validationError.name = 'ToolArgumentValidationError';

              void this.runtime.log.error('工具调用参数验证失败', {
                agentId: ctx.agent?.id ?? null,
                toolName: toolName ?? 'unknown',
                arguments: argsString.substring(0, 500),
                callId: call.id,
                jsonError: jsonErr.message
              });

              throw validationError;
            }
          }

          args = call.function?.arguments ? JSON.parse(call.function.arguments) : {};
        } catch (parseErr) {
          // 工具参数解析失败 - 打印完整的原始错误信息
          void this.runtime.log.error('工具调用参数解析失败', {
            agentId: ctx.agent?.id ?? null,
            toolName: call.function?.name ?? 'unknown',
            arguments: call.function?.arguments ?? 'null',
            callId: call.id,
            error: parseErr // 直接传递原始错误对象
          });

          const parseError = parseErr && typeof parseErr.message === 'string' ? parseErr.message : String(parseErr ?? 'unknown parse error');

          // 返回解析错误结果，继续处理其他工具调用
          conv.push({
            role: 'tool',
            tool_call_id: call.id,
            content: JSON.stringify({
              error: '参数解析失败',
              details: parseError,
              toolName: call.function?.name ?? 'unknown'
            })
          });
          continue;
        }

        parsedCalls.push({
          call,
          toolName,
          args
        });
      }

      // 第二步：分析依赖关系并分组
      // 依赖关系分析策略：
      // 1. 参数中是否引用了之前工具调用的结果（通过 call.id 引用）
      // 2. 是否修改共享状态（如 send_message, create_role 等）
      // 3. 是否有副作用需要顺序执行
      const independentGroups = [];
      let currentGroup = [];

      // 定义有副作用的工具（需要串行执行）
      const toolsWithSideEffects = new Set([
        'spawn_agent_with_task',
        'terminate_agent',
        'create_role',
        'update_role',
        'send_message',
        'compress_context',
        'run_command'
      ]);

      for (let i = 0; i < parsedCalls.length; i++) {
        const { call, toolName, args } = parsedCalls[i];

        // 判断工具调用是否独立
        let isIndependent = true;

        // 1. 检查是否有副作用
        if (toolsWithSideEffects.has(toolName)) {
          isIndependent = false;
        }

        // 2. 检查参数中是否引用了之前工具调用的结果
        // LLM 可能在参数中引用之前的工具调用结果
        if (i > 0 && isIndependent) {
          const argsString = JSON.stringify(args);
          for (let j = 0; j < i; j++) {
            const prevCall = parsedCalls[j].call;
            // 如果参数中引用了之前工具调用的 ID，则存在依赖
            if (argsString.includes(prevCall.id)) {
              isIndependent = false;
              break;
            }
          }
        }

        // 3. 特殊工具：write_file 到相同路径需要串行
        if (toolName === 'write_file' && isIndependent) {
          const currentPath = args.path;
          for (const groupCall of currentGroup) {
            if (groupCall.toolName === 'write_file' && groupCall.args.path === currentPath) {
              isIndependent = false;
              break;
            }
          }
        }

        // 根据依赖关系决定是否开始新分组
        if (isIndependent && currentGroup.length > 0) {
          // 检查当前组是否可以容纳这个调用
          // 简单策略：如果当前组调用数量较少（<5），可以添加到当前组
          if (currentGroup.length < 5) {
            currentGroup.push({ call, toolName, args });
          } else {
            // 当前组已满，开始新组
            independentGroups.push(currentGroup);
            currentGroup = [{ call, toolName, args }];
          }
        } else if (!isIndependent) {
          // 有依赖关系，当前组结束，开始新组
          if (currentGroup.length > 0) {
            independentGroups.push(currentGroup);
          }
          currentGroup = [{ call, toolName, args }];
          // 单独成组，确保串行执行
          independentGroups.push(currentGroup);
          currentGroup = [];
        } else {
          // 第一个独立调用
          currentGroup.push({ call, toolName, args });
        }
      }

      // 添加最后一组
      if (currentGroup.length > 0) {
        independentGroups.push(currentGroup);
      }

      void this.runtime.log.debug('工具调用依赖关系分析完成', {
        totalCalls: parsedCalls.length,
        groupsCount: independentGroups.length,
        parallelGroups: independentGroups.filter(g => g.length > 1).length,
        serialGroups: independentGroups.filter(g => g.length === 1).length
      });

      // 第三步：按组执行工具调用
      for (const group of independentGroups) {
        // 在执行每个工具调用前检查智能体状态
        const statusBeforeTool = this.runtime._state.getAgentComputeStatus(agentId);
        if (statusBeforeTool === 'stopped' || statusBeforeTool === 'stopping' || statusBeforeTool === 'terminating') {
          void this.runtime.log.info('智能体已停止，跳过剩余工具调用', {
            agentId,
            status: statusBeforeTool,
            remainingGroups: independentGroups.indexOf(group),
            totalGroups: independentGroups.length
          });
          // 立即返回，不执行任何工具调用
          await this._persistClosedTurn(agentId, turnDraft, conv.slice(turnMessageStartIndex), {
            outcome: ConversationTurnOutcome.INTERRUPTED,
            message,
            metadata: {
              reason: 'agent_stopped_before_tool',
              status: statusBeforeTool
            }
          });
          return;
        }

        if (group.length === 1) {
          // 单个调用，串行执行
          const { call, toolName, args } = group[0];
          await this._executeSingleToolCall(
            ctx,
            agentId,
            message,
            msg,
            call,
            toolName,
            args,
            conv,
            toolExecutionHistory
          );
        } else {
          // 多个独立调用，并行执行
          void this.runtime.log.debug('并行执行工具调用组', {
            groupSize: group.length,
            toolNames: group.map(c => c.toolName)
          });

          const results = await Promise.allSettled(
            group.map(({ call, toolName, args }) =>
              this._executeSingleToolCall(
                ctx,
                agentId,
                message,
                msg,
                call,
                toolName,
                args,
                conv,
                toolExecutionHistory
              )
            )
          );

          // 记录并行执行结果统计
          const fulfilled = results.filter(r => r.status === 'fulfilled').length;
          const rejected = results.filter(r => r.status === 'rejected').length;

          if (rejected > 0) {
            void this.runtime.log.warn('部分并行工具调用失败', {
              groupSize: group.length,
              fulfilled,
              rejected
            });
          }
        }
      }
      if (ctx.yieldRequested) {
        ctx.yieldRequested = false;
        this.runtime._state.setAgentComputeStatus(agentId, 'idle');

        // 记录任务经历（正常yield）
        const duration = Date.now() - taskStartTime;
        void this._recordExperience(agentId, message, toolExecutionHistory, true, '任务完成（yield）', duration);

        // 设置智能体为空闲状态，保持活跃可接收新任务
        void this.runtime.agentManager.setAgentIdle(agentId).catch(err => {
          void this.runtime.log.error('设置智能体空闲状态失败', {
            agentId,
            error: err?.message ?? String(err)
          });
        });

        await this._persistClosedTurn(agentId, turnDraft, conv.slice(turnMessageStartIndex), {
          outcome: ConversationTurnOutcome.TOOL_COMPLETED,
          message,
          metadata: {
            durationMs: duration,
            yieldRequested: true,
            toolExecutionHistory
          }
        });
        return;
      }
    }

    // 工具调用循环正常结束，记录任务经历
    const duration = Date.now() - taskStartTime;
    void this._recordExperience(agentId, message, toolExecutionHistory, true, '工具调用完成', duration);
    // 工具调用轮次达到上限，重置为空闲状态
    this.runtime._state.setAgentComputeStatus(agentId, 'idle');

    // 设置智能体为空闲状态，保持活跃可接收新任务
    void this.runtime.agentManager.setAgentIdle(agentId).catch(err => {
      void this.runtime.log.error('设置智能体空闲状态失败', {
        agentId,
        error: err?.message ?? String(err)
      });
    });

    void this.runtime.log.warn('工具调用轮次达到上限，强制停止本次处理', {
      agentId: ctx.agent?.id ?? null,
      messageId: message?.id ?? null,
      maxToolRounds: this.runtime.maxToolRounds
    });

    // 向父智能体发送错误通知（需求 5.3）
    if (agentId) {
      await this.sendErrorNotificationToParent(agentId, message, {
        errorType: 'max_tool_rounds_exceeded',
        message: `智能体 ${agentId} 超过最大工具调用轮次限制 (${this.runtime.maxToolRounds})`,
        maxToolRounds: this.runtime.maxToolRounds
      });
    }

    await this._persistClosedTurn(agentId, turnDraft, conv.slice(turnMessageStartIndex), {
      outcome: ConversationTurnOutcome.FAILED,
      message,
      metadata: {
        durationMs: duration,
        reason: 'max_tool_rounds_exceeded',
        toolExecutionHistory
      }
    });
  }

  /**
   * 恢复失败后“采纳”新会话所需的上下文摘要。
   * 数据源是平台自己的会话管理器（与展示层同源的轮次记录）：
   * 取最近几轮的用户输入与回复，记录内容里的路由信封（from/to/taskId/payload）
   * 只保留 payload 部分。返回空串表示没有任何可带的历史。
   */
  _buildAdoptionContextSummary(agentId) {
    const manager = this.runtime?._conversationManager;
    if (!agentId || !manager?.getConversationTurns || !manager?.getContextRecords) {
      return '';
    }
    const turns = manager.getConversationTurns(agentId) ?? [];
    if (turns.length === 0) {
      return '';
    }
    // 轮次与记录分开存时按 turnId 归组；轮次自带记录时直接用。
    const recordsByTurnId = new Map();
    for (const record of manager.getContextRecords(agentId) ?? []) {
      if (!record?.turnId) {continue;}
      const list = recordsByTurnId.get(record.turnId) ?? [];
      list.push(record);
      recordsByTurnId.set(record.turnId, list);
    }
    const envelopePrefix = /^from=[^\n]*\nto=[^\n]*\ntaskId=[^\n]*\npayload=/;
    const clamp = (text, max) => (text.length > max ? `${text.slice(0, max)}…` : text);
    const lines = [];
    for (const turn of turns.slice(-8)) {
      const records = Array.isArray(turn.records) && turn.records.length > 0
        ? turn.records
        : recordsByTurnId.get(turn.id) ?? [];
      for (const record of records) {
        const raw = typeof record?.content === 'string' ? record.content : '';
        const text = raw.replace(envelopePrefix, '').trim();
        if (!text) {continue;}
        if (record.kind === 'user_input' || record.kind === 'agent_input') {
          lines.push(`用户说：${clamp(text, 400)}`);
        } else if (record.kind === 'assistant_reply') {
          lines.push(`${agentId} 回复：${clamp(text, 400)}`);
        }
      }
    }
    if (lines.length === 0) {
      return '';
    }
    return clamp(lines.join('\n'), 4000);
  }

  async _persistClosedTurn(agentId, turnDraft, messages, options = {}) {
    const manager = this.runtime?._conversationManager;
    if (!agentId || !manager?.addConversationTurn || !manager?.addContextRecords) {
      return;
    }

    const message = options.message ?? null;
    const sourceType = message?.from === 'user'
      ? 'user'
      : message?.from
        ? 'agent'
        : 'runtime';
    const records = createContextRecordsFromMessages({
      messages,
      turnId: turnDraft.id,
      agentId,
      taskId: message?.taskId ?? turnDraft.taskId ?? null,
      source: {
        type: sourceType,
        id: message?.from ?? null
      }
    });
    const turn = closeConversationTurn(turnDraft, {
      outcome: options.outcome ?? ConversationTurnOutcome.REPLIED,
      records,
      metadata: options.metadata ?? {}
    });

    manager.addContextRecords(agentId, records);
    manager.addConversationTurn(agentId, turn);
    await manager.persistConversation?.(agentId);
    await this._maybeCompressClosedTurns(agentId);
  }

  async _maybeCompressClosedTurns(agentId) {
    if (!this._turnCompressionManager?.maybeCompress) {
      return;
    }
    try {
      await this._turnCompressionManager.maybeCompress(agentId);
    } catch (error) {
      void this.runtime?.log?.warn?.('turn 区间压缩失败，保留原始结构化历史', {
        agentId,
        error: error?.message ?? String(error)
      });
    }
  }

  /**
   * 向父智能体发送错误通知的统一方法，同时触发全局错误事件。
   * @param {string} agentId - 当前智能体ID
   * @param {any} originalMessage - 原始消息
   * @param {{errorType: string, message: string, [key: string]: any}} errorInfo - 错误信息
   * @returns {Promise<void>}
   */
  sendErrorNotificationToParent(agentId, originalMessage, errorInfo) {
    if (!agentId) {return;}
    errorInfo = normalizeErrorNotification(errorInfo);

    const timestamp = new Date().toISOString();
    const errorPayload = {
      kind: 'error',
      errorType: errorInfo.errorType,
      message: errorInfo.message,
      agentId,
      originalMessageId: originalMessage?.id ?? null,
      taskId: originalMessage?.taskId ?? null,
      timestamp,
      ...errorInfo
    };

    // 触发全局错误事件（用于前端显示）
    this.runtime._emitError({
      agentId,
      errorType: errorInfo.errorType,
      message: errorInfo.message,
      originalMessageId: originalMessage?.id ?? null,
      taskId: originalMessage?.taskId ?? null,
      timestamp,
      ...errorInfo
    });

    // 1. 直接存储错误消息到聊天记录（不通过 bus.send，避免触发消息处理）
    const errorMessageId = randomUUID();
    const errorMessage = {
      id: errorMessageId,
      from: agentId,
      to: agentId,
      taskId: originalMessage?.taskId ?? null,
      payload: errorPayload,
      createdAt: timestamp
    };

    if (typeof this.runtime._storeErrorMessageCallback === 'function') {
      try {
        this.runtime._storeErrorMessageCallback(errorMessage);
        void this.runtime.log.info('已保存错误消息到智能体聊天记录', {
          agentId,
          errorType: errorInfo.errorType,
          messageId: errorMessageId
        });
      } catch (storeErr) {
        void this.runtime.log.error('保存错误消息到聊天记录失败', {
          agentId,
          errorType: errorInfo.errorType,
          error: storeErr?.message ?? String(storeErr)
        });
      }
    }

    // 2. 向父智能体发送错误通知（通过 bus.send，让父智能体知道子智能体出错了）
    const parentAgentId = this.runtime._agentMetaById.get(agentId)?.parentAgentId ?? null;
    if (!parentAgentId || !this.runtime._agents.has(parentAgentId)) {
      void this.runtime.log.debug('未找到父智能体，跳过向父智能体发送错误通知', {
        agentId,
        parentAgentId,
        errorType: errorInfo.errorType
      });
      return;
    }

    try {
      this.runtime.bus.send({
        to: parentAgentId,
        from: agentId,
        taskId: originalMessage?.taskId ?? null,
        payload: errorPayload
      });

      void this.runtime.log.info('已向父智能体发送错误通知', {
        agentId,
        parentAgentId,
        errorType: errorInfo.errorType,
        taskId: originalMessage?.taskId ?? null
      });
    } catch (notifyErr) {
      void this.runtime.log.error('发送错误通知失败', {
        agentId,
        parentAgentId,
        errorType: errorInfo.errorType,
        notifyError: notifyErr?.message ?? String(notifyErr)
      });
    }
  }

  /**
   * 生成当前智能体的 system prompt（包含工具调用规则）。
   * @param {any} ctx - 智能体上下文
   * @returns {string}
   */
  buildSystemPromptForAgent(ctx, options = {}) {
    const toolRules = ctx.systemToolRules ? `\n\n${  ctx.systemToolRules}` : '';
    const agentId = ctx.agent?.id ?? '';
    const parentAgentId = this.runtime._agentMetaById.get(agentId)?.parentAgentId ?? null;
    const runtimeInfo = `\n\n【运行时信息】\nagentId=${agentId}\nparentAgentId=${parentAgentId ?? ''}`;

    // 只在首次创建会话时添加负责人提示词（options.isNewConversation = true）
    let ownerPrompt = '';
    if (options.isNewConversation && this.runtime.taskStateManager && ctx.agent?.taskId) {
      const taskId = ctx.agent.taskId;
      if (this.runtime.taskStateManager.isTaskOwner(taskId, agentId)) {
        ownerPrompt = `\n\n【任务负责人职责】\n你是此任务的负责人。你的职责是根据任务复杂度选择最佳执行方式：\n\n1. 简单任务：直接完成\n2. 复杂任务：使用 spawn_agent_with_task 工具创建其他智能体协助完成\n\n判断任务复杂度时考虑：\n- 任务规模（代码量、文件数量等）\n- 技术复杂度（是否涉及多种技术栈）\n- 是否需要并行处理\n\n你可以创建多个智能体分别处理不同模块，然后整合结果完成任务。`;
      }
    }

    if (ctx.agent?.id === 'root') {
      const rootPrompt = ctx.agent?.rolePrompt ?? '';
      // 动态注入可用工具组列表
      const toolGroupsInfo = this.formatToolGroupsInfo();
      return rootPrompt + runtimeInfo + toolGroupsInfo + ownerPrompt;
    }

    const base = ctx.systemBasePrompt ?? '';
    const role = ctx.agent?.rolePrompt ?? '';

    // 获取并格式化 TaskBrief（Requirements 1.5）
    const taskBrief = this.runtime._agentTaskBriefs.get(agentId);
    const taskBriefText = taskBrief ? `\n\n${  formatTaskBrief(taskBrief)}` : '';

    // 获取联系人列表信息
    const contacts = this.runtime.contactManager.listContacts(agentId);
    let contactsText = '';
    if (contacts && contacts.length > 0) {
      const contactLines = contacts.map(c => `- ${c.role}（${c.id}）`);
      contactsText = `\n\n【联系人列表】\n${contactLines.join('\n')}`;
    }

    const composed = ctx.tools.composePrompt({
      base,
      composeTemplate: ctx.systemComposeTemplate ?? '{{BASE}}\n{{ROLE}}\n{{TASK}}',
      rolePrompt: role,
      taskText: '',
      workspace: ctx.systemWorkspacePrompt ?? ''
    });
    return composed + runtimeInfo + taskBriefText + contactsText + ownerPrompt + toolRules;
  }

  /**
   * 将运行时消息格式化为 LLM 可理解的文本输入。
   * 对于非 root 智能体，隐藏 taskId 以降低心智负担。
   * @param {any} ctx - 智能体上下文
   * @param {any} message - 消息对象
   * @returns {string}
   */
  formatMessageForLlm(ctx, message) {
    const isRoot = ctx?.agent?.id === 'root';

    // root 智能体使用原有格式（需要看到 taskId）
    if (isRoot) {
      if (message?.payload?.kind === 'error') {
        return `from=${message?.from ?? ''}\nto=${message?.to ?? ''}\ntaskId=${message?.taskId ?? ''}\npayload=${JSON.stringify(message.payload, null, 2)}`;
      }
      const payloadText
        = message?.payload?.text
        ?? message?.payload?.content
        ?? (typeof message?.payload === 'string' ? message.payload : null);
      const payload = payloadText ?? JSON.stringify(message?.payload ?? {}, null, 2);
      return `from=${message?.from ?? ''}\nto=${message?.to ?? ''}\ntaskId=${message?.taskId ?? ''}\npayload=${payload}`;
    }

    // 非 root 智能体使用新的消息格式化器（Requirements 10.1, 10.2, 10.3, 10.4, 10.5, 10.6）
    const senderId = message?.from ?? 'unknown';
    const senderInfo = this.getSenderInfo(senderId);
    return formatMessageForAgent(message, senderInfo);
  }

  /**
   * 获取发送者信息（用于消息格式化）
   * @param {string} senderId - 发送者ID
   * @returns {{role: string}|null}
   */
  getSenderInfo(senderId) {
    if (senderId === 'user') {
      return { role: 'user' };
    }
    if (senderId === 'root') {
      return { role: 'root' };
    }

    // 尝试从已注册的智能体获取角色信息
    const agent = this.runtime._agents.get(senderId);
    if (agent) {
      return { role: agent.roleName ?? 'unknown' };
    }

    // 尝试从智能体元数据获取
    const meta = this.runtime._agentMetaById.get(senderId);
    if (meta) {
      const role = this.runtime.org.getRole(meta.roleId);
      return { role: role?.name ?? 'unknown' };
    }

    return { role: 'unknown' };
  }

  /**
   * 获取或创建某个智能体的会话上下文。
   * @param {string} agentId - 智能体ID
   * @param {string} systemPrompt - 系统提示词
   * @returns {any[]}
   */
  ensureConversation(agentId, systemPrompt) {
    if (!this.runtime._conversations.has(agentId)) {
      // 创建新会话
      this.runtime._conversations.set(agentId, [{ role: 'system', content: systemPrompt }]);

      if (this.runtime.log) {
        void this.runtime.log.info?.('创建新会话', {
          agentId,
          hasSystemPrompt: !!systemPrompt,
          systemPromptLength: systemPrompt.length
        });
      }
    } else {
      // 会话已存在（可能是从历史加载的）
      const existingConv = this.runtime._conversations.get(agentId);

      if (this.runtime.log) {
        void this.runtime.log.info?.('使用已存在的会话', {
          agentId,
          messageCount: existingConv.length,
          firstMessageRole: existingConv[0]?.role,
          lastMessageRole: existingConv[existingConv.length - 1]?.role,
          isHistoryLoaded: existingConv.length > 1
        });
      }

      // 只在首次创建时设置系统提示词，后续不再更新
      // 这样可以避免每次都重新计算负责人提示词
      // if (existingConv.length > 0 && existingConv[0].role === "system") {
      //   existingConv[0].content = systemPrompt;
      // }
    }

    return this.runtime._conversations.get(agentId);
  }

  /**
   * 格式化工具组信息，用于注入到系统提示词中。
   * @returns {string}
   * @private
   */
  formatToolGroupsInfo() {
    const groups = this.runtime.toolGroupManager.listGroups();
    if (!groups || groups.length === 0) {
      return '';
    }

    const lines = groups.map(g => `- ${g.id}：${g.description}（${g.tools.join('、')}）`);
    return `\n\n【可用工具组列表】\n${lines.join('\n')}`;
  }

  /**
   * 检查智能体上下文长度并在超限时发出警告。
   * @param {string} agentId - 智能体ID
   * @returns {{warning:boolean, currentCount?:number, maxCount?:number}}
   */
  checkContextAndWarn(agentId) {
    const result = this.runtime._conversationManager.checkAndWarn(agentId);

    if (result.warning) {
      void this.runtime.log.warn('智能体上下文超过限制', {
        agentId,
        currentCount: result.currentCount,
        maxCount: result.maxCount
      });
    }

    return result;
  }

  /**
   * 记录智能体任务经历到记忆系统
   * @param {string} agentId - 智能体ID
   * @param {object} message - 原始消息
   * @param {Array} toolCalls - 工具调用记录
   * @param {boolean} success - 是否成功
   * @param {string} result - 任务结果
   * @param {number} duration - 执行时长（毫秒）
   * @returns {Promise<void>}
   * @private
   */
  _recordExperience(agentId, message, toolCalls, success, result, duration) {
    if (!this.runtime.memorySystem) {
      return; // 记忆系统未启用
    }

    try {
      // 从工具调用中提取标签
      const tags = this._extractTagsFromToolCalls(toolCalls);

      // 构建经历数据
      const experience = {
        taskId: message?.taskId || `task-${Date.now()}`,
        description: message?.payload?.taskBrief?.description || '执行任务',
        timestamp: new Date().toISOString(),
        success,
        type: success ? 'success' : 'failure',
        tags,
        duration,
        toolCalls: toolCalls?.map(tc => ({
          name: tc.name,
          success: !tc.error
        })),
        result: result || (success ? '任务完成' : '任务失败')
      };

      // 异步保存（不阻塞主流程）
      this.runtime.memorySystem.recordExperience(agentId, experience)
        .catch(err => {
          void this.runtime.log?.warn?.('经历记录失败', {
            agentId,
            error: err.message
          });
        });
    } catch (error) {
      void this.runtime.log?.warn?.('经历记录过程出错', {
        agentId,
        error: error.message
      });
    }
  }

  /**
   * 从工具调用中提取标签
   * @param {Array} toolCalls - 工具调用数组
   * @returns {Array<string>} 标签数组
   * @private
   */
  _extractTagsFromToolCalls(toolCalls) {
    if (!toolCalls || toolCalls.length === 0) {
      return [];
    }

    const toolTagMap = {
      create_role: ['角色设计', '团队管理', '团队协作'],
      spawn_agent_with_task: ['任务分配', '人员管理'],
      run_javascript: ['JavaScript', '编程', '脚本开发'],
      http_request: ['网络请求', 'API调用', '数据获取'],
      read_file: ['文件操作', '数据分析', '文档处理'],
      write_file: ['文件操作', '文档编写', '代码生成'],
      run_command: ['命令行', '系统操作', 'Linux'],
      put_artifact: ['文档生成', '知识管理', '总结报告'],
      get_artifact: ['知识查询', '学习借鉴'],
      find_role_by_name: ['角色查询', '信息检索'],
      compress_context: ['上下文管理', '对话优化'],
      send_message: ['沟通协作']
    };

    const tags = new Set();
    for (const toolCall of toolCalls) {
      const toolTags = toolTagMap[toolCall.name];
      if (toolTags) {
        toolTags.forEach(tag => tags.add(tag));
      }
    }

    return Array.from(tags);
  }

  /**
   * 执行单个工具调用（内部辅助方法）
   *
   * 【设计意图】
   * 提取单个工具调用的执行逻辑，便于并行调用和错误处理
   *
   * @param {object} ctx - 智能体上下文
   * @param {string} agentId - 智能体ID
   * @param {object} message - 原始消息
   * @param {object} msg - LLM 返回的消息（包含 reasoning_content）
   * @param {object} call - 工具调用对象
   * @param {string} toolName - 工具名称
   * @param {object} args - 工具参数
   * @param {Array} conv - 对话历史数组（用于追加结果）
   * @param {Array} toolExecutionHistory - 工具执行历史记录
   * @returns {Promise<void>}
   * @private
   */
  async _executeSingleToolCall(ctx, agentId, message, msg, call, toolName, args, conv, toolExecutionHistory) {
    void this.runtime.log.debug('执行工具调用', { toolName, args });

    let result = null;
    try {
      result = await this.runtime.executeToolCall(ctx, toolName, args);
      // 记录成功的工具调用（用于记忆系统）
      toolExecutionHistory.push({ name: toolName, success: true });
    } catch (toolErr) {
      // 记录失败的工具调用（用于记忆系统）
      toolExecutionHistory.push({ name: toolName, success: false, error: toolErr?.message });

      // 工具执行失败 - 打印完整的原始错误信息
      void this.runtime.log.error('工具执行失败', {
        agentId: ctx.agent?.id ?? null,
        toolName,
        args,
        callId: call.id,
        error: toolErr // 直接传递原始错误对象
      });

      const toolError = toolErr && typeof toolErr.message === 'string' ? toolErr.message : String(toolErr ?? 'unknown tool error');

      // 返回工具执行错误结果，继续处理其他工具调用
      result = {
        error: '工具执行失败',
        details: toolError,
        toolName,
        args
      };
    }

    // 在工具执行后检查状态
    const statusAfterTool = this.runtime._state.getAgentComputeStatus(agentId);
    if (statusAfterTool === 'stopped') {
      void this.runtime.log.info('智能体在工具执行后已停止', {
        agentId,
        status: statusAfterTool,
        executedTool: toolName
      });
      // 注意：这里不能直接 return，因为是在并行执行中
      // 抛出特殊错误，让上层处理
      throw new Error('AGENT_STOPPED');
    }

    // 触发工具调用事件
    this.runtime._emitToolCall({
      agentId: ctx.agent?.id ?? null,
      toolName,
      args,
      result,
      taskId: message?.taskId ?? null,
      callId: call.id,
      timestamp: new Date().toISOString(),
      reasoningContent: msg.reasoning_content ?? null
    });

    // 将结果添加到对话历史
    conv.push({
      role: 'tool',
      tool_call_id: call.id,
      content: JSON.stringify(result ?? null, this._jsonStringifyReplacer())
    });
  }

  /**
   * JSON 序列化辅助函数，处理循环引用
   * @returns {function} JSON.stringify 的 replacer 函数
   * @private
   */
  _jsonStringifyReplacer() {
    const seen = new WeakSet();
    return (key, value) => {
      // 处理循环引用
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) {
          return '[Circular]';
        }
        seen.add(value);
      }

      // 过滤掉函数和特殊对象
      if (typeof value === 'function') {
        return '[Function]';
      }

      return value;
    };
  }

  /**
   * 确保上下文在限制内
   * 在 LLM 调用前检查上下文大小，如果超过指定比例就逐条删除旧消息
   * @param {string} agentId - 智能体ID
   * @param {Array} conv - 会话历史（引用传递）
   * @returns {Promise<void>}
   * @private
   */
  async _ensureContextWithinLimit(agentId, conv) {
    const maxTokens = this.runtime._conversationManager.contextLimit.maxTokens;
    const threshold = 0.8; // 触发阈值 80%
    const targetThreshold = 0.5; // 目标阈值 50%

    // 获取 token 使用统计
    const tokenUsage = this.runtime._conversationManager.getTokenUsage?.(agentId);
    let usedTokens = tokenUsage?.promptTokens || 0;

    // 如果没有实际统计，使用估算
    if (usedTokens === 0) {
      usedTokens = this._estimateTokens(conv);
    }

    const usagePercent = usedTokens / maxTokens;

    if (usagePercent > threshold) {
      void this.runtime.log.warn?.('上下文超过阈值，开始压缩', {
        agentId,
        usagePercent: `${(usagePercent * 100).toFixed(1)  }%`,
        threshold: `${threshold * 100  }%`,
        usedTokens,
        maxTokens
      });

      // 逐条删除旧消息（保留系统提示词）
      await this._trimMessagesToLimit(conv, maxTokens, targetThreshold);

      // 更新 token 统计
      const newUsedTokens = this._estimateTokens(conv);
      this.runtime._conversationManager.updateTokenUsage?.(agentId, {
        promptTokens: newUsedTokens,
        completionTokens: 0,
        totalTokens: newUsedTokens
      });

      void this.runtime.log.info?.('上下文压缩完成', {
        agentId,
        originalTokens: usedTokens,
        newTokens: newUsedTokens,
        reductionPercent: `${((1 - newUsedTokens / usedTokens) * 100).toFixed(1)  }%`
      });
    }
  }

  /**
   * 逐条删除消息到目标比例
   * 注意：必须保持 tool_call 和 tool 消息成对出现，避免 MiniMax API 2013 错误
   * @param {Array} conv - 会话历史（直接修改）
   * @param {number} maxTokens - 最大 token 数
   * @param {number} targetThreshold - 目标阈值
   * @returns {Promise<void>}
   * @private
   */
  // eslint-disable-next-line require-await
  async _trimMessagesToLimit(conv, maxTokens, targetThreshold) {
    let removedCount = 0;

    // 从第二条消息开始逐条删除

    while (conv.length > 1) {
      const estimatedTokens = this._estimateTokens(conv);
      const usagePercent = estimatedTokens / maxTokens;

      if (usagePercent <= targetThreshold) {
        break;
      }

      // 检查第二条消息的类型
      const msgToDelete = conv[1];
      const messagesToDelete = [1]; // 默认删除索引1的消息

      // 如果删除的是 tool 消息，需要同时删除对应的 tool_calls 消息
      if (msgToDelete?.role === 'tool' && msgToDelete?.tool_call_id) {
        // 从后向前查找对应的 tool_calls 消息
        for (let i = 0; i < conv.length; i++) {
          const msg = conv[i];
          if (msg?.role === 'assistant' && msg?.tool_calls) {
            const hasMatchingCall = msg.tool_calls.some(tc => tc.id === msgToDelete.tool_call_id);
            if (hasMatchingCall) {
              // 如果 tool_calls 消息只有一个 call，删除整条消息
              // 如果有多个 call，只删除这个 call（这种情况不删除消息）
              if (msg.tool_calls.length === 1) {
                messagesToDelete.push(i);
              }
              break;
            }
          }
        }
      }

      // 如果删除的是带 tool_calls 的消息，需要同时删除对应的 tool 消息
      if (msgToDelete?.role === 'assistant' && msgToDelete?.tool_calls) {
        for (const tc of msgToDelete.tool_calls) {
          // 查找对应的 tool 消息
          for (let i = 2; i < conv.length; i++) {
            const msg = conv[i];
            if (msg?.role === 'tool' && msg?.tool_call_id === tc.id) {
              messagesToDelete.push(i);
              break;
            }
          }
        }
      }

      // 按从大到小的顺序删除（避免索引变化）
      messagesToDelete.sort((a, b) => b - a);
      for (const idx of messagesToDelete) {
        if (idx < conv.length && idx > 0) { // 不删除系统提示词
          conv.splice(idx, 1);
          removedCount++;
        }
      }

      void this.runtime.log.debug?.('删除消息', {
        removedCount,
        newCount: conv.length,
        estimatedTokens,
        usagePercent: `${(usagePercent * 100).toFixed(1)  }%`,
        targetPercent: `${targetThreshold * 100  }%`
      });
    }
  }

  /**
   * 估算会话历史的 token 数量
   * @param {Array} conv - 会话历史
   * @returns {number} 估算的 token 数量
   * @private
   */
  _estimateTokens(conv) {
    let totalChars = 0;
    let chineseCharCount = 0;

    for (const message of conv) {
      const content = message.content || '';
      const contentStr = typeof content === 'string' ? content : JSON.stringify(content);
      totalChars += contentStr.length;
      chineseCharCount += (contentStr.match(/[\u4e00-\u9fff]/g) || []).length;
    }

    // 混合比例：中文 1.5 字符/token，英文 4 字符/token
    const chineseRatio = totalChars > 0 ? chineseCharCount / totalChars : 0;
    const avgCharsPerToken = 4 - (chineseRatio * 2.5);

    return totalChars > 0 ? Math.ceil(totalChars / avgCharsPerToken) : 0;
  }
}
