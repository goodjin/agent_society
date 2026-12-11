// @ts-nocheck
/* eslint-disable no-return-await, require-await, no-unused-vars */
/* eslint-disable @typescript-eslint/no-unused-vars, no-empty-function */
/**
 * 智能体管理器模块
 *
 * 本模块负责智能体的生命周期管理，是 Runtime 的子模块之一。
 *
 * 【设计初衷】
 * 智能体是系统的核心执行单元，需要统一管理其创建、注册、状态跟踪和终止。
 * 将这些功能集中到一个模块，便于维护智能体的一致性和完整性。
 *
 * 【主要功能】
 * 1. 创建和注册智能体实例
 * 2. 管理智能体的父子关系
 * 3. 跟踪智能体的活动状态
 * 4. 终止智能体（包括级联终止子智能体）
 * 5. 从持久化状态恢复智能体
 *
 * 【智能体生命周期】
 * 1. 创建：通过 spawnAgent/spawnAgentAs 创建
 * 2. 注册：registerAgentInstance 注册到运行时
 * 3. 活动：处理消息，更新活动时间
 * 4. 终止：terminateAgent 终止并清理资源
 *
 * 【与其他模块的关系】
 * - 被 ToolExecutor 调用来处理 spawn_agent_with_task、terminate_agent 等工具
 * - 使用 Runtime 的 org 管理组织状态
 * - 使用 Runtime 的 bus 发送消息
 * - 使用 Runtime 的 workspaceManager 管理工作空间
 *
 * @module runtime/agent_manager
 */

import { Agent } from '../../agents/agent.js';
import { nameGenerator } from '../utils/name-generator.js';
import path from 'node:path';
import { homedir } from 'node:os';
import { existsSync, readFileSync } from 'node:fs';

/**
 * 展开波浪号路径
 * @param {string} filePath - 文件路径
 * @returns {string} 展开后的绝对路径
 */
function expandTilde(filePath) {
  if (typeof filePath !== 'string') {
    return filePath;
  }
  if (filePath.startsWith('~/')) {
    return path.join(homedir(), filePath.slice(2));
  }
  if (filePath.startsWith('~\\')) {
    return path.join(homedir(), filePath.slice(2));
  }
  return filePath;
}

function toIsoTimestamp(value) {
  if (typeof value === 'string') {
    return value;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return new Date(value).toISOString();
  }
  return null;
}

/**
 * 智能体管理器类
 *
 * 负责智能体的完整生命周期管理。
 */
export class AgentManager {
  /**
   * 创建智能体管理器实例
   *
   * @param {object} runtime - Runtime 实例引用
   */
  constructor(runtime) {
    /** @type {object} Runtime 实例引用 */
    this.runtime = runtime;
  }

  async _resolveRolePrompt(role, variables = {}) {
    if (role?.promptTemplateId && this.runtime.prompts?.renderPromptTemplate) {
      return await this.runtime.prompts.renderPromptTemplate(role.promptTemplateId, {
        roleId: role.id ?? '',
        roleName: role.name ?? '',
        ...variables,
      });
    }
    return role?.rolePrompt ?? '';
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
    const runtime = this.runtime;

    // 验证 parentAgentId
    if (
      !input
      || typeof input.parentAgentId !== 'string'
      || input.parentAgentId.length === 0
      || input.parentAgentId === 'null'
      || input.parentAgentId === 'undefined'
    ) {
      throw new Error('parentAgentId_required');
    }

    const role = runtime.org.getRole(input.roleId);
    const roleName = role?.name ?? 'unknown';

    // taskId 继承机制：如果没有 taskId 但父智能体有 taskId，继承父智能体的 taskId
    let taskId = input.taskId;
    if (!taskId && input.parentAgentId) {
      const parentTaskId = runtime._getAgentTaskId(input.parentAgentId);
      if (parentTaskId) {
        taskId = parentTaskId;
        void runtime.log?.info?.('智能体继承父智能体的 taskId', {
          roleId: input.roleId,
          parentAgentId: input.parentAgentId,
          inheritedTaskId: taskId
        });
      }
    }

    // 获取所有已存在的智能体姓名,确保不重复
    const existingAgentNames = new Set();
    for (const [agentId, agentMeta] of runtime._agentMetaById) {
      const agent = runtime._agents.get(agentId);
      if (agent?.agentName) {
        existingAgentNames.add(agent.agentName);
      }
    }

    // 为智能体生成唯一姓名
    const agentName = nameGenerator.generateName({
      roleName: roleName,
      gender: 'neutral',
      existingNames: existingAgentNames
    });

    // 获取行为工厂或使用默认 LLM 行为
    const behaviorFactory = runtime._behaviorRegistry.get(roleName);
    const behavior = behaviorFactory
      ? behaviorFactory(runtime._buildAgentContext())
      : runtime.llm
        ? async (ctx, message) => await runtime._handleWithLlm(ctx, message)
        : async () => {};

    // 创建智能体实例
    const rolePrompt = await this._resolveRolePrompt(role, {
      agentId: '',
      agentName,
      taskId: taskId ?? '',
    });

    // 在组织中创建智能体记录。模板解析成功后才持久化，避免半创建元数据。
    const meta = await runtime.org.createAgent({ ...input, taskId, agentName });

    const agent = new Agent({
      id: meta.id,
      roleId: meta.roleId,
      roleName,
      rolePrompt,
      agentName: agentName, // 添加生成的姓名
      behavior
    });

    // 注册智能体
    this.registerAgentInstance(agent);
    runtime._agentMetaById.set(agent.id, {
      id: meta.id,
      roleId: meta.roleId,
      parentAgentId: meta.parentAgentId ?? null,
      agentName: agentName, // 添加姓名到元数据
      taskId: meta.taskId ?? null // 添加 taskId 到元数据，用于工作空间查找
    });

    // 初始化活动时间
    runtime._agentLastActivityTime.set(agent.id, Date.now());

    // ==================== 初始化记忆档案 ====================
    if (runtime.memorySystem) {
      try {
        await runtime.memorySystem.initializeAgent(agent.id, {
          agentName: agentName,
          roleName: roleName,
          parentAgentId: meta.parentAgentId,
          roleId: meta.roleId
        });
        void runtime.log?.info?.('智能体记忆档案已初始化', {
          agentId: agent.id,
          agentName
        });
      } catch (error) {
        void runtime.log?.warn?.('智能体记忆档案初始化失败', {
          agentId: agent.id,
          error: error.message
        });
      }
    }

    // 工作空间处理：统一使用任务工作空间
    // 如果智能体有 taskId，使用任务工作空间（已在 submitRequirement 时创建）
    if (taskId) {
      // 验证工作空间存在
      if (!runtime.workspaceManager.hasWorkspace(taskId)) {
        void runtime.log?.error?.('任务工作空间不存在', {
          agentId: agent.id,
          taskId: taskId
        });
        // 注意：这里不抛出错误，因为工作空间可能在文件操作时才被真正创建
      } else {
        void runtime.log?.info?.('智能体使用任务工作空间', {
          agentId: agent.id,
          taskId: taskId
        });
      }
      // 不再为智能体单独分配工作空间
    } else if (agent.id === 'root') {
      // root 智能体需要一个专用工作空间（用于临时文件等）
      const workspaceId = 'root';
      const dataDir = runtime._dataDir ?? 'agent-society-data';
      const workspacePath = path.resolve(dataDir, 'workspaces', workspaceId);

      const result = await runtime.workspaceManager.assignWorkspace(workspaceId, workspacePath);

      if (result.ok) {
        void runtime.log?.info?.('root 工作空间已分配', {
          workspaceId,
          workspacePath
        });
      }
    } else {
      // 非 root 智能体必须有 taskId
      void runtime.log?.warn?.('智能体未绑定任务，将无法使用文件操作工具', {
        agentId: agent.id,
        parentAgentId: input.parentAgentId,
        hint: '使用 spawn_agent_with_task 并确保传递或继承 taskId'
      });
    }
    // 子智能体继承父智能体的 taskId，共享同一工作空间

    void runtime.log?.info?.('创建智能体实例', {
      id: agent.id,
      roleId: agent.roleId,
      roleName: agent.roleName,
      agentName: agentName,
      parentAgentId: meta.parentAgentId ?? null
    });

    // 记录生命周期事件
    void runtime.loggerRoot?.logAgentLifecycleEvent?.('agent_created', {
      agentId: agent.id,
      roleId: agent.roleId,
      roleName: agent.roleName,
      agentName: agentName,
      parentAgentId: meta.parentAgentId ?? null
    });

    return agent;
  }

  /**
   * 以调用者身份创建子智能体
   *
   * parentAgentId 由系统自动填充为调用者的 ID。
   *
   * @param {string} callerAgentId - 调用者智能体ID
   * @param {object} input - 创建参数
   * @param {string} input.roleId - 角色ID
   * @param {string} [input.taskId] - 可选的任务ID
   * @param {string} [input.taskDirName] - 可选的描述性目录名
   * @returns {Promise<Agent>} 创建的智能体实例
   * @throws {Error} 如果 parentAgentId 与调用者不匹配
   */
  async spawnAgentAs(callerAgentId, input) {
    const rawParent = input?.parentAgentId;
    const missingParent = rawParent === null || rawParent === undefined || rawParent === '' || rawParent === 'null' || rawParent === 'undefined';

    if (!missingParent && String(rawParent) !== String(callerAgentId)) {
      throw new Error('invalid_parentAgentId');
    }

    // 传递 taskId 和 taskDirName 参数（如果存在）
    return await this.spawnAgent({
      roleId: input.roleId,
      parentAgentId: callerAgentId,
      taskId: input.taskId ?? null,
      taskDirName: input.taskDirName ?? null
    });
  }

  /**
   * 注册智能体实例到运行时
   *
   * @param {Agent} agent - 智能体实例
   */
  registerAgentInstance(agent) {
    this.runtime._agents.set(agent.id, agent);
  }

  /**
   * 获取智能体实例（支持从持久化加载）
   * 如果内存中没有，尝试从持久化加载
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<object|null>} 智能体实例，如果不存在返回 null
   */
  async getAgentOrLoad(agentId) {
    // 先从内存中查找
    const agent = this.runtime._agents.get(agentId);
    if (agent) {
      return agent;
    }

    // 内存中没有，检查是否在组织元数据中存在（未终止的）
    const meta = this.runtime.org.getAgent(agentId);
    if (!meta || meta.status === 'terminated') {
      return null;
    }

    const persistedState = this._readPersistedAgentState(agentId);
    if (persistedState.status === 'corrupt') {
      void this.runtime.log?.warn?.('加载智能体失败：持久化状态损坏', { agentId });
      return null;
    }

    // 从组织元数据恢复智能体
    void this.runtime.log?.info?.('从持久化加载智能体到内存', { agentId });

    // 获取角色信息
    const role = this.runtime.org.getRole(meta.roleId);
    if (!role) {
      void this.runtime.log?.warn?.('加载智能体失败：角色不存在', {
        agentId,
        roleId: meta.roleId
      });
      return null;
    }

    // 创建智能体实例
    const roleName = role.name ?? 'unknown';
    const behaviorFactory = this.runtime._behaviorRegistry.get(roleName);
    const behavior = behaviorFactory
      ? behaviorFactory(this.runtime._buildAgentContext())
      : this.runtime.llm
        ? async (ctx, message) => await this.runtime._handleWithLlm(ctx, message)
        : async () => {};

    // 获取或生成智能体姓名
    let agentName = meta.agentName;
    if (!agentName && persistedState.status === 'ok') {
      agentName = persistedState.state.agentName;
    }
    if (!agentName) {
      const existingAgentNames = new Set();
      for (const [_, agentMeta] of this.runtime._agentMetaById) {
        if (agentMeta.agentName) {
          existingAgentNames.add(agentMeta.agentName);
        }
      }
      agentName = nameGenerator.generateName({
        roleName: roleName,
        gender: 'neutral',
        existingNames: existingAgentNames
      });
    }

    const taskId = meta.taskId ?? persistedState.state?.taskId ?? null;
    const parentAgentId = meta.parentAgentId ?? persistedState.state?.parentAgentId ?? null;

    const rolePrompt = await this._resolveRolePrompt(role, {
      agentId: meta.id,
      agentName,
      taskId: taskId ?? '',
    });

    const newAgent = new Agent({
      id: meta.id,
      roleId: meta.roleId,
      roleName,
      rolePrompt,
      agentName: agentName,
      behavior
    });

    // 注册到运行时
    this.registerAgentInstance(newAgent);
    this.runtime._agentMetaById.set(newAgent.id, {
      id: meta.id,
      roleId: meta.roleId,
      parentAgentId,
      agentName: agentName,
      taskId
    });
    const lastActivity = persistedState.state?.lastActivity ?? Date.now();
    this.runtime._agentLastActivityTime.set(newAgent.id, lastActivity);
    meta.agentName = agentName;
    meta.taskId = taskId;
    meta.parentAgentId = parentAgentId;
    meta.lastLoadedAt = new Date().toISOString();
    meta.lastRecoveredAt = meta.lastLoadedAt;

    void this.runtime.log?.info?.('智能体已加载到内存', {
      agentId: newAgent.id,
      agentName: agentName,
      roleName: roleName
    });

    return newAgent;
  }

  /**
   * 列出所有已注册的智能体实例
   *
   * @returns {{id: string, roleId: string, roleName: string}[]} 智能体信息数组
   */
  listAgentInstances() {
    return Array.from(this.runtime._agents.values()).map((a) => ({
      id: a.id,
      roleId: a.roleId,
      roleName: a.roleName
    }));
  }

  /**
   * 获取智能体状态信息
   *
   * @param {string} agentId - 智能体ID
   * @returns {object|null} 智能体状态，不存在则返回 null
   */
  getAgentStatus(agentId) {
    return this.getAgentLifecycleView(agentId);
  }

  getAgentLifecycleView(agentId) {
    const runtime = this.runtime;
    const agent = runtime._agents.get(agentId);
    const orgMeta = runtime.org?.getAgent?.(agentId) ?? null;
    const runtimeMeta = runtime._agentMetaById.get(agentId) ?? null;
    const isSystemAgent = agentId === 'root' || agentId === 'user';

    if (!agent && !orgMeta && !isSystemAgent) {
      return null;
    }

    const roleId = agent?.roleId ?? orgMeta?.roleId ?? runtimeMeta?.roleId ?? (isSystemAgent ? agentId : null);
    const role = roleId ? runtime.org?.getRole?.(roleId) : null;
    const roleName = agent?.roleName ?? role?.name ?? orgMeta?.roleName ?? runtimeMeta?.roleName ?? null;
    const lifecycleStatus = orgMeta?.status ?? (isSystemAgent || agent ? 'active' : 'missing');
    const computeStatus = runtime._state?.getAgentComputeStatus?.(agentId)
      ?? runtime.getAgentComputeStatus?.(agentId)
      ?? null;
    const loaded = runtime._agents.has(agentId);
    const queueDepth = runtime.bus?.getQueueDepth?.(agentId) ?? 0;
    const conversation = runtime._conversations?.get?.(agentId);
    const conversationLength = conversation ? conversation.length : 0;
    const persistedState = loaded ? { status: 'loaded', state: null } : this._readPersistedAgentState(agentId);
    const lastActivity = runtime._agentLastActivityTime.get(agentId)
      ?? persistedState.state?.lastActivity
      ?? orgMeta?.lastActivity
      ?? orgMeta?.lastActiveAt
      ?? null;

    let recoveryStatus = 'ready';
    let recoverable = true;

    if (loaded) {
      recoveryStatus = lifecycleStatus === 'paused' || computeStatus === 'paused' ? 'paused' : 'loaded';
    } else if (lifecycleStatus === 'terminated') {
      recoverable = false;
      recoveryStatus = 'terminated';
    } else if (!role && !isSystemAgent) {
      recoverable = false;
      recoveryStatus = 'role_missing';
    } else if (persistedState.status === 'corrupt') {
      recoverable = false;
      recoveryStatus = 'state_corrupt';
    } else if (persistedState.status === 'missing') {
      recoverable = lifecycleStatus !== 'terminated';
      recoveryStatus = 'state_missing';
    } else if (lifecycleStatus === 'paused' || computeStatus === 'paused') {
      recoveryStatus = 'paused';
    }

    return {
      id: agentId,
      roleId,
      roleName,
      parentAgentId: runtimeMeta?.parentAgentId ?? orgMeta?.parentAgentId ?? persistedState.state?.parentAgentId ?? null,
      taskId: runtimeMeta?.taskId ?? orgMeta?.taskId ?? persistedState.state?.taskId ?? null,
      agentName: agent?.agentName ?? runtimeMeta?.agentName ?? orgMeta?.agentName ?? persistedState.state?.agentName ?? null,
      status: lifecycleStatus,
      lifecycleStatus,
      computeStatus,
      loaded,
      recoverable,
      recoveryStatus,
      queueDepth,
      conversationLength,
      lastActiveAt: toIsoTimestamp(lastActivity),
      lastLoadedAt: orgMeta?.lastLoadedAt ?? null,
      lastUnloadedAt: orgMeta?.lastUnloadedAt ?? null,
      lastRecoveredAt: orgMeta?.lastRecoveredAt ?? null,
    };
  }

  getAgentControlState(agentId) {
    const runtime = this.runtime;
    const orgAgent = runtime.org?.getAgent?.(agentId) || null;
    const isSystemAgent = agentId === 'root' || agentId === 'user';
    const exists = isSystemAgent || runtime._agents.has(agentId) || !!orgAgent;
    const lifecycleStatus = orgAgent?.status || (exists ? 'active' : null);
    const computeStatus = runtime._state?.getAgentComputeStatus?.(agentId) || 'idle';
    const allowedActions = [];
    const unavailableReasons = {};

    if (!exists) {
      return {
        exists,
        lifecycleStatus,
        computeStatus,
        allowedActions,
        unavailableReasons: {
          pause: 'agent_not_found',
          resume: 'agent_not_found',
          terminate: 'agent_not_found'
        }
      };
    }

    if (lifecycleStatus === 'terminated') {
      return {
        exists,
        lifecycleStatus,
        computeStatus,
        allowedActions,
        unavailableReasons: {
          pause: 'agent_already_terminated',
          resume: 'agent_already_terminated',
          terminate: 'agent_already_terminated'
        }
      };
    }

    if (lifecycleStatus === 'paused' || computeStatus === 'paused') {
      allowedActions.push('resume');
      unavailableReasons.pause = 'agent_already_paused';
    } else {
      allowedActions.push('pause');
      unavailableReasons.resume = 'agent_not_paused';
    }

    if (isSystemAgent) {
      unavailableReasons.terminate = 'cannot_terminate_system_agent';
    } else {
      allowedActions.push('terminate');
    }

    return { exists, lifecycleStatus, computeStatus, allowedActions, unavailableReasons };
  }

  async pauseAgent(agentId, reason = '用户暂停') {
    const state = this.getAgentControlState(agentId);
    if (!state.exists) {
      return { ok: false, error: 'agent_not_found', agentId };
    }
    if (!state.allowedActions.includes('pause')) {
      return {
        ok: false,
        error: state.unavailableReasons.pause || 'agent_not_pausable',
        agentId,
        currentStatus: state.lifecycleStatus,
        allowedActions: state.allowedActions
      };
    }

    this.runtime.abortAgentLlmCall?.(agentId);
    this.runtime._state?.setAgentComputeStatus?.(agentId, 'paused');
    const orgAgent = this.runtime.org?.getAgent?.(agentId);
    if (orgAgent) {
      orgAgent.status = 'paused';
      orgAgent.pausedAt = new Date().toISOString();
      orgAgent.pauseReason = reason;
      await this.runtime.org.persist?.();
    }
    return { ok: true, agentId, status: 'paused', action: 'pause' };
  }

  async resumeAgent(agentId, reason = '用户恢复') {
    const state = this.getAgentControlState(agentId);
    if (!state.exists) {
      return { ok: false, error: 'agent_not_found', agentId };
    }
    if (!state.allowedActions.includes('resume')) {
      return {
        ok: false,
        error: state.unavailableReasons.resume || 'agent_not_resumable',
        agentId,
        currentStatus: state.lifecycleStatus,
        allowedActions: state.allowedActions
      };
    }

    this.runtime._state?.setAgentComputeStatus?.(agentId, 'idle');
    const orgAgent = this.runtime.org?.getAgent?.(agentId);
    if (orgAgent) {
      orgAgent.status = 'active';
      orgAgent.resumedAt = new Date().toISOString();
      orgAgent.resumeReason = reason;
      await this.runtime.org.persist?.();
    }
    return { ok: true, agentId, status: 'active', action: 'resume' };
  }

  async terminateAgentByAdmin(agentId, terminatedBy = 'user', reason = '用户终止') {
    const state = this.getAgentControlState(agentId);
    if (!state.exists) {
      return { ok: false, error: 'agent_not_found', agentId };
    }
    if (!state.allowedActions.includes('terminate')) {
      return {
        ok: false,
        error: state.unavailableReasons.terminate || 'agent_not_terminable',
        agentId,
        currentStatus: state.lifecycleStatus,
        allowedActions: state.allowedActions
      };
    }

    this.runtime.abortAgentLlmCall?.(agentId);
    this.runtime.bus?.clearQueue?.(agentId);
    this.runtime._state?.setAgentComputeStatus?.(agentId, 'stopped');
    const termination = await this.runtime.org.recordTermination(agentId, terminatedBy, reason);
    this.runtime._agents.delete(agentId);
    this.runtime._conversations.delete(agentId);
    this.runtime._agentMetaById.delete(agentId);
    this.runtime._agentLastActivityTime.delete(agentId);
    this.runtime._idleWarningEmitted?.delete(agentId);
    return { ok: true, agentId, status: 'terminated', action: 'terminate', termination };
  }

  /**
   * 终止智能体
   *
   * 【终止流程】
   * 1. 验证调用者权限（只能终止自己的子智能体）
   * 2. 收集所有需要终止的智能体（包括级联终止的后代）
   * 3. 处理待处理消息
   * 4. 清理运行时状态
   * 5. 持久化终止事件
   *
   * @param {object} ctx - 执行上下文
   * @param {object} args - 终止参数
   * @param {string} args.agentId - 要终止的智能体ID
   * @param {string} [args.reason] - 终止原因
   * @returns {Promise<{ok?: boolean, terminatedAgentId?: string, error?: string}>}
   */
  async terminateAgent(ctx, args) {
    const runtime = this.runtime;
    const callerId = ctx.agent?.id ?? null;
    const targetId = args?.agentId;

    if (!callerId) {
      return { error: 'missing_caller_agent' };
    }

    if (!targetId || typeof targetId !== 'string') {
      return { error: 'missing_agent_id' };
    }

    // 验证目标智能体是否存在
    if (!runtime._agents.has(targetId)) {
      void runtime.log?.warn?.('terminate_agent 目标智能体不存在', { callerId, targetId });
      return { error: 'agent_not_found', agentId: targetId };
    }

    // 验证是否为子智能体
    const targetMeta = runtime._agentMetaById.get(targetId);
    if (!targetMeta || targetMeta.parentAgentId !== callerId) {
      void runtime.log?.warn?.('terminate_agent 权限验证失败：非子智能体', {
        callerId,
        targetId,
        targetParentAgentId: targetMeta?.parentAgentId ?? null
      });
      return { error: 'not_child_agent', message: '只能终止自己创建的子智能体' };
    }

    void runtime.log?.info?.('开始终止智能体', { callerId, targetId, reason: args.reason ?? null });

    // 收集所有需要终止的智能体
    const agentsToTerminate = this.collectDescendantAgents(targetId);
    agentsToTerminate.unshift(targetId);

    // 处理待处理消息
    for (const agentId of agentsToTerminate) {
      await this._drainAgentQueue(agentId);
    }

    // 清理运行时状态（从子到父的顺序）
    for (const agentId of agentsToTerminate.reverse()) {
      runtime._agents.delete(agentId);
      runtime._conversations.delete(agentId);
      void runtime._conversationManager?.deletePersistedConversation?.(agentId);
      runtime._agentMetaById.delete(agentId);
      runtime._agentLastActivityTime.delete(agentId);
      runtime._idleWarningEmitted?.delete(agentId);

      // 删除持久化状态
      await this.deletePersistedAgentState(agentId);
    }

    // 持久化终止事件
    await runtime.org.recordTermination(targetId, callerId, args.reason);

    void runtime.log?.info?.('智能体终止完成', { callerId, targetId });

    // 记录生命周期事件
    void runtime.loggerRoot?.logAgentLifecycleEvent?.('agent_terminated', {
      agentId: targetId,
      terminatedBy: callerId,
      reason: args.reason ?? null
    });

    return { ok: true, terminatedAgentId: targetId };
  }

  /**
   * 从组织状态恢复智能体实例
   *
   * 在服务器重启后调用，确保之前创建的智能体能够继续处理消息。
   *
   * @returns {Promise<void>}
   */
  async restoreAgentsFromOrg() {
    const runtime = this.runtime;
    const agentMetas = runtime.org.listAgents();
    let restoredCount = 0;
    let skippedCount = 0;

    for (const meta of agentMetas) {
      // 跳过已终止的智能体
      if (meta.status === 'terminated') {
        skippedCount++;
        continue;
      }

      // 跳过已经注册的智能体
      if (runtime._agents.has(meta.id)) {
        continue;
      }

      // 获取角色信息
      const role = runtime.org.getRole(meta.roleId);
      if (!role) {
        void runtime.log?.warn?.('恢复智能体失败：角色不存在', {
          agentId: meta.id,
          roleId: meta.roleId,
          totalRolesInOrg: runtime.org._roles.size,
          availableRoleIds: Array.from(runtime.org._roles.keys()).slice(0, 5)
        });
        skippedCount++;
        continue;
      }

      // 创建智能体实例
      const roleName = role.name ?? 'unknown';
      const behaviorFactory = runtime._behaviorRegistry.get(roleName);
      const behavior = behaviorFactory
        ? behaviorFactory(runtime._buildAgentContext())
        : runtime.llm
          ? async (ctx, message) => await runtime._handleWithLlm(ctx, message)
          : async () => {};

      // 检查元数据中是否有姓名,如果没有则生成一个新的
      let agentName = meta.agentName;
      if (!agentName) {
        // 为恢复的智能体生成姓名
        const existingAgentNames = new Set();
        for (const [agentId, agentMeta] of runtime._agentMetaById) {
          if (agentMeta.agentName) {
            existingAgentNames.add(agentMeta.agentName);
          }
        }
        agentName = nameGenerator.generateName({
          roleName: roleName,
          gender: 'neutral',
          existingNames: existingAgentNames
        });
      }

      const rolePrompt = await this._resolveRolePrompt(role, {
        agentId: meta.id,
        agentName,
        taskId: meta.taskId ?? '',
      });

      const agent = new Agent({
        id: meta.id,
        roleId: meta.roleId,
        roleName,
        rolePrompt,
        agentName: agentName,
        behavior
      });

      this.registerAgentInstance(agent);
      runtime._agentMetaById.set(agent.id, {
        id: meta.id,
        roleId: meta.roleId,
        parentAgentId: meta.parentAgentId ?? null,
        agentName: agentName
      });
      runtime._agentLastActivityTime.set(agent.id, Date.now());
      restoredCount++;

      void runtime.log?.debug?.('恢复智能体实例', {
        id: agent.id,
        roleId: agent.roleId,
        roleName: agent.roleName,
        agentName: agentName,
        parentAgentId: meta.parentAgentId ?? null
      });
    }

    if (restoredCount > 0 || skippedCount > 0) {
      void runtime.log?.info?.('智能体恢复完成', {
        restored: restoredCount,
        skipped: skippedCount,
        total: runtime._agents.size
      });
    }

    // 向任务负责人发送系统重启通知
    if (runtime.taskStateManager && restoredCount > 0) {
      await this._notifyTaskOwnersAfterRestore(runtime);
    }
  }

  /**
   * 向任务负责人发送系统重启通知
   * @private
   * @param {object} runtime - Runtime 实例
   * @returns {Promise<void>}
   */
  async _notifyTaskOwnersAfterRestore(runtime) {
    // 获取所有未完成的任务
    const incompleteTasks = runtime.taskStateManager.getIncompleteTasks();
    let notificationSent = 0;
    const notifiedOwners = new Set();

    for (const task of incompleteTasks) {
      const ownerInfo = runtime.taskStateManager.getTaskOwner(task.id);
      if (!ownerInfo?.ownerAgentId) {
        continue;
      }

      const ownerId = ownerInfo.ownerAgentId;

      // 跳过已通知的负责人
      if (notifiedOwners.has(ownerId)) {
        continue;
      }

      // 检查负责人智能体是否存在
      const agent = runtime._agents.get(ownerId);
      if (!agent) {
        void runtime.log?.warn?.('任务负责人智能体不存在，跳过通知', {
          taskId: task.id,
          ownerId
        });
        continue;
      }

      // 发送系统重启通知
      try {
        runtime.bus.send({
          to: ownerId,
          from: 'system',
          taskId: task.id,
          payload: {
            message_type: 'system_notification',
            notification_type: 'system_restart',
            text: `系统已重启。你正在负责任务：${task.objective}\n\n请继续处理此任务。任务状态：${task.status}`,
            task_id: task.id,
            task_objective: task.objective,
            task_status: task.status,
            restarted_at: new Date().toISOString()
          }
        });

        notifiedOwners.add(ownerId);
        notificationSent++;

        void runtime.log?.info?.('发送系统重启通知', {
          taskId: task.id,
          ownerId,
          taskObjective: task.objective
        });
      } catch (error) {
        void runtime.log?.error?.('发送系统重启通知失败', {
          taskId: task.id,
          ownerId,
          error: error.message
        });
      }
    }

    if (notificationSent > 0) {
      void runtime.log?.info?.('系统重启通知发送完成', {
        notificationSent,
        incompleteTasks: incompleteTasks.length
      });
    }
  }

  /**
   * 通过祖先链查找智能体的工作空间ID
   * 原始设计：查找第一个有工作空间的祖先
   *
   * @param {string} agentId - 智能体ID
   * @returns {string|null} 工作空间ID（agentId）
   */
  /**
   * 查找智能体的工作空间ID（同步版本）
   * 统一使用任务工作空间：返回智能体所属任务的 taskId
   * 修改后：不再查找 agentId 作为工作空间ID
   *
   * @param {string} agentId - 智能体ID
   * @returns {string|null} 工作空间ID（taskId）
   */
  findWorkspaceIdForAgent(agentId) {
    const runtime = this.runtime;

    // root 特殊处理：使用自己的工作空间
    if (agentId === 'root') {
      return runtime.workspaceManager.hasWorkspace('root') ? 'root' : null;
    }

    // 优先查找 taskId（统一使用任务工作空间）
    const taskId = this.runtime._getAgentTaskId(agentId);
    if (taskId && runtime.workspaceManager.hasWorkspace(taskId)) {
      return taskId;
    }

    // 无任务智能体：返回 null（将触发 "workspace_not_assigned" 错误）
    return null;
  }

  /**
   * 通过祖先链查找智能体的工作空间ID（异步版本，自动创建）
   * 修改后：只使用 taskId 创建工作空间，不再使用 agentId 创建
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<string|null>} 工作空间ID（taskId）
   */
  async findOrCreateWorkspaceForAgent(agentId) {
    const runtime = this.runtime;

    // root 特殊处理：使用自己的工作空间
    if (agentId === 'root') {
      if (!runtime.workspaceManager.hasWorkspace('root')) {
        // 自动为 root 创建工作空间
        const dataDir = runtime._dataDir ?? 'agent-society-data';
        const workspacePath = path.resolve(dataDir, 'workspaces', 'root');

        const result = await runtime.workspaceManager.assignWorkspace('root', workspacePath);
        if (result.ok) {
          void runtime.log?.info?.('自动为 root 创建工作空间', { workspacePath });
          return 'root';
        }
      }
      return 'root';
    }

    // 优先查找 taskId（统一使用任务工作空间）
    const taskId = runtime._getAgentTaskId(agentId);
    if (taskId) {
      // 检查任务工作空间是否存在
      if (!runtime.workspaceManager.hasWorkspace(taskId)) {
        // 自动创建任务工作空间
        const dataDir = runtime._dataDir ?? 'agent-society-data';
        const workspacePath = path.resolve(dataDir, 'workspaces', taskId);

        void runtime.log?.warn?.('任务工作空间不存在，自动创建', {
          agentId,
          taskId,
          workspacePath
        });

        const result = await runtime.workspaceManager.assignWorkspace(taskId, workspacePath);
        if (result.ok) {
          void runtime.log?.info?.('任务工作空间自动创建成功', {
            agentId,
            taskId,
            workspacePath
          });
          return taskId;
        }
          void runtime.log?.error?.('任务工作空间自动创建失败', {
            agentId,
            taskId,
            error: result.error
          });
          return null;
      }
      return taskId;
    }

    // 没有 taskId 的智能体：不创建工作空间
    void runtime.log?.warn?.('智能体没有 taskId，无法创建或访问工作空间', {
      agentId,
      hint: '请使用 spawn_agent_with_task 并确保传递或继承 taskId'
    });

    return null;
  }

  /**
   * 获取智能体所属的 taskId
   *
   * @param {string} agentId - 智能体ID
   * @returns {string|null} taskId
   */
  getAgentTaskId(agentId) {
    const runtime = this.runtime;

    if (agentId === 'root' || agentId === 'user') {
      return null;
    }

    // 查找该智能体是否是某个 task 的入口智能体
    for (const [taskId, agentInfo] of runtime._rootTaskAgentByTaskId.entries()) {
      if (agentInfo.id === agentId) {
        return taskId;
      }
    }

    // 追溯父链
    let currentId = agentId;
    const visited = new Set();

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);

      for (const [taskId, agentInfo] of runtime._rootTaskAgentByTaskId.entries()) {
        if (agentInfo.id === currentId) {
          return taskId;
        }
      }

      const meta = runtime._agentMetaById.get(currentId);
      if (!meta?.parentAgentId || meta.parentAgentId === 'root') {
        break;
      }
      currentId = meta.parentAgentId;
    }

    return null;
  }

  /**
   * 收集指定智能体的所有后代智能体ID
   *
   * @param {string} parentId - 父智能体ID
   * @returns {string[]} 后代智能体ID数组
   */
  collectDescendantAgents(parentId) {
    const runtime = this.runtime;
    const descendants = [];

    for (const [agentId, meta] of runtime._agentMetaById) {
      if (meta.parentAgentId === parentId) {
        descendants.push(agentId);
        const grandchildren = this.collectDescendantAgents(agentId);
        descendants.push(...grandchildren);
      }
    }

    return descendants;
  }

  /**
   * 更新智能体的最后活动时间
   *
   * @param {string} agentId - 智能体ID
   */
  updateAgentActivity(agentId) {
    this.runtime._agentLastActivityTime.set(agentId, Date.now());
    this.runtime._idleWarningEmitted?.delete(agentId);
  }

  /**
   * 获取智能体的最后活动时间
   *
   * @param {string} agentId - 智能体ID
   * @returns {number|null} 时间戳（毫秒）
   */
  getAgentLastActivityTime(agentId) {
    return this.runtime._agentLastActivityTime.get(agentId) ?? null;
  }

  /**
   * 获取智能体的空闲时长
   *
   * @param {string} agentId - 智能体ID
   * @returns {number|null} 空闲时长（毫秒）
   */
  getAgentIdleTime(agentId) {
    const lastActivity = this.runtime._agentLastActivityTime.get(agentId);
    if (lastActivity === undefined) {
      return null;
    }
    return Date.now() - lastActivity;
  }

  _getPersistenceFilePath(agentId) {
    const config = this.runtime.config?.agent?.lifecycle;
    if (!config?.persistenceEnabled) {
      return null;
    }
    const persistencePath = expandTilde(config.persistencePath || '/Users/cat/agent-society-data/agents');
    return path.join(persistencePath, `${agentId}.json`);
  }

  _readPersistedAgentState(agentId) {
    const filePath = this._getPersistenceFilePath(agentId);
    if (!filePath || !existsSync(filePath)) {
      return { status: 'missing', state: null };
    }
    try {
      const raw = readFileSync(filePath, 'utf-8');
      const state = JSON.parse(raw);
      if (!state || typeof state !== 'object' || state.id !== agentId) {
        return { status: 'corrupt', state: null };
      }
      return { status: 'ok', state };
    } catch {
      return { status: 'corrupt', state: null };
    }
  }

  _isAgentSafeToUnload(agentId, idleMs) {
    const runtime = this.runtime;
    const view = this.getAgentLifecycleView(agentId);
    const idleTime = this.getAgentIdleTime(agentId);
    const isSystemAgent = agentId === 'root' || agentId === 'user';
    const activeProcessing = runtime._activeProcessingAgents?.has?.(agentId) ?? false;

    if (isSystemAgent) {
      return { ok: false, reason: 'system_agent' };
    }
    if (!view.loaded) {
      return { ok: false, reason: 'already_unloaded' };
    }
    if (view.lifecycleStatus !== 'active') {
      return { ok: false, reason: `lifecycle_${view.lifecycleStatus}` };
    }
    if (view.computeStatus && view.computeStatus !== 'idle') {
      return { ok: false, reason: `compute_${view.computeStatus}` };
    }
    if (view.queueDepth > 0) {
      return { ok: false, reason: 'queue_not_empty' };
    }
    if (activeProcessing) {
      return { ok: false, reason: 'active_processing' };
    }
    if (idleTime === null || idleTime < idleMs) {
      return { ok: false, reason: 'idle_threshold_not_met' };
    }
    return { ok: true, reason: 'safe' };
  }

  async unloadIdleAgents(options = {}) {
    const runtime = this.runtime;
    const config = runtime.config?.agent?.lifecycle ?? {};
    const idleMs = options.idleMs
      ?? config.unloadIdleMs
      ?? config.idleTimeout
      ?? runtime.idleWarningMs
      ?? 3600000;
    const unloaded = [];
    const skipped = [];

    for (const agentId of Array.from(runtime._agents.keys())) {
      const decision = this._isAgentSafeToUnload(agentId, idleMs);
      if (!decision.ok) {
        skipped.push({ agentId, reason: decision.reason });
        continue;
      }

      await this.persistAgentState(agentId);
      runtime._agents.delete(agentId);
      const orgMeta = runtime.org?.getAgent?.(agentId);
      if (orgMeta) {
        orgMeta.lastUnloadedAt = new Date().toISOString();
        orgMeta.loaded = false;
      }
      runtime._idleWarningEmitted?.delete?.(agentId);
      unloaded.push(agentId);
      void runtime.loggerRoot?.logAgentLifecycleEvent?.('agent_unloaded', {
        agentId,
        reason: 'idle',
        idleMs,
      });
    }

    if (unloaded.length > 0) {
      await runtime.org?.persist?.();
    }
    return { unloaded, skipped };
  }

  /**
   * 检查所有智能体的空闲状态
   *
   * @returns {{agentId: string, idleTimeMs: number}[]} 空闲超时的智能体列表
   */
  checkIdleAgents() {
    const runtime = this.runtime;
    const idleAgents = [];
    const now = Date.now();

    for (const agentId of runtime._agents.keys()) {
      const lastActivity = runtime._agentLastActivityTime.get(agentId);
      if (lastActivity === undefined) {continue;}

      const idleTimeMs = now - lastActivity;
      if (idleTimeMs > runtime.idleWarningMs) {
        idleAgents.push({ agentId, idleTimeMs });

        if (!runtime._idleWarningEmitted?.has(agentId)) {
          runtime._idleWarningEmitted?.add(agentId);
          void runtime.log?.warn?.('智能体空闲超时', {
            agentId,
            idleTimeMs,
            idleWarningMs: runtime.idleWarningMs
          });
        }
      }
    }

    return idleAgents;
  }

  /**
   * 处理智能体队列中的待处理消息（终止前调用）
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<void>}
   * @private
   */
  async _drainAgentQueue(agentId) {
    const runtime = this.runtime;
    const agent = runtime._agents.get(agentId);
    if (!agent) {return;}

    let processedCount = 0;
    const maxDrainMessages = 100;

    while (processedCount < maxDrainMessages) {
      const msg = runtime.bus.receiveNext(agentId);
      if (!msg) {break;}

      processedCount += 1;
      void runtime.log?.debug?.('终止前处理消息', {
        agentId,
        messageId: msg.id,
        from: msg.from,
        processedCount
      });

      try {
        await agent.onMessage(runtime._buildAgentContext(agent), msg);
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err ?? 'unknown error');
        void runtime.log?.error?.('终止前消息处理失败', { agentId, messageId: msg.id, message });
      }
    }

    if (processedCount > 0) {
      void runtime.log?.info?.('终止前消息处理完成', { agentId, processedCount });
    }
  }

  /**
   * 解决工作空间路径冲突
   * 如果目录名已存在，添加后缀（如 _2, _3）
   *
   * @param {string} baseDir - 基础目录
   * @param {string} dirName - 期望的目录名
   * @returns {Promise<string>} 解析后的完整路径
   * @private
   */
  async _resolveWorkspacePathConflict(baseDir, dirName) {
    const path = await import('node:path');
    const fs = await import('node:fs/promises');

    const workspacesDir = path.join(baseDir, 'workspaces');
    let finalDirName = dirName;
    let suffix = 1;

    // 检查目录是否存在
    while (true) {
      const targetPath = path.join(workspacesDir, finalDirName);
      try {
        await fs.access(targetPath);
        // 目录存在，尝试下一个后缀
        suffix += 1;
        finalDirName = `${dirName}_${suffix}`;
      } catch (err) {
        // 目录不存在，可以使用
        if (err?.code === 'ENOENT') {
          break;
        }
        // 其他错误，直接返回路径
        break;
      }
    }

    return path.join(workspacesDir, finalDirName);
  }

  /**
   * 保存智能体状态到持久化存储
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<void>}
   */
  async persistAgentState(agentId) {
    const runtime = this.runtime;
    const config = runtime.config?.agent?.lifecycle;

    if (!config?.persistenceEnabled) {
      return;
    }

    const agent = runtime._agents.get(agentId);
    if (!agent) {
      return;
    }

    const meta = runtime._agentMetaById.get(agentId);
    const lastActivity = runtime._agentLastActivityTime.get(agentId) ?? Date.now();
    const conversation = runtime._conversations.get(agentId);

    const agentState = {
      id: agent.id,
      roleId: agent.roleId,
      roleName: agent.roleName,
      agentName: agent.agentName,
      parentAgentId: meta?.parentAgentId ?? null,
      taskId: meta?.taskId ?? null,
      lastActivity,
      status: 'idle',
      conversationLength: conversation?.length ?? 0,
      persistedAt: Date.now()
    };

    try {
      const { writeFile, mkdir } = await import('node:fs/promises');
      const path = await import('node:path');

      const persistencePath = expandTilde(config.persistencePath || '/Users/cat/agent-society-data/agents');
      await mkdir(persistencePath, { recursive: true });

      const filePath = path.join(persistencePath, `${agentId}.json`);
      await writeFile(filePath, JSON.stringify(agentState, null, 2), 'utf-8');

      void runtime.log?.debug?.('智能体状态已持久化', {
        agentId,
        filePath
      });
    } catch (error) {
      void runtime.log?.error?.('智能体状态持久化失败', {
        agentId,
        error: error.message
      });
    }
  }

  /**
   * 从持久化存储加载所有智能体状态
   *
   * @returns {Promise<number>} 加载的智能体数量
   */
  async loadPersistedAgentStates() {
    const runtime = this.runtime;
    const config = runtime.config?.agent?.lifecycle;

    if (!config?.persistenceEnabled) {
      return 0;
    }

    try {
      const { readdir, readFile } = await import('node:fs/promises');
      const path = await import('node:path');

      const persistencePath = expandTilde(config.persistencePath || '/Users/cat/agent-society-data/agents');
      const files = await readdir(persistencePath);

      let loadedCount = 0;
      const now = Date.now();
      const idleTimeout = config.idleTimeout ?? 3600000; // 默认1小时

      for (const file of files) {
        if (!file.endsWith('.json')) {
          continue;
        }

        try {
          const filePath = path.join(persistencePath, file);
          const content = await readFile(filePath, 'utf-8');
          const state = JSON.parse(content);

          // 检查是否超时
          const idleTime = now - state.lastActivity;
          if (idleTime > idleTimeout) {
            void runtime.log?.info?.('跳过超时的智能体状态', {
              agentId: state.id,
              idleTime,
              idleTimeout
            });
            continue;
          }

          // 如果智能体已存在，跳过
          if (runtime._agents.has(state.id)) {
            void runtime.log?.debug?.('智能体已存在，跳过加载', {
              agentId: state.id
            });
            continue;
          }

          // 尝试恢复智能体
          const role = runtime.org.getRole(state.roleId);
          if (!role) {
            void runtime.log?.warn?.('无法恢复智能体：角色不存在', {
              agentId: state.id,
              roleId: state.roleId
            });
            continue;
          }

          const behaviorFactory = runtime._behaviorRegistry.get(state.roleName);
          const behavior = behaviorFactory
            ? behaviorFactory(runtime._buildAgentContext())
            : runtime.llm
              ? async (ctx, message) => await runtime._handleWithLlm(ctx, message)
              : async () => {};

          const rolePrompt = await this._resolveRolePrompt(role, {
            agentId: state.id,
            agentName: state.agentName ?? '',
            taskId: state.taskId ?? '',
          });

          const agent = new Agent({
            id: state.id,
            roleId: state.roleId,
            roleName: state.roleName,
            rolePrompt,
            agentName: state.agentName,
            behavior
          });

          this.registerAgentInstance(agent);
          runtime._agentMetaById.set(agent.id, {
            id: state.id,
            roleId: state.roleId,
            parentAgentId: state.parentAgentId ?? null,
            agentName: state.agentName,
            taskId: state.taskId ?? null
          });
          runtime._agentLastActivityTime.set(agent.id, state.lastActivity);

          loadedCount++;

          void runtime.log?.info?.('从持久化存储恢复智能体', {
            agentId: agent.id,
            agentName: agent.agentName,
            roleName: agent.roleName
          });
        } catch (error) {
          void runtime.log?.error?.('加载智能体状态失败', {
            file,
            error: error.message
          });
        }
      }

      if (loadedCount > 0) {
        void runtime.log?.info?.('智能体状态加载完成', {
          loaded: loadedCount,
          total: runtime._agents.size
        });
      }

      return loadedCount;
    } catch (error) {
      if (error.code !== 'ENOENT') {
        void runtime.log?.error?.('加载持久化智能体状态失败', {
          error: error.message
        });
      }
      return 0;
    }
  }

  /**
   * 删除智能体的持久化状态
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<void>}
   */
  async deletePersistedAgentState(agentId) {
    const runtime = this.runtime;
    const config = runtime.config?.agent?.lifecycle;

    if (!config?.persistenceEnabled) {
      return;
    }

    try {
      const { unlink } = await import('node:fs/promises');
      const path = await import('node:path');

      const persistencePath = expandTilde(config.persistencePath || '/Users/cat/agent-society-data/agents');
      const filePath = path.join(persistencePath, `${agentId}.json`);

      await unlink(filePath);

      void runtime.log?.debug?.('智能体持久化状态已删除', {
        agentId,
        filePath
      });
    } catch (error) {
      if (error.code !== 'ENOENT') {
        void runtime.log?.error?.('删除智能体持久化状态失败', {
          agentId,
          error: error.message
        });
      }
    }
  }

  /**
   * 设置智能体为空闲状态
   * 任务完成后调用此方法，使智能体保持活跃并可接收新任务
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<void>}
   */
  async setAgentIdle(agentId) {
    const runtime = this.runtime;
    const config = runtime.config?.agent?.lifecycle;

    // 更新活动时间
    this.updateAgentActivity(agentId);

    // 持久化状态
    if (config?.keepAliveAfterTask && config?.persistenceEnabled) {
      await this.persistAgentState(agentId);
    }

    void runtime.log?.info?.('智能体已设置为空闲状态', {
      agentId,
      keepAlive: config?.keepAliveAfterTask ?? false
    });
  }
}
