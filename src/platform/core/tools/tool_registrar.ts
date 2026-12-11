/**
 * 工具注册器（ToolRegistrar）
 * 
 * 核心功能：
 * - 工具注册：将函数注册为系统工具
 * - 工具注销：从系统中移除工具
 * - 版本管理：支持工具版本控制和升级
 * - 工具存储：维护工具注册表
 * - 依赖管理：处理工具间的依赖关系
 */

/**
 * 工具函数类型
 */
export type ToolFunction = (args: any) => any;

/**
 * 工具选项
 */
export interface ToolOptions {
  description?: string;
  parameters?: object;
  tags?: string[];
  version?: string;
  dependencies?: string[];
}

/**
 * 工具元数据
 */
export interface ToolMetadata {
  name: string;
  tool: ToolFunction;
  description?: string;
  parameters?: object;
  tags?: string[];
  version?: string;
  dependencies?: string[];
  registeredAt: number;
  updatedAt?: number;
}

/**
 * 工具注册器
 */
export class ToolRegistrar {
  private _tools: Map<string, ToolMetadata> = new Map();
  private _versions: Map<string, Map<string, ToolMetadata>> = new Map();
  private _disposed: boolean = false;

  /**
   * 构造函数
   */
  constructor() {}

  /**
   * 注册工具函数
   * @param name 工具名称
   * @param tool 工具函数
   * @param options 工具选项
   */
  register(name: string, tool: ToolFunction, options: ToolOptions = {}): void {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    // 验证工具名称
    if (!name || typeof name !== 'string' || name.trim() === '') {
      throw new Error('Tool name must be a non-empty string');
    }

    // 验证工具函数
    if (typeof tool !== 'function') {
      throw new Error('Tool must be a function');
    }

    // 检查工具是否已存在
    if (this._tools.has(name)) {
      throw new Error(`Tool '${name}' is already registered`);
    }

    // 处理依赖关系
    if (options.dependencies && options.dependencies.length > 0) {
      this._validateDependencies(options.dependencies);
    }

    // 准备工具元数据
    const now = Date.now();
    const metadata: ToolMetadata = {
      name,
      tool,
      description: options.description,
      parameters: options.parameters,
      tags: options.tags || [],
      version: options.version || '1.0.0',
      dependencies: options.dependencies,
      registeredAt: now
    };

    // 注册工具
    this._tools.set(name, metadata);

    // 管理版本
    this._manageVersion(name, metadata);
  }

  /**
   * 注销工具
   * @param name 工具名称
   * @returns 是否成功注销
   */
  unregister(name: string): boolean {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    // 检查工具是否存在
    if (!this._tools.has(name)) {
      return false;
    }

    // 检查是否有其他工具依赖此工具
    const dependents = this._findDependents(name);
    if (dependents.length > 0) {
      throw new Error(
        `Cannot unregister tool '${name}'. The following tools depend on it: ${dependents.join(', ')}`
      );
    }

    // 移除工具
    this._tools.delete(name);

    // 移除版本信息
    const versionMap = this._versions.get(name);
    if (versionMap) {
      versionMap.delete(this._getVersion(name));
      if (versionMap.size === 0) {
        this._versions.delete(name);
      }
    }

    return true;
  }

  /**
   * 获取工具函数
   * @param name 工具名称
   * @returns 工具函数或 undefined
   */
  get(name: string): ToolFunction | undefined {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    const metadata = this._tools.get(name);
    return metadata?.tool;
  }

  /**
   * 获取工具元数据
   * @param name 工具名称
   * @returns 工具元数据或 undefined
   */
  getMetadata(name: string): ToolMetadata | undefined {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    return this._tools.get(name);
  }

  /**
   * 检查工具是否存在
   * @param name 工具名称
   * @returns 是否存在
   */
  exists(name: string): boolean {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    return this._tools.has(name);
  }

  /**
   * 列出所有工具名称
   * @returns 工具名称数组
   */
  list(): string[] {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    return Array.from(this._tools.keys());
  }

  /**
   * 更新工具（支持版本控制）
   * @param name 工具名称
   * @param tool 工具函数
   * @param version 新版本号（可选）
   * @returns 是否成功更新
   */
  update(name: string, tool: ToolFunction, version?: string): boolean {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    // 检查工具是否存在
    const existingMetadata = this._tools.get(name);
    if (!existingMetadata) {
      throw new Error(`Tool '${name}' is not registered`);
    }

    // 验证工具函数
    if (typeof tool !== 'function') {
      throw new Error('Tool must be a function');
    }

    // 更新工具元数据
    existingMetadata.tool = tool;
    existingMetadata.updatedAt = Date.now();

    // 如果提供了版本号，更新版本
    if (version) {
      existingMetadata.version = version;
      this._manageVersion(name, existingMetadata);
    }

    return true;
  }

  /**
   * 获取工具版本
   * @param name 工具名称
   * @returns 版本号或 undefined
   */
  getVersion(name: string): string | undefined {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    const metadata = this._tools.get(name);
    return metadata?.version;
  }

  /**
   * 按标签查找工具
   * @param tag 标签
   * @returns 工具名称数组
   */
  findByTag(tag: string): string[] {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    const results: string[] = [];
    for (const [name, metadata] of this._tools.entries()) {
      if (metadata.tags.includes(tag)) {
        results.push(name);
      }
    }
    return results;
  }

  /**
   * 按版本查找工具
   * @param name 工具名称
   * @param version 版本号
   * @returns 工具函数或 undefined
   */
  getByVersion(name: string, version: string): ToolFunction | undefined {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    const versionMap = this._versions.get(name);
    if (!versionMap) {
      return undefined;
    }

    const metadata = versionMap.get(version);
    return metadata?.tool;
  }

  /**
   * 获取工具的所有版本
   * @param name 工具名称
   * @returns 版本号数组
   */
  getVersions(name: string): string[] {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    const versionMap = this._versions.get(name);
    if (!versionMap) {
      return [];
    }

    return Array.from(versionMap.keys());
  }

  /**
   * 获取工具的依赖关系
   * @param name 工具名称
   * @returns 依赖的工具名称数组
   */
  getDependencies(name: string): string[] {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    const metadata = this._tools.get(name);
    return metadata?.dependencies || [];
  }

  /**
   * 获取依赖某个工具的所有工具
   * @param name 工具名称
   * @returns 依赖此工具的工具名称数组
   */
  getDependents(name: string): string[] {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    return this._findDependents(name);
  }

  /**
   * 检查依赖关系是否存在循环
   * @param name 工具名称
   * @param dependencies 依赖列表
   * @returns 是否存在循环依赖
   */
  hasCircularDependency(name: string, dependencies: string[]): boolean {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    const visited = new Set<string>();

    function checkCircular(current: string): boolean {
      if (visited.has(current)) {
        return current === name; // 找到循环
      }

      visited.add(current);

      const metadata = this._tools.get(current);
      if (metadata?.dependencies) {
        for (const dep of metadata.dependencies) {
          if (checkCircular(dep)) {
            return true;
          }
        }
      }

      visited.delete(current);
      return false;
    }

    for (const dep of dependencies) {
      if (checkCircular(dep)) {
        return true;
      }
      visited.clear();
    }

    return false;
  }

  /**
   * 获取统计信息
   * @returns 统计信息对象
   */
  getStats(): {
    totalTools: number;
    toolsWithVersions: number;
    toolsWithDependencies: number;
    totalVersions: number;
  } {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    let toolsWithVersions = 0;
    let toolsWithDependencies = 0;
    let totalVersions = 0;

    for (const metadata of this._tools.values()) {
      if (metadata.version) {
        toolsWithVersions++;
      }
      if (metadata.dependencies && metadata.dependencies.length > 0) {
        toolsWithDependencies++;
      }

      const versionMap = this._versions.get(metadata.name);
      if (versionMap) {
        totalVersions += versionMap.size;
      }
    }

    return {
      totalTools: this._tools.size,
      toolsWithVersions,
      toolsWithDependencies,
      totalVersions
    };
  }

  /**
   * 清空所有工具
   */
  clear(): void {
    if (this._disposed) {
      throw new Error('ToolRegistrar has been disposed');
    }

    this._tools.clear();
    this._versions.clear();
  }

  /**
   * 销毁工具注册器
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }

    this._tools.clear();
    this._versions.clear();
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
   * 验证依赖关系
   */
  private _validateDependencies(dependencies: string[]): void {
    for (const dep of dependencies) {
      if (!this._tools.has(dep)) {
        throw new Error(`Dependency '${dep}' is not registered`);
      }
    }
  }

  /**
   * 管理版本
   */
  private _manageVersion(name: string, metadata: ToolMetadata): void {
    const version = metadata.version;

    if (!this._versions.has(name)) {
      this._versions.set(name, new Map());
    }

    const versionMap = this._versions.get(name)!;
    versionMap.set(version, metadata);
  }

  /**
   * 获取版本号
   */
  private _getVersion(name: string): string {
    const metadata = this._tools.get(name);
    return metadata?.version || '1.0.0';
  }

  /**
   * 查找依赖某个工具的所有工具
   */
  private _findDependents(name: string): string[] {
    const dependents: string[] = [];

    for (const [toolName, metadata] of this._tools.entries()) {
      if (metadata.dependencies?.includes(name)) {
        dependents.push(toolName);
      }
    }

    return dependents;
  }
}

/**
 * 创建工具注册器实例
 */
export function createToolRegistrar(): ToolRegistrar {
  return new ToolRegistrar();
}
