/**
 * Context Optimizer
 *
 * 上下文优化器，负责上下文恢复、缓存管理和历史查询优化。
 * 提供高效的上下文重建和快速检索功能。
 *
 * @module conversation/context_optimizer
 */

import { CompressionEngine, CompressionStrategy, Message } from './compression_engine.js';

/**
 * 上下文缓存条目
 */
export interface ContextCacheEntry {
  /** 智能体 ID */
  agentId: string;
  /** 缓存的消息 */
  messages: Message[];
  /** 缓存时间 */
  cachedAt: number;
  /** 访问次数 */
  accessCount: number;
  /** 最后访问时间 */
  lastAccessedAt: number;
  /** 消息数量 */
  messageCount: number;
  /** 估算的 token 数量 */
  estimatedTokens: number;
}

/**
 * 上下文恢复结果
 */
export interface ContextRestoreResult {
  /** 恢复是否成功 */
  success: boolean;
  /** 恢复的消息数量 */
  messageCount: number;
  /** 恢复耗时（毫秒） */
  duration: number;
  /** 保留的关键信息 */
  retainedInfo?: string[];
  /** 错误信息 */
  error?: string;
}

/**
 * 历史查询选项
 */
export interface HistoryQueryOptions {
  /** 返回的最大消息数量 */
  limit?: number;
  /** 跳过的消息数量 */
  offset?: number;
  /** 是否包含系统消息 */
  includeSystemMessages?: boolean;
  /** 角色过滤 */
  roles?: string[];
  /** 开始日期 */
  startDate?: string;
  /** 结束日期 */
  endDate?: string;
  /** 关键词搜索 */
  keyword?: string;
  /** 排序方式 */
  sortBy?: 'timestamp' | 'relevance';
  /** 升序还是降序 */
  order?: 'asc' | 'desc';
}

/**
 * 历史查询结果
 */
export interface HistoryQueryResult {
  /** 查询是否成功 */
  success: boolean;
  /** 消息列表 */
  messages?: Message[];
  /** 总消息数量 */
  total?: number;
  /** 是否有更多消息 */
  hasMore?: boolean;
  /** 查询耗时（毫秒） */
  duration: number;
  /** 错误信息 */
  error?: string;
}

/**
 * Token 使用统计
 */
export interface TokenUsageStats {
  /** 总 token 数量 */
  totalTokens: number;
  /** 提示词 token 数量 */
  promptTokens: number;
  /** 完成词 token 数量 */
  completionTokens: number;
  /** 估算的 token 数量 */
  estimatedTokens: number;
  /** 最后更新时间 */
  updatedAt: number;
}

/**
 * 上下文统计信息
 */
export interface ContextStatistics {
  /** 总消息数量 */
  totalMessages: number;
  /** 各角色消息数量 */
  messagesByRole: Record<string, number>;
  /** 是否有工具调用 */
  hasToolCalls: boolean;
  /** 压缩次数 */
  compressionCount: number;
  /** 总压缩消息数 */
  totalCompressedMessages: number;
  /** Token 使用统计 */
  tokenUsage: TokenUsageStats;
  /** 上下文使用率 */
  usagePercent: number;
  /** 第一条消息时间 */
  firstMessageTime?: string;
  /** 最后一条消息时间 */
  lastMessageTime?: string;
}

/**
 * 上下文优化器配置
 */
export interface ContextOptimizerOptions {
  /** 缓存最大条目数 */
  maxCacheEntries?: number;
  /** 缓存过期时间（毫秒） */
  cacheExpiryMs?: number;
  /** 是否启用缓存 */
  enableCache?: boolean;
  /** 压缩引擎实例 */
  compressionEngine?: CompressionEngine;
  /** 日志记录器 */
  logger?: any;
}

/**
 * 上下文优化器类
 *
 * 负责上下文恢复、缓存管理、历史查询和 Token 管理。
 */
export class ContextOptimizer {
  private cache: Map<string, ContextCacheEntry>;
  private maxCacheEntries: number;
  private cacheExpiryMs: number;
  private enableCache: boolean;
  private compressionEngine?: CompressionEngine;
  private logger: any;
  private tokenUsageStats: Map<string, TokenUsageStats>;
  private compressionStats: Map<string, { count: number; totalMessages: number }>;

  constructor(options: ContextOptimizerOptions = {}) {
    this.cache = new Map();
    this.maxCacheEntries = options.maxCacheEntries || 100;
    this.cacheExpiryMs = options.cacheExpiryMs || 30 * 60 * 1000; // 30 分钟
    this.enableCache = options.enableCache !== false;
    this.compressionEngine = options.compressionEngine;
    this.logger = options.logger || console;
    this.tokenUsageStats = new Map();
    this.compressionStats = new Map();
  }

  /**
   * 设置压缩引擎
   */
  setCompressionEngine(engine: CompressionEngine): void {
    this.compressionEngine = engine;
  }

  /**
   * 重建上下文
   *
   * 从压缩的上下文中重建完整的对话历史。
   */
  async restoreContext(agentId: string, messages: Message[]): Promise<ContextRestoreResult> {
    const startTime = Date.now();

    try {
      this.logger.debug?.('ContextOptimizer: 开始重建上下文', {
        agentId,
        messageCount: messages.length
      });

      // 检查缓存
      if (this.enableCache) {
        const cached = this._getCachedContext(agentId);
        if (cached && cached.messageCount === messages.length) {
          this._updateCacheAccess(agentId);
          return {
            success: true,
            messageCount: cached.messages.length,
            duration: Date.now() - startTime,
            retainedInfo: this._extractRetainedInfo(cached.messages)
          };
        }
      }

      // 提取关键信息
      const retainedInfo = this._extractRetainedInfo(messages);

      // 验证上下文完整性
      const validation = this._validateContext(messages);
      if (!validation.valid) {
        this.logger.warn?.('ContextOptimizer: 上下文验证失败', {
          agentId,
          errors: validation.errors
        });
      }

      // 缓存重建的上下文
      if (this.enableCache) {
        this._cacheContext(agentId, messages);
      }

      const duration = Date.now() - startTime;

      this.logger.info?.('ContextOptimizer: 上下文重建完成', {
        agentId,
        messageCount: messages.length,
        duration: duration + 'ms',
        cached: this.enableCache
      });

      return {
        success: true,
        messageCount: messages.length,
        duration,
        retainedInfo
      };

    } catch (error) {
      this.logger.error?.('ContextOptimizer: 上下文重建失败', {
        agentId,
        error: error.message
      });

      return {
        success: false,
        messageCount: 0,
        duration: Date.now() - startTime,
        error: error.message
      };
    }
  }

  /**
   * 查询历史消息
   *
   * 支持多种过滤、排序和分页选项。
   */
  async queryHistory(agentId: string, messages: Message[], options: HistoryQueryOptions = {}): Promise<HistoryQueryResult> {
    const startTime = Date.now();

    try {
      let {
        limit = 50,
        offset = 0,
        includeSystemMessages = false,
        roles = null,
        startDate = null,
        endDate = null,
        keyword = null,
        sortBy = 'timestamp',
        order = 'desc'
      } = options;

      // 限制最大返回数量
      limit = Math.min(limit, 200);

      let filtered = [...messages];

      // 过滤系统消息
      if (!includeSystemMessages) {
        filtered = filtered.filter(msg => msg.role !== 'system');
      }

      // 角色过滤
      if (roles && Array.isArray(roles) && roles.length > 0) {
        filtered = filtered.filter(msg => roles.includes(msg.role));
      }

      // 时间范围过滤
      if (startDate || endDate) {
        filtered = filtered.filter(msg => {
          if (!msg.timestamp) return true;

          const msgTime = new Date(msg.timestamp).getTime();
          const startTime = startDate ? new Date(startDate).getTime() : 0;
          const endTime = endDate ? new Date(endDate).getTime() : Infinity;

          return msgTime >= startTime && msgTime <= endTime;
        });
      }

      // 关键词搜索
      if (keyword) {
        const keywordLower = keyword.toLowerCase();
        filtered = filtered.filter(msg =>
          msg.content?.toLowerCase().includes(keywordLower)
        );
      }

      // 排序
      if (sortBy === 'timestamp') {
        filtered.sort((a, b) => {
          const timeA = a.timestamp ? new Date(a.timestamp).getTime() : 0;
          const timeB = b.timestamp ? new Date(b.timestamp).getTime() : 0;
          return order === 'asc' ? timeA - timeB : timeB - timeA;
        });
      } else if (sortBy === 'relevance' && keyword) {
        // 简单的相关性排序：关键词出现次数
        const keywordLower = keyword.toLowerCase();
        filtered.sort((a, b) => {
          const countA = (a.content?.match(new RegExp(keywordLower, 'gi')) || []).length;
          const countB = (b.content?.match(new RegExp(keywordLower, 'gi')) || []).length;
          return order === 'asc' ? countA - countB : countB - countA;
        });
      }

      const total = filtered.length;

      // 分页
      const paginated = filtered.slice(offset, offset + limit);

      const duration = Date.now() - startTime;

      this.logger.debug?.('ContextOptimizer: 历史查询完成', {
        agentId,
        total,
        returned: paginated.length,
        duration: duration + 'ms'
      });

      return {
        success: true,
        messages: paginated,
        total,
        hasMore: (offset + paginated.length) < total,
        duration
      };

    } catch (error) {
      this.logger.error?.('ContextOptimizer: 历史查询失败', {
        agentId,
        error: error.message
      });

      return {
        success: false,
        duration: Date.now() - startTime,
        error: error.message
      };
    }
  }

  /**
   * 精确计算 Token 使用量
   */
  async calculateTokens(agentId: string, messages: Message[]): Promise<number> {
    let totalTokens = 0;

    for (const msg of messages) {
      // 如果消息中已有 token 统计，使用它
      if (typeof msg.promptTokens === 'number') {
        totalTokens += msg.promptTokens;
        continue;
      }

      // 否则估算 token 数量
      const content = msg.content || '';
      const toolCalls = msg.tool_calls || [];

      // 内容 token（粗略估算）
      const contentTokens = Math.ceil(content.length / 3);

      // 结构开销
      const structureTokens = 20;

      // 工具调用开销
      const toolCallTokens = toolCalls.length * 50;

      totalTokens += contentTokens + structureTokens + toolCallTokens;
    }

    // 更新统计
    this.tokenUsageStats.set(agentId, {
      totalTokens,
      promptTokens: totalTokens,
      completionTokens: 0,
      estimatedTokens: totalTokens,
      updatedAt: Date.now()
    });

    return totalTokens;
  }

  /**
   * 预估 Token 使用量
   */
  async estimateTokens(messages: Message[]): Promise<number> {
    return this.calculateTokens('temp', messages);
  }

  /**
   * 获取上下文统计信息
   */
  getStatistics(agentId: string, messages: Message[]): ContextStatistics {
    const stats: ContextStatistics = {
      totalMessages: messages.length,
      messagesByRole: {},
      hasToolCalls: false,
      compressionCount: this.compressionStats.get(agentId)?.count || 0,
      totalCompressedMessages: this.compressionStats.get(agentId)?.totalMessages || 0,
      tokenUsage: this.tokenUsageStats.get(agentId) || {
        totalTokens: 0,
        promptTokens: 0,
        completionTokens: 0,
        estimatedTokens: 0,
        updatedAt: 0
      },
      usagePercent: 0
    };

    // 统计各角色消息数量
    for (const msg of messages) {
      stats.messagesByRole[msg.role] = (stats.messagesByRole[msg.role] || 0) + 1;

      // 检查工具调用
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        stats.hasToolCalls = true;
      }

      // 记录时间范围
      if (msg.timestamp) {
        const msgTime = new Date(msg.timestamp);
        if (!stats.firstMessageTime || msgTime < new Date(stats.firstMessageTime)) {
          stats.firstMessageTime = msg.timestamp;
        }
        if (!stats.lastMessageTime || msgTime > new Date(stats.lastMessageTime)) {
          stats.lastMessageTime = msg.timestamp;
        }
      }
    }

    // 计算使用率
    const maxTokens = 128000;
    const usedTokens = stats.tokenUsage.estimatedTokens || stats.tokenUsage.promptTokens;
    stats.usagePercent = usedTokens / maxTokens;

    return stats;
  }

  /**
   * 记录压缩操作
   */
  recordCompression(agentId: string, compressedMessages: number): void {
    const current = this.compressionStats.get(agentId) || { count: 0, totalMessages: 0 };
    current.count++;
    current.totalMessages += compressedMessages;
    this.compressionStats.set(agentId, current);
  }

  /**
   * 清除缓存
   */
  clearCache(agentId?: string): void {
    if (agentId) {
      this.cache.delete(agentId);
      this.logger.debug?.('ContextOptimizer: 清除智能体缓存', { agentId });
    } else {
      this.cache.clear();
      this.logger.debug?.('ContextOptimizer: 清除所有缓存');
    }
  }

  /**
   * 清理过期缓存
   */
  cleanupExpiredCache(): number {
    const now = Date.now();
    let cleaned = 0;

    for (const [agentId, entry] of this.cache.entries()) {
      if (now - entry.cachedAt > this.cacheExpiryMs) {
        this.cache.delete(agentId);
        cleaned++;
      }
    }

    if (cleaned > 0) {
      this.logger.debug?.('ContextOptimizer: 清理过期缓存', { cleaned });
    }

    return cleaned;
  }

  /**
   * 获取缓存统计
   */
  getCacheStats(): {
    totalEntries: number;
    totalMessages: number;
    totalAccessCount: number;
    hitRate: number;
  } {
    let totalMessages = 0;
    let totalAccessCount = 0;

    for (const entry of this.cache.values()) {
      totalMessages += entry.messageCount;
      totalAccessCount += entry.accessCount;
    }

    return {
      totalEntries: this.cache.size,
      totalMessages,
      totalAccessCount,
      hitRate: this.cache.size > 0 ? totalAccessCount / this.cache.size : 0
    };
  }

  /**
   * 提取保留的关键信息
   */
  private _extractRetainedInfo(messages: Message[]): string[] {
    const info: string[] = [];

    for (const msg of messages) {
      // 提取任务信息
      const taskMatches = msg.content?.match(/任务[：:]\s*([^\n]+)/gi);
      if (taskMatches) {
        info.push(...taskMatches);
      }

      // 提取决策信息
      const decisionMatches = msg.content?.match(/决定[：:]\s*([^\n]+)/gi);
      if (decisionMatches) {
        info.push(...decisionMatches);
      }

      // 提取压缩摘要
      if (msg.isCompressed && msg.content) {
        info.push(`[压缩摘要] ${msg.content.substring(0, 100)}...`);
      }
    }

    return info;
  }

  /**
   * 验证上下文完整性
   */
  private _validateContext(messages: Message[]): { valid: boolean; errors: string[] } {
    const errors: string[] = [];

    // 检查是否有系统提示词
    const hasSystemPrompt = messages.some(m => m.role === 'system');
    if (!hasSystemPrompt) {
      errors.push('缺少系统提示词');
    }

    // 检查消息格式
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      if (!msg.role || typeof msg.content !== 'string') {
        errors.push(`消息 ${i} 格式无效`);
      }
    }

    // 检查工具调用的一致性
    const toolCallIds = new Set<string>();
    for (const msg of messages) {
      if (msg.tool_calls) {
        for (const call of msg.tool_calls) {
          if (call.id) {
            toolCallIds.add(call.id);
          }
        }
      }
    }

    for (const msg of messages) {
      if (msg.role === 'tool' && msg.tool_call_id) {
        if (!toolCallIds.has(msg.tool_call_id)) {
          errors.push(`发现孤立的工具响应: ${msg.tool_call_id}`);
        }
      }
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * 缓存上下文
   */
  private _cacheContext(agentId: string, messages: Message[]): void {
    // 如果缓存已满，移除最少使用的条目
    if (this.cache.size >= this.maxCacheEntries) {
      let oldestKey: string | null = null;
      let oldestAccess = Infinity;

      for (const [key, entry] of this.cache.entries()) {
        if (entry.lastAccessedAt < oldestAccess) {
          oldestAccess = entry.lastAccessedAt;
          oldestKey = key;
        }
      }

      if (oldestKey) {
        this.cache.delete(oldestKey);
        this.logger.debug?.('ContextOptimizer: 移除最旧的缓存条目', { agentId: oldestKey });
      }
    }

    // 估算 token 数量
    const estimatedTokens = messages.reduce((sum, msg) => {
      return sum + Math.ceil((msg.content?.length || 0) / 3);
    }, 0);

    // 添加新缓存
    this.cache.set(agentId, {
      agentId,
      messages: [...messages],
      cachedAt: Date.now(),
      accessCount: 0,
      lastAccessedAt: Date.now(),
      messageCount: messages.length,
      estimatedTokens
    });

    this.logger.debug?.('ContextOptimizer: 缓存上下文', {
      agentId,
      messageCount: messages.length,
      estimatedTokens
    });
  }

  /**
   * 获取缓存的上下文
   */
  private _getCachedContext(agentId: string): ContextCacheEntry | null {
    const entry = this.cache.get(agentId);

    if (!entry) {
      return null;
    }

    // 检查是否过期
    if (Date.now() - entry.cachedAt > this.cacheExpiryMs) {
      this.cache.delete(agentId);
      this.logger.debug?.('ContextOptimizer: 缓存已过期', { agentId });
      return null;
    }

    return entry;
  }

  /**
   * 更新缓存访问记录
   */
  private _updateCacheAccess(agentId: string): void {
    const entry = this.cache.get(agentId);
    if (entry) {
      entry.accessCount++;
      entry.lastAccessedAt = Date.now();
    }
  }
}
