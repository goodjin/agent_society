/**
 * 工具权限检查器（ToolPermissionChecker）
 * 
 * 核心功能：
 * - 权限规则管理：添加、删除、查询权限规则
 * - 工具权限验证：检查智能体是否有权限使用工具
 * - 角色权限映射：支持基于角色的权限控制
 * - 资源访问控制：支持调用频率限制等资源控制
 */

/**
 * 权限规则
 */
export interface PermissionRule {
  /** 规则ID */
  id: string;
  /** 智能体ID（支持通配符 '*'） */
  agentId: string | string[];
  /** 工具名称（支持通配符 '*'） */
  toolName: string | string[];
  /** 动作：允许或拒绝 */
  action: 'allow' | 'deny';
  /** 权限条件 */
  conditions?: PermissionCondition;
  /** 规则描述 */
  description?: string;
  /** 规则优先级（数值越大优先级越高） */
  priority?: number;
  /** 规则是否启用 */
  enabled?: boolean;
}

/**
 * 权限条件
 */
export interface PermissionCondition {
  /** 要求的角色列表 */
  requiredRoles?: string[];
  /** 时间窗口内最大调用次数 */
  maxCalls?: number;
  /** 时间窗口（毫秒） */
  timeWindow?: number;
  /** 允许的参数范围 */
  allowedArgs?: {
    [key: string]: any;
  };
  /** 禁止的参数值 */
  deniedArgs?: {
    [key: string]: any[];
  };
  /** 时间限制（允许的时间范围） */
  timeRange?: {
    start: string; // HH:mm 格式
    end: string;   // HH:mm 格式
  };
  /** 日期限制（星期几，0-6，0=周日） */
  allowedDays?: number[];
}

/**
 * 权限检查结果
 */
export interface PermissionCheckResult {
  /** 是否允许 */
  allowed: boolean;
  /** 拒绝原因 */
  reason?: string;
  /** 匹配的规则ID */
  matchedRule?: string;
  /** 触发的条件 */
  triggeredCondition?: string;
}

/**
 * 调用统计信息
 */
interface CallStats {
  count: number;
  firstCall: number;
}

/**
 * 工具权限检查器
 */
export class ToolPermissionChecker {
  private _rules: Map<string, PermissionRule> = new Map();
  private _defaultAction: 'allow' | 'deny' = 'deny';
  private _disposed: boolean = false;
  private _callStats: Map<string, CallStats> = new Map();
  private _agentRoles: Map<string, Set<string>> = new Map();

  /**
   * 构造函数
   * @param defaultAction 默认动作（默认拒绝）
   */
  constructor(defaultAction: 'allow' | 'deny' = 'deny') {
    this._defaultAction = defaultAction;
  }

  /**
   * 检查权限
   * @param agentId 智能体ID
   * @param toolName 工具名称
   * @param args 工具参数
   * @returns 权限检查结果
   */
  check(
    agentId: string,
    toolName: string,
    args?: any
  ): PermissionCheckResult {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    // 验证输入参数
    if (!agentId || typeof agentId !== 'string') {
      return {
        allowed: false,
        reason: 'Invalid agent ID'
      };
    }

    if (!toolName || typeof toolName !== 'string') {
      return {
        allowed: false,
        reason: 'Invalid tool name'
      };
    }

    // 获取所有匹配的规则
    const matchedRules = this._findMatchingRules(agentId, toolName);

    if (matchedRules.length === 0) {
      // 没有匹配的规则，使用默认动作
      return {
        allowed: this._defaultAction === 'allow',
        reason: `No matching rule, using default action: ${this._defaultAction}`
      };
    }

    // 按优先级排序（优先级高的在前）
    matchedRules.sort((a, b) => {
      const priorityA = a.priority ?? 0;
      const priorityB = b.priority ?? 0;
      return priorityB - priorityA;
    });

    // 依次检查规则
    for (const rule of matchedRules) {
      // 跳过已禁用的规则
      if (rule.enabled === false) {
        continue;
      }

      // 检查条件
      const conditionResult = this._checkConditions(agentId, toolName, args, rule.conditions);

      if (conditionResult.satisfied) {
        // 条件满足
        if (rule.action === 'deny') {
          return {
            allowed: false,
            reason: rule.description || 'Permission denied by rule',
            matchedRule: rule.id
          };
        } else {
          return {
            allowed: true,
            matchedRule: rule.id
          };
        }
      } else {
        // 条件不满足，规则不适用
        continue;
      }
    }

    // 所有匹配规则的条件都不满足，使用默认动作
    return {
      allowed: this._defaultAction === 'allow',
      reason: 'No applicable rule, using default action'
    };
  }

  /**
   * 快速检查是否有权限
   * @param agentId 智能体ID
   * @param toolName 工具名称
   * @param args 工具参数
   * @returns 是否有权限
   */
  hasPermission(
    agentId: string,
    toolName: string,
    args?: any
  ): boolean {
    return this.check(agentId, toolName, args).allowed;
  }

  /**
   * 添加权限规则
   * @param rule 权限规则
   */
  addRule(rule: PermissionRule): void {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    // 验证规则
    this._validateRule(rule);

    // 生成规则ID（如果未提供）
    if (!rule.id) {
      rule.id = this._generateRuleId();
    }

    // 设置默认优先级
    if (rule.priority === undefined) {
      rule.priority = 0;
    }

    // 设置默认启用状态
    if (rule.enabled === undefined) {
      rule.enabled = true;
    }

    // 添加规则
    this._rules.set(rule.id, rule);
  }

  /**
   * 移除权限规则
   * @param ruleId 规则ID
   * @returns 是否成功移除
   */
  removeRule(ruleId: string): boolean {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    return this._rules.delete(ruleId);
  }

  /**
   * 获取权限规则
   * @param agentId 智能体ID（可选）
   * @returns 权限规则数组
   */
  getRules(agentId?: string): PermissionRule[] {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    const rules = Array.from(this._rules.values());

    if (agentId) {
      // 返回与指定智能体相关的规则
      return rules.filter(
        (rule) =>
          this._matchPattern(agentId, rule.agentId) ||
          (Array.isArray(rule.agentId) && rule.agentId.includes(agentId))
      );
    }

    return rules;
  }

  /**
   * 获取规则
   * @param ruleId 规则ID
   * @returns 规则对象或 undefined
   */
  getRule(ruleId: string): PermissionRule | undefined {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    return this._rules.get(ruleId);
  }

  /**
   * 设置默认动作
   * @param action 默认动作
   */
  setDefaultAction(action: 'allow' | 'deny'): void {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    this._defaultAction = action;
  }

  /**
   * 获取默认动作
   * @returns 默认动作
   */
  getDefaultAction(): 'allow' | 'deny' {
    return this._defaultAction;
  }

  /**
   * 为智能体设置角色
   * @param agentId 智能体ID
   * @param roles 角色列表
   */
  setAgentRoles(agentId: string, roles: string[]): void {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    this._agentRoles.set(agentId, new Set(roles));
  }

  /**
   * 获取智能体的角色
   * @param agentId 智能体ID
   * @returns 角色集合
   */
  getAgentRoles(agentId: string): Set<string> {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    return this._agentRoles.get(agentId) || new Set();
  }

  /**
   * 检查智能体是否有某个角色
   * @param agentId 智能体ID
   * @param role 角色
   * @returns 是否有该角色
   */
  hasRole(agentId: string, role: string): boolean {
    return this.getAgentRoles(agentId).has(role);
  }

  /**
   * 记录工具调用
   * @param agentId 智能体ID
   * @param toolName 工具名称
   */
  recordCall(agentId: string, toolName: string): void {
    const key = `${agentId}:${toolName}`;
    const now = Date.now();

    const stats = this._callStats.get(key);
    if (stats) {
      stats.count++;
    } else {
      this._callStats.set(key, {
        count: 1,
        firstCall: now
      });
    }

    // 清理过期的调用记录
    this._cleanupOldCallStats(now);
  }

  /**
   * 清除调用统计
   * @param agentId 智能体ID（可选）
   * @param toolName 工具名称（可选）
   */
  clearCallStats(agentId?: string, toolName?: string): void {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    if (!agentId && !toolName) {
      // 清除所有统计
      this._callStats.clear();
      return;
    }

    const keysToDelete: string[] = [];
    for (const key of this._callStats.keys()) {
      const [keyAgentId, keyToolName] = key.split(':');

      if (agentId && keyAgentId !== agentId) {
        continue;
      }

      if (toolName && keyToolName !== toolName) {
        continue;
      }

      keysToDelete.push(key);
    }

    for (const key of keysToDelete) {
      this._callStats.delete(key);
    }
  }

  /**
   * 获取调用统计
   * @param agentId 智能体ID
   * @param toolName 工具名称
   * @returns 调用次数
   */
  getCallCount(agentId: string, toolName: string): number {
    const key = `${agentId}:${toolName}`;
    const stats = this._callStats.get(key);
    return stats?.count ?? 0;
  }

  /**
   * 更新规则
   * @param ruleId 规则ID
   * @param updates 更新内容
   * @returns 是否成功更新
   */
  updateRule(ruleId: string, updates: Partial<PermissionRule>): boolean {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    const rule = this._rules.get(ruleId);
    if (!rule) {
      return false;
    }

    // 更新规则
    Object.assign(rule, updates);

    // 验证更新后的规则
    this._validateRule(rule);

    return true;
  }

  /**
   * 启用/禁用规则
   * @param ruleId 规则ID
   * @param enabled 是否启用
   * @returns 是否成功
   */
  setRuleEnabled(ruleId: string, enabled: boolean): boolean {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    const rule = this._rules.get(ruleId);
    if (!rule) {
      return false;
    }

    rule.enabled = enabled;
    return true;
  }

  /**
   * 批量添加规则
   * @param rules 规则数组
   */
  addRules(rules: PermissionRule[]): void {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    for (const rule of rules) {
      this.addRule(rule);
    }
  }

  /**
   * 获取统计信息
   * @returns 统计信息
   */
  getStats(): {
    totalRules: number;
    enabledRules: number;
    disabledRules: number;
    allowRules: number;
    denyRules: number;
    agentsWithRoles: number;
    activeCallStats: number;
  } {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    const rules = Array.from(this._rules.values());
    const enabledRules = rules.filter((r) => r.enabled !== false).length;
    const disabledRules = rules.filter((r) => r.enabled === false).length;
    const allowRules = rules.filter((r) => r.action === 'allow').length;
    const denyRules = rules.filter((r) => r.action === 'deny').length;

    return {
      totalRules: rules.length,
      enabledRules,
      disabledRules,
      allowRules,
      denyRules,
      agentsWithRoles: this._agentRoles.size,
      activeCallStats: this._callStats.size
    };
  }

  /**
   * 清空所有规则
   */
  clearRules(): void {
    if (this._disposed) {
      throw new Error('ToolPermissionChecker has been disposed');
    }

    this._rules.clear();
  }

  /**
   * 销毁权限检查器
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }

    this._rules.clear();
    this._callStats.clear();
    this._agentRoles.clear();
    this._disposed = true;
  }

  /**
   * 检查是否已销毁
   */
  isDisposed(): boolean {
    return this._disposed;
  }

  // 私有方法

  /**
   * 验证规则
   */
  private _validateRule(rule: PermissionRule): void {
    // 验证规则ID
    if (rule.id && (typeof rule.id !== 'string' || rule.id.trim() === '')) {
      throw new Error('Rule ID must be a non-empty string');
    }

    // 验证 agentId
    if (!rule.agentId) {
      throw new Error('Rule agentId is required');
    }

    if (
      typeof rule.agentId !== 'string' &&
      !Array.isArray(rule.agentId)
    ) {
      throw new Error('Rule agentId must be a string or string array');
    }

    // 验证 toolName
    if (!rule.toolName) {
      throw new Error('Rule toolName is required');
    }

    if (
      typeof rule.toolName !== 'string' &&
      !Array.isArray(rule.toolName)
    ) {
      throw new Error('Rule toolName must be a string or string array');
    }

    // 验证 action
    if (rule.action !== 'allow' && rule.action !== 'deny') {
      throw new Error('Rule action must be "allow" or "deny"');
    }

    // 验证 priority
    if (rule.priority !== undefined && (typeof rule.priority !== 'number' || rule.priority < 0)) {
      throw new Error('Rule priority must be a non-negative number');
    }
  }

  /**
   * 查找匹配的规则
   */
  private _findMatchingRules(
    agentId: string,
    toolName: string
  ): PermissionRule[] {
    const matchedRules: PermissionRule[] = [];

    for (const rule of this._rules.values()) {
      // 检查 agentId 是否匹配
      const agentMatch = this._matchPattern(agentId, rule.agentId) ||
                         (Array.isArray(rule.agentId) && rule.agentId.includes(agentId));

      if (!agentMatch) {
        continue;
      }

      // 检查 toolName 是否匹配
      const toolMatch = this._matchPattern(toolName, rule.toolName) ||
                       (Array.isArray(rule.toolName) && rule.toolName.includes(toolName));

      if (!toolMatch) {
        continue;
      }

      matchedRules.push(rule);
    }

    return matchedRules;
  }

  /**
   * 匹配模式（支持通配符）
   */
  private _matchPattern(value: string, pattern: string | string[]): boolean {
    if (Array.isArray(pattern)) {
      return pattern.includes(value);
    }

    if (pattern === '*') {
      return true;
    }

    // 简单通配符匹配（仅支持 *）
    const regex = pattern
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&') // 转义特殊字符
      .replace(/\*/g, '.*');

    return new RegExp(`^${regex}$`).test(value);
  }

  /**
   * 检查条件
   */
  private _checkConditions(
    agentId: string,
    toolName: string,
    args: any,
    conditions?: PermissionCondition
  ): { satisfied: boolean; reason?: string } {
    if (!conditions) {
      return { satisfied: true };
    }

    // 检查角色要求
    if (conditions.requiredRoles && conditions.requiredRoles.length > 0) {
      const agentRoles = this.getAgentRoles(agentId);
      const hasRequiredRole = conditions.requiredRoles.some((role) =>
        agentRoles.has(role)
      );

      if (!hasRequiredRole) {
        return {
          satisfied: false,
          reason: `Agent does not have required roles: ${conditions.requiredRoles.join(', ')}`
        };
      }
    }

    // 检查调用次数限制
    if (conditions.maxCalls && conditions.timeWindow) {
      const callCount = this.getCallCount(agentId, toolName);
      const key = `${agentId}:${toolName}`;
      const stats = this._callStats.get(key);

      if (stats) {
        const now = Date.now();
        const timeSinceFirstCall = now - stats.firstCall;

        // 检查是否在时间窗口内
        if (timeSinceFirstCall < conditions.timeWindow) {
          if (callCount >= conditions.maxCalls) {
            return {
              satisfied: false,
              reason: `Call limit exceeded: ${callCount}/${conditions.maxCalls} calls in ${conditions.timeWindow}ms`
            };
          }
        } else {
          // 超过时间窗口，重置计数
          this._callStats.set(key, {
            count: 1,
            firstCall: now
          });
        }
      }
    }

    // 检查允许的参数
    if (conditions.allowedArgs && args) {
      for (const [key, value] of Object.entries(conditions.allowedArgs)) {
        if (args[key] !== value) {
          return {
            satisfied: false,
            reason: `Parameter '${key}' must be '${value}'`
          };
        }
      }
    }

    // 检查禁止的参数
    if (conditions.deniedArgs && args) {
      for (const [key, deniedValues] of Object.entries(conditions.deniedArgs)) {
        if (deniedValues.includes(args[key])) {
          return {
            satisfied: false,
            reason: `Parameter '${key}' cannot be '${args[key]}'`
          };
        }
      }
    }

    // 检查时间范围
    if (conditions.timeRange) {
      const now = new Date();
      const currentTime = now.getHours() * 60 + now.getMinutes();
      const [startHour, startMin] = conditions.timeRange.start.split(':').map(Number);
      const [endHour, endMin] = conditions.timeRange.end.split(':').map(Number);

      const startTime = startHour * 60 + startMin;
      const endTime = endHour * 60 + endMin;

      if (currentTime < startTime || currentTime > endTime) {
        return {
          satisfied: false,
          reason: `Outside allowed time range: ${conditions.timeRange.start}-${conditions.timeRange.end}`
        };
      }
    }

    // 检查日期限制
    if (conditions.allowedDays && conditions.allowedDays.length > 0) {
      const dayOfWeek = new Date().getDay();
      if (!conditions.allowedDays.includes(dayOfWeek)) {
        return {
          satisfied: false,
          reason: `Not allowed on day ${dayOfWeek}`
        };
      }
    }

    return { satisfied: true };
  }

  /**
   * 清理过期的调用统计
   */
  private _cleanupOldCallStats(now: number): void {
    const maxAge = 24 * 60 * 60 * 1000; // 24小时

    for (const [key, stats] of this._callStats.entries()) {
      if (now - stats.firstCall > maxAge) {
        this._callStats.delete(key);
      }
    }
  }

  /**
   * 生成规则ID
   */
  private _generateRuleId(): string {
    return `rule_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * 创建权限检查器实例
 */
export function createToolPermissionChecker(
  defaultAction: 'allow' | 'deny' = 'deny'
): ToolPermissionChecker {
  return new ToolPermissionChecker(defaultAction);
}
