/**
 * 配置管理器（ConfigManager）
 * 
 * 核心功能：
 * - 统一配置加载（app.json、llmservices.json、agents.json）
 * - 配置验证和默认值处理
 * - 配置缓存（避免重复读取文件）
 * - 配置热更新（支持 reload 方法）
 * - 配置监听和变更通知（watch 方法）
 */

import { readFile, access, constants } from 'fs/promises';

/**
 * 配置文件路径
 */
export interface ConfigPaths {
  appConfig?: string;        // app.json 路径
  llmServices?: string;     // llmservices.json 路径
  agents?: string;          // agents.json 路径
}

/**
 * 配置验证规则
 */
export interface ConfigValidationRule {
  key: string;
  required?: boolean;
  type?: string;
  validator?: (value: any) => boolean;
  defaultValue?: any;
}

/**
 * 配置变更事件
 */
export interface ConfigChangeEvent {
  key: string;
  oldValue: any;
  newValue: any;
  timestamp: number;
}

/**
 * 配置监听器类型
 */
type ConfigChangeListener = (event: ConfigChangeEvent) => void;

/**
 * 配置管理器
 */
export class ConfigManager {
  private _config: Record<string, any> = {};
  private _configPaths: ConfigPaths = {};
  private _cache: Map<string, any> = new Map();
  private _listeners: Map<string, Set<ConfigChangeListener>> = new Map();
  private _globalListeners: Set<ConfigChangeListener> = new Set();
  private _validationRules: ConfigValidationRule[] = [];
  private _isLoaded: boolean = false;
  private _lastModified: Map<string, number> = new Map();

  /**
   * 构造函数
   */
  constructor(private _options: { enableCache?: boolean; enableValidation?: boolean } = {}) {
    this._options = {
      enableCache: true,
      enableValidation: true,
      ..._options
    };
  }

  /**
   * 加载配置文件
   * @param configPaths 配置文件路径
   */
  async load(configPaths?: ConfigPaths): Promise<void> {
    if (configPaths) {
      this._configPaths = configPaths;
    }

    try {
      // 加载 app.json
      if (this._configPaths.appConfig) {
        await this._loadConfigFile(this._configPaths.appConfig, 'app');
      }

      // 加载 llmservices.json
      if (this._configPaths.llmServices) {
        await this._loadConfigFile(this._configPaths.llmServices, 'llmServices');
      }

      // 加载 agents.json
      if (this._configPaths.agents) {
        await this._loadConfigFile(this._configPaths.agents, 'agents');
      }

      this._isLoaded = true;
    } catch (error) {
      throw new Error(`Failed to load configuration: ${error instanceof Error ? error.message : String(error)}`);
    }
  }

  /**
   * 获取配置值，支持点号路径（如 'server.port'）
   * @param key 配置键，支持点号路径
   * @param defaultValue 默认值
   */
  get<T>(key: string, defaultValue?: T): T {
    // 检查缓存
    if (this._options.enableCache && this._cache.has(key)) {
      return this._cache.get(key) as T;
    }

    const value = this._getByPath(key);

    if (value === undefined || value === null) {
      if (defaultValue !== undefined) {
        return defaultValue;
      }

      // 查找验证规则中的默认值
      const rule = this._validationRules.find(r => r.key === key);
      if (rule?.defaultValue !== undefined) {
        return rule.defaultValue;
      }
    }

    // 缓存值
    if (this._options.enableCache) {
      this._cache.set(key, value);
    }

    return value as T;
  }

  /**
   * 设置配置值（运行时修改）
   * @param key 配置键
   * @param value 配置值
   */
  set(key: string, value: any): void {
    const oldValue = this._getByPath(key);

    // 验证配置值
    if (this._options.enableValidation) {
      this._validate(key, value);
    }

    // 设置新值
    this._setByPath(key, value);

    // 清除缓存
    this._invalidateCache(key);

    // 触发变更事件
    this._notifyChange(key, oldValue, value);
  }

  /**
   * 监听配置变化
   * @param key 配置键
   * @param callback 变更回调函数
   * @returns 取消监听函数
   */
  watch(key: string, callback: (event: ConfigChangeEvent) => void): () => void {
    if (!this._listeners.has(key)) {
      this._listeners.set(key, new Set());
    }

    this._listeners.get(key)!.add(callback);

    // 返回取消监听函数
    return () => {
      const listeners = this._listeners.get(key);
      if (listeners) {
        listeners.delete(callback);
        if (listeners.size === 0) {
          this._listeners.delete(key);
        }
      }
    };
  }

  /**
   * 监听所有配置变化
   * @param callback 变更回调函数
   * @returns 取消监听函数
   */
  watchAll(callback: (event: ConfigChangeEvent) => void): () => void {
    this._globalListeners.add(callback);

    return () => {
      this._globalListeners.delete(callback);
    };
  }

  /**
   * 重新加载配置文件
   */
  async reload(): Promise<void> {
    if (!this._isLoaded) {
      throw new Error('Configuration has not been loaded yet. Call load() first.');
    }

    // 保存当前配置
    const oldConfig = { ...this._config };

    // 清除配置和缓存
    this._config = {};
    this._cache.clear();

    // 重新加载配置
    await this.load();

    // 比较变更并触发事件
    this._compareAndNotify(oldConfig, this._config);
  }

  /**
   * 获取所有配置
   */
  getAll(): Record<string, any> {
    return { ...this._config };
  }

  /**
   * 添加配置验证规则
   * @param rule 验证规则
   */
  addValidationRule(rule: ConfigValidationRule): void {
    this._validationRules.push(rule);
  }

  /**
   * 移除配置验证规则
   * @param key 配置键
   */
  removeValidationRule(key: string): void {
    const index = this._validationRules.findIndex(r => r.key === key);
    if (index !== -1) {
      this._validationRules.splice(index, 1);
    }
  }

  /**
   * 检查配置是否已加载
   */
  isLoaded(): boolean {
    return this._isLoaded;
  }

  /**
   * 清除所有配置和缓存
   */
  clear(): void {
    this._config = {};
    this._cache.clear();
    this._listeners.clear();
    this._globalListeners.clear();
    this._isLoaded = false;
  }

  /**
   * 获取缓存统计信息
   */
  getCacheStats(): { size: number; keys: string[] } {
    return {
      size: this._cache.size,
      keys: Array.from(this._cache.keys())
    };
  }

  /**
   * 清除缓存
   */
  clearCache(): void {
    this._cache.clear();
  }

  // 私有方法

  /**
   * 加载配置文件
   */
  private async _loadConfigFile(path: string, section: string): Promise<void> {
    try {
      // 检查文件是否存在
      await access(path, constants.R_OK);

      // 读取文件内容
      const content = await readFile(path, 'utf-8');

      // 解析 JSON
      const config = JSON.parse(content);

      // 合并到主配置
      if (section === 'app') {
        this._config = { ...config, ...this._config };
      } else {
        this._config[section] = config;
      }

      // 记录最后修改时间
      const stats = await import('fs/promises').then(fs => fs.stat(path));
      this._lastModified.set(path, stats.mtimeMs);
    } catch (error) {
      // 文件不存在是可接受的，忽略错误
      if ((error as any)?.code !== 'ENOENT') {
        throw error;
      }
    }
  }

  /**
   * 通过路径获取配置值
   */
  private _getByPath(path: string): any {
    const keys = path.split('.');
    let value: any = this._config;

    for (const key of keys) {
      if (value === undefined || value === null) {
        return undefined;
      }
      value = value[key];
    }

    return value;
  }

  /**
   * 通过路径设置配置值
   */
  private _setByPath(path: string, value: any): void {
    const keys = path.split('.');
    let target: any = this._config;

    // 遍历到最后一个键的前一个
    for (let i = 0; i < keys.length - 1; i++) {
      const key = keys[i];
      if (!(key in target)) {
        target[key] = {};
      }
      target = target[key];
    }

    // 设置最后一个键的值
    target[keys[keys.length - 1]] = value;
  }

  /**
   * 验证配置值
   */
  private _validate(key: string, value: any): void {
    const rule = this._validationRules.find(r => r.key === key);
    if (!rule) {
      return;
    }

    // 检查必填项
    if (rule.required && (value === undefined || value === null)) {
      throw new Error(`Configuration key '${key}' is required`);
    }

    // 检查类型
    if (rule.type && typeof value !== rule.type) {
      throw new Error(`Configuration key '${key}' must be of type '${rule.type}'`);
    }

    // 自定义验证
    if (rule.validator && !rule.validator(value)) {
      throw new Error(`Configuration key '${key}' failed validation`);
    }
  }

  /**
   * 触发配置变更事件
   */
  private _notifyChange(key: string, oldValue: any, newValue: any): void {
    const event: ConfigChangeEvent = {
      key,
      oldValue,
      newValue,
      timestamp: Date.now()
    };

    // 触发特定键的监听器
    const keyListeners = this._listeners.get(key);
    if (keyListeners) {
      keyListeners.forEach(callback => callback(event));
    }

    // 触发全局监听器
    this._globalListeners.forEach(callback => callback(event));
  }

  /**
   * 比较配置变更
   */
  private _compareAndNotify(oldConfig: Record<string, any>, newConfig: Record<string, any>): void {
    const allKeys = new Set([...Object.keys(oldConfig), ...Object.keys(newConfig)]);

    for (const key of allKeys) {
      const oldValue = oldConfig[key];
      const newValue = newConfig[key];

      // 深度比较
      if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
        this._notifyChange(key, oldValue, newValue);
      }
    }
  }

  /**
   * 清除缓存
   */
  private _invalidateCache(key: string): void {
    // 清除特定键的缓存
    this._cache.delete(key);

    // 清除相关路径的缓存
    const prefix = key + '.';
    for (const cacheKey of this._cache.keys()) {
      if (cacheKey.startsWith(prefix)) {
        this._cache.delete(cacheKey);
      }
    }
  }
}

/**
 * 创建配置管理器实例
 */
export async function createConfigManager(
  configPaths: ConfigPaths,
  options?: { enableCache?: boolean; enableValidation?: boolean }
): Promise<ConfigManager> {
  const manager = new ConfigManager(options);
  await manager.load(configPaths);
  return manager;
}
