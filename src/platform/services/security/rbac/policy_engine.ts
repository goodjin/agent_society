/**
 * RBAC 策略引擎
 * @module security/rbac/policy_engine
 */

import {
  AccessPolicy,
  AccessRequest,
  AccessDecision,
  PolicyEffect,
  PolicyCombination,
  PolicyCondition,
  ActionType,
  ResourceType
} from './types.js';

/**
 * 策略引擎配置接口
 */
export interface PolicyEngineConfig {
  /** 策略组合算法 */
  combinationAlgorithm?: PolicyCombination;
  /** 是否启用缓存 */
  enableCache?: boolean;
  /** 缓存过期时间（秒） */
  cacheExpiration?: number;
}

/**
 * 策略引擎类
 */
export class PolicyEngine {
  /** 策略存储 */
  private policies: Map<string, AccessPolicy>;
  /** 决策缓存 */
  private cache: Map<string, { decision: AccessDecision; expiresAt: number }>;
  /** 配置 */
  private config: Required<PolicyEngineConfig>;

  constructor(config: PolicyEngineConfig = {}) {
    this.policies = new Map();
    this.cache = new Map();
    this.config = {
      combinationAlgorithm: config.combinationAlgorithm ?? PolicyCombination.DENY_OVERRIDES,
      enableCache: config.enableCache ?? true,
      cacheExpiration: config.cacheExpiration ?? 300 // 5 分钟
    };

    // 初始化默认策略
    this.initializeDefaultPolicies();
  }

  /**
   * 初始化默认策略
   */
  private initializeDefaultPolicies(): void {
    // 拒绝所有访问的默认策略
    this.createPolicy({
      id: 'policy:default:deny',
      name: 'Default Deny All',
      description: '默认拒绝所有访问',
      effect: PolicyEffect.DENY,
      principals: {
        users: ['*']
      },
      resources: {
        type: ResourceType.CUSTOM,
        ids: ['*']
      },
      actions: [ActionCode.CUSTOM],
      priority: 0,
      enabled: true
    });
  }

  /**
   * 创建策略
   */
  createPolicy(policyData: Omit<AccessPolicy, 'createdAt' | 'updatedAt'>): AccessPolicy {
    const now = Date.now();
    const policy: AccessPolicy = {
      ...policyData,
      createdAt: now,
      updatedAt: now
    };

    // 检查策略 ID 是否已存在
    if (this.policies.has(policy.id)) {
      throw new Error(`Policy with ID ${policy.id} already exists`);
    }

    this.policies.set(policy.id, policy);

    // 清除相关缓存
    this.clearCache();

    return policy;
  }

  /**
   * 获取策略
   */
  getPolicy(policyId: string): AccessPolicy | undefined {
    return this.policies.get(policyId);
  }

  /**
   * 获取所有策略
   */
  getAllPolicies(): AccessPolicy[] {
    return Array.from(this.policies.values()).sort((a, b) => b.priority - a.priority);
  }

  /**
   * 更新策略
   */
  updatePolicy(policyId: string, updates: Partial<Omit<AccessPolicy, 'id' | 'createdAt'>>): AccessPolicy | null {
    const policy = this.policies.get(policyId);
    if (!policy) {
      return null;
    }

    const updatedPolicy: AccessPolicy = {
      ...policy,
      ...updates,
      updatedAt: Date.now()
    };

    this.policies.set(policyId, updatedPolicy);

    // 清除相关缓存
    this.clearCache();

    return updatedPolicy;
  }

  /**
   * 删除策略
   */
  deletePolicy(policyId: string): boolean {
    const deleted = this.policies.delete(policyId);

    if (deleted) {
      // 清除相关缓存
      this.clearCache();
    }

    return deleted;
  }

  /**
   * 评估访问请求
   */
  async evaluate(request: AccessRequest): Promise<AccessDecision> {
    const startTime = Date.now();

    // 检查缓存
    const cacheKey = this.generateCacheKey(request);
    if (this.config.enableCache) {
      const cached = this.cache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return cached.decision;
      }
    }

    // 获取适用的策略
    const applicablePolicies = this.getApplicablePolicies(request);

    // 根据组合算法做出决策
    const decision = this.combineDecisions(request, applicablePolicies, startTime);

    // 缓存决策
    if (this.config.enableCache) {
      this.cache.set(cacheKey, {
        decision,
        expiresAt: Date.now() + this.config.cacheExpiration * 1000
      });
    }

    return decision;
  }

  /**
   * 获取适用的策略
   */
  private getApplicablePolicies(request: AccessRequest): AccessPolicy[] {
    const applicable: AccessPolicy[] = [];

    for (const policy of this.policies.values()) {
      if (!policy.enabled) {
        continue;
      }

      if (this.isPolicyApplicable(request, policy)) {
        applicable.push(policy);
      }
    }

    // 按优先级排序
    return applicable.sort((a, b) => b.priority - a.priority);
  }

  /**
   * 检查策略是否适用于请求
   */
  private isPolicyApplicable(request: AccessRequest, policy: AccessPolicy): boolean {
    // 检查主体（用户和角色）
    const userMatch = policy.principals.users?.includes('*') ||
                     policy.principals.users?.includes(request.userId) ||
                     false;

    const roleMatch = policy.principals.roles?.some(role => request.roles.includes(role)) || false;

    if (!userMatch && !roleMatch) {
      return false;
    }

    // 检查资源类型
    if (policy.resources.type !== request.resourceType && policy.resources.type !== ResourceType.CUSTOM) {
      return false;
    }

    // 检查资源 ID
    if (policy.resources.ids) {
      const idMatch = policy.resources.ids.includes('*') ||
                     policy.resources.ids.includes(request.resourceId);
      if (!idMatch) {
        return false;
      }
    }

    // 检查资源属性
    if (policy.resources.attributes) {
      const attrsMatch = this.checkResourceAttributes(request, policy.resources.attributes);
      if (!attrsMatch) {
        return false;
      }
    }

    // 检查操作
    const actionMatch = policy.actions.includes(ActionType.CUSTOM) ||
                       policy.actions.includes(request.action);
    if (!actionMatch) {
      return false;
    }

    return true;
  }

  /**
   * 检查资源属性
   */
  private checkResourceAttributes(request: AccessRequest, attributes: Record<string, any>): boolean {
    for (const [key, value] of Object.entries(attributes)) {
      const requestValue = this.getNestedValue(request.context.extra || {}, key);
      if (requestValue !== value) {
        return false;
      }
    }
    return true;
  }

  /**
   * 获取嵌套值
   */
  private getNestedValue(obj: any, path: string): any {
    const keys = path.split('.');
    let value = obj;

    for (const key of keys) {
      if (value && typeof value === 'object' && key in value) {
        value = value[key];
      } else {
        return undefined;
      }
    }

    return value;
  }

  /**
   * 组合决策
   */
  private combineDecisions(
    request: AccessRequest,
    policies: AccessPolicy[],
    startTime: number
  ): AccessDecision {
    if (policies.length === 0) {
      return {
        allowed: false,
        reason: 'No applicable policies found',
        matchedPolicies: [],
        decidedAt: Date.now(),
        duration: Date.now() - startTime
      };
    }

    const matchedPolicies = policies.map(p => ({
      policyId: p.id,
      policyName: p.name,
      effect: p.effect
    }));

    switch (this.config.combinationAlgorithm) {
      case PolicyCombination.DENY_OVERRIDES:
        return this.denyOverrides(policies, matchedPolicies, startTime);
      case PolicyCombination.ALLOW_OVERRIDES:
        return this.allowOverrides(policies, matchedPolicies, startTime);
      case PolicyCombination.FIRST_APPLICABLE:
        return this.firstApplicable(policies, matchedPolicies, startTime);
      case PolicyCombination.PERMIT_OVERRIDES:
        return this.permitOverrides(policies, matchedPolicies, startTime);
      default:
        return this.denyOverrides(policies, matchedPolicies, startTime);
    }
  }

  /**
   * 拒绝优先算法
   */
  private denyOverrides(
    policies: AccessPolicy[],
    matchedPolicies: AccessDecision['matchedPolicies'],
    startTime: number
  ): AccessDecision {
    // 如果有任何拒绝策略，则拒绝
    const denyPolicy = policies.find(p => p.effect === PolicyEffect.DENY);
    if (denyPolicy) {
      return {
        allowed: false,
        reason: `Access denied by policy: ${denyPolicy.name}`,
        matchedPolicies,
        decidedAt: Date.now(),
        duration: Date.now() - startTime
      };
    }

    // 如果没有拒绝策略，检查是否有允许策略
    const allowPolicy = policies.find(p => p.effect === PolicyEffect.ALLOW);
    if (allowPolicy) {
      return {
        allowed: true,
        reason: `Access granted by policy: ${allowPolicy.name}`,
        matchedPolicies,
        decidedAt: Date.now(),
        duration: Date.now() - startTime
      };
    }

    // 默认拒绝
    return {
      allowed: false,
      reason: 'Access denied by default',
      matchedPolicies,
      decidedAt: Date.now(),
      duration: Date.now() - startTime
    };
  }

  /**
   * 允许优先算法
   */
  private allowOverrides(
    policies: AccessPolicy[],
    matchedPolicies: AccessDecision['matchedPolicies'],
    startTime: number
  ): AccessDecision {
    // 如果有任何允许策略，则允许
    const allowPolicy = policies.find(p => p.effect === PolicyEffect.ALLOW);
    if (allowPolicy) {
      return {
        allowed: true,
        reason: `Access granted by policy: ${allowPolicy.name}`,
        matchedPolicies,
        decidedAt: Date.now(),
        duration: Date.now() - startTime
      };
    }

    // 默认拒绝
    return {
      allowed: false,
      reason: 'Access denied by default',
      matchedPolicies,
      decidedAt: Date.now(),
      duration: Date.now() - startTime
    };
  }

  /**
   * 首个生效算法
   */
  private firstApplicable(
    policies: AccessPolicy[],
    matchedPolicies: AccessDecision['matchedPolicies'],
    startTime: number
  ): AccessDecision {
    if (policies.length === 0) {
      return {
        allowed: false,
        reason: 'No applicable policies',
        matchedPolicies: [],
        decidedAt: Date.now(),
        duration: Date.now() - startTime
      };
    }

    const firstPolicy = policies[0];
    return {
      allowed: firstPolicy.effect === PolicyEffect.ALLOW,
      reason: `Access ${firstPolicy.effect}ed by policy: ${firstPolicy.name}`,
      matchedPolicies: [matchedPolicies[0]],
      decidedAt: Date.now(),
      duration: Date.now() - startTime
    };
  }

  /**
   * 全部允许算法
   */
  private permitOverrides(
    policies: AccessPolicy[],
    matchedPolicies: AccessDecision['matchedPolicies'],
    startTime: number
  ): AccessDecision {
    // 只有所有策略都允许才允许
    const hasDeny = policies.some(p => p.effect === PolicyEffect.DENY);
    const hasAllow = policies.some(p => p.effect === PolicyEffect.ALLOW);

    if (hasAllow && !hasDeny) {
      return {
        allowed: true,
        reason: 'Access granted: all applicable policies allow',
        matchedPolicies,
        decidedAt: Date.now(),
        duration: Date.now() - startTime
      };
    }

    return {
      allowed: false,
      reason: hasDeny ? 'Access denied: some policies deny' : 'Access denied by default',
      matchedPolicies,
      decidedAt: Date.now(),
      duration: Date.now() - startTime
    };
  }

  /**
   * 生成缓存键
   */
  private generateCacheKey(request: AccessRequest): string {
    return `${request.userId}:${request.roles.join(',')}}:${request.resourceType}:${request.resourceId}:${request.action}`;
  }

  /**
   * 清除缓存
   */
  clearCache(): void {
    this.cache.clear();
  }

  /**
   * 清理过期缓存
   */
  cleanupExpiredCache(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [key, entry] of this.cache.entries()) {
      if (entry.expiresAt < now) {
        this.cache.delete(key);
        cleaned++;
      }
    }

    return cleaned;
  }

  /**
   * 获取策略冲突
   */
  getPolicyConflicts(): Array<{
    policies: AccessPolicy[];
    description: string;
  }> {
    const conflicts: Array<{
      policies: AccessPolicy[];
      description: string;
    }> = [];

    // 按主体、资源、操作分组策略
    const groups = new Map<string, AccessPolicy[]>();

    for (const policy of this.policies.values()) {
      if (!policy.enabled) {
        continue;
      }

      const key = this.createPolicyGroupKey(policy);
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key)!.push(policy);
    }

    // 检查每个组中的冲突
    for (const [key, groupPolicies] of groups.entries()) {
      const hasAllow = groupPolicies.some(p => p.effect === PolicyEffect.ALLOW);
      const hasDeny = groupPolicies.some(p => p.effect === PolicyEffect.DENY);

      if (hasAllow && hasDeny) {
        conflicts.push({
          policies: groupPolicies,
          description: `Conflicting policies for ${key}: both allow and deny effects present`
        });
      }
    }

    return conflicts;
  }

  /**
   * 创建策略分组键
   */
  private createPolicyGroupKey(policy: AccessPolicy): string {
    const users = policy.principals.users?.join(',') || '*';
    const roles = policy.principals.roles?.join(',') || '*';
    const resources = policy.resources.ids?.join(',') || '*';
    const actions = policy.actions.join(',');

    return `users:${users}|roles:${roles}|resources:${policy.resources.type}:${resources}|actions:${actions}`;
  }

  /**
   * 批量创建策略
   */
  createPolicies(policiesData: Array<Omit<AccessPolicy, 'createdAt' | 'updatedAt'>>): AccessPolicy[] {
    const created: AccessPolicy[] = [];

    for (const policyData of policiesData) {
      try {
        const policy = this.createPolicy(policyData);
        created.push(policy);
      } catch (error) {
        // 记录错误但继续创建其他策略
        console.error(`Failed to create policy ${policyData.id}:`, error);
      }
    }

    return created;
  }

  /**
   * 获取统计信息
   */
  getStats(): {
    totalPolicies: number;
    enabledPolicies: number;
    disabledPolicies: number;
    cacheSize: number;
    conflicts: number;
  } {
    const allPolicies = this.getAllPolicies();
    const conflicts = this.getPolicyConflicts();

    return {
      totalPolicies: allPolicies.length,
      enabledPolicies: allPolicies.filter(p => p.enabled).length,
      disabledPolicies: allPolicies.filter(p => !p.enabled).length,
      cacheSize: this.cache.size,
      conflicts: conflicts.length
    };
  }
}

// 修复导入
const ActionCode = ActionType;

/**
 * 创建策略引擎
 */
export function createPolicyEngine(config?: PolicyEngineConfig): PolicyEngine {
  return new PolicyEngine(config);
}
