// @ts-nocheck
/* eslint-disable */
import {
  DEFAULT_MAX_ACTIVE_CHILDREN_PER_AGENT,
  MAX_MAX_ACTIVE_CHILDREN_PER_AGENT,
  MIN_MAX_ACTIVE_CHILDREN_PER_AGENT,
  validateMaxActiveChildrenPerAgent,
} from '../../runtime/concurrency_settings.js';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { mkdir, readFile, appendFile, writeFile, stat, open, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import {
  createNoopModuleLogger,
  formatLocalTime,
  UNIFIED_LOG_FILE_NAME,
  normalizeLoggingConfig,
} from '../../utils/logger/logger.js';
import { TaskAPIHandler } from '../../routes/task_api_handler.js';
import { createExternalModelConfigScanner } from '../llm/external_model_config_scanner.js';
import { listDshModels } from '../llm/dsh_model_catalog.js';
import {
  AGENT_LOOP_IDS,
  ROOT_AGENT_LOOP_IDS,
  acceptsServiceBinding,
  isAgentLoopId,
  isRootAgentLoopId,
  normalizeAgentLoopSettings,
} from '../llm/agent_loops/agent_loop.js';
import { buildRuntimeHealthSummary } from '../monitoring/runtime_health.js';
import { normalizeRoleType, resolveToolGroupsForRole } from '../../core/role_types.js';

/**
 * HTTP服务器组件：提供REST API接口与Agent Society交互。
 *
 * 端点：
 * - POST /api/submit - 提交需求给根智能体
 * - POST /api/send - 发送消息到指定智能体
 * - GET /api/messages/:taskId - 查询任务消息（按taskId）
 * - GET /api/agents - 列出所有智能体（含持久化数据）
 * - GET /api/roles - 列出所有角色及智能体数量（含 toolGroups）
 * - POST /api/roles - 创建带默认 Agent Loop 的角色
 * - GET /api/tool-groups - 获取所有可用工具组列表
 * - POST /api/role/:roleId/tool-groups - 更新角色工具组配置
 * - GET /api/agent-messages/:agentId - 查询智能体消息（按agentId）
 * - GET /api/agent/:agentId/context - 查询智能体上下文与记忆摘要
 * - POST /api/agent/:agentId/context/compress - 手动压缩智能体上下文
 * - GET /api/agent/:agentId/system-prompt - 获取智能体的完整 system prompt
 * - GET /api/org/tree - 获取组织层级树结构
 * - GET /api/org/role-tree - 获取角色从属关系树结构
 * - POST /api/agent/:agentId/custom-name - 设置智能体自定义名称
 * - GET /api/agent-custom-names - 获取所有智能体自定义名称
 * - POST /api/role/:roleId/prompt - 更新角色职责提示词
 * - POST /api/role/:roleId/agent-loop - 更新角色未来智能体的 Agent Loop
 * - GET /api/config/status - 获取配置状态
 * - GET /api/config/llm - 获取 LLM 配置
 * - POST /api/config/llm - 保存 LLM 配置
 * - GET /api/config/llm-services - 获取 LLM 服务列表配置
 * - POST /api/config/llm-services - 添加 LLM 服务
 * - POST /api/config/llm-services/:serviceId - 更新 LLM 服务
 * - POST /api/config/llm-services/:serviceId/start - 启动 CLI 服务常驻进程
 * - POST /api/config/llm-services/:serviceId/stop - 关闭 CLI 服务常驻进程
 * - DELETE /api/config/llm-services/:serviceId - 删除 LLM 服务
 * - GET /api/config/external-models/scan - 扫描外部 Agent 工具模型配置
 * - POST /api/config/external-models/import - 导入用户确认的外部模型配置
 * - POST /api/config/external-models/copy-config - 复制用户确认的外部模型完整配置
 * - GET /api/workspaces - 获取工作空间列表
 * - GET /api/workspaces/:workspaceId - 获取工作空间文件列表
 * - GET /api/workspaces/:workspaceId/file?path=xxx - 获取工作空间文件内容
 * - GET /api/workspaces/:workspaceId/meta - 获取工作空间元信息
 * - GET /web/* - 静态文件服务
 * - GET /artifacts/* - 工件文件服务
 * - GET /workspace-files/:workspaceId/:filePath - 工作空间文件服务
 *
 * 工件管理 API：
 * - GET /api/artifacts - 获取工件列表
 * - GET /api/artifacts/search - 搜索工件
 * - POST /api/artifacts - 创建工件
 * - GET /api/artifacts/:id - 获取单个工件内容
 * - PUT /api/artifacts/:id - 更新工件
 * - DELETE /api/artifacts/:id - 删除工件
 * - GET /api/artifacts/:id/metadata - 获取工件元数据
 * - GET /api/artifacts/:id/versions - 获取版本历史
 * - POST /api/artifacts/:id/versions - 创建新版本
 * - POST /api/artifacts/:id/rollback - 回滚版本
 * - GET /api/artifacts/:id/acl - 获取访问控制列表
 * - PUT /api/artifacts/:id/acl - 更新访问控制
 * - POST /api/artifacts/:id/acl - 更新访问控制
 * - GET /api/artifacts/:id/dependencies - 获取依赖关系
 * - POST /api/artifacts/:id/dependencies - 添加依赖
 */
export class HTTPServer {
  /**
   * @param {{port?:number, society?:any, logger?:any, runtimeDir?:string, artifactsDir?:string, configService?:any, externalModelConfigScannerFactory?:any}} options
   */
  constructor(options = {}) {
    this.port = options.port ?? 6000;
    this.society = options.society ?? null;
    this.log = options.logger ?? createNoopModuleLogger();
    this._server = null;
    this._messagesByTaskId = new Map(); // taskId -> messages[]
    this._isRunning = false;

    // 消息存储相关
    this._runtimeDir = options.runtimeDir ?? null;
    this._artifactsDir = options.artifactsDir ?? null;
    this._messagesByAgent = new Map(); // agentId -> messages[]
    this._messagesById = new Map(); // messageId -> message（用于去重）

    // 自定义名称存储
    this._customNames = new Map(); // agentId -> customName

    // 配置服务
    this._configService = options.configService ?? null;
    this._externalModelConfigScannerFactory =
      options.externalModelConfigScannerFactory ?? createExternalModelConfigScanner;

    // LLM 连接状态跟踪
    this._llmStatus = 'unknown'; // "connected" | "disconnected" | "error" | "unknown"
    this._llmLastError = null;

    // 错误和重试事件存储（用于前端轮询）
    this._recentErrors = []; // 最近的错误事件
    this._recentRetries = []; // 最近的重试事件
    this._maxRecentEvents = 50; // 最多保留的事件数量

    // SSE 客户端连接管理
    this._sseClients = new Set(); // Set<response>

    // 任务 API 处理器
    this._taskHandler = null;
  }

  /**
   * 设置配置服务。
   * @param {any} configService - ConfigService 实例
   */
  setConfigService(configService) {
    this._configService = configService;
  }

  /**
   * 设置 LLM 连接状态。
   * @param {"connected"|"disconnected"|"error"} status - 连接状态
   * @param {string|null} error - 错误消息（仅当 status 为 "error" 时）
   */
  setLlmStatus(status, error = null) {
    this._llmStatus = status;
    this._llmLastError = error;
    void this.log.debug('LLM 状态更新', { status, error });
  }

  /**
   * 设置运行时数据目录。
   * @param {string} runtimeDir
   */
  setRuntimeDir(runtimeDir) {
    this._runtimeDir = runtimeDir;
  }

  /**
   * 设置工件目录。
   * @param {string} artifactsDir
   */
  setArtifactsDir(artifactsDir) {
    this._artifactsDir = artifactsDir;
  }

  /**
   * 获取消息存储目录路径。
   * @returns {string|null}
   */
  _getMessagesDir() {
    if (!this._runtimeDir) return null;
    return path.join(this._runtimeDir, 'web', 'messages');
  }

  /**
   * 获取自定义名称存储文件路径。
   * @returns {string|null}
   */
  _getCustomNamesFilePath() {
    if (!this._runtimeDir) return null;
    return path.join(this._runtimeDir, 'web', 'custom-names.json');
  }

  /**
   * 加载自定义名称配置。
   * @returns {Promise<void>}
   */
  async _loadCustomNames() {
    const filePath = this._getCustomNamesFilePath();
    if (!filePath) return;

    try {
      if (!existsSync(filePath)) {
        return;
      }
      const content = await readFile(filePath, 'utf8');
      const data = JSON.parse(content);
      this._customNames.clear();
      for (const [agentId, customName] of Object.entries(data)) {
        if (customName && typeof customName === 'string') {
          this._customNames.set(agentId, customName);
        }
      }
      void this.log.debug('加载自定义名称', { count: this._customNames.size });
    } catch (err) {
      void this.log.warn('加载自定义名称失败', { error: err.message });
    }
  }

  /**
   * 保存自定义名称配置。
   * @returns {Promise<void>}
   */
  async _saveCustomNames() {
    const filePath = this._getCustomNamesFilePath();
    if (!filePath) return;

    try {
      // 确保目录存在
      const dir = path.dirname(filePath);
      await mkdir(dir, { recursive: true });

      const data = Object.fromEntries(this._customNames);
      await writeFile(filePath, JSON.stringify(data, null, 2), 'utf8');
      void this.log.debug('保存自定义名称', { count: this._customNames.size });
    } catch (err) {
      void this.log.error('保存自定义名称失败', { error: err.message });
      throw err;
    }
  }

  /**
   * 设置智能体自定义名称。
   * @param {string} agentId - 智能体ID
   * @param {string} customName - 自定义名称（空字符串表示清除）
   * @returns {Promise<void>}
   */
  async setCustomName(agentId, customName) {
    if (customName && typeof customName === 'string' && customName.trim()) {
      this._customNames.set(agentId, customName.trim());
    } else {
      this._customNames.delete(agentId);
    }
    await this._saveCustomNames();
  }

  /**
   * 获取智能体自定义名称。
   * @param {string} agentId - 智能体ID
   * @returns {string|null} 自定义名称，如果没有则返回null
   */
  getCustomName(agentId) {
    return this._customNames.get(agentId) || null;
  }

  /**
   * 获取所有自定义名称。
   * @returns {object} agentId -> customName 映射
   */
  getAllCustomNames() {
    return Object.fromEntries(this._customNames);
  }

  /**
   * 确保消息存储目录存在。
   * @returns {Promise<void>}
   */
  async _ensureMessagesDir() {
    const dir = this._getMessagesDir();
    if (dir) {
      await mkdir(dir, { recursive: true });
    }
  }

  /**
   * 从文件加载指定智能体的消息。
   * @param {string} agentId - 智能体ID
   * @returns {Promise<any[]>} 消息列表
   */
  async _loadMessagesForAgent(agentId) {
    // 如果内存中已有，直接返回
    if (this._messagesByAgent.has(agentId)) {
      return this._messagesByAgent.get(agentId);
    }

    const dir = this._getMessagesDir();
    if (!dir) {
      return [];
    }

    const filePath = path.join(dir, `${agentId}.jsonl`);
    const messages = [];
    const localMessageIds = new Set(); // 用于单个智能体内部去重

    try {
      if (!existsSync(filePath)) {
        this._messagesByAgent.set(agentId, messages);
        return messages;
      }

      const content = await readFile(filePath, 'utf8');
      const lines = content.split('\n').filter((line) => line.trim());

      for (const line of lines) {
        try {
          const msg = JSON.parse(line);
          // 去重：只在当前智能体的消息列表内去重，不跨智能体去重
          if (!localMessageIds.has(msg.id)) {
            messages.push(msg);
            localMessageIds.add(msg.id);
            // 同时更新全局索引（用于快速查找）
            this._messagesById.set(msg.id, msg);
          }
        } catch (parseErr) {
          // 跳过解析失败的行，继续加载其他消息
          void this.log.warn('消息解析失败，已跳过', { agentId, error: parseErr.message });
        }
      }

      // 按时间排序
      messages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      this._messagesByAgent.set(agentId, messages);

      void this.log.debug('加载智能体消息', { agentId, count: messages.length });
    } catch (err) {
      void this.log.warn('加载消息文件失败', { agentId, error: err.message });
    }

    return messages;
  }

  /**
   * 追加消息到智能体的消息文件。
   * @param {string} agentId - 智能体ID
   * @param {object} message - 消息对象
   * @returns {Promise<void>}
   */
  async _appendMessageToFile(agentId, message) {
    const dir = this._getMessagesDir();
    if (!dir) return;

    await this._ensureMessagesDir();
    const filePath = path.join(dir, `${agentId}.jsonl`);

    // 安全地序列化消息，处理循环引用
    let line;
    try {
      line = JSON.stringify(message, this._jsonStringifyReplacer()) + '\n';
    } catch (err) {
      void this.log.warn('消息序列化失败，尝试简化对象', {
        agentId,
        error: err.message,
        messageType: message?.type,
      });

      // 尝试简化消息对象，只保留关键字段
      const simplified = {
        type: message?.type,
        timestamp: message?.timestamp,
        errorType: message?.errorType,
        message: message?.message,
      };
      line = JSON.stringify(simplified) + '\n';
    }

    try {
      await appendFile(filePath, line, 'utf8');
    } catch (err) {
      void this.log.error('追加消息到文件失败', { agentId, error: err.message });
    }
  }

  /**
   * JSON.stringify 替换函数，处理循环引用
   * @returns {(key: string, value: any) => any}
   * @private
   */
  _jsonStringifyReplacer() {
    const seen = new WeakSet();
    return (key, value) => {
      // 处理循环引用
      if (typeof value === 'object' && value !== null) {
        if (seen.has(value)) {
          return '[Circular]';
        }
        seen.add(value);
      }

      // 过滤掉函数和特殊对象
      if (typeof value === 'function') {
        return '[Function]';
      }

      return value;
    };
  }

  /**
   * 存储消息到内存和文件。
   * @param {object} message - 消息对象
   * @returns {Promise<void>}
   */
  async _storeMessage(message) {
    // 清理消息对象中的循环引用
    const cleanMessage = this._cleanMessage(message);

    // 检查是否是延迟消息的投递
    const existingMessage = this._messagesById.get(cleanMessage.id);
    if (existingMessage) {
      // 如果是延迟消息投递（有 deliveredAt 字段），需要存储到收件人的消息列表
      if (cleanMessage.deliveredAt && existingMessage.scheduledDeliveryTime) {
        // 创建收件人视角的消息（用实际投递时间作为 createdAt）
        const recipientMessage = {
          ...existingMessage,
          createdAt: cleanMessage.deliveredAt, // 用实际投递时间
          deliveredAt: cleanMessage.deliveredAt,
          scheduledDeliveryTime: undefined, // 收件人不需要看到预计时间
        };
        delete recipientMessage.scheduledDeliveryTime;

        const to = existingMessage.to;
        const from = existingMessage.from;

        // 只存储到收件人的消息列表（发送者已经在发送时存储过了）
        if (to && to !== from) {
          if (!this._messagesByAgent.has(to)) {
            this._messagesByAgent.set(to, []);
          }
          this._messagesByAgent.get(to).push(recipientMessage);
          await this._appendMessageToFile(to, recipientMessage);
        }

        // 更新发送者消息的 deliveredAt 字段
        existingMessage.deliveredAt = cleanMessage.deliveredAt;
        return;
      }
      // 其他情况跳过（真正的重复消息）
      return;
    }

    this._messagesById.set(cleanMessage.id, cleanMessage);

    const { from, to } = cleanMessage;
    const isDelayedMessage = !!cleanMessage.scheduledDeliveryTime;

    // 存储到发送者的消息列表
    if (from) {
      if (!this._messagesByAgent.has(from)) {
        this._messagesByAgent.set(from, []);
      }
      this._messagesByAgent.get(from).push(cleanMessage);
      await this._appendMessageToFile(from, cleanMessage);
    }

    // 存储到接收者的消息列表（如果不同于发送者）
    // 延迟消息在发送时不存储到收件人列表，等投递时再存储
    if (to && to !== from && !isDelayedMessage) {
      if (!this._messagesByAgent.has(to)) {
        this._messagesByAgent.set(to, []);
      }
      this._messagesByAgent.get(to).push(cleanMessage);
      await this._appendMessageToFile(to, cleanMessage);
    }

    // 通知 SSE 客户端有新消息
    this._notifySseClients('message', {
      agentId: from,
      message: cleanMessage,
    });
    if (to && to !== from && !isDelayedMessage) {
      this._notifySseClients('message', {
        agentId: to,
        message: cleanMessage,
      });
    }
  }

  /**
   * 清理消息对象中的循环引用
   * @param {object} message - 原始消息对象
   * @returns {object} 清理后的消息对象
   * @private
   */
  _cleanMessage(message) {
    try {
      // 使用 JSON 序列化/反序列化来去除循环引用
      return JSON.parse(JSON.stringify(message, this._jsonStringifyReplacer()));
    } catch (err) {
      void this.log.warn('清理消息对象失败，使用简化版本', {
        messageId: message?.id,
        error: err.message,
      });

      // 如果序列化失败，返回简化版本
      return {
        id: message?.id,
        type: message?.type,
        from: message?.from,
        to: message?.to,
        payload: message?.payload,
        timestamp: message?.timestamp,
      };
    }
  }

  /**
   * 设置关联的AgentSociety实例。
   * @param {any} society
   */
  setSociety(society) {
    this.society = society;
    // 注册消息监听器，收集所有消息
    if (society) {
      // 监听用户收到的消息（保持原有功能）
      society.onUserMessage((message) => {
        const taskId = message?.taskId;
        if (taskId) {
          if (!this._messagesByTaskId.has(taskId)) {
            this._messagesByTaskId.set(taskId, []);
          }
          this._messagesByTaskId.get(taskId).push({
            id: message.id,
            from: message.from,
            to: message.to ?? 'user',
            taskId: message.taskId,
            payload: message.payload,
            createdAt: message.createdAt,
          });
        }
        // 同时存储到按智能体分组的存储中
        void this._storeMessage({
          id: message.id,
          from: message.from,
          to: message.to ?? 'user',
          taskId: message.taskId,
          payload: message.payload,
          createdAt: message.createdAt,
        });
      });

      // 监听所有消息（如果 society 支持）
      if (typeof society.onAllMessages === 'function') {
        society.onAllMessages((message) => {
          void this._storeMessage({
            id: message.id,
            from: message.from,
            to: message.to,
            taskId: message.taskId,
            payload: message.payload,
            createdAt: message.createdAt,
          });
        });
      }

      // 监听消息总线（如果可访问）
      if (society.runtime && society.runtime.bus) {
        const originalSend = society.runtime.bus.send.bind(society.runtime.bus);
        society.runtime.bus.send = (msg) => {
          const result = originalSend(msg);
          // 存储消息（包含延迟消息的预计到达时间）
          void this._storeMessage({
            id: result.messageId,
            from: msg.from,
            to: msg.to,
            taskId: msg.taskId,
            payload: msg.payload,
            createdAt: formatLocalTime(),
            scheduledDeliveryTime: result.scheduledDeliveryTime ?? null, // 延迟消息的预计到达时间
          });
          return result;
        };

        // 监听延迟消息投递事件（确保前端能看到延迟投递的消息）
        society.runtime.bus.onDelayedDelivery((message) => {
          void this._storeMessage({
            id: message.id,
            from: message.from,
            to: message.to,
            taskId: message.taskId,
            payload: message.payload,
            createdAt: message.createdAt,
            deliveredAt: formatLocalTime(), // 实际投递时间
          });
        });
      }

      // 监听工具调用事件（如果 runtime 支持）
      if (society.runtime && typeof society.runtime.onToolCall === 'function') {
        society.runtime.onToolCall((event) => {
          void this._storeToolCall(event);
        });
      }

      // 监听错误事件（如果 runtime 支持）
      if (society.runtime && typeof society.runtime.onError === 'function') {
        society.runtime.onError((event) => {
          this._storeErrorEvent(event);
        });
      }

      // 监听 LLM 重试事件（如果 runtime 支持）
      if (society.runtime && typeof society.runtime.onLlmRetry === 'function') {
        society.runtime.onLlmRetry((event) => {
          this._storeRetryEvent(event);
        });
      }

      // 注册错误消息存储回调到 runtime
      if (society.runtime) {
        society.runtime._storeErrorMessageCallback = (message) => {
          void this._storeMessage(message);
        };
      }
    }
  }

  /**
   * 存储错误事件。
   * @param {{agentId: string, errorType: string, message: string, timestamp: string, [key: string]: any}} event
   */
  _storeErrorEvent(event) {
    this._recentErrors.push(event);
    // 限制存储数量
    if (this._recentErrors.length > this._maxRecentEvents) {
      this._recentErrors.shift();
    }
    void this.log.info('存储错误事件', {
      agentId: event.agentId,
      errorType: event.errorType,
      message: event.message,
    });
  }

  /**
   * 存储重试事件。
   * @param {{agentId: string, attempt: number, maxRetries: number, delayMs: number, errorMessage: string, timestamp: string}} event
   */
  _storeRetryEvent(event) {
    this._recentRetries.push(event);
    // 限制存储数量
    if (this._recentRetries.length > this._maxRecentEvents) {
      this._recentRetries.shift();
    }
    void this.log.info('存储重试事件', {
      agentId: event.agentId,
      attempt: event.attempt,
      maxRetries: event.maxRetries,
      errorMessage: event.errorMessage,
    });
  }

  /**
   * 获取最近的错误事件（并清除已获取的）。
   * @param {string} [since] - 只返回此时间戳之后的事件
   * @returns {{errors: Array, retries: Array}}
   */
  getRecentEvents(since) {
    let errors = this._recentErrors;
    let retries = this._recentRetries;

    if (since) {
      const sinceTime = new Date(since).getTime();
      errors = errors.filter((e) => new Date(e.timestamp).getTime() > sinceTime);
      retries = retries.filter((e) => new Date(e.timestamp).getTime() > sinceTime);
    }

    return { errors, retries };
  }

  /**
   * 智能体运算状态是否视为「忙碌」
   * @param {string} st
   * @returns {boolean}
   */
  _isAgentComputeBusy(st) {
    const v = (st || 'idle').toLowerCase();
    return (
      v === 'waiting_llm' ||
      v === 'processing' ||
      v === 'stopping' ||
      v === 'terminating' ||
      v === 'running' ||
      v === 'busy'
    );
  }

  /**
   * GET /api/dashboard/stats
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetDashboardStats(res) {
    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }
      const runtime = this.society.runtime;
      const org = runtime.org;
      const persisted = org ? org.listAgents() : [];
      const getCompute = (id) =>
        (typeof runtime.getAgentComputeStatus === 'function'
          ? runtime.getAgentComputeStatus(id)
          : 'idle') || 'idle';

      let busy = 0;
      let idle = 0;
      let terminated = 0;

      const bumpLive = (agentId) => {
        const st = getCompute(agentId);
        if (this._isAgentComputeBusy(st)) {
          busy++;
        } else {
          idle++;
        }
      };

      bumpLive('root');
      bumpLive('user');
      for (const a of persisted) {
        const life = (a.status || '').toLowerCase();
        if (life === 'terminated' || a.terminatedAt) {
          terminated++;
          continue;
        }
        bumpLive(a.id);
      }

      const totalAgents = 2 + persisted.length;
      const tasks =
        runtime.taskStateManager && typeof runtime.taskStateManager.getAllTasks === 'function'
          ? runtime.taskStateManager.getAllTasks()
          : [];

      let completed = 0;
      let failed = 0;
      for (const t of tasks) {
        const s = (t.status || '').toLowerCase();
        if (s === 'completed') {
          completed++;
        } else if (s === 'failed' || s === 'timeout') {
          failed++;
        }
      }
      const denom = completed + failed;
      const successRate = denom > 0 ? Math.round((100 * completed) / denom) : 0;

      this._sendJson(res, 200, {
        data: {
          totalAgents,
          activeAgents: busy,
          idleAgents: idle,
          terminatedAgents: terminated,
          totalTasks: tasks.length,
          completedTasks: completed,
          failedTasks: failed,
          successRate,
          agentStatusDistribution: [
            { name: '忙碌', value: busy },
            { name: '空闲', value: idle },
            { name: '已终止', value: terminated },
          ],
        },
      });
    } catch (err) {
      void this.log.error('仪表盘统计失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * GET /api/dashboard/trends?days=7
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetDashboardTrends(req, res) {
    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }
      const url = new URL(req.url ?? '/', `http://localhost:${this.port}`);
      const days = Math.min(
        30,
        Math.max(1, parseInt(url.searchParams.get('days') || '7', 10) || 7)
      );
      const runtime = this.society.runtime;
      const tasks =
        runtime.taskStateManager && typeof runtime.taskStateManager.getAllTasks === 'function'
          ? runtime.taskStateManager.getAllTasks()
          : [];

      const buckets = [];
      const today = new Date();
      today.setHours(0, 0, 0, 0);
      for (let i = days - 1; i >= 0; i--) {
        const d = new Date(today);
        d.setDate(d.getDate() - i);
        const label = `${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        buckets.push({
          date: label,
          completed: 0,
          failed: 0,
          t0: d.getTime(),
        });
      }

      for (const t of tasks) {
        const s = (t.status || '').toLowerCase();
        if (s !== 'completed' && s !== 'failed' && s !== 'timeout') {
          continue;
        }
        const refRaw =
          s === 'completed' && t.completedAt ? t.completedAt : t.updatedAt || t.createdAt;
        const ref = refRaw ? new Date(refRaw) : new Date();
        const refTime = ref.getTime();
        for (const b of buckets) {
          if (refTime >= b.t0 && refTime < b.t0 + 86400000) {
            if (s === 'completed') {
              b.completed++;
            } else {
              b.failed++;
            }
            break;
          }
        }
      }

      const data = buckets.map(({ t0, ...rest }) => rest);
      this._sendJson(res, 200, { data });
    } catch (err) {
      void this.log.error('仪表盘趋势失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 优先读取 logsDir 根目录下统一日志（platform.log，与 Logger 一致）；若无则回退到历史子目录中的 system.log / structured.log
   * @param {string|null|undefined} logsDir
   * @param {number} maxLinesPerFile
   * @param {string} [unifiedLogFileName] 与 Logger / logging.json 的 logFileName 一致
   * @returns {Promise<object[]>}
   */
  async _readLogFilesTail(logsDir, maxLinesPerFile, unifiedLogFileName = UNIFIED_LOG_FILE_NAME) {
    if (!logsDir || typeof logsDir !== 'string' || !existsSync(logsDir)) {
      return [];
    }
    const unifiedPath = path.join(logsDir, unifiedLogFileName);
    if (existsSync(unifiedPath)) {
      const lines = await this._tailTextFileLines(unifiedPath, maxLinesPerFile);
      const blocks = this._mergeSystemLogPhysicalLines(lines);
      const out = [];
      let lineId = 0;
      const fname = unifiedLogFileName;
      for (const line of blocks) {
        const parsed = this._parseLogFileLine(line, fname);
        if (parsed) {
          parsed.id = `f-${lineId++}`;
          out.push(parsed);
        }
      }
      return out;
    }
    let dirents;
    try {
      dirents = await readdir(logsDir, { withFileTypes: true });
    } catch (err) {
      void this.log.debug('读取日志目录失败', { logsDir, error: err?.message });
      return [];
    }
    const dirs = [];
    for (const e of dirents) {
      if (!e.isDirectory()) continue;
      const p = path.join(logsDir, e.name);
      try {
        const st = await stat(p);
        dirs.push({ path: p, mtime: st.mtimeMs });
      } catch {
        /* skip */
      }
    }
    dirs.sort((a, b) => b.mtime - a.mtime);

    const out = [];
    let lineId = 0;
    for (const { path: runPath } of dirs.slice(0, 4)) {
      for (const fname of ['system.log', 'structured.log']) {
        const fp = path.join(runPath, fname);
        if (!existsSync(fp)) continue;
        const lines = await this._tailTextFileLines(fp, maxLinesPerFile);
        const blocks = fname === 'system.log' ? this._mergeSystemLogPhysicalLines(lines) : lines;
        for (const line of blocks) {
          const parsed = this._parseLogFileLine(line, fname);
          if (parsed) {
            parsed.id = `f-${lineId++}`;
            out.push(parsed);
          }
        }
      }
    }
    return out;
  }

  /**
   * @param {string} filePath
   * @param {number} maxLines
   * @returns {Promise<string[]>}
   */
  async _tailTextFileLines(filePath, maxLines) {
    let st;
    try {
      st = await stat(filePath);
    } catch {
      return [];
    }
    const chunkSize = Math.min(st.size, 384 * 1024);
    const buf = Buffer.alloc(chunkSize);
    const start = Math.max(0, st.size - chunkSize);
    const fh = await open(filePath, 'r');
    try {
      await fh.read(buf, 0, chunkSize, start);
    } finally {
      await fh.close();
    }
    let text = buf.toString('utf8');
    if (start > 0) {
      const i = text.indexOf('\n');
      if (i >= 0) text = text.slice(i + 1);
    }
    const lines = text
      .split('\n')
      .map((l) => l.trimEnd())
      .filter((l) => l.length > 0);
    return lines.slice(-maxLines);
  }

  /**
   * system.log 中单条记录的首行：本地时间 + 级别 + 模块（与 logger._formatLine 一致）
   * @param {string} trimmed
   * @returns {boolean}
   */
  _isSystemLogPhysicalLineStart(trimmed) {
    return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{3})? \[[A-Z]+\] \[[^\]]+\] /.test(trimmed);
  }

  /**
   * 将同一逻辑条目的续行（不以时间戳开头）合并为一条，供解析与展示。
   * @param {string[]} lines
   * @returns {string[]}
   */
  _mergeSystemLogPhysicalLines(lines) {
    const out = [];
    let current = null;
    for (const line of lines) {
      const t = typeof line === 'string' ? line.trimEnd() : '';
      if (!t) continue;
      if (this._isSystemLogPhysicalLineStart(t)) {
        if (current !== null) out.push(current);
        current = t;
      } else if (current !== null) {
        current = `${current}\n${t}`;
      } else {
        out.push(t);
      }
    }
    if (current !== null) out.push(current);
    return out;
  }

  /**
   * @param {string} line
   * @param {string} sourceFile
   * @returns {object|null}
   */
  _parseLogFileLine(line, sourceFile) {
    const trimmed = line.trim();
    if (!trimmed) return null;
    if (sourceFile === 'structured.log') {
      try {
        const j = JSON.parse(trimmed);
        const level = String(j.level || j.severity || 'INFO').toUpperCase();
        const msg =
          typeof j.message === 'string'
            ? j.message
            : typeof j.msg === 'string'
              ? j.msg
              : trimmed.slice(0, 2000);
        const time = j.timestamp || j.time || formatLocalTime();
        const source = String(j.module || j.logger || j.context || 'structured');
        return { level, time, message: msg.slice(0, 8000), source };
      } catch {
        return {
          level: 'INFO',
          time: formatLocalTime(),
          message: trimmed.slice(0, 8000),
          source: 'structured',
        };
      }
    }
    const m = trimmed.match(
      /^(\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(?:\.\d{3})?) \[([A-Z]+)\] \[([^\]]+)\] (.*)$/s
    );
    if (m) {
      return {
        level: m[2],
        time: m[1],
        message: m[4].slice(0, 8000),
        source: m[3],
      };
    }
    return {
      level: 'INFO',
      time: formatLocalTime(),
      message: trimmed.slice(0, 8000),
      source: 'system',
    };
  }

  /**
   * GET /api/system/logs — 内存中的错误/重试 + 日志目录根下 platform.log（或历史子目录 system.log / structured.log）尾部
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetSystemLogs(req, res) {
    try {
      const url = new URL(req.url ?? '/', `http://localhost:${this.port}`);
      const limit = Math.min(
        500,
        Math.max(10, parseInt(url.searchParams.get('limit') || '200', 10) || 200)
      );
      const logs = [];
      let n = 0;
      for (const e of this._recentErrors) {
        logs.push({
          id: `err-${n++}`,
          level: 'ERROR',
          time: e.timestamp || formatLocalTime(),
          message: typeof e.message === 'string' ? e.message : JSON.stringify(e, null, 0),
          source: e.errorType || e.agentId || 'runtime',
        });
      }
      for (const r of this._recentRetries) {
        logs.push({
          id: `retry-${n++}`,
          level: 'WARN',
          time: r.timestamp || formatLocalTime(),
          message: `LLM 请求重试 ${r.attempt}/${r.maxRetries}${r.errorMessage ? `: ${r.errorMessage}` : ''}`,
          source: 'llm',
        });
      }

      const loggingRaw = this.society?.runtime?.config?.logging ?? null;
      const logsDir =
        loggingRaw && typeof loggingRaw.logsDir === 'string' ? loggingRaw.logsDir : null;
      const { logFileName } = normalizeLoggingConfig(loggingRaw);
      const fromFiles = await this._readLogFilesTail(logsDir, Math.min(400, limit), logFileName);
      logs.push(...fromFiles);

      logs.sort((a, b) => {
        const ta = new Date(a.time).getTime();
        const tb = new Date(b.time).getTime();
        return (Number.isNaN(tb) ? 0 : tb) - (Number.isNaN(ta) ? 0 : ta);
      });
      this._sendJson(res, 200, { data: logs.slice(0, limit), count: logs.length });
    } catch (err) {
      void this.log.error('系统日志查询失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  async _collectResourceMetricsForHealth() {
    const monitor =
      this.society?.runtime?.resourceMonitor || this.society?.runtime?._resourceMonitor;
    if (!monitor || typeof monitor.getLatestMetrics !== 'function') {
      return [];
    }
    const out = [];
    for (const type of ['cpu', 'memory', 'disk', 'network']) {
      try {
        const metrics = await monitor.getLatestMetrics(type, 1);
        if (Array.isArray(metrics)) {
          out.push(...metrics);
        }
      } catch (err) {
        void this.log.debug('读取资源指标失败', { type, error: err?.message });
      }
    }
    return out;
  }

  _collectPerformanceMetricsForHealth() {
    const collector =
      this.society?.runtime?.performanceMetricsCollector ||
      this.society?.runtime?._performanceMetricsCollector ||
      this.society?.runtime?.apm?.metricsCollector;
    if (!collector || typeof collector.getAllMetrics !== 'function') {
      return [];
    }
    try {
      return collector.getAllMetrics();
    } catch (err) {
      void this.log.debug('读取性能指标失败', { error: err?.message });
      return [];
    }
  }

  /**
   * GET /api/monitoring/health
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetRuntimeHealth(req, res) {
    const resourceMetrics = await this._collectResourceMetricsForHealth();
    const performanceMetrics = this._collectPerformanceMetricsForHealth();
    const summary = await buildRuntimeHealthSummary({
      society: this.society,
      recentErrors: this._recentErrors,
      recentRetries: this._recentRetries,
      resourceMetrics,
      performanceMetrics,
      messagesByTaskId: this._messagesByTaskId,
      runtimeDir: this._runtimeDir,
      cwd: process.cwd(),
    });
    this._sendJson(res, 200, summary);
  }

  /**
   * 存储工具调用记录。
   * @param {{agentId: string, toolName: string, args: object, result: any, taskId: string|null, callId: string, timestamp: string}} event
   * @returns {Promise<void>}
   */
  async _storeToolCall(event) {
    const { agentId, toolName, args, result, taskId, callId, timestamp, reasoningContent } = event;
    if (!agentId) return;

    // send_message 已经作为消息显示，不需要重复显示为工具调用
    // 但需要将 reasoning_content 关联到发送的消息
    if (toolName === 'send_message') {
      if (reasoningContent && result && result.messageId) {
        // 更新已存储的消息，添加 reasoning_content
        const message = this._messagesById.get(result.messageId);
        if (message) {
          message.reasoning_content = reasoningContent;
        }
      }
      return;
    }

    // 创建工具调用消息
    const toolCallMessage = {
      id: `tool-${callId}`,
      type: 'tool_call',
      from: agentId,
      to: agentId,
      taskId,
      payload: {
        toolName,
        args,
        result,
      },
      createdAt: timestamp,
    };

    // 如果有思考内容，添加到消息中
    if (reasoningContent) {
      toolCallMessage.reasoning_content = reasoningContent;
    }

    // 存储到智能体的消息列表
    if (!this._messagesByAgent.has(agentId)) {
      this._messagesByAgent.set(agentId, []);
    }

    // 避免重复添加
    if (!this._messagesById.has(toolCallMessage.id)) {
      this._messagesById.set(toolCallMessage.id, toolCallMessage);
      this._messagesByAgent.get(agentId).push(toolCallMessage);
      await this._appendMessageToFile(agentId, toolCallMessage);

      // 重新按时间排序，确保工具调用消息显示在正确的位置
      const messages = this._messagesByAgent.get(agentId);
      messages.sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
    }
  }

  /**
   * 预加载所有已存在的消息文件。
   * @returns {Promise<void>}
   */
  async _preloadAllMessages() {
    const dir = this._getMessagesDir();
    if (!dir || !existsSync(dir)) {
      return;
    }

    try {
      const { readdir } = await import('node:fs/promises');
      const files = await readdir(dir);
      const jsonlFiles = files.filter((f) => f.endsWith('.jsonl'));

      for (const file of jsonlFiles) {
        const agentId = file.replace('.jsonl', '');
        // 只加载尚未在内存中的智能体消息
        if (!this._messagesByAgent.has(agentId)) {
          await this._loadMessagesForAgent(agentId);
        }
      }

      void this.log.info('预加载消息完成', {
        fileCount: jsonlFiles.length,
        totalMessages: this._messagesById.size,
      });
    } catch (err) {
      void this.log.warn('预加载消息失败', { error: err.message });
    }
  }

  /**
   * 启动HTTP服务器。
   * @returns {Promise<{ok:boolean, port?:number, error?:string}>}
   */
  async start() {
    if (this._isRunning) {
      return { ok: true, port: this.port };
    }

    // 确保消息目录存在
    await this._ensureMessagesDir();

    // 预加载所有已存在的消息
    await this._preloadAllMessages();

    // 加载自定义名称
    await this._loadCustomNames();

    // 初始化任务 API 处理器
    void this.log.info('准备初始化任务 API 处理器', { hasSociety: !!this.society });
    if (this.society) {
      try {
        const { TaskAPIHandler } = await import('../../routes/task_api_handler.js');
        this._taskHandler = new TaskAPIHandler(this.society, this);
        void this.log.info('✅ 任务 API 处理器已初始化', { handler: !!this._taskHandler });
      } catch (err) {
        void this.log.error('❌ 初始化任务 API 处理器失败', {
          error: err.message,
          stack: err.stack,
        });
      }
    } else {
      void this.log.warn('⚠️ society 未设置，任务 API 处理器未初始化');
    }

    return new Promise((resolve) => {
      try {
        this._server = createServer((req, res) => {
          this._handleRequest(req, res).catch((err) => {
            void this.log.error('处理请求时发生异常', {
              error: err?.message ?? String(err),
              stack: err?.stack ?? null,
            });
            try {
              this._sendJson(res, 500, {
                error: 'internal_error',
                message: err?.message ?? String(err),
              });
            } catch (sendErr) {
              void this.log.error('发送错误响应失败', {
                error: sendErr?.message ?? String(sendErr),
              });
            }
          });
        });

        this._server.on('error', (err) => {
          const message = err && typeof err.message === 'string' ? err.message : String(err);
          void this.log.error('HTTP服务器错误', { error: message, stack: err?.stack });
          resolve({ ok: false, error: message });
        });

        this._server.listen(this.port, () => {
          this._isRunning = true;
          void this.log.info('HTTP服务器启动', { port: this.port });
          resolve({ ok: true, port: this.port });
        });
      } catch (err) {
        const message = err && typeof err.message === 'string' ? err.message : String(err);
        void this.log.error('HTTP服务器启动失败', { error: message, stack: err?.stack });
        resolve({ ok: false, error: message });
      }
    });
  }

  /**
   * 停止HTTP服务器。
   * @returns {Promise<{ok:boolean}>}
   */
  async stop() {
    if (!this._server || !this._isRunning) {
      return { ok: true };
    }

    return new Promise((resolve) => {
      this._server.close((err) => {
        this._isRunning = false;
        if (err) {
          const message = err && typeof err.message === 'string' ? err.message : String(err);
          void this.log.error('HTTP服务器关闭错误', { error: message });
          resolve({ ok: false, error: message });
        } else {
          void this.log.info('HTTP服务器已关闭');
          resolve({ ok: true });
        }
      });
    });
  }

  /**
   * 检查服务器是否正在运行。
   * @returns {boolean}
   */
  isRunning() {
    return this._isRunning;
  }

  /**
   * 处理HTTP请求。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  async _handleRequest(req, res) {
    try {
      const url = new URL(req.url ?? '/', `http://localhost:${this.port}`);
      const method = req.method?.toUpperCase() ?? 'GET';
      const pathname = url.pathname;

      void this.log.debug('收到HTTP请求', { method, pathname, url: req.url });

      // 设置CORS头
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, POST, DELETE, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      // 路由分发
      if (method === 'POST' && pathname === '/api/submit') {
        this._handleSubmit(req, res);
      } else if (method === 'POST' && pathname === '/api/send') {
        this._handleSend(req, res);
      } else if (method === 'POST' && pathname === '/api/upload') {
        // 文件上传: POST /api/upload
        this._handleUpload(req, res).catch((err) => {
          void this.log.error('处理文件上传请求失败', { error: err.message, stack: err.stack });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && pathname === '/api/messages') {
        this._handleGetMessageInspector(req, res).catch((err) => {
          void this.log.error('处理消息观察器请求失败', { error: err.message, stack: err.stack });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && pathname.startsWith('/api/messages/')) {
        const taskId = pathname.slice('/api/messages/'.length);
        this._handleGetMessages(taskId, res);
      } else if (method === 'GET' && (pathname === '/api/agents' || pathname === '/api/agents/')) {
        this._handleGetAgents(res);
      } else if (method === 'GET' && pathname === '/api/events') {
        // 获取最近的错误和重试事件
        this._handleGetEvents(req, res);
      } else if (pathname.startsWith('/api/agent-host')) {
        // Agent 宿主控制面：会话槽位、帧账本的游标拉取、绑定与释放
        void this._handleAgentHostRoute(req, res, method, pathname, url).catch((err) => {
          void this.log.error('agent-host 路由处理失败', { error: err?.message });
          if (!res.headersSent) {
            this._sendJson(res, 500, {
              error: 'internal_error',
              message: err?.message ?? String(err),
            });
          }
        });
      } else if (method === 'GET' && pathname === '/api/dashboard/stats') {
        this._handleGetDashboardStats(res);
      } else if (method === 'GET' && pathname === '/api/dashboard/trends') {
        this._handleGetDashboardTrends(req, res);
      } else if (method === 'GET' && pathname === '/api/monitoring/health') {
        void this._handleGetRuntimeHealth(req, res).catch((err) => {
          void this.log.error('monitoring/health 处理异常', { error: err?.message });
          if (!res.headersSent) {
            this._sendJson(res, 500, {
              error: 'internal_error',
              message: err?.message ?? String(err),
            });
          }
        });
      } else if (method === 'GET' && pathname === '/api/system/logs') {
        void this._handleGetSystemLogs(req, res).catch((err) => {
          void this.log.error('system/logs 处理异常', { error: err?.message });
          if (!res.headersSent) {
            this._sendJson(res, 500, {
              error: 'internal_error',
              message: err?.message ?? String(err),
            });
          }
        });
      } else if (method === 'GET' && pathname === '/api/logs/agent-sessions') {
        void this._handleGetAgentSessionLogs(req, res).catch((err) => {
          void this.log.error('agent session logs 处理异常', { error: err?.message });
          if (!res.headersSent) {
            this._sendJson(res, 500, {
              error: 'internal_error',
              message: err?.message ?? String(err),
            });
          }
        });
      } else if (method === 'GET' && pathname.startsWith('/api/logs/agent-sessions/')) {
        const sessionId = decodeURIComponent(pathname.slice('/api/logs/agent-sessions/'.length));
        void this._handleGetAgentSessionLogDetail(req, res, sessionId).catch((err) => {
          void this.log.error('agent session log detail 处理异常', { error: err?.message });
          if (!res.headersSent) {
            this._sendJson(res, 500, {
              error: 'internal_error',
              message: err?.message ?? String(err),
            });
          }
        });
      } else if (method === 'GET' && pathname === '/api/sse') {
        // SSE 实时事件推送
        this._handleSse(req, res);
      } else if (method === 'GET' && pathname === '/api/roles') {
        this._handleGetRoles(res);
      } else if (method === 'POST' && pathname === '/api/roles') {
        this._handleCreateRole(req, res);
      } else if (method === 'GET' && pathname === '/api/tool-groups') {
        // 获取工具组列表
        this._handleGetToolGroups(res);
      } else if (
        method === 'POST' &&
        pathname.startsWith('/api/role/') &&
        pathname.endsWith('/tool-groups')
      ) {
        // 更新角色工具组: POST /api/role/:roleId/tool-groups
        const match = pathname.match(/^\/api\/role\/(.+)\/tool-groups$/);
        if (match) {
          const roleId = decodeURIComponent(match[1]);
          this._handleUpdateRoleToolGroups(req, roleId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'DELETE' && pathname.startsWith('/api/agent/')) {
        // 删除智能体: DELETE /api/agent/:agentId
        const agentId = decodeURIComponent(pathname.slice('/api/agent/'.length));
        this._handleDeleteAgent(req, agentId, res);
      } else if (method === 'DELETE' && pathname.startsWith('/api/role/')) {
        // 删除角色: DELETE /api/role/:roleId
        const roleId = decodeURIComponent(pathname.slice('/api/role/'.length));
        this._handleDeleteRole(req, roleId, res);
      } else if (method === 'GET' && pathname.startsWith('/api/agent-messages/')) {
        const agentId = decodeURIComponent(pathname.slice('/api/agent-messages/'.length));
        // 异步处理，传递完整URL以支持查询参数
        this._handleGetAgentMessages(agentId, res, url).catch((err) => {
          void this.log.error('处理智能体消息请求失败', {
            agentId,
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && pathname.startsWith('/api/agent-conversation/')) {
        const agentId = decodeURIComponent(pathname.slice('/api/agent-conversation/'.length));
        // 异步处理
        this._handleGetAgentConversation(agentId, res).catch((err) => {
          void this.log.error('处理智能体对话历史请求失败', {
            agentId,
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (
        method === 'GET' &&
        pathname.startsWith('/api/agent/') &&
        pathname.endsWith('/system-prompt')
      ) {
        // 获取智能体 system prompt: GET /api/agent/:agentId/system-prompt
        const match = pathname.match(/^\/api\/agent\/(.+)\/system-prompt$/);
        if (match) {
          const agentId = decodeURIComponent(match[1]);
          this._handleGetAgentSystemPrompt(agentId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'GET' && pathname === '/api/artifacts') {
        // 获取工件列表
        this._handleGetArtifacts(req, res);
      } else if (method === 'GET' && pathname === '/api/artifacts/search') {
        // 搜索工件
        this._handleSearchArtifacts(req, res);
      } else if (method === 'POST' && pathname === '/api/artifacts') {
        // 创建工件
        this._handleCreateArtifact(req, res);
      } else if (method === 'PUT' && pathname.startsWith('/api/artifacts/')) {
        // 更新工件或ACL: PUT /api/artifacts/:id 或 PUT /api/artifacts/:id/acl
        const parts = pathname.slice('/api/artifacts/'.length).split('/');
        const artifactId = decodeURIComponent(parts[0]);
        if (parts.length === 2 && parts[1] === 'acl') {
          // 更新访问控制 (PUT 方法优先)
          this._handleUpdateArtifactAcl(req, artifactId, res);
        } else if (parts.length === 1) {
          // 更新工件内容
          this._handleUpdateArtifact(req, artifactId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'DELETE' && pathname.startsWith('/api/artifacts/')) {
        // 删除工件: DELETE /api/artifacts/:id
        const parts = pathname.slice('/api/artifacts/'.length).split('/');
        const artifactId = decodeURIComponent(parts[0]);
        if (parts.length === 1) {
          this._handleDeleteArtifact(artifactId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'GET' && pathname.startsWith('/api/artifacts/')) {
        const parts = pathname.slice('/api/artifacts/'.length).split('/');
        const artifactId = decodeURIComponent(parts[0]);
        if (parts.length === 1) {
          // 获取单个工件内容
          this._handleGetArtifact(artifactId, res, req);
        } else if (parts[1] === 'metadata') {
          // 获取工件元数据
          this._handleGetArtifactMetadata(artifactId, res);
        } else if (parts[1] === 'versions') {
          // 获取版本历史
          this._handleGetArtifactVersions(artifactId, res);
        } else if (parts[1] === 'acl') {
          // 获取访问控制列表
          this._handleGetArtifactAcl(artifactId, res);
        } else if (parts[1] === 'dependencies') {
          // 获取依赖关系
          this._handleGetArtifactDependencies(artifactId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'POST' && pathname.startsWith('/api/artifacts/')) {
        const parts = pathname.slice('/api/artifacts/'.length).split('/');
        const artifactId = decodeURIComponent(parts[0]);
        if (parts[1] === 'versions') {
          // 创建新版本
          this._handleCreateArtifactVersion(req, artifactId, res);
        } else if (parts[1] === 'rollback') {
          // 回滚版本
          this._handleRollbackArtifactVersion(req, artifactId, res);
        } else if (parts[1] === 'acl') {
          // 更新访问控制
          this._handleUpdateArtifactAcl(req, artifactId, res);
        } else if (parts[1] === 'dependencies') {
          // 添加依赖
          this._handleAddArtifactDependency(req, artifactId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'GET' && pathname === '/api/org/tree') {
        this._handleGetOrgTree(res);
      } else if (method === 'GET' && pathname === '/api/org/role-tree') {
        this._handleGetRoleTree(res);
      } else if (
        method === 'POST' &&
        pathname.startsWith('/api/agent/') &&
        pathname.endsWith('/custom-name')
      ) {
        // 提取 agentId: /api/agent/:agentId/custom-name
        const match = pathname.match(/^\/api\/agent\/(.+)\/custom-name$/);
        if (match) {
          const agentId = decodeURIComponent(match[1]);
          this._handleSetCustomName(req, agentId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (
        method === 'POST' &&
        pathname.startsWith('/api/agent/') &&
        pathname.endsWith('/abort')
      ) {
        // 提取 agentId: /api/agent/:agentId/abort
        const match = pathname.match(/^\/api\/agent\/(.+)\/abort$/);
        if (match) {
          const agentId = decodeURIComponent(match[1]);
          await this._handleAbortLlmCall(agentId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (
        method === 'GET' &&
        pathname.startsWith('/api/agent/') &&
        pathname.endsWith('/context')
      ) {
        const match = pathname.match(/^\/api\/agent\/(.+)\/context$/);
        if (match) {
          const agentId = decodeURIComponent(match[1]);
          await this._handleGetAgentContextPanel(agentId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (
        method === 'POST' &&
        pathname.startsWith('/api/agent/') &&
        pathname.endsWith('/context/compress')
      ) {
        const match = pathname.match(/^\/api\/agent\/(.+)\/context\/compress$/);
        if (match) {
          const agentId = decodeURIComponent(match[1]);
          await this._handleCompressAgentContext(req, agentId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (
        method === 'POST' &&
        pathname.startsWith('/api/agent/') &&
        pathname.match(/^\/api\/agent\/.+\/(pause|resume|terminate)$/)
      ) {
        const match = pathname.match(/^\/api\/agent\/(.+)\/(pause|resume|terminate)$/);
        if (match) {
          const agentId = decodeURIComponent(match[1]);
          const action = match[2];
          await this._handleAgentControlAction(req, agentId, action, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'GET' && pathname === '/api/agent-custom-names') {
        this._handleGetCustomNames(res);
      } else if (method === 'GET' && pathname === '/api/recovery/status') {
        // 获取恢复状态摘要
        this._handleGetRecoveryStatus(res);
      } else if (method === 'GET' && pathname === '/api/recovery/messages') {
        // 获取恢复的消息列表
        this._handleGetRecoveryMessages(res);
      } else if (method === 'GET' && pathname === '/api/config/status') {
        // 获取配置状态
        this._handleGetConfigStatus(res);
      } else if (method === 'GET' && pathname === '/api/config/agents') {
        this._handleGetConfigAgents(res).catch((err) => {
          void this.log.error('处理设置页 Agent 清单请求失败', {
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'PUT' && pathname === '/api/config/agents') {
        this._handleUpdateAgent(req, res);
      } else if (method === 'POST' && pathname === '/api/config/agents/root') {
        this._handleSaveRootAgent(req, res);
      } else if (method === 'GET' && pathname === '/api/config/agent-loops') {
        this._handleGetAgentLoopsConfig(res).catch((err) => {
          void this.log.error('处理获取 Agent Loop 配置请求失败', {
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'POST' && pathname === '/api/config/agent-loops/root') {
        this._handleSaveRootAgentLoop(req, res);
      } else if (method === 'GET' && pathname === '/api/config/dsh-models') {
        this._handleGetDshModels(req, res).catch((err) => {
          void this.log.error('处理获取 DSH 模型目录请求失败', { error: err.message });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && pathname === '/api/config/concurrency') {
        this._handleGetConcurrencyConfig(res).catch((err) => {
          void this.log.error('处理获取并发设置请求失败', { error: err.message, stack: err.stack });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'POST' && pathname === '/api/config/concurrency') {
        this._handleSaveConcurrencyConfig(req, res);
      } else if (method === 'GET' && pathname === '/api/config/llm') {
        // 获取 LLM 配置
        this._handleGetLlmConfig(res).catch((err) => {
          void this.log.error('处理获取 LLM 配置请求失败', {
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'POST' && pathname === '/api/config/llm') {
        // 保存 LLM 配置
        this._handleSaveLlmConfig(req, res);
      } else if (method === 'GET' && pathname === '/api/config/llm-services') {
        // 获取 LLM 服务列表配置
        this._handleGetLlmServicesConfig(res).catch((err) => {
          void this.log.error('处理获取 LLM 服务配置请求失败', {
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'POST' && pathname === '/api/config/llm-services') {
        // 添加 LLM 服务
        this._handleAddLlmServiceConfig(req, res);
      } else if (method === 'GET' && pathname === '/api/config/external-models/scan') {
        // 扫描外部 Agent 工具模型配置
        this._handleScanExternalModels(res).catch((err) => {
          void this.log.error('处理扫描外部模型配置请求失败', {
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'POST' && pathname === '/api/config/external-models/import') {
        // 导入用户确认的外部模型配置
        this._handleImportExternalModels(req, res);
      } else if (method === 'POST' && pathname === '/api/config/external-models/copy-config') {
        // 复制用户确认的外部模型完整配置
        this._handleCopyExternalModelConfig(req, res);
      } else if (method === 'POST' && pathname.startsWith('/api/config/llm-services/')) {
        const rest = pathname.slice('/api/config/llm-services/'.length);
        const startMatch = rest.match(/^(.*)\/start$/);
        const stopMatch = rest.match(/^(.*)\/stop$/);
        if (startMatch) {
          this._handleStartLlmServiceBackend(decodeURIComponent(startMatch[1]), res).catch(
            (err) => {
              void this.log.error('处理启动 CLI 服务请求失败', {
                error: err.message,
                stack: err.stack,
              });
              this._sendJson(res, 500, { error: 'internal_error', message: err.message });
            }
          );
        } else if (stopMatch) {
          this._handleStopLlmServiceBackend(decodeURIComponent(stopMatch[1]), res).catch((err) => {
            void this.log.error('处理关闭 CLI 服务请求失败', {
              error: err.message,
              stack: err.stack,
            });
            this._sendJson(res, 500, { error: 'internal_error', message: err.message });
          });
        } else {
          this._handleUpdateLlmServiceConfig(req, decodeURIComponent(rest), res);
        }
      } else if (method === 'DELETE' && pathname.startsWith('/api/config/llm-services/')) {
        // 删除 LLM 服务: DELETE /api/config/llm-services/:serviceId
        const serviceId = decodeURIComponent(pathname.slice('/api/config/llm-services/'.length));
        this._handleDeleteLlmServiceConfig(serviceId, res);
      } else if (method === 'GET' && pathname === '/api/llm-services') {
        // 获取 LLM 服务列表
        this._handleGetLlmServices(res);
      } else if (
        (method === 'POST' || method === 'PUT') &&
        pathname.startsWith('/api/role/') &&
        pathname.endsWith('/agent-loop')
      ) {
        const match = pathname.match(/^\/api\/role\/(.+)\/agent-loop$/);
        if (match) {
          const roleId = decodeURIComponent(match[1]);
          this._handleUpdateRoleAgentLoop(req, roleId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (
        method === 'POST' &&
        pathname.startsWith('/api/role/') &&
        pathname.endsWith('/llm-service')
      ) {
        // 更新角色 LLM 服务: POST /api/role/:roleId/llm-service
        const match = pathname.match(/^\/api\/role\/(.+)\/llm-service$/);
        if (match) {
          const roleId = decodeURIComponent(match[1]);
          this._handleUpdateRoleLlmService(req, roleId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (
        method === 'POST' &&
        pathname.startsWith('/api/role/') &&
        pathname.endsWith('/prompt')
      ) {
        // 提取 roleId: /api/role/:roleId/prompt
        const match = pathname.match(/^\/api\/role\/(.+)\/prompt$/);
        if (match) {
          const roleId = decodeURIComponent(match[1]);
          this._handleUpdateRolePrompt(req, roleId, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'GET' && pathname.startsWith('/assets/')) {
        // 处理 /assets/ 路径的静态文件请求（不带 /web/ 前缀）
        // 将 /assets/xxx 转换为 /web/assets/xxx
        this._handleStaticFile('/web' + pathname, res).catch((err) => {
          void this.log.error('处理静态文件请求失败', {
            pathname,
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && pathname.startsWith('/web/')) {
        // 异步处理静态文件
        this._handleStaticFile(pathname, res).catch((err) => {
          void this.log.error('处理静态文件请求失败', {
            pathname,
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && (pathname === '/web' || pathname === '/')) {
        // 重定向到 /web/index.html
        this._handleStaticFile('/web/index.html', res).catch((err) => {
          void this.log.error('处理静态文件请求失败', {
            pathname: '/web/index.html',
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && pathname.startsWith('/artifacts/')) {
        // 工件文件服务
        this._handleArtifactFile(pathname, res).catch((err) => {
          void this.log.error('处理工件文件请求失败', {
            pathname,
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (pathname.startsWith('/api/tasks')) {
        // 任务 API 路由
        if (!this._taskHandler) {
          void this.log.error('❌ 任务 API 请求但处理器未初始化', { pathname, method });
          this._sendJson(res, 500, { error: 'task_handler_not_initialized' });
          return;
        }
        void this.log.debug('🎯 任务 API 请求', {
          pathname,
          method,
          hasHandler: !!this._taskHandler,
        });
        if (pathname === '/api/tasks' && method === 'GET') {
          await this._taskHandler.getTasks(req, res);
        } else if (pathname === '/api/tasks' && method === 'POST') {
          await this._taskHandler.createTask(req, res);
        } else if (pathname.match(/^\/api\/tasks\/[^/]+$/) && method === 'GET') {
          await this._taskHandler.getTaskDetail(req, res);
        } else if (pathname.match(/^\/api\/tasks\/[^/]+\/resend$/) && method === 'POST') {
          await this._taskHandler.resendTask(req, res);
        } else if (pathname.match(/^\/api\/tasks\/[^/]+\/cancel$/) && method === 'POST') {
          await this._taskHandler.cancelTask(req, res);
        } else if (pathname.match(/^\/api\/tasks\/[^/]+\/pause$/) && method === 'POST') {
          await this._taskHandler.pauseTask(req, res);
        } else if (pathname.match(/^\/api\/tasks\/[^/]+\/resume$/) && method === 'POST') {
          await this._taskHandler.resumeTask(req, res);
        } else if (pathname.match(/^\/api\/tasks\/[^/]+\/retry$/) && method === 'POST') {
          await this._taskHandler.retryTask(req, res);
        } else if (pathname === '/api/tasks/recovery/status' && method === 'GET') {
          await this._taskHandler.getRecoveryStatus(req, res);
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else if (method === 'GET' && pathname.startsWith('/workspace-files/')) {
        // 工作空间文件服务
        this._handleWorkspaceFile(pathname, res).catch((err) => {
          void this.log.error('处理工作空间文件请求失败', {
            pathname,
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (pathname.startsWith('/api/modules')) {
        // 模块 API 路由
        this._handleModuleApi(req, res, method, pathname).catch((err) => {
          void this.log.error('处理模块 API 请求失败', {
            pathname,
            error: err.message,
            stack: err.stack,
          });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && pathname === '/api/workspaces') {
        // 获取工作空间列表
        this._handleGetWorkspaces(res).catch((err) => {
          void this.log.error('处理工作空间列表请求失败', { error: err.message, stack: err.stack });
          this._sendJson(res, 500, { error: 'internal_error', message: err.message });
        });
      } else if (method === 'GET' && pathname.startsWith('/api/workspaces/')) {
        // 工作空间相关API
        const parts = pathname.slice('/api/workspaces/'.length).split('/');
        const workspaceId = decodeURIComponent(parts[0]);
        if (parts.length === 1 || (parts.length === 2 && parts[1] === '')) {
          // 获取工作空间文件列表: GET /api/workspaces/:workspaceId
          this._handleGetWorkspaceFiles(workspaceId, res).catch((err) => {
            void this.log.error('处理工作空间文件列表请求失败', {
              workspaceId,
              error: err.message,
              stack: err.stack,
            });
            this._sendJson(res, 500, { error: 'internal_error', message: err.message });
          });
        } else if (parts[1] === 'file') {
          // 获取工作空间文件内容: GET /api/workspaces/:workspaceId/file?path=xxx
          const filePath = url.searchParams.get('path') || '';
          this._handleGetWorkspaceFile(workspaceId, filePath, res).catch((err) => {
            void this.log.error('处理工作空间文件内容请求失败', {
              workspaceId,
              filePath,
              error: err.message,
              stack: err.stack,
            });
            this._sendJson(res, 500, { error: 'internal_error', message: err.message });
          });
        } else if (parts[1] === 'meta') {
          // 获取工作空间元信息: GET /api/workspaces/:workspaceId/meta
          this._handleGetWorkspaceMeta(workspaceId, res).catch((err) => {
            void this.log.error('处理工作空间元信息请求失败', {
              workspaceId,
              error: err.message,
              stack: err.stack,
            });
            this._sendJson(res, 500, { error: 'internal_error', message: err.message });
          });
        } else {
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
        }
      } else {
        this._sendJson(res, 404, { error: 'not_found', path: pathname });
      }
    } catch (err) {
      // 全局错误处理：捕获路由分发过程中的同步错误
      const message = err && typeof err.message === 'string' ? err.message : String(err);
      const stack = err && err.stack ? err.stack : undefined;
      void this.log.error('HTTP请求处理异常', {
        url: req.url,
        method: req.method,
        error: message,
        stack,
      });
      try {
        this._sendJson(res, 500, { error: 'internal_error', message });
      } catch (sendErr) {
        // 如果响应也失败了，记录但不再抛出
        void this.log.error('发送错误响应失败', { error: sendErr.message });
      }
    }
  }

  /**
   * 处理 POST /api/submit - 提交需求给根智能体。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleSubmit(req, res) {
    this._readJsonBody(req, (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      const text = body?.text;
      if (!text || typeof text !== 'string') {
        this._sendJson(res, 400, { error: 'missing_text', message: '请求体必须包含text字段' });
        return;
      }

      if (!this.society) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      const submit = async () => {
        const result =
          typeof this.society.submitRequirement === 'function'
            ? await this.society.submitRequirement(text, {
                workspacePath: body?.workspacePath,
                dataDirId: body?.dataDirId,
              })
            : this.society.sendTextToAgent('root', text);

        if (result.error) {
          this._sendJson(res, 400, { error: result.error });
          return;
        }

        void this.log.info('HTTP提交需求', { taskId: result.taskId });
        this._sendJson(res, 200, {
          ok: true,
          taskId: result.taskId,
          taskDirName: result.taskDirName,
          workspacePath: result.workspacePath,
          dataDirId: result.dataDirId,
        });
      };

      submit().catch((error) => {
        void this.log.error('HTTP提交需求失败', {
          error: error?.message ?? String(error),
          stack: error?.stack,
        });
        this._sendJson(res, 500, {
          error: 'submit_failed',
          message: error?.message ?? String(error),
        });
      });
    });
  }

  /**
   * 处理 POST /api/send - 发送消息到指定智能体。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleSend(req, res) {
    console.log('[HTTP] _handleSend 被调用');

    this._readJsonBody(req, (err, body) => {
      console.log('[HTTP] _readJsonBody 回调', { err, body });

      if (err) {
        console.error('[HTTP] JSON 解析失败:', err);
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      // 支持两种字段名：agentId/to 和 text/message
      const agentId = body?.agentId ?? body?.to;
      const text = body?.text ?? body?.message;
      const taskId = body?.taskId;
      const attachments = body?.attachments; // 附件数组

      console.log('[HTTP] 解析后的参数', {
        agentId,
        text: text?.substring(0, 50),
        hasAttachments: !!attachments,
        bodyKeys: Object.keys(body || {}),
      });

      if (!agentId || typeof agentId !== 'string') {
        console.error('[HTTP] 缺少 agentId:', agentId);
        this._sendJson(res, 400, {
          error: 'missing_agent_id',
          message: '请求体必须包含agentId或to字段',
        });
        return;
      }

      // 允许空文本（如果有附件）
      const hasAttachments = Array.isArray(attachments) && attachments.length > 0;
      if ((!text || typeof text !== 'string') && !hasAttachments) {
        console.error('[HTTP] 缺少 text 或 attachments:', { text, hasAttachments });
        this._sendJson(res, 400, {
          error: 'missing_text',
          message: '请求体必须包含text或message字段，或者包含attachments',
        });
        return;
      }

      if (!this.society) {
        console.error('[HTTP] society 未初始化');
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      // 构建消息 payload
      let messagePayload = text || '';
      if (hasAttachments) {
        // 如果有附件，将消息转换为带附件的格式
        messagePayload = {
          text: text || '',
          attachments: attachments.map((att) => ({
            type: att.type,
            artifactRef: att.artifactRef,
            filename: att.filename,
          })),
        };
      }

      console.log('[HTTP] 准备发送消息到智能体:', { agentId, hasPayload: !!messagePayload });

      // 调用User_Endpoint将消息发送到指定智能体
      const options = taskId ? { taskId } : {};
      const result = this.society.sendTextToAgent(agentId, messagePayload, options);

      console.log('[HTTP] sendTextToAgent 结果:', result);

      if (result.error) {
        console.error('[HTTP] 发送消息失败:', result.error);
        this._sendJson(res, 400, { error: result.error });
        return;
      }

      void this.log.info('HTTP发送消息', { agentId, taskId: result.taskId, messageId: result.messageId ?? null, hasAttachments });

      this._sendJson(res, 200, {
        ok: true,
        // 返回总线分配的真实消息 id（与轮次 trigger.messageId 同源），
        // 前端用它做占位消息的去重；不能在这里另造随机 id。
        messageId: result.messageId ?? null,
        taskId: result.taskId,
        to: result.to,
      });
    });
  }

  /**
   * 处理 POST /api/upload - 文件上传。
   * Content-Type: multipart/form-data
   *
   * Request:
   *   - file: 文件数据
   *   - type: 'image' | 'file'
   *   - filename: 原始文件名
   *
   * Response:
   *   {
   *     ok: true,
   *     artifactRef: "artifact:uuid",
   *     metadata: {
   *       id: "uuid",
   *       type: "image",
   *       filename: "photo.jpg",
   *       size: 12345,
   *       mimeType: "image/jpeg",
   *       createdAt: "2026-01-10T..."
   *     }
   *   }
   *
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  async _handleUpload(req, res) {
    // 最大文件大小 10MB
    const MAX_FILE_SIZE = 10 * 1024 * 1024;

    // 检查 Content-Type
    const contentType = req.headers['content-type'] || '';
    if (!contentType.includes('multipart/form-data')) {
      void this.log.warn('文件上传失败: Content-Type 错误', { contentType });
      this._sendJson(res, 400, {
        error: 'invalid_content_type',
        message: 'Content-Type 必须是 multipart/form-data',
      });
      return;
    }

    // 检查 artifactStore 是否可用
    if (!this.society || !this.society.runtime || !this.society.runtime.artifacts) {
      void this.log.error('文件上传失败: artifact store 未初始化', {
        hasSociety: !!this.society,
        hasRuntime: !!(this.society && this.society.runtime),
        hasArtifacts: !!(this.society && this.society.runtime && this.society.runtime.artifacts),
      });
      this._sendJson(res, 500, {
        error: 'artifact_store_not_initialized',
        message: '工件存储服务未初始化',
      });
      return;
    }

    const artifactStore = this.society.runtime.artifacts;

    try {
      // 解析 multipart/form-data
      const { fields, file } = await this._parseMultipartFormData(req, MAX_FILE_SIZE);

      if (!file || !file.buffer || file.buffer.length === 0) {
        void this.log.warn('文件上传失败: 请求中缺少文件');
        this._sendJson(res, 400, { error: 'missing_file', message: '请求中缺少文件' });
        return;
      }

      // 检查文件大小
      if (file.buffer.length > MAX_FILE_SIZE) {
        void this.log.warn('文件上传失败: 文件过大', {
          size: file.buffer.length,
          maxSize: MAX_FILE_SIZE,
        });
        this._sendJson(res, 413, {
          error: 'file_too_large',
          message: `文件大小超过限制（最大 ${MAX_FILE_SIZE / 1024 / 1024}MB）`,
        });
        return;
      }

      // 获取文件类型和文件名
      const type = fields.type || 'file';
      const filename = fields.filename || file.filename || `upload_${Date.now()}`;
      const mimeType = file.mimeType || 'application/octet-stream';

      // 保存文件到 artifact store
      const result = await artifactStore.saveUploadedFile(file.buffer, {
        type,
        filename,
        mimeType,
      });

      void this.log.info('文件上传成功', {
        artifactRef: result.artifactRef,
        filename,
        size: file.buffer.length,
        type,
        mimeType,
      });

      this._sendJson(res, 200, {
        ok: true,
        artifactRef: result.artifactRef,
        metadata: result.metadata,
      });
    } catch (err) {
      void this.log.error('文件上传失败', { error: err.message, stack: err.stack });

      // 检查是否是文件大小超限错误
      if (err.message && err.message.includes('too large')) {
        this._sendJson(res, 413, { error: 'file_too_large', message: err.message });
        return;
      }

      this._sendJson(res, 500, { error: 'upload_failed', message: err.message });
    }
  }

  /**
   * 解析 multipart/form-data 请求。
   * @param {import("node:http").IncomingMessage} req
   * @param {number} maxSize - 最大文件大小
   * @returns {Promise<{fields: object, file: {buffer: Buffer, filename: string, mimeType: string}|null}>}
   * @private
   */
  async _parseMultipartFormData(req, maxSize) {
    return new Promise((resolve, reject) => {
      const contentType = req.headers['content-type'] || '';
      const boundaryMatch = contentType.match(/boundary=(?:"([^"]+)"|([^;]+))/);
      if (!boundaryMatch) {
        reject(new Error('无法解析 boundary'));
        return;
      }
      const boundary = boundaryMatch[1] || boundaryMatch[2];
      const delimiter = Buffer.from(`--${boundary}`);
      const closeDelimiter = Buffer.from(`--${boundary}--`);

      const chunks = [];
      let totalSize = 0;

      req.on('data', (chunk) => {
        totalSize += chunk.length;
        if (totalSize > maxSize + 10000) {
          // 额外允许一些头部空间
          req.destroy();
          reject(new Error(`文件大小超过限制（最大 ${maxSize / 1024 / 1024}MB）`));
          return;
        }
        chunks.push(chunk);
      });

      req.on('end', () => {
        try {
          const buffer = Buffer.concat(chunks);
          const result = this._parseMultipartBuffer(buffer, delimiter, closeDelimiter);
          resolve(result);
        } catch (err) {
          reject(err);
        }
      });

      req.on('error', (err) => {
        reject(err);
      });
    });
  }

  /**
   * 解析 multipart buffer。
   * @param {Buffer} buffer
   * @param {Buffer} delimiter
   * @param {Buffer} closeDelimiter
   * @returns {{fields: object, file: {buffer: Buffer, filename: string, mimeType: string}|null}}
   * @private
   */
  _parseMultipartBuffer(buffer, delimiter, closeDelimiter) {
    const fields = {};
    let file = null;

    // 分割各个部分
    let start = 0;
    let delimiterIndex = buffer.indexOf(delimiter, start);

    while (delimiterIndex !== -1) {
      // 跳过 delimiter
      start = delimiterIndex + delimiter.length;

      // 检查是否是结束标记
      if (buffer.slice(start, start + 2).toString() === '--') {
        break;
      }

      // 跳过 CRLF
      if (buffer[start] === 0x0d && buffer[start + 1] === 0x0a) {
        start += 2;
      }

      // 找到下一个 delimiter
      let nextDelimiter = buffer.indexOf(delimiter, start);
      if (nextDelimiter === -1) {
        nextDelimiter = buffer.indexOf(closeDelimiter, start);
      }
      if (nextDelimiter === -1) {
        break;
      }

      // 提取这个部分的内容
      const partBuffer = buffer.slice(start, nextDelimiter);

      // 解析这个部分
      const part = this._parseMultipartPart(partBuffer);
      if (part) {
        if (part.isFile) {
          file = {
            buffer: part.content,
            filename: part.filename || 'upload',
            mimeType: part.contentType || 'application/octet-stream',
          };
        } else if (part.name) {
          fields[part.name] = part.content.toString('utf8');
        }
      }

      delimiterIndex = nextDelimiter;
    }

    return { fields, file };
  }

  /**
   * 解析单个 multipart 部分。
   * @param {Buffer} partBuffer
   * @returns {{name?: string, filename?: string, contentType?: string, content: Buffer, isFile: boolean}|null}
   * @private
   */
  _parseMultipartPart(partBuffer) {
    // 找到头部和内容的分隔（双 CRLF）
    const headerEndIndex = partBuffer.indexOf(Buffer.from('\r\n\r\n'));
    if (headerEndIndex === -1) {
      return null;
    }

    const headerStr = partBuffer.slice(0, headerEndIndex).toString('utf8');
    let content = partBuffer.slice(headerEndIndex + 4);

    // 移除末尾的 CRLF
    if (
      content.length >= 2 &&
      content[content.length - 2] === 0x0d &&
      content[content.length - 1] === 0x0a
    ) {
      content = content.slice(0, -2);
    }

    // 解析头部
    const headers = {};
    const headerLines = headerStr.split('\r\n');
    for (const line of headerLines) {
      const colonIndex = line.indexOf(':');
      if (colonIndex > 0) {
        const key = line.slice(0, colonIndex).trim().toLowerCase();
        const value = line.slice(colonIndex + 1).trim();
        headers[key] = value;
      }
    }

    // 解析 Content-Disposition
    const disposition = headers['content-disposition'] || '';
    const nameMatch = disposition.match(/name="([^"]+)"/);
    const filenameMatch = disposition.match(/filename="([^"]+)"/);

    const name = nameMatch ? nameMatch[1] : null;
    const filename = filenameMatch ? filenameMatch[1] : null;
    const contentType = headers['content-type'] || null;
    const isFile = !!filename || !!contentType;

    return {
      name,
      filename,
      contentType,
      content,
      isFile,
    };
  }

  /**
   * 处理 GET /api/messages/:taskId - 查询任务消息。
   * @param {string} taskId
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetMessages(taskId, res) {
    if (!taskId || taskId.trim() === '') {
      this._sendJson(res, 400, { error: 'missing_task_id' });
      return;
    }

    const messages = this._messagesByTaskId.get(taskId) ?? [];

    void this.log.debug('HTTP查询消息', { taskId, count: messages.length });
    this._sendJson(res, 200, {
      taskId,
      messages,
      count: messages.length,
    });
  }

  /**
   * 处理 GET /api/messages - 消息观察器统一查询。
   * 支持 ?taskId=&agentId=&type=&search=&limit=&offset=
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetMessageInspector(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const taskId = url.searchParams.get('taskId') || '';
    const agentId = url.searchParams.get('agentId') || '';
    const type = url.searchParams.get('type') || '';
    const search = url.searchParams.get('search') || '';
    const view = url.searchParams.get('view') || '';
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '200', 10), 1), 500);
    const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10), 0);
    // 会话(turn)级分页：仅结构化视图使用。turnLimit 限制返回的轮数（从最新一端向前取），
    // turnOffset 表示从最新端向更早方向跳过的轮数（用于“加载更多”）。
    const turnLimitRaw = parseInt(url.searchParams.get('turnLimit') || '', 10);
    const turnOffsetRaw = parseInt(url.searchParams.get('turnOffset') || '0', 10);
    const turnLimit = Number.isFinite(turnLimitRaw)
      ? Math.min(Math.max(turnLimitRaw, 1), 200)
      : null;
    const turnOffset = Number.isFinite(turnOffsetRaw) ? Math.max(turnOffsetRaw, 0) : 0;

    const messages = await this._loadMessageInspectorMessages();
    const normalized = messages.map((message) => this._normalizeInspectorMessage(message));
    const filtered = normalized.filter((message) => {
      if (taskId && message.taskId !== taskId) return false;
      if (
        agentId &&
        message.agentId !== agentId &&
        message.from !== agentId &&
        message.to !== agentId
      ) {
        return false;
      }
      if (type && message.type !== type) return false;
      if (search) {
        const haystack =
          `${message.content} ${message.id} ${message.taskId || ''} ${message.agentId || ''}`.toLowerCase();
        if (!haystack.includes(search.toLowerCase())) return false;
      }
      return true;
    });

    filtered.sort((a, b) => new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime());
    const paginated = filtered.slice(offset, offset + limit);

    const payload = {
      messages: paginated,
      count: paginated.length,
      total: filtered.length,
      filters: {
        taskId: taskId || null,
        agentId: agentId || null,
        type: type || null,
        search: search || null,
      },
      pagination: {
        limit,
        offset,
        hasMore: offset + limit < filtered.length,
      },
    };

    if (view === 'structured') {
      Object.assign(
        payload,
        this._buildStructuredMessageInspectorPayload({
          agentId,
          taskId,
          turnLimit,
          turnOffset,
        })
      );
    }

    this._sendJson(res, 200, payload);
  }

  async _handleGetAgentSessionLogs(req, res) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const agentId = url.searchParams.get('agentId') || '';
    const taskId = url.searchParams.get('taskId') || '';
    const search = url.searchParams.get('search') || '';
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '100', 10), 1), 500);
    const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10), 0);
    const manager = this.society?.runtime?._conversationManager;

    if (!manager || typeof manager.getAgentSessionLogSummaries !== 'function') {
      this._sendJson(res, 200, {
        sessions: [],
        count: 0,
        total: 0,
        structured: {
          available: false,
          source: 'conversation_manager',
          reason: 'conversation_manager_unavailable',
        },
        filters: {
          agentId: agentId || null,
          taskId: taskId || null,
          search: search || null,
        },
        pagination: {
          limit,
          offset,
          hasMore: false,
        },
      });
      return;
    }

    const sessions = manager.getAgentSessionLogSummaries({
      agentId: agentId || undefined,
      taskId: taskId || undefined,
      search: search || undefined,
    });
    const paginated = sessions.slice(offset, offset + limit);

    this._sendJson(res, 200, {
      sessions: paginated,
      count: paginated.length,
      total: sessions.length,
      structured: {
        available: sessions.length > 0,
        source: 'conversation_manager',
      },
      filters: {
        agentId: agentId || null,
        taskId: taskId || null,
        search: search || null,
      },
      pagination: {
        limit,
        offset,
        hasMore: offset + limit < sessions.length,
      },
    });
  }

  async _handleGetAgentSessionLogDetail(req, res, sessionId) {
    const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const kind = url.searchParams.get('kind') || '';
    const turnId = url.searchParams.get('turnId') || '';
    const limit = Math.min(Math.max(parseInt(url.searchParams.get('limit') || '500', 10), 1), 1000);
    const offset = Math.max(parseInt(url.searchParams.get('offset') || '0', 10), 0);
    const manager = this.society?.runtime?._conversationManager;

    if (!manager || typeof manager.getAgentSessionLogDetail !== 'function') {
      this._sendJson(res, 404, {
        error: 'conversation_manager_unavailable',
        sessionId,
      });
      return;
    }

    const detail = manager.getAgentSessionLogDetail(sessionId, {
      kind: kind || undefined,
      turnId: turnId || undefined,
    });

    if (!detail) {
      this._sendJson(res, 404, {
        error: 'session_not_found',
        sessionId,
      });
      return;
    }

    const recordsByTurnId = new Map();
    for (const record of detail.records) {
      if (!record.turnId) continue;
      const list = recordsByTurnId.get(record.turnId) ?? [];
      list.push(this._normalizeStructuredRecord(record));
      recordsByTurnId.set(record.turnId, list);
    }

    const turns = detail.turns
      .map((turn) => ({
        ...turn,
        records: (recordsByTurnId.get(turn.id) ?? []).sort(this._sortStructuredRecords),
      }))
      .sort(this._sortStructuredTurns);
    const records = detail.records
      .map((record) => this._normalizeStructuredRecord(record))
      .sort(this._sortStructuredRecords);
    const paginatedRecords = records.slice(offset, offset + limit);

    this._sendJson(res, 200, {
      session: detail.session,
      turns,
      records: paginatedRecords,
      compressionSummaries: detail.compressionSummaries
        .map((summary) => this._normalizeStructuredSummary(summary))
        .sort(this._sortStructuredSummaries),
      count: paginatedRecords.length,
      total: records.length,
      filters: {
        kind: kind || null,
        turnId: turnId || null,
      },
      pagination: {
        limit,
        offset,
        hasMore: offset + limit < records.length,
      },
    });
  }

  _buildStructuredMessageInspectorPayload(filters = {}) {
    const manager = this.society?.runtime?._conversationManager;
    if (
      !manager ||
      typeof manager.getConversationTurns !== 'function' ||
      typeof manager.getContextRecords !== 'function' ||
      typeof manager.getCompressionSummaries !== 'function'
    ) {
      return {
        structured: {
          available: false,
          source: 'legacy_messages',
          reason: 'conversation_manager_unavailable',
        },
        turns: [],
        records: [],
        compressionSummaries: [],
      };
    }

    const agentIds = this._resolveStructuredMessageAgentIds(manager, filters.agentId);
    const turns = [];
    const records = [];
    const compressionSummaries = [];

    for (const agentId of agentIds) {
      const agentTurns = manager
        .getConversationTurns(agentId)
        .filter((turn) => !filters.taskId || turn.taskId === filters.taskId);
      const turnIds = new Set(agentTurns.map((turn) => turn.id).filter(Boolean));
      const agentRecords = manager
        .getContextRecords(agentId, filters.taskId ? { taskId: filters.taskId } : {})
        .filter((record) => !record.turnId || turnIds.size === 0 || turnIds.has(record.turnId));
      const agentSummaries = manager
        .getCompressionSummaries(agentId)
        .filter((summary) => this._structuredSummaryMatches(summary, filters.taskId, turnIds));

      turns.push(...agentTurns);
      records.push(...agentRecords);
      compressionSummaries.push(...agentSummaries);
    }

    const recordsByTurnId = new Map();
    for (const record of records) {
      if (!record.turnId) continue;
      const list = recordsByTurnId.get(record.turnId) ?? [];
      list.push(this._normalizeStructuredRecord(record));
      recordsByTurnId.set(record.turnId, list);
    }

    const allStructuredTurns = turns
      .map((turn) => ({
        ...turn,
        records: (recordsByTurnId.get(turn.id) ?? []).sort(this._sortStructuredRecords),
      }))
      .sort(this._sortStructuredTurns);

    // 会话级分页（可选）：窗口从最新一端向前取 turnLimit 轮，turnOffset 向更早方向跳过。
    // 未传 turnLimit 时保持旧行为：返回全部轮次。
    const turnTotal = allStructuredTurns.length;
    let structuredTurns = allStructuredTurns;
    let turnPagination = null;
    if (Number.isFinite(filters.turnLimit)) {
      const turnLimit = Math.max(filters.turnLimit, 1);
      const turnOffset = Math.max(filters.turnOffset || 0, 0);
      const endIdx = Math.max(0, turnTotal - turnOffset);
      const startIdx = Math.max(0, endIdx - turnLimit);
      structuredTurns = allStructuredTurns.slice(startIdx, endIdx);
      turnPagination = {
        total: turnTotal,
        limit: turnLimit,
        offset: turnOffset,
        hasMore: startIdx > 0,
      };
    }

    const visibleTurnIds = new Set(structuredTurns.map((turn) => turn.id));
    const visibleSummaries = compressionSummaries.filter((summary) => {
      const turnIds = Array.isArray(summary?.range?.turnIds) ? summary.range.turnIds : [];
      // 未携带轮次范围的摘要始终保留；带范围的摘要只保留与可见轮次有交集的。
      if (turnIds.length === 0) return true;
      return turnIds.some((turnId) => visibleTurnIds.has(turnId));
    });

    // 无任何轮次时保持旧行为：平铺返回全部记录（例如记录尚未挂到轮次上的场景）。
    // 注意不能用“空窗口”判断，否则分页翻过头时会漏过滤。
    const includeAllRecords = turnTotal === 0;

    return {
      structured: {
        available:
          structuredTurns.length > 0 || records.length > 0 || compressionSummaries.length > 0,
        source: 'conversation_manager',
      },
      turns: structuredTurns,
      // 顶层 records 独立归一化：与 turns[].records 不共享对象实例，
      // 避免 JSON 序列化的循环引用保护把重复对象标记为 [Circular]。
      records: records
        .filter(
          (record) =>
            !record.turnId || includeAllRecords || visibleTurnIds.has(record.turnId)
        )
        .map((record) => this._normalizeStructuredRecord(record))
        .sort(this._sortStructuredRecords),
      compressionSummaries: visibleSummaries
        .map((summary) => this._normalizeStructuredSummary(summary))
        .sort(this._sortStructuredSummaries),
      ...(turnPagination ? { turnPagination } : {}),
    };
  }

  _resolveStructuredMessageAgentIds(manager, requestedAgentId) {
    if (requestedAgentId) {
      return [requestedAgentId];
    }

    const ids = new Set();
    for (const mapName of ['_turns', '_contextRecords', '_compressionSummaries', 'conversations']) {
      const map = manager?.[mapName];
      if (map && typeof map.keys === 'function') {
        for (const id of map.keys()) ids.add(id);
      }
    }

    return [...ids];
  }

  _structuredSummaryMatches(summary, taskId, visibleTurnIds) {
    if (!taskId) return true;
    const turnIds = Array.isArray(summary?.range?.turnIds) ? summary.range.turnIds : [];
    return turnIds.some((turnId) => visibleTurnIds.has(turnId));
  }

  _normalizeStructuredRecord(record) {
    return {
      ...record,
      payload: this._sanitizeInspectorPayload(record.payload ?? null),
      raw: this._sanitizeInspectorPayload(record.raw ?? record),
      metadata: this._sanitizeInspectorPayload(record.metadata ?? {}),
      references: this._sanitizeInspectorPayload(record.references ?? {}),
    };
  }

  _normalizeStructuredSummary(summary) {
    return {
      ...summary,
      metadata: this._sanitizeInspectorPayload(summary?.metadata ?? {}),
    };
  }

  _sortStructuredTurns(a, b) {
    const aStarted = new Date(a.startedAt || a.createdAt || 0).getTime();
    const bStarted = new Date(b.startedAt || b.createdAt || 0).getTime();
    if (aStarted !== bStarted) return aStarted - bStarted;
    return String(a.id || '').localeCompare(String(b.id || ''));
  }

  _sortStructuredRecords(a, b) {
    const aSequence = Number(a.sequence ?? a.turnSequence ?? 0);
    const bSequence = Number(b.sequence ?? b.turnSequence ?? 0);
    if (aSequence !== bSequence) return aSequence - bSequence;
    return String(a.id || '').localeCompare(String(b.id || ''));
  }

  _sortStructuredSummaries(a, b) {
    const aStart = Number(a?.range?.startIndex ?? 0);
    const bStart = Number(b?.range?.startIndex ?? 0);
    if (aStart !== bStart) return aStart - bStart;
    return String(a.id || '').localeCompare(String(b.id || ''));
  }

  async _loadMessageInspectorMessages() {
    const byKey = new Map();
    const add = (message) => {
      if (!message || typeof message !== 'object') return;
      const key =
        message.id ||
        `${message.from || message.agentId || 'unknown'}:${message.to || ''}:${message.createdAt || message.timestamp || byKey.size}`;
      if (!byKey.has(key)) {
        byKey.set(key, message);
      }
    };

    for (const messages of this._messagesByTaskId.values()) {
      for (const message of messages) add(message);
    }
    for (const messages of this._messagesByAgent.values()) {
      for (const message of messages) add(message);
    }

    const dir = this._getMessagesDir();
    if (dir && existsSync(dir)) {
      try {
        const files = await readdir(dir);
        for (const filename of files.filter((file) => file.endsWith('.jsonl'))) {
          const content = await readFile(path.join(dir, filename), 'utf8');
          for (const line of content.split('\n')) {
            if (!line.trim()) continue;
            try {
              add(JSON.parse(line));
            } catch (err) {
              void this.log.warn('消息观察器跳过无法解析的消息行', {
                filename,
                error: err.message,
              });
            }
          }
        }
      } catch (err) {
        void this.log.warn('消息观察器读取消息目录失败', { error: err.message });
      }
    }

    return [...byKey.values()];
  }

  _normalizeInspectorMessage(message) {
    const payload = message.payload ?? message.content ?? message.message ?? null;
    const contentPreview = this._buildInspectorContentPreview(payload);
    const artifactReferences = this._extractArtifactReferences(payload);
    const from = message.from ?? message.agentId ?? null;
    const to = message.to ?? null;
    const timestamp =
      message.createdAt || message.timestamp || message.deliveredAt || new Date(0).toISOString();
    const type = this._inferInspectorMessageType(message);

    return {
      id: message.id || `${from || 'message'}-${new Date(timestamp).getTime()}`,
      agentId: message.agentId || from || to || 'unknown',
      from,
      to,
      content: contentPreview,
      contentPreview,
      timestamp,
      createdAt: timestamp,
      type,
      taskId: message.taskId || payload?.taskId || null,
      payload: this._sanitizeInspectorPayload(payload),
      artifactReferences,
    };
  }

  _inferInspectorMessageType(message) {
    if (message.type === 'tool_call') return 'tool';
    if (
      message.type === 'error' ||
      message.payload?.kind === 'error' ||
      message.payload?.kind === 'abort'
    ) {
      return 'error';
    }
    if (message.from === 'user' || message.role === 'user') return 'user';
    if (message.from === 'system' || message.role === 'system') return 'system';
    return 'agent';
  }

  _buildInspectorContentPreview(payload) {
    if (payload === null || payload === undefined) return '';
    if (typeof payload === 'string') return this._truncateInspectorPreview(payload);
    if (typeof payload !== 'object') return this._truncateInspectorPreview(String(payload));

    for (const key of ['text', 'content', 'message']) {
      if (typeof payload[key] === 'string') {
        return this._truncateInspectorPreview(payload[key]);
      }
    }

    if (typeof payload.summary === 'string') return this._truncateInspectorPreview(payload.summary);
    if (typeof payload.title === 'string') return this._truncateInspectorPreview(payload.title);
    if (typeof payload.kind === 'string')
      return this._truncateInspectorPreview(`[${payload.kind}]`);
    return '';
  }

  _truncateInspectorPreview(value, maxLength = 2000) {
    if (typeof value !== 'string') return '';
    return value.length > maxLength ? `${value.slice(0, maxLength)}...` : value;
  }

  _sanitizeInspectorPayload(value, seen = new WeakSet()) {
    const redactedKeys = new Set([
      'content',
      'blob',
      'base64',
      'text',
      'data',
      'raw',
      'message',
      'body',
      'buffer',
      'bytes',
    ]);
    const sensitiveKeyPattern =
      /(^|_|\b)(api[-_]?key|authorization|bearer|cookie|credential|password|secret|token)(\b|_|$)/i;

    if (value === null || value === undefined) return value;
    if (typeof value === 'string') {
      return this._truncateInspectorPreview(value, 500);
    }
    if (typeof value !== 'object') return value;
    if (seen.has(value)) return '[Circular]';
    seen.add(value);

    if (Array.isArray(value)) {
      return value.map((item) => this._sanitizeInspectorPayload(item, seen));
    }

    const sanitized = {};
    for (const [key, child] of Object.entries(value)) {
      const normalizedKey = key.toLowerCase();
      if (redactedKeys.has(normalizedKey) || sensitiveKeyPattern.test(key)) {
        sanitized[key] = '[redacted]';
        continue;
      }
      sanitized[key] = this._sanitizeInspectorPayload(child, seen);
    }
    return sanitized;
  }

  _extractArtifactReferences(value, refs = [], seen = new WeakSet()) {
    if (!value || typeof value !== 'object') return refs;
    if (seen.has(value)) return refs;
    seen.add(value);

    if (
      value.kind === 'artifact_reference' ||
      (typeof value.ref === 'string' && value.ref.startsWith('artifact:')) ||
      (typeof value.artifactRef === 'string' && value.artifactRef.startsWith('artifact:'))
    ) {
      const id = value.id || String(value.ref || value.artifactRef).replace(/^artifact:/, '');
      refs.push({
        kind: 'artifact_reference',
        id,
        ref: value.ref || value.artifactRef || `artifact:${id}`,
        name: value.name || value.filename || id,
        type: value.type || value.contentType || 'application/octet-stream',
        version: value.version || null,
        taskId: value.taskId || null,
        messageId: value.messageId || value.metadata?.messageId || null,
      });
    }

    for (const nested of Object.values(value)) {
      if (Array.isArray(nested)) {
        for (const item of nested) this._extractArtifactReferences(item, refs, seen);
      } else if (nested && typeof nested === 'object') {
        this._extractArtifactReferences(nested, refs, seen);
      }
    }
    return refs;
  }

  /**
   * 获取智能体的最后活跃时间（基于消息）。
   * @param {string} agentId - 智能体ID
   * @returns {string|null} 最后活跃时间的 ISO 字符串，如果没有消息则返回 null
   */
  _getLastActiveAt(agentId) {
    const messages = this._messagesByAgent.get(agentId);
    if (!messages || messages.length === 0) {
      return null;
    }
    // 消息已按时间排序，取最后一条
    const lastMessage = messages[messages.length - 1];
    return lastMessage.createdAt || null;
  }

  /**
   * 处理 GET /api/agents - 列出所有智能体（从OrgPrimitives读取持久化数据）。
   * 会话页左侧列表用的就是这份（id / roleName / count）。
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetAgents(res) {
    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      // 从 OrgPrimitives 获取持久化的智能体数据
      const org = this.society.runtime.org;
      const persistedAgents = org ? org.listAgents() : [];
      const roles = org ? org.listRoles() : [];

      // 创建角色ID到名称的映射
      const roleMap = new Map(roles.map((r) => [r.id, r.name]));

      // 获取运算状态
      const runtime = this.society.runtime;
      const getComputeStatus = (agentId) => {
        if (runtime && typeof runtime.getAgentComputeStatus === 'function') {
          return runtime.getAgentComputeStatus(agentId);
        }
        return 'idle';
      };

      // 获取智能体姓名（避免因 _agentMetaById 未就绪导致整表 500）
      const getAgentName = (agentId) => {
        try {
          const map = runtime?._agentMetaById;
          if (!map || typeof map.get !== 'function') {
            return null;
          }
          const agentMeta = map.get(agentId);
          return agentMeta?.agentName || null;
        } catch {
          return null;
        }
      };

      const getLifecycleView = (agentId) => {
        try {
          return (
            runtime?._agentManager?.getAgentLifecycleView?.(agentId) ??
            runtime?.getAgentStatus?.(agentId) ??
            null
          );
        } catch {
          return null;
        }
      };

      // 构建智能体列表，包含 root 和 user
      const agents = [
        {
          id: 'root',
          roleId: 'root',
          roleName: '使者', // 显示名称改为"使者"
          parentAgentId: null,
          createdAt: null,
          lastActiveAt: this._getLastActiveAt('root'),
          status: 'active',
          computeStatus: getComputeStatus('root'),
          lifecycleStatus: getLifecycleView('root')?.lifecycleStatus ?? 'active',
          loaded: getLifecycleView('root')?.loaded ?? true,
          recoverable: getLifecycleView('root')?.recoverable ?? true,
          recoveryStatus: getLifecycleView('root')?.recoveryStatus ?? 'loaded',
          agentLoopId: runtime?.agentLoopRegistry?.getRootLoopId?.() ?? null,
          agentLoopServiceId: null,
          customName: this.getCustomName('root'),
          agentName: getAgentName('root'),
          availableActions: this._getAgentControlState('root').allowedActions,
          unavailableReasons: this._getAgentControlState('root').unavailableReasons,
        },
        {
          id: 'user',
          roleId: 'user',
          roleName: '用户', // 显示名称：用户端点
          parentAgentId: null,
          createdAt: null,
          lastActiveAt: this._getLastActiveAt('user'),
          status: 'active',
          computeStatus: getComputeStatus('user'),
          lifecycleStatus: getLifecycleView('user')?.lifecycleStatus ?? 'active',
          loaded: getLifecycleView('user')?.loaded ?? true,
          recoverable: getLifecycleView('user')?.recoverable ?? true,
          recoveryStatus: getLifecycleView('user')?.recoveryStatus ?? 'loaded',
          agentLoopId: null,
          agentLoopServiceId: null,
          customName: this.getCustomName('user'),
          agentName: getAgentName('user'),
          availableActions: this._getAgentControlState('user').allowedActions,
          unavailableReasons: this._getAgentControlState('user').unavailableReasons,
        },
        ...persistedAgents
          .filter((a) => a && typeof a.id === 'string' && a.id)
          .map((a) => {
            const view = getLifecycleView(a.id);
            return {
              id: a.id,
              roleId: a.roleId,
              roleName: roleMap.get(a.roleId) ?? a.roleId,
              parentAgentId: a.parentAgentId,
              createdAt: a.createdAt,
              lastActiveAt: view?.lastActiveAt ?? this._getLastActiveAt(a.id),
              status: a.status ?? 'active',
              lifecycleStatus: view?.lifecycleStatus ?? a.status ?? 'active',
              computeStatus: view?.computeStatus ?? getComputeStatus(a.id),
              loaded: view?.loaded ?? runtime?._agents?.has?.(a.id) ?? false,
              recoverable: view?.recoverable ?? true,
              recoveryStatus: view?.recoveryStatus ?? 'ready',
              lastLoadedAt: view?.lastLoadedAt ?? null,
              lastUnloadedAt: view?.lastUnloadedAt ?? null,
              lastRecoveredAt: view?.lastRecoveredAt ?? null,
              terminatedAt: a.terminatedAt,
              agentLoopId: a.agentLoopId,
              agentLoopServiceId: a.agentLoopServiceId ?? null,
              customName: this.getCustomName(a.id),
              agentName: view?.agentName ?? (a.agentName || getAgentName(a.id)),
              availableActions: this._getAgentControlState(a.id).allowedActions,
              unavailableReasons: this._getAgentControlState(a.id).unavailableReasons,
            };
          }),
      ];

      void this.log.debug('HTTP查询智能体列表', { count: agents.length });
      this._sendJson(res, 200, {
        agents,
        count: agents.length,
      });
    } catch (err) {
      void this.log.error('查询智能体列表失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/events - 获取最近的错误和重试事件。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetEvents(req, res) {
    try {
      const url = new URL(req.url, `http://localhost:${this.port}`);
      const since = url.searchParams.get('since');

      const { errors, retries } = this.getRecentEvents(since);

      this._sendJson(res, 200, {
        errors,
        retries,
        timestamp: formatLocalTime(),
      });
    } catch (err) {
      void this.log.error('获取事件失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * Agent 宿主（hostd 式）控制面。
   *
   * - GET  /api/agent-host/status                         宿主与会话清单
   * - GET  /api/agent-host/sessions/:id                   槽位状态（绑定/通道/回合）
   * - GET  /api/agent-host/sessions/:id/events?cursor=    事件的增量拉取（游标式，无长轮询）
   * - POST /api/agent-host/sessions/:id/release           释放槽位（账本保留）
   * - POST /api/agent-host/sessions/:id/restart           重启（解绑后重建绑定）
   * - POST /api/agent-host/sessions/:id/adopt             采纳（带上下文摘要接管）
   * - POST /api/agent-host/sessions/:id/permission        权限应答
   *
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   * @param {string} method
   * @param {string} pathname
   * @param {URL} url
   */
  async _handleAgentHostRoute(req, res, method, pathname, url) {
    const hostService = this.society?.runtime?.agentHostService ?? null;
    if (!hostService) {
      this._sendJson(res, 503, { error: 'agent_host_unavailable' });
      return;
    }
    const rest = pathname.slice('/api/agent-host'.length);
    if (rest === '' || rest === '/' || rest === '/status') {
      this._sendJson(res, 200, {
        hosts: hostService.hostsStatus(),
        sessions: hostService.sessions(),
      });
      return;
    }
    if (rest === '/sessions' || rest === '/sessions/') {
      this._sendJson(res, 200, { sessions: hostService.sessions() });
      return;
    }
    const match = rest.match(/^\/sessions\/([^/]+)(?:\/([a-z]+))?$/);
    if (!match) {
      this._sendJson(res, 404, { error: 'not_found' });
      return;
    }
    const sessionId = decodeURIComponent(match[1]);
    const action = match[2] ?? null;

    if (method === 'GET' && action === null) {
      this._sendJson(res, 200, { sessionId, state: hostService.state(sessionId) });
      return;
    }
    if (method === 'GET' && action === 'events') {
      const cursor = Number(url.searchParams.get('cursor') ?? 0) || 0;
      const limit = Number(url.searchParams.get('limit') ?? 200) || 200;
      // 游标式增量拉取：不等待新帧，节奏由轮询方承担。
      this._sendJson(res, 200, {
        sessionId,
        ...hostService.pullEvents(sessionId, cursor, limit),
      });
      return;
    }
    if (method === 'POST' && action === 'release') {
      await hostService.release(sessionId, 'gateway');
      this._sendJson(res, 200, { sessionId, released: true });
      return;
    }
    if (method === 'POST' && action === 'restart') {
      const recovery = await hostService.restart(sessionId);
      this._sendJson(res, 200, { sessionId, recovery });
      return;
    }
    if (method === 'POST' && action === 'adopt') {
      const body = await this._readJsonBody(req);
      if (!body?.contextSummary) {
        this._sendJson(res, 400, { error: 'session_adopt_requires_context_summary' });
        return;
      }
      await hostService.adopt(sessionId, {
        contextSummary: String(body.contextSummary),
        ...(body.workspacePath ? { workspacePath: String(body.workspacePath) } : {}),
        ...(body.systemPrompt ? { systemPrompt: String(body.systemPrompt) } : {}),
      });
      this._sendJson(res, 200, { sessionId, adopted: true, state: hostService.state(sessionId) });
      return;
    }
    if (method === 'POST' && action === 'permission') {
      const body = await this._readJsonBody(req);
      const answered = await hostService.answerRequest(
        sessionId,
        Number(body.requestId),
        body.response ?? { outcome: body.outcome ?? 'allow' }
      );
      this._sendJson(res, 200, { sessionId, answered });
      return;
    }
    this._sendJson(res, 404, { error: 'not_found' });
  }

  /** 读一个 JSON 请求体；没有体或体坏了都按空对象处理。 */
  _readJsonBody(req) {
    return new Promise((resolve) => {
      let body = '';
      req.on('data', (chunk) => {
        body += chunk;
      });
      req.on('end', () => {
        try {
          resolve(body ? JSON.parse(body) : {});
        } catch {
          resolve({});
        }
      });
    });
  }

  /**
   * 处理 GET /api/sse - SSE 实时事件推送。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleSse(req, res) {
    // 设置 SSE 响应头
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no'); // 禁用 Nginx 缓冲

    // 发送初始连接成功消息
    res.write(`event: connected\n`);
    res.write(`data: ${JSON.stringify({ timestamp: Date.now() })}\n\n`);

    // 将响应对象添加到客户端集合
    this._sseClients.add(res);

    // 记录连接
    const clientCount = this._sseClients.size;
    void this.log.info('SSE 客户端连接', { clientCount });

    // 处理客户端断开连接
    req.on('close', () => {
      this._sseClients.delete(res);
      const newClientCount = this._sseClients.size;
      void this.log.info('SSE 客户端断开', { clientCount: newClientCount });
    });
  }

  /**
   * 通知所有 SSE 客户端。
   * @param {string} event - 事件类型
   * @param {object} data - 事件数据
   */
  _notifySseClients(event, data) {
    if (this._sseClients.size === 0) {
      return;
    }

    const message = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
    const deadClients = new Set();

    for (const client of this._sseClients) {
      try {
        client.write(message);
      } catch (err) {
        // 标记为失效客户端
        deadClients.add(client);
      }
    }

    // 清理失效的客户端连接
    for (const client of deadClients) {
      this._sseClients.delete(client);
    }

    if (deadClients.size > 0) {
      const clientCount = this._sseClients.size;
      void this.log.debug('清理失效的 SSE 客户端', {
        removed: deadClients.size,
        remaining: clientCount,
      });
    }
  }

  /**
   * 处理 GET /api/roles - 列出所有角色及智能体数量。
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetRoles(res) {
    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      const org = this.society.runtime.org;
      const roles = org ? org.listRoles() : [];
      const agents = org ? org.listAgents() : [];

      // 统计每个角色的智能体数量
      const agentCountByRole = new Map();
      for (const agent of agents) {
        const count = agentCountByRole.get(agent.roleId) ?? 0;
        agentCountByRole.set(agent.roleId, count + 1);
      }

      // 构建角色列表，包含 root 和 user
      const rolesWithCount = [
        {
          id: 'root',
          name: '使者', // 显示名称改为"使者"
          rolePrompt: '系统根智能体',
          createdBy: null,
          createdAt: null,
          agentCount: 1,
          roleType: 'coordinator',
          agentLoopId: this.society.runtime.agentLoopRegistry?.getRootLoopId?.() ?? null,
          agentId: this.society.runtime.agentLoopRegistry?.getRootAgentId?.() || null,
          llmServiceId: null,
          toolGroups: ['org_management'], // root 角色硬编码为 org_management
          effectiveToolGroups: ['org_management'],
        },
        {
          id: 'user',
          name: '用户', // 与智能体列表展示一致
          rolePrompt: '用户端点',
          createdBy: null,
          createdAt: null,
          agentCount: 1,
          roleType: 'assistant',
          agentLoopId: null,
          llmServiceId: null,
          toolGroups: null, // user 不需要工具组
          effectiveToolGroups: [],
        },
        ...roles.map((r) => ({
          id: r.id,
          name: r.name,
          rolePrompt: r.rolePrompt,
          roleType: normalizeRoleType(r.roleType),
          createdBy: r.createdBy,
          createdAt: r.createdAt,
          agentCount: agentCountByRole.get(r.id) ?? 0,
          agentId: r.agentId ?? r.llmServiceId ?? null,
          agentLoopId: r.agentLoopId,
          llmServiceId: r.llmServiceId ?? null,
          toolGroups: r.toolGroups ?? null,
          effectiveToolGroups: resolveToolGroupsForRole(r),
        })),
      ];

      void this.log.debug('HTTP查询角色列表', { count: rolesWithCount.length });
      this._sendJson(res, 200, {
        roles: rolesWithCount,
        count: rolesWithCount.length,
      });
    } catch (err) {
      void this.log.error('查询角色列表失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /** 创建必须显式选择默认 Agent Loop 的角色。 */
  _handleCreateRole(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }
      if (typeof body?.name !== 'string' || !body.name.trim()) {
        this._sendJson(res, 400, { error: 'invalid_role_name' });
        return;
      }
      if (typeof body?.rolePrompt !== 'string') {
        this._sendJson(res, 400, { error: 'invalid_role_prompt' });
        return;
      }
      // 新写法直接给一个 Agent（设置界面与模型选型都走这条）；旧的 loop 写法仍然可用。
      const requestedAgentId =
        typeof body?.agentId === 'string' && body.agentId.trim() ? body.agentId.trim() : null;
      if (!requestedAgentId && !isAgentLoopId(body?.agentLoopId)) {
        this._sendJson(res, 400, { error: 'invalid_agent_loop' });
        return;
      }
      const providerServiceId =
        typeof body.llmServiceId === 'string' && body.llmServiceId.trim()
          ? body.llmServiceId.trim()
          : null;
      if (!requestedAgentId && body.agentLoopId === AGENT_LOOP_IDS.PROVIDER && !providerServiceId) {
        this._sendJson(res, 400, { error: 'provider_service_required' });
        return;
      }
      // Provider 与 DSH 可以按模型绑定；Codex / Grok / Claude 只按 Loop 绑定。
      if (
        !requestedAgentId
        && !acceptsServiceBinding(body.agentLoopId)
        && providerServiceId
      ) {
        this._sendJson(res, 400, { error: 'provider_service_not_allowed' });
        return;
      }

      try {
        const runtime = this.society?.runtime;
        if (!runtime?.org || !runtime.agentLoopRegistry) {
          this._sendJson(res, 500, { error: 'society_not_initialized' });
          return;
        }
        const binding = requestedAgentId
          ? runtime.agentLoopRegistry.resolveAgentBinding(
            runtime.agentLoopRegistry.assertSelectableAgent(requestedAgentId).agentId
          )
          : runtime.agentLoopRegistry.resolveRoleBinding(body.agentLoopId, providerServiceId);
        const role = await runtime.org.createRole({
          name: body.name.trim(),
          roleType: body.roleType,
          rolePrompt: body.rolePrompt,
          promptTemplateId: body.promptTemplateId,
          createdBy: 'root',
          agentId: requestedAgentId ?? binding.serviceId,
          agentLoopId: binding.agentLoopId,
          llmServiceId: providerServiceId,
          toolGroups: Array.isArray(body.toolGroups) ? body.toolGroups : undefined,
        });
        this._sendJson(res, 201, { ok: true, role });
      } catch (saveErr) {
        const message = saveErr?.message ?? String(saveErr);
        // 绑定类问题（Agent 不可用、loop 不合法、缺模型服务）都是调用方的问题。
        const status =
          message.includes('agent_loop')
          || message.includes('provider_service')
          || message.includes('agent_unavailable')
            ? 400
            : 500;
        this._sendJson(res, status, {
          error:
            status === 500
              ? 'create_failed'
              : message.includes('agent_unavailable')
                ? 'agent_unavailable'
                : 'invalid_agent_loop_binding',
          message,
        });
      }
    });
  }

  /** 更新角色绑定；已有智能体的快照不会被修改。 */
  _handleUpdateRoleAgentLoop(req, roleId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }
      if (roleId === 'root' || roleId === 'user') {
        this._sendJson(res, 400, { error: 'cannot_modify_system_role' });
        return;
      }
      const requestedAgentId =
        typeof body?.agentId === 'string' && body.agentId.trim() ? body.agentId.trim() : null;
      if (!requestedAgentId && !isAgentLoopId(body?.agentLoopId)) {
        this._sendJson(res, 400, { error: 'invalid_agent_loop' });
        return;
      }
      const providerServiceId =
        typeof body.llmServiceId === 'string' && body.llmServiceId.trim()
          ? body.llmServiceId.trim()
          : null;
      if (!requestedAgentId && body.agentLoopId === AGENT_LOOP_IDS.PROVIDER && !providerServiceId) {
        this._sendJson(res, 400, { error: 'provider_service_required' });
        return;
      }
      // Provider 与 DSH 可以按模型绑定；Codex / Grok / Claude 只按 Loop 绑定。
      if (
        !requestedAgentId
        && !acceptsServiceBinding(body.agentLoopId)
        && providerServiceId
      ) {
        this._sendJson(res, 400, { error: 'provider_service_not_allowed' });
        return;
      }

      try {
        const runtime = this.society?.runtime;
        if (!runtime?.org || !runtime.agentLoopRegistry) {
          this._sendJson(res, 500, { error: 'society_not_initialized' });
          return;
        }
        const binding = requestedAgentId
          ? runtime.agentLoopRegistry.resolveAgentBinding(
            runtime.agentLoopRegistry.assertSelectableAgent(requestedAgentId).agentId
          )
          : runtime.agentLoopRegistry.resolveRoleBinding(body.agentLoopId, providerServiceId);
        const role = await runtime.org.updateRole(roleId, {
          agentId: requestedAgentId ?? binding.serviceId,
          agentLoopId: binding.agentLoopId,
          llmServiceId: providerServiceId,
        });
        if (!role) {
          this._sendJson(res, 404, { error: 'role_not_found' });
          return;
        }
        this._sendJson(res, 200, { ok: true, role });
      } catch (saveErr) {
        const message = saveErr?.message ?? String(saveErr);
        this._sendJson(res, 400, { error: 'invalid_agent_loop_binding', message });
      }
    });
  }

  /**
   * 处理 GET /api/agent-messages/:agentId - 查询智能体消息。
   * 支持分页和筛选：
   * - ?limit=50&offset=0 - 分页参数
   * - ?type=user|assistant|tool_call|error - 按类型筛选
   * - ?search=keyword - 搜索关键词
   * - ?startDate=&endDate= - 按日期范围筛选
   * @param {string} agentId
   * @param {import("node:http").ServerResponse} res
   * @param {string} url - 完整URL（用于解析查询参数）
   */
  async _handleGetAgentMessages(agentId, res, url = '') {
    if (!agentId || agentId.trim() === '') {
      this._sendJson(res, 400, { error: 'missing_agent_id' });
      return;
    }

    try {
      // 解析查询参数
      const urlObj = new URL(url, `http://localhost`);
      const limit = parseInt(urlObj.searchParams.get('limit') || '50', 10);
      const offset = parseInt(urlObj.searchParams.get('offset') || '0', 10);
      const type = urlObj.searchParams.get('type') || null;
      const search = urlObj.searchParams.get('search') || null;
      const startDate = urlObj.searchParams.get('startDate') || null;
      const endDate = urlObj.searchParams.get('endDate') || null;

      // 加载所有消息
      const allMessages = await this._loadMessagesForAgent(agentId);

      // 应用筛选
      let filteredMessages = allMessages;

      // 按类型筛选
      if (type) {
        filteredMessages = filteredMessages.filter((msg) => {
          if (type === 'user') return msg.from === 'user' || msg.role === 'user';
          if (type === 'assistant') return msg.from !== 'user' && msg.from !== 'system';
          if (type === 'tool_call') return msg.type === 'tool_call';
          if (type === 'error')
            return msg.payload?.kind === 'error' || msg.payload?.kind === 'abort';
          return true;
        });
      }

      // 按关键词搜索
      if (search) {
        const searchLower = search.toLowerCase();
        filteredMessages = filteredMessages.filter((msg) => {
          const content = JSON.stringify(msg.payload || msg).toLowerCase();
          return content.includes(searchLower);
        });
      }

      // 按日期范围筛选
      if (startDate || endDate) {
        filteredMessages = filteredMessages.filter((msg) => {
          const msgDate = new Date(msg.createdAt).getTime();
          if (startDate && msgDate < new Date(startDate).getTime()) return false;
          if (endDate && msgDate > new Date(endDate).getTime()) return false;
          return true;
        });
      }

      // 分页（适合聊天界面：首次显示最新消息，按从旧到新排列）
      const total = filteredMessages.length;
      // offset=0: 取最新的 limit 条（数组末尾）
      // offset=50: 取更早的 limit 条
      const startIdx = Math.max(0, total - offset - limit);
      const endIdx = Math.max(0, total - offset);
      // slice 返回的就是从旧到新的顺序，不需要 reverse
      const paginatedMessages = filteredMessages.slice(startIdx, endIdx);

      // 生成会话分组（可选）
      const sessions = this._groupMessagesBySession(paginatedMessages);

      void this.log.debug('HTTP查询智能体消息', {
        agentId,
        total,
        filtered: filteredMessages.length,
        returned: paginatedMessages.length,
        sessions: sessions.length,
      });

      this._sendJson(res, 200, {
        agentId,
        messages: paginatedMessages,
        sessions,
        pagination: {
          total: filteredMessages.length,
          limit,
          offset,
          hasMore: offset + limit < filteredMessages.length,
        },
      });
    } catch (err) {
      void this.log.error('查询智能体消息失败', { agentId, error: err.message });
      this._sendJson(res, 500, { error: 'load_messages_failed', message: err.message });
    }
  }

  /**
   * 将消息按会话分组（通过检测时间间隔和taskId变化）
   * @param {Array} messages - 消息数组
   * @returns {Array} 会话分组数组
   */
  _groupMessagesBySession(messages) {
    const sessions = [];
    let currentSession = null;
    const TIME_GAP_MS = 30 * 60 * 1000; // 30分钟

    for (let i = 0; i < messages.length; i++) {
      const msg = messages[i];
      const msgDate = new Date(msg.createdAt).getTime();

      // 检测是否需要创建新会话
      const needsNewSession =
        !currentSession ||
        (msg.taskId && currentSession.taskId !== msg.taskId) ||
        (i > 0 && msgDate - new Date(messages[i - 1].createdAt).getTime() > TIME_GAP_MS);

      if (needsNewSession) {
        if (currentSession) {
          sessions.push(currentSession);
        }
        currentSession = {
          taskId: msg.taskId || `session_${sessions.length}`,
          startTime: msg.createdAt,
          endTime: msg.createdAt,
          messageCount: 0,
          messages: [],
        };
      }

      currentSession.messages.push(msg.id);
      currentSession.messageCount++;
      currentSession.endTime = msg.createdAt;
    }

    if (currentSession) {
      sessions.push(currentSession);
    }

    return sessions;
  }

  /**
   * 处理 GET /api/agent-conversation/:agentId - 获取智能体的对话历史（包含 reasoning_content）。
   * @param {string} agentId
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetAgentConversation(agentId, res) {
    if (!agentId || agentId.trim() === '') {
      this._sendJson(res, 400, { error: 'missing_agent_id' });
      return;
    }

    try {
      // 从对话历史文件中读取
      const conversationsDir = this._getConversationsDir();
      if (!conversationsDir) {
        this._sendJson(res, 200, { agentId, messages: [], thinkingMap: {} });
        return;
      }

      const filePath = path.join(conversationsDir, `${agentId}.json`);

      if (!existsSync(filePath)) {
        this._sendJson(res, 200, { agentId, messages: [], thinkingMap: {} });
        return;
      }

      const content = await readFile(filePath, 'utf8');
      const data = JSON.parse(content);
      const messages = data.messages || [];

      /** @param {object} msg @returns {boolean} */
      const messageHasRecordTime = (msg) => {
        if (!msg || typeof msg !== 'object') return false;
        for (const k of ['timestamp', 'createdAt', 'updatedAt', 'time', 'date']) {
          const v = msg[k];
          if (typeof v === 'string' && v.trim()) return true;
          if (typeof v === 'number' && !Number.isNaN(v)) return true;
        }
        return false;
      };
      const updatedAtMs = data.updatedAt ? Date.parse(data.updatedAt) : NaN;
      const baseMs = Number.isFinite(updatedAtMs) ? updatedAtMs : Date.now();
      for (let i = 0; i < messages.length; i++) {
        const msg = messages[i];
        if (!messageHasRecordTime(msg)) {
          msg.timestamp = new Date(baseMs - (messages.length - 1 - i) * 1000).toISOString();
        }
      }

      // 提取 reasoning_content，建立多种 key 到 reasoning_content 的映射
      const thinkingMap = {};
      let msgIndex = 0;
      for (const msg of messages) {
        if (msg.role === 'assistant' && msg.reasoning_content) {
          // 如果有 tool_calls，用第一个 tool_call 的 id 作为 key
          if (msg.tool_calls && msg.tool_calls.length > 0) {
            const callId = msg.tool_calls[0].id;
            if (callId) {
              thinkingMap[callId] = msg.reasoning_content;
            }
          }
          // 用消息内容作为备用 key（用于没有 tool_calls 的情况）
          if (msg.content) {
            const contentKey = `content:${msg.content.substring(0, 100)}`;
            thinkingMap[contentKey] = msg.reasoning_content;
          }
          // 用消息索引作为兜底 key（用于 content 为空且没有 tool_calls 的情况）
          thinkingMap[`index:${msgIndex}`] = msg.reasoning_content;
        }
        msgIndex++;
      }

      void this.log.debug('HTTP查询智能体对话历史', {
        agentId,
        messageCount: messages.length,
        thinkingCount: Object.keys(thinkingMap).length,
      });
      this._sendJson(res, 200, {
        agentId,
        messages,
        thinkingMap,
      });
    } catch (err) {
      void this.log.error('查询智能体对话历史失败', { agentId, error: err.message });
      this._sendJson(res, 500, { error: 'load_conversation_failed', message: err.message });
    }
  }

  /**
   * 获取对话历史目录路径。
   * @returns {string|null}
   */
  _getConversationsDir() {
    if (!this.society || !this.society.runtime || !this.society.runtime.config) {
      return null;
    }
    const runtimeDir = this.society.runtime.config.runtimeDir;
    if (!runtimeDir) return null;
    return path.join(runtimeDir, 'conversations');
  }

  /**
   * 处理 GET /api/agent/:agentId/system-prompt - 获取智能体的完整 system prompt。
   * @param {string} agentId
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetAgentSystemPrompt(agentId, res) {
    if (!agentId || agentId.trim() === '') {
      this._sendJson(res, 400, { error: 'missing_agent_id' });
      return;
    }

    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      const runtime = this.society.runtime;

      // 获取智能体信息（先从运行中的智能体获取，如果没有则从持久化数据获取）
      let agent = runtime._agents.get(agentId);
      let rolePrompt = '';

      if (!agent && agentId !== 'root' && agentId !== 'user') {
        // 尝试从 OrgPrimitives 获取已终止的智能体信息
        const org = runtime.org;
        if (org) {
          const persistedAgent = org.getAgent(agentId);
          if (persistedAgent) {
            // 获取角色的 rolePrompt
            const role = org.getRole(persistedAgent.roleId);
            rolePrompt = role?.rolePrompt || '';
            // 构造一个临时的 agent 对象
            agent = {
              id: persistedAgent.id,
              roleId: persistedAgent.roleId,
              roleName: role?.name || persistedAgent.roleId,
              rolePrompt: rolePrompt,
            };
          }
        }

        // 如果还是找不到，返回 404
        if (!agent) {
          this._sendJson(res, 404, { error: 'agent_not_found', agentId });
          return;
        }
      }

      // 构建上下文对象（模拟 LlmHandler 中的上下文构建）
      const ctx = {
        agent: agent || { id: agentId, rolePrompt: '' },
        systemBasePrompt: runtime.systemBasePrompt || '',
        systemComposeTemplate: runtime.systemComposeTemplate || '',
        systemToolRules: runtime.systemToolRules || '',
        systemWorkspacePrompt: runtime.systemWorkspacePrompt || '',
        tools: {
          composePrompt: (parts) => runtime.prompts.compose(parts),
        },
      };

      // 使用 ContextBuilder 构建 system prompt
      let systemPrompt = '';
      if (
        runtime._contextBuilder &&
        typeof runtime._contextBuilder.buildSystemPromptForAgent === 'function'
      ) {
        systemPrompt = runtime._contextBuilder.buildSystemPromptForAgent(ctx);
      } else {
        // 降级方案：使用旧的方法
        systemPrompt = runtime._buildSystemPromptForAgent(ctx);
      }

      void this.log.debug('HTTP查询智能体 system prompt', {
        agentId,
        promptLength: systemPrompt.length,
      });
      this._sendJson(res, 200, {
        agentId,
        systemPrompt,
        length: systemPrompt.length,
      });
    } catch (err) {
      void this.log.error('查询智能体 system prompt 失败', {
        agentId,
        error: err.message,
        stack: err.stack,
      });
      this._sendJson(res, 500, { error: 'get_system_prompt_failed', message: err.message });
    }
  }

  /**
   * 处理 GET /api/org/tree - 获取组织层级树结构。
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetOrgTree(res) {
    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      const org = this.society.runtime.org;
      const agents = org ? org.listAgents() : [];
      const roles = org ? org.listRoles() : [];

      // 创建角色ID到名称的映射
      const roleMap = new Map(roles.map((r) => [r.id, r.name]));

      // 构建智能体映射
      const agentMap = new Map();
      agentMap.set('root', {
        id: 'root',
        roleName: '系统',
        parentAgentId: null,
        status: 'active',
        children: [],
      });
      agentMap.set('user', {
        id: 'user',
        roleName: '用户',
        parentAgentId: null,
        status: 'active',
        children: [],
      });

      for (const agent of agents) {
        agentMap.set(agent.id, {
          id: agent.id,
          roleName: roleMap.get(agent.roleId) ?? agent.roleId,
          parentAgentId: agent.parentAgentId,
          status: agent.status ?? 'active',
          children: [],
        });
      }

      // 构建树结构
      const roots = [];
      for (const [id, node] of agentMap) {
        if (node.parentAgentId && agentMap.has(node.parentAgentId)) {
          agentMap.get(node.parentAgentId).children.push(node);
        } else if (id === 'root' || id === 'user') {
          roots.push(node);
        } else if (!node.parentAgentId) {
          roots.push(node);
        }
      }

      void this.log.debug('HTTP查询组织树', { nodeCount: agentMap.size });
      this._sendJson(res, 200, {
        tree: roots,
        nodeCount: agentMap.size,
      });
    } catch (err) {
      void this.log.error('查询组织树失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/org/role-tree - 获取角色从属关系树结构。
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetRoleTree(res) {
    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      const org = this.society.runtime.org;
      const roles = org ? org.listRoles() : [];
      const agents = org ? org.listAgents() : [];

      // 统计每个角色的智能体数量（区分活跃和已终止）
      const agentCountByRole = new Map();
      const activeAgentCountByRole = new Map();
      for (const agent of agents) {
        const count = agentCountByRole.get(agent.roleId) ?? 0;
        agentCountByRole.set(agent.roleId, count + 1);

        if (agent.status !== 'terminated') {
          const activeCount = activeAgentCountByRole.get(agent.roleId) ?? 0;
          activeAgentCountByRole.set(agent.roleId, activeCount + 1);
        }
      }

      // 构建角色映射
      const roleMap = new Map();

      // 添加系统角色
      roleMap.set('root', {
        id: 'root',
        name: 'root',
        createdBy: null,
        agentCount: 1,
        activeAgentCount: 1,
        children: [],
      });

      // 添加用户定义的角色
      for (const role of roles) {
        roleMap.set(role.id, {
          id: role.id,
          name: role.name,
          createdBy: role.createdBy,
          createdAt: role.createdAt,
          agentCount: agentCountByRole.get(role.id) ?? 0,
          activeAgentCount: activeAgentCountByRole.get(role.id) ?? 0,
          children: [],
        });
      }

      // 构建树结构（基于 createdBy 关系）
      // createdBy 是创建该角色的智能体 ID，我们需要找到该智能体所属的角色
      const agentToRoleMap = new Map();
      agentToRoleMap.set('root', 'root');
      for (const agent of agents) {
        agentToRoleMap.set(agent.id, agent.roleId);
      }

      const roots = [];
      for (const [id, node] of roleMap) {
        if (id === 'root') {
          roots.push(node);
          continue;
        }

        // 找到创建者智能体所属的角色
        const creatorAgentId = node.createdBy;
        const parentRoleId = creatorAgentId ? agentToRoleMap.get(creatorAgentId) : null;

        if (parentRoleId && roleMap.has(parentRoleId)) {
          roleMap.get(parentRoleId).children.push(node);
        } else {
          // 如果找不到父角色，作为根节点
          roots.push(node);
        }
      }

      void this.log.debug('HTTP查询角色树', { nodeCount: roleMap.size });
      this._sendJson(res, 200, {
        tree: roots,
        nodeCount: roleMap.size,
      });
    } catch (err) {
      void this.log.error('查询角色树失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/agent/:agentId/custom-name - 设置智能体自定义名称。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} agentId - 智能体ID
   * @param {import("node:http").ServerResponse} res
   */
  _handleSetCustomName(req, agentId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      const customName = body?.customName;
      if (customName !== undefined && typeof customName !== 'string') {
        this._sendJson(res, 400, {
          error: 'invalid_custom_name',
          message: 'customName 必须是字符串',
        });
        return;
      }

      try {
        await this.setCustomName(agentId, customName || '');
        void this.log.info('设置智能体自定义名称', {
          agentId,
          customName: customName || '(cleared)',
        });
        this._sendJson(res, 200, {
          ok: true,
          agentId,
          customName: this.getCustomName(agentId),
        });
      } catch (saveErr) {
        void this.log.error('保存自定义名称失败', { agentId, error: saveErr.message });
        this._sendJson(res, 500, { error: 'save_failed', message: saveErr.message });
      }
    });
  }

  _getAgentControlState(agentId) {
    const runtime = this.society?.runtime;
    const orgAgent = runtime?.org?.getAgent?.(agentId) || null;
    const isSystemAgent = agentId === 'root' || agentId === 'user';
    const inMemoryAgent = runtime?._agents?.get?.(agentId) || null;
    const exists = isSystemAgent || !!orgAgent || !!inMemoryAgent;
    const lifecycleStatus = orgAgent?.status || (exists ? 'active' : null);
    const computeStatus =
      runtime && typeof runtime.getAgentComputeStatus === 'function'
        ? runtime.getAgentComputeStatus(agentId)
        : 'idle';

    const allowedActions = [];
    const unavailableReasons = {};
    if (!exists) {
      return {
        exists,
        isSystemAgent,
        lifecycleStatus,
        computeStatus,
        allowedActions,
        unavailableReasons: {
          pause: 'agent_not_found',
          resume: 'agent_not_found',
          terminate: 'agent_not_found',
        },
      };
    }

    if (lifecycleStatus === 'terminated') {
      unavailableReasons.pause = 'agent_already_terminated';
      unavailableReasons.resume = 'agent_already_terminated';
      unavailableReasons.terminate = 'agent_already_terminated';
      return {
        exists,
        isSystemAgent,
        lifecycleStatus,
        computeStatus,
        allowedActions,
        unavailableReasons,
      };
    }

    if (lifecycleStatus === 'paused' || computeStatus === 'paused') {
      allowedActions.push('resume');
      unavailableReasons.pause = 'agent_already_paused';
    } else {
      allowedActions.push('pause');
      unavailableReasons.resume = 'agent_not_paused';
    }

    if (isSystemAgent) {
      unavailableReasons.terminate = 'cannot_terminate_system_agent';
    } else {
      allowedActions.push('terminate');
    }

    return {
      exists,
      isSystemAgent,
      lifecycleStatus,
      computeStatus,
      allowedActions,
      unavailableReasons,
    };
  }

  async _handleGetAgentContextPanel(agentId, res) {
    if (!this.society || !this.society.runtime) {
      this._sendJson(res, 500, { ok: false, error: 'society_not_initialized' });
      return;
    }

    const state = this._getAgentControlState(agentId);
    if (!state.exists) {
      this._sendJson(res, 404, {
        ok: false,
        error: 'agent_not_found',
        message: '智能体不存在',
        agentId,
      });
      return;
    }

    const runtime = this.society.runtime;
    const conversationManager = runtime._conversationManager;
    if (!conversationManager || typeof conversationManager.getContextPanelStatus !== 'function') {
      this._sendJson(res, 500, {
        ok: false,
        error: 'context_manager_unavailable',
        message: '上下文管理器不可用',
        agentId,
      });
      return;
    }

    const panel = conversationManager.getContextPanelStatus(agentId);
    if (!panel.ok) {
      const statusCode = panel.error === 'conversation_not_found' ? 404 : 400;
      this._sendJson(res, statusCode, {
        ok: false,
        error: panel.error,
        message:
          panel.error === 'conversation_not_found'
            ? '未找到该智能体的历史上下文'
            : '上下文状态查询失败',
        agentId,
      });
      return;
    }

    let memory = {
      ok: true,
      agentId,
      available: false,
      entries: [],
    };
    if (runtime.memorySystem && typeof runtime.memorySystem.getMemoryOverview === 'function') {
      memory = await runtime.memorySystem.getMemoryOverview(agentId);
    }

    this._sendJson(res, 200, {
      ok: true,
      agentId,
      context: panel.context,
      history: panel.history,
      memory: memory.ok
        ? {
            available: memory.available === true,
            entries: Array.isArray(memory.entries) ? memory.entries : [],
          }
        : {
            available: false,
            entries: [],
            error: memory.error || 'memory_unavailable',
          },
    });
  }

  async _handleCompressAgentContext(req, agentId, res) {
    if (!this.society || !this.society.runtime) {
      this._sendJson(res, 500, { ok: false, error: 'society_not_initialized' });
      return;
    }

    let body = {};
    try {
      body = await new Promise((resolve, reject) => {
        this._readJsonBody(req, (err, parsed) => {
          if (err) {
            reject(err);
            return;
          }
          resolve(parsed || {});
        });
      });
    } catch (err) {
      this._sendJson(res, 400, {
        ok: false,
        error: 'invalid_json',
        message: err.message,
        agentId,
      });
      return;
    }

    const state = this._getAgentControlState(agentId);
    if (!state.exists) {
      this._sendJson(res, 404, {
        ok: false,
        error: 'agent_not_found',
        message: '智能体不存在',
        agentId,
      });
      return;
    }

    const summary = typeof body?.summary === 'string' ? body.summary.trim() : '';
    if (!summary) {
      this._sendJson(res, 400, {
        ok: false,
        error: 'invalid_summary',
        message: '必须提供非空 summary',
        agentId,
      });
      return;
    }

    const keepRecentCountRaw = body?.keepRecentCount ?? 10;
    const keepRecentCount =
      typeof keepRecentCountRaw === 'number' && Number.isFinite(keepRecentCountRaw)
        ? Math.max(1, Math.min(50, Math.floor(keepRecentCountRaw)))
        : 10;

    const runtime = this.society.runtime;
    const conversationManager = runtime._conversationManager;
    const before =
      typeof conversationManager?.getContextPanelStatus === 'function'
        ? conversationManager.getContextPanelStatus(agentId)
        : { ok: false, error: 'context_manager_unavailable' };
    if (!before.ok) {
      const statusCode = before.error === 'conversation_not_found' ? 404 : 500;
      this._sendJson(res, statusCode, {
        ok: false,
        error: before.error,
        message:
          before.error === 'conversation_not_found'
            ? '未找到该智能体的历史上下文'
            : '上下文管理器不可用',
        agentId,
      });
      return;
    }

    const result =
      typeof runtime._executeCompressContext === 'function'
        ? runtime._executeCompressContext({ agent: { id: agentId } }, { summary, keepRecentCount })
        : conversationManager.compress(agentId, summary, keepRecentCount);

    if (!result?.ok) {
      this._sendJson(res, 400, {
        ok: false,
        error: result?.error || 'compress_failed',
        message: '上下文压缩失败',
        agentId,
      });
      return;
    }

    await conversationManager.persistConversationNow?.(agentId);
    const after = conversationManager.getContextPanelStatus(agentId);
    this._sendJson(res, 200, {
      ok: true,
      agentId,
      compressed: result.compressed === true,
      originalCount: result.originalCount ?? before.history?.messageCount ?? null,
      newCount: result.newCount ?? after.history?.messageCount ?? null,
      keepRecentCount,
      message: result.compressed === true ? '上下文已压缩' : '历史消息不足，暂不需要压缩',
      before: before.context,
      after: after.ok ? after.context : null,
      history: after.ok ? after.history : null,
    });
  }

  async _setOrgAgentStatus(agentId, status, extra = {}) {
    const org = this.society?.runtime?.org;
    const agent = org?.getAgent?.(agentId);
    if (agent) {
      Object.assign(agent, {
        status,
        updatedAt: formatLocalTime(),
        ...extra,
      });
      await org.persist?.();
    }
  }

  async _handleAgentControlAction(req, agentId, action, res) {
    if (!this.society || !this.society.runtime) {
      this._sendJson(res, 500, { ok: false, error: 'society_not_initialized' });
      return;
    }

    let body = {};
    try {
      body = await new Promise((resolve, reject) => {
        this._readJsonBody(req, (err, parsed) => {
          if (err) {
            reject(err);
            return;
          }
          resolve(parsed || {});
        });
      });
    } catch (err) {
      this._sendJson(res, 400, {
        ok: false,
        error: 'invalid_json',
        message: err.message,
      });
      return;
    }

    const runtime = this.society.runtime;
    const before = this._getAgentControlState(agentId);
    if (!before.exists) {
      this._sendJson(res, 404, {
        ok: false,
        error: 'agent_not_found',
        message: '智能体不存在',
        agentId,
      });
      return;
    }

    if (!before.allowedActions.includes(action)) {
      const reason = before.unavailableReasons[action] || 'agent_action_not_allowed';
      this._sendJson(res, 409, {
        ok: false,
        error: reason,
        message: `智能体当前状态不允许执行 ${action}`,
        agentId,
        action,
        currentStatus: before.lifecycleStatus,
        computeStatus: before.computeStatus,
        allowedActions: before.allowedActions,
      });
      return;
    }

    const reason =
      typeof body?.reason === 'string' && body.reason.trim()
        ? body.reason.trim()
        : action === 'terminate'
          ? '用户终止'
          : action === 'pause'
            ? '用户暂停'
            : '用户恢复';

    try {
      if (action === 'pause') {
        runtime.abortAgentLlmCall?.(agentId);
        runtime.setAgentComputeStatus?.(agentId, 'paused');
        await this._setOrgAgentStatus(agentId, 'paused', {
          pausedAt: formatLocalTime(),
          pauseReason: reason,
        });
      } else if (action === 'resume') {
        runtime.setAgentComputeStatus?.(agentId, 'idle');
        await this._setOrgAgentStatus(agentId, 'active', {
          resumedAt: formatLocalTime(),
          resumeReason: reason,
        });
      } else if (action === 'terminate') {
        runtime.abortAgentLlmCall?.(agentId);
        runtime.bus?.clearQueue?.(agentId);
        runtime.setAgentComputeStatus?.(agentId, 'stopped');
        await runtime.org.recordTermination(agentId, body?.requestedBy || 'user', reason);
        runtime._agents?.delete?.(agentId);
        runtime._conversations?.delete?.(agentId);
        runtime._agentMetaById?.delete?.(agentId);
        runtime._agentLastActivityTime?.delete?.(agentId);
        runtime._idleWarningEmitted?.delete?.(agentId);
      }

      const after = this._getAgentControlState(agentId);
      this._sendJson(res, 200, {
        ok: true,
        success: true,
        agentId,
        action,
        previousStatus: before.lifecycleStatus,
        status: after.lifecycleStatus,
        computeStatus: after.computeStatus,
        allowedActions: after.allowedActions,
        unavailableReasons: after.unavailableReasons,
        message:
          action === 'terminate'
            ? '智能体已终止'
            : action === 'pause'
              ? '智能体已暂停'
              : '智能体已恢复',
      });
    } catch (err) {
      void this.log.error('智能体控制动作失败', {
        agentId,
        action,
        error: err.message,
        stack: err.stack,
      });
      this._sendJson(res, 500, {
        ok: false,
        error: 'agent_action_failed',
        message: err.message,
        agentId,
        action,
      });
    }
  }

  /**
   * 处理 DELETE /api/agent/:agentId - 删除智能体（软删除）。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} agentId - 智能体ID
   * @param {import("node:http").ServerResponse} res
   */
  _handleDeleteAgent(req, agentId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      const reason = body?.reason || '用户删除';
      const deletedBy = body?.deletedBy || 'user';

      try {
        if (!this.society || !this.society.runtime || !this.society.runtime.org) {
          this._sendJson(res, 500, { error: 'society_not_initialized' });
          return;
        }

        const org = this.society.runtime.org;
        const agent = org.getAgent(agentId);

        if (!agent) {
          this._sendJson(res, 404, { error: 'agent_not_found', message: '智能体不存在' });
          return;
        }

        if (agent.status === 'terminated') {
          this._sendJson(res, 400, {
            error: 'agent_already_terminated',
            message: '智能体已被终止',
          });
          return;
        }

        // 不允许删除系统智能体
        if (agentId === 'root' || agentId === 'user') {
          this._sendJson(res, 400, {
            error: 'cannot_delete_system_agent',
            message: '不能删除系统智能体',
          });
          return;
        }

        const termination = await org.recordTermination(agentId, deletedBy, reason);

        void this.log.info('删除智能体', { agentId, deletedBy, reason });
        this._sendJson(res, 200, {
          ok: true,
          agentId,
          termination,
        });
      } catch (deleteErr) {
        void this.log.error('删除智能体失败', { agentId, error: deleteErr.message });
        this._sendJson(res, 500, { error: 'delete_failed', message: deleteErr.message });
      }
    });
  }

  /**
   * 处理 DELETE /api/role/:roleId - 删除角色（软删除）。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} roleId - 角色ID
   * @param {import("node:http").ServerResponse} res
   */
  _handleDeleteRole(req, roleId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      const reason = body?.reason || '用户删除';
      const deletedBy = body?.deletedBy || 'user';

      try {
        if (!this.society || !this.society.runtime || !this.society.runtime.org) {
          this._sendJson(res, 500, { error: 'society_not_initialized' });
          return;
        }

        const org = this.society.runtime.org;
        const role = org.getRole(roleId);

        if (!role) {
          this._sendJson(res, 404, { error: 'role_not_found', message: '角色不存在' });
          return;
        }

        if (role.status === 'deleted') {
          this._sendJson(res, 400, { error: 'role_already_deleted', message: '角色已被删除' });
          return;
        }

        // 不允许删除系统角色
        if (roleId === 'root' || roleId === 'user') {
          this._sendJson(res, 400, {
            error: 'cannot_delete_system_role',
            message: '不能删除系统角色',
          });
          return;
        }

        const deleteResult = await org.deleteRole(roleId, deletedBy, reason);

        void this.log.info('删除角色', {
          roleId,
          roleName: role.name,
          deletedBy,
          reason,
          affectedAgentsCount: deleteResult.affectedAgents.length,
          affectedRolesCount: deleteResult.affectedRoles.length,
        });

        this._sendJson(res, 200, {
          ok: true,
          roleId,
          roleName: role.name,
          deleteResult,
        });
      } catch (deleteErr) {
        void this.log.error('删除角色失败', { roleId, error: deleteErr.message });
        this._sendJson(res, 500, { error: 'delete_failed', message: deleteErr.message });
      }
    });
  }

  /**
   * 处理 POST /api/agent/:agentId/abort - 中断智能体的 LLM 调用。
   * @param {string} agentId - 智能体ID
   * @param {import("node:http").ServerResponse} res
   */
  async _handleAbortLlmCall(agentId, res) {
    if (!this.society || !this.society.runtime) {
      void this.log.error('中断请求失败：系统未初始化', { agentId });
      this._sendJson(res, 500, { error: 'society_not_initialized' });
      return;
    }

    try {
      const result = await this.society.runtime.abortAgentLlmCall(agentId);

      if (!result.ok) {
        const statusCode = result.reason === 'agent_not_found' ? 404 : 400;
        void this.log.warn('中断请求失败', {
          agentId,
          reason: result.reason,
          statusCode,
        });
        this._sendJson(res, statusCode, { error: result.reason });
        return;
      }

      void this.log.info('处理 LLM 中断请求', {
        agentId,
        aborted: result.aborted,
        reason: result.reason ?? null,
      });

      this._sendJson(res, 200, {
        ok: true,
        agentId,
        aborted: result.aborted,
        reason: result.reason ?? null,
        timestamp: formatLocalTime(),
      });
    } catch (err) {
      const errorMessage = err?.message ?? String(err);
      void this.log.error('处理中断请求时发生异常', {
        agentId,
        error: errorMessage,
        stack: err?.stack ?? null,
      });

      this._sendJson(res, 500, {
        error: 'internal_error',
        message: errorMessage,
        agentId,
      });
    }
  }

  /**
   * 处理 GET /api/agent-custom-names - 获取所有智能体自定义名称。
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetCustomNames(res) {
    try {
      const customNames = this.getAllCustomNames();
      void this.log.debug('HTTP查询自定义名称', { count: Object.keys(customNames).length });
      this._sendJson(res, 200, { customNames });
    } catch (err) {
      void this.log.error('查询自定义名称失败', { error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/role/:roleId/prompt - 更新角色职责提示词。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} roleId - 角色ID
   * @param {import("node:http").ServerResponse} res
   */
  _handleUpdateRolePrompt(req, roleId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      const rolePrompt = body?.rolePrompt;
      if (rolePrompt === undefined || typeof rolePrompt !== 'string') {
        this._sendJson(res, 400, {
          error: 'invalid_role_prompt',
          message: 'rolePrompt 必须是字符串',
        });
        return;
      }

      // 检查是否是系统角色
      if (roleId === 'root' || roleId === 'user') {
        this._sendJson(res, 400, {
          error: 'cannot_modify_system_role',
          message: '不能修改系统角色',
        });
        return;
      }

      try {
        if (!this.society || !this.society.runtime || !this.society.runtime.org) {
          this._sendJson(res, 500, { error: 'society_not_initialized' });
          return;
        }

        const org = this.society.runtime.org;
        const updatedRole = await org.updateRole(roleId, { rolePrompt });

        if (!updatedRole) {
          this._sendJson(res, 404, { error: 'role_not_found', message: '角色不存在' });
          return;
        }

        void this.log.info('更新角色职责提示词', { roleId, promptLength: rolePrompt.length });
        this._sendJson(res, 200, {
          ok: true,
          role: updatedRole,
        });
      } catch (saveErr) {
        void this.log.error('更新角色职责提示词失败', { roleId, error: saveErr.message });
        this._sendJson(res, 500, { error: 'update_failed', message: saveErr.message });
      }
    });
  }

  /**
   * 处理 GET /api/llm-services - 获取所有 LLM 服务列表。
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetLlmServices(res) {
    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      const runtime = this.society.runtime;
      const serviceRegistry = runtime.serviceRegistry;

      if (!serviceRegistry) {
        // 如果没有服务注册表，返回空列表
        this._sendJson(res, 200, { services: [], count: 0 });
        return;
      }

      const services = serviceRegistry.getServices().map((s) => ({
        id: s.id,
        name: s.name,
        description: s.description || '',
        capabilityTags: s.capabilityTags || [],
        model: s.model,
        transport: s.transport || 'openai-compatible',
      }));

      void this.log.debug('HTTP查询LLM服务列表', { count: services.length });
      this._sendJson(res, 200, { services, count: services.length });
    } catch (err) {
      void this.log.error('查询LLM服务列表失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/role/:roleId/llm-service - 更新角色的 LLM 服务。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} roleId - 角色ID
   * @param {import("node:http").ServerResponse} res
   */
  _handleUpdateRoleLlmService(req, roleId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      // llmServiceId 可以是字符串或 null（表示使用默认服务）
      const llmServiceId = body?.llmServiceId;
      if (llmServiceId !== null && llmServiceId !== undefined && typeof llmServiceId !== 'string') {
        this._sendJson(res, 400, {
          error: 'invalid_llm_service_id',
          message: 'llmServiceId 必须是字符串或 null',
        });
        return;
      }

      // 检查是否是系统角色
      if (roleId === 'root' || roleId === 'user') {
        this._sendJson(res, 400, {
          error: 'cannot_modify_system_role',
          message: '不能修改系统角色',
        });
        return;
      }

      try {
        if (!this.society || !this.society.runtime || !this.society.runtime.org) {
          this._sendJson(res, 500, { error: 'society_not_initialized' });
          return;
        }

        const org = this.society.runtime.org;
        const currentRole = org.getRole(roleId);
        if (!currentRole) {
          this._sendJson(res, 404, { error: 'role_not_found', message: '角色不存在' });
          return;
        }
        if (!acceptsServiceBinding(currentRole.agentLoopId)) {
          this._sendJson(res, 400, {
            error: 'invalid_agent_loop',
            message: '只有 provider 与 dsh loop 可以更新 llmServiceId',
          });
          return;
        }
        if (llmServiceId) {
          this.society.runtime.agentLoopRegistry?.resolveRoleBinding(
            currentRole.agentLoopId,
            llmServiceId
          );
        }
        const updatedRole = await org.updateRole(roleId, { llmServiceId: llmServiceId ?? null });

        if (!updatedRole) {
          this._sendJson(res, 404, { error: 'role_not_found', message: '角色不存在' });
          return;
        }

        void this.log.info('更新角色LLM服务', { roleId, llmServiceId: updatedRole.llmServiceId });
        this._sendJson(res, 200, {
          ok: true,
          role: updatedRole,
        });
      } catch (saveErr) {
        void this.log.error('更新角色LLM服务失败', { roleId, error: saveErr.message });
        this._sendJson(res, 400, { error: 'update_failed', message: saveErr.message });
      }
    });
  }

  /**
   * 处理静态文件请求。
   * @param {string} pathname - 请求路径
   * @param {import("node:http").ServerResponse} res
   */
  async _handleStaticFile(pathname, res) {
    // 移除 /web/ 前缀，获取相对路径
    let relativePath = pathname.replace(/^\/web\/?/, '');
    if (!relativePath || relativePath === '') {
      relativePath = 'index.html';
    }

    // 构建文件路径（相对于项目根目录的 web/modern/dist 文件夹）
    const filePath = path.join(process.cwd(), 'web', 'modern', 'dist', relativePath);

    // 安全检查：防止路径遍历攻击
    const webDir = path.join(process.cwd(), 'web', 'modern', 'dist');
    const resolvedPath = path.resolve(filePath);
    if (!resolvedPath.startsWith(webDir)) {
      void this.log.warn('路径访问被拒绝', { resolvedPath, webDir });
      this._sendJson(res, 403, { error: 'forbidden', message: '路径访问被拒绝' });
      return;
    }

    try {
      // 检查文件是否存在
      if (!existsSync(resolvedPath)) {
        // 对于 SPA 应用，当文件不存在时返回 index.html（让前端路由处理）
        void this.log.debug('静态文件不存在，返回 index.html', { path: pathname, resolvedPath });
        const indexPath = path.join(webDir, 'index.html');
        if (existsSync(indexPath)) {
          const content = await readFile(indexPath);
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.writeHead(200);
          res.end(content);
          return;
        }
        this._sendJson(res, 404, { error: 'not_found', path: pathname });
        return;
      }

      // 检查是否为目录，如果是则尝试查找 index.html
      const stats = await stat(resolvedPath);
      if (stats.isDirectory()) {
        // 如果路径以 / 结尾或者没有扩展名，尝试查找 index.html
        const indexPath = path.join(resolvedPath, 'index.html');
        if (existsSync(indexPath)) {
          // 更新 resolvedPath 和 relativePath
          const indexRelativePath = path.join(relativePath, 'index.html');
          const indexStats = await stat(indexPath);

          // 读取 index.html
          const content = await readFile(indexPath);

          // 设置 Content-Type
          const ext = path.extname('index.html').toLowerCase();
          const contentType = 'text/html; charset=utf-8';

          res.setHeader('Content-Type', contentType);
          res.writeHead(200);
          res.end(content);

          void this.log.debug('HTTP静态文件', { path: indexRelativePath });
          return;
        } else {
          void this.log.warn('目录没有默认文件', { path: pathname, resolvedPath });
          this._sendJson(res, 404, {
            error: 'not_found',
            path: pathname,
            message: 'No index.html found',
          });
          return;
        }
      }

      // 读取文件内容
      const content = await readFile(resolvedPath);

      // 根据文件扩展名设置 Content-Type
      const ext = path.extname(relativePath).toLowerCase();
      const contentTypes = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.mjs': 'text/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon',
      };
      const contentType = contentTypes[ext] ?? 'application/octet-stream';

      res.setHeader('Content-Type', contentType);
      res.writeHead(200);
      res.end(content);

      void this.log.debug('HTTP静态文件', { path: relativePath });
    } catch (err) {
      void this.log.error('读取静态文件失败', {
        path: relativePath,
        resolvedPath,
        error: err.message,
        stack: err.stack,
      });
      this._sendJson(res, 500, { error: 'read_file_failed', message: err.message });
    }
  }

  /**
   * 处理工件文件请求。
   * @param {string} pathname - 请求路径
   * @param {import("node:http").ServerResponse} res
   */
  async _handleArtifactFile(pathname, res) {
    // 检查是否配置了工件目录
    if (!this._artifactsDir) {
      this._sendJson(res, 500, { error: 'artifacts_not_configured', message: '工件目录未配置' });
      return;
    }

    const { ArtifactStore } = require('../artifact/artifact_store.js');

    // 移除 /artifacts/ 前缀，获取相对路径
    let relativePath = pathname.replace(/^\/artifacts\/?/, '');
    if (!relativePath || relativePath === '') {
      this._sendJson(res, 400, { error: 'invalid_path', message: '文件路径不能为空' });
      return;
    }

    // 构建文件路径
    const filePath = path.join(this._artifactsDir, relativePath);

    // 安全检查：防止路径遍历攻击
    const artifactsDir = path.resolve(this._artifactsDir);
    let resolvedPath = path.resolve(filePath);
    if (!resolvedPath.startsWith(artifactsDir)) {
      this._sendJson(res, 403, { error: 'forbidden', message: '路径访问被拒绝' });
      return;
    }

    try {
      // 检查文件是否存在
      if (!existsSync(resolvedPath)) {
        // 文件不存在时，检查是否有同名的 .meta 文件
        // 从 relativePath 中提取可能的 artifactId（去掉扩展名）
        const artifactId = path.basename(relativePath, path.extname(relativePath)) || relativePath;
        const metaFilePath = path.join(
          this._artifactsDir,
          `${artifactId}${ArtifactStore.META_EXTENSION}`
        );

        if (existsSync(metaFilePath)) {
          try {
            const metaContent = await readFile(metaFilePath, 'utf8');
            const metadata = JSON.parse(metaContent);
            const extension = metadata.extension || '.json';

            // 使用 .meta 文件中的扩展名构建实际文件路径
            const actualFilePath = path.join(this._artifactsDir, `${artifactId}${extension}`);
            const actualResolvedPath = path.resolve(actualFilePath);

            // 再次进行安全检查
            if (!actualResolvedPath.startsWith(artifactsDir)) {
              this._sendJson(res, 403, { error: 'forbidden', message: '路径访问被拒绝' });
              return;
            }

            if (existsSync(actualResolvedPath)) {
              // 找到了实际文件，更新路径
              resolvedPath = actualResolvedPath;
              relativePath = `${artifactId}${extension}`;
              void this.log.debug('通过 .meta 文件找到工件', {
                artifactId,
                extension,
                actualPath: relativePath,
              });
            } else {
              void this.log.warn('工件文件不存在（.meta 文件存在但工件文件缺失）', {
                path: relativePath,
                metaFile: metaFilePath,
                expectedFile: actualFilePath,
              });
              this._sendJson(res, 404, { error: 'not_found', path: pathname });
              return;
            }
          } catch (e) {
            // .meta 文件解析失败，返回 404
            void this.log.warn('工件文件不存在（.meta 文件解析失败）', {
              path: relativePath,
              error: e.message,
            });
            this._sendJson(res, 404, { error: 'not_found', path: pathname });
            return;
          }
        } else {
          void this.log.warn('工件文件不存在', { path: relativePath, resolvedPath });
          this._sendJson(res, 404, { error: 'not_found', path: pathname });
          return;
        }
      }

      // 读取文件内容
      const content = await readFile(resolvedPath);

      // 根据文件扩展名设置 Content-Type
      const ext = path.extname(relativePath).toLowerCase();
      const contentTypes = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.ico': 'image/x-icon',
        '.txt': 'text/plain; charset=utf-8',
        '.md': 'text/markdown; charset=utf-8',
        '.xml': 'application/xml; charset=utf-8',
        '.pdf': 'application/pdf',
      };
      const contentType = contentTypes[ext] ?? 'application/octet-stream';

      res.setHeader('Content-Type', contentType);
      res.writeHead(200);
      res.end(content);

      void this.log.debug('HTTP工件文件', { path: relativePath });
    } catch (err) {
      void this.log.error('读取工件文件失败', { path: relativePath, error: err.message });
      this._sendJson(res, 500, { error: 'read_file_failed', message: err.message });
    }
  }

  /**
   * 读取请求体JSON。
   * @param {import("node:http").IncomingMessage} req
   * @param {(err:Error|null, body?:any)=>void} callback
   */
  _readJsonBody(req, callback) {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk.toString();
    });
    req.on('end', () => {
      try {
        // 如果请求体为空，返回null而不是尝试解析
        if (body.trim() === '') {
          callback(null, null);
          return;
        }
        const parsed = JSON.parse(body);
        callback(null, parsed);
      } catch (err) {
        callback(err);
      }
    });
    req.on('error', (err) => {
      callback(err);
    });
  }

  /**
   * 发送JSON响应（安全地处理循环引用）。
   * @param {import("node:http").ServerResponse} res
   * @param {number} statusCode
   * @param {any} data
   */
  _sendJson(res, statusCode, data) {
    try {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.writeHead(statusCode);
      res.end(JSON.stringify(data, this._jsonStringifyReplacer()));
    } catch (err) {
      // 如果序列化失败，记录错误并发送简化响应
      void this.log.error('_sendJson 序列化失败', {
        statusCode,
        error: err.message,
        dataType: typeof data,
      });

      // 尝试发送错误响应（如果还没发送响应头）
      if (!res.headersSent) {
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.writeHead(500);
        res.end(
          JSON.stringify({
            error: 'serialization_failed',
            message: '响应数据包含无法序列化的内容',
          })
        );
      }
    }
  }

  /**
   * 获取指定taskId的消息列表（用于测试）。
   * @param {string} taskId
   * @returns {any[]}
   */
  getMessagesByTaskId(taskId) {
    return this._messagesByTaskId.get(taskId) ?? [];
  }

  /**
   * 获取指定智能体的消息列表（用于测试）。
   * @param {string} agentId
   * @returns {any[]}
   */
  getMessagesByAgentId(agentId) {
    return this._messagesByAgent.get(agentId) ?? [];
  }

  /**
   * 清除所有消息记录（用于测试）。
   */
  clearMessages() {
    this._messagesByTaskId.clear();
    this._messagesByAgent.clear();
    this._messagesById.clear();
  }

  /**
   * 处理模块 API 请求。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   * @param {string} method
   * @param {string} pathname
   */
  async _handleModuleApi(req, res, method, pathname) {
    // 检查 runtime 是否可用
    if (!this.society || !this.society.runtime || !this.society.runtime.moduleLoader) {
      this._sendJson(res, 500, { error: 'modules_not_initialized' });
      return;
    }

    const moduleLoader = this.society.runtime.moduleLoader;

    // 解析路径: /api/modules, /api/modules/:name, /api/modules/:name/...
    const pathParts = pathname.slice('/api/modules'.length).split('/').filter(Boolean);

    // GET /api/modules - 获取所有已加载模块列表
    if (method === 'GET' && pathParts.length === 0) {
      const modules = moduleLoader.getLoadedModules();
      this._sendJson(res, 200, { ok: true, modules, count: modules.length });
      return;
    }

    const moduleName = pathParts[0];
    const subPath = pathParts.slice(1);

    // GET /api/modules/:name - 获取指定模块详情
    if (method === 'GET' && pathParts.length === 1) {
      const modules = moduleLoader.getLoadedModules();
      const moduleInfo = modules.find((m) => m.name === moduleName);
      if (!moduleInfo) {
        this._sendJson(res, 404, { error: 'module_not_found', moduleName });
        return;
      }
      this._sendJson(res, 200, { ok: true, module: moduleInfo });
      return;
    }

    // GET /api/modules/:name/web-component - 获取模块的 Web 组件定义
    if (method === 'GET' && subPath.length === 1 && subPath[0] === 'web-component') {
      const components = moduleLoader.getWebComponents();
      const component = components.find((c) => c.moduleName === moduleName);
      if (!component) {
        this._sendJson(res, 404, { error: 'web_component_not_found', moduleName });
        return;
      }

      // 如果组件定义包含 panelPath，读取文件内容
      const componentDef = component.component;
      if (componentDef.panelPath) {
        try {
          const panelDir = path.dirname(componentDef.panelPath);
          const baseName = path.basename(componentDef.panelPath, '.html');

          // 读取 HTML、CSS、JS 文件
          let html = '',
            css = '',
            js = '';

          const htmlPath = path.join(process.cwd(), componentDef.panelPath);
          const cssPath = path.join(process.cwd(), panelDir, `${baseName}.css`);
          const jsPath = path.join(process.cwd(), panelDir, `${baseName}.js`);

          if (existsSync(htmlPath)) {
            const htmlContent = await readFile(htmlPath, 'utf8');
            // 提取 body 内容
            const bodyMatch = htmlContent.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
            html = bodyMatch ? bodyMatch[1].trim() : htmlContent;
          }

          if (existsSync(cssPath)) {
            css = await readFile(cssPath, 'utf8');
          }

          if (existsSync(jsPath)) {
            js = await readFile(jsPath, 'utf8');
          }

          this._sendJson(res, 200, {
            ok: true,
            html,
            css,
            js,
            moduleName: componentDef.moduleName,
            displayName: componentDef.displayName,
            icon: componentDef.icon,
          });
          return;
        } catch (err) {
          void this.log.error('读取模块 Web 组件文件失败', { moduleName, error: err.message });
          this._sendJson(res, 500, { error: 'read_component_failed', message: err.message });
          return;
        }
      }

      this._sendJson(res, 200, { ok: true, component: componentDef });
      return;
    }

    // 路由到模块的 HTTP 处理器
    const httpHandler = moduleLoader.getModuleHttpHandler(moduleName);
    if (!httpHandler) {
      this._sendJson(res, 404, { error: 'module_http_handler_not_found', moduleName });
      return;
    }

    try {
      // 对于 POST 请求，读取请求体
      let body = null;
      if (method === 'POST') {
        body = await new Promise((resolve, reject) => {
          this._readJsonBody(req, (err, data) => {
            if (err) reject(err);
            else resolve(data);
          });
        });
      }

      // 调用模块的 HTTP 处理器
      const result = await httpHandler(req, res, subPath, body);
      this._sendJson(res, 200, result);
    } catch (err) {
      const message = err?.message ?? String(err);
      void this.log.error('模块 HTTP 处理器错误', { moduleName, error: message });
      this._sendJson(res, 500, { error: 'module_handler_error', moduleName, message });
    }
  }

  /**
   * 处理 GET /api/artifacts - 获取工件列表。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetArtifacts(req, res) {
    try {
      if (!this._artifactsDir) {
        // 工件目录未设置时返回空列表
        this._sendJson(res, 200, { artifacts: [], count: 0 });
        return;
      }

      const { readdirSync, statSync, existsSync, readFileSync } = require('node:fs');
      const { ArtifactStore } = require('../artifact/artifact_store.js');

      // 目录不存在时返回空列表
      if (!existsSync(this._artifactsDir)) {
        this._sendJson(res, 200, { artifacts: [], count: 0 });
        return;
      }

      const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
      const taskId = url.searchParams.get('taskId') || '';
      const agentId = url.searchParams.get('agentId') || '';
      const messageId = url.searchParams.get('messageId') || '';

      // 获取所有文件（不仅仅是 JSON），但过滤掉 .meta 文件
      const files = readdirSync(this._artifactsDir).filter((filename) => {
        return !ArtifactStore.isMetaFile(filename);
      });

      const artifacts = files
        .map((filename) => {
          const filePath = path.join(this._artifactsDir, filename);
          const stat = statSync(filePath);
          const extension = path.extname(filename);
          const id = filename.replace(extension, '');

          // 尝试读取元信息文件
          let metadata = null;
          const metaFilePath = path.join(
            this._artifactsDir,
            `${id}${ArtifactStore.META_EXTENSION}`
          );
          if (existsSync(metaFilePath)) {
            try {
              const metaContent = readFileSync(metaFilePath, 'utf8');
              metadata = JSON.parse(metaContent);
            } catch (e) {
              // 忽略元信息读取错误
            }
          }

          const normalizedMetadata = {
            ...(metadata || {}),
            id,
            filename,
            size: stat.size,
            createdAt:
              metadata?.createdAt || stat.birthtime?.toISOString() || stat.mtime?.toISOString(),
            extension: metadata?.extension || extension,
            type: metadata?.type || 'application/octet-stream',
            messageId: metadata?.messageId || null,
            name: metadata?.name || metadata?.meta?.name || filename,
          };
          const reference = this._buildHttpArtifactReference(normalizedMetadata);

          return {
            id,
            filename,
            size: stat.size,
            createdAt:
              metadata?.createdAt || stat.birthtime?.toISOString() || stat.mtime?.toISOString(),
            extension: metadata?.extension || extension,
            type: metadata?.type || 'application/octet-stream',
            messageId: metadata?.messageId || null,
            // 添加元数据中的名称信息
            meta: metadata?.meta || null,
            metadata: {
              ownerId: reference.ownerId,
              taskId: reference.taskId,
              messageId: reference.metadata?.messageId || null,
              version: reference.version,
              contentType: reference.contentType,
            },
            reference,
            preview: this._getArtifactPreviewState(normalizedMetadata),
            name: metadata?.name || metadata?.meta?.name || filename,
          };
        })
        .filter((artifact) => {
          if (taskId && artifact.reference.taskId !== taskId) return false;
          if (
            agentId &&
            artifact.reference.ownerId !== agentId &&
            artifact.meta?.agentId !== agentId
          ) {
            return false;
          }
          if (messageId && artifact.messageId !== messageId) return false;
          return true;
        })
        .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      void this.log.debug('HTTP查询工件列表', { count: artifacts.length });
      this._sendJson(res, 200, {
        artifacts,
        count: artifacts.length,
      });
    } catch (err) {
      void this.log.error('查询工件列表失败', { error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/artifacts/:id - 获取单个工件内容。
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetArtifact(artifactId, res, req = null) {
    try {
      if (!this._artifactsDir) {
        this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
        return;
      }

      const url = req ? new URL(req.url, `http://${req.headers.host || 'localhost'}`) : null;
      const expectedVersion = url?.searchParams.get('expectedVersion') || '';
      const principalId = url?.searchParams.get('principalId') || 'user';
      const { readFileSync, existsSync, statSync } = require('node:fs');
      const { ArtifactStore } = require('../artifact/artifact_store.js');

      // 尝试读取元信息文件获取扩展名
      let extension = '.json';
      const metaFilePath = path.join(
        this._artifactsDir,
        `${artifactId}${ArtifactStore.META_EXTENSION}`
      );
      let metadata = null;

      if (existsSync(metaFilePath)) {
        try {
          const metaContent = readFileSync(metaFilePath, 'utf8');
          metadata = JSON.parse(metaContent);
          extension = metadata.extension || '.json';
        } catch (e) {
          // 忽略元信息读取错误，使用默认扩展名
        }
      }

      const filePath = path.join(this._artifactsDir, `${artifactId}${extension}`);

      if (!existsSync(filePath)) {
        this._sendJson(res, 404, {
          error: 'artifact_not_found',
          message: '工件文件不存在或已被删除',
          id: artifactId,
          preview: { status: 'missing', reason: 'artifact_file_missing' },
        });
        return;
      }

      const stat = statSync(filePath);
      const normalizedMetadata = {
        ...(metadata || {}),
        id: artifactId,
        filename: `${artifactId}${extension}`,
        extension,
        size: stat.size,
        type: metadata?.type || metadata?.contentType || 'application/octet-stream',
        contentType: metadata?.contentType || metadata?.type || 'application/octet-stream',
        name: metadata?.name || metadata?.meta?.name || artifactId,
        createdAt:
          metadata?.createdAt || stat.birthtime?.toISOString() || stat.mtime?.toISOString(),
      };
      const reference = this._buildHttpArtifactReference(normalizedMetadata);

      if (expectedVersion && reference.version !== expectedVersion) {
        this._sendJson(res, 409, {
          error: 'artifact_version_conflict',
          message: '工件版本与引用期望不一致',
          id: artifactId,
          expectedVersion,
          actualVersion: reference.version,
          reference,
          preview: { status: 'conflict', reason: 'version_mismatch' },
        });
        return;
      }

      if (!this._canReadArtifact(normalizedMetadata, principalId)) {
        this._sendJson(res, 403, {
          error: 'artifact_forbidden',
          message: '当前主体没有读取该工件的权限',
          id: artifactId,
          principalId,
          reference,
          preview: { status: 'forbidden', reason: 'read_acl_denied' },
        });
        return;
      }

      const buffer = readFileSync(filePath);
      const preview = this._buildArtifactPreviewPayload(buffer, normalizedMetadata);

      // 返回合并后的工件对象
      const artifact = {
        id: artifactId,
        name: reference.name,
        type: reference.type,
        content: preview.content,
        reference,
        preview,
        metadata: {
          ...normalizedMetadata,
          acl: undefined,
        },
        createdAt: normalizedMetadata.createdAt,
        messageId: normalizedMetadata.messageId || null,
      };

      void this.log.debug('HTTP查询工件', { id: artifactId });
      this._sendJson(res, 200, artifact);
    } catch (err) {
      void this.log.error('查询工件失败', { id: artifactId, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  _buildHttpArtifactReference(metadata) {
    const contentType =
      metadata.contentType || metadata.mimeType || metadata.type || 'application/octet-stream';
    const ownerId =
      metadata.ownerId ||
      metadata.createdBy ||
      metadata.agentId ||
      metadata.meta?.ownerId ||
      metadata.meta?.createdBy ||
      metadata.meta?.agentId ||
      null;
    const taskId = metadata.taskId || metadata.meta?.taskId || null;
    return {
      kind: 'artifact_reference',
      id: metadata.id,
      ref: `artifact:${metadata.id}`,
      type: metadata.type || contentType,
      name: metadata.name || metadata.filename || metadata.id,
      ownerId,
      taskId,
      version: metadata.version || '1.0.0',
      contentType,
      size: Number.isFinite(metadata.size) ? metadata.size : 0,
      isBinary: Boolean(contentType.startsWith('image/') || contentType === 'application/pdf'),
      createdAt: metadata.createdAt || null,
      expiresAt: metadata.expiresAt || null,
      metadata: {
        filename: metadata.filename || metadata.name || null,
        mimeType: metadata.mimeType || contentType,
        messageId: metadata.messageId || null,
      },
    };
  }

  _getArtifactPreviewState(metadata) {
    const contentType = metadata.contentType || metadata.mimeType || metadata.type || '';
    if (
      contentType.startsWith('text/') ||
      contentType.includes('json') ||
      contentType.includes('javascript') ||
      contentType.includes('xml') ||
      contentType.startsWith('image/')
    ) {
      return { status: 'available', reason: null };
    }
    return { status: 'unsupported', reason: 'unsupported_content_type' };
  }

  _buildArtifactPreviewPayload(buffer, metadata) {
    const state = this._getArtifactPreviewState(metadata);
    const contentType =
      metadata.contentType || metadata.mimeType || metadata.type || 'application/octet-stream';
    if (state.status === 'unsupported') {
      return { ...state, content: null, encoding: null };
    }
    if (contentType.startsWith('image/')) {
      return {
        status: 'available',
        reason: null,
        content: buffer.toString('base64'),
        encoding: 'base64',
        dataUrl: `data:${contentType};base64,${buffer.toString('base64')}`,
      };
    }
    const rawContent = buffer.toString('utf8');
    let content = rawContent;
    if (contentType.includes('json')) {
      try {
        content = JSON.parse(rawContent);
      } catch {
        content = rawContent;
      }
    }
    return { status: 'available', reason: null, content, encoding: 'utf8' };
  }

  _canReadArtifact(metadata, principalId = 'user') {
    const acl = metadata.meta?.acl || metadata.acl || null;
    if (!acl || !Array.isArray(acl.read)) return true;
    return (
      acl.read.includes('*') ||
      acl.read.includes(principalId) ||
      Boolean(metadata.ownerId && metadata.ownerId === principalId)
    );
  }

  /**
   * 处理 GET /api/artifacts/:id/metadata - 获取工件元数据。
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetArtifactMetadata(artifactId, res) {
    try {
      if (!this._artifactsDir) {
        this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
        return;
      }

      const { readFileSync, existsSync, statSync } = require('node:fs');
      const { ArtifactStore } = require('../artifact/artifact_store.js');

      // 首先尝试读取 .meta 文件
      const metaFilePath = path.join(
        this._artifactsDir,
        `${artifactId}${ArtifactStore.META_EXTENSION}`
      );

      if (existsSync(metaFilePath)) {
        try {
          const metaContent = readFileSync(metaFilePath, 'utf8');
          const metadata = JSON.parse(metaContent);

          // 获取工件文件的大小
          const extension = metadata.extension || '.json';
          const artifactFilePath = path.join(this._artifactsDir, `${artifactId}${extension}`);
          let size = 0;
          if (existsSync(artifactFilePath)) {
            const stat = statSync(artifactFilePath);
            size = stat.size;
          }

          void this.log.debug('HTTP查询工件元数据（从meta文件）', { id: artifactId });
          this._sendJson(res, 200, {
            ...metadata,
            filename: `${artifactId}${extension}`,
            size,
          });
          return;
        } catch (e) {
          // 元信息文件解析失败，继续尝试旧格式
        }
      }

      // 兼容旧格式：从 JSON 工件文件中读取元信息
      const filePath = path.join(this._artifactsDir, `${artifactId}.json`);

      if (!existsSync(filePath)) {
        this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
        return;
      }

      const content = readFileSync(filePath, 'utf8');
      const artifact = JSON.parse(content);
      const stat = statSync(filePath);

      const metadata = {
        id: artifact.id || artifactId,
        filename: `${artifactId}.json`,
        size: stat.size,
        extension: '.json',
        createdAt: artifact.createdAt,
        messageId: artifact.messageId || null,
        type: artifact.type || null,
        mimeType: 'application/json',
      };

      void this.log.debug('HTTP查询工件元数据（从工件文件）', { id: artifactId });
      this._sendJson(res, 200, metadata);
    } catch (err) {
      void this.log.error('查询工件元数据失败', { id: artifactId, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 获取工作空间目录路径。
   * @returns {string|null}
   */
  _getWorkspacesDir() {
    // 优先用运行时的 WorkspaceManager 配置（与创建/绑定逻辑一致）
    const wm = this.society?.runtime?.workspaceManager;
    if (wm && typeof wm.workspaceRoot === 'string' && wm.workspaceRoot.trim()) {
      return wm.workspaceRoot;
    }
    if (!this._runtimeDir) return null;
    // 向后兼容：工作空间目录在 runtimeDir 的上一级的 workspaces 目录
    const dataDir = path.dirname(this._runtimeDir);
    return path.join(dataDir, 'workspaces');
  }

  /**
   * 处理 GET /api/workspaces - 获取工作空间列表。
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetWorkspaces(res) {
    try {
      const workspacesDir = this._getWorkspacesDir();
      if (!workspacesDir) {
        this._sendJson(res, 200, { workspaces: [], count: 0 });
        return;
      }

      const { readdirSync, statSync, existsSync, readFileSync } = require('node:fs');

      if (!existsSync(workspacesDir)) {
        this._sendJson(res, 200, { workspaces: [], count: 0 });
        return;
      }

      const entries = readdirSync(workspacesDir, { withFileTypes: true });
      const workspaces = [];

      for (const entry of entries) {
        if (entry.isDirectory()) {
          const workspaceId = entry.name;
          const workspacePath = path.join(workspacesDir, workspaceId);
          const stat = statSync(workspacePath);

          // 尝试读取元信息文件
          let metadata = null;
          const metaFilePath = path.join(workspacesDir, `${workspaceId}.meta.json`);
          if (existsSync(metaFilePath)) {
            try {
              const metaContent = readFileSync(metaFilePath, 'utf8');
              metadata = JSON.parse(metaContent);
            } catch (e) {
              // 忽略元信息读取错误
            }
          }

          // 统计文件数量
          let fileCount = 0;
          try {
            const files = readdirSync(workspacePath);
            fileCount = files.length;
          } catch (e) {
            // 忽略读取错误
          }

          workspaces.push({
            id: workspaceId,
            name: metadata?.name || workspaceId,
            createdAt:
              metadata?.createdAt || stat.birthtime?.toISOString() || stat.mtime?.toISOString(),
            modifiedAt: stat.mtime?.toISOString(),
            fileCount,
            metadata,
          });
        }
      }

      // 按修改时间降序排列
      workspaces.sort((a, b) => new Date(b.modifiedAt) - new Date(a.modifiedAt));

      void this.log.debug('HTTP查询工作空间列表', { count: workspaces.length });
      this._sendJson(res, 200, { workspaces, count: workspaces.length });
    } catch (err) {
      void this.log.error('查询工作空间列表失败', { error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/workspaces/:workspaceId - 获取工作空间文件列表。
   * @param {string} workspaceId
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetWorkspaceFiles(workspaceId, res) {
    try {
      const workspacesDir = this._getWorkspacesDir();
      if (!workspacesDir) {
        this._sendJson(res, 500, { error: 'workspaces_dir_not_set' });
        return;
      }

      const { readdirSync, statSync, existsSync, readFileSync } = require('node:fs');
      const workspacePath = path.join(workspacesDir, workspaceId);

      if (!existsSync(workspacePath)) {
        this._sendJson(res, 404, { error: 'workspace_not_found', id: workspaceId });
        return;
      }

      // 读取工作空间元信息
      let workspaceMeta = null;
      const metaFilePath = path.join(workspacesDir, `${workspaceId}.meta.json`);
      if (existsSync(metaFilePath)) {
        try {
          const metaContent = readFileSync(metaFilePath, 'utf8');
          workspaceMeta = JSON.parse(metaContent);
        } catch (e) {
          // 忽略元信息读取错误
        }
      }

      // 递归获取所有文件
      const files = [];
      const collectFiles = (dirPath, relativePath = '') => {
        const entries = readdirSync(dirPath, { withFileTypes: true });
        for (const entry of entries) {
          const entryRelativePath = relativePath ? `${relativePath}/${entry.name}` : entry.name;
          const entryFullPath = path.join(dirPath, entry.name);

          if (entry.isDirectory()) {
            collectFiles(entryFullPath, entryRelativePath);
          } else {
            const stat = statSync(entryFullPath);
            const extension = path.extname(entry.name).toLowerCase();

            // 从工作空间元信息中获取文件的元信息
            const fileMeta = workspaceMeta?.files?.[entryRelativePath] || null;

            files.push({
              name: entry.name,
              path: entryRelativePath,
              size: stat.size,
              extension,
              createdAt: stat.birthtime?.toISOString() || stat.mtime?.toISOString(),
              modifiedAt: stat.mtime?.toISOString(),
              messageId: fileMeta?.messageId || null,
              agentId: fileMeta?.agentId || null,
              meta: fileMeta,
            });
          }
        }
      };

      collectFiles(workspacePath);

      // 按修改时间降序排列
      files.sort((a, b) => new Date(b.modifiedAt) - new Date(a.modifiedAt));

      void this.log.debug('HTTP查询工作空间文件列表', { workspaceId, count: files.length });
      this._sendJson(res, 200, {
        workspaceId,
        name: workspaceMeta?.name || workspaceId,
        files,
        count: files.length,
        metadata: workspaceMeta,
      });
    } catch (err) {
      void this.log.error('查询工作空间文件列表失败', { workspaceId, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/workspaces/:workspaceId/file?path=xxx - 获取工作空间文件内容。
   * @param {string} workspaceId
   * @param {string} filePath
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetWorkspaceFile(workspaceId, filePath, res) {
    try {
      const workspacesDir = this._getWorkspacesDir();
      if (!workspacesDir) {
        this._sendJson(res, 500, { error: 'workspaces_dir_not_set' });
        return;
      }

      if (!filePath) {
        this._sendJson(res, 400, { error: 'file_path_required' });
        return;
      }

      const { existsSync, readFileSync, statSync } = require('node:fs');
      const workspacePath = path.join(workspacesDir, workspaceId);

      if (!existsSync(workspacePath)) {
        this._sendJson(res, 404, { error: 'workspace_not_found', id: workspaceId });
        return;
      }

      // 安全检查：防止路径遍历
      const normalizedPath = path.normalize(filePath);
      if (normalizedPath.startsWith('..') || path.isAbsolute(normalizedPath)) {
        this._sendJson(res, 403, { error: 'path_traversal_blocked' });
        return;
      }

      const fullPath = path.join(workspacePath, normalizedPath);
      const resolvedPath = path.resolve(fullPath);
      const resolvedWorkspace = path.resolve(workspacePath);

      if (!resolvedPath.startsWith(resolvedWorkspace)) {
        this._sendJson(res, 403, { error: 'path_traversal_blocked' });
        return;
      }

      if (!existsSync(fullPath)) {
        this._sendJson(res, 404, { error: 'file_not_found', path: filePath });
        return;
      }

      const stat = statSync(fullPath);
      if (stat.isDirectory()) {
        this._sendJson(res, 400, { error: 'is_directory', path: filePath });
        return;
      }

      // 读取工作空间元信息获取文件的元信息
      let fileMeta = null;
      const metaFilePath = path.join(workspacesDir, `${workspaceId}.meta.json`);
      if (existsSync(metaFilePath)) {
        try {
          const metaContent = readFileSync(metaFilePath, 'utf8');
          const workspaceMeta = JSON.parse(metaContent);
          fileMeta = workspaceMeta?.files?.[normalizedPath] || null;
        } catch (e) {
          // 忽略元信息读取错误
        }
      }

      // 读取文件内容
      const content = readFileSync(fullPath, 'utf8');
      const extension = path.extname(filePath).toLowerCase();

      void this.log.debug('HTTP读取工作空间文件', { workspaceId, filePath });
      this._sendJson(res, 200, {
        workspaceId,
        path: normalizedPath,
        name: path.basename(filePath),
        content,
        size: stat.size,
        extension,
        modifiedAt: stat.mtime?.toISOString(),
        messageId: fileMeta?.messageId || null,
        agentId: fileMeta?.agentId || null,
        meta: fileMeta,
      });
    } catch (err) {
      void this.log.error('读取工作空间文件失败', { workspaceId, filePath, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/workspaces/:workspaceId/meta - 获取工作空间元信息。
   * @param {string} workspaceId
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetWorkspaceMeta(workspaceId, res) {
    try {
      const workspacesDir = this._getWorkspacesDir();
      if (!workspacesDir) {
        this._sendJson(res, 500, { error: 'workspaces_dir_not_set' });
        return;
      }

      const { existsSync, readFileSync, statSync } = require('node:fs');
      const workspacePath = path.join(workspacesDir, workspaceId);

      if (!existsSync(workspacePath)) {
        this._sendJson(res, 404, { error: 'workspace_not_found', id: workspaceId });
        return;
      }

      const metaFilePath = path.join(workspacesDir, `${workspaceId}.meta.json`);
      let metadata = null;

      if (existsSync(metaFilePath)) {
        try {
          const metaContent = readFileSync(metaFilePath, 'utf8');
          metadata = JSON.parse(metaContent);
        } catch (e) {
          // 元信息文件解析失败
        }
      }

      const stat = statSync(workspacePath);

      void this.log.debug('HTTP查询工作空间元信息', { workspaceId });
      this._sendJson(res, 200, {
        workspaceId,
        name: metadata?.name || workspaceId,
        createdAt: metadata?.createdAt || stat.birthtime?.toISOString(),
        modifiedAt: stat.mtime?.toISOString(),
        metadata,
      });
    } catch (err) {
      void this.log.error('查询工作空间元信息失败', { workspaceId, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /workspace-files/:workspaceId/:filePath - 工作空间文件静态服务。
   * @param {string} pathname
   * @param {import("node:http").ServerResponse} res
   */
  async _handleWorkspaceFile(pathname, res) {
    const workspacesDir = this._getWorkspacesDir();
    if (!workspacesDir) {
      this._sendJson(res, 500, {
        error: 'workspaces_not_configured',
        message: '工作空间目录未配置',
      });
      return;
    }

    // 移除 /workspace-files/ 前缀，获取相对路径
    let relativePath = pathname.replace(/^\/workspace-files\/?/, '');
    if (!relativePath || relativePath === '') {
      this._sendJson(res, 400, { error: 'invalid_path', message: '文件路径不能为空' });
      return;
    }

    // 解析 workspaceId 和文件路径
    const parts = relativePath.split('/');
    if (parts.length < 2) {
      this._sendJson(res, 400, { error: 'invalid_path', message: '路径格式错误' });
      return;
    }

    const workspaceId = decodeURIComponent(parts[0]);
    const filePath = parts
      .slice(1)
      .map((p) => decodeURIComponent(p))
      .join('/');

    // 构建文件路径
    const fullPath = path.join(workspacesDir, workspaceId, filePath);

    // 安全检查：防止路径遍历攻击
    const resolvedWorkspacesDir = path.resolve(workspacesDir);
    const resolvedPath = path.resolve(fullPath);
    if (!resolvedPath.startsWith(resolvedWorkspacesDir)) {
      this._sendJson(res, 403, { error: 'forbidden', message: '路径访问被拒绝' });
      return;
    }

    try {
      // 检查文件是否存在
      if (!existsSync(resolvedPath)) {
        void this.log.warn('工作空间文件不存在', { workspaceId, filePath, resolvedPath });
        this._sendJson(res, 404, { error: 'not_found', path: pathname });
        return;
      }

      // 读取文件内容
      const content = await readFile(resolvedPath);

      // 根据文件扩展名设置 Content-Type
      const ext = path.extname(filePath).toLowerCase();
      const contentTypes = {
        '.html': 'text/html; charset=utf-8',
        '.css': 'text/css; charset=utf-8',
        '.js': 'application/javascript; charset=utf-8',
        '.json': 'application/json; charset=utf-8',
        '.png': 'image/png',
        '.jpg': 'image/jpeg',
        '.jpeg': 'image/jpeg',
        '.gif': 'image/gif',
        '.svg': 'image/svg+xml',
        '.webp': 'image/webp',
        '.ico': 'image/x-icon',
        '.txt': 'text/plain; charset=utf-8',
        '.md': 'text/markdown; charset=utf-8',
        '.xml': 'application/xml; charset=utf-8',
        '.pdf': 'application/pdf',
      };
      const contentType = contentTypes[ext] ?? 'application/octet-stream';

      res.setHeader('Content-Type', contentType);
      res.writeHead(200);
      res.end(content);

      void this.log.debug('HTTP工作空间文件', { workspaceId, filePath });
    } catch (err) {
      void this.log.error('读取工作空间文件失败', { workspaceId, filePath, error: err.message });
      this._sendJson(res, 500, { error: 'read_file_failed', message: err.message });
    }
  }

  // ==================== Config API Handlers ====================

  /**
   * 处理 GET /api/config/status - 获取配置状态。
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetConfigStatus(res) {
    try {
      const hasLocalConfig = this._configService ? this._configService.hasLocalApp() : false;

      this._sendJson(res, 200, {
        hasLocalConfig,
        llmStatus: this._llmStatus,
        lastError: this._llmLastError,
      });
    } catch (err) {
      void this.log.error('获取配置状态失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * Agent 列表：设置界面里每一项就是一个 Agent（DSH 按模型拆开）。
   * 每项可单独启用/禁用、写能力说明，Root 选中其中一项。
   * 注意与会话页用的 _handleGetAgents（组织里的智能体实例）不是一回事，
   * 两者必须分开，否则 GET /api/agents 会被这里的模型清单顶掉。
   */
  async _handleGetConfigAgents(res) {
    const runtime = this.society?.runtime;
    if (!runtime?.agentLoopRegistry) {
      this._sendJson(res, 500, { error: 'society_not_initialized' });
      return;
    }
    let rootAgentId = null;
    try {
      rootAgentId = runtime.agentLoopRegistry.getRootAgentId() || null;
    } catch {
      rootAgentId = null;
    }
    const factory = runtime.agentBackendFactory;
    const agents = await Promise.all(
      runtime.agentLoopRegistry.listAgents().map(async (agent) => {
        const health = agent.cli && factory?.getHealthForService
          ? await factory.getHealthForService(agent.serviceId).catch(() => null)
          : null;
        return {
          ...agent,
          isRoot: agent.agentId === rootAgentId,
          runtimeHealth: agent.cli
            ? this._publicCliRuntimeHealth({ id: agent.serviceId, transport: agent.transport }, health)
            : null,
        };
      })
    );
    this._sendJson(res, 200, { rootAgentId, agents });
  }

  /**
   * 修改单个 Agent：启用/禁用与能力说明。
   * 启用状态沿用模型服务的 weight（0 表示禁用），能力说明写回服务描述。
   */
  _handleUpdateAgent(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }
      const agentId = typeof body?.agentId === 'string' ? body.agentId.trim() : '';
      if (!agentId) {
        this._sendJson(res, 400, { error: 'validation_error', message: '缺少 agentId' });
        return;
      }
      const runtime = this.society?.runtime;
      if (!runtime?.serviceRegistry || !this._configService) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }
      const service = runtime.serviceRegistry.getServiceById(agentId, { includeDisabled: true });
      if (!service) {
        this._sendJson(res, 404, { error: 'agent_not_found', message: agentId });
        return;
      }
      const patch: Record<string, unknown> = {};
      if (typeof body?.enabled === 'boolean') {
        // 正在被 Root 使用的 Agent 不能直接禁用，需要先把 Root 换到别的 Agent。
        if (!body.enabled && runtime.agentLoopRegistry.getRootAgentId() === agentId) {
          this._sendJson(res, 400, {
            error: 'root_agent_in_use',
            message: '该 Agent 正在作为 Root 使用，请先把 Root 换到其他 Agent',
          });
          return;
        }
        // weight 为 0 即禁用，与模型配置里的规则一致。
        patch.weight = body.enabled ? Math.max(1, service.weight || 100) : 0;
      }
      if (typeof body?.description === 'string') {
        patch.description = body.description;
      }
      if (Array.isArray(body?.capabilityTags)) {
        patch.capabilityTags = body.capabilityTags.filter(
          (tag) => typeof tag === 'string' && tag.trim()
        );
      }
      if (Object.keys(patch).length === 0) {
        this._sendJson(res, 400, { error: 'validation_error', message: '没有需要更新的字段' });
        return;
      }
      try {
        // updateService 是整条记录覆盖，这里把现有配置带上，避免把模型名、启动参数等清空。
        const saved = await this._configService.updateService(agentId, { ...service, ...patch });
        await runtime.serviceRegistry.reloadServices();
        this._sendJson(res, 200, { ok: true, agent: saved });
      } catch (saveErr) {
        const message = saveErr?.message ?? String(saveErr);
        this._sendJson(res, 400, { error: 'save_failed', message });
      }
    });
  }

  /** 选定 Root 使用的 Agent。 */
  _handleSaveRootAgent(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }
      const runtime = this.society?.runtime;
      if (!runtime?.agentLoopRegistry || !this._configService?.saveAgents) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }
      const agentId = typeof body?.agentId === 'string' && body.agentId.trim() ? body.agentId.trim() : null;
      try {
        let binding = null;
        if (agentId) {
          const agent = runtime.agentLoopRegistry.assertSelectableAgent(agentId);
          binding = runtime.agentLoopRegistry.resolveAgentBinding(agent.agentId);
        }
        const saved = await this._configService.saveAgents({ root: agentId });
        runtime.config.agents = saved;
        this._sendJson(res, 200, { ok: true, agents: saved, binding });
      } catch (saveErr) {
        const message = saveErr?.message ?? String(saveErr);
        this._sendJson(res, 400, {
          error: message.includes('unavailable') ? 'agent_unavailable' : 'save_failed',
          message,
        });
      }
    });
  }

  async _handleGetAgentLoopsConfig(res) {
    const runtime = this.society?.runtime;
    if (!runtime?.agentLoopRegistry) {
      this._sendJson(res, 500, { error: 'society_not_initialized' });
      return;
    }
    const settings = normalizeAgentLoopSettings(
      runtime.config?.agentLoops ?? {
        root: runtime.agentLoopRegistry.getRootLoopId(),
        services: { codex: null, grok: null, claude: null, dsh: null },
      }
    );
    const factory = runtime.agentBackendFactory;
    const loops = await Promise.all(
      runtime.agentLoopRegistry.list().map(async (loop) => {
        let serviceId = null;
        let available = false;
        try {
          const binding =
            loop.id === 'provider' ? null : runtime.agentLoopRegistry.resolveRootBinding(loop.id);
          serviceId = binding?.serviceId ?? null;
          available = loop.id === 'provider' || Boolean(binding);
        } catch {
          available = loop.id === 'provider';
        }
        const backendHealth =
          serviceId && factory?.getHealthForService
            ? await factory.getHealthForService(serviceId).catch(() => null)
            : null;
        return {
          ...loop,
          serviceId,
          available,
          // Provider 与 DSH 按模型细分：这里列出该 Loop 下每个模型服务，
          // 每个模型就是一个可选 Agent，description 是它的备注。
          modelOptions: loop.serviceSelectable
            ? runtime.agentLoopRegistry.listServicesForLoop(loop.id).map((service) => ({
                id: service.id,
                name: service.name,
                model: service.model || '',
                description: service.description || '',
                enabled: (service.weight ?? 100) > 0,
              }))
            : [],
          runtimeHealth: this._publicCliRuntimeHealth(
            { id: serviceId, transport: loop.transport },
            backendHealth
          ),
        };
      })
    );
    this._sendJson(res, 200, { agentLoops: settings, loops });
  }

  /** 返回 DSH 当前真实可用的模型目录，每个模型都可以作为独立 Agent 选用。 */
  async _handleGetDshModels(req, res) {
    const refresh = new URL(req.url || '/', 'http://localhost').searchParams.get('refresh') === '1';
    const catalog = await listDshModels({ refresh, logger: this.log }).catch((error) => ({
      available: false,
      executable: null,
      models: [],
      error: error?.message || String(error),
      probedAt: null,
    }));
    this._sendJson(res, catalog.available ? 200 : 200, {
      available: catalog.available,
      executable: catalog.executable,
      models: catalog.models,
      error: catalog.error,
      probedAt: catalog.probedAt,
    });
  }

  _handleSaveRootAgentLoop(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }
      const agentLoopId = body?.agentLoopId;
      if (!isRootAgentLoopId(agentLoopId)) {
        this._sendJson(res, 400, { error: 'invalid_agent_loop' });
        return;
      }
      const serviceId =
        typeof body?.serviceId === 'string' && body.serviceId.trim() ? body.serviceId.trim() : null;
      const runtime = this.society?.runtime;
      if (!runtime?.agentLoopRegistry || !this._configService?.saveAgentLoops) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }
      try {
        // 可按模型细分的 Loop（DSH）在保存 Root 时一并记录选中的模型服务。
        const serviceSelectable = acceptsServiceBinding(agentLoopId);
        const binding = serviceSelectable
          ? runtime.agentLoopRegistry.resolveRoleBinding(agentLoopId, serviceId)
          : runtime.agentLoopRegistry.resolveRootBinding(agentLoopId);
        const current = normalizeAgentLoopSettings(runtime.config?.agentLoops ?? {});
        const saved = await this._configService.saveAgentLoops({
          ...current,
          root: agentLoopId,
          ...(serviceSelectable
            ? { services: { ...current.services, [agentLoopId]: binding.serviceId } }
            : {}),
        });
        runtime.config.agentLoops = saved;
        this._sendJson(res, 200, { ok: true, agentLoops: saved, binding });
      } catch (saveErr) {
        const message = saveErr?.message ?? String(saveErr);
        this._sendJson(res, 400, {
          error: message.includes('unavailable') ? 'agent_loop_service_unavailable' : 'save_failed',
          message,
        });
      }
    });
  }

  /**
   * 处理 GET /api/config/concurrency - 获取子智能体并发设置。
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetConcurrencyConfig(res) {
    if (!this._configService?.getConcurrency) {
      this._sendJson(res, 500, { error: 'config_service_not_initialized' });
      return;
    }
    const result = await this._configService.getConcurrency();
    const runtimeConcurrency = this.society?.runtime?.config?.concurrency ?? null;
    this._sendJson(res, 200, {
      concurrency: runtimeConcurrency ?? result.concurrency,
      source: result.source,
      limits: {
        min: MIN_MAX_ACTIVE_CHILDREN_PER_AGENT,
        max: MAX_MAX_ACTIVE_CHILDREN_PER_AGENT,
        default: DEFAULT_MAX_ACTIVE_CHILDREN_PER_AGENT,
      },
    });
  }

  /**
   * 处理 POST /api/config/concurrency - 保存子智能体并发设置并立即生效。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleSaveConcurrencyConfig(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }
      if (!this._configService?.saveConcurrency) {
        this._sendJson(res, 500, { error: 'config_service_not_initialized' });
        return;
      }
      let maxActiveChildrenPerAgent;
      try {
        maxActiveChildrenPerAgent = validateMaxActiveChildrenPerAgent(body?.maxActiveChildrenPerAgent);
      } catch (validationErr) {
        this._sendJson(res, 400, {
          error: 'invalid_max_active_children_per_agent',
          message: validationErr?.message ?? String(validationErr),
        });
        return;
      }
      try {
        const saved = await this._configService.saveConcurrency({ maxActiveChildrenPerAgent });
        const runtime = this.society?.runtime;
        if (runtime?.config) {
          runtime.config.concurrency = saved;
        }
        this._sendJson(res, 200, { ok: true, concurrency: saved });
      } catch (saveErr) {
        const message = saveErr?.message ?? String(saveErr);
        this._sendJson(res, 400, { error: 'save_failed', message });
      }
    });
  }

  /**
   * 处理 GET /api/config/llm - 获取 LLM 配置。
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetLlmConfig(res) {
    if (!this._configService) {
      this._sendJson(res, 500, { error: 'config_service_not_initialized' });
      return;
    }

    try {
      const result = await this._configService.getLlm();

      // 掩码 API Key
      const maskedLlm = {
        ...result.llm,
        apiKey: this._configService.maskApiKey(result.llm.apiKey),
      };

      this._sendJson(res, 200, {
        llm: maskedLlm,
        source: result.source,
      });
    } catch (err) {
      void this.log.error('获取 LLM 配置失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/config/llm - 保存 LLM 配置。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleSaveLlmConfig(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      if (!this._configService) {
        this._sendJson(res, 500, { error: 'config_service_not_initialized' });
        return;
      }

      try {
        // 验证配置
        const validation = this._configService.validateLlm(body);
        if (!validation.valid) {
          this._sendJson(res, 400, { error: 'validation_error', details: validation.errors });
          return;
        }

        // 保存配置
        await this._configService.saveLlm(body);

        // 触发 LLM Client 重新加载
        await this._reloadLlmClient();

        // 返回掩码后的配置
        const maskedLlm = {
          baseURL: body.baseURL,
          model: body.model,
          apiKey: this._configService.maskApiKey(body.apiKey),
          maxConcurrentRequests: body.maxConcurrentRequests ?? 2,
        };

        void this.log.info('LLM 配置已保存');
        this._sendJson(res, 200, { ok: true, llm: maskedLlm });
      } catch (err) {
        void this.log.error('保存 LLM 配置失败', { error: err.message, stack: err.stack });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  /**
   * 处理 GET /api/config/llm-services - 获取 LLM 服务列表配置。
   * @param {import("node:http").ServerResponse} res
   */
  async _handleGetLlmServicesConfig(res) {
    if (!this._configService) {
      this._sendJson(res, 500, { error: 'config_service_not_initialized' });
      return;
    }

    try {
      const result = await this._configService.getServices();

      // CLI 服务不包含认证材料；运行健康仅暴露协议状态和计数。
      const backendFactory = this.society?.runtime?.agentBackendFactory;
      const maskedServices = await Promise.all(
        result.services.map(async (s) => {
          const transport = s.transport || 'openai-compatible';
          const backendHealth = await backendFactory?.getHealthForService?.(s.id).catch(() => null);
          return {
            id: s.id,
            name: s.name,
            transport,
            baseURL: transport === 'openai-compatible' ? s.baseURL || '' : '',
            model: s.model || '',
            apiKey:
              transport === 'openai-compatible' ? this._configService.maskApiKey(s.apiKey) : '',
            weight: s.weight,
            maxTokens: s.maxTokens,
            maxConcurrentRequests: s.maxConcurrentRequests,
            capabilityTags: s.capabilityTags,
            capabilities: s.capabilities,
            description: s.description,
            executable: s.executable,
            args: s.args,
            profile: s.profile,
            sandbox: s.sandbox,
            approvalPolicy: s.approvalPolicy,
            reasoningEffort: s.reasoningEffort,
            fallbackServiceId: s.fallbackServiceId,
            cliVersion: s.cliVersion,
            authenticated: s.authenticated,
            runtimeHealth: this._publicCliRuntimeHealth(s, backendHealth),
          };
        })
      );

      this._sendJson(res, 200, {
        services: maskedServices,
        source: result.source,
      });
    } catch (err) {
      void this.log.error('获取 LLM 服务配置失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/config/llm-services - 添加 LLM 服务。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleAddLlmServiceConfig(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      if (!this._configService) {
        this._sendJson(res, 500, { error: 'config_service_not_initialized' });
        return;
      }

      try {
        // 验证服务配置
        const validation = this._configService.validateService(body);
        if (!validation.valid) {
          this._sendJson(res, 400, { error: 'validation_error', details: validation.errors });
          return;
        }

        // 添加服务
        const service = await this._configService.addService(body);

        await this._reloadLlmServiceRegistry();

        void this.log.info('LLM 服务已添加', { serviceId: body.id });
        this._sendJson(res, 200, { ok: true, service });
      } catch (err) {
        // 检查是否是重复 ID 错误
        if (err.message && err.message.includes('已存在')) {
          this._sendJson(res, 409, { error: 'duplicate_id', message: err.message });
          return;
        }
        void this.log.error('添加 LLM 服务失败', { error: err.message, stack: err.stack });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  _publicCliRuntimeHealth(service, backendHealth) {
    const transport = service?.transport || 'openai-compatible';
    if (!backendHealth) {
      return {
        status: transport === 'openai-compatible' ? 'api-configured' : 'not-started',
        transport,
        serviceId: service?.id ?? null,
        activeSessions: 0,
        activeTurns: 0,
      };
    }
    return {
      status: backendHealth.status,
      transport: backendHealth.transport || transport,
      serviceId: backendHealth.serviceId || service?.id || null,
      pid: backendHealth.pid,
      cliVersion: backendHealth.cliVersion,
      activeSessions: backendHealth.activeSessions ?? 0,
      activeTurns: backendHealth.activeTurns ?? 0,
      restartCount: backendHealth.restartCount,
      uptimeMs: backendHealth.uptimeMs,
      authenticated: backendHealth.authenticated,
      accountType: backendHealth.accountType,
    };
  }

  async _getConfiguredLlmService(serviceId) {
    const result = await this._configService.getServices();
    return (result.services || []).find((service) => service.id === serviceId) || null;
  }

  async _handleStartLlmServiceBackend(serviceId, res) {
    if (!this._configService) {
      this._sendJson(res, 500, { error: 'config_service_not_initialized' });
      return;
    }
    const factory = this.society?.runtime?.agentBackendFactory;
    if (!factory?.startService) {
      this._sendJson(res, 500, { error: 'society_not_initialized' });
      return;
    }
    try {
      const service = await this._getConfiguredLlmService(serviceId);
      if (!service) {
        this._sendJson(res, 404, {
          error: 'not_found',
          message: `服务 "${serviceId}" 不存在`,
        });
        return;
      }
      if ((service.transport || 'openai-compatible') === 'openai-compatible') {
        this._sendJson(res, 400, {
          error: 'cli_transport_required',
          message: '只有 CLI 服务可以启动进程',
        });
        return;
      }
      const backend = await factory.startService(serviceId);
      const health = await backend.health();
      this._sendJson(res, 200, {
        ok: true,
        serviceId,
        runtimeHealth: this._publicCliRuntimeHealth(service, health),
      });
    } catch (err) {
      const message = err?.message ?? String(err);
      if (message.includes('cli_service_not_found') || message.includes('不存在')) {
        this._sendJson(res, 404, { error: 'not_found', message });
        return;
      }
      if (message.includes('cli_transport_required')) {
        this._sendJson(res, 400, {
          error: 'cli_transport_required',
          message: '只有 CLI 服务可以启动进程',
        });
        return;
      }
      void this.log.error('启动 CLI 服务失败', { serviceId, error: message, stack: err?.stack });
      this._sendJson(res, 400, { error: 'start_failed', message });
    }
  }

  async _handleStopLlmServiceBackend(serviceId, res) {
    if (!this._configService) {
      this._sendJson(res, 500, { error: 'config_service_not_initialized' });
      return;
    }
    const factory = this.society?.runtime?.agentBackendFactory;
    if (!factory?.stopService) {
      this._sendJson(res, 500, { error: 'society_not_initialized' });
      return;
    }
    try {
      const service = await this._getConfiguredLlmService(serviceId);
      if (!service) {
        this._sendJson(res, 404, {
          error: 'not_found',
          message: `服务 "${serviceId}" 不存在`,
        });
        return;
      }
      if ((service.transport || 'openai-compatible') === 'openai-compatible') {
        this._sendJson(res, 400, {
          error: 'cli_transport_required',
          message: '只有 CLI 服务可以关闭进程',
        });
        return;
      }
      await factory.stopService(serviceId);
      this._sendJson(res, 200, {
        ok: true,
        serviceId,
        runtimeHealth: this._publicCliRuntimeHealth(service, null),
      });
    } catch (err) {
      const message = err?.message ?? String(err);
      if (message.includes('cli_service_not_found') || message.includes('不存在')) {
        this._sendJson(res, 404, { error: 'not_found', message });
        return;
      }
      void this.log.error('关闭 CLI 服务失败', { serviceId, error: message, stack: err?.stack });
      this._sendJson(res, 400, { error: 'stop_failed', message });
    }
  }

  /**
   * 处理 POST /api/config/llm-services/:serviceId - 更新 LLM 服务。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} serviceId - 服务 ID
   * @param {import("node:http").ServerResponse} res
   */
  _handleUpdateLlmServiceConfig(req, serviceId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      if (!this._configService) {
        this._sendJson(res, 500, { error: 'config_service_not_initialized' });
        return;
      }

      try {
        const existingRaw = await this._configService.getServiceById(serviceId);
        if (!existingRaw) {
          this._sendJson(res, 404, {
            error: 'not_found',
            message: `服务 "${serviceId}" 不存在`,
          });
          return;
        }

        const merged = { ...existingRaw, ...body };
        if (
          merged.apiKey === undefined ||
          merged.apiKey === '' ||
          (typeof merged.apiKey === 'string' && merged.apiKey.startsWith('****'))
        ) {
          merged.apiKey = existingRaw.apiKey || '';
        }

        const validation = this._configService.validateService(merged);
        if (!validation.valid) {
          this._sendJson(res, 400, { error: 'validation_error', details: validation.errors });
          return;
        }

        const service = await this._configService.updateService(serviceId, merged);

        await this._reloadLlmServiceRegistry();

        void this.log.info('LLM 服务已更新', { serviceId });
        this._sendJson(res, 200, { ok: true, service });
      } catch (err) {
        if (err.message && err.message.includes('不存在')) {
          this._sendJson(res, 404, { error: 'not_found', message: err.message });
          return;
        }
        void this.log.error('更新 LLM 服务失败', {
          serviceId,
          error: err.message,
          stack: err.stack,
        });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  /**
   * 处理 DELETE /api/config/llm-services/:serviceId - 删除 LLM 服务。
   * @param {string} serviceId - 服务 ID
   * @param {import("node:http").ServerResponse} res
   */
  async _handleDeleteLlmServiceConfig(serviceId, res) {
    if (!this._configService) {
      this._sendJson(res, 500, { error: 'config_service_not_initialized' });
      return;
    }

    try {
      // 删除服务
      await this._configService.deleteService(serviceId);

      await this._reloadLlmServiceRegistry();

      void this.log.info('LLM 服务已删除', { serviceId });
      this._sendJson(res, 200, { ok: true, deletedId: serviceId });
    } catch (err) {
      // 检查是否是服务不存在错误
      if (err.message && err.message.includes('不存在')) {
        this._sendJson(res, 404, { error: 'not_found', message: err.message });
        return;
      }
      void this.log.error('删除 LLM 服务失败', { serviceId, error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/config/external-models/scan - 扫描外部模型配置。
   * @param {import("node:http").ServerResponse} res
   */
  async _handleScanExternalModels(res) {
    if (!this._configService) {
      this._sendJson(res, 500, { error: 'config_service_not_initialized' });
      return;
    }

    const existing = await this._configService.getServices();
    const scanner = this._externalModelConfigScannerFactory();
    const result = await scanner.scanPublic(existing.services || []);

    this._sendJson(res, 200, {
      candidates: result.candidates,
      errors: result.errors,
    });
  }

  /**
   * 处理 POST /api/config/external-models/import - 导入用户确认的外部模型配置。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleImportExternalModels(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      if (!this._configService) {
        this._sendJson(res, 500, { error: 'config_service_not_initialized' });
        return;
      }

      const selections = Array.isArray(body?.candidates) ? body.candidates : [];
      if (selections.length === 0) {
        this._sendJson(res, 400, {
          error: 'validation_error',
          message: '请先选择要导入的模型配置',
        });
        return;
      }

      try {
        const existing = await this._configService.getServices();
        const scanner = this._externalModelConfigScannerFactory();
        const scanResult = await scanner.scan(existing.services || []);
        const candidateByKey = new Map(
          scanResult.candidates.map((candidate) => [
            `${candidate.source}:${candidate.id}`,
            candidate,
          ])
        );

        const imported = [];
        const skipped = [];
        const errors = [];

        for (const selection of selections) {
          const key = `${selection?.source}:${selection?.id}`;
          const candidate = candidateByKey.get(key);
          if (!candidate) {
            errors.push({
              id: selection?.id || '',
              source: selection?.source || '',
              message: '候选项不存在或已变化',
            });
            continue;
          }

          if (candidate.existingServiceId) {
            skipped.push({ id: candidate.id, source: candidate.source, reason: 'already_exists' });
            continue;
          }

          if (!candidate.importable) {
            skipped.push({ id: candidate.id, source: candidate.source, reason: 'not_importable' });
            continue;
          }

          const service = scanner.toService(candidate);
          const validation = this._configService.validateService(service);
          if (!validation.valid) {
            errors.push({
              id: candidate.id,
              source: candidate.source,
              message: '配置验证失败',
              details: validation.errors,
            });
            continue;
          }

          try {
            const saved = await this._configService.addService(service);
            imported.push(saved);
          } catch (saveErr) {
            if (saveErr.message && saveErr.message.includes('已存在')) {
              skipped.push({
                id: candidate.id,
                source: candidate.source,
                reason: 'already_exists',
              });
            } else {
              errors.push({ id: candidate.id, source: candidate.source, message: saveErr.message });
            }
          }
        }

        if (imported.length > 0) {
          await this._reloadLlmServiceRegistry();
        }

        this._sendJson(res, 200, {
          ok: errors.length === 0,
          imported,
          skipped,
          errors,
          scanErrors: scanResult.errors,
        });
      } catch (importErr) {
        void this.log.error('导入外部模型配置失败', {
          error: importErr.message,
          stack: importErr.stack,
        });
        this._sendJson(res, 500, { error: 'internal_error', message: importErr.message });
      }
    });
  }

  /**
   * 处理 POST /api/config/external-models/copy-config - 返回用户确认的完整外部模型配置。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleCopyExternalModelConfig(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      if (!this._configService) {
        this._sendJson(res, 500, { error: 'config_service_not_initialized' });
        return;
      }

      const selections = Array.isArray(body?.candidates) ? body.candidates : [];
      if (selections.length === 0) {
        this._sendJson(res, 400, {
          error: 'validation_error',
          message: '请先选择要复制的模型配置',
        });
        return;
      }

      try {
        const existing = await this._configService.getServices();
        const scanner = this._externalModelConfigScannerFactory();
        const scanResult = await scanner.scan(existing.services || []);
        const candidateByKey = new Map(
          scanResult.candidates.map((candidate) => [
            `${candidate.source}:${candidate.id}`,
            candidate,
          ])
        );

        const selected = [];
        const errors = [];

        for (const selection of selections) {
          const key = `${selection?.source}:${selection?.id}`;
          const candidate = candidateByKey.get(key);
          if (!candidate) {
            errors.push({
              id: selection?.id || '',
              source: selection?.source || '',
              message: '候选项不存在或已变化',
            });
            continue;
          }

          selected.push(candidate);
        }

        this._sendJson(res, 200, {
          ok: errors.length === 0,
          config: scanner.toConfig(selected),
          errors,
          scanErrors: scanResult.errors,
        });
      } catch (copyErr) {
        void this.log.error('复制外部模型完整配置失败', {
          error: copyErr.message,
          stack: copyErr.stack,
        });
        this._sendJson(res, 500, { error: 'internal_error', message: copyErr.message });
      }
    });
  }

  /**
   * 重新加载 LLM Client。
   * 配置保存后调用此方法使新配置立即生效。
   * @returns {Promise<void>}
   */
  async _reloadLlmClient() {
    if (!this.society || !this.society.runtime) {
      void this.log.warn('无法重新加载 LLM Client：society 或 runtime 未初始化');
      return;
    }

    try {
      const runtime = this.society.runtime;
      if (typeof runtime.reloadLlmClient === 'function') {
        await runtime.reloadLlmClient();
        this.setLlmStatus('connected');
        void this.log.info('LLM Client 已重新加载');
      } else {
        void this.log.warn('runtime 不支持 reloadLlmClient 方法');
      }
    } catch (err) {
      this.setLlmStatus('error', err.message);
      void this.log.error('重新加载 LLM Client 失败', { error: err.message });
      throw err;
    }
  }

  /**
   * 重新加载 LLM Service Registry。
   * 服务配置变更后调用此方法使新配置立即生效。
   * @returns {Promise<void>}
   */
  async _reloadLlmServiceRegistry() {
    if (!this.society || !this.society.runtime) {
      void this.log.warn('无法重新加载 LLM Service Registry：society 或 runtime 未初始化');
      return;
    }

    try {
      const runtime = this.society.runtime;
      if (typeof runtime.reloadLlmServiceRegistry === 'function') {
        await runtime.reloadLlmServiceRegistry();
        void this.log.info('LLM Service Registry 已重新加载');
      } else {
        void this.log.warn('runtime 不支持 reloadLlmServiceRegistry 方法');
      }
    } catch (err) {
      void this.log.error('重新加载 LLM Service Registry 失败', { error: err.message });
      throw err;
    }
  }

  /**
   * 处理 GET /api/tool-groups - 获取所有可用工具组列表。
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetToolGroups(res) {
    try {
      if (!this.society || !this.society.runtime) {
        this._sendJson(res, 500, { error: 'society_not_initialized' });
        return;
      }

      const toolGroupManager = this.society.runtime.toolGroupManager;
      if (!toolGroupManager) {
        this._sendJson(res, 500, { error: 'tool_group_manager_not_initialized' });
        return;
      }

      const groups = toolGroupManager.listGroups();

      void this.log.debug('HTTP查询工具组列表', { count: groups.length });
      this._sendJson(res, 200, {
        toolGroups: groups,
        count: groups.length,
      });
    } catch (err) {
      void this.log.error('查询工具组列表失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/role/:roleId/tool-groups - 更新角色工具组配置。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} roleId
   * @param {import("node:http").ServerResponse} res
   */
  _handleUpdateRoleToolGroups(req, roleId, res) {
    let body = '';
    req.on('data', (chunk) => {
      body += chunk;
    });
    req.on('end', async () => {
      try {
        if (!this.society || !this.society.runtime) {
          this._sendJson(res, 500, { error: 'society_not_initialized' });
          return;
        }

        // 不允许修改 root 和 user 角色的工具组
        if (roleId === 'root' || roleId === 'user') {
          this._sendJson(res, 400, {
            error: 'cannot_modify_system_role',
            message: '不能修改系统角色的工具组配置',
          });
          return;
        }

        const org = this.society.runtime.org;
        if (!org) {
          this._sendJson(res, 500, { error: 'org_not_initialized' });
          return;
        }

        const role = org.getRole(roleId);
        if (!role) {
          this._sendJson(res, 404, { error: 'role_not_found', roleId });
          return;
        }

        let data;
        try {
          data = JSON.parse(body);
        } catch (parseErr) {
          this._sendJson(res, 400, { error: 'invalid_json', message: parseErr.message });
          return;
        }

        // toolGroups 可以是数组或 null；null 表示按 roleType 使用默认工具组
        const toolGroups = data.toolGroups;
        if (toolGroups !== null && !Array.isArray(toolGroups)) {
          this._sendJson(res, 400, {
            error: 'invalid_tool_groups',
            message: 'toolGroups 必须是数组或 null',
          });
          return;
        }

        // 验证工具组是否存在
        if (Array.isArray(toolGroups) && toolGroups.length > 0) {
          const toolGroupManager = this.society.runtime.toolGroupManager;
          if (toolGroupManager) {
            const invalidGroups = toolGroups.filter((g) => !toolGroupManager.hasGroup(g));
            if (invalidGroups.length > 0) {
              this._sendJson(res, 400, {
                error: 'invalid_tool_group_ids',
                message: `以下工具组不存在: ${invalidGroups.join(', ')}`,
                invalidGroups,
              });
              return;
            }
          }
        }

        // 更新角色
        const updatedRole = await org.updateRole(roleId, { toolGroups });

        if (!updatedRole) {
          this._sendJson(res, 500, { error: 'update_failed' });
          return;
        }

        void this.log.info('HTTP更新角色工具组', {
          roleId,
          roleName: role.name,
          toolGroups: updatedRole.toolGroups,
        });

        this._sendJson(res, 200, {
          ok: true,
          role: {
            id: updatedRole.id,
            name: updatedRole.name,
            toolGroups: updatedRole.toolGroups,
          },
        });
      } catch (err) {
        void this.log.error('更新角色工具组失败', { roleId, error: err.message, stack: err.stack });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  /**
   * 处理获取恢复状态请求
   * @param {import('http').ServerResponse} res
   */
  _handleGetRecoveryStatus(res) {
    try {
      const runtime = this.society?.runtime;
      if (!runtime) {
        this._sendJson(res, 503, {
          error: 'service_unavailable',
          message: 'Runtime not available',
        });
        return;
      }

      const status = {
        messagesRestored: runtime._messagesRestoredCount || 0,
        tasksRestored: runtime._tasksRestoredCount || 0,
        incompleteTasks: [],
        restoredAt: runtime._restoredAt || null,
        summary: {
          totalQueues: 0,
          totalMessages: 0,
          delayedMessages: 0,
        },
      };

      // 获取未完成任务
      if (runtime.taskStateManager) {
        const incompleteTasks = runtime.taskStateManager.getIncompleteTasks();

        // 为每个任务添加待处理消息数
        status.incompleteTasks = incompleteTasks.map((task) => {
          // 计算待处理消息数（从 MessageBus 中统计）
          let pendingMessageCount = 0;
          const entryAgentId = task.entryAgentId;
          const activeAgentId = task.activeAgentId || entryAgentId;

          // 统计该任务相关智能体的队列中的消息数
          if (runtime.bus && runtime.bus._queues) {
            for (const [agentId, queue] of Object.entries(runtime.bus._queues)) {
              // 只统计属于该任务的入口智能体或活跃智能体的消息
              if (agentId === entryAgentId || agentId === activeAgentId) {
                pendingMessageCount += queue.length;
              }
            }
          }

          return {
            ...task,
            pendingMessageCount,
          };
        });
      }

      // 统计恢复的消息
      if (runtime.bus) {
        for (const [agentId, queue] of Object.entries(runtime.bus._queues)) {
          status.summary.totalQueues++;
          status.summary.totalMessages += queue.length;
        }
        status.summary.delayedMessages = runtime.bus._delayedMessages?.length || 0;
      }

      this._sendJson(res, 200, status);
    } catch (err) {
      void this.log.error('获取恢复状态失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理获取恢复消息列表请求
   * @param {import('http').ServerResponse} res
   */
  _handleGetRecoveryMessages(res) {
    try {
      const runtime = this.society?.runtime;
      if (!runtime) {
        this._sendJson(res, 503, {
          error: 'service_unavailable',
          message: 'Runtime not available',
        });
        return;
      }

      const messages = [];

      // 遍历所有队列
      if (runtime.bus && runtime.bus._queues) {
        for (const [agentId, queue] of Object.entries(runtime.bus._queues)) {
          for (const msg of queue) {
            messages.push({
              ...msg,
              _agentId: agentId, // 所属智能体
              _isDelayed: false,
            });
          }
        }
      }

      // 添加延迟消息
      if (runtime.bus && runtime.bus._delayedMessages) {
        for (const msg of runtime.bus._delayedMessages) {
          messages.push({
            ...msg,
            _agentId: msg.to,
            _isDelayed: true,
            _deliverAt: msg.deliverAt,
          });
        }
      }

      // 按时间排序（最新的在前）
      messages.sort((a, b) => {
        const timeA = new Date(a.createdAt || 0).getTime();
        const timeB = new Date(b.createdAt || 0).getTime();
        return timeB - timeA;
      });

      this._sendJson(res, 200, { messages });
    } catch (err) {
      void this.log.error('获取恢复消息失败', { error: err.message, stack: err.stack });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/artifacts/search - 搜索工件。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleSearchArtifacts(req, res) {
    try {
      if (!this._artifactsDir) {
        this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
        return;
      }

      const url = new URL(req.url, `http://${req.headers.host}`);
      const query = url.searchParams.get('q') || '';
      const type = url.searchParams.get('type') || '';
      const limit = parseInt(url.searchParams.get('limit') || '100', 10);
      const offset = parseInt(url.searchParams.get('offset') || '0', 10);

      const { readdirSync, statSync, existsSync, readFileSync } = require('node:fs');
      const { ArtifactStore } = require('../artifact/artifact_store.js');

      // 目录不存在时返回空列表
      if (!existsSync(this._artifactsDir)) {
        this._sendJson(res, 200, { artifacts: [], count: 0, total: 0 });
        return;
      }

      // 获取所有文件（不包括 .meta 文件）
      const files = readdirSync(this._artifactsDir).filter((filename) => {
        return !ArtifactStore.isMetaFile(filename);
      });

      let artifacts = files.map((filename) => {
        const filePath = path.join(this._artifactsDir, filename);
        const stat = statSync(filePath);
        const extension = path.extname(filename);
        const id = filename.replace(extension, '');

        // 尝试读取元信息文件
        let metadata = null;
        const metaFilePath = path.join(this._artifactsDir, `${id}${ArtifactStore.META_EXTENSION}`);
        if (existsSync(metaFilePath)) {
          try {
            const metaContent = readFileSync(metaFilePath, 'utf8');
            metadata = JSON.parse(metaContent);
          } catch (e) {
            // 忽略元信息读取错误
          }
        }

        return {
          id,
          filename,
          size: stat.size,
          createdAt:
            metadata?.createdAt || stat.birthtime?.toISOString() || stat.mtime?.toISOString(),
          extension: metadata?.extension || extension,
          type: metadata?.type || null,
          messageId: metadata?.messageId || null,
          meta: metadata?.meta || null,
          name: metadata?.name || metadata?.meta?.name || null,
        };
      });

      // 应用搜索过滤
      if (query) {
        const lowerQuery = query.toLowerCase();
        artifacts = artifacts.filter((artifact) => {
          return (
            (artifact.name && artifact.name.toLowerCase().includes(lowerQuery)) ||
            (artifact.id && artifact.id.toLowerCase().includes(lowerQuery)) ||
            (artifact.type && artifact.type.toLowerCase().includes(lowerQuery))
          );
        });
      }

      // 应用类型过滤
      if (type) {
        artifacts = artifacts.filter((artifact) => {
          return artifact.type && artifact.type.toLowerCase().includes(type.toLowerCase());
        });
      }

      // 按创建时间排序（最新的在前）
      artifacts.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));

      const total = artifacts.length;
      const paginatedArtifacts = artifacts.slice(offset, offset + limit);

      void this.log.debug('HTTP搜索工件', { query, type, count: paginatedArtifacts.length, total });
      this._sendJson(res, 200, {
        artifacts: paginatedArtifacts,
        count: paginatedArtifacts.length,
        total,
        offset,
        limit,
      });
    } catch (err) {
      void this.log.error('搜索工件失败', { error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/artifacts - 创建工件。
   * @param {import("node:http").IncomingMessage} req
   * @param {import("node:http").ServerResponse} res
   */
  _handleCreateArtifact(req, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      try {
        if (!this._artifactsDir) {
          this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
          return;
        }

        // 验证必需字段
        if (!body.name || typeof body.name !== 'string' || body.name.trim() === '') {
          this._sendJson(res, 400, {
            error: 'invalid_name',
            message: 'name 是必需字段，且不能为空',
          });
          return;
        }

        const { ArtifactStore } = require('../artifact/artifact_store.js');
        const artifactStore = new ArtifactStore({
          artifactsDir: this._artifactsDir,
          logger: this.log,
        });

        await artifactStore.ensureReady();

        // 构建工件对象
        const artifact = {
          name: body.name.trim(),
          type: body.type || 'application/json',
          content: body.content !== undefined ? body.content : '',
          meta: body.meta || {},
          messageId: body.messageId || null,
        };

        const artifactId = await artifactStore.putArtifact(artifact);

        void this.log.info('HTTP创建工件', { id: artifactId, name: artifact.name });
        this._sendJson(res, 201, {
          id: artifactId,
          name: artifact.name,
          type: artifact.type,
          message: '工件创建成功',
        });
      } catch (err) {
        void this.log.error('创建工件失败', { error: err.message });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  /**
   * 处理 PUT /api/artifacts/:id - 更新工件。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleUpdateArtifact(req, artifactId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      try {
        if (!this._artifactsDir) {
          this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
          return;
        }

        const { existsSync, readFileSync, writeFileSync } = require('node:fs');
        const { ArtifactStore } = require('../artifact/artifact_store.js');

        // 检查工件是否存在
        const metaFilePath = path.join(
          this._artifactsDir,
          `${artifactId}${ArtifactStore.META_EXTENSION}`
        );
        if (!existsSync(metaFilePath)) {
          this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
          return;
        }

        // 读取现有元数据
        let metadata = { extension: '.json' };
        try {
          const metaContent = readFileSync(metaFilePath, 'utf8');
          metadata = JSON.parse(metaContent);
        } catch (e) {
          // 使用默认值
        }

        // 更新元数据
        if (body.name !== undefined) {
          metadata.name = body.name.trim();
        }
        if (body.type !== undefined) {
          metadata.type = body.type;
        }
        if (body.meta !== undefined) {
          metadata.meta = { ...metadata.meta, ...body.meta };
        }
        metadata.updatedAt = new Date().toISOString();

        // 写入更新后的元数据
        await writeFileSync(metaFilePath, JSON.stringify(metadata, null, 2), 'utf8');

        // 如果有内容更新，写入新内容
        if (body.content !== undefined) {
          const { writeFile } = require('node:fs/promises');
          const artifactFilePath = path.join(
            this._artifactsDir,
            `${artifactId}${metadata.extension}`
          );

          let contentToWrite = body.content;
          if (typeof body.content === 'object') {
            contentToWrite = JSON.stringify(body.content, null, 2);
          }

          await writeFile(artifactFilePath, contentToWrite, 'utf8');
        }

        void this.log.info('HTTP更新工件', { id: artifactId });
        this._sendJson(res, 200, {
          id: artifactId,
          message: '工件更新成功',
          metadata,
        });
      } catch (err) {
        void this.log.error('更新工件失败', { id: artifactId, error: err.message });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  /**
   * 处理 DELETE /api/artifacts/:id - 删除工件。
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleDeleteArtifact(artifactId, res) {
    try {
      if (!this._artifactsDir) {
        this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
        return;
      }

      const { existsSync, unlinkSync } = require('node:fs');
      const { ArtifactStore } = require('../artifact/artifact_store.js');

      // 检查工件是否存在
      const metaFilePath = path.join(
        this._artifactsDir,
        `${artifactId}${ArtifactStore.META_EXTENSION}`
      );
      if (!existsSync(metaFilePath)) {
        this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
        return;
      }

      // 读取元数据获取扩展名
      let extension = '.json';
      try {
        const { readFileSync } = require('node:fs');
        const metaContent = readFileSync(metaFilePath, 'utf8');
        const metadata = JSON.parse(metaContent);
        extension = metadata.extension || '.json';
      } catch (e) {
        // 使用默认扩展名
      }

      // 删除工件文件
      const artifactFilePath = path.join(this._artifactsDir, `${artifactId}${extension}`);
      if (existsSync(artifactFilePath)) {
        unlinkSync(artifactFilePath);
      }

      // 删除元数据文件
      unlinkSync(metaFilePath);

      void this.log.info('HTTP删除工件', { id: artifactId });
      this._sendJson(res, 200, {
        id: artifactId,
        message: '工件删除成功',
      });
    } catch (err) {
      void this.log.error('删除工件失败', { id: artifactId, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 GET /api/artifacts/:id/versions - 获取版本历史。
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetArtifactVersions(artifactId, res) {
    try {
      if (!this._artifactsDir) {
        this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
        return;
      }

      const { existsSync, readFileSync, readdirSync } = require('node:fs');
      const { ArtifactStore } = require('../artifact/artifact_store.js');

      // 检查工件是否存在
      const metaFilePath = path.join(
        this._artifactsDir,
        `${artifactId}${ArtifactStore.META_EXTENSION}`
      );
      if (!existsSync(metaFilePath)) {
        this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
        return;
      }

      // 读取当前元数据
      let metadata = { version: 1 };
      try {
        const metaContent = readFileSync(metaFilePath, 'utf8');
        metadata = JSON.parse(metaContent);
      } catch (e) {
        // 使用默认值
      }

      // 检查是否有版本目录
      const versionsDir = path.join(this._artifactsDir, '.versions', artifactId);
      let versions = [];

      if (existsSync(versionsDir)) {
        const versionFiles = readdirSync(versionsDir)
          .filter((f) => f.endsWith('.json'))
          .sort((a, b) => {
            const numA = parseInt(a.replace('.json', ''), 10);
            const numB = parseInt(b.replace('.json', ''), 10);
            return numB - numA; // 降序排列
          });

        for (const file of versionFiles) {
          try {
            const versionPath = path.join(versionsDir, file);
            const versionContent = readFileSync(versionPath, 'utf8');
            const versionData = JSON.parse(versionContent);
            versions.push(versionData);
          } catch (e) {
            // 跳过解析失败的版本文件
          }
        }
      }

      // 添加当前版本
      versions.unshift({
        version: metadata.version || 1,
        current: true,
        createdAt: metadata.createdAt,
        updatedAt: metadata.updatedAt || metadata.createdAt,
        name: metadata.name,
        type: metadata.type,
      });

      void this.log.debug('HTTP获取工件版本历史', { id: artifactId, count: versions.length });
      this._sendJson(res, 200, {
        id: artifactId,
        versions,
        count: versions.length,
      });
    } catch (err) {
      void this.log.error('获取工件版本历史失败', { id: artifactId, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/artifacts/:id/versions - 创建新版本。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleCreateArtifactVersion(req, artifactId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      try {
        if (!this._artifactsDir) {
          this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
          return;
        }

        const { existsSync, readFileSync, mkdirSync, writeFileSync } = require('node:fs');
        const { ArtifactStore } = require('../artifact/artifact_store.js');

        // 检查工件是否存在
        const metaFilePath = path.join(
          this._artifactsDir,
          `${artifactId}${ArtifactStore.META_EXTENSION}`
        );
        if (!existsSync(metaFilePath)) {
          this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
          return;
        }

        // 读取当前元数据和内容
        const metaContent = readFileSync(metaFilePath, 'utf8');
        const metadata = JSON.parse(metaContent);
        const extension = metadata.extension || '.json';

        const artifactFilePath = path.join(this._artifactsDir, `${artifactId}${extension}`);
        let content = '';
        if (existsSync(artifactFilePath)) {
          content = readFileSync(artifactFilePath, 'utf8');
        }

        // 创建版本目录
        const versionsDir = path.join(this._artifactsDir, '.versions', artifactId);
        if (!existsSync(versionsDir)) {
          mkdirSync(versionsDir, { recursive: true });
        }

        // 保存当前版本
        const currentVersion = metadata.version || 1;
        const versionData = {
          version: currentVersion,
          createdAt: metadata.createdAt,
          savedAt: new Date().toISOString(),
          content: content,
          metadata: metadata,
        };

        const versionFilePath = path.join(versionsDir, `${currentVersion}.json`);
        writeFileSync(versionFilePath, JSON.stringify(versionData, null, 2), 'utf8');

        // 更新工件版本号
        metadata.version = currentVersion + 1;
        metadata.updatedAt = new Date().toISOString();

        // 如果有新内容，更新工件文件
        if (body.content !== undefined) {
          let contentToWrite = body.content;
          if (typeof body.content === 'object') {
            contentToWrite = JSON.stringify(body.content, null, 2);
          }
          writeFileSync(artifactFilePath, contentToWrite, 'utf8');
        }

        // 更新元数据
        writeFileSync(metaFilePath, JSON.stringify(metadata, null, 2), 'utf8');

        void this.log.info('HTTP创建工件新版本', { id: artifactId, version: metadata.version });
        this._sendJson(res, 201, {
          id: artifactId,
          version: metadata.version,
          previousVersion: currentVersion,
          message: '新版本创建成功',
        });
      } catch (err) {
        void this.log.error('创建工件新版本失败', { id: artifactId, error: err.message });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  /**
   * 处理 POST /api/artifacts/:id/rollback - 回滚版本。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleRollbackArtifactVersion(req, artifactId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      try {
        if (!this._artifactsDir) {
          this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
          return;
        }

        const { existsSync, readFileSync, writeFileSync, mkdirSync } = require('node:fs');
        const { ArtifactStore } = require('../artifact/artifact_store.js');

        // 检查工件是否存在
        const metaFilePath = path.join(
          this._artifactsDir,
          `${artifactId}${ArtifactStore.META_EXTENSION}`
        );
        if (!existsSync(metaFilePath)) {
          this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
          return;
        }

        // 获取目标版本号
        const targetVersion = body.version;
        if (!targetVersion || typeof targetVersion !== 'number') {
          this._sendJson(res, 400, { error: 'invalid_version', message: '必须提供有效的版本号' });
          return;
        }

        // 读取当前元数据
        const currentMetadata = JSON.parse(readFileSync(metaFilePath, 'utf8'));
        const extension = currentMetadata.extension || '.json';

        // 检查版本文件是否存在
        const versionsDir = path.join(this._artifactsDir, '.versions', artifactId);
        const versionFilePath = path.join(versionsDir, `${targetVersion}.json`);

        if (!existsSync(versionFilePath)) {
          this._sendJson(res, 404, { error: 'version_not_found', version: targetVersion });
          return;
        }

        // 读取目标版本数据
        const versionContent = readFileSync(versionFilePath, 'utf8');
        const versionData = JSON.parse(versionContent);

        // 保存当前版本为新版本（在回滚前）
        const currentVersion = currentMetadata.version || 1;
        const backupVersionData = {
          version: currentVersion,
          createdAt: currentMetadata.createdAt,
          savedAt: new Date().toISOString(),
          content: readFileSync(path.join(this._artifactsDir, `${artifactId}${extension}`), 'utf8'),
          metadata: currentMetadata,
        };

        if (!existsSync(versionsDir)) {
          mkdirSync(versionsDir, { recursive: true });
        }

        writeFileSync(
          path.join(versionsDir, `${currentVersion}.json`),
          JSON.stringify(backupVersionData, null, 2),
          'utf8'
        );

        // 恢复目标版本内容
        const artifactFilePath = path.join(this._artifactsDir, `${artifactId}${extension}`);
        writeFileSync(artifactFilePath, versionData.content, 'utf8');

        // 恢复元数据
        const restoredMetadata = {
          ...versionData.metadata,
          version: currentVersion + 1,
          rollbackFrom: currentVersion,
          rollbackTo: targetVersion,
          rolledBackAt: new Date().toISOString(),
        };

        writeFileSync(metaFilePath, JSON.stringify(restoredMetadata, null, 2), 'utf8');

        void this.log.info('HTTP回滚工件版本', {
          id: artifactId,
          from: currentVersion,
          to: targetVersion,
        });
        this._sendJson(res, 200, {
          id: artifactId,
          version: restoredMetadata.version,
          rolledBackFrom: currentVersion,
          rolledBackTo: targetVersion,
          message: '版本回滚成功',
        });
      } catch (err) {
        void this.log.error('回滚工件版本失败', { id: artifactId, error: err.message });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  /**
   * 处理 GET /api/artifacts/:id/acl - 获取访问控制列表。
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetArtifactAcl(artifactId, res) {
    try {
      if (!this._artifactsDir) {
        this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
        return;
      }

      const { existsSync, readFileSync } = require('node:fs');
      const { ArtifactStore } = require('../artifact/artifact_store.js');

      // 检查工件是否存在
      const metaFilePath = path.join(
        this._artifactsDir,
        `${artifactId}${ArtifactStore.META_EXTENSION}`
      );
      if (!existsSync(metaFilePath)) {
        this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
        return;
      }

      // 读取元数据
      const metaContent = readFileSync(metaFilePath, 'utf8');
      const metadata = JSON.parse(metaContent);

      // 获取 ACL（从 meta.acl 或返回默认值）
      const acl = metadata.meta?.acl || {
        read: ['*'], // 默认所有人可读
        write: [], // 默认没有人可写（除了创建者）
        delete: [], // 默认没有人可删除（除了创建者）
      };

      void this.log.debug('HTTP获取工件ACL', { id: artifactId });
      this._sendJson(res, 200, {
        id: artifactId,
        acl,
        message: '获取ACL成功',
      });
    } catch (err) {
      void this.log.error('获取工件ACL失败', { id: artifactId, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 PUT/POST /api/artifacts/:id/acl - 更新访问控制列表。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleUpdateArtifactAcl(req, artifactId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      try {
        if (!this._artifactsDir) {
          this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
          return;
        }

        const { existsSync, readFileSync, writeFileSync } = require('node:fs');
        const { ArtifactStore } = require('../artifact/artifact_store.js');

        // 检查工件是否存在
        const metaFilePath = path.join(
          this._artifactsDir,
          `${artifactId}${ArtifactStore.META_EXTENSION}`
        );
        if (!existsSync(metaFilePath)) {
          this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
          return;
        }

        // 验证 ACL 格式
        if (body.acl && typeof body.acl !== 'object') {
          this._sendJson(res, 400, { error: 'invalid_acl', message: 'ACL 必须是对象' });
          return;
        }

        // 读取当前元数据
        const metadata = JSON.parse(readFileSync(metaFilePath, 'utf8'));

        // 确保 meta 对象存在
        if (!metadata.meta) {
          metadata.meta = {};
        }

        // 更新 ACL
        if (body.acl) {
          const validActions = ['read', 'write', 'delete'];
          for (const action of validActions) {
            if (body.acl[action] !== undefined) {
              if (!Array.isArray(body.acl[action])) {
                this._sendJson(res, 400, {
                  error: 'invalid_acl_format',
                  message: `acl.${action} 必须是数组`,
                });
                return;
              }
              metadata.meta.acl = metadata.meta.acl || {};
              metadata.meta.acl[action] = body.acl[action];
            }
          }
        }

        // 更新时间戳
        metadata.aclUpdatedAt = new Date().toISOString();

        // 写入更新后的元数据
        writeFileSync(metaFilePath, JSON.stringify(metadata, null, 2), 'utf8');

        void this.log.info('HTTP更新工件ACL', { id: artifactId });
        this._sendJson(res, 200, {
          id: artifactId,
          acl: metadata.meta.acl,
          message: 'ACL更新成功',
        });
      } catch (err) {
        void this.log.error('更新工件ACL失败', { id: artifactId, error: err.message });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }

  /**
   * 处理 GET /api/artifacts/:id/dependencies - 获取依赖关系。
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleGetArtifactDependencies(artifactId, res) {
    try {
      if (!this._artifactsDir) {
        this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
        return;
      }

      const { existsSync, readFileSync, readdirSync } = require('node:fs');
      const { ArtifactStore } = require('../artifact/artifact_store.js');

      // 检查工件是否存在
      const metaFilePath = path.join(
        this._artifactsDir,
        `${artifactId}${ArtifactStore.META_EXTENSION}`
      );
      if (!existsSync(metaFilePath)) {
        this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
        return;
      }

      // 读取元数据
      const metadata = JSON.parse(readFileSync(metaFilePath, 'utf8'));

      // 获取依赖列表（从 meta.dependencies）
      const dependencies = metadata.meta?.dependencies || [];

      // 获取反向依赖（哪些工件依赖了这个工件）
      const reverseDependencies = [];
      const files = readdirSync(this._artifactsDir).filter((filename) => {
        return !ArtifactStore.isMetaFile(filename);
      });

      for (const filename of files) {
        if (filename === `${artifactId}${metadata.extension || '.json'}`) {
          continue; // 跳过自己
        }

        const otherId = filename.replace(path.extname(filename), '');
        const otherMetaPath = path.join(
          this._artifactsDir,
          `${otherId}${ArtifactStore.META_EXTENSION}`
        );

        if (existsSync(otherMetaPath)) {
          try {
            const otherMetadata = JSON.parse(readFileSync(otherMetaPath, 'utf8'));
            const otherDeps = otherMetadata.meta?.dependencies || [];

            if (otherDeps.includes(artifactId)) {
              reverseDependencies.push({
                id: otherId,
                name: otherMetadata.name || otherId,
                type: otherMetadata.type,
              });
            }
          } catch (e) {
            // 跳过解析失败的元数据文件
          }
        }
      }

      void this.log.debug('HTTP获取工件依赖关系', {
        id: artifactId,
        dependencies: dependencies.length,
        dependents: reverseDependencies.length,
      });
      this._sendJson(res, 200, {
        id: artifactId,
        dependencies,
        dependents: reverseDependencies,
        counts: {
          dependencies: dependencies.length,
          dependents: reverseDependencies.length,
        },
      });
    } catch (err) {
      void this.log.error('获取工件依赖关系失败', { id: artifactId, error: err.message });
      this._sendJson(res, 500, { error: 'internal_error', message: err.message });
    }
  }

  /**
   * 处理 POST /api/artifacts/:id/dependencies - 添加依赖。
   * @param {import("node:http").IncomingMessage} req
   * @param {string} artifactId
   * @param {import("node:http").ServerResponse} res
   */
  _handleAddArtifactDependency(req, artifactId, res) {
    this._readJsonBody(req, async (err, body) => {
      if (err) {
        this._sendJson(res, 400, { error: 'invalid_json', message: err.message });
        return;
      }

      try {
        if (!this._artifactsDir) {
          this._sendJson(res, 500, { error: 'artifacts_dir_not_set' });
          return;
        }

        const { existsSync, readFileSync, writeFileSync } = require('node:fs');
        const { ArtifactStore } = require('../artifact/artifact_store.js');

        // 检查工件是否存在
        const metaFilePath = path.join(
          this._artifactsDir,
          `${artifactId}${ArtifactStore.META_EXTENSION}`
        );
        if (!existsSync(metaFilePath)) {
          this._sendJson(res, 404, { error: 'artifact_not_found', id: artifactId });
          return;
        }

        // 验证依赖项
        const { dependencyId } = body;
        if (!dependencyId || typeof dependencyId !== 'string') {
          this._sendJson(res, 400, {
            error: 'invalid_dependency',
            message: 'dependencyId 是必需字段',
          });
          return;
        }

        // 检查依赖的工件是否存在
        const depMetaPath = path.join(
          this._artifactsDir,
          `${dependencyId}${ArtifactStore.META_EXTENSION}`
        );
        if (!existsSync(depMetaPath)) {
          this._sendJson(res, 404, { error: 'dependency_not_found', id: dependencyId });
          return;
        }

        // 读取当前元数据
        const metadata = JSON.parse(readFileSync(metaFilePath, 'utf8'));

        // 确保 meta 对象存在
        if (!metadata.meta) {
          metadata.meta = {};
        }

        // 确保 dependencies 数组存在
        if (!metadata.meta.dependencies) {
          metadata.meta.dependencies = [];
        }

        // 检查是否已经存在该依赖
        if (metadata.meta.dependencies.includes(dependencyId)) {
          this._sendJson(res, 400, {
            error: 'dependency_exists',
            message: '该依赖已存在',
          });
          return;
        }

        // 添加依赖
        metadata.meta.dependencies.push(dependencyId);
        metadata.dependencyUpdatedAt = new Date().toISOString();

        // 写入更新后的元数据
        writeFileSync(metaFilePath, JSON.stringify(metadata, null, 2), 'utf8');

        void this.log.info('HTTP添加工件依赖', { id: artifactId, dependencyId });
        this._sendJson(res, 200, {
          id: artifactId,
          dependencyId,
          dependencies: metadata.meta.dependencies,
          message: '依赖添加成功',
        });
      } catch (err) {
        void this.log.error('添加工件依赖失败', { id: artifactId, error: err.message });
        this._sendJson(res, 500, { error: 'internal_error', message: err.message });
      }
    });
  }
}
