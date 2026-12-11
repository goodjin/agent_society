/**
 * DI Container 集成配置管理器
 * 在 DI Container 中注册 ConfigManager 为单例服务
 */

import { DIContainer, ServiceLifetime } from './di_container';

/**
 * 在 DI Container 中注册核心服务
 * @param container DI Container 实例
 */
export function registerCoreServices(container: DIContainer): void {
  // 注册 ConfigManager 为单例服务
  container.register('configManager', () => {
    // 动态导入 ConfigManager 以避免循环依赖
    const ConfigManager = require('./config_manager').ConfigManager;
    return new ConfigManager();
  }, 'singleton');
}

/**
 * 创建预配置的 DI Container
 * @returns 包含核心服务的 DI Container 实例
 */
export function createDIContainer(): DIContainer {
  const container = new DIContainer();
  registerCoreServices(container);
  return container;
}
