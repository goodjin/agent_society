/**
 * 工具查找器（ToolFinder）
 * 
 * 核心功能：
 * - 按名称查找工具
 * - 按标签查找工具
 * - 按工具组查找工具
 * - 复合条件查询
 * - 结果过滤和排序
 */

import { ToolRegistrar } from './tool_registrar';
import { ToolGroups, ToolGroup } from './tool_groups';

/**
 * 工具函数类型
 */
export type ToolFunction = (args: any) => any;

/**
 * 搜索查询
 */
export interface SearchQuery {
  name?: string;
  tags?: string[];
  toolGroup?: string;
  version?: string;
}

/**
 * 工具查找器
 */
export class ToolFinder {
  private _registrar: ToolRegistrar;
  private _toolGroups?: ToolGroups;
  private _disposed: boolean = false;

  /**
   * 构造函数
   * @param registrar 工具注册器
   * @param toolGroups 工具组注册器（可选）
   */
  constructor(registrar: ToolRegistrar, toolGroups?: ToolGroups) {
    if (!registrar) {
      throw new Error('ToolRegistrar is required');
    }
    this._registrar = registrar;
    this._toolGroups = toolGroups;
  }

  /**
   * 按名称查找工具
   * @param name 工具名称
   * @returns 工具函数或 undefined
   */
  findByName(name: string): ToolFunction | undefined {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    if (!name) {
      return undefined;
    }

    return this._registrar.get(name);
  }

  /**
   * 按标签查找所有匹配的工具
   * @param tag 标签
   * @returns 工具函数数组
   */
  findByTag(tag: string): ToolFunction[] {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    if (!tag) {
      return [];
    }

    const toolNames = this._registrar.findByTag(tag);
    return toolNames
      .map(name => this._registrar.get(name))
      .filter((fn): fn is ToolFunction => fn !== undefined);
  }

  /**
   * 按工具组查找工具
   * @param groupId 工具组ID
   * @returns 工具函数数组
   */
  findByToolGroup(groupId: string): ToolFunction[] {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    if (!groupId) {
      return [];
    }

    if (!this._toolGroups) {
      return [];
    }

    const toolNames = this._toolGroups.getGroupTools(groupId);
    return toolNames
      .map(name => this._registrar.get(name))
      .filter((fn): fn is ToolFunction => fn !== undefined);
  }

  /**
   * 复合条件查询
   * @param query 搜索查询
   * @returns 工具函数数组
   */
  search(query: SearchQuery): ToolFunction[] {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    if (!query) {
      return [];
    }

    let toolNames = this._registrar.list();

    // 按名称过滤
    if (query.name) {
      toolNames = toolNames.filter(name => name.includes(query.name!));
    }

    // 按标签过滤（AND 逻辑）
    if (query.tags && query.tags.length > 0) {
      toolNames = toolNames.filter(name => {
        const metadata = this._registrar.getMetadata(name);
        if (!metadata || !metadata.tags) {
          return false;
        }
        return query.tags!.every(tag => metadata.tags!.includes(tag));
      });
    }

    // 按工具组过滤
    if (query.toolGroup) {
      if (this._toolGroups) {
        const groupTools = this._toolGroups.getGroupTools(query.toolGroup);
        toolNames = toolNames.filter(name => groupTools.includes(name));
      }
    }

    // 按版本过滤
    if (query.version) {
      toolNames = toolNames.filter(name => {
        const version = this._registrar.getVersion(name);
        return version === query.version;
      });
    }

    // 转换为工具函数数组
    return toolNames
      .map(name => this._registrar.get(name))
      .filter((fn): fn is ToolFunction => fn !== undefined);
  }

  /**
   * 过滤工具列表
   * @param tools 工具函数数组
   * @param predicate 过滤条件函数
   * @returns 过滤后的工具函数数组
   */
  filter(
    tools: ToolFunction[],
    predicate: (tool: ToolFunction) => boolean
  ): ToolFunction[] {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    if (!Array.isArray(tools)) {
      throw new Error('Tools must be an array');
    }

    if (typeof predicate !== 'function') {
      throw new Error('Predicate must be a function');
    }

    return tools.filter(predicate);
  }

  /**
   * 排序工具列表
   * @param tools 工具函数数组
   * @param comparator 比较函数
   * @returns 排序后的工具函数数组
   */
  sort(
    tools: ToolFunction[],
    comparator: (a: ToolFunction, b: ToolFunction) => number
  ): ToolFunction[] {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    if (!Array.isArray(tools)) {
      throw new Error('Tools must be an array');
    }

    if (typeof comparator !== 'function') {
      throw new Error('Comparator must be a function');
    }

    return [...tools].sort(comparator);
  }

  /**
   * 获取所有工具
   * @returns 工具函数数组
   */
  getAll(): ToolFunction[] {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    const toolNames = this._registrar.list();
    return toolNames
      .map(name => this._registrar.get(name))
      .filter((fn): fn is ToolFunction => fn !== undefined);
  }

  /**
   * 检查工具是否存在
   * @param name 工具名称
   * @returns 是否存在
   */
  exists(name: string): boolean {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    return this._registrar.exists(name);
  }

  /**
   * 获取工具的数量
   * @returns 工具数量
   */
  count(): number {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    return this._registrar.list().length;
  }

  /**
   * 设置工具组注册器
   * @param toolGroups 工具组注册器
   */
  setToolGroups(toolGroups: ToolGroups): void {
    if (this._disposed) {
      throw new Error('ToolFinder has been disposed');
    }

    this._toolGroups = toolGroups;
  }

  /**
   * 获取统计信息
   * @returns 统计信息对象
   */
  getStats(): {
    totalTools: number;
    totalGroups: number;
    toolGroupsEnabled: boolean;
  } {
    return {
      totalTools: this._registrar.list().length,
      totalGroups: this._toolGroups?.list().length || 0,
      toolGroupsEnabled: !!this._toolGroups
    };
  }

  /**
   * 销毁工具查找器
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }

    this._disposed = true;
  }

  /**
   * 检查是否已销毁
   */
  isDisposed(): boolean {
    return this._disposed;
  }
}

/**
 * 创建工具查找器实例
 */
export function createToolFinder(
  registrar: ToolRegistrar,
  toolGroups?: ToolGroups
): ToolFinder {
  return new ToolFinder(registrar, toolGroups);
}
