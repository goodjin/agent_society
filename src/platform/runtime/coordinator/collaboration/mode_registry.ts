/**
 * 协作模式注册表
 *
 * 本模块管理所有可用的协作模式，提供模式的注册、获取和切换功能。
 *
 * 【设计初衷】
 * 支持多种协作模式的动态注册和管理，使得系统可以灵活地扩展新的协作模式。
 *
 * 【主要功能】
 * 1. 注册协作模式
 * 2. 获取指定的协作模式
 * 3. 列出所有可用的协作模式
 * 4. 切换协作模式
 *
 * 【与其他模块的关系】
 * - 被 CollaborationManager 用来管理所有协作模式
 * - 为所有协作模式提供统一的注册接口
 *
 * @module runtime/coordinator/collaboration/mode_registry
 */

import type {
  ICollaborationMode,
  CollaborationModeType,
  CollaborationConfig
} from './types.js';

/**
 * 协作模式注册表类
 */
export class CollaborationModeRegistry {
  /** 已注册的协作模式 */
  private readonly modes: Map<CollaborationModeType, ICollaborationMode> =
    new Map();

  /** 当前激活的协作模式 */
  private currentMode: ICollaborationMode | null = null;

  /**
   * 注册协作模式
   * @param mode 协作模式实例
   * @throws 如果模式类型已注册则抛出错误
   */
  registerMode(mode: ICollaborationMode): void {
    if (this.modes.has(mode.type)) {
      throw new Error(
        `Collaboration mode ${mode.type} is already registered`
      );
    }
    this.modes.set(mode.type, mode);
  }

  /**
   * 获取指定类型的协作模式
   * @param type 协作模式类型
   * @returns 协作模式实例，如果不存在则返回 undefined
   */
  getMode(type: CollaborationModeType): ICollaborationMode | undefined {
    return this.modes.get(type);
  }

  /**
   * 检查指定类型的协作模式是否已注册
   * @param type 协作模式类型
   * @returns 是否已注册
   */
  hasMode(type: CollaborationModeType): boolean {
    return this.modes.has(type);
  }

  /**
   * 获取所有已注册的协作模式类型
   * @returns 协作模式类型数组
   */
  getRegisteredModes(): CollaborationModeType[] {
    return Array.from(this.modes.keys());
  }

  /**
   * 获取当前激活的协作模式
   * @returns 当前激活的协作模式，如果没有则返回 null
   */
  getCurrentMode(): ICollaborationMode | null {
    return this.currentMode;
  }

  /**
   * 设置当前激活的协作模式
   * @param type 协作模式类型
   * @param config 协作配置（可选）
   * @returns 当前激活的协作模式
   * @throws 如果模式类型未注册则抛出错误
   */
  async setCurrentMode(
    type: CollaborationModeType,
    config?: CollaborationConfig
  ): Promise<ICollaborationMode> {
    const mode = this.modes.get(type);
    if (!mode) {
      throw new Error(`Collaboration mode ${type} is not registered`);
    }

    // 如果有当前模式，先关闭它
    if (this.currentMode && this.currentMode !== mode) {
      await this.currentMode.shutdown();
    }

    // 初始化新模式
    if (!this.currentMode || this.currentMode !== mode) {
      await mode.initialize();
    }

    this.currentMode = mode;
    return mode;
  }

  /**
   * 切换协作模式
   * @param fromType 源模式类型
   * @param toType 目标模式类型
   * @param config 目标模式配置（可选）
   * @returns 切换后的协作模式
   * @throws 如果任一模式类型未注册则抛出错误
   */
  async switchMode(
    fromType: CollaborationModeType,
    toType: CollaborationModeType,
    config?: CollaborationConfig
  ): Promise<ICollaborationMode> {
    const fromMode = this.modes.get(fromType);
    const toMode = this.modes.get(toType);

    if (!fromMode) {
      throw new Error(`Source collaboration mode ${fromType} is not registered`);
    }
    if (!toMode) {
      throw new Error(
        `Target collaboration mode ${toType} is not registered`
      );
    }

    // 关闭源模式
    await fromMode.shutdown();

    // 初始化目标模式
    await toMode.initialize();

    // 更新当前模式
    this.currentMode = toMode;

    return toMode;
  }

  /**
   * 注销协作模式
   * @param type 协作模式类型
   * @returns 是否成功注销
   */
  async unregisterMode(type: CollaborationModeType): Promise<boolean> {
    const mode = this.modes.get(type);
    if (!mode) {
      return false;
    }

    // 如果是当前模式，先关闭
    if (this.currentMode === mode) {
      await mode.shutdown();
      this.currentMode = null;
    }

    return this.modes.delete(type);
  }

  /**
   * 清空所有已注册的协作模式
   */
  async clear(): Promise<void> {
    // 关闭当前模式
    if (this.currentMode) {
      await this.currentMode.shutdown();
      this.currentMode = null;
    }

    // 清空注册表
    this.modes.clear();
  }

  /**
   * 获取注册表状态
   * @returns 注册表状态信息
   */
  getStatus(): {
    registeredModes: CollaborationModeType[];
    currentMode: CollaborationModeType | null;
    totalModes: number;
  } {
    return {
      registeredModes: this.getRegisteredModes(),
      currentMode: this.currentMode?.type ?? null,
      totalModes: this.modes.size
    };
  }
}
