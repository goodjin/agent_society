// @ts-nocheck
﻿import { randomUUID } from "node:crypto";
import path from "node:path";
import { Agent } from "../../agents/agent.js";
import { Runtime } from "./runtime.js";
import { HTTPServer } from "../services/http/http_server.js";
import { Config } from "../utils/config/config.js";
import { createNoopModuleLogger } from "../utils/logger/logger.js";

/**
 * 面向"用户"的系统入口：隐藏运行时与根智能体的构建细节。
 * 用户只需要：
 * 1) 提交自然语言需求给根智能体；
 * 2) 通过用户端点智能体发送消息到指定智能体，并接收异步回传。
 */
export class AgentSociety {
  /**
   * @param {{config?:object, configService:Config, maxSteps?:number, httpPort?:number, enableHttp?:boolean, shutdownTimeoutMs?:number, dataDir?:string}} [options]
   */
  constructor(options = {}) {
    // 要求传入 Config 服务实例
    if (!options.configService) {
      throw new Error("AgentSociety 构造函数必须传入 configService 参数");
    }
    
    this._configService = options.configService;
    
    // 将 Config 服务传递给 Runtime
    this.runtime = new Runtime({
      ...options,
      configService: this._configService
    });
    
    this._dataDir = options.dataDir ?? null;
    this._userInbox = [];
    this._userMessageListeners = new Set();
    this.log = createNoopModuleLogger();
    this._rootPrompt = null;
    this._httpPort = options.httpPort ?? 3000;
    this._enableHttp = options.enableHttp ?? false;
    this._httpServer = null;
    this._shutdownTimeoutMs = options.shutdownTimeoutMs ?? 30000;
  }

  /**
   * 初始化系统：加载配置、初始化平台能力，并创建根智能体与用户端点。
   * @returns {Promise<void>}
   */
  async init() {
    void this.log.info("系统初始化开始");
    await this.runtime.init();
    this.log = this.runtime.loggerRoot.forModule("society");
    this._rootPrompt = await this.runtime.prompts.loadSystemPromptFile("root.txt");
    
    this._registerUserEndpointAgent();
    this._registerRootAgent();
    
    // 启动HTTP服务器（如果启用）
    if (this._enableHttp) {
      await this._startHttpServer();
    }
    
    // 设置优雅关闭处理
    this.runtime.setupGracefulShutdown({
      httpServer: this._httpServer,
      shutdownTimeoutMs: this._shutdownTimeoutMs ?? 30000
    });

    void this.log.info("准备启动消息处理循环");

    // 启动消息处理循环（不等待，确保执行）
    setImmediate(() => {
      void this.log.info("setImmediate 回调被执行（非async）");

      // 直接调用，不使用 await
      const promise = this.runtime.startProcessing();

      void this.log.info("startProcessing 已调用（未await）");

      // 添加错误处理
      promise.catch(err => {
        void this.log.error("消息处理循环启动失败", { error: err?.message ?? String(err), stack: err?.stack });
      });
    });

    void this.log.info("系统初始化完成");
  }

  /**
   * 提交自然语言需求描述给根智能体，由根智能体自组织创建组织并启动执行。
   * @param {string} text
   * @param {{workspacePath?: string, dataDirId?: string}} [options] - 可选参数
   * @returns {Promise<{taskId:string, taskDirName:string, workspacePath?:string, dataDirId?:string}|{error:string}>}
   */
  async submitRequirement(text, options = {}) {
    const taskId = randomUUID();
    void this.log.info("提交需求", { taskId, length: String(text ?? "").length, workspacePath: options.workspacePath ?? null, dataDirId: options.dataDirId ?? null });

    // 1. 确定使用的 dataDir
    let dataDirId = options.dataDirId ?? "default";
    const dataDirConfig = this.runtime._getDataDirConfig(dataDirId);

    if (!dataDirConfig) {
      void this.log.error("dataDirId 不存在", { taskId, dataDirId });
      return { error: `dataDirId "${dataDirId}" 不存在` };
    }

    const dataDirPath = dataDirConfig.absolutePath;
    void this.log.info("使用 dataDir", { taskId, dataDirId, dataDirPath });

    // 2. 生成描述性目录名
    let taskDirName = taskId; // 默认使用UUID（向后兼容）
    if (this.runtime.llm) {
      try {
        taskDirName = await this._generateTaskDirName(String(text ?? ""), taskId);
        void this.log.info("生成描述性目录名", { taskId, taskDirName });
      } catch (err) {
        void this.log.warn("生成描述性目录名失败，使用UUID", { taskId, error: err?.message ?? String(err) });
        taskDirName = taskId;
      }
    }

    // 3. 计算工作空间路径
    let workspacePath = options.workspacePath;
    if (!workspacePath) {
      // 如果没有指定工作空间，使用 dataDir 下的 workspaces 目录
      workspacePath = path.join(dataDirPath, "workspaces", taskDirName);
    }

    // 4. 绑定工作空间到任务
    const bindResult = await this.runtime.workspaceManager.bindWorkspace(
      taskId,
      workspacePath
    );
    if (!bindResult.ok) {
      void this.log.error("工作空间绑定失败", { taskId, error: bindResult.error });
      return { error: bindResult.error };
    }
    void this.log.info("工作空间绑定成功", { taskId, workspacePath });

    // 5. 创建任务状态（用于恢复和追踪）
    if (this.runtime.taskStateManager) {
      const objective = text.length > 100 ? text.substring(0, 100) + '...' : text;
      this.runtime.taskStateManager.createTask(
        taskId,
        objective,
        'root',
        'root',
        {
          workspacePath,
          taskDirName,     // 保存描述性目录名
          dataDirId,       // 保存 dataDir ID
          dataDirPath      // 保存 dataDir 路径（快照）
        }
      );
    }

    this.sendTextToAgent("root", String(text ?? ""), { taskId, taskDirName });
    void this.log.info("需求处理结束", { taskId, taskDirName, dataDirId });

    const result = { taskId, taskDirName, dataDirId };
    if (options.workspacePath) {
      result.workspacePath = options.workspacePath;
    }
    return result;
  }

  /**
   * 用户向指定智能体发送一条文本消息（不阻塞）。
   * 消息直接发送到目标智能体，不经过用户端点的队列。
   * @param {string} agentId
   * @param {string} text
   * @param {{taskId?:string}} [options]
   * @returns {{taskId:string, to:string}|{error:string}}
   */
  sendTextToAgent(agentId, text, options = {}) {
    const toAgentId = String(agentId ?? "").trim();
    if (!toAgentId) {
      return { error: "目标智能体ID不能为空" };
    }
    // 验证目标智能体ID不能是"user"
    if (toAgentId === "user") {
      void this.log.warn("用户尝试发送消息到user端点", { toAgentId });
      return { error: "不能向用户端点发送消息，请指定其他智能体ID" };
    }
    const taskId = options?.taskId ?? randomUUID();
    
    // 构建 payload：支持字符串或带附件的对象
    let payload;
    if (typeof text === 'object' && text !== null) {
      // 已经是对象格式（带 attachments），直接使用
      payload = text;
    } else {
      // 纯文本格式
      payload = { text: String(text ?? "") };
    }
    
    // 直接发送到目标智能体，from="user"
    const sendResult = this.runtime.bus.send({
      to: toAgentId,
      from: "user",
      taskId,
      payload
    });
    void this.log.info("用户消息已发送", { toAgentId, taskId, messageId: sendResult?.messageId ?? null, hasAttachments: !!(payload.attachments?.length) });
    // messageId 必须是总线分配的真实 id：前端靠它和历史轮次里的 trigger.messageId 对上，做占位去重。
    return { taskId, to: toAgentId, messageId: sendResult?.messageId ?? null };
  }

  /**
   * 为用户注册一个消息回调（接收组织对用户的异步消息）。
   * @param {(message:any)=>void} handler
   * @returns {()=>void} unsubscribe
   */
  onUserMessage(handler) {
    this._userMessageListeners.add(handler);
    return () => this._userMessageListeners.delete(handler);
  }

  /**
   * 等待用户端点收到满足条件的消息。
   * @param {(message:any)=>boolean} predicate
   * @param {{timeoutMs?:number}} [options]
   * @returns {Promise<any|null>}
   */
  async waitForUserMessage(predicate, options = {}) {
    const timeoutMs = typeof options.timeoutMs === "number" ? options.timeoutMs : 0;
    const existingIndex = this._userInbox.findIndex((m) => predicate(m));
    if (existingIndex >= 0) return this._userInbox[existingIndex];

    return await new Promise((resolve) => {
      let done = false;
      const unsub = this.onUserMessage((m) => {
        if (done) return;
        if (!predicate(m)) return;
        done = true;
        unsub();
        resolve(m);
      });

      if (timeoutMs > 0) {
        setTimeout(() => {
          if (done) return;
          done = true;
          unsub();
          resolve(null);
        }, timeoutMs);
      }
    });
  }


  /**
   * 注册一个本地"用户端点智能体"，用于接收组织内智能体发给用户的异步消息。
   * 用户端点只处理 to="user" 的消息（来自组织内智能体），不再处理用户发送的消息转发。
   * @returns {void}
   */
  _registerUserEndpointAgent() {
    const userEndpoint = new Agent({
      id: "user",
      roleId: "user",
      roleName: "user",
      rolePrompt: "",
      behavior: async (ctx, message) => {
        // 用户端点只接收来自组织内智能体的消息（to="user"）
        // 不再处理 from="user" to="user" 的转发逻辑，因为用户消息现在直接发送到目标智能体
        
        const from = String(message?.from ?? "");
        const taskId = String(message?.taskId ?? "");
        const payload = message?.payload ?? null;

        // 记录到用户收件箱
        this._userInbox.push(message);

        const payloadText = payload && typeof payload === "object" && "text" in payload ? payload.text : null;
        const out = payloadText === null || payloadText === undefined ? JSON.stringify(payload ?? {}, null, 2) : String(payloadText);

        // 增强日志：显示消息内容
        void this.log.info("用户端点收到消息", { 
          agentId: "user", 
          messageId: message?.id ?? null, 
          from, 
          taskId, 
          payload,
          payloadPreview: out.length > 200 ? out.substring(0, 200) + "..." : out
        });
        process.stdout.write(`[user] from=${from} taskId=${taskId}\n${out}\n`);

        // 通知所有注册的消息监听器
        for (const h of this._userMessageListeners) {
          try {
            h(message);
          } catch {}
        }
      }
    });
    this.runtime.registerAgentInstance(userEndpoint);
  }

  /**
   * 在系统初始化阶段创建根智能体（Root），并将其行为绑定到 LLM 工具调用循环。
   * @returns {void}
   */
  _registerRootAgent() {
    const rootPrompt = this._rootPrompt ?? "";

    const rootAgent = new Agent({
      id: "root",
      roleId: "root",
      roleName: "系统",
      rolePrompt: rootPrompt,
      behavior: async (ctx, message) => await ctx.runtime._handleWithLlm(ctx, message)
    });
    this.runtime.registerAgentInstance(rootAgent);
  }

  /**
   * 启动HTTP服务器。
   * 如果启动失败，抛出异常（由调用者决定是否退出程序）。
   * @returns {Promise<{ok:boolean, port?:number, error?:string}>}
   */
  async _startHttpServer() {
    try {
      this._httpServer = new HTTPServer({
        port: this._httpPort,
        logger: this.runtime.loggerRoot.forModule("http")
      });
      this._httpServer.setSociety(this);
      
      // 设置配置服务（使用同一个实例）
      if (this._configService) {
        this._httpServer.setConfigService(this._configService);
        void this.log.info("HTTP服务器配置服务已设置");
      } else {
        void this.log.warn("HTTP服务器配置服务未设置");
      }
      
      // 设置运行时目录，用于消息持久化
      if (this.runtime.config?.runtimeDir) {
        this._httpServer.setRuntimeDir(this.runtime.config.runtimeDir);
        void this.log.info("HTTP服务器消息持久化目录已设置", { runtimeDir: this.runtime.config.runtimeDir });
      } else {
        void this.log.warn("HTTP服务器消息持久化目录未设置，消息将不会持久化");
      }
      
      // 设置工件目录，用于静态文件服务
      if (this.runtime.config?.artifactsDir) {
        this._httpServer.setArtifactsDir(this.runtime.config.artifactsDir);
        void this.log.info("HTTP服务器工件目录已设置", { artifactsDir: this.runtime.config.artifactsDir });
      } else {
        void this.log.warn("HTTP服务器工件目录未设置，/artifacts/* 路径将不可用");
      }
      
      const result = await this._httpServer.start();
      
      if (result.ok) {
        void this.log.info("HTTP服务器启动成功", { port: result.port });
        return result;
      } else {
        // HTTP服务器启动失败，抛出异常
        void this.log.error("HTTP服务器启动失败", { error: result.error, port: this._httpPort });
        this._httpServer = null;
        throw new Error(`HTTP服务器启动失败: ${result.error}`);
      }
    } catch (err) {
      const message = err && typeof err.message === "string" ? err.message : String(err);
      void this.log.error("HTTP服务器启动异常", { error: message, stack: err?.stack });
      this._httpServer = null;
      // 重新抛出异常，让调用者处理
      throw err;
    }
  }

  /**
   * 停止HTTP服务器。
   * @returns {Promise<{ok:boolean}>}
   */
  async stopHttpServer() {
    if (this._httpServer) {
      const result = await this._httpServer.stop();
      this._httpServer = null;
      return result;
    }
    return { ok: true };
  }

  /**
   * 获取HTTP服务器实例。
   * @returns {HTTPServer|null}
   */
  getHttpServer() {
    return this._httpServer;
  }

  /**
   * 检查HTTP服务器是否正在运行。
   * @returns {boolean}
   */
  isHttpServerRunning() {
    return this._httpServer?.isRunning() ?? false;
  }

  /**
   * 手动触发优雅关闭。
   * @returns {Promise<{ok:boolean, pendingMessages:number, activeAgents:number, shutdownDuration:number}>}
   */
  async shutdown() {
    void this.log.info("开始系统关闭");
    return await this.runtime.shutdown({ signal: "MANUAL" });
  }

  /**
   * 检查系统是否正在关闭中。
   * @returns {boolean}
   */
  isShuttingDown() {
    return this.runtime.isShuttingDown();
  }

  /**
   * 生成描述性任务目录名
   * @param {string} taskText - 任务描述文本
   * @param {string} taskId - 任务ID
   * @returns {Promise<string>} 描述性目录名
   * @private
   */
  async _generateTaskDirName(taskText, taskId) {
    const prompt = `请为以下任务生成一个简洁的目录名（2-6个汉字），只包含字母、数字、下划线、短横线：

任务描述：${taskText.substring(0, 100)}

要求：
- 简洁明了，一眼能看出任务内容
- 避免特殊字符
- 中文优先
- 直接返回目录名，不要其他内容`;

    try {
      const result = await this.runtime.llm.chat({
        messages: [{ role: "user", content: prompt }],
        tools: []
      });

      const dirName = result.content?.trim() || "";
      return this._sanitizeDirName(dirName.slice(0, 50));
    } catch (err) {
      void this.log.warn("LLM生成目录名失败", { error: err?.message ?? String(err) });
      return taskId;
    }
  }

  /**
   * 清理目录名，只保留安全字符
   * @param {string} name - 原始目录名
   * @returns {string} 清理后的目录名
   * @private
   */
  _sanitizeDirName(name) {
    return name
      .replace(/[^\u4e00-\u9fa5a-zA-Z0-9_-]/g, '_') // 只保留中文、字母、数字、下划线、短横线
      .replace(/_{2,}/g, '_') // 多个下划线合并为一个
      .replace(/^[_-]+|[_-]+$/g, '') // 移除开头和结尾的下划线和短横线
      .slice(0, 50) || 'unnamed_task'; // 限制长度，如果为空则使用默认名称
  }
}
