// @ts-nocheck
/**
 * Runtime 生命周期管理模块
 *
 * 本模块负责智能体的生命周期管理，包括创建、恢复、注册、查询、中断、暂停和级联停止。
 *
 * 【设计初衷】
 * 将智能体生命周期相关的功能从 Runtime 主类中提取出来，形成独立的模块。
 * 这样可以降低 Runtime 类的复杂度，提高代码的可维护性。
 *
 * 【主要功能】
 * 1. 智能体创建：spawnAgent, spawnAgentAs
 * 2. 智能体恢复：restoreAgentsFromOrg
 * 3. 智能体注册：registerAgentInstance, registerRoleBehavior
 * 4. 智能体查询：getAgentStatus, listAgentInstances, getQueueDepths
 * 5. 智能体中断：abortAgentLlmCall, cascadeStopAgents
 * 6. 智能体暂停/恢复：pauseAgent, resumeAgent
 * 7. 工作空间查找：findWorkspaceIdForAgent
 *
 * 【与其他模块的关系】
 * - 被 Runtime 主类调用
 * - 使用 AgentManager 的功能
 * - 使用 RuntimeState 管理状态
 * - 使用 StateMachine 管理状态转换
 * - 使用 StateLogger 记录状态日志
 *
 * @module runtime/runtime_lifecycle
 */

import { Agent } from "../../agents/agent.js";
import { StateMachine, StateMachineManager } from "./state_machine.js";
import { StateLogger } from "./state_logger.js";
import { AgentStatus } from "../../types/global.js";

/**
 * Runtime 生命周期管理器类
 * 
 * 负责智能体的完整生命周期管理。
 */
export class RuntimeLifecycle {
  /**
   * 创建生命周期管理器实例
   *
   * @param {object} runtime - Runtime 实例引用
   */
  constructor(runtime) {
    /** @type {object} Runtime 实例引用 */
    this.runtime = runtime;

    /** @type {StateMachineManager} 状态机管理器 */
    this._stateMachineManager = new StateMachineManager({
      logger: runtime.log
    });

    /** @type {StateLogger} 状态日志记录器 */
    this._stateLogger = new StateLogger({
      logger: runtime.log,
      storagePath: runtime._dataDir ? `${runtime._dataDir}/state` : null
    });
  }

  /**
   * 创建并注册智能体实例
   * 
   * 【创建流程】
   * 1. 验证 parentAgentId 参数
   * 2. 在组织中创建智能体记录
   * 3. 获取角色信息和行为工厂
   * 4. 创建 Agent 实例
   * 5. 注册到运行时
   * 6. 为 root 的直接子智能体分配工作空间
   * 
   * @param {object} input - 创建参数
   * @param {string} input.roleId - 角色ID
   * @param {string} input.parentAgentId - 父智能体ID（必填）
   * @returns {Promise<Agent>} 创建的智能体实例
   * @throws {Error} 如果 parentAgentId 缺失
   */
  async spawnAgent(input) {
    return await this.runtime._agentManager.spawnAgent(input);
  }

  /**
   * 以调用者身份创建子智能体
   * 
   * parentAgentId 由系统自动填充为调用者的 ID。
   * 
   * @param {string} callerAgentId - 调用者智能体ID
   * @param {object} input - 创建参数
   * @param {string} input.roleId - 角色ID
   * @returns {Promise<Agent>} 创建的智能体实例
   * @throws {Error} 如果 parentAgentId 与调用者不匹配
   */
  async spawnAgentAs(callerAgentId, input) {
    return await this.runtime._agentManager.spawnAgentAs(callerAgentId, input);
  }

  /**
   * 从组织状态恢复智能体实例到内存中
   * 
   * 在服务器重启后调用，确保之前创建的智能体能够继续处理消息。
   * 
   * @returns {Promise<void>}
   */
  async restoreAgentsFromOrg() {
    return await this.runtime._agentManager.restoreAgentsFromOrg();
  }

  /**
   * 注册某个角色名对应的行为工厂
   * 
   * @param {string} roleName - 角色名称
   * @param {(ctx: any) => Function} behaviorFactory - 行为工厂函数
   */
  registerRoleBehavior(roleName, behaviorFactory) {
    this.runtime._behaviorRegistry.set(roleName, behaviorFactory);
  }

  /**
   * 向运行时注册一个智能体实例
   * 
   * @param {Agent} agent - 智能体实例
   */
  registerAgentInstance(agent) {
    this.runtime._agentManager.registerAgentInstance(agent);
  }

  /**
   * 列出当前运行时已注册的智能体实例
   * 
   * @returns {{id: string, roleId: string, roleName: string}[]} 智能体信息数组
   */
  listAgentInstances() {
    return this.runtime._agentManager.listAgentInstances();
  }

  /**
   * 获取指定智能体的状态信息
   * 
   * @param {string} agentId - 智能体ID
   * @returns {{id: string, roleId: string, roleName: string, parentAgentId: string|null, status: string, queueDepth: number, conversationLength: number}|null}
   */
  getAgentStatus(agentId) {
    return this.runtime._agentManager.getAgentStatus(agentId);
  }

  /**
   * 获取所有智能体的队列深度
   * 
   * @returns {{agentId: string, queueDepth: number}[]} 队列深度数组
   */
  getQueueDepths() {
    const result = [];
    for (const agentId of this.runtime._agents.keys()) {
      const queueDepth = this.runtime.bus.getQueueDepth(agentId);
      result.push({ agentId, queueDepth });
    }
    return result;
  }

  /**
   * 中止智能体的 LLM 调用
   * 
   * 【中止流程】
   * 1. 验证智能体是否存在
   * 2. 检查智能体是否正在等待 LLM 响应
   * 3. 调用 LLM 客户端的 abort 方法
   * 4. 更新智能体状态
   * 
   * @param {string} agentId - 智能体ID
   * @returns {{ok: boolean, agentId: string, aborted: boolean}} 中止结果
   */
  abortAgentLlmCall(agentId) {
    const runtime = this.runtime;
    
    // 验证智能体是否存在
    if (!runtime._agents.has(agentId)) {
      void runtime.log?.warn?.("中止 LLM 调用失败：智能体不存在", { agentId });
      return { ok: false, agentId, aborted: false };
    }
    
    // 检查智能体状态
    const status = runtime._state.getAgentComputeStatus(agentId);
    if (status !== 'waiting_llm') {
      void runtime.log?.info?.("智能体未在等待 LLM 响应", { agentId, status });
      return { ok: true, agentId, aborted: false };
    }
    
    // 中止 LLM 调用
    const aborted = runtime.llm?.abort(agentId) ?? false;
    
    if (aborted) {
      // 更新智能体状态为 idle
      runtime._state.setAgentComputeStatus(agentId, 'idle');
      void runtime.log?.info?.("成功中止 LLM 调用", { agentId });
    } else {
      void runtime.log?.warn?.("中止 LLM 调用失败", { agentId });
    }
    
    return { ok: true, agentId, aborted };
  }

  /**
   * 级联停止所有子智能体
   * 
   * 【停止流程】
   * 1. 收集所有子智能体（递归）
   * 2. 对每个子智能体执行停止操作：
   *    - 设置状态为 stopping
   *    - 中止 LLM 调用
   *    - 清空消息队列
   *    - 设置最终状态为 stopped
   * 
   * @param {string} parentAgentId - 父智能体ID
   * @returns {string[]} 被停止的智能体ID列表
   */
  cascadeStopAgents(parentAgentId) {
    const runtime = this.runtime;
    const stoppedAgents = [];
    
    // 收集所有子智能体
    const descendants = runtime._agentManager.collectDescendantAgents(parentAgentId);
    
    // 对每个子智能体执行停止操作
    for (const agentId of descendants) {
      const agent = runtime._agents.get(agentId);
      if (!agent) continue;
      
      const currentStatus = runtime._state.getAgentComputeStatus(agentId);
      
      // 只停止活跃的智能体
      if (currentStatus === 'waiting_llm' || currentStatus === 'processing' || currentStatus === 'idle') {
        // 设置状态为 stopping
        runtime._state.setAgentComputeStatus(agentId, 'stopping');
        
        // 中止 LLM 调用
        const aborted = runtime.llm?.abort(agentId) ?? false;
        if (aborted) {
          void runtime.log?.info?.("级联停止：中止 LLM 调用", { agentId, parentAgentId });
        }
        
        // 清空消息队列
        const clearedMessages = runtime.bus?.clearQueue(agentId) ?? [];
        const clearedCount = Array.isArray(clearedMessages) ? clearedMessages.length : 0;
        if (clearedCount > 0) {
          void runtime.log?.info?.("级联停止：清空消息队列", { agentId, parentAgentId, clearedCount });
        }
        
        // 设置最终状态为 stopped
        runtime._state.setAgentComputeStatus(agentId, 'stopped');
        
        stoppedAgents.push(agentId);
        
        void runtime.log?.info?.("级联停止智能体", { agentId, parentAgentId });
      }
    }
    
    return stoppedAgents;
  }

  /**
   * 通过祖先链查找智能体的工作空间ID
   *
   * 从当前智能体开始向上查找，直到找到第一个有工作空间的祖先。
   *
   * @param {string} agentId - 智能体ID
   * @returns {string|null} 工作空间ID，如果没有则返回 null
   */
  findWorkspaceIdForAgent(agentId) {
    return this.runtime._agentManager.findWorkspaceIdForAgent(agentId);
  }

  /**
   * 暂停智能体
   *
   * 【暂停流程】
   * 1. 验证智能体是否存在
   * 2. 检查当前状态是否允许暂停
   * 3. 执行状态转换到 paused
   * 4. 记录状态转换日志
   *
   * @param {string} agentId - 智能体ID
   * @param {object} options - 暂停选项
   * @param {string} [options.reason] - 暂停原因
   * @param {Record<string, unknown>} [options.metadata] - 附加元数据
   * @returns {{ok: boolean, paused: boolean, error?: string}} 暂停结果
   */
  pauseAgent(agentId, options = {}) {
    const runtime = this.runtime;

    // 验证智能体是否存在
    if (!runtime._agents.has(agentId)) {
      void runtime.log?.warn?.("暂停智能体失败：智能体不存在", { agentId });
      return { ok: false, paused: false, error: "agent_not_found" };
    }

    // 获取或创建状态机
    const stateMachine = this._stateMachineManager.getOrCreateMachine(agentId, 'active');

    // 尝试转换到 paused 状态
    const result = stateMachine.transitionTo({
      targetState: 'paused',
      agentId,
      reason: options.reason || 'manual_pause',
      metadata: options.metadata
    });

    if (!result.success) {
      void runtime.log?.warn?.("暂停智能体失败：状态转换被拒绝", {
        agentId,
        currentState: stateMachine.currentState,
        error: result.error
      });
      return { ok: false, paused: false, error: result.error };
    }

    // 记录到状态日志
    this._stateLogger.logTransition({
      agentId,
      fromState: result.previousState,
      toState: 'paused',
      timestamp: new Date(),
      reason: options.reason || 'manual_pause',
      metadata: options.metadata
    });

    // 更新组织状态
    const meta = runtime._agentMetaById.get(agentId);
    if (meta) {
      meta.status = 'paused';
    }

    void runtime.log?.info?.("智能体已暂停", {
      agentId,
      previousState: result.previousState,
      reason: options.reason
    });

    // 记录生命周期事件
    void runtime.loggerRoot?.logAgentLifecycleEvent?.("agent_paused", {
      agentId,
      reason: options.reason || 'manual_pause'
    });

    return { ok: true, paused: true };
  }

  /**
   * 恢复智能体
   *
   * 【恢复流程】
   * 1. 验证智能体是否存在
   * 2. 检查当前状态是否允许恢复
   * 3. 执行状态转换到 active
   * 4. 记录状态转换日志
   *
   * @param {string} agentId - 智能体ID
   * @param {object} options - 恢复选项
   * @param {string} [options.reason] - 恢复原因
   * @param {Record<string, unknown>} [options.metadata] - 附加元数据
   * @returns {{ok: boolean, resumed: boolean, error?: string}} 恢复结果
   */
  resumeAgent(agentId, options = {}) {
    const runtime = this.runtime;

    // 验证智能体是否存在
    if (!runtime._agents.has(agentId)) {
      void runtime.log?.warn?.("恢复智能体失败：智能体不存在", { agentId });
      return { ok: false, resumed: false, error: "agent_not_found" };
    }

    // 获取状态机
    const stateMachine = this._stateMachineManager.getMachine(agentId);

    if (!stateMachine) {
      void runtime.log?.warn?.("恢复智能体失败：状态机不存在", { agentId });
      return { ok: false, resumed: false, error: "state_machine_not_found" };
    }

    // 尝试转换到 active 状态
    const result = stateMachine.transitionTo({
      targetState: 'active',
      agentId,
      reason: options.reason || 'manual_resume',
      metadata: options.metadata
    });

    if (!result.success) {
      void runtime.log?.warn?.("恢复智能体失败：状态转换被拒绝", {
        agentId,
        currentState: stateMachine.currentState,
        error: result.error
      });
      return { ok: false, resumed: false, error: result.error };
    }

    // 记录到状态日志
    this._stateLogger.logTransition({
      agentId,
      fromState: result.previousState,
      toState: 'active',
      timestamp: new Date(),
      reason: options.reason || 'manual_resume',
      metadata: options.metadata
    });

    // 更新组织状态
    const meta = runtime._agentMetaById.get(agentId);
    if (meta) {
      meta.status = 'active';
    }

    void runtime.log?.info?.("智能体已恢复", {
      agentId,
      previousState: result.previousState,
      reason: options.reason
    });

    // 记录生命周期事件
    void runtime.loggerRoot?.logAgentLifecycleEvent?.("agent_resumed", {
      agentId,
      reason: options.reason || 'manual_resume'
    });

    return { ok: true, resumed: true };
  }

  /**
   * 获取智能体的状态机
   *
   * @param {string} agentId - 智能体ID
   * @returns {StateMachine|undefined} 状态机实例，不存在则返回undefined
   */
  getStateMachine(agentId) {
    return this._stateMachineManager.getMachine(agentId);
  }

  /**
   * 获取智能体的状态历史
   *
   * @param {string} agentId - 智能体ID
   * @param {object} [options] - 查询选项
   * @returns {Array} 状态转换历史
   */
  getStateHistory(agentId, options) {
    return this._stateLogger.getHistory(agentId, options);
  }

  /**
   * 获取状态日志记录器
   *
   * @returns {StateLogger} 状态日志记录器实例
   */
  getStateLogger() {
    return this._stateLogger;
  }

  /**
   * 获取状态机管理器
   *
   * @returns {StateMachineManager} 状态机管理器实例
   */
  getStateMachineManager() {
    return this._stateMachineManager;
  }
}
