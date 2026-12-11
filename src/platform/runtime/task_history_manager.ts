// @ts-nocheck
/**
 * 任务历史管理器
 *
 * 核心职责：
 * - 按任务维度存储和管理会话历史
 * - 支持历史压缩（每 50 条消息压缩一次，保留最新 20 条）
 * - 提供任务历史查询和上下文构建
 *
 * 设计原则：
 * - 所有会话历史按任务维度存储，而不是按智能体存储
 * - 压缩旧消息为摘要，保留最新消息的完整性
 * - 支持 Token 预算控制，动态调整上下文大小
 */

import { createNoopModuleLogger } from "../utils/logger/logger.js";

/**
 * 压缩条目
 * @typedef {Object} CompressedEntry
 * @property {number} timestamp - 压缩时间戳
 * @property {string} summary - 压缩摘要
 * @property {number} messageCount - 压缩的消息数
 * @property {number} tokenCount - 估算的 token 数
 */

/**
 * 任务历史结构
 * @typedef {Object} TaskHistory
 * @property {string} taskId - 任务 ID
 * @property {string} [taskObjective] - 任务目标/描述
 * @property {number} createdAt - 创建时间
 * @property {number} lastActiveAt - 最后活跃时间
 * @property {Array} messages - 最新消息（最多 20 条）
 * @property {Array<CompressedEntry>} compressed - 压缩的历史摘要
 */

/**
 * 任务历史管理器
 */
export class TaskHistoryManager {
  /**
   * @param {{llmClient?: object, logger?: object, options?: object}} config
   */
  constructor(config = {}) {
    /** @type {Map<string, TaskHistory>} */
    this.taskHistories = new Map();

    /** @type {Map<string, {messageId: string, taskId: string, timestamp: number}>} */
    this.messageMappings = new Map();

    this.llmClient = config.llmClient || null;
    this.log = config.logger || createNoopModuleModuleLogger();

    // 配置参数
    this.options = {
      compressThreshold: 50,      // 压缩触发消息数
      keepLatestMessages: 20,     // 保留的最新消息数
      contextWindowPercent: 0.5,  // 上下文窗口占用比例
      taskRetentionDays: 7,       // 任务历史保留天数
      ...config.options
    };
  }

  /**
   * 添加消息到任务历史
   * @param {string} messageId - 消息 ID
   * @param {string} taskId - 任务 ID
   * @param {object} message - 消息对象
   */
  addMessage(messageId, taskId, message) {
    // 确保任务历史存在
    if (!this.taskHistories.has(taskId)) {
      this.taskHistories.set(taskId, {
        taskId,
        messages: [],
        compressed: [],
        createdAt: Date.now(),
        lastActiveAt: Date.now()
      });

      void this.log?.info?.("创建任务历史", { taskId });
    }

    const history = this.taskHistories.get(taskId);
    history.messages.push(message);
    history.lastActiveAt = Date.now();

    // 建立消息映射
    this.messageMappings.set(messageId, {
      messageId,
      taskId,
      timestamp: Date.now()
    });

    void this.log?.debug?.("添加消息到任务历史", {
      messageId,
      taskId,
      messageCount: history.messages.length
    });

    // 检查是否需要压缩
    if (history.messages.length >= this.options.compressThreshold) {
      void this.compressTaskHistory(taskId);
    }
  }

  /**
   * 获取任务历史
   * @param {string} taskId - 任务 ID
   * @returns {TaskHistory | undefined}
   */
  getTaskHistory(taskId) {
    return this.taskHistories.get(taskId);
  }

  /**
   * 获取消息关联的任务 ID
   * @param {string} messageId - 消息 ID
   * @returns {string | undefined}
   */
  getTaskIdByMessage(messageId) {
    const mapping = this.messageMappings.get(messageId);
    return mapping?.taskId;
  }

  /**
   * 获取所有活跃任务
   * @returns {TaskHistory[]}
   */
  getActiveTasks() {
    const now = Date.now();
    const activeTasks = [];

    for (const history of this.taskHistories.values()) {
      // 7 天内有活动的任务视为活跃
      const maxAge = this.options.taskRetentionDays * 24 * 60 * 60 * 1000;
      if (now - history.lastActiveAt < maxAge) {
        activeTasks.push(history);
      }
    }

    return activeTasks.sort((a, b) => b.lastActiveAt - a.lastActiveAt);
  }

  /**
   * 压缩任务历史
   * @param {string} taskId - 任务 ID
   * @returns {Promise<void>}
   */
  async compressTaskHistory(taskId) {
    const history = this.taskHistories.get(taskId);
    if (!history || history.messages.length < this.options.compressThreshold) {
      return;
    }

    void this.log?.info?.("开始压缩任务历史", {
      taskId,
      messageCount: history.messages.length
    });

    // 保留最新 N 条，压缩旧消息
    const latestMessages = history.messages.slice(-this.options.keepLatestMessages);
    const oldMessages = history.messages.slice(0, -this.options.keepLatestMessages);

    // 压缩旧消息为摘要
    const summary = await this.compressMessages(oldMessages);

    history.compressed.push({
      timestamp: Date.now(),
      summary,
      messageCount: oldMessages.length,
      tokenCount: this.estimateTokens(summary)
    });

    history.messages = latestMessages;

    void this.log?.info?.("任务历史压缩完成", {
      taskId,
      newMessageCount: history.messages.length,
      compressedCount: history.compressed.length
    });
  }

  /**
   * 压缩一批消息为摘要
   * @param {Array} messages - 消息数组
   * @returns {Promise<string>}
   */
  async compressMessages(messages) {
    const messagesText = messages.map(m => {
      const role = m.role || 'unknown';
      const content = m.content || '';
      return `${role}: ${content}`;
    }).join('\n');

    const prompt = `请将以下对话历史压缩为简洁的摘要（200字以内），保留关键信息和决策点：

${messagesText}

摘要：`;

    try {
      if (!this.llmClient) {
        // 没有 LLM 客户端时，使用简单摘要
        return `[${messages.length} 条消息已压缩] 包含 ${messages.length} 条历史对话`;
      }

      const response = await this.llmClient.chat({
        messages: [{ role: 'user', content: prompt }],
        maxTokens: 300,
        tools: []
      });

      return response.content?.trim() || `[压缩失败：${messages.length} 条消息]`;
    } catch (error) {
      void this.log?.error?.("压缩消息失败", {
        error: error.message,
        messageCount: messages.length
      });

      return `[压缩错误：${messages.length} 条消息]`;
    }
  }

  /**
   * 加载任务的上下文
   * @param {string} taskId - 任务 ID
   * @param {string} systemPrompt - 系统提示词
   * @param {number} maxTokens - 最大 token 数限制
   * @returns {Promise<Array>}
   */
  async loadContext(taskId, systemPrompt, maxTokens) {
    const history = this.taskHistories.get(taskId);

    if (!history) {
      // 新任务：只返回系统提示词
      return [{ role: 'system', content: systemPrompt }];
    }

    const context = [];
    let totalTokens = this.estimateTokens(systemPrompt);

    // 1. 添加系统提示词
    context.push({ role: 'system', content: systemPrompt });

    // 2. 添加任务信息（如果有）
    if (history.taskObjective) {
      const taskInfo = `[当前任务] ${history.taskObjective}`;
      const taskTokens = this.estimateTokens(taskInfo);

      if (totalTokens + taskTokens < maxTokens) {
        context.push({ role: 'system', content: taskInfo });
        totalTokens += taskTokens;
      }
    }

    // 3. 添加压缩历史（从旧到新）
    for (const entry of history.compressed) {
      if (totalTokens + entry.tokenCount > maxTokens) {
        break; // 达到限制
      }

      context.push({
        role: 'system',
        content: `[历史摘要] ${entry.summary}`
      });

      totalTokens += entry.tokenCount;
    }

    // 4. 添加最新消息
    for (const msg of history.messages) {
      const msgTokens = this.estimateTokens(msg.content || '');

      if (totalTokens + msgTokens > maxTokens) {
        break; // 达到限制
      }

      context.push(msg);
      totalTokens += msgTokens;
    }

    void this.log?.debug?.("加载任务上下文", {
      taskId,
      contextLength: context.length,
      totalTokens,
      maxTokens
    });

    return context;
  }

  /**
   * 估算文本的 token 数量
   * @param {string} text - 文本内容
   * @returns {number}
   */
  estimateTokens(text) {
    if (!text || typeof text !== 'string') {
      return 0;
    }

    // 中文：1.5 字符/token，英文：4 字符/token
    const chineseChars = (text.match(/[\u4e00-\u9fff]/g) || []).length;
    const otherChars = text.length - chineseChars;
    const chineseTokens = chineseChars / 1.5;
    const otherTokens = otherChars / 4;

    return Math.ceil(chineseTokens + otherTokens);
  }

  /**
   * 设置任务目标
   * @param {string} taskId - 任务 ID
   * @param {string} objective - 任务目标
   */
  setTaskObjective(taskId, objective) {
    let history = this.taskHistories.get(taskId);

    if (!history) {
      history = {
        taskId,
        messages: [],
        compressed: [],
        createdAt: Date.now(),
        lastActiveAt: Date.now()
      };
      this.taskHistories.set(taskId, history);
    }

    history.taskObjective = objective;

    void this.log?.info?.("设置任务目标", {
      taskId,
      objective: objective.substring(0, 100)
    });
  }

  /**
   * 清理过期任务
   * @param {number} [maxAgeMs] - 最大年龄（毫秒）
   * @returns {number} 清理的任务数
   */
  cleanupOldTasks(maxAgeMs) {
    const maxAge = maxAgeMs || (this.options.taskRetentionDays * 24 * 60 * 60 * 1000);
    const now = Date.now();
    let cleaned = 0;

    for (const [taskId, history] of this.taskHistories.entries()) {
      if (now - history.lastActiveAt > maxAge) {
        this.taskHistories.delete(taskId);
        cleaned++;

        void this.log?.info?.("清理过期任务", {
          taskId,
          lastActiveAt: new Date(history.lastActiveAt).toISOString()
        });
      }
    }

    return cleaned;
  }

  /**
   * 获取统计信息
   * @returns {object}
   */
  getStats() {
    let totalMessages = 0;
    let totalCompressed = 0;

    for (const history of this.taskHistories.values()) {
      totalMessages += history.messages.length;
      totalCompressed += history.compressed.length;
    }

    return {
      totalTasks: this.taskHistories.size,
      totalMessages,
      totalCompressed,
      activeTasks: this.getActiveTasks().length
    };
  }
}
