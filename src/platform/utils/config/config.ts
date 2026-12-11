// @ts-nocheck
import { readFile, writeFile, copyFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { homedir } from 'node:os';
import { normalizeAgentLoopSettings } from '../../services/llm/agent_loops/agent_loop.js';
import { normalizeAgentSettings } from '../../services/llm/agent_catalog.js';
import { normalizeConcurrencySettings } from '../../runtime/concurrency_settings.js';

/**
 * 展开波浪号路径
 * @param {string} filePath - 文件路径
 * @returns {string} 展开后的绝对路径
 */
function expandTilde(filePath) {
  if (typeof filePath !== 'string') {
    return filePath;
  }
  // 检查路径是否以 ~ 开头
  if (filePath.startsWith('~/')) {
    return path.join(homedir(), filePath.slice(2));
  }
  // Windows 风格的波浪号路径
  if (filePath.startsWith('~\\')) {
    return path.join(homedir(), filePath.slice(2));
  }
  return filePath;
}

/**
 * 配置管理器：管理所有配置文件的读取、写入、验证。
 *
 * 职责：
 * - 读取和解析配置文件（app.json, llmservices.json, logging.json）
 * - 写入和更新配置文件
 * - 配置验证和安全处理（API Key 掩码）
 *
 * 设计约束：
 * - 优先加载 .local.json 文件
 * - 写入操作总是针对 .local.json 文件
 * - 文件不存在时返回合理的默认值
 */
export class Config {
  /**
   * 构造函数
   * @param {string} configDir - 配置目录路径（相对或绝对）
   * @param {object} [logger] - 可选的日志记录器
   */
  constructor(configDir, logger = null) {
    // 确保 configDir 是绝对路径
    this.configDir = path.isAbsolute(configDir)
      ? configDir
      : path.resolve(process.cwd(), configDir);

    this.log = logger || {
      debug: () => {},
      info: () => {},
      warn: () => {},
      error: () => {},
    };

    // 配置文件路径
    this.appJsonPath = path.join(this.configDir, 'app.json');
    this.appLocalJsonPath = path.join(this.configDir, 'app.local.json');
    this.llmServicesJsonPath = path.join(this.configDir, 'llmservices.json');
    this.llmServicesLocalJsonPath = path.join(this.configDir, 'llmservices.local.json');
  }

  // ========== 应用配置 ==========

  /**
   * 加载应用配置
   * @param {{dataDir?:string}} [options] - 可选配置
   * @returns {Promise<object>} 配置对象
   */
  async loadApp(options = {}) {
    // 加载基础配置和本地配置，然后合并
    let cfg = {};

    // 1. 先加载 app.json 作为基础配置
    if (existsSync(this.appJsonPath)) {
      const raw = await readFile(this.appJsonPath, 'utf8');
      cfg = JSON.parse(raw);
    }

    // 2. 如果存在 app.local.json，合并覆盖基础配置
    if (existsSync(this.appLocalJsonPath)) {
      const raw = await readFile(this.appLocalJsonPath, 'utf8');
      const localCfg = JSON.parse(raw);
      // 深度合并：local 配置覆盖基础配置
      cfg = this._deepMerge(cfg, localCfg);
    }

    // 如果两个文件都不存在
    if (!existsSync(this.appJsonPath) && !existsSync(this.appLocalJsonPath)) {
      throw new Error(`配置文件不存在: ${this.appJsonPath}`);
    }

    // 加载日志配置
    const loggingConfigPath = cfg.loggingConfigPath
      ? path.resolve(process.cwd(), String(cfg.loggingConfigPath))
      : null;
    let logging = loggingConfigPath ? await this._loadOptionalJson(loggingConfigPath) : null;

    // ========== 加载 dataDirs 配置 ==========
    // 支持新的 dataDirs 数组配置和旧的 dataDir 单一配置
    let dataDirs = [];
    if (cfg.dataDirs && Array.isArray(cfg.dataDirs)) {
      // 新配置：dataDirs 数组
      dataDirs = cfg.dataDirs.map((d) => ({
        id: d.id || 'default',
        path: d.path || './data',
        name: d.name || d.id || '未命名',
        description: d.description || '',
      }));
    } else if (cfg.dataDir) {
      // 向后兼容：单 dataDir 配置
      dataDirs = [
        {
          id: 'default',
          path: cfg.dataDir,
          name: '默认数据目录',
          description: '',
        },
      ];
    }

    // 如果命令行指定了 dataDir，覆盖 default 的路径
    if (options.dataDir) {
      const defaultDir = dataDirs.find((d) => d.id === 'default');
      if (defaultDir) {
        defaultDir.path = options.dataDir;
      } else {
        dataDirs.unshift({
          id: 'default',
          path: options.dataDir,
          name: '默认数据目录',
          description: '',
        });
      }
    }

    // 将相对路径转换为绝对路径（支持波浪号展开）
    dataDirs = dataDirs.map((d) => {
      const expandedPath = expandTilde(d.path);
      return {
        ...d,
        absolutePath: path.isAbsolute(expandedPath)
          ? expandedPath
          : path.resolve(process.cwd(), expandedPath),
      };
    });

    // 处理 dataDir：只有明确提供非 null 值时才使用命令行参数（支持波浪号展开）
    const dataDir =
      options.dataDir !== null && options.dataDir !== undefined
        ? (() => {
            const expandedPath = expandTilde(options.dataDir);
            return path.isAbsolute(expandedPath)
              ? expandedPath
              : path.resolve(process.cwd(), expandedPath);
          })()
        : null;

    // 如果提供了 dataDir，尝试加载 dataDir 下的 logging.json（优先级高于全局配置）
    if (dataDir) {
      const dataDirLoggingPath = path.resolve(dataDir, 'logging.json');
      const dataDirLogging = await this._loadOptionalJson(dataDirLoggingPath);
      if (dataDirLogging) {
        logging = dataDirLogging;
      }
    }

    // 如果提供了 dataDir，覆盖日志目录配置
    if (dataDir && logging) {
      logging.logsDir = path.resolve(dataDir, 'logs');
    }

    // 获取默认 dataDir 的绝对路径（用于向后兼容）
    const defaultDataDir = dataDirs.find((d) => d.id === 'default')?.absolutePath || null;

    // 加载 LLM 服务配置
    const llmServices = await this._loadLlmServicesConfigInternal();

    return {
      promptsDir: path.resolve(process.cwd(), expandTilde(cfg.promptsDir)),
      // dataDir 优先于配置文件
      artifactsDir: dataDir
        ? path.resolve(dataDir, 'artifacts')
        : path.resolve(process.cwd(), expandTilde(cfg.artifactsDir)),
      // dataDir 优先于配置文件
      runtimeDir: dataDir
        ? path.resolve(dataDir, 'state')
        : path.resolve(process.cwd(), expandTilde(cfg.runtimeDir)),
      maxSteps: Number.isFinite(cfg.maxSteps) ? cfg.maxSteps : 200,
      maxToolRounds: Number.isFinite(cfg.maxToolRounds) ? cfg.maxToolRounds : 20000,
      httpPort: Number.isFinite(cfg.httpPort) ? cfg.httpPort : 8080,
      enableHttp: typeof cfg.enableHttp === 'boolean' ? cfg.enableHttp : false,
      llm: cfg.llm
        ? {
            baseURL: String(cfg.llm.baseURL ?? ''),
            model: String(cfg.llm.model ?? ''),
            apiKey: String(cfg.llm.apiKey ?? ''),
            maxConcurrentRequests: this._validateMaxConcurrentRequests(
              cfg.llm.maxConcurrentRequests
            ),
          }
        : null,
      logging,
      dataDir,
      dataDirs, // 新增：所有可用的 dataDir 配置
      defaultDataDir, // 新增：默认 dataDir 的绝对路径
      modules: cfg.modules ?? {},
      contextLimit: cfg.contextLimit ?? null,
      llmServices,
      agentLoops: normalizeAgentLoopSettings(cfg.agentLoops),
      agents: normalizeAgentSettings(cfg.agents),
      concurrency: normalizeConcurrencySettings(cfg.concurrency),
    };
  }

  /**
   * 获取子智能体并发设置。
   */
  async getConcurrency() {
    const config = await this.loadApp();
    const source = existsSync(this.appLocalJsonPath) ? 'local' : 'default';
    return { concurrency: config.concurrency, source };
  }

  /**
   * 持久化子智能体并发设置到 app.local.json，不修改其他应用配置。
   */
  async saveConcurrency(concurrency) {
    if (!existsSync(this.appLocalJsonPath)) {
      if (!existsSync(this.appJsonPath)) {
        throw new Error('app.json 不存在，无法创建本地配置');
      }
      await copyFile(this.appJsonPath, this.appLocalJsonPath);
    }
    const content = await readFile(this.appLocalJsonPath, 'utf8');
    const config = JSON.parse(content);
    config.concurrency = normalizeConcurrencySettings(concurrency);
    await writeFile(this.appLocalJsonPath, JSON.stringify(config, null, 2), 'utf8');
    void this.log.info('子智能体并发设置已保存', {
      path: this.appLocalJsonPath,
      maxActiveChildrenPerAgent: config.concurrency.maxActiveChildrenPerAgent,
    });
    return config.concurrency;
  }

  /**
   * 获取 Root 与 CLI transport 的 Agent Loop 设置。
   */
  async getAgentLoops() {
    const config = await this.loadApp();
    const source = existsSync(this.appLocalJsonPath) ? 'local' : 'default';
    return { agentLoops: config.agentLoops, source };
  }

  /**
   * 持久化 Agent Loop 设置到 app.local.json，不修改其他应用配置。
   */
  async saveAgentLoops(agentLoops) {
    if (!existsSync(this.appLocalJsonPath)) {
      if (!existsSync(this.appJsonPath)) {
        throw new Error('app.json 不存在，无法创建本地配置');
      }
      await copyFile(this.appJsonPath, this.appLocalJsonPath);
    }
    const content = await readFile(this.appLocalJsonPath, 'utf8');
    const config = JSON.parse(content);
    config.agentLoops = normalizeAgentLoopSettings(agentLoops);
    await writeFile(this.appLocalJsonPath, JSON.stringify(config, null, 2), 'utf8');
    void this.log.info('Agent Loop 设置已保存', { path: this.appLocalJsonPath });
    return config.agentLoops;
  }

  /**
   * 获取 Agent 设置（当前只记录 Root 选中的 Agent）。
   */
  async getAgents() {
    const config = await this.loadApp();
    const source = existsSync(this.appLocalJsonPath) ? 'local' : 'default';
    return { agents: config.agents, source };
  }

  /**
   * 持久化 Agent 设置到 app.local.json，不修改其他应用配置。
   */
  async saveAgents(agents) {
    if (!existsSync(this.appLocalJsonPath)) {
      if (!existsSync(this.appJsonPath)) {
        throw new Error('app.json 不存在，无法创建本地配置');
      }
      await copyFile(this.appJsonPath, this.appLocalJsonPath);
    }
    const content = await readFile(this.appLocalJsonPath, 'utf8');
    const config = JSON.parse(content);
    config.agents = normalizeAgentSettings(agents);
    await writeFile(this.appLocalJsonPath, JSON.stringify(config, null, 2), 'utf8');
    void this.log.info('Agent 设置已保存', { root: config.agents.root, path: this.appLocalJsonPath });
    return config.agents;
  }

  // ========== LLM 配置 ==========

  /**
   * 获取 LLM 配置
   * @returns {Promise<{llm: object, source: string}>}
   */
  async getLlm() {
    let configPath;
    let source;

    if (existsSync(this.appLocalJsonPath)) {
      configPath = this.appLocalJsonPath;
      source = 'local';
    } else if (existsSync(this.appJsonPath)) {
      configPath = this.appJsonPath;
      source = 'default';
    } else {
      throw new Error('配置文件不存在');
    }

    const content = await readFile(configPath, 'utf8');
    const config = JSON.parse(content);

    return {
      llm: config.llm || {},
      source,
    };
  }

  /**
   * 保存 LLM 配置
   * @param {object} llmConfig - LLM 配置对象
   * @returns {Promise<void>}
   */
  async saveLlm(llmConfig) {
    // 如果 app.local.json 不存在，从 app.json 复制
    if (!existsSync(this.appLocalJsonPath)) {
      if (!existsSync(this.appJsonPath)) {
        throw new Error('app.json 不存在，无法创建本地配置');
      }
      await copyFile(this.appJsonPath, this.appLocalJsonPath);
      void this.log.info('已从 app.json 复制到 app.local.json');
    }

    // 读取现有配置
    const content = await readFile(this.appLocalJsonPath, 'utf8');
    const config = JSON.parse(content);

    // 只更新 llm 字段（如果没有传递新的 apiKey，保留原来的值）
    const existingApiKey = config.llm?.apiKey || '';
    const existingMaxTokens = config.llm?.maxTokens;
    config.llm = {
      baseURL: llmConfig.baseURL || '',
      model: llmConfig.model || '',
      apiKey: llmConfig.apiKey || existingApiKey,
      maxConcurrentRequests:
        typeof llmConfig.maxConcurrentRequests === 'number' ? llmConfig.maxConcurrentRequests : 2,
      maxTokens: typeof llmConfig.maxTokens === 'number' ? llmConfig.maxTokens : existingMaxTokens,
      capabilities: llmConfig.capabilities || { input: ['text'], output: ['text'] },
    };

    // 保存配置
    await writeFile(this.appLocalJsonPath, JSON.stringify(config, null, 2), 'utf8');
    void this.log.info('LLM 配置已保存', { path: this.appLocalJsonPath });
  }

  /**
   * 验证 LLM 配置
   * @param {object} config - LLM 配置对象
   * @returns {{valid: boolean, errors: object}} 验证结果
   */
  validateLlm(config) {
    const errors = {};

    if (!config.baseURL || typeof config.baseURL !== 'string' || !config.baseURL.trim()) {
      errors.baseURL = 'baseURL 不能为空';
    }

    if (!config.model || typeof config.model !== 'string' || !config.model.trim()) {
      errors.model = 'model 不能为空';
    }

    return {
      valid: Object.keys(errors).length === 0,
      errors,
    };
  }

  // ========== LLM 服务配置 ==========

  /**
   * 获取 LLM 服务列表
   * @returns {Promise<{services: object[], source: string}>}
   */
  async getServices() {
    let configPath;
    let source;

    if (existsSync(this.llmServicesLocalJsonPath)) {
      configPath = this.llmServicesLocalJsonPath;
      source = 'local';
    } else if (existsSync(this.llmServicesJsonPath)) {
      configPath = this.llmServicesJsonPath;
      source = 'default';
    } else {
      // 如果两个文件都不存在，返回空列表
      return { services: [], source: 'none' };
    }

    const content = await readFile(configPath, 'utf8');
    const config = JSON.parse(content);

    return {
      services: Array.isArray(config.services) ? config.services : [],
      source,
    };
  }

  /**
   * 添加 LLM 服务
   * @param {object} service - 服务配置
   * @returns {Promise<object>} 添加的服务（带掩码的 apiKey）
   * @throws {Error} 如果服务 ID 已存在
   */
  async addService(service) {
    await this._ensureLocalServices();

    const content = await readFile(this.llmServicesLocalJsonPath, 'utf8');
    const config = JSON.parse(content);
    const services = Array.isArray(config.services) ? config.services : [];

    // 检查 ID 是否已存在
    if (services.some((s) => s.id === service.id)) {
      throw new Error(`服务 ID "${service.id}" 已存在`);
    }

    // 添加新服务
    const transport = service.transport || 'openai-compatible';
    const newService = {
      id: service.id,
      name: service.name || '',
      transport,
      baseURL: transport === 'openai-compatible' ? service.baseURL || '' : '',
      model: service.model || '',
      apiKey: transport === 'openai-compatible' ? service.apiKey || '' : '',
      weight: typeof service.weight === 'number' ? service.weight : 100,
      maxConcurrentRequests:
        typeof service.maxConcurrentRequests === 'number' ? service.maxConcurrentRequests : 2,
      maxTokens: typeof service.maxTokens === 'number' ? service.maxTokens : undefined,
      capabilityTags: Array.isArray(service.capabilityTags) ? service.capabilityTags : [],
      capabilities: service.capabilities || { input: ['text'], output: ['text'] },
      description: service.description || '',
      executable: service.executable || undefined,
      args: Array.isArray(service.args) ? service.args : undefined,
      profile: service.profile || undefined,
      sandbox: service.sandbox || undefined,
      approvalPolicy: service.approvalPolicy || undefined,
      reasoningEffort: service.reasoningEffort || undefined,
      fallbackServiceId: service.fallbackServiceId || undefined,
      cliVersion: service.cliVersion || undefined,
      authenticated: typeof service.authenticated === 'boolean' ? service.authenticated : undefined,
    };

    services.push(newService);
    config.services = services;

    await writeFile(this.llmServicesLocalJsonPath, JSON.stringify(config, null, 2), 'utf8');
    void this.log.info('LLM 服务已添加', { serviceId: service.id });

    // 返回带掩码的服务
    return {
      ...newService,
      apiKey: this.maskApiKey(newService.apiKey),
    };
  }

  /**
   * 更新 LLM 服务
   * @param {string} serviceId - 服务 ID
   * @param {object} service - 服务配置
   * @returns {Promise<object>} 更新后的服务（带掩码的 apiKey）
   * @throws {Error} 如果服务不存在
   */
  async updateService(serviceId, service) {
    await this._ensureLocalServices();

    const content = await readFile(this.llmServicesLocalJsonPath, 'utf8');
    const config = JSON.parse(content);
    const services = Array.isArray(config.services) ? config.services : [];

    // 查找服务索引
    const index = services.findIndex((s) => s.id === serviceId);
    if (index === -1) {
      throw new Error(`服务 "${serviceId}" 不存在`);
    }

    // 更新服务（如果没有传递新的 apiKey，保留原来的值）
    const existingService = services[index];
    const transport = service.transport || existingService.transport || 'openai-compatible';
    const updatedService = {
      id: service.id || serviceId,
      name: service.name || '',
      transport,
      baseURL: transport === 'openai-compatible' ? service.baseURL || '' : '',
      model: service.model || '',
      apiKey:
        transport === 'openai-compatible' ? service.apiKey || existingService.apiKey || '' : '',
      weight: typeof service.weight === 'number' ? service.weight : (existingService.weight ?? 100),
      maxConcurrentRequests:
        typeof service.maxConcurrentRequests === 'number' ? service.maxConcurrentRequests : 2,
      maxTokens:
        typeof service.maxTokens === 'number' ? service.maxTokens : existingService.maxTokens,
      capabilityTags: Array.isArray(service.capabilityTags) ? service.capabilityTags : [],
      capabilities: service.capabilities ||
        existingService.capabilities || { input: ['text'], output: ['text'] },
      description: service.description || '',
      executable: service.executable || existingService.executable || undefined,
      args: Array.isArray(service.args) ? service.args : existingService.args,
      profile: service.profile || existingService.profile || undefined,
      sandbox: service.sandbox || existingService.sandbox || undefined,
      approvalPolicy: service.approvalPolicy || existingService.approvalPolicy || undefined,
      reasoningEffort: service.reasoningEffort || existingService.reasoningEffort || undefined,
      fallbackServiceId:
        service.fallbackServiceId || existingService.fallbackServiceId || undefined,
      cliVersion: service.cliVersion || existingService.cliVersion || undefined,
      authenticated:
        typeof service.authenticated === 'boolean'
          ? service.authenticated
          : existingService.authenticated,
    };

    services[index] = updatedService;
    config.services = services;

    await writeFile(this.llmServicesLocalJsonPath, JSON.stringify(config, null, 2), 'utf8');
    void this.log.info('LLM 服务已更新', { serviceId });

    // 返回带掩码的服务
    return {
      ...updatedService,
      apiKey: this.maskApiKey(updatedService.apiKey),
    };
  }

  /**
   * 删除 LLM 服务
   * @param {string} serviceId - 服务 ID
   * @returns {Promise<void>}
   * @throws {Error} 如果服务不存在
   */
  async deleteService(serviceId) {
    await this._ensureLocalServices();

    const content = await readFile(this.llmServicesLocalJsonPath, 'utf8');
    const config = JSON.parse(content);
    const services = Array.isArray(config.services) ? config.services : [];

    // 查找服务索引
    const index = services.findIndex((s) => s.id === serviceId);
    if (index === -1) {
      throw new Error(`服务 "${serviceId}" 不存在`);
    }

    // 删除服务
    services.splice(index, 1);
    config.services = services;

    await writeFile(this.llmServicesLocalJsonPath, JSON.stringify(config, null, 2), 'utf8');
    void this.log.info('LLM 服务已删除', { serviceId });
  }

  /**
   * 验证 LLM 服务配置
   * @param {object} service - LLM 服务配置对象
   * @returns {{valid: boolean, errors: object}} 验证结果
   */
  validateService(service) {
    const errors = {};

    if (!service.id || typeof service.id !== 'string' || !service.id.trim()) {
      errors.id = 'id 不能为空';
    }

    if (!service.name || typeof service.name !== 'string' || !service.name.trim()) {
      errors.name = 'name 不能为空';
    }

    const transports = new Set([
      'openai-compatible',
      'codex-app-server',
      'grok-acp',
      'claude-acp',
      'dsh-acp',
    ]);
    const transport = service.transport || 'openai-compatible';
    if (!transports.has(transport)) {
      errors.transport = 'transport 不受支持';
    } else if (transport === 'openai-compatible') {
      if (!service.baseURL || typeof service.baseURL !== 'string' || !service.baseURL.trim()) {
        errors.baseURL = 'baseURL 不能为空';
      }
      if (!service.model || typeof service.model !== 'string' || !service.model.trim()) {
        errors.model = 'model 不能为空';
      }
    } else {
      if (
        !service.executable ||
        typeof service.executable !== 'string' ||
        !service.executable.trim()
      ) {
        errors.executable = 'CLI executable 不能为空';
      } else if (service.executable.includes('/') && !path.isAbsolute(service.executable)) {
        errors.executable = 'CLI executable 必须是绝对路径或 PATH 中的命令名';
      }
      if (service.args !== undefined && !Array.isArray(service.args)) {
        errors.args = 'CLI args 必须是字符串数组';
      } else if (service.args?.some((arg) => typeof arg !== 'string')) {
        errors.args = 'CLI args 必须是字符串数组';
      }
      if (
        service.sandbox !== undefined &&
        !['read-only', 'workspace-write', 'danger-full-access'].includes(service.sandbox)
      ) {
        errors.sandbox = 'CLI sandbox 不受支持';
      }
      if (
        service.approvalPolicy !== undefined &&
        !['untrusted', 'on-request', 'never'].includes(service.approvalPolicy)
      ) {
        errors.approvalPolicy = 'CLI approvalPolicy 不受支持';
      }
    }

    return {
      valid: Object.keys(errors).length === 0,
      errors,
    };
  }

  // ========== 工具方法 ==========

  /**
   * 掩码 API Key，只显示最后 4 个字符
   * @param {string} apiKey - 原始 API Key
   * @returns {string} 掩码后的 API Key
   */
  maskApiKey(apiKey) {
    if (!apiKey || typeof apiKey !== 'string') {
      return '****';
    }
    // 去除首尾空白后检查长度
    const trimmed = apiKey.trim();
    if (trimmed.length <= 4) {
      return '****';
    }
    return `****${apiKey.slice(-4)}`;
  }

  /**
   * 检查本地应用配置文件是否存在
   * @returns {boolean} 是否存在 app.local.json
   */
  hasLocalApp() {
    return existsSync(this.appLocalJsonPath);
  }

  /**
   * 检查本地 LLM 服务配置文件是否存在
   * @returns {boolean} 是否存在 llmservices.local.json
   */
  hasLocalServices() {
    return existsSync(this.llmServicesLocalJsonPath);
  }

  // ========== 私有方法 ==========

  /**
   * 尝试加载 JSON 文件；不存在则返回 null
   * @private
   * @param {string} absPath - 文件绝对路径
   * @returns {Promise<any|null>}
   */
  async _loadOptionalJson(absPath) {
    try {
      const raw = await readFile(absPath, 'utf8');
      return JSON.parse(raw);
    } catch (err) {
      if (err && typeof err === 'object' && err.code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  /**
   * 深度合并两个对象
   * @private
   * @param {object} target - 目标对象
   * @param {object} source - 源对象（覆盖目标）
   * @returns {object} 合并后的对象
   */
  _deepMerge(target, source) {
    const result = { ...target };

    for (const key in source) {
      if (Object.prototype.hasOwnProperty.call(source, key)) {
        if (
          source[key] &&
          typeof source[key] === 'object' &&
          !Array.isArray(source[key]) &&
          target[key] &&
          typeof target[key] === 'object' &&
          !Array.isArray(target[key])
        ) {
          // 递归合并对象
          result[key] = this._deepMerge(target[key], source[key]);
        } else {
          // 直接覆盖（包括数组、null、基本类型）
          result[key] = source[key];
        }
      }
    }

    return result;
  }

  /**
   * 验证并返回有效的最大并发请求数
   * @private
   * @param {any} value - 配置值
   * @returns {number} 有效的最大并发请求数
   */
  _validateMaxConcurrentRequests(value) {
    const defaultValue = 3;

    // 如果未配置，使用默认值
    if (value === undefined || value === null) {
      return defaultValue;
    }

    // 必须是数字类型且为正整数
    if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
      console.warn(
        `Invalid maxConcurrentRequests value: ${value}. Using default value: ${defaultValue}`
      );
      return defaultValue;
    }

    return value;
  }

  /**
   * 加载 LLM 服务配置（内部使用）
   * @private
   * @returns {Promise<{services: any[], configPath: string|null, configSource: string|null}>}
   */
  async _loadLlmServicesConfigInternal() {
    let configPath = null;
    let configSource = null;

    // 优先加载 local 配置文件
    if (existsSync(this.llmServicesLocalJsonPath)) {
      configPath = this.llmServicesLocalJsonPath;
      configSource = 'local';
    } else if (existsSync(this.llmServicesJsonPath)) {
      configPath = this.llmServicesJsonPath;
      configSource = 'default';
    }

    // 如果两个文件都不存在，返回空配置
    if (!configPath) {
      return { services: [], configPath: null, configSource: null };
    }

    try {
      const raw = await readFile(configPath, 'utf8');
      const data = JSON.parse(raw);
      const services = Array.isArray(data?.services) ? data.services : [];
      return { services, configPath, configSource };
    } catch {
      // 解析失败时返回空配置
      return { services: [], configPath, configSource };
    }
  }

  /**
   * 确保本地 LLM 服务配置文件存在
   * @private
   * @returns {Promise<void>}
   */
  async _ensureLocalServices() {
    if (existsSync(this.llmServicesLocalJsonPath)) {
      return;
    }

    if (existsSync(this.llmServicesJsonPath)) {
      await copyFile(this.llmServicesJsonPath, this.llmServicesLocalJsonPath);
      void this.log.info('已从 llmservices.json 复制到 llmservices.local.json');
    } else {
      // 创建空配置
      await writeFile(
        this.llmServicesLocalJsonPath,
        JSON.stringify({ services: [] }, null, 2),
        'utf8'
      );
      void this.log.info('已创建空的 llmservices.local.json');
    }
  }
}
