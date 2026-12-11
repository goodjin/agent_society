// @ts-nocheck
/**
 * 序列化优化模块
 *
 * 提供高性能的序列化和深拷贝方法，优化频繁的 JSON 操作。
 *
 * 主要优化策略：
 * 1. 缓存序列化结果（对于不常变化的 payload）
 * 2. 使用结构化克隆代替 JSON.stringify/parse
 * 3. 提供参数解析缓存
 * 4. 减少重复的序列化操作
 *
 * @module utils/serialization/serialization_optimizer
 */

/**
 * 简单的 LRU 缓存实现
 */
class LRUCache {
  constructor(maxSize = 100) {
    this.maxSize = maxSize;
    this.cache = new Map();
  }

  get(key) {
    if (!this.cache.has(key)) {
      return undefined;
    }

    // 移动到最前面（最近使用）
    const value = this.cache.get(key);
    this.cache.delete(key);
    this.cache.set(key, value);
    return value;
  }

  set(key, value) {
    // 如果已存在，先删除
    if (this.cache.has(key)) {
      this.cache.delete(key);
    }

    // 如果超过容量，删除最旧的
    if (this.cache.size >= this.maxSize) {
      const firstKey = this.cache.keys().next().value;
      this.cache.delete(firstKey);
    }

    this.cache.set(key, value);
  }

  has(key) {
    return this.cache.has(key);
  }

  clear() {
    this.cache.clear();
  }

  get size() {
    return this.cache.size;
  }
}

/**
 * 序列化结果缓存器
 * 用于缓存对象的序列化结果
 */
class SerializationCache {
  constructor(options = {}) {
    this.maxSize = options.maxSize ?? 500;
    this.stringCache = new LRUCache(this.maxSize);
    this.parseCache = new LRUCache(this.maxSize);
    this.enabled = options.enabled ?? true;
    this.stats = {
      stringHits: 0,
      stringMisses: 0,
      parseHits: 0,
      parseMisses: 0
    };
  }

  /**
   * 生成缓存键
   * @param {any} value - 要缓存的值
   * @returns {string|null} 缓存键
   */
  _generateKey(value) {
    // 只缓存简单对象和数组
    if (value === null || value === undefined) {
      return null;
    }

    // 基本类型直接返回
    if (typeof value !== 'object') {
      return `${typeof value}:${String(value)}`;
    }

    // 检查是否可缓存（必须符合 JSON 安全类型）
    try {
      // 快速检查：如果是数组或普通对象，且为空，直接缓存
      if (Array.isArray(value) && value.length === 0) {
        return 'array:empty';
      }
      if (Object.prototype.toString.call(value) === '[object Object]' && Object.keys(value).length === 0) {
        return 'object:empty';
      }

      // 对于小对象（< 1KB），使用快速哈希
      const jsonStr = JSON.stringify(value);
      if (jsonStr.length < 1024) {
        // 使用简单哈希（性能优于完整字符串比较）
        let hash = 0;
        for (let i = 0; i < jsonStr.length; i++) {
          const char = jsonStr.charCodeAt(i);
          hash = ((hash << 5) - hash) + char;
          hash = hash & hash; // Convert to 32bit integer
        }
        return `${jsonStr.length}:${hash}`;
      }

      // 大对象不缓存
      return null;
    } catch {
      // 无法序列化的对象不缓存
      return null;
    }
  }

  /**
   * 优化的字符串化方法
   * @param {any} value - 要序列化的值
   * @param {number|string} [space] - 缩进空格数
   * @returns {string} JSON 字符串
   */
  stringify(value, space) {
    if (!this.enabled) {
      return JSON.stringify(value, null, space);
    }

    // 如果没有缩进要求，尝试使用缓存
    if (space === undefined) {
      const key = this._generateKey(value);
      if (key && this.stringCache.has(key)) {
        this.stats.stringHits++;
        return this.stringCache.get(key);
      }
      this.stats.stringMisses++;
    }

    // 执行序列化
    const result = JSON.stringify(value, null, space);

    // 缓存结果（仅当没有缩进要求时）
    if (space === undefined) {
      const key = this._generateKey(value);
      if (key) {
        this.stringCache.set(key, result);
      }
    }

    return result;
  }

  /**
   * 优化的解析方法
   * @param {string} str - JSON 字符串
   * @returns {any} 解析后的对象
   */
  parse(str) {
    if (!this.enabled) {
      return JSON.parse(str);
    }

    // 对于短字符串，尝试使用缓存
    if (str.length < 1024) {
      const key = str;
      if (this.parseCache.has(key)) {
        this.stats.parseHits++;
        return this.parseCache.get(key);
      }
      this.stats.parseMisses++;
    }

    // 执行解析
    const result = JSON.parse(str);

    // 缓存结果（仅对于小对象）
    if (str.length < 1024) {
      try {
        const key = str;
        this.parseCache.set(key, result);
      } catch {
        // 无法缓存，忽略
      }
    }

    return result;
  }

  /**
   * 清除所有缓存
   */
  clear() {
    this.stringCache.clear();
    this.parseCache.clear();
    this.stats = {
      stringHits: 0,
      stringMisses: 0,
      parseHits: 0,
      parseMisses: 0
    };
  }

  /**
   * 获取缓存统计信息
   */
  getStats() {
    return {
      ...this.stats,
      stringHitRate: this.stats.stringHits + this.stats.stringMisses > 0
        ? this.stats.stringHits / (this.stats.stringHits + this.stats.stringMisses)
        : 0,
      parseHitRate: this.stats.parseHits + this.stats.parseMisses > 0
        ? this.stats.parseHits / (this.stats.parseHits + this.stats.parseMisses)
        : 0,
      stringCacheSize: this.stringCache.size,
      parseCacheSize: this.parseCache.size
    };
  }
}

/**
 * 工具调用参数缓存器
 * 专门用于缓存 LLM 工具调用参数的解析结果
 */
class ToolArgumentCache {
  constructor(options = {}) {
    this.maxSize = options.maxSize ?? 200;
    this.cache = new LRUCache(this.maxSize);
    this.enabled = options.enabled ?? true;
    this.stats = {
      hits: 0,
      misses: 0
    };
  }

  /**
   * 生成缓存键
   * @param {string} toolName - 工具名称
   * @param {string} argumentsStr - 参数字符串
   * @returns {string} 缓存键
   */
  _generateKey(toolName, argumentsStr) {
    return `${toolName}:${argumentsStr.length}`;
  }

  /**
   * 获取或解析工具调用参数
   * @param {string} toolName - 工具名称
   * @param {string} argumentsStr - 参数 JSON 字符串
   * @returns {object|null} 解析后的参数对象
   */
  parseOrGet(toolName, argumentsStr) {
    if (!this.enabled) {
      try {
        return JSON.parse(argumentsStr);
      } catch (err) {
        return null;
      }
    }

    const key = this._generateKey(toolName, argumentsStr);

    if (this.cache.has(key)) {
      this.stats.hits++;
      const cached = this.cache.get(key);
      // 返回深拷贝，避免修改缓存
      try {
        return structuredClone(cached);
      } catch {
        // 如果 structuredClone 失败，使用 JSON 方法
        return JSON.parse(JSON.stringify(cached));
      }
    }

    this.stats.misses++;
    try {
      const parsed = JSON.parse(argumentsStr);
      this.cache.set(key, parsed);
      return JSON.parse(JSON.stringify(parsed)); // 返回深拷贝
    } catch (err) {
      return null;
    }
  }

  /**
   * 清除缓存
   */
  clear() {
    this.cache.clear();
    this.stats = { hits: 0, misses: 0 };
  }

  /**
   * 获取缓存统计信息
   */
  getStats() {
    return {
      ...this.stats,
      hitRate: this.stats.hits + this.stats.misses > 0
        ? this.stats.hits / (this.stats.hits + this.stats.misses)
        : 0,
      cacheSize: this.cache.size
    };
  }
}

/**
 * 高性能深拷贝函数
 * 根据对象类型选择最优的拷贝策略
 *
 * @param {any} value - 要拷贝的值
 * @returns {any} 拷贝后的值
 */
function deepClone(value) {
  // null 或 undefined
  if (value === null || value === undefined) {
    return value;
  }

  // 基本类型直接返回
  if (typeof value !== 'object') {
    return value;
  }

  // 使用结构化克隆（推荐方式，性能好且支持更多类型）
  try {
    return structuredClone(value);
  } catch (err) {
    // 如果结构化克隆失败，回退到 JSON 方法
    try {
      return JSON.parse(JSON.stringify(value));
    } catch {
      // 如果 JSON 方法也失败，返回原值
      return value;
    }
  }
}

/**
 * 优化的消息格式化器
 * 缓存常用消息格式的序列化结果
 */
class MessageFormatterCache {
  constructor(options = {}) {
    this.maxSize = options.maxSize ?? 100;
    this.cache = new LRUCache(this.maxSize);
    this.enabled = options.enabled ?? true;
  }

  /**
   * 格式化消息 payload（带缓存）
   * @param {object} payload - 消息 payload
   * @returns {string} 格式化后的文本
   */
  formatPayload(payload) {
    if (!this.enabled || !payload) {
      return this._formatPayloadImpl(payload);
    }

    const key = this._generatePayloadKey(payload);
    if (key && this.cache.has(key)) {
      return this.cache.get(key);
    }

    const result = this._formatPayloadImpl(payload);
    if (key) {
      this.cache.set(key, result);
    }

    return result;
  }

  /**
   * 生成 payload 缓存键
   * @private
   */
  _generatePayloadKey(payload) {
    if (!payload || typeof payload !== 'object') {
      return null;
    }
    if (payload.kind === 'error') return null;

    // 只缓存纯文本消息
    if (payload.text && typeof payload.text === 'string' && !payload.attachments) {
      return `text:${payload.text.length}`;
    }

    return null;
  }

  /**
   * 实际的格式化实现
   * @private
   */
  _formatPayloadImpl(payload) {
    if (!payload) {
      return '';
    }
    if (payload.kind === 'error') return JSON.stringify(payload);

    const text = payload.text ?? payload.content ?? null;

    if (text !== null && text !== undefined) {
      return typeof text === 'string' ? text : JSON.stringify(text);
    }

    return JSON.stringify(payload);
  }

  /**
   * 清除缓存
   */
  clear() {
    this.cache.clear();
  }
}

/**
 * 全局序列化优化器实例
 */
const globalOptimizer = {
  serialization: new SerializationCache(),
  toolArguments: new ToolArgumentCache(),
  messages: new MessageFormatterCache(),

  /**
   * 获取所有统计信息
   */
  getStats() {
    return {
      serialization: this.serialization.getStats(),
      toolArguments: this.toolArguments.getStats(),
      messages: {
        cacheSize: this.messages.cache.size
      }
    };
  },

  /**
   * 清除所有缓存
   */
  clearAll() {
    this.serialization.clear();
    this.toolArguments.clear();
    this.messages.clear();
  },

  /**
   * 启用/禁用优化
   * @param {boolean} enabled - 是否启用
   */
  setEnabled(enabled) {
    this.serialization.enabled = enabled;
    this.toolArguments.enabled = enabled;
    this.messages.enabled = enabled;
  }
};

export {
  LRUCache,
  SerializationCache,
  ToolArgumentCache,
  MessageFormatterCache,
  deepClone,
  globalOptimizer
};
