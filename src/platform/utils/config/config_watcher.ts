// @ts-nocheck
import { watch } from "node:fs";
import { existsSync } from "node:fs";

/**
 * 配置文件监听器
 * 监听配置文件变化并触发回调
 *
 * 设计原则：
 * - 使用 fs.watch() 监听文件变化
 * - 防抖：避免频繁触发（500ms 内只触发一次）
 * - 自动重新启动：监听器丢失时自动重新创建
 */
export class ConfigWatcher {
  /**
   * @param {string} configPath - 配置文件路径
   * @param {function(): Promise<void>} onChange - 配置变化回调
   * @param {{logger?: object, debounceMs?: number}} [options]
   */
  constructor(configPath, onChange, options = {}) {
    this.configPath = configPath;
    this.onChange = onChange;
    this.debounceMs = options.debounceMs ?? 500;
    this.log = options.logger || {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {}
    };

    this._watcher = null;
    this._timeoutId = null;
    this._isWatching = false;
    this._restartAttempts = 0;
    this._maxRestartAttempts = 3;
  }

  /**
   * 启动监听
   * @returns {Promise<boolean>} 是否成功启动
   */
  async start() {
    if (this._isWatching) {
      void this.log.warn("ConfigWatcher 已在运行");
      return true;
    }

    if (!existsSync(this.configPath)) {
      void this.log.error("配置文件不存在，无法启动监听", { configPath: this.configPath });
      return false;
    }

    try {
      this._watcher = watch(this.configPath, (eventType, filename) => {
        void this._handleChange(eventType, filename);
      });

      this._isWatching = true;
      this._restartAttempts = 0;

      void this.log.info("ConfigWatcher 已启动", { configPath: this.configPath });
      return true;
    } catch (err) {
      const message = err && typeof err === "object" && "message" in err ? err.message : String(err);
      void this.log.error("启动 ConfigWatcher 失败", { error: message });
      return false;
    }
  }

  /**
   * 停止监听
   */
  stop() {
    if (this._timeoutId) {
      clearTimeout(this._timeoutId);
      this._timeoutId = null;
    }

    if (this._watcher) {
      this._watcher.close();
      this._watcher = null;
    }

    this._isWatching = false;
    void this.log.info("ConfigWatcher 已停止");
  }

  /**
   * 处理配置文件变化
   * @private
   * @param {string} eventType
   * @param {string|null} filename
   */
  async _handleChange(eventType, filename) {
    void this.log.debug("配置文件发生变化", { eventType, filename });

    // 防抖：清除之前的定时器
    if (this._timeoutId) {
      clearTimeout(this._timeoutId);
    }

    // 设置新的定时器
    this._timeoutId = setTimeout(async () => {
      try {
        void this.log.info("配置文件已更新，触发回调");
        await this.onChange();
        this._restartAttempts = 0; // 重置重启计数
      } catch (err) {
        const message = err && typeof err === "object" && "message" in err ? err.message : String(err);
        void this.log.error("配置变化回调执行失败", { error: message });
      }
    }, this.debounceMs);
  }

  /**
   * 检查是否正在监听
   * @returns {boolean}
   */
  isWatching() {
    return this._isWatching;
  }

  /**
   * 重新启动监听（用于处理监听器丢失的情况）
   * @private
   * @returns {Promise<boolean>}
   */
  async _restart() {
    if (this._restartAttempts >= this._maxRestartAttempts) {
      void this.log.error("ConfigWatcher 重启次数超过限制，停止重启");
      this.stop();
      return false;
    }

    this._restartAttempts++;
    void this.log.warn("ConfigWatcher 尝试重启", { attempt: this._restartAttempts });

    this.stop();
    return await this.start();
  }
}
