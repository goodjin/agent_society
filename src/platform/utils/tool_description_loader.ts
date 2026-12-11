// @ts-nocheck
import fs from "node:fs";
import path from "node:path";
import { createNoopModuleLogger } from "./logger/logger.js";

/**
 * 工具描述加载器
 *
 * 【职责】
 * - 从配置文件加载工具描述
 * - 用配置文件中的描述增强工具定义
 * - 支持本地覆盖配置
 * - 支持定时自动重新加载
 *
 * 【设计原则】
 * - 配置文件不存在时静默降级，使用代码中的默认描述
 * - 本地配置覆盖基础配置
 * - 描述增强遵循简洁性原则，避免过度冗长
 * - 定时重新加载实现配置热更新
 */
export class ToolDescriptionLoader {
  /**
   * @param {{configDir:string, logger?:object, autoReloadInterval?:number}} options
   */
  constructor(options) {
    this.configDir = options.configDir;
    this.log = options.logger ?? createNoopModuleLogger();
    this.configPath = path.join(this.configDir, 'tool_descriptions.json');
    this.localConfigPath = path.join(this.configDir, 'tool_descriptions.local.json');

    /** @type {object|null} */
    this.descriptions = null;

    /** @type {Map<string, string>} 工具组描述缓存 */
    this.toolGroupDescCache = new Map();

    /** @type {boolean} 是否已加载配置 */
    this.loaded = false;

    /** @type {number|null} 定时器ID */
    this.reloadTimer = null;

    /** @type {number} 自动重新加载间隔（毫秒），默认 60000（1分钟） */
    this.autoReloadInterval = options.autoReloadInterval ?? 60000;

    /** @type {Map<string, number>} 文件修改时间缓存，用于检测文件变化 */
    this.fileMtimeCache = new Map();
  }

  /**
   * 启动自动重新加载
   * @returns {{ok:boolean, error?:string}}
   */
  startAutoReload() {
    if (this.reloadTimer !== null) {
      return { ok: true }; // 已经启动
    }

    try {
      // 立即加载一次
      this.load();

      // 启动定时器
      this.reloadTimer = setInterval(() => {
        this.reloadIfNeeded();
      }, this.autoReloadInterval);

      void this.log.info("工具描述自动重新加载已启动", {
        interval: `${this.autoReloadInterval / 1000}秒`
      });

      return { ok: true };
    } catch (err) {
      const message = err && typeof err.message === "string" ? err.message : String(err);
      void this.log.error("启动工具描述自动重新加载失败", { error: message });
      return { ok: false, error: message };
    }
  }

  /**
   * 停止自动重新加载
   */
  stopAutoReload() {
    if (this.reloadTimer !== null) {
      clearInterval(this.reloadTimer);
      this.reloadTimer = null;
      void this.log.info("工具描述自动重新加载已停止");
    }
  }

  /**
   * 检查文件是否被修改
   * @param {string} filePath
   * @returns {boolean} 文件是否被修改
   * @private
   */
  isFileModified(filePath) {
    try {
      if (!fs.existsSync(filePath)) {
        return false;
      }

      const stats = fs.statSync(filePath);
      const currentMtime = stats.mtimeMs;
      const cachedMtime = this.fileMtimeCache.get(filePath);

      if (cachedMtime === undefined || currentMtime > cachedMtime) {
        this.fileMtimeCache.set(filePath, currentMtime);
        return true;
      }

      return false;
    } catch (err) {
      void this.log.warn("检查文件修改时间失败", { filePath, error: err.message });
      return false;
    }
  }

  /**
   * 检查是否有文件被修改，如果有则重新加载
   * @private
   */
  reloadIfNeeded() {
    const baseModified = this.isFileModified(this.configPath);
    const localModified = this.isFileModified(this.localConfigPath);

    if (baseModified || localModified) {
      void this.log.info("检测到工具描述配置文件变化，正在重新加载...", {
        baseModified,
        localModified
      });

      const result = this.reload();

      if (result.ok) {
        void this.log.info("工具描述配置重新加载成功");
      } else {
        void this.log.warn("工具描述配置重新加载失败", { error: result.error });
      }
    }
  }

  /**
   * 加载配置文件
   * @returns {{ok:boolean, error?:string}}
   */
  load() {
    try {
      // 加载基础配置
      const base = this.loadJson(this.configPath);

      // 加载本地覆盖配置
      const local = this.loadJson(this.localConfigPath);

      // 合并配置
      this.descriptions = this.mergeDeep(base, local);

      // 缓存工具组描述
      this.cacheToolGroupDescriptions();

      this.loaded = true;

      void this.log.info("工具描述配置加载成功", {
        configPath: this.configPath,
        toolCount: Object.keys(this.descriptions?.tools ?? {}).length,
        toolGroupCount: Object.keys(this.descriptions?.toolGroups ?? {}).length
      });

      return { ok: true };
    } catch (err) {
      const message = err && typeof err.message === "string" ? err.message : String(err);
      void this.log.warn("工具描述配置加载失败，将使用代码中的默认描述", {
        error: message
      });
      this.descriptions = { tools: {}, toolGroups: {} };
      this.loaded = false;
      return { ok: false, error: message };
    }
  }

  /**
   * 加载 JSON 文件
   * @param {string} filePath
   * @returns {object}
   * @private
   */
  loadJson(filePath) {
    try {
      if (!fs.existsSync(filePath)) {
        return {};
      }
      const content = fs.readFileSync(filePath, 'utf-8');
      return JSON.parse(content);
    } catch (err) {
      // 文件不存在或解析失败时返回空对象
      return {};
    }
  }

  /**
   * 深度合并对象
   * @param {object} target
   * @param {object} source
   * @returns {object}
   * @private
   */
  mergeDeep(target, source) {
    const result = { ...target };

    for (const key in source) {
      if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
        result[key] = this.mergeDeep(target[key] ?? {}, source[key]);
      } else {
        result[key] = source[key];
      }
    }

    return result;
  }

  /**
   * 缓存工具组描述
   * @private
   */
  cacheToolGroupDescriptions() {
    if (!this.descriptions?.toolGroups) {
      return;
    }

    for (const [groupId, groupDesc] of Object.entries(this.descriptions.toolGroups)) {
      const desc = this.buildToolGroupDescription(groupDesc);
      this.toolGroupDescCache.set(groupId, desc);
    }
  }

  /**
   * 构建工具组描述
   * @param {object} groupDesc
   * @returns {string}
   * @private
   */
  buildToolGroupDescription(groupDesc) {
    let text = groupDesc.description ?? '';

    if (groupDesc.whenToUse) {
      text += `\n【使用场景】${groupDesc.whenToUse}`;
    }

    if (groupDesc.vs) {
      text += `\n【与其他工具组的区别】${groupDesc.vs}`;
    }

    return text;
  }

  /**
   * 获取工具描述
   * @param {string} toolName
   * @returns {object|null}
   */
  getToolDescription(toolName) {
    if (!this.loaded) {
      return null;
    }
    return this.descriptions?.tools?.[toolName] ?? null;
  }

  /**
   * 获取工具组描述
   * @param {string} groupId
   * @returns {string|null}
   */
  getToolGroupDescription(groupId) {
    if (!this.loaded) {
      return null;
    }
    return this.toolGroupDescCache.get(groupId) ?? null;
  }

  /**
   * 检查是否有工具描述
   * @param {string} toolName
   * @returns {boolean}
   */
  hasToolDescription(toolName) {
    if (!this.loaded) {
      return false;
    }
    return Object.prototype.hasOwnProperty.call(this.descriptions?.tools ?? {}, toolName);
  }

  /**
   * 检查是否有工具组描述
   * @param {string} groupId
   * @returns {boolean}
   */
  hasToolGroupDescription(groupId) {
    if (!this.loaded) {
      return false;
    }
    return this.toolGroupDescCache.has(groupId);
  }

  /**
   * 用配置文件中的描述增强工具定义
   * @param {object} toolDef
   * @returns {object}
   */
  enrichToolDefinition(toolDef) {
    // 防御性检查：确保工具定义有效
    if (!toolDef || typeof toolDef !== 'object') {
      return toolDef;
    }

    // 检查是否有 function 对象
    if (!toolDef.function || typeof toolDef.function !== 'object') {
      return toolDef;
    }

    const toolName = toolDef.function.name;
    if (!toolName || typeof toolName !== 'string') {
      return toolDef;
    }

    const desc = this.getToolDescription(toolName);
    if (!desc) {
      // 没有配置，使用原描述
      return toolDef;
    }

    // 组合描述：简洁说明 + 使用指南
    const enriched = {
      ...toolDef,
      function: {
        ...toolDef.function,
        description: this.buildDescription(desc)
      }
    };

    return enriched;
  }

  /**
   * 构建工具描述
   * @param {object} desc
   * @returns {string}
   * @private
   */
  buildDescription(desc) {
    let text = desc.description ?? '';

    if (desc.usage) {
      text += `\n【使用场景】${desc.usage}`;
    }

    if (desc.vs) {
      text += `\n【与其他工具的区别】${desc.vs}`;
    }

    if (desc.bestPractices && Array.isArray(desc.bestPractices) && desc.bestPractices.length > 0) {
      text += `\n【最佳实践】${desc.bestPractices.join('；')}`;
    }

    if (desc.parameters) {
      const params = [];
      for (const [key, value] of Object.entries(desc.parameters)) {
        if (typeof value === 'string') {
          params.push(`  - ${key}: ${value}`);
        }
      }
      if (params.length > 0) {
        text += `\n【参数说明】\n${params.join('\n')}`;
      }
    }

    return text;
  }

  /**
   * 批量增强工具定义
   * @param {object[]} toolDefs
   * @returns {object[]}
   */
  enrichToolDefinitions(toolDefs) {
    if (!Array.isArray(toolDefs)) {
      return toolDefs;
    }

    return toolDefs.map(toolDef => {
      try {
        return this.enrichToolDefinition(toolDef);
      } catch (err) {
        // 如果增强失败，返回原始定义
        void this.log?.warn?.("工具描述增强失败，使用原始定义", {
          toolDef,
          error: err?.message ?? String(err)
        });
        return toolDef;
      }
    });
  }

  /**
   * 获取所有工具组描述（用于系统提示词）
   * @returns {object}
   */
  getAllToolGroupDescriptions() {
    if (!this.loaded) {
      return {};
    }

    const result = {};
    for (const [groupId, desc] of this.toolGroupDescCache) {
      result[groupId] = desc;
    }
    return result;
  }

  /**
   * 获取工具选择指南（用于系统提示词）
   * @returns {string}
   */
  getToolSelectionGuide() {
    if (!this.loaded || !this.descriptions?.toolGroups) {
      return '';
    }

    const lines = [];
    lines.push('【工具组选择指南】');
    lines.push('');

    for (const [groupId, groupDesc] of Object.entries(this.descriptions.toolGroups)) {
      lines.push(`### ${groupId}`);
      lines.push(groupDesc.description ?? '');

      if (groupDesc.whenToUse) {
        lines.push(`- 使用场景: ${groupDesc.whenToUse}`);
      }

      if (groupDesc.vs) {
        lines.push(`- 区别: ${groupDesc.vs}`);
      }

      lines.push('');
    }

    return lines.join('\n');
  }

  /**
   * 重新加载配置
   * @returns {{ok:boolean, error?:string}}
   */
  reload() {
    this.toolGroupDescCache.clear();
    return this.load();
  }
}
