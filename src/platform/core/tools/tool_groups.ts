/**
 * 工具组定义
 * 
 * 用于管理工具的分类和组织
 */

/**
 * 工具组定义
 */
export interface ToolGroup {
  id: string;
  name: string;
  description?: string;
  tools: string[];
  tags?: string[];
}

/**
 * 工具组注册器
 */
export class ToolGroups {
  private _groups: Map<string, ToolGroup> = new Map();
  private _disposed: boolean = false;

  /**
   * 注册工具组
   */
  register(group: ToolGroup): void {
    if (this._disposed) {
      throw new Error('ToolGroups has been disposed');
    }

    if (this._groups.has(group.id)) {
      throw new Error(`Tool group '${group.id}' is already registered`);
    }

    this._groups.set(group.id, group);
  }

  /**
   * 获取工具组
   */
  get(groupId: string): ToolGroup | undefined {
    if (this._disposed) {
      throw new Error('ToolGroups has been disposed');
    }

    return this._groups.get(groupId);
  }

  /**
   * 检查工具组是否存在
   */
  exists(groupId: string): boolean {
    if (this._disposed) {
      throw new Error('ToolGroups has been disposed');
    }

    return this._groups.has(groupId);
  }

  /**
   * 获取工具组中的工具列表
   */
  getGroupTools(groupId: string): string[] {
    if (this._disposed) {
      throw new Error('ToolGroups has been disposed');
    }

    const group = this._groups.get(groupId);
    return group?.tools || [];
  }

  /**
   * 列出所有工具组
   */
  list(): ToolGroup[] {
    if (this._disposed) {
      throw new Error('ToolGroups has been disposed');
    }

    return Array.from(this._groups.values());
  }

  /**
   * 添加工具到组
   */
  addToolToGroup(toolName: string, groupId: string): void {
    if (this._disposed) {
      throw new Error('ToolGroups has been disposed');
    }

    const group = this._groups.get(groupId);
    if (!group) {
      throw new Error(`Tool group '${groupId}' not found`);
    }

    if (!group.tools.includes(toolName)) {
      group.tools.push(toolName);
    }
  }

  /**
   * 从组中移除工具
   */
  removeToolFromGroup(toolName: string, groupId: string): void {
    if (this._disposed) {
      throw new Error('ToolGroups has been disposed');
    }

    const group = this._groups.get(groupId);
    if (!group) {
      return;
    }

    const index = group.tools.indexOf(toolName);
    if (index !== -1) {
      group.tools.splice(index, 1);
    }
  }

  /**
   * 清空所有工具组
   */
  clear(): void {
    if (this._disposed) {
      throw new Error('ToolGroups has been disposed');
    }

    this._groups.clear();
  }

  /**
   * 销毁工具组注册器
   */
  dispose(): void {
    if (this._disposed) {
      return;
    }

    this._groups.clear();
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
 * 创建工具组注册器实例
 */
export function createToolGroups(): ToolGroups {
  return new ToolGroups();
}
