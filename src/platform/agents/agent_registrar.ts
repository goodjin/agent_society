/**
 * 智能体注册表
 * 
 * 负责管理所有智能体的注册、注销和状态维护
 */

/**
 * 智能体状态枚举
 */
export enum AgentStatus {
  Initializing = 'initializing',
  Idle = 'idle',
  Processing = 'processing',
  Waiting = 'waiting',
  Suspended = 'suspended',
  Terminated = 'terminated',
  Error = 'error'
}

/**
 * 智能体注册数据
 */
export interface AgentRegistrationData {
  roleId: string;
  name?: string;
  parentId?: string;
  metadata?: Record<string, any>;
}

/**
 * 智能体信息
 */
export interface AgentInfo {
  id: string;
  roleId: string;
  name: string;
  parentId: string | null;
  createdAt: Date;
  status: AgentStatus;
  metadata: Record<string, any>;
}

/**
 * 注册器统计信息
 */
export interface RegistrarStats {
  totalAgents: number;
  activeAgents: number;
  terminatedAgents: number;
  totalChildren: number;
}

/**
 * 注册事件类型
 */
export enum RegistrationEventType {
  AgentRegistered = 'agent:registered',
  AgentUnregistered = 'agent:unregistered',
  AgentStatusChanged = 'agent:status_changed',
  AgentParentChanged = 'agent:parent_changed'
}

/**
 * 注册事件数据
 */
export interface RegistrationEvent {
  type: RegistrationEventType;
  agentId: string;
  data?: Record<string, any>;
  timestamp: Date;
}

/**
 * 事件总线接口
 */
export interface EventBus {
  emit(event: string, data: any): void;
}

/**
 * 日志器接口
 */
export interface Logger {
  info(message: string, meta?: any): void;
  warn(message: string, meta?: any): void;
  error(message: string, meta?: any): void;
  debug(message: string, meta?: any): void;
}

/**
 * 智能体注册器类
 */
export class AgentRegistrar {
  private agents: Map<string, AgentInfo>;
  private parentChildrenMap: Map<string, Set<string>>;
  private eventBus?: EventBus;
  private logger?: Logger;
  private disposed: boolean;

  constructor(eventBus?: EventBus, logger?: Logger) {
    this.agents = new Map();
    this.parentChildrenMap = new Map();
    this.eventBus = eventBus;
    this.logger = logger;
    this.disposed = false;
  }

  /**
   * 注册新的智能体
   * @param agentData 智能体注册数据
   * @returns 智能体唯一 ID
   * @throws Error 如果注册器已销毁或父智能体不存在
   */
  register(agentData: AgentRegistrationData): string {
    this.assertNotDisposed();

    // 验证父智能体是否存在
    if (agentData.parentId && !this.agents.has(agentData.parentId)) {
      throw new Error(`Parent agent not found: ${agentData.parentId}`);
    }

    // 生成唯一 ID
    const agentId = this.generateAgentId();

    // 创建智能体信息
    const agentInfo: AgentInfo = {
      id: agentId,
      roleId: agentData.roleId,
      name: agentData.name || `Agent-${agentId.substring(0, 8)}`,
      parentId: agentData.parentId || null,
      createdAt: new Date(),
      status: AgentStatus.Initializing,
      metadata: agentData.metadata || {}
    };

    // 注册智能体
    this.agents.set(agentId, agentInfo);

    // 注册父子关系
    if (agentInfo.parentId) {
      const children = this.parentChildrenMap.get(agentInfo.parentId) || new Set();
      children.add(agentId);
      this.parentChildrenMap.set(agentInfo.parentId, children);
    }

    // 发布注册事件
    this.emitEvent(RegistrationEventType.AgentRegistered, agentId, { agentInfo });

    this.logInfo(`Agent registered: ${agentId}`, { roleId: agentData.roleId, parentId: agentData.parentId });

    return agentId;
  }

  /**
   * 注销智能体
   * @param agentId 智能体 ID
   * @param reason 注销原因
   * @throws Error 如果智能体不存在或注册器已销毁
   */
  unregister(agentId: string, reason?: string): void {
    this.assertNotDisposed();

    const agent = this.getAgentOrThrow(agentId);

    // 从父智能体的子列表中移除
    if (agent.parentId) {
      const children = this.parentChildrenMap.get(agent.parentId);
      if (children) {
        children.delete(agentId);
        if (children.size === 0) {
          this.parentChildrenMap.delete(agent.parentId);
        }
      }
    }

    // 更新状态为已终止
    agent.status = AgentStatus.Terminated;

    // 发布注销事件
    this.emitEvent(RegistrationEventType.AgentUnregistered, agentId, { reason });

    this.logInfo(`Agent unregistered: ${agentId}`, { reason });
  }

  /**
   * 获取智能体信息
   * @param agentId 智能体 ID
   * @returns 智能体信息，不存在或已销毁则返回 undefined
   */
  get(agentId: string): AgentInfo | undefined {
    if (this.disposed) {
      return undefined;
    }
    const agent = this.agents.get(agentId);
    // 返回副本以防止外部修改
    return agent ? { ...agent } : undefined;
  }

  /**
   * 检查智能体是否存在
   * @param agentId 智能体 ID
   * @returns 是否存在
   */
  exists(agentId: string): boolean {
    if (this.disposed) {
      return false;
    }
    return this.agents.has(agentId);
  }

  /**
   * 获取所有智能体
   * @param options 选项
   * @returns 智能体列表
   */
  getAll(options?: { includeTerminated?: boolean }): AgentInfo[] {
    if (this.disposed) {
      return [];
    }
    const includeTerminated = options?.includeTerminated ?? false;

    return Array.from(this.agents.values())
      .filter(agent => includeTerminated || agent.status !== AgentStatus.Terminated)
      .map(agent => ({ ...agent }));
  }

  /**
   * 获取父智能体的所有子智能体
   * @param parentId 父智能体 ID
   * @returns 子智能体列表
   */
  getByParentId(parentId: string): AgentInfo[] {
    if (this.disposed) {
      return [];
    }

    const children = this.parentChildrenMap.get(parentId);
    if (!children) {
      return [];
    }

    return Array.from(children)
      .map(childId => this.agents.get(childId))
      .filter((agent): agent is AgentInfo => agent !== undefined)
      .map(agent => ({ ...agent }));
  }

  /**
   * 获取子智能体数量
   * @param parentId 父智能体 ID
   * @returns 子智能体数量
   */
  getChildCount(parentId: string): number {
    if (this.disposed) {
      return 0;
    }
    const children = this.parentChildrenMap.get(parentId);
    return children ? children.size : 0;
  }

  /**
   * 获取智能体总数
   * @param options 选项
   * @returns 智能体总数
   */
  getCount(options?: { includeTerminated?: boolean }): number {
    if (this.disposed) {
      return 0;
    }
    const includeTerminated = options?.includeTerminated ?? false;

    return Array.from(this.agents.values()).filter(
      agent => includeTerminated || agent.status !== AgentStatus.Terminated
    ).length;
  }

  /**
   * 更新智能体信息
   * @param agentId 智能体 ID
   * @param updates 更新数据
   * @throws Error 如果智能体不存在或注册器已销毁
   */
  updateInfo(agentId: string, updates: Partial<AgentInfo>): void {
    this.assertNotDisposed();

    const agent = this.getAgentOrThrow(agentId);

    // 更新允许的字段
    if (updates.name !== undefined) {
      agent.name = updates.name;
    }
    if (updates.status !== undefined) {
      const oldStatus = agent.status;
      agent.status = updates.status;
      
      // 如果状态改变，发布事件
      if (oldStatus !== updates.status) {
        this.emitEvent(RegistrationEventType.AgentStatusChanged, agentId, {
          oldStatus,
          newStatus: updates.status
        });
      }
    }
    if (updates.metadata !== undefined) {
      agent.metadata = { ...agent.metadata, ...updates.metadata };
    }

    this.logDebug(`Agent info updated: ${agentId}`, { updates });
  }

  /**
   * 设置父智能体
   * @param agentId 智能体 ID
   * @param parentId 新父智能体 ID，null 表示取消父智能体
   * @throws Error 如果智能体不存在、父智能体不存在或注册器已销毁
   */
  setParent(agentId: string, parentId: string | null): void {
    this.assertNotDisposed();

    const agent = this.getAgentOrThrow(agentId);

    // 验证新父智能体是否存在
    if (parentId && !this.agents.has(parentId)) {
      throw new Error(`Parent agent not found: ${parentId}`);
    }

    // 验证不能设置自己为父智能体
    if (parentId === agentId) {
      throw new Error('Cannot set agent as its own parent');
    }

    const oldParentId = agent.parentId;

    // 从旧父智能体的子列表中移除
    if (oldParentId) {
      const oldChildren = this.parentChildrenMap.get(oldParentId);
      if (oldChildren) {
        oldChildren.delete(agentId);
        if (oldChildren.size === 0) {
          this.parentChildrenMap.delete(oldParentId);
        }
      }
    }

    // 添加到新父智能体的子列表
    if (parentId) {
      const newChildren = this.parentChildrenMap.get(parentId) || new Set();
      newChildren.add(agentId);
      this.parentChildrenMap.set(parentId, newChildren);
    }

    // 更新父智能体
    agent.parentId = parentId;

    // 发布父智能体变更事件
    this.emitEvent(RegistrationEventType.AgentParentChanged, agentId, {
      oldParentId,
      newParentId: parentId
    });

    this.logDebug(`Agent parent changed: ${agentId}`, { oldParentId, newParentId: parentId });
  }

  /**
   * 获取统计信息
   * @returns 统计信息
   */
  getStats(): RegistrarStats {
    if (this.disposed) {
      return {
        totalAgents: 0,
        activeAgents: 0,
        terminatedAgents: 0,
        totalChildren: 0
      };
    }

    const allAgents = Array.from(this.agents.values());
    const terminatedAgents = allAgents.filter(agent => agent.status === AgentStatus.Terminated);
    const activeAgents = allAgents.filter(agent => agent.status !== AgentStatus.Terminated);
    const totalChildren = Array.from(this.parentChildrenMap.values())
      .reduce((sum, children) => sum + children.size, 0);

    return {
      totalAgents: allAgents.length,
      activeAgents: activeAgents.length,
      terminatedAgents: terminatedAgents.length,
      totalChildren
    };
  }

  /**
   * 销毁注册器
   */
  dispose(): void {
    if (this.disposed) {
      return;
    }

    this.logInfo('AgentRegistrar disposing');

    // 清理所有智能体
    this.agents.clear();
    this.parentChildrenMap.clear();
    this.disposed = true;

    this.logInfo('AgentRegistrar disposed');
  }

  /**
   * 生成唯一的智能体 ID
   * @returns 智能体 ID
   */
  private generateAgentId(): string {
    return `agent-${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;
  }

  /**
   * 获取智能体，不存在则抛出异常
   * @param agentId 智能体 ID
   * @returns 智能体信息
   * @throws Error 如果智能体不存在
   */
  private getAgentOrThrow(agentId: string): AgentInfo {
    const agent = this.agents.get(agentId);
    if (!agent) {
      throw new Error(`Agent not found: ${agentId}`);
    }
    return agent;
  }

  /**
   * 断言注册器未销毁
   * @throws Error 如果注册器已销毁
   */
  private assertNotDisposed(): void {
    if (this.disposed) {
      throw new Error('AgentRegistrar has been disposed');
    }
  }

  /**
   * 发布事件
   * @param type 事件类型
   * @param agentId 智能体 ID
   * @param data 事件数据
   */
  private emitEvent(type: RegistrationEventType, agentId: string, data?: Record<string, any>): void {
    if (this.eventBus) {
      const event: RegistrationEvent = {
        type,
        agentId,
        data,
        timestamp: new Date()
      };
      this.eventBus.emit(type, event);
    }
  }

  /**
   * 记录信息日志
   * @param message 消息
   * @param meta 元数据
   */
  private logInfo(message: string, meta?: any): void {
    if (this.logger) {
      this.logger.info(message, meta);
    }
  }

  /**
   * 记录调试日志
   * @param message 消息
   * @param meta 元数据
   */
  private logDebug(message: string, meta?: any): void {
    if (this.logger) {
      this.logger.debug(message, meta);
    }
  }
}

/**
 * 工厂函数：创建智能体注册器
 * @param eventBus 事件总线
 * @param logger 日志器
 * @returns 智能体注册器实例
 */
export function createAgentRegistrar(eventBus?: EventBus, logger?: Logger): AgentRegistrar {
  return new AgentRegistrar(eventBus, logger);
}
