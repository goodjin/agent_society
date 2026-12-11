// @ts-nocheck
/**
 * RuntimeMessaging - 消息处理循环模块
 * 
 * 职责：
 * - 消息调度：生产者-消费者模式的消息循环
 * - 消息处理：单个智能体的消息处理
 * - 插话处理：处理消息中断
 * - 并发控制：控制并发处理的智能体数量
 * 
 * 设计原则：
 * - 单智能体串行约束：同一智能体同时只能处理一条消息
 * - 多智能体并发：不同智能体可以并发处理消息
 * - 优雅关闭：支持等待活跃消息处理完成
 * - 异常隔离：单个智能体的异常不影响其他智能体
 */

import { randomUUID } from "node:crypto";

export class RuntimeMessaging {
  /**
   * @param {object} runtime - Runtime 实例
   */
  constructor(runtime) {
    this.runtime = runtime;
    this.log = runtime.log;
  }

  _getAgentLifecycleStatus(agentId) {
    return this.runtime.org?.getAgent?.(agentId)?.status;
  }

  _getAgentComputeStatus(agentId) {
    return this.runtime._state?.getAgentComputeStatus?.(agentId)
      ?? this.runtime.getAgentComputeStatus?.(agentId);
  }

  _isAgentPaused(agentId) {
    return this._getAgentComputeStatus(agentId) === 'paused'
      || this._getAgentLifecycleStatus(agentId) === 'paused';
  }

  _recordBlockedAgentMessages(agentId, detail = {}) {
    if (!this.runtime._blockedMessageDeliveries) {
      this.runtime._blockedMessageDeliveries = new Map();
    }

    const blockedMessages = this.runtime.bus?.clearQueue?.(agentId) ?? [];
    this.runtime.bus?._agentsWithPendingMessages?.delete?.(agentId);
    void this.runtime.bus?._messageStore?.save?.(
      this.runtime.bus?._queues ?? {},
      this.runtime.bus?._delayedMessages ?? []
    );
    const blockedAt = new Date().toISOString();
    const safeMessages = blockedMessages.map((msg) => ({
      id: msg?.id ?? null,
      from: msg?.from ?? null,
      taskId: msg?.taskId ?? null,
      createdAt: msg?.createdAt ?? null,
      payloadType: typeof msg?.payload,
    }));

    this.runtime._blockedMessageDeliveries.set(agentId, {
      agentId,
      reason: detail.reason ?? 'agent_unrecoverable',
      recoveryStatus: detail.recoveryStatus ?? 'unrecoverable',
      blockedAt,
      blockedCount: blockedMessages.length,
      messages: safeMessages,
    });

    this._recordAgentRecoveryFailure(agentId, {
      ...detail,
      blockedAt,
      blockedCount: blockedMessages.length,
    });

    return blockedMessages.length;
  }

  async _ensureAgentLoadedForScheduling(agentId) {
    if (this.runtime._agents.has(agentId)) {
      return true;
    }

    const view = this.runtime._agentManager?.getAgentLifecycleView?.(agentId)
      ?? this.runtime.getAgentStatus?.(agentId);
    if (view && view.recoverable === false) {
      const blockedCount = this._recordBlockedAgentMessages(agentId, {
        recoveryStatus: view.recoveryStatus ?? 'unrecoverable',
        reason: 'not_recoverable',
      });
      void this.log.warn("智能体不可恢复，消息已转为阻断记录等待人工处理", {
        agentId,
        recoveryStatus: view.recoveryStatus ?? 'unrecoverable',
        blockedCount,
      });
      return false;
    }

    const loaded = await this.runtime._agentManager?.getAgentOrLoad?.(agentId);
    if (loaded) {
      return true;
    }

    const refreshedView = this.runtime._agentManager?.getAgentLifecycleView?.(agentId)
      ?? this.runtime.getAgentStatus?.(agentId)
      ?? view;
    const recoveryStatus = refreshedView?.recoveryStatus ?? 'load_failed';

    if (refreshedView?.recoverable === false) {
      const blockedCount = this._recordBlockedAgentMessages(agentId, {
        recoveryStatus,
        reason: 'load_failed_unrecoverable',
      });
      void this.log.warn("智能体恢复失败且不可恢复，消息已转为阻断记录等待人工处理", {
        agentId,
        recoveryStatus,
        blockedCount,
      });
      return false;
    }

    this._recordAgentRecoveryFailure(agentId, {
      recoveryStatus,
      reason: 'load_failed',
    });
    void this.log.warn("智能体按需恢复失败，保留队列等待人工处理", {
      agentId,
      recoveryStatus,
    });
    return false;
  }

  _recordAgentRecoveryFailure(agentId, detail = {}) {
    if (!this.runtime._agentRecoveryFailures) {
      this.runtime._agentRecoveryFailures = new Map();
    }
    this.runtime._agentRecoveryFailures.set(agentId, {
      agentId,
      ...detail,
      recordedAt: new Date().toISOString(),
      queueDepth: this.runtime.bus?.getQueueDepth?.(agentId) ?? null,
    });
  }

  _requeueAgentMessageFront(agentId, msg) {
    if (!msg) return false;

    const queues = this.runtime.bus?._queues;
    if (!queues) return false;

    let q;
    if (typeof queues.get === 'function') {
      q = queues.get(agentId);
      if (!q) {
        q = [];
        queues.set(agentId, q);
      }
    } else {
      q = queues[agentId];
      if (!q) {
        q = [];
        queues[agentId] = q;
      }
    }

    q.unshift(msg);
    if (typeof this.runtime.bus._pendingMessagesCount === 'number') {
      this.runtime.bus._pendingMessagesCount++;
    }
    this.runtime.bus._agentsWithPendingMessages?.add?.(agentId);
    return true;
  }

  /**
   * 处理消息中断（当新消息到达正在处理的智能体时）。
   * 这个方法由 MessageBus 在检测到活跃处理智能体时调用。
   * 
   * @param {string} agentId - 智能体ID
   * @param {object} newMessage - 新到达的消息
   * @returns {void}
   * 
   * Requirements: 1.1, 1.4, 5.1
   */
  handleMessageInterruption(agentId, newMessage) {
    // 异步处理中断，不阻塞消息发送
    // 中断处理将在后台执行，消息已经被加入队列
    void this._processInterruption(agentId, newMessage);
  }

  /**
   * 异步处理中断逻辑。
   * @param {string} agentId - 智能体ID
   * @param {object} newMessage - 新到达的消息
   * @private
   */
  async _processInterruption(agentId, newMessage) {
    try {
      void this.log.info("开始处理消息中断", {
        agentId,
        messageFrom: newMessage.from,
        messageId: newMessage.id ?? 'unknown'
      });

      // 检查智能体是否仍在活跃处理中
      if (!this.runtime._state.isAgentActivelyProcessing(agentId)) {
        void this.log.info("智能体已不在活跃处理中，跳过中断", { agentId });
        return;
      }

      // 将消息添加到插话队列
      this.runtime._state.addInterruption(agentId, newMessage);
      
      void this.log.info("插话消息已添加到队列，将在下次检查点处理", {
        agentId,
        messageId: newMessage.id ?? 'unknown'
      });
    } catch (err) {
      // 打印完整的原始错误信息
      void this.log.error("处理消息中断时发生错误", {
        agentId,
        error: err // 直接传递原始错误对象
      });
    }
  }

  /**
   * 启动常驻异步消息循环（不阻塞调用者）。
   * @returns {Promise<void>}
   */
  async startProcessing() {
    // 使用 console.log 避免日志系统的异步操作干扰
    console.log("[RuntimeMessaging] startProcessing: 被调用");

    if (this.runtime._processingLoopPromise) {
      console.log("[RuntimeMessaging] 已有处理循环在运行，跳过启动");
      return this.runtime._processingLoopPromise;
    }

    this.runtime._stopRequested = false;
    console.log("[RuntimeMessaging] 启动消息处理循环");

    this.runtime._processingLoopPromise = this._processingLoop().finally(() => {
      console.log("[RuntimeMessaging] 消息处理循环结束");
      this.runtime._processingLoopPromise = null;
    });

    console.log("[RuntimeMessaging] 消息处理循环已启动（异步）");
    return this.runtime._processingLoopPromise;
  }

  /**
   * 消息处理循环（生产者-消费者模式）
   * 性能优化：移除固定的 1ms 轮询延迟，改为事件驱动。
   * @private
   */
  async _processingLoop() {
    console.log("[RuntimeMessaging] 运行时常驻消息循环开始（生产者-消费者模式）");

    // 获取最大并发数（从LLM客户端配置）
    const maxConcurrent = this.runtime.llm?.concurrencyController?.maxConcurrentRequests ?? 10;

    let loopCount = 0;
    while (!this.runtime._stopRequested) {
      loopCount++;

      // 检查并投递到期的延迟消息
      this.runtime.bus.deliverDueMessages();

      // 尝试调度新的消息处理
      const scheduled = await this._scheduleMessageProcessing(maxConcurrent);

      if (!scheduled && !this.runtime.bus.hasPending()) {
        // 没有调度成功且没有待处理消息，等待新消息
        await this.runtime.bus.waitForMessage({ timeoutMs: 100 });
      } else if (!scheduled) {
        // 有待处理消息但无法调度（可能是并发已满或智能体正在处理）
        // 等待一段时间后重试，避免忙等待
        await new Promise((r) => setTimeout(r, 100));
      }
    }

    if (this.runtime._forceExit) {
      // 强制退出时记录未投递的延迟消息
      const remainingDelayed = this.runtime.bus.getDelayedCount();
      if (remainingDelayed > 0) {
        console.log("[RuntimeMessaging] 强制退出，丢弃延迟消息", { count: remainingDelayed });
      }
      console.log("[RuntimeMessaging] 强制退出，跳过等待活跃消息");
      process.exit(1);
    }

    // 优雅关闭时强制投递所有延迟消息
    const forcedCount = this.runtime.bus.forceDeliverAllDelayed();
    if (forcedCount > 0) {
      console.log("[RuntimeMessaging] 关闭时强制投递延迟消息", { count: forcedCount });
    }

    // 等待所有正在处理的消息完成（除非强制退出）
    while (this.runtime._activeProcessingAgents.size > 0 && !this.runtime._forceExit) {
      console.log("[RuntimeMessaging] 等待活跃消息处理完成", {
        activeCount: this.runtime._activeProcessingAgents.size,
        activeAgents: [...this.runtime._activeProcessingAgents]
      });
      await new Promise((r) => setTimeout(r, 100));
    }

    console.log("[RuntimeMessaging] 运行时常驻消息循环结束", { stopRequested: this.runtime._stopRequested });
  }

  /**
   * 调度消息处理（生产者-消费者模式的调度器）
   * 性能优化：只遍历有消息的智能体，避免遍历所有智能体。
   * @param {number} maxConcurrent 最大并发数
   * @returns {Promise<boolean>} 是否成功调度了新的消息处理
   * @private
   */
  async _scheduleMessageProcessing(maxConcurrent) {
    // 性能优化：只遍历有待处理消息的智能体，而不是所有智能体
    const agentsWithMessages = this.runtime.bus._agentsWithPendingMessages || new Set();

    // 每100次循环打印一次状态
    if (globalThis._scheduleLoopCount === undefined) {
      globalThis._scheduleLoopCount = 0;
    }
    globalThis._scheduleLoopCount++;

    if (globalThis._scheduleLoopCount % 100 === 0) {
      console.log("[RuntimeMessaging] 调度状态", {
        loopCount: globalThis._scheduleLoopCount,
        activeAgents: this.runtime._activeProcessingAgents.size,
        maxConcurrent,
        agentsWithMessages: Array.from(agentsWithMessages),
        hasPending: this.runtime.bus.hasPending(),
        pendingCount: this.runtime.bus.getPendingCount()
      });
    }

    // 检查是否还有并发槽位
    if (this.runtime._activeProcessingAgents.size >= maxConcurrent) {
      return false;
    }

    for (const agentId of agentsWithMessages) {
      if (this.runtime._stopRequested) break;

      // 跳过正在处理消息的智能体（单智能体串行约束）
      if (this.runtime._activeProcessingAgents.has(agentId)) {
        continue;
      }

      // 暂停状态下不消费队列消息；resume 后同一批消息继续被调度。
      if (this._isAgentPaused(agentId)) {
        void this.log.debug("智能体已暂停，跳过消息调度且保留队列", { agentId });
        continue;
      }

      if (!await this._ensureAgentLoadedForScheduling(agentId)) {
        continue;
      }

      // 检查是否有待处理消息
      const msg = this.runtime.bus.receiveNext(agentId);
      if (!msg) {
        // 如果没有消息，从集合中移除该智能体
        this.runtime.bus._agentsWithPendingMessages?.delete(agentId);
        continue;
      }

      // 标记智能体为处理中
      this.runtime._activeProcessingAgents.add(agentId);

      // 异步处理消息（不等待完成）
      this._processAgentMessage(agentId, msg).finally(() => {
        this.runtime._activeProcessingAgents.delete(agentId);
      });

      void this.log.debug("调度消息处理", {
        agentId,
        messageId: msg.id,
        activeCount: this.runtime._activeProcessingAgents.size,
        maxConcurrent
      });

      return true; // 成功调度了一个
    }

    return false;
  }

  /**
   * 处理单个智能体的消息
   * @param {string} agentId 智能体ID
   * @param {object} msg 消息对象
   * @private
   */
  async _processAgentMessage(agentId, msg) {
    console.log("[RuntimeMessaging] processAgentMessage: 开始处理", {
      agentId,
      messageId: msg.id,
      from: msg.from,
      taskId: msg.taskId
    });

    let agent = this.runtime._agents.get(agentId);
    if (!agent) {
      agent = await this.runtime._agentManager?.getAgentOrLoad?.(agentId);
    }
    if (!agent) {
      this._recordAgentRecoveryFailure(agentId, {
        reason: 'load_failed_after_dequeue',
        messageId: msg.id ?? null,
      });
      this._requeueAgentMessageFront(agentId, msg);
      console.log("[RuntimeMessaging] processAgentMessage: 智能体不存在，消息已重新入队", { agentId, messageId: msg.id });
      return;
    }

    // 检查智能体状态：如果已停止或正在停止，跳过处理
    const status = this._getAgentComputeStatus(agentId);
    if (status === 'paused' || this._getAgentLifecycleStatus(agentId) === 'paused') {
      const requeued = this._requeueAgentMessageFront(agentId, msg);
      console.log("[RuntimeMessaging] processAgentMessage: 智能体已暂停，消息保留待恢复", {
        agentId,
        status,
        messageId: msg.id,
        from: msg.from,
        requeued
      });
      return;
    }

    if (status === 'stopped' || status === 'stopping' || status === 'terminating') {
      console.log("[RuntimeMessaging] processAgentMessage: 智能体已停止", {
        agentId,
        status,
        messageId: msg.id,
        from: msg.from
      });
      return;
    }

    // 消息去重：检查是否已处理过此消息
    if (this.runtime.processedTracker && msg.id) {
      console.log("[RuntimeMessaging] processAgentMessage: 检查消息是否已处理", {
        agentId,
        messageId: msg.id
      });

      if (this.runtime.processedTracker.isProcessed(msg.id)) {
        console.log("[RuntimeMessaging] processAgentMessage: 消息已处理，跳过", {
          agentId,
          messageId: msg.id,
          from: msg.from,
          taskId: msg.taskId ?? null
        });
        return;
      }

      console.log("[RuntimeMessaging] processAgentMessage: 标记消息为已处理", {
        agentId,
        messageId: msg.id
      });
      // 标记为已处理
      await this.runtime.processedTracker.markAsProcessed(msg.id, agentId);
    }

    // 更新智能体最后活动时间
    this.runtime._updateAgentActivity(agentId);

    console.log("[RuntimeMessaging] processAgentMessage: 准备调用 agent.onMessage", {
      agentId,
      messageId: msg.id,
      from: msg.from,
      taskId: msg.taskId ?? null
    });

    // 记录智能体收到消息的生命周期事件
    void this.runtime.loggerRoot.logAgentLifecycleEvent("agent_message_received", {
      agentId,
      messageId: msg.id ?? null,
      from: msg.from,
      taskId: msg.taskId ?? null
    });

    try {
      console.log("[RuntimeMessaging] processAgentMessage: 调用 agent.onMessage 前", {
        agentId,
        messageId: msg.id
      });
      await agent.onMessage(this.runtime._buildAgentContext(agent), msg);
      console.log("[RuntimeMessaging] processAgentMessage: 调用 agent.onMessage 完成", {
        agentId,
        messageId: msg.id
      });
    } catch (err) {
      const errorMessage = err && typeof err.message === "string" ? err.message : String(err ?? "unknown error");

      // 特殊处理：如果是并发控制器拒绝请求，将消息重新入队
      if (errorMessage.includes("already has an active request")) {
        void this.log.warn("消息处理被并发控制器拒绝，重新入队", {
          agentId,
          messageId: msg.id,
          from: msg.from
        });

        // 取消"已处理"标记
        if (this.runtime.processedTracker && msg.id) {
          await this.runtime.processedTracker.unmarkAsProcessed(msg.id);
        }

        // 将消息重新加入队列头部（优先处理）
        this._requeueAgentMessageFront(agentId, msg);

        return; // 不记录错误，等待下次重试
      }

      // 打印完整的原始错误信息（包含堆栈和行号）
      void this.log.error("智能体消息处理异常（已隔离）", {
        agentId,
        messageId: msg.id ?? null,
        from: msg.from,
        taskId: msg.taskId ?? null,
        error: err, // 直接传递原始错误对象，让日志系统处理
        willContinueProcessing: true
      });

      // 确保智能体状态重置为空闲
      this.runtime._state.setAgentComputeStatus(agentId, 'idle');

      // 记录任务失败（如果有taskId）
      if (this.runtime.taskStateManager && msg.taskId) {
        this.runtime.taskStateManager.failTask(msg.taskId, err);
      }

      // 向父智能体发送错误通知
      try {
        const errorType = err?.name ?? "UnknownError";

        await this.runtime._sendErrorNotificationToParent(agentId, msg, {
          errorType: "agent_message_processing_failed",
          message: `智能体 ${agentId} 消息处理异常: ${errorMessage}`,
          originalError: errorMessage,
          errorName: errorType,
          stack: err?.stack ?? null // 传递堆栈信息
        });
      } catch (notifyErr) {
        void this.log.error("发送异常通知失败", {
          agentId,
          error: notifyErr // 直接传递原始错误对象
        });
      }
    }
  }

  /**
   * 投递一轮消息（并发处理多个智能体的消息）
   * @returns {Promise<boolean>} 是否成功投递了消息
   * @private
   */
  async _deliverOneRound() {
    if (this.runtime._stopRequested) return false;
    
    // 获取最大并发数
    const maxConcurrent = this.runtime.llm?.concurrencyController?.maxConcurrentRequests ?? 10;
    
    // 收集可以处理的消息（不超过并发限制）
    const pendingDeliveries = [];
    const agentsWithMessages = this.runtime.bus?._agentsWithPendingMessages || new Set(this.runtime._agents.keys());
    for (const agentId of agentsWithMessages) {
      if (pendingDeliveries.length >= maxConcurrent) break;
      if (this.runtime._activeProcessingAgents.has(agentId)) continue;
      if (this._isAgentPaused(agentId)) continue;
      if (!await this._ensureAgentLoadedForScheduling(agentId)) continue;

      const msg = this.runtime.bus.receiveNext(agentId);
      if (!msg) continue;
      
      const agent = this.runtime._agents.get(agentId);
      pendingDeliveries.push({ agentId, agent, msg });
      this.runtime._activeProcessingAgents.add(agentId);
    }
    
    if (pendingDeliveries.length === 0) {
      return false;
    }
    
    void this.log.debug("并发投递消息", {
      count: pendingDeliveries.length,
      agents: pendingDeliveries.map(d => d.agentId)
    });
    
    // 并发处理所有消息
    const deliveryPromises = pendingDeliveries.map(async ({ agentId, msg }) => {
      try {
        await this._processAgentMessage(agentId, msg);
      } finally {
        this.runtime._activeProcessingAgents.delete(agentId);
      }
    });
    
    await Promise.all(deliveryPromises);
    
    return true;
  }

  /**
   * 运行消息循环直到消息耗尽或达到步数上限。
   * 
   * 【退出条件】
   * 1. 请求停止（_stopRequested = true）
   * 2. 达到最大步数限制
   * 3. 没有待处理消息且没有活跃处理的智能体（完全空闲）
   * 4. 连续多轮无法投递消息且无活跃处理
   * 
   * 【处理流程】
   * 1. 检查是否完全空闲（无待处理消息且无活跃处理）
   * 2. 尝试投递一轮消息
   * 3. 如果投递成功，重置空闲计数并继续
   * 4. 如果投递失败但有活跃处理，等待后继续
   * 5. 如果投递失败且无活跃处理，增加空闲计数
   * 6. 空闲计数达到上限时退出
   * 
   * @returns {Promise<void>}
   */
  async run() {
    this.runtime._stopRequested = false;
    let steps = 0;
    let idleRounds = 0;
    const maxIdleRounds = 10; // 连续10轮完全空闲则认为完成
    
    void this.log.info("运行时消息循环开始", { maxSteps: this.runtime.maxSteps });
    
    while (!this.runtime._stopRequested && steps < this.runtime.maxSteps) {
      const hasPending = this.runtime.bus.hasPending();
      const hasActive = this.runtime._activeProcessingAgents.size > 0;
      
      // 完全空闲检查：没有待处理消息且没有活跃处理
      if (!hasPending && !hasActive) {
        idleRounds += 1;
        
        if (idleRounds >= maxIdleRounds) {
          void this.log.debug("连续完全空闲轮次达到上限，退出循环", { 
            idleRounds,
            hasPending,
            hasActive
          });
          break;
        }
        
        // 短暂等待，防止过早退出
        await new Promise(r => setTimeout(r, 5));
        continue;
      }
      
      // 重置空闲计数（有待处理消息或有活跃处理）
      idleRounds = 0;
      
      // 尝试投递一轮消息
      const delivered = await this._deliverOneRound();
      
      if (delivered) {
        // 成功投递消息
        steps += 1;
      } else if (hasActive) {
        // 没有投递但有活跃处理，等待活跃处理完成
        await new Promise(r => setTimeout(r, 10));
      } else if (hasPending) {
        // 有待处理消息但无法投递（可能所有智能体都在处理中）
        steps += 1;
        await new Promise(r => setTimeout(r, 10));
      }
    }
    
    void this.log.info("运行时消息循环结束", {
      steps,
      stopRequested: this.runtime._stopRequested,
      hasPending: this.runtime.bus.hasPending(),
      activeProcessing: this.runtime._activeProcessingAgents.size,
      reason: this.runtime._stopRequested ? "stop_requested" : 
              steps >= this.runtime.maxSteps ? "max_steps_reached" : 
              "idle_complete"
    });
  }
}
