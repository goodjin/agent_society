/**
 * 智能体查找器
 * 
 * 提供高性能的智能体查询和筛选功能
 */

import { AgentInfo, AgentStatus } from './agent_registrar';

/**
 * 元数据查询条件
 */
export interface MetadataQuery {
  key: string;
  value?: any;
  operator?: 'eq' | 'neq' | 'contains' | 'exists';
}

/**
 * 搜索条件
 */
export interface SearchCriteria {
  id?: string;
  parentId?: string;
  roleIds?: string[];
  states?: AgentStatus[];
  metadata?: MetadataQuery[];
  namePattern?: string; // 模糊搜索
}

/**
 * 查询选项
 */
export interface QueryOptions {
  limit?: number;
  offset?: number;
  sortBy?: 'id' | 'name' | 'createdAt' | 'status';
  sortOrder?: 'asc' | 'desc';
}

/**
 * 搜索结果
 */
export interface SearchResults {
  results: AgentInfo[];
  total: number;
  page?: number;
  pageSize?: number;
  hasMore: boolean;
}

/**
 * 状态计数
 */
export interface StateCount {
  [key: string]: number;
}

/**
 * 智能体查找器类
 */
export class AgentFinder {
  private agents: Map<string, AgentInfo>;

  /**
   * 构造函数
   * @param agents 智能体信息映射
   */
  constructor(agents: Map<string, AgentInfo>) {
    this.agents = new Map(agents);
  }

  /**
   * 按 ID 查询智能体
   * @param agentId 智能体 ID
   * @returns 智能体信息，不存在则返回 null
   */
  findById(agentId: string): AgentInfo | null {
    const agent = this.agents.get(agentId);
    if (!agent) {
      return null;
    }
    // 返回副本以防止外部修改
    return { ...agent };
  }

  /**
   * 按父级查询子智能体
   * @param parentId 父智能体 ID
   * @returns 子智能体列表
   */
  findByParent(parentId: string): AgentInfo[] {
    const results: AgentInfo[] = [];
    for (const agent of this.agents.values()) {
      if (agent.parentId === parentId) {
        results.push({ ...agent });
      }
    }
    return results;
  }

  /**
   * 按状态查询智能体
   * @param state 智能体状态
   * @returns 智能体列表
   */
  findByState(state: AgentStatus): AgentInfo[] {
    const results: AgentInfo[] = [];
    for (const agent of this.agents.values()) {
      if (agent.status === state) {
        results.push({ ...agent });
      }
    }
    return results;
  }

  /**
   * 按角色查询智能体
   * @param roleId 角色 ID
   * @returns 智能体列表
   */
  findByRole(roleId: string): AgentInfo[] {
    const results: AgentInfo[] = [];
    for (const agent of this.agents.values()) {
      if (agent.roleId === roleId) {
        results.push({ ...agent });
      }
    }
    return results;
  }

  /**
   * 按多个角色查询智能体
   * @param roleIds 角色 ID 列表
   * @returns 智能体列表
   */
  findByRoles(roleIds: string[]): AgentInfo[] {
    const results: AgentInfo[] = [];
    const roleIdSet = new Set(roleIds);
    for (const agent of this.agents.values()) {
      if (roleIdSet.has(agent.roleId)) {
        results.push({ ...agent });
      }
    }
    return results;
  }

  /**
   * 按元数据查询智能体
   * @param query 元数据查询条件
   * @returns 智能体列表
   */
  findByMetadata(query: MetadataQuery): AgentInfo[] {
    const results: AgentInfo[] = [];
    const operator = query.operator || 'eq';

    for (const agent of this.agents.values()) {
      const metaValue = agent.metadata[query.key];

      switch (operator) {
        case 'eq':
          if (metaValue === query.value) {
            results.push({ ...agent });
          }
          break;
        case 'neq':
          if (metaValue !== query.value) {
            results.push({ ...agent });
          }
          break;
        case 'contains':
          if (typeof metaValue === 'string' && typeof query.value === 'string' && 
              metaValue.includes(query.value)) {
            results.push({ ...agent });
          }
          break;
        case 'exists':
          if (metaValue !== undefined) {
            results.push({ ...agent });
          }
          break;
      }
    }
    return results;
  }

  /**
   * 按多个元数据条件查询智能体（AND 逻辑）
   * @param queries 元数据查询条件列表
   * @returns 智能体列表
   */
  findByMetadataAll(queries: MetadataQuery[]): AgentInfo[] {
    if (queries.length === 0) {
      return Array.from(this.agents.values()).map(agent => ({ ...agent }));
    }

    const results: AgentInfo[] = [];

    for (const agent of this.agents.values()) {
      let matchesAll = true;

      for (const query of queries) {
        const operator = query.operator || 'eq';
        const metaValue = agent.metadata[query.key];
        let matches = false;

        switch (operator) {
          case 'eq':
            matches = metaValue === query.value;
            break;
          case 'neq':
            matches = metaValue !== query.value;
            break;
          case 'contains':
            matches = typeof metaValue === 'string' && typeof query.value === 'string' && 
                      metaValue.includes(query.value);
            break;
          case 'exists':
            matches = metaValue !== undefined;
            break;
        }

        if (!matches) {
          matchesAll = false;
          break;
        }
      }

      if (matchesAll) {
        results.push({ ...agent });
      }
    }
    return results;
  }

  /**
   * 复合条件查询
   * @param criteria 搜索条件
   * @param options 查询选项
   * @returns 搜索结果
   */
  search(criteria: SearchCriteria, options?: QueryOptions): SearchResults {
    let results = Array.from(this.agents.values()).map(agent => ({ ...agent }));

    // 按 ID 查询
    if (criteria.id) {
      results = results.filter(agent => agent.id === criteria.id);
    }

    // 按父级查询
    if (criteria.parentId) {
      results = results.filter(agent => agent.parentId === criteria.parentId);
    }

    // 按角色查询
    if (criteria.roleIds && criteria.roleIds.length > 0) {
      const roleIdSet = new Set(criteria.roleIds);
      results = results.filter(agent => roleIdSet.has(agent.roleId));
    }

    // 按状态查询
    if (criteria.states && criteria.states.length > 0) {
      const stateSet = new Set(criteria.states);
      results = results.filter(agent => stateSet.has(agent.status));
    }

    // 按元数据查询
    if (criteria.metadata && criteria.metadata.length > 0) {
      results = this.filterByMetadata(results, criteria.metadata);
    }

    // 按名称模糊搜索
    if (criteria.namePattern) {
      const pattern = criteria.namePattern.toLowerCase();
      results = results.filter(agent => 
        agent.name.toLowerCase().includes(pattern)
      );
    }

    // 排序
    if (options?.sortBy) {
      results = this.sortResults(results, options.sortBy, options.sortOrder);
    }

    const total = results.length;

    // 分页
    if (options?.limit && options.limit > 0) {
      const offset = options.offset || 0;
      const limit = options.limit;
      results = results.slice(offset, offset + limit);

      return {
        results,
        total,
        page: Math.floor(offset / limit) + 1,
        pageSize: limit,
        hasMore: offset + limit < total
      };
    }

    return {
      results,
      total,
      hasMore: false
    };
  }

  /**
   * 统计各状态的智能体数量
   * @returns 状态计数
   */
  countByState(): StateCount {
    const counts: StateCount = {};
    
    for (const agent of this.agents.values()) {
      const status = agent.status;
      counts[status] = (counts[status] || 0) + 1;
    }

    return counts;
  }

  /**
   * 获取所有智能体
   * @returns 智能体列表
   */
  findAll(): AgentInfo[] {
    return Array.from(this.agents.values()).map(agent => ({ ...agent }));
  }

  /**
   * 获取活跃的智能体（非 terminated 状态）
   * @returns 智能体列表
   */
  findActive(): AgentInfo[] {
    return this.findByState(AgentStatus.Idle).concat(
      this.findByState(AgentStatus.Processing),
      this.findByState(AgentStatus.Waiting),
      this.findByState(AgentStatus.Suspended),
      this.findByState(AgentStatus.Error)
    );
  }

  /**
   * 按名称模糊搜索智能体
   * @param pattern 名称模式
   * @returns 智能体列表
   */
  searchByName(pattern: string): AgentInfo[] {
    const lowerPattern = pattern.toLowerCase();
    const results: AgentInfo[] = [];

    for (const agent of this.agents.values()) {
      if (agent.name.toLowerCase().includes(lowerPattern)) {
        results.push({ ...agent });
      }
    }

    return results;
  }

  /**
   * 按 ID 模式模糊搜索智能体
   * @param pattern ID 模式
   * @returns 智能体列表
   */
  searchByIdPattern(pattern: string): AgentInfo[] {
    const results: AgentInfo[] = [];

    for (const agent of this.agents.values()) {
      if (agent.id.includes(pattern)) {
        results.push({ ...agent });
      }
    }

    return results;
  }

  /**
   * 按元数据过滤智能体列表
   * @param agents 智能体列表
   * @param queries 元数据查询条件列表
   * @returns 过滤后的智能体列表
   */
  private filterByMetadata(agents: AgentInfo[], queries: MetadataQuery[]): AgentInfo[] {
    return agents.filter(agent => {
      for (const query of queries) {
        const operator = query.operator || 'eq';
        const metaValue = agent.metadata[query.key];
        let matches = false;

        switch (operator) {
          case 'eq':
            matches = metaValue === query.value;
            break;
          case 'neq':
            matches = metaValue !== query.value;
            break;
          case 'contains':
            matches = typeof metaValue === 'string' && typeof query.value === 'string' && 
                      metaValue.includes(query.value);
            break;
          case 'exists':
            matches = metaValue !== undefined;
            break;
        }

        if (!matches) {
          return false;
        }
      }
      return true;
    });
  }

  /**
   * 对结果进行排序
   * @param results 智能体列表
   * @param sortBy 排序字段
   * @param sortOrder 排序顺序
   * @returns 排序后的智能体列表
   */
  private sortResults(
    results: AgentInfo[], 
    sortBy: 'id' | 'name' | 'createdAt' | 'status',
    sortOrder: 'asc' | 'desc' = 'asc'
  ): AgentInfo[] {
    const multiplier = sortOrder === 'desc' ? -1 : 1;

    return results.sort((a, b) => {
      let comparison = 0;

      switch (sortBy) {
        case 'id':
          comparison = a.id.localeCompare(b.id);
          break;
        case 'name':
          comparison = a.name.localeCompare(b.name);
          break;
        case 'createdAt':
          comparison = a.createdAt.getTime() - b.createdAt.getTime();
          break;
        case 'status':
          comparison = a.status.localeCompare(b.status);
          break;
      }

      return comparison * multiplier;
    });
  }
}

/**
 * 工厂函数：创建智能体查找器
 * @param agents 智能体信息映射
 * @returns 智能体查找器实例
 */
export function createAgentFinder(agents: Map<string, AgentInfo>): AgentFinder {
  return new AgentFinder(agents);
}
