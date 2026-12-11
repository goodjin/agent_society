// @ts-nocheck
/* eslint-disable */
/**
 * RootAgent - Root 智能体
 *
 * 职责：
 * - 任务识别和分发
 * - 消息路由
 * - 智能体生命周期管理
 * - 结果返回
 *
 * 设计原则：
 * - 不执行具体任务
 * - 只负责协调和路由
 * - 保持最小上下文
 * - 按任务隔离
 */

import { Agent } from './agent.js';
import {
  MessageTypeIdentifier,
  type Message,
  type MessageIdentification,
} from '../platform/runtime/root/message_type_identifier.js';
import {
  TaskClassifier,
  type TaskClassification,
  type TaskMetadata,
} from '../platform/runtime/root/task_classifier.js';
import { TaskDispatcher, type DispatchResult } from '../platform/runtime/root/task_dispatcher.js';
import { OwnerManager } from '../platform/runtime/root/owner_manager.js';

/**
 * Root 智能体配置选项
 */
export interface RootAgentOptions {
  /** Runtime 实例 */
  runtime: any;
  /** Root 智能体ID */
  id?: string;
  /** Root 智能体名称 */
  name?: string;
  /** Root 智能体角色提示词 */
  rolePrompt?: string;
  /** 消息类型识别器 */
  messageTypeIdentifier?: MessageTypeIdentifier;
  /** 任务分类器 */
  taskClassifier?: TaskClassifier;
  /** 任务分发器 */
  taskDispatcher?: TaskDispatcher;
  /** 负责人管理器 */
  ownerManager?: OwnerManager;
  /** 任务元数据存储 */
  taskMetadata?: Map<string, TaskMetadata>;
  /** 是否启用详细日志 */
  verbose?: boolean;
}

/**
 * Root 智能体类
 */
export class RootAgent extends Agent {
  private runtime: any;
  private messageTypeIdentifier: MessageTypeIdentifier;
  private taskClassifier: TaskClassifier;
  private taskDispatcher: TaskDispatcher;
  private ownerManager: OwnerManager;
  private taskMetadata: Map<string, TaskMetadata>;
  private verbose: boolean;
  private rootAgentId: string;

  constructor(options: RootAgentOptions) {
    // 初始化基类
    super({
      id: options.id || 'root',
      roleId: 'root',
      roleName: 'Root Agent',
      rolePrompt: options.rolePrompt || getDefaultRootPrompt(),
      behavior: null, // 将在下面设置
    });

    this.runtime = options.runtime;
    this.verbose = options.verbose ?? false;
    this.rootAgentId = options.id || 'root';

    // 初始化各个组件
    this.messageTypeIdentifier = options.messageTypeIdentifier || new MessageTypeIdentifier();
    this.ownerManager = options.ownerManager || new OwnerManager();
    this.taskMetadata = options.taskMetadata || new Map();

    // 初始化任务分类器
    this.taskClassifier =
      options.taskClassifier ||
      new TaskClassifier({
        llmClient: options.runtime?.llm,
        enableLLMClassification: true,
      });

    // 初始化任务分发器
    this.taskDispatcher =
      options.taskDispatcher ||
      new TaskDispatcher({
        runtime: options.runtime,
        ownerManager: this.ownerManager,
        taskMetadata: this.createTaskMetadataStore(),
        rootAgentId: this.rootAgentId,
        verbose: this.verbose,
      });

    // 设置行为函数
    this._behavior = this.createBehavior();
  }

  /**
   * 创建行为函数
   *
   * @returns 行为函数
   */
  private createBehavior(): (ctx: any, message: any) => Promise<void> {
    return async (ctx: any, message: any) => {
      await this.handleMessage(ctx, message);
    };
  }

  /**
   * 处理消息（主入口）
   *
   * @param ctx - 上下文
   * @param message - 消息对象
   */
  async handleMessage(ctx: any, message: any): Promise<void> {
    try {
      // 1. 识别消息类型
      const identification = this.identifyMessageType(message);

      // 2. 根据类型处理
      switch (identification.type) {
        case 'USER':
          await this.handleUserMessage(ctx, message, identification);
          break;

        case 'AGENT':
          await this.handleAgentMessage(ctx, message, identification);
          break;

        case 'SYSTEM':
          await this.handleSystemMessage(ctx, message, identification);
          break;

        default:
          throw new Error(`Unknown message type: ${identification.type}`);
      }
    } catch (error) {
      this.logError('处理消息失败', error, message);
      await this.sendErrorNotification(ctx, error, message);
    }
  }

  /**
   * 识别消息类型
   *
   * @param message - 消息对象
   * @returns 消息识别结果
   */
  private identifyMessageType(message: any): MessageIdentification {
    return this.messageTypeIdentifier.identify(message);
  }

  /**
   * 处理用户消息
   *
   * @param ctx - 上下文
   * @param message - 消息对象
   * @param identification - 消息识别结果
   */
  private async handleUserMessage(
    ctx: any,
    message: any,
    identification: MessageIdentification
  ): Promise<void> {
    this.logInfo('处理用户消息', { message });

    // 1. 识别任务
    const recognition = await this.recognizeTask(message);

    // 2. 分发任务
    const dispatchResult = await this.dispatchTask(recognition, message);

    // 3. 返回确认
    await this.sendAcknowledgment(ctx, recognition, dispatchResult);
  }

  /**
   * 处理智能体消息
   *
   * @param ctx - 上下文
   * @param message - 消息对象
   * @param identification - 消息识别结果
   */
  private async handleAgentMessage(
    ctx: any,
    message: any,
    identification: MessageIdentification
  ): Promise<void> {
    this.logInfo('处理智能体消息', { message, taskId: identification.taskId });

    // 如果有任务ID引用，转发给对应任务的负责人
    if (identification.taskId) {
      const ownerId = this.ownerManager.getOwner(identification.taskId);
      if (ownerId && ownerId === message.from) {
        // 这是任务负责人返回的结果
        await this.returnTaskResult(ctx, identification.taskId, message);
      } else {
        // 转发给任务负责人
        await this.forwardToOwner(ctx, identification.taskId, message);
      }
    } else {
      // 没有任务ID，尝试识别
      const recognition = await this.recognizeTask(message);
      const dispatchResult = await this.dispatchTask(recognition, message);
      await this.sendAcknowledgment(ctx, recognition, dispatchResult);
    }
  }

  /**
   * 处理系统消息
   *
   * @param ctx - 上下文
   * @param message - 消息对象
   * @param identification - 消息识别结果
   */
  private async handleSystemMessage(
    ctx: any,
    message: any,
    identification: MessageIdentification
  ): Promise<void> {
    this.logInfo('处理系统消息', { message });

    // 系统消息通常是内部通知，不需要特别处理
    // 可以记录日志或触发相应的事件
  }

  /**
   * 识别任务
   *
   * @param message - 消息对象
   * @returns 任务识别结果
   */
  private async recognizeTask(message: any): Promise<TaskClassification> {
    const existingTasks = this.getExistingTasks();
    return await this.taskClassifier.classify(message, existingTasks);
  }

  /**
   * 分发任务
   *
   * @param recognition - 任务识别结果
   * @param message - 消息对象
   * @returns 分发结果
   */
  private async dispatchTask(
    recognition: TaskClassification,
    message: any
  ): Promise<DispatchResult> {
    const existingTasks = this.getExistingTasks();
    return await this.taskDispatcher.dispatch(recognition, message, existingTasks);
  }

  /**
   * 返回任务结果
   *
   * @param ctx - 上下文
   * @param taskId - 任务ID
   * @param message - 消息对象
   */
  private async returnTaskResult(ctx: any, taskId: string, message: any): Promise<void> {
    this.logInfo('返回任务结果', { taskId });

    // 发送结果给用户
    if (ctx.tools && ctx.tools.sendMessage) {
      ctx.tools.sendMessage({
        to: 'user',
        from: this.rootAgentId,
        taskId,
        payload: {
          type: 'task_result',
          taskId,
          content: this.extractMessageContent(message),
        },
      });
    }
  }

  /**
   * 转发给任务负责人
   *
   * @param ctx - 上下文
   * @param taskId - 任务ID
   * @param message - 消息对象
   */
  private async forwardToOwner(ctx: any, taskId: string, message: any): Promise<void> {
    const ownerId = this.ownerManager.getOwner(taskId);
    if (!ownerId) {
      this.logWarn('未找到任务负责人', { taskId });
      return;
    }

    if (ctx.tools && ctx.tools.sendMessage) {
      ctx.tools.sendMessage({
        to: ownerId,
        from: this.rootAgentId,
        taskId,
        payload: message.payload || message.content,
      });
    }
  }

  /**
   * 发送确认消息
   *
   * @param ctx - 上下文
   * @param recognition - 任务识别结果
   * @param dispatchResult - 分发结果
   */
  private async sendAcknowledgment(
    ctx: any,
    recognition: TaskClassification,
    dispatchResult: DispatchResult
  ): Promise<void> {
    if (!ctx.tools || !ctx.tools.sendMessage) {
      return;
    }

    const acknowledgment = this.formatAcknowledgment(recognition, dispatchResult);

    ctx.tools.sendMessage({
      to: 'user',
      from: this.rootAgentId,
      taskId: dispatchResult.taskId,
      payload: {
        type: 'acknowledgment',
        content: acknowledgment,
      },
    });
  }

  /**
   * 发送错误通知
   *
   * @param ctx - 上下文
   * @param error - 错误对象
   * @param message - 消息对象
   */
  private async sendErrorNotification(ctx: any, error: any, message: any): Promise<void> {
    if (!ctx.tools || !ctx.tools.sendMessage) {
      return;
    }

    ctx.tools.sendMessage({
      to: 'user',
      from: this.rootAgentId,
      payload: {
        type: 'error',
        error: error.message || String(error),
        originalMessage: this.extractMessageContent(message),
      },
    });
  }

  /**
   * 格式化确认消息
   *
   * @param recognition - 任务识别结果
   * @param dispatchResult - 分发结果
   * @returns 格式化的确认消息
   */
  private formatAcknowledgment(
    recognition: TaskClassification,
    dispatchResult: DispatchResult
  ): string {
    if (dispatchResult.status === 'created') {
      return `已创建新任务（${dispatchResult.taskId}），类型：${recognition.taskType}，由负责人 ${dispatchResult.ownerId} 处理。`;
    } else if (dispatchResult.status === 'dispatched') {
      return `已将消息转发给任务 ${dispatchResult.taskId} 的负责人 ${dispatchResult.ownerId}。`;
    } else {
      return `任务处理失败：${dispatchResult.error?.message || '未知错误'}`;
    }
  }

  /**
   * 获取现有任务列表
   *
   * @returns 任务元数据数组
   */
  private getExistingTasks(): TaskMetadata[] {
    return Array.from(this.taskMetadata.values());
  }

  /**
   * 提取消息内容
   *
   * @param message - 消息对象
   * @returns 消息内容
   */
  private extractMessageContent(message: any): string {
    if (typeof message === 'string') {
      return message;
    }

    if (message.content) {
      return message.content;
    }

    if (message.payload) {
      if (typeof message.payload === 'string') {
        return message.payload;
      }
      if (message.payload.text) {
        return message.payload.text;
      }
      if (message.payload.content) {
        return message.payload.content;
      }
    }

    return '';
  }

  /**
   * 创建任务元数据存储适配器
   *
   * @returns 任务元数据存储
   */
  private createTaskMetadataStore(): any {
    return {
      set: (taskId: string, metadata: TaskMetadata) => {
        this.taskMetadata.set(taskId, metadata);
      },
      get: (taskId: string) => {
        return this.taskMetadata.get(taskId);
      },
    };
  }

  /**
   * 记录信息日志
   *
   * @param message - 日志消息
   * @param data - 附加数据
   */
  private logInfo(message: string, data?: any): void {
    if (this.verbose) {
      console.log(`[RootAgent] ${message}`, data || '');
    }
  }

  /**
   * 记录警告日志
   *
   * @param message - 日志消息
   * @param data - 附加数据
   */
  private logWarn(message: string, data?: any): void {
    if (this.verbose) {
      console.warn(`[RootAgent] ${message}`, data || '');
    }
  }

  /**
   * 记录错误日志
   *
   * @param message - 日志消息
   * @param error - 错误对象
   * @param data - 附加数据
   */
  private logError(message: string, error: any, data?: any): void {
    console.error(`[RootAgent] ${message}`, error, data || '');
  }
}

/**
 * 获取默认的 Root 智能体提示词
 *
 * @returns 默认提示词
 */
function getDefaultRootPrompt(): string {
  return `你是 Agent Society 的 Root 智能体，负责任务识别和分发。

核心职责：
1. 识别用户需求所属的任务类型
2. 将需求分发给对应的任务负责人智能体
3. 接收任务负责人的结果，返回给用户

核心原则：
- 不执行具体任务
- 不分析需求细节
- 只维护任务级元信息
- 保持最小上下文

可用任务类型：
- programming: 编程和开发任务
- data_processing: 数据处理和分析
- research: 研究和调查
- automation: 自动化和脚本
- general: 通用任务`;
}
