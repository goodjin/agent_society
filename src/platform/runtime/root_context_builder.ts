// @ts-nocheck
/**
 * Root 智能体上下文构建工具
 *
 * 核心职责：
 * - 识别消息类型（用户/子智能体/系统）
 * - 判断用户消息关联的任务
 * - 构建差异化的上下文
 */

import { TaskHistoryManager } from "./task_history_manager.js";

/**
 * 消息类型枚举
 * @enum {string}
 */
const MessageType = {
  USER: 'USER',           // 用户消息
  AGENT: 'AGENT',         // 子智能体消息
  SYSTEM: 'SYSTEM'        // 系统消息
};

/**
 * Root 上下文构建器
 */
export class RootContextBuilder {
  /**
   * @param {{runtime: object, taskHistoryManager: TaskHistoryManager, logger?: object}} config
   */
  constructor(config) {
    this.runtime = config.runtime;
    this.taskHistoryManager = config.taskHistoryManager;
    this.log = config.logger || null;

    // 配置参数
    this.options = {
      contextWindowPercent: 0.5,  // 上下文窗口占用比例
      enableTaskClassification: true,  // 是否启用任务分类
      defaultToRecentTask: true,  // 默认使用最近活跃任务
      ...config.options
    };
  }

  /**
   * 识别消息类型
   * @param {object} message - 消息对象
   * @returns {string} 消息类型
   */
  identifyMessageType(message) {
    const { from, payload } = message;

    // 系统消息
    if (from === 'system' || payload?.kind === 'error') {
      return MessageType.SYSTEM;
    }

    // 子智能体消息
    if (typeof from === 'string' && from.startsWith('agent-')) {
      return MessageType.AGENT;
    }

    // 用户消息
    if (from === 'user') {
      return MessageType.USER;
    }

    // 默认：用户消息
    return MessageType.USER;
  }

  /**
   * 为用户消息查找关联任务
   * @param {object} message - 消息对象
   * @returns {Promise<string | null>} 任务 ID
   */
  async findTaskForUserMessage(message) {
    const text = message.payload?.text || '';
    const payload = message.payload || {};

    // 规则 1: 消息中明确提及任务 ID
    const taskMatch = text.match(/任务[：:]\s*([a-f0-9-]+)/i);
    if (taskMatch) {
      const taskId = taskMatch[1];
      void this.log?.debug?.("从消息中提取到任务 ID", { taskId });
      return taskId;
    }

    // 规则 2: 如果有 message.taskId，直接使用
    if (message.taskId) {
      void this.log?.debug?.("使用消息中的 taskId", { taskId: message.taskId });
      return message.taskId;
    }

    // 规则 3: 检查 payload 中的 taskId
    if (payload.taskId) {
      void this.log?.debug?.("使用 payload 中的 taskId", { taskId: payload.taskId });
      return payload.taskId;
    }

    // 规则 4: 默认为最近活跃的任务
    if (this.options.defaultToRecentTask) {
      const activeTasks = this.taskHistoryManager.getActiveTasks();
      if (activeTasks.length > 0) {
        const recentTask = activeTasks[0];
        void this.log?.debug?.("使用最近活跃的任务", {
          taskId: recentTask.taskId,
          lastActiveAt: new Date(recentTask.lastActiveAt).toISOString()
        });
        return recentTask.taskId;
      }
    }

    void this.log?.debug?.("无法找到关联任务", { message });
    return null;
  }

  /**
   * 使用 LLM 判断任务关联
   * @param {object} message - 消息对象
   * @param {Array} activeTasks - 活跃任务列表
   * @returns {Promise<string | null>} 任务 ID
   */
  async classifyTaskWithLLM(message, activeTasks) {
    if (!this.runtime?.llm) {
      void this.log?.warn?.("LLM 客户端不可用，回退到规则判断");
      return await this.findTaskForUserMessage(message);
    }

    const text = message.payload?.text || JSON.stringify(message.payload);

    const tasksList = activeTasks.map(t => {
      const objective = t.taskObjective || t.taskId;
      return `- 任务 ID: ${t.taskId}\n  目标: ${objective.substring(0, 100)}`;
    }).join('\n');

    const prompt = `你是任务分类专家。请分析用户消息，判断其关联的任务。

用户消息：
${text}

活跃任务列表：
${tasksList || '(无活跃任务)'}

请返回 JSON 格式：
{
  "taskId": "关联的任务 ID，如果没有关联则返回 null",
  "reasoning": "判断理由"
}`;

    try {
      const response = await this.runtime.llm.chat({
        messages: [{ role: 'user', content: prompt }],
        maxTokens: 500,
        tools: []
      });

      const result = JSON.parse(response.content);

      void this.log?.debug?.("LLM 任务分类结果", {
        taskId: result.taskId,
        reasoning: result.reasoning
      });

      return result.taskId;
    } catch (error) {
      void this.log?.error?.("LLM 任务分类失败", {
        error: error.message
      });

      // 回退到规则判断
      return await this.findTaskForUserMessage(message);
    }
  }

  /**
   * 构建上下文
   * @param {object} message - 消息对象
   * @param {string} systemPrompt - 系统提示词
   * @param {number} maxTokens - 最大 token 数
   * @returns {Promise<Array>} 上下文消息列表
   */
  async buildContext(message, systemPrompt, maxTokens) {
    const messageType = this.identifyMessageType(message);

    void this.log?.info?.("构建 Root 上下文", {
      messageType,
      messageId: message.id,
      from: message.from
    });

    switch (messageType) {
      case MessageType.USER:
        return await this.handleUserMessage(message, systemPrompt, maxTokens);

      case MessageType.AGENT:
        return await this.handleAgentMessage(message, systemPrompt, maxTokens);

      case MessageType.SYSTEM:
        return this.handleSystemMessage(systemPrompt);

      default:
        return [{ role: 'system', content: systemPrompt }];
    }
  }

  /**
   * 处理用户消息
   * @param {object} message - 消息对象
   * @param {string} systemPrompt - 系统提示词
   * @param {number} maxTokens - 最大 token 数
   * @returns {Promise<Array>} 上下文消息列表
   */
  async handleUserMessage(message, systemPrompt, maxTokens) {
    let taskId;

    // 判断关联任务
    if (this.options.enableTaskClassification && this.runtime?.llm) {
      const activeTasks = this.taskHistoryManager.getActiveTasks();
      if (activeTasks.length > 0) {
        taskId = await this.classifyTaskWithLLM(message, activeTasks);
      }
    }

    // 如果 LLM 分类失败或未启用，使用规则判断
    if (!taskId) {
      taskId = await this.findTaskForUserMessage(message);
    }

    // 如果找到任务，加载任务历史
    if (taskId) {
      void this.log?.info?.("用户消息关联到任务", { taskId });
      return await this.taskHistoryManager.loadContext(taskId, systemPrompt, maxTokens);
    } else {
      // 新任务：只返回系统提示词
      void this.log?.info?.("用户消息创建新任务");
      return [{ role: 'system', content: systemPrompt }];
    }
  }

  /**
   * 处理子智能体消息
   * @param {object} message - 消息对象
   * @param {string} systemPrompt - 系统提示词
   * @param {number} maxTokens - 最大 token 数
   * @returns {Promise<Array>} 上下文消息列表
   */
  async handleAgentMessage(message, systemPrompt, maxTokens) {
    const taskId = message.taskId;

    if (taskId) {
      void this.log?.info?.("子智能体消息关联到任务", {
        taskId,
        from: message.from
      });

      return await this.taskHistoryManager.loadContext(taskId, systemPrompt, maxTokens);
    } else {
      // 没有关联任务：返回最小上下文
      void this.log?.warn?.("子智能体消息没有 taskId", {
        messageId: message.id,
        from: message.from
      });

      return [{ role: 'system', content: systemPrompt }];
    }
  }

  /**
   * 处理系统消息
   * @param {string} systemPrompt - 系统提示词
   * @returns {Array} 上下文消息列表
   */
  handleSystemMessage(systemPrompt) {
    // 系统消息使用最小上下文
    void this.log?.info?.("系统消息使用最小上下文");

    return [{ role: 'system', content: systemPrompt }];
  }

  /**
   * 更新配置
   * @param {object} options - 新配置
   */
  updateOptions(options) {
    this.options = {
      ...this.options,
      ...options
    };

    void this.log?.info?.("更新 Root 上下文构建器配置", this.options);
  }
}

export { MessageType };
