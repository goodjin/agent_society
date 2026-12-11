/**
 * Compression Engine
 *
 * 高级压缩引擎，提供多种压缩算法和智能策略选择。
 * 支持 LLM 压缩、关键信息提取、摘要生成等多种压缩方式。
 *
 * @module conversation/compression_engine
 */

import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * 压缩算法类型
 */
export type CompressionAlgorithm = 'llm' | 'extractive' | 'abstractive' | 'hybrid';

/**
 * 压缩策略配置
 */
export interface CompressionStrategy {
  /** 压缩算法类型 */
  algorithm: CompressionAlgorithm;
  /** Token 阈值，超过此值触发压缩 */
  threshold: number;
  /** 保留策略 */
  retain: {
    /** 是否保留系统提示词 */
    systemPrompt: boolean;
    /** 保留最近的消息数量 */
    recentMessages: number;
    /** 需要保留的关键信息类型 */
    keyInformation: string[];
  };
  /** 压缩目标 */
  target: {
    /** 目标压缩率（0-1） */
    compressionRatio: number;
    /** 最大摘要长度 */
    maxSummaryLength: number;
    /** 摘要生成模型 */
    summaryModel?: string;
  };
  /** 增量压缩配置 */
  incremental: {
    /** 是否启用增量压缩 */
    enabled: boolean;
    /** 增量压缩批次大小 */
    batchSize: number;
  };
}

/**
 * 压缩结果
 */
export interface CompressionResult {
  /** 压缩是否成功 */
  success: boolean;
  /** 压缩前的消息数量 */
  originalCount: number;
  /** 压缩后的消息数量 */
  newCount: number;
  /** 压缩率 */
  compressionRatio: number;
  /** 压缩摘要 */
  summary?: string;
  /** 使用的算法 */
  algorithm: CompressionAlgorithm;
  /** 压缩耗时（毫秒） */
  duration: number;
  /** 错误信息 */
  error?: string;
}

/**
 * 关键信息提取结果
 */
export interface KeyInformationExtraction {
  /** 提取的关键信息 */
  information: Map<string, any>;
  /** 提取的消息索引 */
  messageIndices: number[];
  /** 置信度分数 */
  confidence: number;
}

/**
 * 消息类型
 */
export interface Message {
  role: string;
  content: string;
  timestamp?: string;
  tool_calls?: any[];
  tool_call_id?: string;
  isCompressed?: boolean;
  compressedAt?: string;
  [key: string]: any;
}

/**
 * LLM 服务接口
 */
export interface LLMService {
  chat(params: { messages: { role: string; content: string }[]; max_tokens?: number }): Promise<{
    choices?: Array<{ message?: { content?: string } }>;
  }>;
}

/**
 * 压缩引擎配置
 */
export interface CompressionEngineOptions {
  /** 默认压缩策略 */
  defaultStrategy?: Partial<CompressionStrategy>;
  /** LLM 服务（用于 LLM 压缩） */
  llmService?: LLMService;
  /** 日志记录器 */
  logger?: any;
  /** 自定义关键信息提取器 */
  customExtractors?: Map<string, (messages: Message[]) => KeyInformationExtraction>;
}

/**
 * 压缩引擎类
 *
 * 负责执行智能体的上下文压缩，支持多种压缩算法和智能策略选择。
 */
export class CompressionEngine {
  private llmService?: LLMService;
  private logger: any;
  private customExtractors: Map<string, (messages: Message[]) => KeyInformationExtraction>;
  private defaultStrategy: CompressionStrategy;

  constructor(options: CompressionEngineOptions = {}) {
    this.llmService = options.llmService;
    this.logger = options.logger || console;
    this.customExtractors = options.customExtractors || new Map();

    // 设置默认策略
    this.defaultStrategy = {
      algorithm: 'hybrid',
      threshold: 0.8,
      retain: {
        systemPrompt: true,
        recentMessages: 10,
        keyInformation: ['tasks', 'decisions', 'context', 'entities']
      },
      target: {
        compressionRatio: 0.5,
        maxSummaryLength: 5000
      },
      incremental: {
        enabled: true,
        batchSize: 20
      },
      ...options.defaultStrategy
    };
  }

  /**
   * 设置 LLM 服务
   */
  setLLMService(service: LLMService): void {
    this.llmService = service;
  }

  /**
   * 添加自定义关键信息提取器
   */
  addExtractor(name: string, extractor: (messages: Message[]) => KeyInformationExtraction): void {
    this.customExtractors.set(name, extractor);
  }

  /**
   * 智能选择压缩策略
   *
   * 根据上下文特征选择最合适的压缩算法和策略。
   */
  selectStrategy(messages: Message[], contextUsage: number): CompressionStrategy {
    const messageCount = messages.length;
    const avgMessageLength = this._calculateAverageMessageLength(messages);
    const hasToolCalls = messages.some(m => m.tool_calls && m.tool_calls.length > 0);

    let algorithm: CompressionAlgorithm = 'hybrid';
    let compressionRatio = 0.5;
    let keepRecentCount = 10;

    // 根据上下文特征选择算法
    if (messageCount < 20) {
      // 消息较少，使用摘要生成
      algorithm = 'abstractive';
      compressionRatio = 0.6;
      keepRecentCount = 5;
    } else if (messageCount < 50) {
      // 中等数量，使用混合策略
      algorithm = 'hybrid';
      compressionRatio = 0.5;
      keepRecentCount = 10;
    } else {
      // 消息很多，使用关键信息提取
      algorithm = 'extractive';
      compressionRatio = 0.4;
      keepRecentCount = 15;
    }

    // 如果有大量工具调用，使用 LLM 压缩
    if (hasToolCalls && this.llmService) {
      algorithm = 'llm';
      compressionRatio = 0.5;
    }

    // 根据使用率调整
    if (contextUsage > 0.9) {
      compressionRatio = 0.3; // 更激进的压缩
      keepRecentCount = 5;
    } else if (contextUsage < 0.7) {
      compressionRatio = 0.6; // 较温和的压缩
      keepRecentCount = 15;
    }

    this.logger.debug?.('CompressionEngine: 选择压缩策略', {
      algorithm,
      compressionRatio,
      keepRecentCount,
      messageCount,
      contextUsage: (contextUsage * 100).toFixed(1) + '%'
    });

    return {
      ...this.defaultStrategy,
      algorithm,
      retain: {
        ...this.defaultStrategy.retain,
        recentMessages: keepRecentCount
      },
      target: {
        ...this.defaultStrategy.target,
        compressionRatio
      }
    };
  }

  /**
   * 执行压缩
   *
   * 根据策略执行相应的压缩算法。
   */
  async compress(messages: Message[], strategy?: Partial<CompressionStrategy>): Promise<CompressionResult> {
    const startTime = Date.now();
    const originalCount = messages.length;

    try {
      // 如果消息数量不足，无需压缩
      if (messages.length <= 2) {
        return {
          success: true,
          originalCount,
          newCount: originalCount,
          compressionRatio: 0,
          algorithm: 'extractive',
          duration: Date.now() - startTime
        };
      }

      // 计算上下文使用率
      const contextUsage = this._estimateContextUsage(messages);

      // 选择或使用提供的策略
      const selectedStrategy = strategy
        ? { ...this.defaultStrategy, ...strategy }
        : this.selectStrategy(messages, contextUsage);

      // 如果提供了策略，强制使用它（不检查阈值）
      const shouldCompress = strategy ? true : contextUsage >= selectedStrategy.threshold;

      if (!shouldCompress) {
        return {
          success: true,
          originalCount,
          newCount: originalCount,
          compressionRatio: 0,
          algorithm: selectedStrategy.algorithm,
          duration: Date.now() - startTime
        };
      }

      // 根据算法执行压缩
      let result: CompressionResult;

      switch (selectedStrategy.algorithm) {
        case 'llm':
          result = await this._llmCompress(messages, selectedStrategy);
          break;
        case 'extractive':
          result = await this._extractiveCompress(messages, selectedStrategy);
          break;
        case 'abstractive':
          result = await this._abstractiveCompress(messages, selectedStrategy);
          break;
        case 'hybrid':
          result = await this._hybridCompress(messages, selectedStrategy);
          break;
        default:
          throw new Error(`未知的压缩算法: ${selectedStrategy.algorithm}`);
      }

      result.duration = Date.now() - startTime;

      this.logger.info?.('CompressionEngine: 压缩完成', {
        originalCount,
        newCount: result.newCount,
        compressionRatio: (result.compressionRatio * 100).toFixed(1) + '%',
        algorithm: result.algorithm,
        duration: result.duration + 'ms'
      });

      return result;

    } catch (error) {
      this.logger.error?.('CompressionEngine: 压缩失败', {
        error: error.message,
        messageCount: messages.length
      });

      return {
        success: false,
        originalCount,
        newCount: originalCount,
        compressionRatio: 0,
        algorithm: 'extractive',
        duration: Date.now() - startTime,
        error: error.message
      };
    }
  }

  /**
   * 增量压缩
   *
   * 对新增的消息进行增量压缩，而不是重新压缩整个上下文。
   */
  async incrementalCompress(
    messages: Message[],
    lastCompressedIndex: number,
    strategy?: Partial<CompressionStrategy>
  ): Promise<CompressionResult> {
    const startTime = Date.now();
    const originalCount = messages.length;

    try {
      // 获取自上次压缩以来的新消息
      const newMessages = messages.slice(lastCompressedIndex);

      if (newMessages.length < 5) {
        // 新消息太少，不进行增量压缩
        return {
          success: true,
          originalCount,
          newCount: originalCount,
          compressionRatio: 0,
          algorithm: 'extractive',
          duration: Date.now() - startTime
        };
      }

      this.logger.debug?.('CompressionEngine: 开始增量压缩', {
        totalMessages: originalCount,
        newMessages: newMessages.length,
        lastCompressedIndex
      });

      // 提取现有摘要
      const existingSummaries = messages
        .filter(m => m.isCompressed)
        .map(m => m.content.replace(/^\[压缩摘要\]\s*/, ''));

      // 对新消息进行压缩
      const selectedStrategy: CompressionStrategy = strategy
        ? { ...this.defaultStrategy, ...strategy }
        : this.defaultStrategy;
      const summary = await this._generateSummary(newMessages, existingSummaries, selectedStrategy);

      if (!summary) {
        return {
          success: false,
          originalCount,
          newCount: originalCount,
          compressionRatio: 0,
          algorithm: 'abstractive',
          duration: Date.now() - startTime,
          error: '摘要生成失败'
        };
      }

      // 执行增量压缩
      const compressionResult: CompressionResult = this._performIncrementalCompression(
        messages,
        lastCompressedIndex,
        summary,
        selectedStrategy
      );

      compressionResult.duration = Date.now() - startTime;

      this.logger.info?.('CompressionEngine: 增量压缩完成', {
        originalCount,
        newCount: compressionResult.newCount,
        compressedMessages: newMessages.length,
        duration: compressionResult.duration + 'ms'
      });

      return compressionResult;

    } catch (error) {
      this.logger.error?.('CompressionEngine: 增量压缩失败', {
        error: error.message
      });

      return {
        success: false,
        originalCount,
        newCount: originalCount,
        compressionRatio: 0,
        algorithm: 'extractive',
        duration: Date.now() - startTime,
        error: error.message
      };
    }
  }

  /**
   * LLM 压缩算法
   *
   * 使用 LLM 生成高质量的摘要。
   */
  private async _llmCompress(messages: Message[], strategy: CompressionStrategy): Promise<CompressionResult> {
    if (!this.llmService) {
      throw new Error('LLM 服务未配置，无法使用 LLM 压缩算法');
    }

    const summary = await this._generateSummary(messages, [], strategy);

    if (!summary) {
      throw new Error('摘要生成失败');
    }

    return this._applyCompression(messages, summary, strategy);
  }

  /**
   * 抽取式压缩算法
   *
   * 提取关键消息和关键信息，保留原始表述。
   */
  private _extractiveCompress(messages: Message[], strategy: CompressionStrategy): Promise<CompressionResult> {
    // 提取关键信息
    const keyInfo = this._extractKeyInformation(messages, strategy.retain.keyInformation);

    // 选择重要消息
    const importantMessages = this._selectImportantMessages(messages, strategy);

    // 生成压缩摘要
    const summary = this._formatKeyInformation(keyInfo, importantMessages);

    return Promise.resolve(this._applyCompression(messages, summary, strategy));
  }

  /**
   * 生成式压缩算法
   *
   * 重新表述和总结内容，生成更简洁的摘要。
   */
  private async _abstractiveCompress(messages: Message[], strategy: CompressionStrategy): Promise<CompressionResult> {
    // 使用模板或规则生成摘要
    const summary = this._templateBasedSummary(messages, strategy);

    return this._applyCompression(messages, summary, strategy);
  }

  /**
   * 混合压缩算法
   *
   * 结合多种算法的优势，先提取关键信息，再生成摘要。
   */
  private async _hybridCompress(messages: Message[], strategy: CompressionStrategy): Promise<CompressionResult> {
    // 先进行抽取式压缩，提取关键信息
    const keyInfo = this._extractKeyInformation(messages, strategy.retain.keyInformation);

    // 如果有 LLM 服务，使用 LLM 生成更好的摘要
    if (this.llmService) {
      const summary = await this._generateSummary(messages, [], strategy);
      if (summary) {
        return this._applyCompression(messages, summary, strategy);
      }
    }

    // 否则使用基于模板的摘要
    const summary = this._formatKeyInformation(keyInfo, messages.slice(-strategy.retain.recentMessages));
    return this._applyCompression(messages, summary, strategy);
  }

  /**
   * 生成摘要
   */
  private async _generateSummary(
    messages: Message[],
    existingSummaries: string[],
    strategy: CompressionStrategy
  ): Promise<string | null> {
    if (!this.llmService) {
      return null;
    }

    try {
      const prompt = this._buildSummaryPrompt(messages, existingSummaries, strategy);

      const response = await this.llmService.chat({
        messages: [{ role: 'user', content: prompt }],
        max_tokens: strategy.target.maxSummaryLength / 4 // 粗略估算 token 数
      });

      const summary = response?.choices?.[0]?.message?.content;

      if (!summary) {
        this.logger.warn?.('CompressionEngine: LLM 返回空摘要');
        return null;
      }

      // 截断过长的摘要
      if (summary.length > strategy.target.maxSummaryLength) {
        return this._truncateSummary(summary, strategy.target.maxSummaryLength);
      }

      return summary;

    } catch (error) {
      this.logger.error?.('CompressionEngine: 摘要生成失败', { error: error.message });
      return null;
    }
  }

  /**
   * 构建摘要生成提示词
   */
  private _buildSummaryPrompt(
    messages: Message[],
    existingSummaries: string[],
    strategy: CompressionStrategy
  ): string {
    let promptContent = '';

    // 添加现有摘要
    if (existingSummaries.length > 0) {
      promptContent += `=== 之前的对话摘要 ===\n\n`;
      existingSummaries.forEach((summary, index) => {
        promptContent += `[摘要 ${index + 1}]\n${summary}\n\n`;
      });
      promptContent += `=== 新的对话内容 ===\n\n`;
    }

    // 格式化消息
    const formattedMessages = messages
      .map((msg, index) => {
        const role = msg.role === 'assistant' ? '助手' : msg.role === 'user' ? '用户' : msg.role;
        return `[${index + 1}] ${role}: ${msg.content}`;
      })
      .join('\n\n');

    promptContent += formattedMessages;

    // 构建提示词
    return `请为以下对话历史生成一个简洁的摘要。摘要应该：
1. 保留关键信息和重要决策
2. 记录已完成的工作和待办事项
3. 保留任务目标和上下文
4. 长度控制在 ${Math.floor(strategy.target.maxSummaryLength * 0.8)}-${strategy.target.maxSummaryLength} 字符之间
5. 使用清晰、结构化的格式
${existingSummaries.length > 0 ? '6. 将之前的摘要内容与新的对话内容合并，生成一个连贯的摘要' : ''}

${promptContent}

请生成摘要：`;
  }

  /**
   * 提取关键信息
   */
  private _extractKeyInformation(messages: Message[], infoTypes: string[]): KeyInformationExtraction {
    const information = new Map<string, any>();
    const messageIndices: number[] = [];
    let confidence = 0;

    // 使用自定义提取器
    for (const [name, extractor] of this.customExtractors) {
      if (infoTypes.includes(name)) {
        try {
          const extraction = extractor(messages);
          information.set(name, extraction.information);
          messageIndices.push(...extraction.messageIndices);
          confidence += extraction.confidence;
        } catch (error) {
          this.logger.warn?.(`CompressionEngine: 提取器 ${name} 失败`, { error: error.message });
        }
      }
    }

    // 默认提取逻辑
    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const content = msg.content.toLowerCase();

      // 提取任务信息
      if (infoTypes.includes('tasks')) {
        const taskMatches = content.match(/任务[：:]\s*([^\n]+)/gi);
        if (taskMatches) {
          let tasks = information.get('tasks');
          if (!tasks || !Array.isArray(tasks)) {
            tasks = [];
          }
          for (const m of taskMatches) {
            (tasks as string[]).push(m.replace(/任务[：:]\s*/i, ''));
          }
          information.set('tasks', tasks);
          messageIndices.push(i);
        }
      }

      // 提取决策信息
      if (infoTypes.includes('decisions')) {
        const decisionMatches = content.match(/决定[：:]\s*([^\n]+)/gi);
        if (decisionMatches) {
          let decisions = information.get('decisions');
          if (!decisions || !Array.isArray(decisions)) {
            decisions = [];
          }
          for (const m of decisionMatches) {
            (decisions as string[]).push(m.replace(/决定[：:]\s*/i, ''));
          }
          information.set('decisions', decisions);
          messageIndices.push(i);
        }
      }

      // 提取实体信息
      if (infoTypes.includes('entities')) {
        const entityMatches = content.match(/@(\w+)/g);
        if (entityMatches) {
          let entities = information.get('entities');
          if (!entities || !(entities instanceof Set)) {
            entities = new Set();
          }
          for (const e of entityMatches) {
            (entities as Set<string>).add(e.substring(1));
          }
          information.set('entities', entities);
          messageIndices.push(i);
        }
      }
    }

    // 计算平均置信度
    confidence = messageIndices.length > 0 ? confidence / messageIndices.length : 0;

    return {
      information,
      messageIndices: [...new Set(messageIndices)],
      confidence
    };
  }

  /**
   * 选择重要消息
   */
  private _selectImportantMessages(messages: Message[], strategy: CompressionStrategy): Message[] {
    const scores = messages.map((msg, index) => {
      let score = 0;

      // 系统消息最重要
      if (msg.role === 'system') {
        score += 100;
      }

      // 有工具调用的消息更重要
      if (msg.tool_calls && msg.tool_calls.length > 0) {
        score += 50;
      }

      // 消息长度适中的更重要
      const length = msg.content.length;
      if (length > 50 && length < 500) {
        score += 20;
      }

      // 最近的消息更重要
      score += (index / messages.length) * 10;

      return score;
    });

    // 按分数排序，选择前 N 条
    const indexed = messages.map((msg, i) => ({ msg, score: scores[i], index: i }));
    indexed.sort((a, b) => b.score - a.score);

    const topCount = Math.min(strategy.retain.recentMessages, messages.length);
    const selected = indexed.slice(0, topCount);

    // 按原始顺序排序
    selected.sort((a, b) => a.index - b.index);

    return selected.map(s => s.msg);
  }

  /**
   * 格式化关键信息为摘要
   */
  private _formatKeyInformation(keyInfo: KeyInformationExtraction, messages: Message[]): string {
    let summary = '';

    for (const [type, info] of keyInfo.information) {
      summary += `【${type}】\n`;

      if (Array.isArray(info)) {
        if (info.length === 0) {
          summary += '- 无\n';
        } else {
          info.forEach(item => {
            summary += `- ${item}\n`;
          });
        }
      } else if (info instanceof Set) {
        if (info.size === 0) {
          summary += '- 无\n';
        } else {
          info.forEach(item => {
            summary += `- ${item}\n`;
          });
        }
      } else if (typeof info === 'object') {
        summary += JSON.stringify(info, null, 2) + '\n';
      }

      summary += '\n';
    }

    // 添加最近消息的简要概述
    if (messages.length > 0) {
      summary += '【最近对话】\n';
      messages.slice(-5).forEach(msg => {
        const role = msg.role === 'assistant' ? '助手' : msg.role === 'user' ? '用户' : msg.role;
        const preview = msg.content.substring(0, 100);
        summary += `${role}: ${preview}${msg.content.length > 100 ? '...' : ''}\n`;
      });
    }

    // 如果摘要为空，返回默认摘要
    if (!summary.trim()) {
      summary = '对话历史已压缩，关键信息已保留。\n';
    }

    return summary;
  }

  /**
   * 基于模板的摘要生成
   */
  private _templateBasedSummary(messages: Message[], strategy: CompressionStrategy): string {
    const keyInfo = this._extractKeyInformation(messages, strategy.retain.keyInformation);
    return this._formatKeyInformation(keyInfo, messages.slice(-strategy.retain.recentMessages));
  }

  /**
   * 截断摘要
   */
  private _truncateSummary(summary: string, maxLength: number): string {
    if (summary.length <= maxLength) {
      return summary;
    }

    // 在句子边界截断
    const sentenceEndings = ['。', '！', '？', '.', '!', '?'];
    const truncated = summary.substring(0, maxLength);

    for (let i = truncated.length - 1; i >= maxLength * 0.8; i--) {
      if (sentenceEndings.includes(truncated[i])) {
        return truncated.substring(0, i + 1) + '\n\n[摘要已截断...]';
      }
    }

    return summary.substring(0, maxLength - 20) + '...\n\n[摘要已截断...]';
  }

  /**
   * 应用压缩结果
   */
  private _applyCompression(
    messages: Message[],
    summary: string,
    strategy: CompressionStrategy
  ): CompressionResult {
    const originalCount = messages.length;
    const systemMessage = messages[0];

    // 保留最近的消息
    const recentMessages = messages.slice(-strategy.retain.recentMessages);

    // 创建摘要消息
    const summaryMessage: Message = {
      role: 'assistant',
      content: `[压缩摘要]\n${summary}`,
      isCompressed: true,
      compressedAt: new Date().toISOString()
    };

    // 构建新的消息数组
    const newMessages: Message[] = [];

    if (strategy.retain.systemPrompt && systemMessage?.role === 'system') {
      newMessages.push(systemMessage);
    }

    newMessages.push(summaryMessage);
    newMessages.push(...recentMessages);

    // 清空原数组并填充新消息
    messages.length = 0;
    messages.push(...newMessages);

    const newCount = messages.length;
    const compressionRatio = 1 - (newCount / originalCount);

    return {
      success: true,
      originalCount,
      newCount,
      compressionRatio,
      summary,
      algorithm: strategy.algorithm,
      duration: 0
    };
  }

  /**
   * 执行增量压缩
   */
  private _performIncrementalCompression(
    messages: Message[],
    lastCompressedIndex: number,
    summary: string,
    strategy: CompressionStrategy
  ): CompressionResult {
    const originalCount = messages.length;

    // 保留系统提示词和已压缩的消息
    const systemAndCompressed = messages.slice(0, lastCompressedIndex);

    // 保留最近的消息
    const recentMessages = messages.slice(-strategy.retain.recentMessages);

    // 创建新的摘要消息
    const summaryMessage: Message = {
      role: 'assistant',
      content: `[压缩摘要]\n${summary}`,
      isCompressed: true,
      compressedAt: new Date().toISOString()
    };

    // 移除旧的摘要消息（如果有）
    const filteredOld = systemAndCompressed.filter(m => !m.isCompressed);

    // 构建新的消息数组
    const newMessages: Message[] = [];

    if (filteredOld.length > 0 && filteredOld[0].role === 'system') {
      newMessages.push(filteredOld[0]);
    }

    newMessages.push(summaryMessage);
    newMessages.push(...recentMessages);

    // 清空原数组并填充新消息
    messages.length = 0;
    messages.push(...newMessages);

    const newCount = messages.length;
    const compressionRatio = 1 - (newCount / originalCount);

    return {
      success: true,
      originalCount,
      newCount,
      compressionRatio,
      summary,
      algorithm: strategy.algorithm,
      duration: 0
    };
  }

  /**
   * 估算上下文使用率
   */
  private _estimateContextUsage(messages: Message[]): number {
    const maxTokens = 128000;
    let totalChars = 0;

    for (const msg of messages) {
      totalChars += msg.content.length || 0;

      if (msg.tool_calls) {
        totalChars += msg.tool_calls.length * 100;
      }
    }

    // 粗略估算：中文字符 1.5 字符/token，英文字符 4 字符/token
    const estimatedTokens = Math.ceil(totalChars / 3);

    return Math.min(estimatedTokens / maxTokens, 1.0);
  }

  /**
   * 计算平均消息长度
   */
  private _calculateAverageMessageLength(messages: Message[]): number {
    if (messages.length === 0) return 0;

    const totalLength = messages.reduce((sum, msg) => sum + (msg.content?.length || 0), 0);
    return totalLength / messages.length;
  }
}
