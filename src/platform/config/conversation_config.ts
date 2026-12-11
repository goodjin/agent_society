// @ts-nocheck
/**
 * 会话配置定义
 *
 * 定义会话管理相关的配置结构和默认值。
 * 包括自动压缩、加载策略、完整性检查等配置。
 */

/**
 * 会话配置的默认值
 *
 * @type {ConversationConfig}
 */
export const DEFAULT_CONVERSATION_CONFIG = {
  // ========== 自动压缩配置 ==========
  autoCompression: {
    // 是否启用自动压缩功能
    enabled: true,

    // 触发自动压缩的上下文使用率阈值（0-1之间）
    threshold: 0.8,

    // 压缩时保留的最近消息数量
    keepRecentCount: 10,

    // 摘要的最大token数量
    summaryMaxTokens: 1000,

    // 摘要生成使用的模型名称（必须配置）
    summaryModel: null,

    // 摘要生成的超时时间（毫秒）
    summaryTimeout: 30000
  },

  // ========== 加载配置 ==========
  load: {
    // 最大加载消息数量
    maxMessages: 100,

    // Token 加载阈值（与 autoCompression.threshold 配合使用）
    tokenThreshold: 0.5,

    // 是否保留系统提示词
    keepSystemPrompt: true,

    // 安全余量：加载时不超过压缩阈值的百分比
    // 例如：压缩阈值 80% * 安全余量 90% = 加载时最多加载到 72%
    safetyMargin: 0.9,

    // 优先使用持久化的 token 统计（如果存在）
    preferPersistedTokens: true,

    // 是否输出估算统计信息（用于调试）
    logEstimationStats: false
  },

  // ========== 持久化配置 ==========
  persist: {
    // 持久化时最多保存的消息数量（0 表示不限制）
    maxMessages: 200,

    // 是否始终保留系统提示词
    keepSystemPrompt: true,

    // 是否始终保留摘要消息（isCompressed: true 的消息）
    keepSummaries: true,

    // 是否压缩存储（使用 gzip）
    compress: false,

    // 压缩级别（1-9，越高压缩率越高但速度越慢）
    compressLevel: 6
  },

  // ========== 完整性检查配置 ==========
  integrityCheck: {
    // 是否自动修复问题
    autoRepair: true,

    // 是否在发现问题时抛出异常
    strictMode: false
  },

  // ========== 提示词模板 ==========
  prompts: {
    // 上下文状态提示模板
    contextStatus: '【上下文状态】已使用 {{USED_TOKENS}}/{{MAX_TOKENS}} tokens ({{USAGE_PERCENT}}%)',

    // 超过硬性限制的警告模板
    contextExceeded: '⚠️ 严重警告：上下文已超过硬性限制({{HARD_LIMIT_THRESHOLD}}%)！必须立即采取行动：\n  1. 调用 compress_context 压缩历史\n  2. 或向上级请求拆分业务\n  3. 或创建子角色分担工作\n  继续请求将导致调用失败！',

    // 接近硬性限制的警告模板
    contextCritical: '⚠️ 警告：上下文接近硬性限制({{CRITICAL_THRESHOLD}}%)，建议立即：\n  1. 调用 compress_context 压缩历史\n  2. 考虑拆分角色或请求上级拆分业务。',

    // 使用率较高的提示模板
    contextWarning: '提示：上下文使用率较高({{WARNING_THRESHOLD}}%)，请注意管理上下文长度。'
  }
};

/**
 * 上下文限制配置的默认值
 *
 * @type {ContextLimitConfig}
 */
export const DEFAULT_CONTEXT_LIMIT_CONFIG = {
  // 最大 token 数量
  maxTokens: 128000,

  // 警告阈值（0-1之间）
  warningThreshold: 0.6,

  // 严重警告阈值（0-1之间）
  criticalThreshold: 0.8,

  // 硬性限制阈值（0-1之间）
  hardLimitThreshold: 0.95
};

/**
 * 会话配置类型定义（JSDoc）
 *
 * @typedef {Object} ConversationConfig
 * @property {AutoCompressionConfig} autoCompression - 自动压缩配置
 * @property {ConversationLoadConfig} load - 加载配置
 * @property {ConversationPersistConfig} persist - 持久化配置
 * @property {IntegrityCheckConfig} integrityCheck - 完整性检查配置
 * @property {PromptTemplatesConfig} prompts - 提示词模板配置
 */

/**
 * 自动压缩配置类型定义
 *
 * @typedef {Object} AutoCompressionConfig
 * @property {boolean} enabled - 是否启用自动压缩
 * @property {number} threshold - 触发阈值（0-1）
 * @property {number} keepRecentCount - 保留最近消息数量
 * @property {number} summaryMaxTokens - 摘要最大token数
 * @property {string|null} summaryModel - 摘要生成模型（必需配置）
 * @property {number} summaryTimeout - 摘要生成超时时间（毫秒）
 */

/**
 * 会话加载配置类型定义
 *
 * @typedef {Object} ConversationLoadConfig
 * @property {number} maxMessages - 最大加载消息数量
 * @property {number} tokenThreshold - Token 加载阈值（0-1）
 * @property {boolean} keepSystemPrompt - 是否保留系统提示词
 * @property {number} safetyMargin - 安全余量（0-1）
 * @property {boolean} preferPersistedTokens - 优先使用持久化的 token 统计
 * @property {boolean} logEstimationStats - 是否输出估算统计信息
 */

/**
 * 会话持久化配置类型定义
 *
 * @typedef {Object} ConversationPersistConfig
 * @property {number} maxMessages - 持久化时最多保存的消息数量（0 表示不限制）
 * @property {boolean} keepSystemPrompt - 是否始终保留系统提示词
 * @property {boolean} keepSummaries - 是否始终保留摘要消息（isCompressed: true）
 * @property {boolean} compress - 是否使用 gzip 压缩存储
 * @property {number} compressLevel - 压缩级别（1-9）
 */

/**
 * 完整性检查配置类型定义
 *
 * @typedef {Object} IntegrityCheckConfig
 * @property {boolean} autoRepair - 是否自动修复问题
 * @property {boolean} strictMode - 是否在发现问题时抛出异常
 */

/**
 * 提示词模板配置类型定义
 *
 * @typedef {Object} PromptTemplatesConfig
 * @property {string} contextStatus - 上下文状态提示模板
 * @property {string} contextExceeded - 超过硬性限制的警告模板
 * @property {string} contextCritical - 接近硬性限制的警告模板
 * @property {string} contextWarning - 使用率较高的提示模板
 */

/**
 * 上下文限制配置类型定义
 *
 * @typedef {Object} ContextLimitConfig
 * @property {number} maxTokens - 最大 token 数量
 * @property {number} warningThreshold - 警告阈值（0-1）
 * @property {number} criticalThreshold - 严重警告阈值（0-1）
 * @property {number} hardLimitThreshold - 硬性限制阈值（0-1）
 */

/**
 * 验证会话配置的有效性
 *
 * @param {any} config - 待验证的配置对象
 * @returns {{valid: boolean, errors: string[]}} 验证结果
 */
export function validateConversationConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object') {
    errors.push('配置必须是一个对象');
    return { valid: false, errors };
  }

  // 验证 autoCompression
  if (config.autoCompression !== undefined) {
    const autoCompressionErrors = validateAutoCompressionConfig(config.autoCompression);
    if (!autoCompressionErrors.valid) {
      errors.push(...autoCompressionErrors.errors.map(e => `autoCompression.${e}`));
    }
  }

  // 验证 load
  if (config.load !== undefined) {
    const loadErrors = validateLoadConfig(config.load);
    if (!loadErrors.valid) {
      errors.push(...loadErrors.errors.map(e => `load.${e}`));
    }
  }

  // 验证 persist
  if (config.persist !== undefined) {
    const persistErrors = validatePersistConfig(config.persist);
    if (!persistErrors.valid) {
      errors.push(...persistErrors.errors.map(e => `persist.${e}`));
    }
  }

  // 验证 integrityCheck
  if (config.integrityCheck !== undefined) {
    const integrityErrors = validateIntegrityCheckConfig(config.integrityCheck);
    if (!integrityErrors.valid) {
      errors.push(...integrityErrors.errors.map(e => `integrityCheck.${e}`));
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * 验证自动压缩配置的有效性
 *
 * @param {any} config - 待验证的配置对象
 * @returns {{valid: boolean, errors: string[]}} 验证结果
 */
export function validateAutoCompressionConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object') {
    errors.push('配置必须是一个对象');
    return { valid: false, errors };
  }

  // 验证 enabled
  if (config.enabled !== undefined && typeof config.enabled !== 'boolean') {
    errors.push('enabled 必须是布尔值');
  }

  // 验证 threshold
  if (config.threshold !== undefined) {
    if (typeof config.threshold !== 'number' || config.threshold < 0 || config.threshold > 1) {
      errors.push('threshold 必须是 0-1 之间的数字');
    }
  }

  // 验证 keepRecentCount
  if (config.keepRecentCount !== undefined) {
    if (typeof config.keepRecentCount !== 'number' || config.keepRecentCount < 1 || !Number.isInteger(config.keepRecentCount)) {
      errors.push('keepRecentCount 必须是大于0的整数');
    }
  }

  // 验证 summaryMaxTokens
  if (config.summaryMaxTokens !== undefined) {
    if (typeof config.summaryMaxTokens !== 'number' || config.summaryMaxTokens < 100 || !Number.isInteger(config.summaryMaxTokens)) {
      errors.push('summaryMaxTokens 必须是大于等于100的整数');
    }
  }

  // 验证 summaryModel（可以为null，但如果不为null则必须是字符串）
  if (config.summaryModel !== undefined && config.summaryModel !== null && typeof config.summaryModel !== 'string') {
    errors.push('summaryModel 必须是字符串或null');
  }

  // 验证 summaryTimeout
  if (config.summaryTimeout !== undefined) {
    if (typeof config.summaryTimeout !== 'number' || config.summaryTimeout < 1000 || !Number.isInteger(config.summaryTimeout)) {
      errors.push('summaryTimeout 必须是大于等于1000的整数（毫秒）');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * 验证加载配置的有效性
 *
 * @param {any} config - 待验证的配置对象
 * @returns {{valid: boolean, errors: string[]}} 验证结果
 */
export function validateLoadConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object') {
    errors.push('配置必须是一个对象');
    return { valid: false, errors };
  }

  // 验证 maxMessages
  if (config.maxMessages !== undefined) {
    if (typeof config.maxMessages !== 'number' || config.maxMessages < 1 || !Number.isInteger(config.maxMessages)) {
      errors.push('maxMessages 必须是大于0的整数');
    }
  }

  // 验证 tokenThreshold
  if (config.tokenThreshold !== undefined) {
    if (typeof config.tokenThreshold !== 'number' || config.tokenThreshold < 0 || config.tokenThreshold > 1) {
      errors.push('tokenThreshold 必须是 0-1 之间的数字');
    }
  }

  // 验证 keepSystemPrompt
  if (config.keepSystemPrompt !== undefined && typeof config.keepSystemPrompt !== 'boolean') {
    errors.push('keepSystemPrompt 必须是布尔值');
  }

  // 验证 safetyMargin
  if (config.safetyMargin !== undefined) {
    if (typeof config.safetyMargin !== 'number' || config.safetyMargin < 0 || config.safetyMargin > 1) {
      errors.push('safetyMargin 必须是 0-1 之间的数字');
    }
  }

  // 验证 preferPersistedTokens
  if (config.preferPersistedTokens !== undefined && typeof config.preferPersistedTokens !== 'boolean') {
    errors.push('preferPersistedTokens 必须是布尔值');
  }

  // 验证 logEstimationStats
  if (config.logEstimationStats !== undefined && typeof config.logEstimationStats !== 'boolean') {
    errors.push('logEstimationStats 必须是布尔值');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * 验证持久化配置的有效性
 *
 * @param {any} config - 待验证的配置对象
 * @returns {{valid: boolean, errors: string[]}} 验证结果
 */
export function validatePersistConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object') {
    errors.push('配置必须是一个对象');
    return { valid: false, errors };
  }

  // 验证 maxMessages
  if (config.maxMessages !== undefined) {
    if (typeof config.maxMessages !== 'number' || config.maxMessages < 0 || !Number.isInteger(config.maxMessages)) {
      errors.push('maxMessages 必须是大于等于0的整数');
    }
  }

  // 验证 keepSystemPrompt
  if (config.keepSystemPrompt !== undefined && typeof config.keepSystemPrompt !== 'boolean') {
    errors.push('keepSystemPrompt 必须是布尔值');
  }

  // 验证 keepSummaries
  if (config.keepSummaries !== undefined && typeof config.keepSummaries !== 'boolean') {
    errors.push('keepSummaries 必须是布尔值');
  }

  // 验证 compress
  if (config.compress !== undefined && typeof config.compress !== 'boolean') {
    errors.push('compress 必须是布尔值');
  }

  // 验证 compressLevel
  if (config.compressLevel !== undefined) {
    if (typeof config.compressLevel !== 'number' || config.compressLevel < 1 || config.compressLevel > 9 || !Number.isInteger(config.compressLevel)) {
      errors.push('compressLevel 必须是 1-9 之间的整数');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * 验证完整性检查配置的有效性
 *
 * @param {any} config - 待验证的配置对象
 * @returns {{valid: boolean, errors: string[]}} 验证结果
 */
export function validateIntegrityCheckConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object') {
    errors.push('配置必须是一个对象');
    return { valid: false, errors };
  }

  // 验证 autoRepair
  if (config.autoRepair !== undefined && typeof config.autoRepair !== 'boolean') {
    errors.push('autoRepair 必须是布尔值');
  }

  // 验证 strictMode
  if (config.strictMode !== undefined && typeof config.strictMode !== 'boolean') {
    errors.push('strictMode 必须是布尔值');
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * 验证上下文限制配置的有效性
 *
 * @param {any} config - 待验证的配置对象
 * @returns {{valid: boolean, errors: string[]}} 验证结果
 */
export function validateContextLimitConfig(config) {
  const errors = [];

  if (!config || typeof config !== 'object') {
    errors.push('配置必须是一个对象');
    return { valid: false, errors };
  }

  // 验证 maxTokens
  if (config.maxTokens !== undefined) {
    if (typeof config.maxTokens !== 'number' || config.maxTokens < 1 || !Number.isInteger(config.maxTokens)) {
      errors.push('maxTokens 必须是大于0的整数');
    }
  }

  // 验证 warningThreshold
  if (config.warningThreshold !== undefined) {
    if (typeof config.warningThreshold !== 'number' || config.warningThreshold < 0 || config.warningThreshold > 1) {
      errors.push('warningThreshold 必须是 0-1 之间的数字');
    }
  }

  // 验证 criticalThreshold
  if (config.criticalThreshold !== undefined) {
    if (typeof config.criticalThreshold !== 'number' || config.criticalThreshold < 0 || config.criticalThreshold > 1) {
      errors.push('criticalThreshold 必须是 0-1 之间的数字');
    }
  }

  // 验证 hardLimitThreshold
  if (config.hardLimitThreshold !== undefined) {
    if (typeof config.hardLimitThreshold !== 'number' || config.hardLimitThreshold < 0 || config.hardLimitThreshold > 1) {
      errors.push('hardLimitThreshold 必须是 0-1 之间的数字');
    }
  }

  // 验证阈值关系
  if (config.warningThreshold !== undefined && config.criticalThreshold !== undefined) {
    if (config.warningThreshold >= config.criticalThreshold) {
      errors.push('warningThreshold 应该小于 criticalThreshold');
    }
  }

  if (config.criticalThreshold !== undefined && config.hardLimitThreshold !== undefined) {
    if (config.criticalThreshold >= config.hardLimitThreshold) {
      errors.push('criticalThreshold 应该小于 hardLimitThreshold');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * 深度合并两个对象
 *
 * @param {object} target - 目标对象
 * @param {object} source - 源对象（覆盖目标）
 * @returns {object} 合并后的对象
 */
function deepMerge(target, source) {
  const result = { ...target };

  for (const key in source) {
    if (source.hasOwnProperty(key)) {
      if (
        source[key] &&
        typeof source[key] === 'object' &&
        !Array.isArray(source[key]) &&
        target[key] &&
        typeof target[key] === 'object' &&
        !Array.isArray(target[key])
      ) {
        // 递归合并对象
        result[key] = deepMerge(target[key], source[key]);
      } else {
        // 直接覆盖（包括数组、null、基本类型）
        result[key] = source[key];
      }
    }
  }

  return result;
}

/**
 * 合并用户配置和默认配置（会话配置）
 *
 * @param {Partial<ConversationConfig>} userConfig - 用户提供的配置
 * @returns {ConversationConfig} 合并后的完整配置
 */
export function mergeConversationConfig(userConfig = {}) {
  return deepMerge(DEFAULT_CONVERSATION_CONFIG, userConfig);
}

/**
 * 合并用户配置和默认配置（上下文限制配置）
 *
 * @param {Partial<ContextLimitConfig>} userConfig - 用户提供的配置
 * @returns {ContextLimitConfig} 合并后的完整配置
 */
export function mergeContextLimitConfig(userConfig = {}) {
  return deepMerge(DEFAULT_CONTEXT_LIMIT_CONFIG, userConfig);
}

/**
 * 从配置服务中提取会话配置
 *
 * @param {object} configService - 配置服务对象（需要实现 get 方法）
 * @returns {ConversationConfig} 合并后的完整会话配置
 */
export function extractConversationConfig(configService) {
  if (!configService || typeof configService.get !== 'function') {
    return mergeConversationConfig({});
  }

  try {
    const userConfig = configService.get('conversation') || {};
    return mergeConversationConfig(userConfig);
  } catch (error) {
    // 如果读取失败，返回默认配置
    return mergeConversationConfig({});
  }
}

/**
 * 从配置服务中提取上下文限制配置
 *
 * @param {object} configService - 配置服务对象（需要实现 get 方法）
 * @returns {ContextLimitConfig} 合并后的完整上下文限制配置
 */
export function extractContextLimitConfig(configService) {
  if (!configService || typeof configService.get !== 'function') {
    return mergeContextLimitConfig({});
  }

  try {
    const userConfig = configService.get('contextLimit') || {};
    return mergeContextLimitConfig(userConfig);
  } catch (error) {
    // 如果读取失败，返回默认配置
    return mergeContextLimitConfig({});
  }
}
