// @ts-nocheck
/* eslint-disable */
import path from 'node:path';
import os from 'node:os';
import { existsSync, mkdirSync } from 'node:fs';
import { getDotLlmDir } from '../services/llm/dot_llm_config.js';
import { Config } from '../utils/config/config.js';
import { ArtifactStore } from '../services/artifact/artifact_store.js';
import { MessageBus } from './message_bus.js';
import { OrgPrimitives } from './org_primitives.js';
import { PromptLoader } from '../prompt_loader.js';
import { LlmClient } from '../services/llm/llm_client.js';
import { Logger, createNoopModuleLogger, normalizeLoggingConfig } from '../utils/logger/logger.js';
import { ConversationManager } from '../services/conversation/conversation_manager.js';
import { HttpClient } from '../services/http/http_client.js';
import { WorkspaceManager } from '../services/workspace/workspace_manager.js';
import { CommandExecutor } from '../services/workspace/command_executor.js';
import { ContactManager } from '../services/contact/contact_manager.js';
import { ModuleLoader } from '../extensions/module_loader.js';
import { MultimodalServiceRegistry } from '../services/multimodal/multimodal_service_registry.js';
import { LlmServiceRegistry } from '../services/llm/llm_service_registry.js';
import { AgentLoopRegistry } from '../services/llm/agent_loops/agent_loop_registry.js';
import { AGENT_LOOP_IDS } from '../services/llm/agent_loops/agent_loop.js';
import { ProviderAgentLoop } from '../services/llm/agent_loops/provider_agent_loop.js';
import { BackendAgentLoop } from '../services/llm/agent_loops/backend_agent_loop.js';
import { AgentBackendFactory } from '../services/llm/backends/backend_factory.js';
import { AgentHostService } from '../services/agent_host/host_service.js';
import { ModelSelector } from '../services/llm/model_selector.js';
import { ToolGroupManager } from '../extensions/tool_group_manager.js';
import { ContentAdapter } from '../utils/content/content_adapter.js';
import { ContentRouter } from '../services/artifact/content_router.js';

// 导入子模块
import { JavaScriptExecutor } from '../runtime/javascript_executor.js';
import { BrowserJavaScriptExecutor } from '../runtime/browser_javascript_executor.js';
import { ContextBuilder } from '../runtime/context_builder.js';
import { AgentManager } from '../runtime/agent_manager.js';
import { MessageProcessor } from '../runtime/message_processor.js';
import { ToolExecutor } from '../runtime/tool_executor.js';
import { LlmHandler } from '../runtime/llm_handler.js';
import { ShutdownManager } from '../runtime/shutdown_manager.js';
import { RuntimeState } from '../runtime/runtime_state.js';
import { RuntimeEvents } from '../runtime/runtime_events.js';
import { RuntimeLifecycle } from '../runtime/runtime_lifecycle.js';
import { RuntimeMessaging } from '../runtime/runtime_messaging.js';
import { RuntimeTools } from '../runtime/runtime_tools.js';
import { RuntimeLlm } from '../runtime/runtime_llm.js';
import { ScheduledTaskService } from '../services/scheduling/index.js';
import { globalOptimizer } from '../utils/serialization/serialization_optimizer.js';

/**
 * Runtime - 运行时核心协调器
 *
 * 【职责】
 * Runtime 类作为核心协调器，负责：
 * 1. 系统初始化：加载配置、初始化服务、注册智能体
 * 2. 配置管理：管理系统配置和服务配置
 * 3. 服务初始化：初始化各个平台服务（MessageBus、OrgPrimitives、ArtifactStore 等）
 * 4. 子模块组合：导入并组合各个功能子模块
 * 5. 统一接口：提供统一的公共 API，委托给子模块实现
 *
 * 【模块化架构】
 * Runtime 将具体功能委托给以下子模块：
 * - RuntimeState: 状态管理（智能体注册表、运算状态、插话队列等）
 * - RuntimeEvents: 事件系统（工具调用、错误、LLM 重试等事件）
 * - RuntimeLifecycle: 生命周期管理（智能体创建、恢复、注册、查询、中断等）
 * - RuntimeMessaging: 消息处理循环（消息调度、处理、插话、并发控制）
 * - RuntimeTools: 工具管理（工具定义、工具执行、工具组管理、工具权限检查）
 * - RuntimeLlm: LLM 交互管理（LLM 调用、上下文构建、错误处理）
 * - JavaScriptExecutor: JavaScript 代码执行
 * - BrowserJavaScriptExecutor: 浏览器 JavaScript 执行
 * - ContextBuilder: 上下文构建
 * - AgentManager: 智能体生命周期管理
 * - MessageProcessor: 消息调度和处理
 * - ToolExecutor: 工具定义和执行
 * - LlmHandler: LLM 交互处理
 * - ShutdownManager: 优雅关闭管理
 *
 * 【设计原则】
 * - 单一职责：Runtime 只负责协调，不实现具体功能
 * - 低耦合：通过子模块接口进行交互
 * - 高内聚：相关功能集中在对应的子模块中
 * - 向后兼容：保持公共 API 不变
 *
 * 【需求】
 * Requirements: 3.2, 7.1, 7.2
 */
export class Runtime {
  /**
   * 构造函数 - 初始化 Runtime 核心协调器
   *
   * 【初始化流程】
   * 1. 保存配置参数
   * 2. 初始化临时日志系统
   * 3. 初始化事件系统模块
   * 4. 初始化状态管理模块
   * 5. 暴露状态属性（向后兼容）
   * 6. 初始化临时服务实例
   * 7. 初始化所有子模块
   *
   * @param {{config?:object, configService?:Config, maxSteps?:number, configPath?:string, maxToolRounds?:number, idleWarningMs?:number, dataDir?:string}} options
   */
  constructor(options = {}) {
    // ==================== 配置参数 ====================
    this._passedConfig = options.config ?? null; // 外部传入的配置对象
    this._configService = options.configService ?? null; // 外部传入的配置服务

    // 如果提供了 configPath，创建 Config 服务
    if (options.configPath && !this._configService) {
      const configDir = path.dirname(options.configPath);
      this._configService = new Config(configDir);
    }

    this.maxSteps = options.maxSteps ?? 200;
    this.maxToolRounds = options.maxToolRounds ?? 20000;
    this.maxContextMessages = options.maxContextMessages ?? 50;
    this.idleWarningMs = options.idleWarningMs ?? 300000; // 默认5分钟
    this.dataDir = options.dataDir ?? null; // 自定义数据目录
    this._stopRequested = false;
    this._processingLoopPromise = null;

    // ==================== 日志系统（临时） ====================
    // 在 init() 中会重新初始化
    this.loggerRoot = new Logger(normalizeLoggingConfig(null));
    this.log = createNoopModuleLogger();

    // ==================== 事件系统模块 ====================
    this._events = new RuntimeEvents({
      logger: this.log,
    });

    // ==================== 状态管理模块 ====================
    this._state = new RuntimeState({
      logger: this.log,
      onComputeStatusChange: (agentId, status) =>
        this._events.emitComputeStatusChange(agentId, status),
    });

    // ==================== 向后兼容：暴露状态属性 ====================
    // 直接暴露状态属性以保持向后兼容
    this._agents = this._state._agents;
    this._agentMetaById = this._state._agentMetaById;
    this._agentComputeStatus = this._state._agentComputeStatus;
    this._activeProcessingAgents = this._state._activeProcessingAgents;
    this._interruptionQueues = this._state._interruptionQueues;
    this._conversations = this._state._conversations;
    this._taskWorkspaces = this._state._taskWorkspaces;
    this._agentTaskBriefs = this._state._agentTaskBriefs;
    this._stateLocks = this._state._stateLocks;

    // ==================== 行为注册表 ====================
    this._behaviorRegistry = new Map();

    // ==================== ConversationManager ====================
    // 使用 RuntimeState 的 conversations
    this._conversationManager = new ConversationManager({
      maxContextMessages: this.maxContextMessages,
      conversations: this._state.getConversations(),
      contextLimit: options.contextLimit ?? null,
    });

    // ==================== Root 智能体 Token 控制 ====================
    // 任务历史管理器：按任务维度存储会话历史
    this._taskHistoryManager = null; // 在 init() 中初始化

    // Root 上下文构建器：为 Root 智能体提供差异化的上下文构建策略
    this._rootContextBuilder = null; // 在 init() 中初始化

    // ==================== 任务和工作空间映射 ====================
    this._rootTaskAgentByTaskId = new Map();
    this._rootTaskRoleByTaskId = new Map();
    this._rootTaskEntryAgentAnnouncedByTaskId = new Set();
    this._agentLastActivityTime = new Map(); // 跟踪智能体最后活动时间
    this._idleWarningEmitted = new Set(); // 跟踪已发出空闲警告的智能体

    // ==================== 临时服务实例 ====================
    // 在 init() 中会重新初始化带 logger
    this.workspaceManager = new WorkspaceManager();
    this.commandExecutor = new CommandExecutor();
    this.contactManager = new ContactManager();
    // multimodalServiceRegistry 在 init() 中初始化
    this.multimodalServiceRegistry = null;
    this.crossTaskPermissionManager = null; // 在 init() 中初始化
    this.moduleLoader = new ModuleLoader();
    this.serviceRegistry = null;
    this.agentLoopRegistry = null;
    this.agentBackendFactory = null;
    this.agentHostService = null;
    this.modelSelector = null;
    this.capabilityRouter = null;
    this.contentAdapter = null;
    /** @type {Map<string, LlmClient>} */
    this.llmClientPool = new Map();
    this.toolGroupManager = new ToolGroupManager({ registerBuiltins: false });

    // ==================== 记忆系统 ====================
    this.memorySystem = null;
    this.matchingService = null;

    // ==================== 序列化优化器 ====================
    // 从配置中读取优化器设置
    const optimizationConfig = options.optimization ?? {};
    globalOptimizer.setEnabled(optimizationConfig.enabled !== false); // 默认启用
    this._serializationOptimizer = globalOptimizer;

    // ==================== 子模块初始化 ====================
    // 这些子模块封装了 Runtime 的具体功能实现
    /** @type {RuntimeState} 状态管理器 */
    this._stateManager = this._state;
    /** @type {RuntimeEvents} 事件系统 */
    this._eventsManager = this._events;
    /** @type {JavaScriptExecutor} JavaScript 执行器（Node.js 降级模式） */
    this._jsExecutor = new JavaScriptExecutor(this);
    /** @type {BrowserJavaScriptExecutor} 浏览器 JavaScript 执行器 */
    this._browserJsExecutor = new BrowserJavaScriptExecutor(this);
    /** @type {ContextBuilder} 上下文构建器 */
    this._contextBuilder = new ContextBuilder(this);
    /** @type {AgentManager} 智能体管理器 */
    this._agentManager = new AgentManager(this);
    /** @type {RuntimeLifecycle} 生命周期管理器 */
    this._lifecycle = new RuntimeLifecycle(this);
    /** @type {RuntimeMessaging} 消息处理循环管理器 */
    this._messaging = new RuntimeMessaging(this);
    /** @type {MessageProcessor} 消息处理器 */
    this._messageProcessor = new MessageProcessor(this);
    /** @type {ToolExecutor} 工具执行器 */
    this._toolExecutor = new ToolExecutor(this);
    /** @type {RuntimeTools} 工具管理器 */
    this._tools = new RuntimeTools(this);
    /** @type {RuntimeLlm} LLM 交互管理器 */
    this._llm = new RuntimeLlm(this);
    /** @type {LlmHandler} LLM 处理器 */
    this._llmHandler = new LlmHandler(this);
    /** @type {ShutdownManager} 关闭管理器 */
    this._shutdownManager = new ShutdownManager(this);

    /** @type {ScheduledTaskService|null} 定时任务服务（延迟初始化） */
    this.scheduledTaskService = null;

    /** @type {MessageStore|null} 消息持久化存储（延迟初始化） */
    this.messageStore = null;

    /** @type {ProcessedMessageTracker|null} 已处理消息跟踪器（延迟初始化） */
    this.processedTracker = null;

    /** @type {TaskStateManager|null} 任务状态管理器（延迟初始化） */
    this.taskStateManager = null;
  }

  // ==================== 事件系统接口 ====================
  // 以下方法委托给 RuntimeEvents 子模块处理

  /**
   * 注册工具调用事件监听器
   *
   * 【委托】委托给 RuntimeEvents 处理
   *
   * @param {(event: {agentId: string, toolName: string, args: object, result: any, taskId: string|null}) => void} listener
   */
  onToolCall(listener) {
    this._events.onToolCall(listener);
  }

  /**
   * 触发工具调用事件
   *
   * 【委托】委托给 RuntimeEvents 处理
   *
   * @param {{agentId: string, toolName: string, args: object, result: any, taskId: string|null}} event
   */
  _emitToolCall(event) {
    this._events.emitToolCall(event);
  }

  /**
   * 注册错误事件监听器
   *
   * 【委托】委托给 RuntimeEvents 处理
   *
   * @param {(event: {agentId: string, errorType: string, message: string, timestamp: string, [key: string]: any}) => void} listener
   */
  onError(listener) {
    this._events.onError(listener);
  }

  /**
   * 触发错误事件（用于向前端广播错误）
   *
   * 【委托】委托给 RuntimeEvents 处理
   *
   * @param {{agentId: string, errorType: string, message: string, timestamp: string, [key: string]: any}} event
   */
  _emitError(event) {
    this._events.emitError(event);
  }

  /**
   * 注册 LLM 重试事件监听器
   *
   * 【委托】委托给 RuntimeEvents 处理
   *
   * @param {(event: {agentId: string, attempt: number, maxRetries: number, delayMs: number, errorMessage: string, timestamp: string}) => void} listener
   */
  onLlmRetry(listener) {
    this._events.onLlmRetry(listener);
  }

  /**
   * 触发 LLM 重试事件
   *
   * 【委托】委托给 RuntimeEvents 处理
   *
   * @param {{agentId: string, attempt: number, maxRetries: number, delayMs: number, errorMessage: string, timestamp: string}} event
   */
  _emitLlmRetry(event) {
    this._events.emitLlmRetry(event);
  }

  /**
   * 触发运算状态变更事件
   *
   * 【委托】委托给 RuntimeEvents 处理
   *
   * @param {string} agentId - 智能体ID
   * @param {'idle'|'waiting_llm'|'processing'|'stopping'|'stopped'|'terminating'} status - 新状态
   */
  _emitComputeStatusChange(agentId, status) {
    this._events.emitComputeStatusChange(agentId, status);
  }

  /**
   * 注册运算状态变更事件监听器
   *
   * 【委托】委托给 RuntimeEvents 处理
   *
   * @param {(event: {agentId: string, status: string, timestamp: string}) => void} listener
   */
  onComputeStatusChange(listener) {
    this._events.onComputeStatusChange(listener);
  }

  // ==================== 消息处理接口 ====================
  // 以下方法委托给 RuntimeMessaging 子模块处理

  /**
   * 处理消息中断（当新消息到达正在处理的智能体时）
   *
   * 【委托】委托给 RuntimeMessaging 处理
   * 【调用者】MessageBus 在检测到活跃处理智能体时调用
   *
   * @param {string} agentId - 智能体ID
   * @param {object} newMessage - 新到达的消息
   * @returns {void}
   *
   * Requirements: 1.1, 1.4, 5.1
   */
  handleMessageInterruption(agentId, newMessage) {
    return this._messaging.handleMessageInterruption(agentId, newMessage);
  }

  /**
   * 处理智能体恢复
   *
   * 当智能体处于 stopped 状态时收到消息，自动恢复到 idle 状态
   * 并尝试从持久化文件中恢复智能体信息
   *
   * @param {string} agentId - 智能体ID
   * @returns {void}
   */
  _handleAgentRecover(agentId) {
    void this.log.info('智能体自动恢复', { agentId });

    // 设置状态为 idle
    this._state.setAgentComputeStatus(agentId, 'idle');

    // 如果智能体不在内存中，尝试从持久化恢复
    if (!this._agents.has(agentId)) {
      void this.log.info('智能体不在内存中，尝试从持久化恢复', { agentId });
      this._restoreSingleAgent(agentId).catch((err) => {
        void this.log.error('智能体恢复失败', {
          agentId,
          error: err instanceof Error ? err.message : String(err),
        });
      });
    }
  }

  /**
   * 恢复单个智能体
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<boolean>} 是否成功恢复
   * @private
   */
  async _restoreSingleAgent(agentId) {
    try {
      // 从组织状态获取智能体元数据
      const agentMeta = this.org.getAgent(agentId);
      if (!agentMeta) {
        void this.log.warn('智能体元数据不存在', { agentId });
        return false;
      }

      // 跳过已终止的智能体
      if (agentMeta.status === 'terminated') {
        void this.log.warn('智能体已终止，无法恢复', { agentId });
        return false;
      }

      // 获取角色信息
      const role = this.org.getRole(agentMeta.roleId);
      if (!role) {
        void this.log.warn('角色不存在', { agentId, roleId: agentMeta.roleId });
        return false;
      }

      // 创建智能体实例
      const roleName = role.name ?? 'unknown';
      const behaviorFactory = this._behaviorRegistry.get(roleName);
      const behavior = behaviorFactory
        ? behaviorFactory(this._buildAgentContext())
        : this.llm
          ? async (ctx, message) => await this._handleWithLlm(ctx, message)
          : async () => {};

      // 检查元数据中是否有姓名
      let agentName = agentMeta.agentName;
      if (!agentName) {
        // 为恢复的智能体生成姓名
        const existingAgentNames = new Set();
        for (const [, meta] of this._agentMetaById) {
          if (meta.agentName) {
            existingAgentNames.add(meta.agentName);
          }
        }
        agentName = nameGenerator.generateName({
          roleName: roleName,
          gender: 'neutral',
          existingNames: existingAgentNames,
        });
      }

      const rolePrompt =
        role.promptTemplateId && this.prompts?.renderPromptTemplate
          ? await this.prompts.renderPromptTemplate(role.promptTemplateId, {
              roleId: role.id ?? '',
              roleName,
              agentId: agentMeta.id,
              agentName,
              taskId: agentMeta.taskId ?? '',
            })
          : (role.rolePrompt ?? '');

      const agent = new Agent({
        id: agentMeta.id,
        roleId: agentMeta.roleId,
        roleName,
        rolePrompt,
        agentName: agentName,
        behavior,
      });

      // 注册智能体
      this._agentManager.registerAgentInstance(agent);
      this._agentMetaById.set(agent.id, {
        id: agentMeta.id,
        roleId: agentMeta.roleId,
        parentAgentId: agentMeta.parentAgentId ?? null,
        agentName: agentName,
      });
      this._agentLastActivityTime.set(agent.id, Date.now());

      // 恢复会话历史
      const restored = await this._conversationManager.loadPersistedConversation(agent.id);
      if (restored) {
        void this.log.info('智能体会话已恢复', {
          agentId,
          messagesCount: restored.length,
        });
      }

      void this.log.info('智能体恢复成功', {
        agentId,
        agentName,
        roleName,
      });

      return true;
    } catch (err) {
      void this.log.error('智能体恢复失败', {
        agentId,
        error: err instanceof Error ? err.message : String(err),
      });
      return false;
    }
  }

  /**
   * 启动常驻异步消息循环（不阻塞调用者）
   *
   * 【委托】委托给 RuntimeMessaging 处理
   *
   * @returns {Promise<void>}
   */
  async startProcessing() {
    return await this._messaging.startProcessing();
  }

  /**
   * 运行消息循环直到消息耗尽或达到步数上限
   *
   * 【委托】委托给 RuntimeMessaging 处理
   *
   * @returns {Promise<void>}
   */
  async run() {
    return await this._messaging.run();
  }

  // ==================== 状态管理接口 ====================
  // 以下方法委托给 RuntimeState 子模块处理

  /**
   * 获取智能体状态锁（用于原子性操作）
   *
   * 【委托】委托给 RuntimeState 处理
   * 【实现】使用 Promise 队列实现简单的互斥锁机制
   *
   * @param {string} agentId - 智能体ID
   * @returns {Promise<Function>} 返回释放锁的函数
   */
  async _acquireLock(agentId) {
    return await this._state.acquireLock(agentId);
  }

  /**
   * 释放智能体状态锁
   *
   * 【委托】委托给 RuntimeState 处理
   *
   * @param {Function} releaseFn - 释放函数
   */
  _releaseLock(releaseFn) {
    this._state.releaseLock(releaseFn);
  }

  /**
   * 设置智能体的运算状态
   *
   * 【委托】委托给 RuntimeState 处理
   *
   * @param {string} agentId - 智能体ID
   * @param {'idle'|'waiting_llm'|'processing'|'stopping'|'stopped'|'terminating'} status - 新状态
   */
  setAgentComputeStatus(agentId, status) {
    this._state.setAgentComputeStatus(agentId, status);
  }

  /**
   * 获取智能体的运算状态
   *
   * 【委托】委托给 RuntimeState 处理
   *
   * @param {string} agentId - 智能体ID
   * @returns {'idle'|'waiting_llm'|'processing'|'stopping'|'stopped'|'terminating'|null}
   */
  getAgentComputeStatus(agentId) {
    return this._state.getAgentComputeStatus(agentId);
  }

  // ==================== 初始化方法 ====================
  // Runtime 核心协调器的主要职责：初始化和配置管理

  /**
   * 初始化平台能力组件
   *
   * 【初始化流程】
   * 1. 加载配置文件
   * 2. 初始化日志系统
   * 3. 初始化核心服务（MessageBus、OrgPrimitives、ArtifactStore、PromptLoader、LlmClient）
   * 4. 加载系统提示词
   * 5. 初始化辅助服务（HttpClient、WorkspaceManager、CommandExecutor、ContactManager）
   * 6. 初始化工具组管理器
   * 7. 初始化模块加载器并加载模块
   * 8. 初始化 LLM 服务注册表和模型选择器
   * 9. 初始化内容适配器和内容路由器
   * 10. 配置对话历史管理
   * 11. 恢复智能体实例
   * 12. 加载对话历史
   * 13. 初始化浏览器 JavaScript 执行器
   *
   * @returns {Promise<void>}
   */
  async init() {
    // 优先使用外部传入的配置对象，否则使用配置服务加载
    if (!this._passedConfig) {
      if (!this._configService) {
        throw new Error('必须提供 config 对象或 configService 实例');
      }
      this.config = await this._configService.loadApp({ dataDir: this.dataDir });
    } else {
      this.config = this._passedConfig;
    }
    this.maxSteps = this.config.maxSteps ?? this.maxSteps;
    this.maxToolRounds = this.config.maxToolRounds ?? this.maxToolRounds;
    this.idleWarningMs = this.config.idleWarningMs ?? this.idleWarningMs;
    this.loggerRoot = new Logger(normalizeLoggingConfig(this.config.logging));
    this.log = this.loggerRoot.forModule('runtime');

    // 更新 RuntimeState 的 logger
    this._state.log = this.log;

    // 更新 RuntimeEvents 的 logger
    this._events.log = this.log;

    void this.log.info('运行时初始化开始', {
      maxSteps: this.maxSteps,
      maxToolRounds: this.maxToolRounds,
      idleWarningMs: this.idleWarningMs,
    });

    this.bus = new MessageBus({
      logger: this.loggerRoot.forModule('bus'),
      getAgentStatus: (agentId) => this._state.getAgentComputeStatus(agentId),
      isAgentActivelyProcessing: (agentId) => this._state.isAgentActivelyProcessing(agentId),
      onInterruptionNeeded: (agentId, message) => this.handleMessageInterruption(agentId, message),
      onAgentRecover: (agentId) => this._handleAgentRecover(agentId),
    });
    this.artifacts = new ArtifactStore({
      artifactsDir: this.config.artifactsDir,
      logger: this.loggerRoot.forModule('artifacts'),
    });
    this.prompts = new PromptLoader({
      promptsDir: this.config.promptsDir,
      logger: this.loggerRoot.forModule('prompts'),
    });
    this.org = new OrgPrimitives({
      runtimeDir: this.config.runtimeDir,
      logger: this.loggerRoot.forModule('org'),
    });
    const loadResult = await this.org.loadIfExists();

    // 初始化跨任务权限管理器
    const { CrossTaskPermissionManager } =
      await import('../services/permissions/cross_task_permission_manager.js');
    this.crossTaskPermissionManager = new CrossTaskPermissionManager({
      org: this.org,
      rbac: null, // 可选：如果需要 RBAC 集成
      audit: null, // 可选：如果需要审计日志
    });

    // 第一阶段：恢复不依赖智能体实例的映射数据
    if (loadResult.loaded && loadResult.extraData) {
      const {
        rootTaskAgents,
        rootTaskRoles,
        agentTaskBriefs,
        taskWorkspaces,
        agentLastActivityTime,
        agentMetaById,
      } = loadResult.extraData;

      // 保存活动时间数据，等到智能体恢复后再设置
      this._pendingAgentActivityTime = new Map(agentLastActivityTime);

      // 恢复任务入口智能体映射
      for (const [taskId, agentInfo] of rootTaskAgents) {
        this._rootTaskAgentByTaskId.set(taskId, {
          id: agentInfo.id,
          roleId: agentInfo.roleId,
          roleName: agentInfo.roleName,
        });
      }

      // 兼容旧数据：迁移任务负责人信息
      // 策略：遍历所有缺少 ownerAgentId 的任务，查找关联的智能体
      // 优先级：1. _rootTaskAgentByTaskId 中的智能体 > 2. parentAgentId 为 root 的智能体
      if (this.taskStateManager && this.org) {
        let migratedCount = 0;
        const allTasks = this.taskStateManager.getAllTasks();

        for (const task of allTasks) {
          // 跳过已有负责人的任务
          if (task.ownerAgentId) {
            continue;
          }

          let ownerAgentId = null;
          let ownerRoleId = null;
          let ownerRoleName = null;

          // 策略1：优先使用 _rootTaskAgentByTaskId 中的映射
          const mappedAgent = this._rootTaskAgentByTaskId.get(task.id);
          if (mappedAgent) {
            ownerAgentId = mappedAgent.id;
            ownerRoleId = mappedAgent.roleId;
            ownerRoleName = mappedAgent.roleName;
          } else {
            // 策略2：遍历组织中的智能体，查找 taskId 匹配且 parentAgentId 为 root 的智能体
            const allAgentIds = this.org.listAgentIds();
            for (const agentId of allAgentIds) {
              const agentMeta = this.org.getAgent(agentId);
              if (agentMeta && agentMeta.taskId === task.id) {
                // 检查是否由 root 创建
                if (agentMeta.parentAgentId === 'root') {
                  const agent = this._agents.get(agentId);
                  if (agent) {
                    ownerAgentId = agentId;
                    ownerRoleId = agentMeta.roleId;
                    ownerRoleName = this.org.getRole(agentMeta.roleId)?.name || null;
                    break; // 找到第一个 root 创建的智能体即可
                  }
                }
              }
            }
          }

          // 如果找到候选负责人，更新任务
          if (ownerAgentId) {
            this.taskStateManager.setTaskOwner(task.id, ownerAgentId, ownerRoleId, 'auto');
            migratedCount++;
            void this.log.debug('迁移任务负责人', {
              taskId: task.id,
              ownerId: ownerAgentId,
              ownerRoleId: ownerRoleId,
              ownerRoleName: ownerRoleName,
            });
          }
        }

        if (migratedCount > 0) {
          void this.log.info('任务负责人数据迁移完成', {
            migratedCount,
            totalTasks: allTasks.length,
          });
        }
      }

      // 恢复任务角色映射
      for (const [taskId, roleId] of rootTaskRoles) {
        this._rootTaskRoleByTaskId.set(taskId, roleId);
      }

      // 恢复任务委托书
      for (const { agentId, brief } of agentTaskBriefs) {
        this._agentTaskBriefs.set(agentId, brief);
      }

      // 恢复工作空间映射
      for (const [taskId, workspacePath] of taskWorkspaces) {
        this._taskWorkspaces.set(taskId, workspacePath);
      }

      // 恢复智能体元数据映射（包含 agentName）
      for (const { agentId, meta } of agentMetaById) {
        this._agentMetaById.set(agentId, meta);
      }

      void this.log.info('Runtime 映射数据恢复完成（阶段1）', {
        rootTaskAgents: rootTaskAgents.length,
        rootTaskRoles: rootTaskRoles.length,
        agentTaskBriefs: agentTaskBriefs.length,
        taskWorkspaces: taskWorkspaces.length,
        agentLastActivityTime: agentLastActivityTime.length,
      });
    }
    this.systemBasePrompt = await this.prompts.loadSystemPromptFile('base.txt');
    this.systemComposeTemplate = await this.prompts.loadSystemPromptFile('compose.txt');
    this.systemToolRules = await this.prompts.loadSystemPromptFile('tool_rules.txt');
    // 加载工作空间使用指南（可选，文件不存在时使用空字符串）
    try {
      this.systemWorkspacePrompt = await this.prompts.loadSystemPromptFile('workspace.txt');
    } catch {
      this.systemWorkspacePrompt = '';
      void this.log.debug('工作空间提示词文件不存在，跳过加载');
    }

    // 初始化 LLM 服务注册表（需要先加载，才能获取 apiKey）
    const configDir = this._configService?.configDir ?? 'config';
    this.serviceRegistry = new LlmServiceRegistry({
      configDir: configDir,
      logger: this.loggerRoot.forModule('llm_service_registry'),
    });
    await this.serviceRegistry.load();
    this.agentLoopRegistry = new AgentLoopRegistry({
      serviceRegistry: this.serviceRegistry,
      getSettings: () => this.config.agentLoops,
      getAgentSettings: () => this.config.agents,
    });
    this.org.setAgentLoopBindingResolver((role) =>
      this.agentLoopRegistry.resolveRoleBinding(role.agentId ?? role.agentLoopId, role.llmServiceId)
    );
    const bindingMigration = await this.org.migrateAgentLoopBindings({
      inferLoopIdForService: (serviceId) => this.agentLoopRegistry.inferLoopIdForService(serviceId),
      resolveRoleBinding: (agentLoopId, providerServiceId) =>
        this.agentLoopRegistry.resolveRoleBinding(agentLoopId, providerServiceId),
      persist: false,
    });
    // 旧角色只记了 loop，这里补成具体的 Agent（DSH 即具体模型）。
    const agentMigration = await this.org.migrateRoleAgentBindings({
      resolveRoleBinding: (role) => this.agentLoopRegistry.resolveRoleBinding(
        role.agentId ?? role.agentLoopId,
        role.llmServiceId
      ),
      persist: false,
    });
    if (
      bindingMigration.migratedRoles > 0
      || bindingMigration.migratedAgents > 0
      || agentMigration.migratedRoles > 0
    ) {
      await this._persistRuntimeMappings();
      void this.log.info('旧 Agent Loop 绑定迁移完成', {
        ...bindingMigration,
        migratedRoleAgents: agentMigration.migratedRoles,
      });
    }
    this.agentBackendFactory = new AgentBackendFactory({
      runtime: this,
      dataDir: this.dataDir,
      serviceRegistry: this.serviceRegistry,
      logger: this.loggerRoot.forModule('agent_backends'),
    });
    // Agent 宿主：一个后端一个进程、会话是槽位；运行时只走它的控制方法。
    this.agentHostService = new AgentHostService({
      runtime: this,
      dataDir: this.dataDir,
      logger: this.loggerRoot.forModule('agent_host'),
    });
    this.agentLoopRegistry.register(new ProviderAgentLoop());
    // CLI/DSH 类回路共用 BackendAgentLoop：后端由工厂按服务接入方式创建。
    // 注意 DSH 必须注册，否则 root 绑定 DSH 模型时每条消息都会报
    // agent_loop_adapter_unavailable: dsh。
    for (const loopId of [AGENT_LOOP_IDS.CODEX, AGENT_LOOP_IDS.GROK, AGENT_LOOP_IDS.CLAUDE, AGENT_LOOP_IDS.DSH]) {
      this.agentLoopRegistry.register(
        new BackendAgentLoop({
          id: loopId,
          getBackendForAgent: (agentId, serviceId) =>
            this.agentBackendFactory.getBackendForAgent(agentId, serviceId),
          interruptBackend: (agentId) => this.agentBackendFactory.interrupt(agentId),
        })
      );
    }

    // 从服务注册表中获取第一个可用服务的 apiKey（如果配置中的 apiKey 是占位符）
    let llmConfig = this.config.llm ? { ...this.config.llm } : null;

    void this.log.info('LLM 配置检查', {
      hasConfig: !!llmConfig,
      hasApiKey: !!llmConfig?.apiKey,
      apiKeyValue: llmConfig?.apiKey,
      needsApiKeyFromRegistry: !llmConfig?.apiKey || llmConfig?.apiKey === 'NOT_NEEDED',
    });

    if (llmConfig && (!llmConfig.apiKey || llmConfig.apiKey === 'NOT_NEEDED')) {
      // 获取所有有 apiKey 的服务
      const allServices = this.serviceRegistry.getServices();
      const servicesWithApiKey = allServices.filter((s) => s.apiKey && s.apiKey !== 'NOT_NEEDED');

      void this.log.info('查找有 apiKey 的服务', {
        totalServices: allServices.length,
        servicesWithApiKey: servicesWithApiKey.length,
        serviceIds: servicesWithApiKey.map((s) => s.id),
      });

      if (servicesWithApiKey.length > 0) {
        // 按权重选择（使用简单的权重选择算法）
        const totalWeight = servicesWithApiKey.reduce((sum, s) => sum + (s.weight || 100), 0);
        let random = Math.random() * totalWeight;
        let selectedService = servicesWithApiKey[0];

        for (const service of servicesWithApiKey) {
          random -= service.weight || 100;
          if (random <= 0) {
            selectedService = service;
            break;
          }
        }

        // 使用选定服务的完整配置（baseURL, model, apiKey, groupId 等）
        llmConfig.baseURL = selectedService.baseURL;
        llmConfig.model = selectedService.model;
        llmConfig.apiKey = selectedService.apiKey;
        llmConfig.groupId = selectedService.groupId;
        llmConfig.serviceId = selectedService.id;
        llmConfig.name = selectedService.name;
        llmConfig.maxTokens = selectedService.maxTokens;
        llmConfig.maxConcurrentRequests = selectedService.maxConcurrentRequests;
        llmConfig.capabilities = selectedService.capabilities;
        llmConfig.defaultHeaders = selectedService.defaultHeaders; // 支持自定义请求头（如 Kimi 需要 User-Agent）

        void this.log.info('从 LLM 服务注册表获取完整配置', {
          serviceId: selectedService.id,
          serviceName: selectedService.name,
          baseURL: selectedService.baseURL,
          model: selectedService.model,
          hasGroupId: !!selectedService.groupId,
          apiKeyLength: selectedService.apiKey.length,
        });
      } else {
        void this.log.warn('无法从服务注册表获取有效的 apiKey：没有找到有 apiKey 的服务', {
          totalServices: allServices.length,
        });
      }
    }

    this.llm = llmConfig
      ? new LlmClient({
          ...llmConfig,
          logger: this.loggerRoot.forModule('llm'),
          onRetry: (event) => this._emitLlmRetry(event),
        })
      : null;

    void this.log.info('LLM 客户端初始化完成', {
      hasLlm: !!this.llm,
      llmBaseURL: this.llm?.baseURL,
      llmModel: this.llm?.model,
      hasApiKey: !!this.llm?.apiKey,
    });

    // ==================== Root 智能体 Token 控制初始化 ====================
    // 动态导入模块
    const { TaskHistoryManager } = await import('../runtime/task_history_manager.js');
    const { RootContextBuilder } = await import('../runtime/root_context_builder.js');

    // 初始化任务历史管理器
    this._taskHistoryManager = new TaskHistoryManager({
      llmClient: this.llm,
      logger: this.loggerRoot.forModule('task_history'),
      options: this.config.rootAgent?.tokenControl || {},
    });

    // 初始化 Root 上下文构建器
    this._rootContextBuilder = new RootContextBuilder({
      runtime: this,
      taskHistoryManager: this._taskHistoryManager,
      logger: this.loggerRoot.forModule('root_context'),
      options: this.config.rootAgent?.tokenControl || {},
    });

    void this.log.info('Root 智能体 Token 控制已初始化', {
      enabled: !!this._rootContextBuilder,
      options: this.config.rootAgent?.tokenControl || {},
    });

    this.httpClient = new HttpClient({ logger: this.loggerRoot.forModule('http') });
    // 重新初始化 WorkspaceManager 和 CommandExecutor 带 logger 和 dataDir
    const workspacesDataDir = Array.isArray(this.config.dataDirs)
      ? (this.config.dataDirs.find((d) => d && d.id === 'workspaces')?.absolutePath ?? null)
      : null;
    const workspaceRoot = workspacesDataDir
      ? workspacesDataDir
      : path.resolve(process.cwd(), 'agent-society-data');

    this.workspaceManager = new WorkspaceManager({
      logger: this.loggerRoot.forModule('workspace'),
      dataDir: this.dataDir,
      workspaceRoot,
    });

    // 加载 dataDirs 配置并传递给 WorkspaceManager（历史字段，保留用于展示/兼容）
    if (this.config.dataDirs && Array.isArray(this.config.dataDirs)) {
      this.workspaceManager.setDataDirs(this.config.dataDirs);
      void this.log.info('dataDirs 配置已加载', {
        count: this.config.dataDirs.length,
        dataDirs: this.config.dataDirs.map((d) => ({
          id: d.id,
          name: d.name,
          path: d.absolutePath,
        })),
      });
    }

    await this.workspaceManager.load(); // 加载持久化的工作空间映射
    this.commandExecutor = new CommandExecutor({ logger: this.loggerRoot.forModule('command') });

    // 初始化 MultimodalServiceRegistry
    this.multimodalServiceRegistry = new MultimodalServiceRegistry({
      logger: this.loggerRoot.forModule('multimodal'),
      configDir: 'config',
    });
    await this.multimodalServiceRegistry.load();
    const multimodalStats = this.multimodalServiceRegistry.getStats();
    void this.log.info('多模态服务注册表已初始化', {
      total: multimodalStats.total,
      withKey: multimodalStats.withKey,
      available: multimodalStats.available,
      byCapability: multimodalStats.byCapability,
    });

    // 重新初始化 ContactManager 带 logger
    this.contactManager = new ContactManager({ logger: this.loggerRoot.forModule('contact') });

    // 初始化工具组管理器（带 logger，注册内置工具组）
    this.toolGroupManager = new ToolGroupManager({
      logger: this.loggerRoot.forModule('tool_groups'),
      registerBuiltins: true,
    });
    // 用实际的工具定义更新内置工具组
    this._registerBuiltinToolGroups();

    // 初始化模块加载器并加载配置中启用的模块
    this.moduleLoader = new ModuleLoader({ logger: this.loggerRoot.forModule('modules') });
    // 支持数组格式 (length > 0) 和对象格式 (Object.keys().length > 0)
    const hasModules =
      this.config.modules &&
      ((Array.isArray(this.config.modules) && this.config.modules.length > 0) ||
        (!Array.isArray(this.config.modules) &&
          typeof this.config.modules === 'object' &&
          Object.keys(this.config.modules).length > 0));
    if (hasModules) {
      const moduleResult = await this.moduleLoader.loadModules(this.config.modules, this);
      void this.log.info('模块加载完成', {
        loaded: moduleResult.loaded,
        errors: moduleResult.errors.length,
      });
    }

    // 加载模型选择提示词模板
    let modelSelectorPrompt = '';
    try {
      modelSelectorPrompt = await this.prompts.loadSystemPromptFile('model_selector.txt');
    } catch {
      void this.log.warn('模型选择提示词模板加载失败，模型选择功能将不可用');
    }

    // 初始化模型选择器（使用权重随机选择，支持故障转移和缓存）
    this.modelSelector = new ModelSelector({
      serviceRegistry: this.serviceRegistry,
      logger: this.loggerRoot.forModule('model_selector'),
      enableCache: true,
      enableCircuitBreaker: true,
      enableHealthCheck: false, // 健康检查需要手动启动，避免启动时大量请求
    });
    void this.log.info('模型选择器初始化完成', {
      hasServices: this.serviceRegistry.hasServices(),
      serviceCount: this.serviceRegistry.getServiceCount(),
    });

    // 初始化内容适配器
    this.contentAdapter = new ContentAdapter({
      serviceRegistry: this.serviceRegistry,
      logger: this.loggerRoot.forModule('content_adapter'),
    });

    // 初始化内容路由器
    this.contentRouter = new ContentRouter({
      serviceRegistry: this.serviceRegistry,
      binaryDetector: this.artifacts?.binaryDetector,
      contentAdapter: this.contentAdapter,
      logger: this.loggerRoot.forModule('content_router'),
    });

    void this.log.info('内容路由器初始化完成');

    // 初始化定时任务服务（可选）
    if (this.config.scheduling?.enabled !== false) {
      try {
        this.scheduledTaskService = new ScheduledTaskService({
          logger: this.loggerRoot.forModule('scheduling'),
          dataDir: this.config.scheduling?.dataDir || 'agent-society-data',
        });
        await this.scheduledTaskService.initialize();
        this.scheduledTaskService.setMessageBus(this.bus);
        void this.log.info('定时任务服务初始化完成');
      } catch (err) {
        void this.log.error('定时任务服务初始化失败', {
          error: err.message,
        });
        this.scheduledTaskService = null; // 初始化失败时设为 null
      }
    } else {
      void this.log.info('定时任务服务已禁用');
      this.scheduledTaskService = null;
    }

    // 加载上下文限制配置并更新 ConversationManager
    if (this.config.contextLimit) {
      this._conversationManager.contextLimit = this.config.contextLimit;
      void this.log.info('上下文限制配置已加载', {
        maxTokens: this.config.contextLimit.maxTokens,
        warningThreshold: this.config.contextLimit.warningThreshold,
        criticalThreshold: this.config.contextLimit.criticalThreshold,
        hardLimitThreshold: this.config.contextLimit.hardLimitThreshold,
      });
    }

    // 加载上下文状态提示词模板
    const contextPromptTemplates = {};
    try {
      contextPromptTemplates.contextStatus =
        await this.prompts.loadSystemPromptFile('context_status.txt');
    } catch {
      /* 使用默认值 */
    }
    try {
      contextPromptTemplates.contextExceeded =
        await this.prompts.loadSystemPromptFile('context_exceeded.txt');
    } catch {
      /* 使用默认值 */
    }
    try {
      contextPromptTemplates.contextCritical =
        await this.prompts.loadSystemPromptFile('context_critical.txt');
    } catch {
      /* 使用默认值 */
    }
    try {
      contextPromptTemplates.contextWarning =
        await this.prompts.loadSystemPromptFile('context_warning.txt');
    } catch {
      /* 使用默认值 */
    }

    if (Object.keys(contextPromptTemplates).length > 0) {
      this._conversationManager.setPromptTemplates(contextPromptTemplates);
      void this.log.debug('上下文状态提示词模板已加载', {
        templates: Object.keys(contextPromptTemplates),
      });
    }

    // 配置对话历史持久化目录
    const conversationsDir = path.join(this.config.runtimeDir, 'conversations');
    this._conversationManager.setConversationsDir(conversationsDir);
    this._conversationManager.setLogger(this.loggerRoot.forModule('conversation'));

    // ==================== 初始化系统提示词生成器 ====================
    // 设置系统提示词生成器，用于加载历史消息时的完整性检查
    this._conversationManager.setSystemPromptGenerator(async (agentId) => {
      try {
        // 构建一个基本的上下文对象
        const ctx = this._contextBuilder.buildAgentContext(null);

        // 尝试获取智能体信息
        const agent = this._agents.get(agentId);
        if (agent) {
          ctx.agent = agent;
        }

        // 如果智能体已注册，使用完整的上下文构建
        if (ctx.agent) {
          return this._contextBuilder.buildSystemPromptForAgent(ctx);
        }

        // 如果智能体未注册，返回基础提示词
        return this.systemBasePrompt ?? '你是一个有用的AI助手。';
      } catch (error) {
        void this.log.warn?.('生成系统提示词失败，使用默认值', {
          agentId,
          error: error.message,
        });
        return this.systemBasePrompt ?? '你是一个有用的AI助手。';
      }
    });

    // ==================== 初始化自动压缩管理器 ====================
    try {
      const { AutoCompressionManager } =
        await import('../services/conversation/auto_compression_manager.js');
      const autoCompressionManager = new AutoCompressionManager(
        this._configService,
        this, // 传递 Runtime 引用
        this.loggerRoot.forModule('auto_compression')
      );
      this._conversationManager.setAutoCompressionManager(autoCompressionManager);
      void this.log.info('自动压缩管理器已初始化');
    } catch (error) {
      void this.log.warn('自动压缩管理器初始化失败', { error: error.message });
    }

    // 从持久化的组织状态恢复智能体实例
    await this._restoreAgentsFromOrg();

    // 从持久化存储加载智能体状态（新功能）
    const persistedAgentsCount = await this._agentManager.loadPersistedAgentStates();
    if (persistedAgentsCount > 0) {
      void this.log.info('从持久化存储加载智能体状态', {
        count: persistedAgentsCount,
      });
    }

    // 第二阶段：恢复依赖智能体实例的数据（活动时间）
    if (this._pendingAgentActivityTime && this._pendingAgentActivityTime.size > 0) {
      let restoredCount = 0;
      for (const [agentId, timestamp] of this._pendingAgentActivityTime) {
        // 只恢复存在的智能体的活动时间
        if (this._agents.has(agentId)) {
          this._agentLastActivityTime.set(agentId, timestamp);
          restoredCount++;
        }
      }
      void this.log.info('Runtime 映射数据恢复完成（阶段2）', {
        agentLastActivityTime: restoredCount,
        totalPending: this._pendingAgentActivityTime.size,
      });
      // 清空临时数据
      this._pendingAgentActivityTime = null;
    }

    // 加载持久化的对话历史
    const convResult = await this._conversationManager.loadAllConversations();
    if (convResult.loaded > 0) {
      void this.log.info('对话历史加载完成', {
        loaded: convResult.loaded,
        truncated: convResult.truncated,
        repaired: convResult.repaired,
        errors: convResult.errors.length,
      });
    }

    // ==================== 初始化消息持久化 ====================
    try {
      const { MessageStore } = await import('../services/message/message_store.js');
      this.messageStore = new MessageStore(
        this.config.runtimeDir,
        this.loggerRoot.forModule('message_store')
      );
      await this.messageStore.initialize();

      // 设置 MessageBus 的持久化存储
      this.bus._messageStore = this.messageStore;

      void this.log.info('消息持久化已初始化');
    } catch (error) {
      void this.log.warn('消息持久化初始化失败', { error: error.message });
      this.messageStore = null;
    }

    // ==================== 初始化已处理消息跟踪器 ====================
    try {
      const { ProcessedMessageTracker } =
        await import('../services/message/processed_message_tracker.js');
      this.processedTracker = new ProcessedMessageTracker(
        this.config.runtimeDir,
        this.loggerRoot.forModule('processed_messages')
      );
      await this.processedTracker.initialize();

      // 设置 MessageBus 的已处理消息跟踪器
      this.bus._processedTracker = this.processedTracker;

      void this.log.info('已处理消息跟踪器已初始化', {
        trackedCount: this.processedTracker.getStats().totalProcessed,
      });
    } catch (error) {
      void this.log.warn('已处理消息跟踪器初始化失败', { error: error.message });
      this.processedTracker = null;
    }

    // ==================== 恢复消息队列 ====================
    if (this.messageStore) {
      const restoreResult = await this.bus.restore();
      this._messagesRestoredCount = restoreResult.restored;
      this._restoredAt = new Date().toISOString();
      void this.log.info('消息队列恢复完成', {
        restored: restoreResult.restored,
        skippedProcessed: restoreResult.skippedProcessed,
        errors: restoreResult.errors.length,
      });
    } else {
      this._messagesRestoredCount = 0;
      this._restoredAt = null;
    }

    // ==================== 初始化任务状态管理 ====================
    try {
      const { TaskStateManager } = await import('../services/task/task_state_manager.js');
      this.taskStateManager = new TaskStateManager(
        this.config.runtimeDir,
        this.loggerRoot.forModule('task_state')
      );
      await this.taskStateManager.initialize();

      void this.log.info('任务状态管理已初始化');

      // ==================== 初始化任务恢复服务 ====================
      const { TaskRecoveryService } = await import('../services/task/task_recovery_service.js');
      this.taskRecoveryService = new TaskRecoveryService({
        runtime: this,
        logger: this.loggerRoot.forModule('task_recovery'),
        config: this.config,
      });

      // 设置任务状态变化回调
      this.taskStateManager.onStatusChange((taskId, newStatus, taskState) => {
        this.taskRecoveryService.onTaskStatusChanged(taskId, newStatus, taskState);
      });

      // 自动启动任务恢复服务
      await this.taskRecoveryService.start();
      void this.log.info('任务恢复服务已启动');
    } catch (error) {
      void this.log.warn('任务状态管理初始化失败', { error: error.message });
      this.taskStateManager = null;
    }

    // ==================== 初始化配置文件监听器 ====================
    try {
      const { ConfigWatcher } = await import('../utils/config/config_watcher.js');
      const configPath = path.join(this._configService?.configDir ?? 'config', 'app.json');

      this._configWatcher = new ConfigWatcher(configPath, () => this._onDataDirsConfigChanged(), {
        logger: this.loggerRoot.forModule('config_watcher'),
        debounceMs: 500,
      });

      const started = await this._configWatcher.start();
      if (started) {
        void this.log.info('配置文件监听器已启动', { configPath });
      } else {
        void this.log.warn('配置文件监听器启动失败');
        this._configWatcher = null;
      }
    } catch (error) {
      void this.log.warn('配置文件监听器初始化失败', { error: error.message });
      this._configWatcher = null;
    }

    // ==================== 初始化 LLM 服务配置监听器 ====================
    try {
      const { ConfigWatcher } = await import('../utils/config/config_watcher.js');
      const dotLlmDir = getDotLlmDir();
      try {
        mkdirSync(dotLlmDir, { recursive: true });
      } catch {
        /* ignore */
      }

      this._llmConfigWatcher = new ConfigWatcher(
        dotLlmDir,
        () => this._onLlmServicesConfigChanged(),
        {
          logger: this.loggerRoot.forModule('llm_config_watcher'),
          debounceMs: 1000,
          watchAsDirectory: true,
        }
      );

      const llmStarted = await this._llmConfigWatcher.start();
      if (llmStarted) {
        void this.log.info('LLM 服务配置监听器已启动（~/.llm 目录）', { llmConfigPath: dotLlmDir });
      } else {
        void this.log.warn('LLM 服务配置监听器启动失败');
        this._llmConfigWatcher = null;
      }

      const localLlmPath = path.join(
        this._configService?.configDir ?? path.resolve(process.cwd(), 'config'),
        'llmservices.local.json'
      );
      if (existsSync(localLlmPath)) {
        this._llmLocalConfigWatcher = new ConfigWatcher(
          localLlmPath,
          () => this._onLlmServicesConfigChanged(),
          {
            logger: this.loggerRoot.forModule('llm_local_config_watcher'),
            debounceMs: 1000,
          }
        );
        const localStarted = await this._llmLocalConfigWatcher.start();
        if (!localStarted) {
          this._llmLocalConfigWatcher = null;
        } else {
          void this.log.info('LLM 项目本地配置监听器已启动', { localLlmPath });
        }
      }
    } catch (error) {
      void this.log.warn('LLM 服务配置监听器初始化失败', { error: error.message });
      this._llmConfigWatcher = null;
      this._llmLocalConfigWatcher = null;
    }

    // ==================== 检查未完成任务 ====================
    if (this.taskStateManager) {
      const incompleteTasks = this.taskStateManager.getIncompleteTasks();
      this._tasksRestoredCount = incompleteTasks.length;

      if (incompleteTasks.length > 0) {
        void this.log.warn('发现未完成任务', {
          count: incompleteTasks.length,
          tasks: incompleteTasks.map((t) => ({
            id: t.id,
            objective: t.objective,
            status: t.status,
          })),
        });

        // 检查每个未完成任务的入口智能体是否还存在
        for (const task of incompleteTasks) {
          const entryAgentExists = this._agents.has(task.entryAgentId);
          if (entryAgentExists) {
            void this.log.info('未完成任务入口智能体仍存在，任务可继续', {
              taskId: task.id,
              entryAgentId: task.entryAgentId,
              status: task.status,
            });
          } else {
            void this.log.warn('未完成任务入口智能体不存在', {
              taskId: task.id,
              entryAgentId: task.entryAgentId,
              status: task.status,
            });
          }
        }

        // 获取可恢复任务（有检查点的任务）
        const resumableTasks = this.taskStateManager.getResumableTasks();
        if (resumableTasks.length > 0) {
          void this.log.info('发现可恢复任务（有检查点）', {
            count: resumableTasks.length,
            tasks: resumableTasks.map((t) => ({
              id: t.id,
              summary: t.checkpoint?.summary,
            })),
          });
        }
      }
    } else {
      this._tasksRestoredCount = 0;
    }

    // 初始化浏览器 JavaScript 执行器
    await this._browserJsExecutor.init();

    // ==================== 初始化记忆系统 ====================
    try {
      const { MemorySystem } = await import('../services/memory/index.js');
      this.memorySystem = new MemorySystem({
        agentsDir: path.join(this.config.runtimeDir, 'agents'),
        runtime: this,
      });
      void this.log.info('记忆系统已初始化', {
        agentsDir: path.join(this.config.runtimeDir, 'agents'),
      });
    } catch (error) {
      void this.log.warn('记忆系统初始化失败', { error: error.message });
    }

    // ==================== 初始化智能体匹配服务 ====================
    try {
      const { AgentMatchingService } = await import('../services/agent-matching/index.js');
      this.matchingService = new AgentMatchingService(this);
      void this.log.info('智能体匹配服务已初始化');
    } catch (error) {
      void this.log.warn('智能体匹配服务初始化失败', { error: error.message });
    }

    void this.log.info('运行时初始化完成', {
      agents: this._agents.size,
      browserJsExecutorAvailable: this._browserJsExecutor.isBrowserAvailable(),
      memorySystemAvailable: !!this.memorySystem,
      matchingServiceAvailable: !!this.matchingService,
    });

    // ==================== 初始化智能体清理和归档服务 ====================
    try {
      // 1. 初始化归档服务
      const { AgentArchiveService } = await import('../services/agent/agent_archive_service.js');
      const archiveService = new AgentArchiveService({
        runtime: this,
        logger: this.loggerRoot.forModule('agent_archive'),
        config: this.config.agentArchive || {},
      });
      await archiveService.initialize();

      // 2. 初始化清理服务（依赖归档服务）
      const { AgentCleanupService } = await import('../services/agent/agent_cleanup_service.js');
      this.agentCleanupService = new AgentCleanupService({
        runtime: this,
        logger: this.loggerRoot.forModule('agent_cleanup'),
        config: this.config.agentCleanup || {},
      });

      // 3. 设置归档服务到清理服务
      this.agentCleanupService.setArchiveService(archiveService);

      // 4. 启动清理服务（监听任务完成并自动归档）
      if (this.config.agentCleanup?.enabled !== false) {
        await this.agentCleanupService.start();
        void this.log.info('智能体归档服务已启动', {
          mode: 'immediate_archive',
          description: '任务完成时立即归档智能体',
        });
      } else {
        void this.log.info('智能体归档服务已禁用');
      }
    } catch (error) {
      void this.log.warn('智能体归档服务初始化失败', { error: error.message });
      this.agentCleanupService = null;
    }
  }

  /**
   * 从组织状态恢复智能体实例到内存中。
   * 在服务器重启后调用，确保之前创建的智能体能够继续处理消息。
   * @returns {Promise<void>}
   */
  async _restoreAgentsFromOrg() {
    return await this._lifecycle.restoreAgentsFromOrg();
  }

  /**
   * 持久化 Runtime 映射数据到 org.json
   * 应在修改映射数据后调用，以确保数据不会因重启而丢失
   * @returns {Promise<void>}
   */
  async _persistRuntimeMappings() {
    try {
      await this.org.persist({
        rootTaskAgents: this._rootTaskAgentByTaskId,
        rootTaskRoles: this._rootTaskRoleByTaskId,
        agentTaskBriefs: this._agentTaskBriefs,
        taskWorkspaces: this._taskWorkspaces,
        agentLastActivityTime: this._agentLastActivityTime,
        agentMetaById: this._agentMetaById,
      });
    } catch (error) {
      void this.log?.error?.('持久化 Runtime 映射数据失败', { error: error.message });
    }
  }

  /**
   * 注册某个角色名对应的行为工厂。
   * @param {string} roleName
   * @param {(ctx: any) => Function} behaviorFactory
   */
  registerRoleBehavior(roleName, behaviorFactory) {
    this._lifecycle.registerRoleBehavior(roleName, behaviorFactory);
  }

  /**
   * 向运行时注册一个智能体实例。
   * @param {Agent} agent
   */
  registerAgentInstance(agent) {
    this._lifecycle.registerAgentInstance(agent);
  }

  /**
   * 列出当前运行时已注册的智能体实例（仅用于对外选择/检索）。
   * @returns {{id:string, roleId:string, roleName:string}[]}
   */
  listAgentInstances() {
    return this._lifecycle.listAgentInstances();
  }

  /**
   * 获取指定智能体的状态信息。
   * @param {string} agentId
   * @returns {{id:string, roleId:string, roleName:string, parentAgentId:string|null, status:string, queueDepth:number, conversationLength:number}|null}
   */
  getAgentStatus(agentId) {
    return this._lifecycle.getAgentStatus(agentId);
  }

  /**
   * 获取所有智能体的队列深度。
   * @returns {{agentId:string, queueDepth:number}[]}
   */
  getQueueDepths() {
    return this._lifecycle.getQueueDepths();
  }

  /**
   * 根据角色创建并注册智能体实例。
   * @param {{roleId:string, parentAgentId?:string}} input
   * @returns {Promise<Agent>}
   */
  async spawnAgent(input) {
    return await this._lifecycle.spawnAgent(input);
  }

  /**
   * 以“调用者智能体”身份创建子级智能体：parentAgentId 由系统自动填充。
   * @param {string} callerAgentId
   * @param {{roleId:string, parentAgentId?:string}} input
   * @returns {Promise<Agent>}
   */
  async spawnAgentAs(callerAgentId, input) {
    return await this._lifecycle.spawnAgentAs(callerAgentId, input);
  }

  /**
   * 通过祖先链查找智能体的工作空间ID。
   * 从当前智能体开始向上查找，直到找到第一个有工作空间的祖先。
   * @param {string} agentId
   * @returns {string|null} 工作空间ID，如果没有则返回 null
   */
  findWorkspaceIdForAgent(agentId) {
    return this._lifecycle.findWorkspaceIdForAgent(agentId);
  }

  /**
   * 中止智能体的 LLM 调用。
   * @param {string} agentId - 智能体ID
   * @returns {{ok: boolean, agentId: string, aborted: boolean}} 中止结果
   */
  abortAgentLlmCall(agentId) {
    return this._lifecycle.abortAgentLlmCall(agentId);
  }

  /**
   * 启动常驻异步消息循环（不阻塞调用者）。
   * @returns {Promise<void>}
   */
  async startProcessing() {
    // 委托给 RuntimeMessaging 处理
    return await this._messaging.startProcessing();
  }

  /**
   * 运行消息循环直到消息耗尽或达到步数上限。
   * @returns {Promise<void>}
   */
  async run() {
    // 委托给 RuntimeMessaging 处理
    return await this._messaging.run();
  }

  /**
   * 注册内置工具组的实际工具定义。
   * 在 init() 中调用，用实际的工具定义替换 ToolGroupManager 中的占位符。
   * @private
   */
  _registerBuiltinToolGroups() {
    this._tools.registerBuiltinToolGroups();
  }

  /**
   * 获取指定智能体可用的工具定义。
   * 根据智能体角色配置的工具组返回相应的工具定义。
   * @param {string} agentId - 智能体ID
   * @returns {any[]} 工具定义列表
   */
  getToolDefinitionsForAgent(agentId) {
    return this._tools.getToolDefinitionsForAgent(agentId);
  }

  /**
   * 检查工具是否对指定智能体可用。
   * @param {string} agentId - 智能体ID
   * @param {string} toolName - 工具名称
   * @returns {Promise<boolean>}
   */
  async isToolAvailableForAgent(agentId, toolName) {
    return await this._tools.isToolAvailableForAgent(agentId, toolName);
  }

  /**
   * 返回可供 LLM 工具调用的工具定义（OpenAI tools schema）。
   * @returns {any[]}
   */
  /**
   * 生成工具组可选值的描述文本。
   * 从 toolGroupManager 动态获取所有已注册的工具组。
   * @returns {string}
   */
  _generateToolGroupsDescription() {
    return this._tools.generateToolGroupsDescription();
  }

  getToolDefinitions() {
    return this._tools.getToolDefinitions();
  }

  /**
   * 执行一次工具调用并返回可序列化结果。
   * 
   * 本方法将工具执行委托给 ToolExecutor 子模块，避免代码重复。
   * 
   * @param {any} ctx - 智能体上下文
  }

  /**
   * 执行一次工具调用并返回可序列化结果。
   * 
   * 本方法将工具执行委托给 ToolExecutor 子模块，避免代码重复。
   * 
   * @param {any} ctx - 智能体上下文
   * @param {string} toolName - 工具名称
   * @param {any} args - 工具参数
   * @returns {Promise<any>} 执行结果
   */
  async executeToolCall(ctx, toolName, args) {
    return await this._tools.executeToolCall(ctx, toolName, args);
  }

  /**
   * 使用 LLM 处理一条消息，并通过工具调用驱动平台动作。
   * @param {any} ctx
   * @param {any} message
   * @returns {Promise<void>}
   */
  async _handleWithLlm(ctx, message) {
    return await this._llm.handleWithLlm(ctx, message);
  }

  /**
   * 向父智能体发送错误通知的统一方法，同时触发全局错误事件。
   * @param {string} agentId - 当前智能体ID
   * @param {any} originalMessage - 原始消息
   * @param {{errorType: string, message: string, [key: string]: any}} errorInfo - 错误信息
   * @returns {Promise<void>}
   * @private
   */
  async _sendErrorNotificationToParent(agentId, originalMessage, errorInfo) {
    // 委托给 LlmHandler 处理
    return await this._llmHandler.sendErrorNotificationToParent(
      agentId,
      originalMessage,
      errorInfo
    );
  }

  /**
   * 生成当前智能体的 system prompt（包含工具调用规则）。
   * @param {any} ctx
   * @returns {string}
   */
  _buildSystemPromptForAgent(ctx) {
    // 委托给 RuntimeLlm 处理
    return this._llm.buildSystemPromptForAgent(ctx);
  }

  /**
   * 将运行时消息格式化为 LLM 可理解的文本输入。
   * @param {any} ctx - 智能体上下文
   * @param {any} message - 消息对象
   * @returns {string}
   */
  _formatMessageForLlm(ctx, message) {
    // 委托给 RuntimeLlm 处理
    return this._llm.formatMessageForLlm(ctx, message);
  }

  /**
   * 获取发送者信息（用于消息格式化）
   * @param {string} senderId - 发送者ID
   * @returns {{role: string}|null}
   */
  _getSenderInfo(senderId) {
    // 委托给 RuntimeLlm 处理
    return this._llm.getSenderInfo(senderId);
  }

  /**
   * 获取或创建某个智能体的会话上下文。
   * @param {string} agentId - 智能体ID
   * @param {string} systemPrompt - 系统提示词
   * @returns {any[]}
   */
  _ensureConversation(agentId, systemPrompt) {
    // 委托给 RuntimeLlm 处理
    return this._llm.ensureConversation(agentId, systemPrompt);
  }

  /**
   * 构建注入给智能体的运行时上下文。
   * @param {Agent} [agent]
   * @returns {any}
   */
  _buildAgentContext(agent) {
    // 委托给 ContextBuilder 处理
    return this._contextBuilder.buildAgentContext(agent);
  }

  /**
   * 设置智能体的运算状态。
   * @param {string} agentId - 智能体ID
   * @param {'idle'|'waiting_llm'|'processing'|'stopping'|'stopped'|'terminating'} status - 新状态
   */
  setAgentComputeStatus(agentId, status) {
    // 委托给 RuntimeState 处理
    this._state.setAgentComputeStatus(agentId, status);
  }

  /**
   * 获取智能体的运算状态。
   * @param {string} agentId - 智能体ID
   * @returns {'idle'|'waiting_llm'|'processing'|'stopping'|'stopped'|'terminating'|null}
   */
  getAgentComputeStatus(agentId) {
    // 委托给 RuntimeState 处理
    return this._state.getAgentComputeStatus(agentId);
  }

  /**
   * 尽力中止指定智能体进行中的 LLM 请求。
   * 注意：`this.llm?.abort(x)` 在 abort 不存在时会变成对 undefined 的调用并抛 TypeError，须用本方法统一处理。
   * 当前 {@link LlmClient} 可能未实现 abort；若存在 concurrencyController 则异步触发 cancelRequest。
   * @param {string} agentId
   * @returns {boolean} 是否认为已发起中止（含 fire-and-forget）
   */
  abortLlmForAgent(agentId) {
    if (!agentId) {
      return false;
    }
    let any = false;
    if (this.agentBackendFactory?.hasBackendForAgent(agentId)) {
      const loopId =
        agentId === 'root'
          ? this.agentLoopRegistry?.getRootLoopId?.()
          : this.org?.getAgent?.(agentId)?.agentLoopId;
      const adapter = loopId ? this.agentLoopRegistry?.getAdapter?.(loopId) : null;
      void adapter?.interrupt?.(agentId).catch(() => false);
      any = true;
    }
    try {
      const seen = new Set();
      const tryClient = (client) => {
        if (!client || seen.has(client)) return;
        seen.add(client);
        if (typeof client.abort === 'function') {
          try {
            if (client.abort(agentId)) any = true;
          } catch (e) {
            const msg = e && typeof e.message === 'string' ? e.message : String(e ?? 'error');
            void this.log?.warn?.('abortLlmForAgent client.abort 异常', { agentId, error: msg });
          }
        }
        const cc = client.concurrencyController;
        if (cc && typeof cc.cancelRequest === 'function') {
          void Promise.resolve(cc.cancelRequest(agentId)).catch(() => {});
          any = true;
        }
      };
      tryClient(this.llm);
      for (const c of this.llmClientPool.values()) tryClient(c);
    } catch (e) {
      const msg = e && typeof e.message === 'string' ? e.message : String(e ?? 'error');
      void this.log?.warn?.('abortLlmForAgent 异常', { agentId, error: msg });
    }
    return any;
  }

  /**
   * 获取指定 LLM 服务的客户端实例。
   * 如果服务不存在或未配置，返回 null。
   * @param {string} serviceId - LLM 服务 ID
   * @returns {LlmClient|null} LlmClient 实例，如果服务不存在则返回 null
   */
  getLlmClientForService(serviceId) {
    if (!serviceId || !this.serviceRegistry) {
      return null;
    }

    // 检查池中是否已有该服务的客户端
    if (this.llmClientPool.has(serviceId)) {
      return this.llmClientPool.get(serviceId);
    }

    // 从服务注册表获取服务配置
    const serviceConfig = this.serviceRegistry.getServiceById(serviceId);
    if (!serviceConfig) {
      void this.log.warn('LLM 服务不存在', { serviceId });
      return null;
    }
    if ((serviceConfig.transport || 'openai-compatible') !== 'openai-compatible') {
      void this.log.warn('CLI 服务不能创建 OpenAI-compatible LlmClient', {
        serviceId,
        transport: serviceConfig.transport,
      });
      return null;
    }

    // 创建新的 LlmClient 实例
    try {
      const client = new LlmClient({
        baseURL: serviceConfig.baseURL,
        model: serviceConfig.model,
        apiKey: serviceConfig.apiKey,
        groupId: serviceConfig.groupId,
        serviceId: serviceConfig.id,
        name: serviceConfig.name,
        maxTokens: serviceConfig.maxTokens,
        maxConcurrentRequests: serviceConfig.maxConcurrentRequests ?? 2,
        capabilities: serviceConfig.capabilities,
        maxGenerationsPerHour: serviceConfig.maxGenerationsPerHour,
        defaultHeaders: serviceConfig.defaultHeaders, // 支持自定义请求头（如 Kimi 需要 User-Agent）
        logger: this.loggerRoot.forModule(`llm_${serviceId}`),
        onRetry: (event) => this._emitLlmRetry(event),
      });

      // 存入池中
      this.llmClientPool.set(serviceId, client);

      void this.log.info('创建 LlmClient 实例', {
        serviceId,
        serviceName: serviceConfig.name,
        model: serviceConfig.model,
      });

      return client;
    } catch (err) {
      const message = err && typeof err.message === 'string' ? err.message : String(err);
      void this.log.error('创建 LlmClient 失败', { serviceId, error: message });
      return null;
    }
  }

  /**
   * 根据模型名称获取对应的 LLM 客户端实例。
   * 如果多个服务使用同一模型，返回权重最高的那个。
   * 如果模型不存在，返回 null。
   * @param {string} modelName - 模型名称（如 "MiniMax-M2.1"）
   * @returns {LlmClient|null} LlmClient 实例，如果模型不存在则返回 null
   */
  getLlmClientForModel(modelName) {
    if (!modelName || !this.serviceRegistry) {
      return null;
    }

    // 获取所有启用的服务
    const services = this.serviceRegistry.getServices();
    if (services.length === 0) {
      void this.log.warn('没有可用的 LLM 服务', { modelName });
      return null;
    }

    // 查找匹配模型名称的服务
    const matchingServices = services.filter(
      (s) => (s.transport || 'openai-compatible') === 'openai-compatible' && s.model === modelName
    );

    if (matchingServices.length === 0) {
      void this.log.warn('未找到匹配模型的 LLM 服务', { modelName });
      return null;
    }

    // 如果有多个匹配，选择权重最高的
    const selectedService = matchingServices.reduce((prev, current) => {
      return (current.weight || 0) > (prev.weight || 0) ? current : prev;
    });

    void this.log.debug('根据模型名称选择 LLM 服务', {
      modelName,
      serviceId: selectedService.id,
      serviceName: selectedService.name,
      weight: selectedService.weight,
    });

    // 使用统一的方法获取客户端
    return this.getLlmClientForService(selectedService.id);
  }

  /**
   * 获取智能体应使用的 LlmClient。
   * 使用 ModelSelector 进行选择，支持智能体级缓存、故障转移和熔断器。
   * @param {string} agentId - 智能体ID
   * @returns {Promise<LlmClient|null>} LlmClient 实例
   */
  async getLlmClientForAgent(agentId) {
    const boundServiceId = this.getLlmServiceIdForAgent(agentId);
    if (boundServiceId) {
      const boundService = this.serviceRegistry?.getServiceById?.(boundServiceId);
      if ((boundService?.transport || 'openai-compatible') !== 'openai-compatible') {
        return null;
      }
      return this.getLlmClientForService(boundServiceId);
    }

    // 普通智能体一旦存在组织元数据，就只能使用创建时快照；快照无效时明确失败，
    // 不再通过 ModelSelector 偷换到角色当前或全局其他 Provider。
    if (agentId !== 'root' && this.org?.getAgent?.(agentId)) {
      return null;
    }

    // 使用 ModelSelector 选择服务
    const selection = await this.modelSelector.selectService(agentId);

    if (!selection.serviceId) {
      void this.log.warn('ModelSelector 未返回可用服务', { agentId, reason: selection.reason });
      return this.llm;
    }

    // 获取选中服务的 LlmClient
    const serviceClient = this.getLlmClientForService(selection.serviceId);
    if (!serviceClient) {
      void this.log.warn('获取选中的 LLM 服务失败', {
        agentId,
        serviceId: selection.serviceId,
      });
      return this.llm;
    }

    // 记录选择信息
    void this.log.debug('ModelSelector 选择 LLM 服务', {
      agentId,
      serviceId: selection.serviceId,
      reason: selection.reason,
      fromCache: selection.fromCache,
      fallback: selection.fallback,
    });

    return serviceClient;
  }

  /**
   * 带故障转移的 LLM 调用
   *
   * 当 LLM 调用失败时，自动切换到备用服务重试
   *
   * @param {string} agentId - 智能体ID
   * @param {Function} callFn - 执行 LLM 调用的函数，接收 LlmClient 作为参数
   * @param {object} options - 选项
   * @param {number} options.maxRetries - 最大重试次数（默认3次）
   * @returns {Promise<any>} LLM 调用结果
   */
  async callLlmWithFallback(agentId, callFn, options = {}) {
    const { maxRetries = 3 } = options;
    const excludedServiceIds = new Set();
    let lastError = null;
    let retryCount = 0;

    while (retryCount <= maxRetries) {
      // 选择服务（排除已失败的服务）
      const selection = await this.modelSelector.selectService(agentId, {
        excludeServiceIds: Array.from(excludedServiceIds),
      });

      if (!selection.serviceId) {
        void this.log.warn('ModelSelector 未返回可用服务', {
          agentId,
          reason: selection.reason,
          retryCount,
          excludedServices: Array.from(excludedServiceIds),
        });
        throw lastError || new Error('没有可用的 LLM 服务');
      }

      // 获取 LLM 客户端
      const llmClient = this.getLlmClientForService(selection.serviceId);
      if (!llmClient) {
        void this.log.warn('获取选中的 LLM 服务失败', {
          agentId,
          serviceId: selection.serviceId,
        });
        excludedServiceIds.add(selection.serviceId);
        lastError = new Error(`无法获取 LLM 客户端: ${selection.serviceId}`);
        retryCount++;
        continue;
      }

      void this.log.info('尝试 LLM 调用', {
        agentId,
        serviceId: selection.serviceId,
        retryCount,
        fromCache: selection.fromCache,
        fallback: selection.fallback,
      });

      try {
        // 执行 LLM 调用
        const result = await callFn(llmClient);

        // 调用成功，记录到 ModelSelector
        await this.modelSelector.recordSuccess(selection.serviceId);

        void this.log.info('LLM 调用成功', {
          agentId,
          serviceId: selection.serviceId,
          retryCount,
        });

        return result;
      } catch (error) {
        lastError = error;
        const shouldFallback = await this.modelSelector.recordFailure(
          selection.serviceId,
          error,
          retryCount
        );

        void this.log.warn('LLM 调用失败', {
          agentId,
          serviceId: selection.serviceId,
          error: error.message,
          shouldFallback,
          retryCount,
        });

        // 如果应该故障转移，将当前服务加入排除列表
        if (shouldFallback) {
          excludedServiceIds.add(selection.serviceId);
          void this.log.info('将失败的服务加入排除列表', {
            agentId,
            excludedServiceId: selection.serviceId,
            totalExcluded: excludedServiceIds.size,
          });
        } else {
          // 不应该故障转移，直接抛出错误
          throw error;
        }

        retryCount++;
      }
    }

    // 所有重试都失败
    void this.log.error('LLM 调用失败，已达到最大重试次数', {
      agentId,
      maxRetries,
      excludedServices: Array.from(excludedServiceIds),
    });

    throw lastError || new Error('LLM 调用失败，已达到最大重试次数');
  }

  /**
   * 获取指定 ID 的 dataDir 配置
   * @param {string} dataDirId - dataDir ID
   * @returns {{id:string, path:string, name:string, description:string, absolutePath:string}|null}
   */
  _getDataDirConfig(dataDirId) {
    if (!dataDirId || !this.workspaceManager) {
      return null;
    }
    return this.workspaceManager.getDataDir(dataDirId);
  }

  /**
   * 获取所有可用的 dataDir 配置
   * @returns {Array<{id:string, name:string, description:string, absolutePath:string}>}
   */
  _getAllDataDirConfigs() {
    if (!this.workspaceManager) {
      return [];
    }
    const dataDirs = this.workspaceManager.getDataDirs();
    return Array.from(dataDirs.values()).map((d) => ({
      id: d.id,
      name: d.name,
      description: d.description,
      absolutePath: d.absolutePath,
    }));
  }

  /**
   * 处理 LLM 服务配置变化
   * @private
   * @returns {Promise<void>}
   */
  async _onLlmServicesConfigChanged() {
    try {
      void this.log.info('LLM 服务配置已更新，重新加载');

      // 重新加载 LLM 服务配置
      const result = await this.serviceRegistry.reloadServices();

      if (result.ok) {
        void this.log.info('LLM 服务配置已重新加载', {
          changes: result.changes,
          total: this.serviceRegistry.getServiceCount(),
        });

        // 通知配置更新
        if (result.changes.added.length > 0) {
          void this.log.info('新增 LLM 服务', { services: result.changes.added });
        }
        if (result.changes.removed.length > 0) {
          void this.log.info('移除 LLM 服务', { services: result.changes.removed });
        }
        if (result.changes.modified.length > 0) {
          void this.log.info('修改 LLM 服务', { services: result.changes.modified });
        }
      } else {
        void this.log.error('LLM 服务配置重新加载失败', { error: result.error });
      }
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('处理 LLM 服务配置变化失败', { error: message });
    }
  }

  /**
   * 处理 dataDirs 配置变化
   * @private
   * @returns {Promise<void>}
   */
  async _onDataDirsConfigChanged() {
    try {
      void this.log.info('dataDirs 配置已更新，重新加载');

      // 重新加载配置
      const newConfig = await this._configService.loadApp({ dataDir: this.dataDir });

      // 更新 WorkspaceManager 的 dataDirs 配置
      if (newConfig.dataDirs && Array.isArray(newConfig.dataDirs)) {
        this.workspaceManager.setDataDirs(newConfig.dataDirs);
        void this.log.info('WorkspaceManager dataDirs 已更新', {
          count: newConfig.dataDirs.length,
        });
      }

      // 更新运行时配置
      this.config.dataDirs = newConfig.dataDirs;
      this.config.defaultDataDir = newConfig.defaultDataDir;

      void this.log.info('dataDirs 配置重新加载完成');
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('重新加载 dataDirs 配置失败', { error: message });
    }
  }

  /**
   * 获取智能体使用的 LLM 服务 ID
   * @param {string} agentId - 智能体ID
   * @returns {string|null} LLM 服务 ID，如果使用默认服务则返回 null
   */
  getLlmServiceIdForAgent(agentId) {
    if (!agentId) {
      return null;
    }

    if (agentId === 'root') {
      try {
        return this.agentLoopRegistry?.resolveRootBinding?.().serviceId ?? null;
      } catch {
        return null;
      }
    }

    const agent = this.org?.getAgent?.(agentId);
    const serviceId = agent?.agentLoopServiceId;
    if (!serviceId) {
      return null;
    }

    // 检查服务是否存在
    if (this.serviceRegistry?.getServiceById?.(serviceId)) {
      return serviceId;
    }

    return null;
  }

  async getAgentBackendForAgent(agentId) {
    return this.agentBackendFactory?.getBackendForAgent(agentId) ?? null;
  }

  bindAgentBackendContext(agentId, ctx, taskId = null) {
    return this.agentBackendFactory?.bindAgentContext(agentId, ctx, taskId) ?? (() => undefined);
  }

  getAgentBackendFallbackServiceId(agentId) {
    return this.agentBackendFactory?.getFallbackServiceIdForAgent(agentId) ?? null;
  }

  /**
   * 重新加载默认 LLM Client。
   * 从配置文件重新读取 LLM 配置并创建新的 LlmClient 实例。
   * @returns {Promise<void>}
   */
  async reloadLlmClient() {
    try {
      // 使用配置服务重新加载配置
      if (!this._configService) {
        throw new Error('配置服务未初始化，无法重新加载');
      }

      const newConfig = await this._configService.loadApp({ dataDir: this.dataDir });

      if (!newConfig.llm) {
        void this.log.warn('配置文件中没有 LLM 配置');
        return;
      }

      // 创建新的 LlmClient 实例
      const newLlmClient = new LlmClient({
        ...newConfig.llm,
        logger: this.loggerRoot.forModule('llm'),
        onRetry: (event) => this._emitLlmRetry(event),
      });

      // 替换旧的 LlmClient
      this.llm = newLlmClient;

      // 更新配置中的 llm 部分
      this.config.llm = newConfig.llm;

      void this.log.info('默认 LLM Client 已重新加载', {
        baseURL: newConfig.llm.baseURL,
        model: newConfig.llm.model,
      });
    } catch (err) {
      const message = err && typeof err.message === 'string' ? err.message : String(err);
      void this.log.error('重新加载 LLM Client 失败', { error: message });
      throw err;
    }
  }

  /**
   * 重新加载 LLM 服务注册表。
   * 从配置文件重新读取服务配置并清空客户端池。
   * @returns {Promise<void>}
   */
  async reloadLlmServiceRegistry() {
    try {
      // 清空现有的客户端池
      this.llmClientPool.clear();
      void this.log.info('LLM 客户端池已清空');

      // 重新加载服务注册表
      if (this.serviceRegistry) {
        const result = await this.serviceRegistry.load();
        void this.log.info('LLM 服务注册表已重新加载', {
          loaded: result.loaded,
          serviceCount: result.services.length,
          errors: result.errors.length,
        });
      } else {
        void this.log.warn('服务注册表未初始化，跳过重新加载');
      }
    } catch (err) {
      const message = err && typeof err.message === 'string' ? err.message : String(err);
      void this.log.error('重新加载 LLM 服务注册表失败', { error: message });
      throw err;
    }
  }

  /**
   * 获取智能体所属的 taskId。
   * 优先从持久化的智能体元数据读取，如果不存在则追溯父链。
   * @param {string} agentId
   * @returns {string|null}
   */
  _getAgentTaskId(agentId) {
    // root 和 user 不属于任何 task
    if (agentId === 'root' || agentId === 'user') {
      return null;
    }

    // 优先从持久化的智能体元数据中读取 taskId
    const orgAgent = this.org.getAgent(agentId);
    if (orgAgent && orgAgent.taskId) {
      return orgAgent.taskId;
    }

    // 如果持久化数据中没有，尝试从内存中的 _rootTaskAgentByTaskId 查找
    // （用于向后兼容和运行时创建的智能体）
    // 查找该智能体是否是某个 task 的入口智能体
    for (const [taskId, agentInfo] of this._rootTaskAgentByTaskId.entries()) {
      if (agentInfo.id === agentId) {
        return taskId;
      }
    }

    // 追溯父链，找到入口智能体
    let currentId = agentId;
    const visited = new Set();

    while (currentId && !visited.has(currentId)) {
      visited.add(currentId);

      // 先检查当前智能体的持久化 taskId
      const currentOrgAgent = this.org.getAgent(currentId);
      if (currentOrgAgent && currentOrgAgent.taskId) {
        return currentOrgAgent.taskId;
      }

      // 检查当前智能体是否是某个 task 的入口智能体（内存映射）
      for (const [taskId, agentInfo] of this._rootTaskAgentByTaskId.entries()) {
        if (agentInfo.id === currentId) {
          return taskId;
        }
      }

      // 获取父智能体
      const meta = this._agentMetaById.get(currentId);
      if (!meta || !meta.parentAgentId || meta.parentAgentId === 'root') {
        break;
      }
      currentId = meta.parentAgentId;
    }

    return null;
  }

  /**
   * 获取智能体对应的 taskId（用于工作空间访问）。
   * 这是 _getAgentTaskId 的别名，用于工具执行时查找工作空间。
   * @param {string} agentId
   * @returns {string|null}
   */
  _getTaskIdForAgent(agentId) {
    return this._getAgentTaskId(agentId);
  }

  /**
   * 执行智能体终止操作。
   * @param {any} ctx
   * @param {{agentId:string, reason?:string}} args
   * @returns {Promise<{ok:boolean, terminatedAgentId?:string, error?:string}>}
   */
  async _executeTerminateAgent(ctx, args) {
    const callerId = ctx.agent?.id ?? null;
    const targetId = args?.agentId;

    if (!callerId) {
      return { error: 'missing_caller_agent' };
    }

    if (!targetId || typeof targetId !== 'string') {
      return { error: 'missing_agent_id' };
    }

    // 验证目标智能体是否存在
    if (!this._agents.has(targetId)) {
      void this.log.warn('terminate_agent 目标智能体不存在', { callerId, targetId });
      return { error: 'agent_not_found', agentId: targetId };
    }

    // 验证是否为子智能体（只能终止自己创建的子智能体）
    const targetMeta = this._agentMetaById.get(targetId);
    if (!targetMeta || targetMeta.parentAgentId !== callerId) {
      void this.log.warn('terminate_agent 权限验证失败：非子智能体', {
        callerId,
        targetId,
        targetParentAgentId: targetMeta?.parentAgentId ?? null,
      });
      return { error: 'not_child_agent', message: '只能终止自己创建的子智能体' };
    }

    void this.log.info('开始终止智能体', { callerId, targetId, reason: args.reason ?? null });

    // 收集所有需要终止的智能体（包括级联终止的子智能体）
    const agentsToTerminate = this._collectDescendantAgents(targetId);
    agentsToTerminate.unshift(targetId); // 将目标智能体放在最前面

    // 对所有智能体执行停止操作（中止 LLM 调用、清空队列）
    for (const agentId of agentsToTerminate) {
      // 设置状态为 stopped（简化状态，只保留 idle 和 stopped）
      this._state.setAgentComputeStatus(agentId, 'stopped');

      // 中止 LLM 调用（避免 llm 存在但 abort 不存在时抛 TypeError）
      const aborted = this.abortLlmForAgent(agentId);
      if (aborted) {
        void this.log.info('终止时中止 LLM 调用', { agentId });
      }

      // 清空消息队列
      const clearedMessages = this.bus?.clearQueue(agentId) ?? [];
      const clearedCount = Array.isArray(clearedMessages) ? clearedMessages.length : 0;
      if (clearedCount > 0) {
        void this.log.info('终止时清空消息队列', { agentId, clearedCount });
      }
    }

    // 清理所有智能体的运行时状态（从子到父的顺序）
    for (const agentId of agentsToTerminate.reverse()) {
      // 清理智能体注册
      this._agents.delete(agentId);

      // 清理会话上下文
      this._conversations.delete(agentId);

      // 删除持久化的对话历史文件
      void this._conversationManager.deletePersistedConversation(agentId);

      // 清理智能体元数据
      this._agentMetaById.delete(agentId);

      // 清理空闲跟踪数据
      this._agentLastActivityTime.delete(agentId);
      this._idleWarningEmitted.delete(agentId);

      // 清理运算状态
      this._agentComputeStatus.delete(agentId);
    }

    // 持久化终止事件到组织状态（会自动处理级联终止）
    await this.org.recordTermination(targetId, callerId, args.reason);

    void this.log.info('智能体终止完成', { callerId, targetId });

    // 记录智能体生命周期事件
    void this.loggerRoot.logAgentLifecycleEvent('agent_terminated', {
      agentId: targetId,
      terminatedBy: callerId,
      reason: args.reason ?? null,
    });

    return { ok: true, terminatedAgentId: targetId };
  }

  /**
   * 处理智能体队列中的待处理消息（在终止前调用）。
   * @param {string} agentId
   * @returns {Promise<void>}
   */
  async _drainAgentQueue(agentId) {
    const agent = this._agents.get(agentId);
    if (!agent) return;

    let processedCount = 0;
    const maxDrainMessages = 100; // 防止无限循环

    while (processedCount < maxDrainMessages) {
      const msg = this.bus.receiveNext(agentId);
      if (!msg) break;

      processedCount += 1;
      void this.log.debug('终止前处理消息', {
        agentId,
        messageId: msg.id,
        from: msg.from,
        processedCount,
      });

      try {
        await agent.onMessage(this._buildAgentContext(agent), msg);
      } catch (err) {
        const message =
          err && typeof err.message === 'string' ? err.message : String(err ?? 'unknown error');
        void this.log.error('终止前消息处理失败', { agentId, messageId: msg.id, message });
      }
    }

    if (processedCount > 0) {
      void this.log.info('终止前消息处理完成', { agentId, processedCount });
    }
  }

  /**
   * 收集指定智能体的所有后代智能体 ID（用于级联终止）。
   * @param {string} parentId - 父智能体 ID
   * @returns {string[]} 后代智能体 ID 数组
   */
  _collectDescendantAgents(parentId) {
    const descendants = [];

    // 遍历所有智能体，找到直接子智能体
    for (const [agentId, meta] of this._agentMetaById) {
      if (meta.parentAgentId === parentId) {
        descendants.push(agentId);
        // 递归收集孙子智能体
        const grandchildren = this._collectDescendantAgents(agentId);
        descendants.push(...grandchildren);
      }
    }

    return descendants;
  }

  /**
   * 级联停止所有子智能体。
   * @param {string} parentAgentId - 父智能体 ID
   * @returns {string[]} 被停止的智能体 ID 列表
   */
  _cascadeStopAgents(parentAgentId) {
    return this._lifecycle.cascadeStopAgents(parentAgentId);
  }

  /**
   * 执行 spawn_agent_with_task：创建智能体并立即发送任务消息。
   * @param {any} ctx
   * @param {{roleId:string, taskBrief:object, initialMessage:object}} args
   * @returns {Promise<{id?:string, roleId?:string, roleName?:string, messageId?:string, error?:string}>}
   */
  async _executeSpawnAgentWithTask(ctx, args) {
    const creatorId = ctx.agent?.id ?? null;
    if (!creatorId) {
      return { error: 'missing_creator_agent' };
    }

    // 验证 initialMessage 参数
    if (!args.initialMessage || typeof args.initialMessage !== 'object') {
      return { error: 'missing_initial_message', message: 'initialMessage 是必填参数' };
    }

    // 直接使用底层的 spawnAgentAs 方法创建智能体
    try {
      const agent = await this.spawnAgentAs(creatorId, {
        roleId: args.roleId,
        taskBrief: args.taskBrief,
      });

      const newAgentId = agent.id;
      const taskId = ctx.currentMessage?.taskId ?? null;

      // 构建任务消息 payload
      const messagePayload = {
        message_type: args.initialMessage.message_type ?? 'task_assignment',
        ...args.initialMessage,
      };

      // 发送任务消息给新创建的智能体
      const sendResult = this.bus.send({
        to: newAgentId,
        from: creatorId,
        taskId,
        payload: messagePayload,
      });

      void this.log.info('spawn_agent_with_task 完成', {
        creatorId,
        newAgentId,
        roleId: agent.roleId,
        roleName: agent.roleName,
        messageId: sendResult.messageId,
        taskId,
      });

      // 记录智能体发送消息的生命周期事件
      void this.loggerRoot.logAgentLifecycleEvent('agent_message_sent', {
        agentId: creatorId,
        messageId: sendResult.messageId,
        to: newAgentId,
        taskId,
      });

      return {
        id: newAgentId,
        roleId: agent.roleId,
        roleName: agent.roleName,
        messageId: sendResult.messageId,
      };
    } catch (error) {
      void this.log.error('spawn_agent_with_task 失败', {
        creatorId,
        roleId: args.roleId,
        error: error.message,
      });
      return { error: 'spawn_failed', message: error.message };
    }
  }

  async _runJavaScriptTool(args, messageId = null, agentId = null) {
    // 使用浏览器 JavaScript 执行器
    // 浏览器执行器会自动处理：
    // - 代码验证
    // - 异步代码支持（Promise/await）
    // - Canvas 绘图和导出
    // - 浏览器不可用时降级到 Node.js 执行
    return await this._browserJsExecutor.execute(args, messageId, agentId);
  }

  _detectBlockedJavaScriptTokens(code) {
    // 使用正则匹配完整单词边界，避免误报（如 "required" 匹配 "require"）
    const patterns = [
      { name: 'require', regex: /\brequire\s*\(/ },
      { name: 'process', regex: /\bprocess\./ },
      { name: 'child_process', regex: /\bchild_process\b/ },
      { name: 'fs', regex: /\bfs\./ },
      { name: 'os', regex: /\bos\./ },
      { name: 'net', regex: /\bnet\./ },
      { name: 'http', regex: /\bhttp\./ },
      { name: 'https', regex: /\bhttps\./ },
      { name: 'dgram', regex: /\bdgram\./ },
      { name: 'worker_threads', regex: /\bworker_threads\b/ },
      { name: 'vm', regex: /\bvm\./ },
      { name: 'import()', regex: /\bimport\s*\(/ },
      { name: 'Deno', regex: /\bDeno\./ },
      { name: 'Bun', regex: /\bBun\./ },
    ];
    const found = [];
    for (const p of patterns) {
      if (p.regex.test(code)) found.push(p.name);
    }
    return found;
  }

  _toJsonSafeValue(value) {
    if (value === undefined) return { value: null };
    try {
      const json = JSON.stringify(value);
      if (json === undefined) return { value: null };
      if (json.length > 200000)
        return { error: 'result_too_large', maxJsonLength: 200000, jsonLength: json.length };
      return { value: JSON.parse(json) };
    } catch (err) {
      const message =
        err && typeof err.message === 'string' ? err.message : String(err ?? 'unknown error');
      return { error: 'non_json_serializable_return', message };
    }
  }

  /**
   * 执行上下文压缩操作。
   * @param {any} ctx
   * @param {{summary:string, keepRecentCount?:number}} args
   * @returns {{ok:boolean, compressed?:boolean, originalCount?:number, newCount?:number, error?:string}}
   */
  _executeCompressContext(ctx, args) {
    const agentId = ctx.agent?.id ?? null;

    if (!agentId) {
      return { ok: false, error: 'missing_agent_id' };
    }

    const summary = args?.summary;
    if (!summary || typeof summary !== 'string') {
      return { ok: false, error: 'invalid_summary' };
    }

    const keepRecentCount = args?.keepRecentCount ?? 10;

    // 获取压缩前的上下文状态
    const beforeStatus = this._conversationManager.getContextStatus(agentId);

    void this.log.info('执行上下文压缩', {
      agentId,
      keepRecentCount,
      summaryLength: summary.length,
      beforeUsedTokens: beforeStatus.usedTokens,
      beforeUsagePercent: (beforeStatus.usagePercent * 100).toFixed(1) + '%',
    });

    const result = this._conversationManager.compress(agentId, summary, keepRecentCount);

    if (result.ok && result.compressed) {
      // 压缩后清除 token 使用统计，等待下次 LLM 调用时重新统计
      this._conversationManager.clearTokenUsage(agentId);

      void this.log.info('上下文压缩完成', {
        agentId,
        originalCount: result.originalCount,
        newCount: result.newCount,
        tokenUsageCleared: true,
      });
    }

    return result;
  }

  /**
   * 刷新任务最后活跃时间（LLM / 工具执行前调用）。
   * 统一走此入口：兼容 taskStateManager 上缺少 touchTask 的旧加载或缓存实例。
   * @param {string|null|undefined} taskId
   */
  _touchTaskActivity(taskId) {
    if (!taskId || typeof taskId !== 'string') return;
    const m = this.taskStateManager;
    if (!m) return;
    if (typeof m.touchTask === 'function') {
      m.touchTask(taskId);
      return;
    }
    if (typeof m.getTask === 'function' && typeof m.updateTask === 'function') {
      const state = m.getTask(taskId);
      if (!state) {
        void this.log?.debug?.('_touchTaskActivity: 任务不存在', { taskId });
        return;
      }
      const now = new Date().toISOString();
      m.updateTask(taskId, { lastActivityAt: now });
    }
  }

  /**
   * 检查智能体上下文长度并在超限时发出警告。
   * @param {string} agentId
   * @returns {{warning:boolean, currentCount?:number, maxCount?:number}}
   */
  _checkContextAndWarn(agentId) {
    // 委托给 RuntimeLlm 处理
    return this._llm.checkContextAndWarn(agentId);
  }

  /**
   * 更新智能体的最后活动时间。
   * @param {string} agentId
   */
  async _updateAgentActivity(agentId) {
    this._agentLastActivityTime.set(agentId, Date.now());
    // 重置空闲警告状态
    this._idleWarningEmitted.delete(agentId);

    // 同时更新持久化的元数据
    try {
      await this.org.updateAgentActivity(agentId);
    } catch (error) {
      void this.log?.warn?.('更新智能体活动时间失败', { agentId, error: error.message });
    }
  }

  /**
   * 获取智能体的最后活动时间。
   * @param {string} agentId
   * @returns {number|null} 时间戳（毫秒），如果智能体不存在则返回null
   */
  getAgentLastActivityTime(agentId) {
    return this._agentLastActivityTime.get(agentId) ?? null;
  }

  /**
   * 获取智能体的空闲时长（毫秒）。
   * @param {string} agentId
   * @returns {number|null} 空闲时长（毫秒），如果智能体不存在则返回null
   */
  getAgentIdleTime(agentId) {
    const lastActivity = this._agentLastActivityTime.get(agentId);
    if (lastActivity === undefined) {
      return null;
    }
    return Date.now() - lastActivity;
  }

  /**
   * 检查所有智能体的空闲状态，对超过配置时长的智能体发出警告。
   * @returns {{agentId:string, idleTimeMs:number}[]} 空闲超时的智能体列表
   */
  checkIdleAgents() {
    const idleAgents = [];
    const now = Date.now();

    for (const agentId of this._agents.keys()) {
      const lastActivity = this._agentLastActivityTime.get(agentId);
      if (lastActivity === undefined) continue;

      const idleTimeMs = now - lastActivity;
      if (idleTimeMs > this.idleWarningMs) {
        idleAgents.push({ agentId, idleTimeMs });

        // 只在首次超时时发出警告
        if (!this._idleWarningEmitted.has(agentId)) {
          this._idleWarningEmitted.add(agentId);
          void this.log.warn('智能体空闲超时', {
            agentId,
            idleTimeMs,
            idleWarningMs: this.idleWarningMs,
          });
        }
      }
    }

    return idleAgents;
  }

  /**
   * 设置空闲警告阈值（毫秒）。
   * @param {number} ms
   */
  setIdleWarningMs(ms) {
    this.idleWarningMs = ms;
  }

  /**
   * 设置优雅关闭处理。
   * 监听 SIGINT 和 SIGTERM 信号，执行优雅关闭流程。
   * 第一次 Ctrl+C 触发优雅关闭，第二次 Ctrl+C 强制退出。
   * @param {{httpServer?:any, shutdownTimeoutMs?:number}} [options]
   * @returns {void}
   */
  setupGracefulShutdown(options = {}) {
    if (this._forceExit) {
      process.exit(1);
    }
    const httpServer = options.httpServer ?? null;
    const shutdownTimeoutMs = options.shutdownTimeoutMs ?? 30000;

    // 防止重复设置
    if (this._gracefulShutdownSetup) {
      void this.log.warn('优雅关闭已设置，跳过重复设置');
      return;
    }
    this._gracefulShutdownSetup = true;
    this._httpServerRef = httpServer;
    this._shutdownTimeoutMs = shutdownTimeoutMs;
    this._isShuttingDown = false;
    this._forceExit = false;
    this._shutdownStartTime = null;

    const shutdown = async (signal) => {
      // 如果已经在关闭中，第二次信号强制退出
      if (this._isShuttingDown) {
        this._forceExit = true;
        void this.log.warn('收到第二次关闭信号，强制退出', { signal });
        process.stdout.write('\n强制退出...\n');
        process.exit(1);
      }
      this._isShuttingDown = true;
      this._shutdownStartTime = Date.now();

      process.stdout.write('\n正在优雅关闭，再按一次 Ctrl+C 强制退出...\n');

      void this.log.info('收到关闭信号，开始优雅关闭', { signal });

      // 步骤1: 停止接收新消息
      this._stopRequested = true;
      void this.log.info('已停止接收新消息');

      // 步骤2: 等待当前处理完成（最多 shutdownTimeoutMs）
      const waitStart = Date.now();
      while (this._processingLoopPromise && Date.now() - waitStart < shutdownTimeoutMs) {
        await new Promise((r) => setTimeout(r, 100));
      }

      const waitDuration = Date.now() - waitStart;
      const timedOut = this._processingLoopPromise !== null;
      if (timedOut) {
        void this.log.warn('等待处理完成超时', {
          waitDuration,
          shutdownTimeoutMs,
        });
      } else {
        void this.log.info('当前处理已完成', { waitDuration });
      }

      // 步骤3: 持久化状态
      try {
        await this.org.persist();
        void this.log.info('组织状态持久化完成');
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('组织状态持久化失败', { error: message });
      }

      // 步骤3.5: 持久化所有对话历史
      try {
        await this._conversationManager.flushAll();
        void this.log.info('对话历史持久化完成');
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('对话历史持久化失败', { error: message });
      }

      // 步骤4: 关闭 HTTP 服务器
      if (this._httpServerRef) {
        try {
          await this._httpServerRef.stop();
          void this.log.info('HTTP服务器已关闭');
        } catch (err) {
          const message = err && typeof err.message === 'string' ? err.message : String(err);
          void this.log.error('HTTP服务器关闭失败', { error: message });
        }
      }

      // 步骤4.6: 停止配置文件监听器
      if (this._configWatcher) {
        try {
          this._configWatcher.stop();
          void this.log.info('配置文件监听器已停止');
        } catch (err) {
          const message =
            err && typeof err === 'object' && 'message' in err ? err.message : String(err);
          void this.log.error('停止配置文件监听器失败', { error: message });
        }
      }

      // 停止 LLM 服务配置监听器
      if (this._llmConfigWatcher) {
        try {
          this._llmConfigWatcher.stop();
          void this.log.info('LLM 服务配置监听器已停止');
        } catch (err) {
          const message =
            err && typeof err === 'object' && 'message' in err ? err.message : String(err);
          void this.log.error('停止 LLM 服务配置监听器失败', { error: message });
        }
      }
      if (this._llmLocalConfigWatcher) {
        try {
          this._llmLocalConfigWatcher.stop();
          void this.log.info('LLM 项目本地配置监听器已停止');
        } catch (err) {
          const message =
            err && typeof err === 'object' && 'message' in err ? err.message : String(err);
          void this.log.error('停止 LLM 项目本地配置监听器失败', { error: message });
        }
      }

      // 步骤4.7: 停止智能体清理服务
      if (this.agentCleanupService) {
        try {
          await this.agentCleanupService.stop();
          void this.log.info('智能体清理服务已停止');
        } catch (err) {
          const message =
            err && typeof err === 'object' && 'message' in err ? err.message : String(err);
          void this.log.error('停止智能体清理服务失败', { error: message });
        }
      }

      // 步骤5: 记录关闭摘要
      const pendingCount = this.bus.getPendingCount();
      const processedAgents = this._agents.size;
      const shutdownDuration = Date.now() - this._shutdownStartTime;

      void this.log.info('关闭完成', {
        signal,
        shutdownDuration,
        pendingMessages: pendingCount,
        activeAgents: processedAgents,
        timedOut,
      });

      // 退出进程
      process.exit(0);
    };

    // 注册信号处理器
    process.on('SIGINT', () => shutdown('SIGINT'));
    process.on('SIGTERM', () => shutdown('SIGTERM'));

    void this.log.info('优雅关闭处理已设置', { shutdownTimeoutMs });
  }

  /**
   * 检查是否正在关闭中。
   * @returns {boolean}
   */
  isShuttingDown() {
    return this._isShuttingDown ?? false;
  }

  /**
   * 获取关闭状态信息。
   * @returns {{isShuttingDown:boolean, shutdownStartTime:number|null, shutdownTimeoutMs:number|null}}
   */
  getShutdownStatus() {
    return {
      isShuttingDown: this._isShuttingDown ?? false,
      shutdownStartTime: this._shutdownStartTime ?? null,
      shutdownTimeoutMs: this._shutdownTimeoutMs ?? null,
    };
  }

  /**
   * 手动触发优雅关闭（用于测试或程序化关闭）。
   * @param {{signal?:string}} [options]
   * @returns {Promise<{ok:boolean, pendingMessages:number, activeAgents:number, shutdownDuration:number}>}
   */
  async shutdown(options = {}) {
    const signal = options.signal ?? 'MANUAL';
    const shutdownTimeoutMs = this._shutdownTimeoutMs ?? 30000;

    // 防止重复触发
    if (this._isShuttingDown) {
      void this.log.info('关闭已在进行中', { signal });
      return {
        ok: false,
        pendingMessages: this.bus.getPendingCount(),
        activeAgents: this._agents.size,
        shutdownDuration: 0,
      };
    }
    this._isShuttingDown = true;
    this._shutdownStartTime = Date.now();

    void this.log.info('开始手动优雅关闭', { signal });

    // 步骤1: 停止接收新消息
    this._stopRequested = true;
    void this.log.info('已停止接收新消息');

    // 步骤2: 等待当前处理完成（最多 shutdownTimeoutMs）
    const waitStart = Date.now();
    while (this._processingLoopPromise && Date.now() - waitStart < shutdownTimeoutMs) {
      await new Promise((r) => setTimeout(r, 100));
    }

    const waitDuration = Date.now() - waitStart;
    const timedOut = this._processingLoopPromise !== null;
    if (timedOut) {
      void this.log.warn('等待处理完成超时', { waitDuration, shutdownTimeoutMs });
    } else {
      void this.log.info('当前处理已完成', { waitDuration });
    }

    // 步骤3: 持久化状态
    try {
      await this.org.persist();
      void this.log.info('组织状态持久化完成');
    } catch (err) {
      const message = err && typeof err.message === 'string' ? err.message : String(err);
      void this.log.error('组织状态持久化失败', { error: message });
    }

    // 步骤3.5: 持久化所有对话历史
    try {
      await this._conversationManager.flushAll();
      void this.log.info('对话历史持久化完成');
    } catch (err) {
      const message = err && typeof err.message === 'string' ? err.message : String(err);
      void this.log.error('对话历史持久化失败', { error: message });
    }

    // 步骤3.6: 正常关闭时清空持久化的消息队列
    if (this.messageStore) {
      try {
        await this.bus.clearPersisted();
        void this.log.info('消息队列已清空');
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('清空消息队列失败', { error: message });
      }
    }

    // 步骤4: 关闭 HTTP 服务器
    if (this._httpServerRef) {
      try {
        await this._httpServerRef.stop();
        void this.log.info('HTTP服务器已关闭');
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('HTTP服务器关闭失败', { error: message });
      }
    }

    // 步骤4.4: 停止定时任务服务
    if (this.scheduledTaskService) {
      try {
        await this.scheduledTaskService.shutdown();
        void this.log.info('定时任务服务已关闭');
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('定时任务服务关闭失败', { error: message });
      }
    }

    // 步骤4.5: 停止工具描述自动重新加载
    if (this._toolExecutor?.descriptionLoader) {
      try {
        this._toolExecutor.descriptionLoader.stopAutoReload();
        void this.log.info('工具描述自动重新加载已停止');
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('停止工具描述自动重新加载失败', { error: message });
      }
    }

    // 步骤4.5: 关闭浏览器 JavaScript 执行器
    if (this._browserJsExecutor) {
      try {
        await this._browserJsExecutor.shutdown();
        void this.log.info('浏览器 JavaScript 执行器已关闭');
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('浏览器 JavaScript 执行器关闭失败', { error: message });
      }
    }

    // 步骤4.6: 停止配置文件监听器
    if (this._configWatcher) {
      try {
        this._configWatcher.stop();
        void this.log.info('配置文件监听器已停止');
      } catch (err) {
        const message =
          err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log.error('停止配置文件监听器失败', { error: message });
      }
    }

    // 停止 LLM 服务配置监听器
    if (this._llmConfigWatcher) {
      try {
        this._llmConfigWatcher.stop();
        void this.log.info('LLM 服务配置监听器已停止');
      } catch (err) {
        const message =
          err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log.error('停止 LLM 服务配置监听器失败', { error: message });
      }
    }
    if (this._llmLocalConfigWatcher) {
      try {
        this._llmLocalConfigWatcher.stop();
        void this.log.info('LLM 项目本地配置监听器已停止');
      } catch (err) {
        const message =
          err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log.error('停止 LLM 项目本地配置监听器失败', { error: message });
      }
    }

    // 步骤4.7: 停止智能体清理服务
    if (this.agentCleanupService) {
      try {
        await this.agentCleanupService.stop();
        void this.log.info('智能体清理服务已停止');
      } catch (err) {
        const message =
          err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log.error('停止智能体清理服务失败', { error: message });
      }
    }

    if (this.agentHostService) {
      try {
        await this.agentHostService.close();
        void this.log.info('Agent 宿主已关闭');
      } catch (err) {
        const message = err && err instanceof Error ? err.message : String(err);
        void this.log.error('关闭 Agent 宿主失败', { error: message });
      }
    }

    if (this.agentBackendFactory) {
      try {
        await this.agentBackendFactory.close();
        void this.log.info('CLI Agent 后端已关闭');
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('关闭 CLI Agent 后端失败', { error: message });
      }
    }

    // 步骤5: 记录关闭摘要
    const pendingCount = this.bus.getPendingCount();
    const processedAgents = this._agents.size;
    const shutdownDuration = Date.now() - this._shutdownStartTime;

    void this.log.info('关闭完成', {
      signal,
      shutdownDuration,
      pendingMessages: pendingCount,
      activeAgents: processedAgents,
      timedOut,
    });

    return {
      ok: true,
      pendingMessages: pendingCount,
      activeAgents: processedAgents,
      shutdownDuration,
    };
  }
}
