// @ts-nocheck
/* eslint-disable operator-linebreak */
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { createNoopModuleLogger } from '../../utils/logger/logger.js';
import os from 'node:os';

/**
 * 默认的模型能力配置（仅文本）
 */
const DEFAULT_CAPABILITIES = {
  input: ['text'],
  output: ['text'],
};

const SUPPORTED_TRANSPORTS = new Set([
  'openai-compatible',
  'codex-app-server',
  'grok-acp',
  'claude-acp',
  'dsh-acp',
]);

function normalizeTransport(value) {
  return value !== 'openai-compatible' && SUPPORTED_TRANSPORTS.has(value)
    ? value
    : 'openai-compatible';
}

/**
 * 验证 capabilities 配置是否有效
 * @param {any} capabilities - capabilities 配置对象
 * @returns {{valid: boolean, errors: string[], normalized: {input: string[], output: string[]}}}
 */
function validateCapabilities(capabilities) {
  const errors = [];

  // 如果没有 capabilities，使用默认值
  if (capabilities === undefined || capabilities === null) {
    return { valid: true, errors: [], normalized: { ...DEFAULT_CAPABILITIES } };
  }

  // capabilities 必须是对象
  if (typeof capabilities !== 'object' || Array.isArray(capabilities)) {
    errors.push('capabilities必须是对象');
    return { valid: false, errors, normalized: { ...DEFAULT_CAPABILITIES } };
  }

  const normalized = {
    input: [],
    output: [],
  };

  // 验证 input 数组
  if (capabilities.input !== undefined) {
    if (!Array.isArray(capabilities.input)) {
      errors.push('capabilities.input必须是数组');
    } else {
      for (let i = 0; i < capabilities.input.length; i++) {
        const item = capabilities.input[i];
        if (typeof item !== 'string' || item.length === 0) {
          errors.push(`capabilities.input[${i}]必须是非空字符串`);
        } else {
          normalized.input.push(item);
        }
      }
    }
  } else {
    // 如果没有指定 input，默认为 text
    normalized.input = ['text'];
  }

  // 验证 output 数组
  if (capabilities.output !== undefined) {
    if (!Array.isArray(capabilities.output)) {
      errors.push('capabilities.output必须是数组');
    } else {
      for (let i = 0; i < capabilities.output.length; i++) {
        const item = capabilities.output[i];
        if (typeof item !== 'string' || item.length === 0) {
          errors.push(`capabilities.output[${i}]必须是非空字符串`);
        } else {
          normalized.output.push(item);
        }
      }
    }
  } else {
    // 如果没有指定 output，默认为 text
    normalized.output = ['text'];
  }

  return { valid: errors.length === 0, errors, normalized };
}

/**
 * 验证服务配置条目是否有效
 * @param {any} service - 服务配置对象
 * @returns {{valid: boolean, errors: string[], capabilitiesWarnings?: string[]}}
 */
function validateServiceConfig(service) {
  const errors = [];
  const capabilitiesWarnings = [];

  if (!service || typeof service !== 'object') {
    errors.push('服务配置必须是对象');
    return { valid: false, errors };
  }

  // 必填字段验证
  if (typeof service.id !== 'string' || service.id.length === 0) {
    errors.push('服务ID必须是非空字符串');
  }
  if (typeof service.name !== 'string' || service.name.length === 0) {
    errors.push('服务名称必须是非空字符串');
  }
  if (service.transport !== undefined && !SUPPORTED_TRANSPORTS.has(service.transport)) {
    errors.push('服务transport不受支持');
  }
  const transport = normalizeTransport(service.transport);
  if (transport === 'openai-compatible') {
    if (typeof service.baseURL !== 'string' || service.baseURL.length === 0) {
      errors.push('API服务baseURL必须是非空字符串');
    }
    if (typeof service.model !== 'string' || service.model.length === 0) {
      errors.push('API服务model必须是非空字符串');
    }
    if (typeof service.apiKey !== 'string') {
      errors.push('API服务apiKey必须是字符串');
    }
  } else {
    if (typeof service.executable !== 'string' || service.executable.length === 0) {
      errors.push('CLI服务executable必须是非空字符串');
    } else if (service.executable.includes('/') && !path.isAbsolute(service.executable)) {
      errors.push('CLI服务executable必须是绝对路径或PATH命令名');
    }
    if (
      service.args !== undefined &&
      (!Array.isArray(service.args) || service.args.some((arg) => typeof arg !== 'string'))
    ) {
      errors.push('CLI服务args必须是字符串数组');
    }
    if (
      service.sandbox !== undefined &&
      !['read-only', 'workspace-write', 'danger-full-access'].includes(service.sandbox)
    ) {
      errors.push('CLI服务sandbox不受支持');
    }
    if (
      service.approvalPolicy !== undefined &&
      !['untrusted', 'on-request', 'never'].includes(service.approvalPolicy)
    ) {
      errors.push('CLI服务approvalPolicy不受支持');
    }
  }
  if (!Array.isArray(service.capabilityTags)) {
    errors.push('服务capabilityTags必须是数组');
  }
  if (typeof service.description !== 'string') {
    errors.push('服务description必须是字符串');
  }
  if (typeof service.weight !== 'number' || service.weight < 0 || service.weight > 100) {
    errors.push('服务weight必须是0-100之间的数字');
  }

  // 验证 capabilities（可选字段，有错误时记录警告但不阻止加载）
  const capValidation = validateCapabilities(service.capabilities);
  if (!capValidation.valid) {
    capabilitiesWarnings.push(...capValidation.errors);
  }

  return { valid: errors.length === 0, errors, capabilitiesWarnings };
}

/**
 * @typedef {Object} ModelCapabilities
 * @property {string[]} input - 支持的输入能力类型
 * @property {string[]} output - 支持的输出能力类型
 */

/**
 * @typedef {Object} LlmServiceConfig
 * @property {string} id - 服务唯一标识
 * @property {string} name - 服务名称
 * @property {string} baseURL - API 基础 URL
 * @property {string} model - 模型名称
 * @property {string} apiKey - API 密钥
 * @property {string[]} capabilityTags - 能力标签
 * @property {ModelCapabilities} capabilities - 模型能力配置
 * @property {string} description - 服务描述
 * @property {number} [weight=100] - 权重，范围 0-100，0 表示禁用，默认为 100
 */

/**
 * LLM 服务注册表：加载和管理多个大模型服务配置
 */
export class LlmServiceRegistry {
  /**
   * @param {{configDir?: string, logger?: object}} options
   */
  constructor(options = {}) {
    // 主配置文件在项目目录下
    this.projectConfigDir = options.configDir ?? 'config';
    // 本地配置文件在用户目录下（避免提交到 Git）
    this.userConfigDir = path.join(os.homedir(), '.agent-society');
    this.log = options.logger ?? createNoopModuleLogger();
    /** @type {Map<string, LlmServiceConfig>} */
    this._services = new Map();
    this._loaded = false;
  }

  /**
   * 加载服务配置（合并基础配置和用户配置）
   * @returns {Promise<{loaded: boolean, services: LlmServiceConfig[], errors: string[]}>}
   */
  async load() {
    const errors = [];

    try {
      // 加载基础配置（项目目录）
      const baseConfigPath = path.join(this.projectConfigDir, 'llmservices_template.json');
      let baseServices = [];

      if (existsSync(baseConfigPath)) {
        try {
          const baseContent = await readFile(baseConfigPath, 'utf-8');
          const baseConfig = JSON.parse(baseContent);
          baseServices = baseConfig.services || [];
        } catch (err) {
          void this.log.warn('基础配置文件解析失败，将忽略', {
            path: baseConfigPath,
            error: err.message,
          });
        }
      }

      // 加载用户配置（用户目录）
      const userConfigPath = path.join(this.userConfigDir, 'llm_services.json');
      let userServices = [];

      if (existsSync(userConfigPath)) {
        try {
          const userContent = await readFile(userConfigPath, 'utf-8');
          const userConfig = JSON.parse(userContent);
          userServices = userConfig.services || [];
          void this.log.info('加载用户配置', { path: userConfigPath });
        } catch (err) {
          void this.log.warn('用户配置文件解析失败，将忽略', {
            path: userConfigPath,
            error: err.message,
          });
        }
      } else {
        void this.log.info('未找到用户配置文件', { path: userConfigPath });
      }

      // Settings API 通过 Config 写入项目级 llmservices.local.json。
      // 注册表必须读取同一来源，否则 UI/API 显示已保存但运行时仍使用旧配置。
      const localConfigPath = path.join(this.projectConfigDir, 'llmservices.local.json');
      const projectConfigPath = path.join(this.projectConfigDir, 'llmservices.json');
      const managedConfigPath = existsSync(localConfigPath)
        ? localConfigPath
        : existsSync(projectConfigPath)
          ? projectConfigPath
          : null;
      let managedServices = [];

      if (managedConfigPath) {
        try {
          const managedContent = await readFile(managedConfigPath, 'utf-8');
          const managedConfig = JSON.parse(managedContent);
          managedServices = managedConfig.services || [];
          void this.log.info('加载项目模型服务配置', { path: managedConfigPath });
        } catch (err) {
          void this.log.warn('项目模型服务配置解析失败，将忽略', {
            path: managedConfigPath,
            error: err.message,
          });
        }
      }

      // 合并配置：模板 < 旧版用户目录配置 < 当前 Settings API 管理的项目配置。
      const servicesMap = new Map();
      for (const service of baseServices) {
        servicesMap.set(service.id, { ...service, weight: service.weight ?? 100 });
      }
      for (const userService of userServices) {
        const baseService = servicesMap.get(userService.id);
        if (baseService) {
          // 合并：用户配置覆盖基础配置的特定字段
          servicesMap.set(userService.id, {
            ...baseService,
            ...userService,
            weight: userService.weight !== undefined ? userService.weight : baseService.weight,
          });
        } else {
          // 如果基础配置中没有这个服务，直接使用用户配置
          servicesMap.set(userService.id, {
            ...userService,
            weight: userService.weight ?? 100,
          });
        }
      }
      for (const managedService of managedServices) {
        const previousService = servicesMap.get(managedService.id);
        servicesMap.set(managedService.id, {
          ...previousService,
          ...managedService,
          weight:
            managedService.weight !== undefined
              ? managedService.weight
              : (previousService?.weight ?? 100),
        });
      }

      // 验证并注册服务
      this._services.clear();
      for (const [id, service] of servicesMap) {
        const validation = validateServiceConfig(service);

        if (validation.valid) {
          // 验证并标准化 capabilities
          const capValidation = validateCapabilities(service.capabilities);

          // 如果 capabilities 有警告，记录日志
          if (validation.capabilitiesWarnings && validation.capabilitiesWarnings.length > 0) {
            void this.log.warn('服务capabilities配置有问题，使用默认值', {
              serviceId: service.id,
              warnings: validation.capabilitiesWarnings,
            });
          }

          // 标准化服务配置
          const normalizedService = {
            id: service.id,
            name: service.name,
            baseURL:
              normalizeTransport(service.transport) === 'openai-compatible' ? service.baseURL : '',
            model: service.model,
            apiKey:
              normalizeTransport(service.transport) === 'openai-compatible' ? service.apiKey : '',
            groupId: service.groupId, // MiniMaxi API 需要 groupId
            capabilityTags: service.capabilityTags,
            capabilities: capValidation.normalized,
            description: service.description,
            weight: service.weight ?? 100,
            maxConcurrentRequests: service.maxConcurrentRequests,
            maxTokens: service.maxTokens,
            maxGenerationsPerHour: service.maxGenerationsPerHour,
            transport: normalizeTransport(service.transport),
            executable: service.executable,
            args: Array.isArray(service.args) ? service.args : undefined,
            profile: service.profile,
            sandbox: service.sandbox,
            approvalPolicy: service.approvalPolicy,
            reasoningEffort: service.reasoningEffort,
            fallbackServiceId: service.fallbackServiceId,
            cliVersion: service.cliVersion,
            authenticated:
              typeof service.authenticated === 'boolean' ? service.authenticated : undefined,
          };
          this._services.set(id, normalizedService);
        } else {
          void this.log.warn('跳过无效的服务配置条目', {
            serviceId: id,
            errors: validation.errors,
          });
          errors.push(`服务 ${id}: ${validation.errors.join(', ')}`);
        }
      }

      this._loaded = true;
      void this.log.info('LLM服务配置加载完成', {
        total: this._services.size,
        available: this.getServices().length,
      });

      return {
        loaded: true,
        services: Array.from(this._services.values()),
        errors,
      };
    } catch (err) {
      void this.log.error('LLM服务配置加载失败', {
        error: err.message,
      });
      this._services.clear();
      this._loaded = true;
      return { loaded: false, services: [], errors: [err.message] };
    }
  }

  /**
   * 重新加载服务配置（热加载）
   * 原子操作：先加载新配置，验证通过后再替换旧配置
   * @returns {Promise<{ok: boolean, reloaded: boolean, error?: string, changes: {added: string[], removed: string[], modified: string[]}>}
   */
  async reloadServices() {
    try {
      void this.log.info('开始重新加载 LLM 服务配置');

      // 1. 加载并验证新配置（不修改当前状态）
      const loadResult = await this._loadAndValidateNewConfig();
      if (!loadResult.ok) {
        return {
          ok: false,
          reloaded: false,
          error: loadResult.error,
        };
      }

      // 2. 计算变化
      const changes = this._calculateChanges(loadResult.services);

      // 3. 原子替换服务配置
      this._services.clear();
      for (const [id, service] of loadResult.servicesMap) {
        this._services.set(id, service);
      }

      void this.log.info('LLM 服务配置已重新加载', {
        changes,
        total: this._services.size,
        available: this.getServices().length,
      });

      return {
        ok: true,
        reloaded: true,
        changes,
      };
    } catch (error) {
      const message =
        error && typeof error === 'object' && 'message' in error ? error.message : String(error);
      void this.log.error('重新加载 LLM 服务配置失败', { error: message });
      return {
        ok: false,
        reloaded: false,
        error: message,
      };
    }
  }

  /**
   * 加载并验证新配置（不修改当前状态）
   * @private
   * @returns {Promise<{ok: boolean, servicesMap?: Map, services?: Array, error?: string}>}
   */
  async _loadAndValidateNewConfig() {
    const errors = [];

    try {
      // 加载基础配置
      const baseConfigPath = path.join(this.projectConfigDir, 'llmservices_template.json');
      let baseServices = [];

      if (existsSync(baseConfigPath)) {
        try {
          const baseContent = await readFile(baseConfigPath, 'utf-8');
          const baseConfig = JSON.parse(baseContent);
          baseServices = baseConfig.services || [];
        } catch (err) {
          void this.log.warn('基础配置文件解析失败，将忽略', {
            path: baseConfigPath,
            error: err?.message,
          });
        }
      }

      // 加载用户配置
      const userConfigPath = path.join(this.userConfigDir, 'llm_services.json');
      let userServices = [];

      if (existsSync(userConfigPath)) {
        try {
          const userContent = await readFile(userConfigPath, 'utf-8');
          const userConfig = JSON.parse(userContent);
          userServices = userConfig.services || [];
        } catch (err) {
          void this.log.warn('用户配置文件解析失败，将忽略', {
            path: userConfigPath,
            error: err?.message,
          });
        }
      }

      const localConfigPath = path.join(this.projectConfigDir, 'llmservices.local.json');
      const projectConfigPath = path.join(this.projectConfigDir, 'llmservices.json');
      const managedConfigPath = existsSync(localConfigPath)
        ? localConfigPath
        : existsSync(projectConfigPath)
          ? projectConfigPath
          : null;
      let managedServices = [];
      if (managedConfigPath) {
        try {
          const managedContent = await readFile(managedConfigPath, 'utf-8');
          const managedConfig = JSON.parse(managedContent);
          managedServices = managedConfig.services || [];
        } catch (err) {
          void this.log.warn('项目模型服务配置解析失败，将忽略', {
            path: managedConfigPath,
            error: err?.message,
          });
        }
      }

      // 合并配置
      const servicesMap = new Map();
      for (const service of baseServices) {
        servicesMap.set(service.id, { ...service, weight: service.weight ?? 100 });
      }
      for (const userService of userServices) {
        const baseService = servicesMap.get(userService.id);
        if (baseService) {
          servicesMap.set(userService.id, {
            ...baseService,
            ...userService,
            weight: userService.weight !== undefined ? userService.weight : baseService.weight,
          });
        } else {
          servicesMap.set(userService.id, {
            ...userService,
            weight: userService.weight ?? 100,
          });
        }
      }
      for (const managedService of managedServices) {
        const previousService = servicesMap.get(managedService.id);
        servicesMap.set(managedService.id, {
          ...previousService,
          ...managedService,
          weight:
            managedService.weight !== undefined
              ? managedService.weight
              : (previousService?.weight ?? 100),
        });
      }

      // 验证所有服务
      for (const [id, service] of servicesMap) {
        const validation = validateServiceConfig(service);
        if (!validation.valid) {
          errors.push(`服务 ${id}: ${validation.errors.join(', ')}`);
        }
      }

      if (errors.length > 0) {
        return {
          ok: false,
          error: `配置验证失败: ${errors.join('; ')}`,
        };
      }

      // 标准化服务（包含 capabilities 验证等逻辑）
      const normalizedServicesMap = new Map();
      for (const [id, service] of servicesMap) {
        const capValidation = validateCapabilities(service.capabilities);
        const transport = normalizeTransport(service.transport);
        const normalizedService = {
          id: service.id,
          name: service.name,
          baseURL: transport === 'openai-compatible' ? service.baseURL : '',
          model: service.model,
          apiKey: transport === 'openai-compatible' ? service.apiKey : '',
          groupId: service.groupId,
          capabilityTags: service.capabilityTags || [],
          capabilities: capValidation.normalized,
          description: service.description || '',
          weight: service.weight ?? 100,
          maxConcurrentRequests: service.maxConcurrentRequests,
          maxTokens: service.maxTokens,
          maxGenerationsPerHour: service.maxGenerationsPerHour,
          transport,
          executable: service.executable,
          args: Array.isArray(service.args) ? service.args : undefined,
          profile: service.profile,
          sandbox: service.sandbox,
          approvalPolicy: service.approvalPolicy,
          reasoningEffort: service.reasoningEffort,
          fallbackServiceId: service.fallbackServiceId,
          cliVersion: service.cliVersion,
          authenticated:
            typeof service.authenticated === 'boolean' ? service.authenticated : undefined,
        };
        normalizedServicesMap.set(id, normalizedService);
      }

      return {
        ok: true,
        servicesMap: normalizedServicesMap,
        services: Array.from(normalizedServicesMap.values()),
      };
    } catch (error) {
      return {
        ok: false,
        error: `加载配置失败: ${error.message}`,
      };
    }
  }

  /**
   * 计算配置变化
   * @private
   * @param {Array} newServices - 新服务列表
   * @returns {{added: string[], removed: string[], modified: string[]}}
   */
  _calculateChanges(newServices) {
    const oldServices = Array.from(this._services.values());
    const newServiceIds = new Set(newServices.map((s) => s.id));
    const oldServiceIds = new Set(oldServices.map((s) => s.id));

    const added = [];
    const removed = [];
    const modified = [];

    // 检查新增和修改的服务
    for (const newService of newServices) {
      if (!oldServiceIds.has(newService.id)) {
        added.push(newService.id);
      } else {
        const oldService = oldServices.find((s) => s.id === newService.id);
        if (this._isServiceModified(oldService, newService)) {
          modified.push(newService.id);
        }
      }
    }

    // 检查删除的服务
    for (const oldService of oldServices) {
      if (!newServiceIds.has(oldService.id)) {
        removed.push(oldService.id);
      }
    }

    return { added, removed, modified };
  }

  /**
   * 判断服务是否被修改
   * @private
   * @param {Object} oldService
   * @param {Object} newService
   * @returns {boolean}
   */
  _isServiceModified(oldService, newService) {
    // 比较关键字段
    return (
      oldService.baseURL !== newService.baseURL ||
      oldService.model !== newService.model ||
      oldService.apiKey !== newService.apiKey ||
      normalizeTransport(oldService.transport) !== normalizeTransport(newService.transport) ||
      oldService.executable !== newService.executable ||
      JSON.stringify(oldService.args || []) !== JSON.stringify(newService.args || []) ||
      oldService.weight !== newService.weight ||
      JSON.stringify(oldService.capabilityTags || []) !==
        JSON.stringify(newService.capabilityTags || [])
    );
  }

  /**
   * 获取所有可用服务（仅返回 weight > 0 的服务）
   * @param {Object} [options] - 选项
   * @param {boolean} [options.includeDisabled=false] - 是否包含已禁用的服务（weight=0）
   * @returns {LlmServiceConfig[]}
   */
  getServices(options = {}) {
    const { includeDisabled = false } = options;

    if (includeDisabled) {
      return Array.from(this._services.values());
    }

    // 只返回启用的服务（weight > 0）
    return Array.from(this._services.values())
      .filter((service) => service.weight > 0)
      .sort((a, b) => b.weight - a.weight); // 按权重降序排序
  }

  /**
   * 根据 ID 获取服务（仅返回启用的服务）
   * @param {string} serviceId
   * @param {Object} [options] - 选项
   * @param {boolean} [options.includeDisabled=false] - 是否包含已禁用的服务（weight=0）
   * @returns {LlmServiceConfig | null}
   */
  getServiceById(serviceId, options = {}) {
    const { includeDisabled = false } = options;
    const service = this._services.get(serviceId);

    if (!service) {
      return null;
    }

    // 如果不包含已禁用服务，且服务被禁用（weight=0），则返回 null
    if (!includeDisabled && service.weight === 0) {
      return null;
    }

    return service;
  }

  /**
   * 检查是否有可用服务（仅计算启用的服务）
   * @returns {boolean}
   */
  hasServices() {
    return this.getServices().length > 0;
  }

  /**
   * 根据权重随机选择一个可用服务
   * 权重越高，被选中的概率越大
   * @returns {LlmServiceConfig|null}
   */
  selectServiceByWeight() {
    const services = this.getServices();
    if (services.length === 0) {
      return null;
    }
    if (services.length === 1) {
      return services[0];
    }

    // 计算总权重
    const totalWeight = services.reduce((sum, s) => sum + (s.weight || 100), 0);

    // 生成随机数
    let random = Math.random() * totalWeight;

    // 按权重选择服务
    for (const service of services) {
      random -= service.weight || 100;
      if (random <= 0) {
        return service;
      }
    }

    // 兜底：返回最后一个服务
    return services[services.length - 1];
  }

  /**
   * 获取服务数量(仅计算启用的服务)
   * @returns {number}
   */
  getServiceCount() {
    return this.getServices().length;
  }

  /**
   * 根据能力标签查询服务
   * @param {string} tag - 能力标签
   * @returns {LlmServiceConfig[]}
   */
  getServicesByCapabilityTag(tag) {
    const result = [];
    for (const service of this._services.values()) {
      if (service.capabilityTags.includes(tag)) {
        result.push(service);
      }
    }
    return result;
  }

  /**
   * 检查是否已加载
   * @returns {boolean}
   */
  isLoaded() {
    return this._loaded;
  }

  /**
   * 检查服务是否支持指定能力
   * @param {string} serviceId - 服务ID
   * @param {string} capabilityType - 能力类型
   * @param {'input' | 'output' | 'both'} [direction='input'] - 方向
   * @returns {boolean}
   */
  hasCapability(serviceId, capabilityType, direction = 'input') {
    const service = this._services.get(serviceId);
    if (!service?.capabilities) {
      return false;
    }

    const caps = service.capabilities;

    if (direction === 'both') {
      const hasInput = Array.isArray(caps.input) && caps.input.includes(capabilityType);
      const hasOutput = Array.isArray(caps.output) && caps.output.includes(capabilityType);
      return hasInput && hasOutput;
    }
    if (direction === 'output') {
      return Array.isArray(caps.output) && caps.output.includes(capabilityType);
    }
    // 默认检查 input
    return Array.isArray(caps.input) && caps.input.includes(capabilityType);
  }

  /**
   * 获取服务的所有能力
   * @param {string} serviceId - 服务ID
   * @returns {ModelCapabilities | null}
   */
  getCapabilities(serviceId) {
    const service = this._services.get(serviceId);
    if (!service) {
      return null;
    }
    return service.capabilities ?? null;
  }

  /**
   * 根据能力类型查询支持的服务
   * @param {string} capabilityType - 能力类型
   * @param {'input' | 'output' | 'both'} [direction='input'] - 方向
   * @returns {LlmServiceConfig[]}
   */
  getServicesByCapability(capabilityType, direction = 'input') {
    const result = [];
    for (const service of this._services.values()) {
      if (this.hasCapability(service.id, capabilityType, direction)) {
        result.push(service);
      }
    }
    return result;
  }
}

// 导出验证函数供测试使用
export { validateCapabilities, DEFAULT_CAPABILITIES };
