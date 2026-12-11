// @ts-nocheck
/**
 * 多模态服务注册表
 *
 * 负责管理和加载多模态服务（文生图、图生图、文生视频、图生视频、图片解读、视频解读）
 *
 * 【职责】
 * - 加载服务配置文件（multimodal_services.json 和 multimodal_services.local.json）
 * - 服务配置验证
 * - 按能力类型查询服务（文生图、图生图等）
 * - 检查服务是否可用（enabled + apiKey）
 */

import { readFile } from "node:fs/promises";
import path from "node:path";
import { existsSync } from "node:fs";
import { createNoopModuleLogger } from "../../utils/logger/logger.js";
import os from "node:os";

/**
 * 验证服务配置
 * @param {any} service
 * @returns {{valid: boolean, errors: string[]}}
 */
function validateServiceConfig(service) {
  const errors = [];

  if (!service || typeof service !== "object") {
    errors.push("服务配置必须是对象");
    return { valid: false, errors };
  }

  // 必填字段
  if (typeof service.id !== "string" || service.id.length === 0) {
    errors.push("服务ID必须是非空字符串");
  }
  if (typeof service.name !== "string" || service.name.length === 0) {
    errors.push("服务名称必须是非空字符串");
  }
  if (typeof service.provider !== "string" || !["bigmodel", "minimaxi"].includes(service.provider)) {
    errors.push("服务provider必须是 'bigmodel' 或 'minimaxi'");
  }
  if (typeof service.type !== "string" || service.type.length === 0) {
    errors.push("服务类型必须是非空字符串");
  }
  if (typeof service.apiKey !== "string") {
    errors.push("服务apiKey必须是字符串");
  }
  if (typeof service.baseURL !== "string" || service.baseURL.length === 0) {
    errors.push("服务baseURL必须是非空字符串");
  }
  if (typeof service.model !== "string" || service.model.length === 0) {
    errors.push("服务model必须是非空字符串");
  }
  if (!Array.isArray(service.capabilities)) {
    errors.push("服务capabilities必须是数组");
  }
  if (typeof service.weight !== "number" || service.weight < 0 || service.weight > 100) {
    errors.push("服务weight必须是0-100之间的数字");
  }

  return { valid: errors.length === 0, errors };
}

/**
 * 多模态服务注册表
 */
export class MultimodalServiceRegistry {
  /**
   * @param {{configDir?: string, logger?: object}} options
   */
  constructor(options = {}) {
    // 主配置文件在项目目录下
    this.projectConfigDir = options.configDir || "config";
    // 本地配置文件在用户目录下（避免提交到 Git）
    this.userConfigDir = path.join(os.homedir(), ".agent-society");
    this.log = options.logger || createNoopModuleLogger();

    /** @type {Map<string, object>} 服务ID -> 服务配置 */
    this._services = new Map();

    /** @type {Map<string, string[]>} 能力类型 -> 服务ID列表 */
    this._capabilityMap = new Map();

    /** @type {boolean} 是否已加载 */
    this._loaded = false;
  }

  /**
   * 加载服务配置
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async load() {
    if (this._loaded) {
      return { ok: true };
    }

    try {
      // 加载基础配置（项目目录）
      const baseConfigPath = path.join(this.projectConfigDir, "multimodal_services.json");
      const baseContent = await readFile(baseConfigPath, "utf-8");
      const baseConfig = JSON.parse(baseContent);

      // 加载本地覆盖配置（用户目录）
      const localConfigPath = path.join(this.userConfigDir, "multimodal_services.json");
      let localConfig = { services: [] };
      if (existsSync(localConfigPath)) {
        try {
          const localContent = await readFile(localConfigPath, "utf-8");
          localConfig = JSON.parse(localContent);
          void this.log?.info?.("加载用户本地配置", { path: localConfigPath });
        } catch (err) {
          void this.log?.warn?.("本地配置文件解析失败，将忽略", {
            path: localConfigPath,
            error: err.message
          });
        }
      } else {
        void this.log?.info?.("未找到本地配置文件", { path: localConfigPath });
      }

      // 合并配置（本地配置覆盖基础配置）
      const servicesMap = new Map();
      for (const service of baseConfig.services || []) {
        servicesMap.set(service.id, { ...service });
      }
      for (const localService of localConfig.services || []) {
        const baseService = servicesMap.get(localService.id);
        if (baseService) {
          // 合并：本地配置覆盖基础配置的特定字段
          servicesMap.set(localService.id, {
            ...baseService,
            ...localService
          });
        } else {
          // 如果基础配置中没有这个服务，直接使用本地配置
          servicesMap.set(localService.id, localService);
        }
      }

      // 验证并注册服务
      const errors = [];
      for (const [id, service] of servicesMap) {
        const validation = validateServiceConfig(service);
        if (!validation.valid) {
          errors.push(`服务 ${id}: ${validation.errors.join(", ")}`);
          continue;
        }
        this._services.set(id, service);

        // 构建能力映射
        for (const capability of service.capabilities) {
          if (!this._capabilityMap.has(capability)) {
            this._capabilityMap.set(capability, []);
          }
          this._capabilityMap.get(capability).push(id);
        }
      }

      this._loaded = true;

      if (errors.length > 0) {
        void this.log.warn("部分多模态服务配置无效，已跳过", { errors });
      }

      void this.log.info("多模态服务加载完成", {
        total: this._services.size,
        byCapabilities: Object.fromEntries(this._capabilityMap)
      });

      return { ok: true };
    } catch (err) {
      const message = err?.message ?? String(err);
      void this.log.error("多模态服务配置加载失败", { error: message });
      return { ok: false, error: message };
    }
  }

  /**
   * 获取所有服务
   * @returns {object[]}
   */
  getAllServices() {
    return Array.from(this._services.values());
  }

  /**
   * 获取指定服务
   * @param {string} serviceId
   * @returns {object|null}
   */
  getService(serviceId) {
    return this._services.get(serviceId) || null;
  }

  /**
   * 获取指定能力的所有可用服务
   * @param {string} capability - 能力类型（text_to_image, image_to_image 等）
   * @returns {object[]} 可用服务列表（weight>0 且有apiKey），按权重降序排序
   */
  getAvailableServicesByCapability(capability) {
    const serviceIds = this._capabilityMap.get(capability) || [];
    return serviceIds
      .map(id => this._services.get(id))
      .filter(service =>
        service &&
        service.weight > 0 &&
        service.apiKey &&
        service.apiKey.length > 0
      )
      .sort((a, b) => b.weight - a.weight); // 按权重降序排序
  }

  /**
   * 检查指定能力是否有可用服务
   * @param {string} capability
   * @returns {boolean}
   */
  hasAvailableService(capability) {
    const services = this.getAvailableServicesByCapability(capability);
    return services.length > 0;
  }

  /**
   * 获取第一个可用服务（便捷方法）
   * 返回权重最高的可用服务
   * @param {string} capability
   * @returns {object|null}
   */
  getFirstAvailableService(capability) {
    const services = this.getAvailableServicesByCapability(capability);
    return services.length > 0 ? services[0] : null;
  }

  /**
   * 根据权重随机选择一个可用服务
   * 权重越高，被选中的概率越大
   * @param {string} capability
   * @returns {object|null}
   */
  selectServiceByWeight(capability) {
    const services = this.getAvailableServicesByCapability(capability);
    if (services.length === 0) {
      return null;
    }
    if (services.length === 1) {
      return services[0];
    }

    // 计算总权重
    const totalWeight = services.reduce((sum, s) => sum + s.weight, 0);

    // 生成随机数
    let random = Math.random() * totalWeight;

    // 按权重选择服务
    for (const service of services) {
      random -= service.weight;
      if (random <= 0) {
        return service;
      }
    }

    // 兜底：返回最后一个服务
    return services[services.length - 1];
  }

  /**
   * 获取服务统计信息
   * @returns {object}
   */
  getStats() {
    const total = this._services.size;
    const withKey = Array.from(this._services.values()).filter(s => s.apiKey && s.apiKey.length > 0).length;
    const available = Array.from(this._services.values()).filter(s =>
      s.weight > 0 && s.apiKey && s.apiKey.length > 0
    ).length;

    const byCapability = {};
    for (const [capability, serviceIds] of this._capabilityMap) {
      const availableCount = serviceIds
        .map(id => this._services.get(id))
        .filter(s => s && s.weight > 0 && s.apiKey && s.apiKey.length > 0)
        .length;
      byCapability[capability] = {
        total: serviceIds.length,
        available: availableCount
      };
    }

    return {
      total,
      withKey,
      available,
      byCapability
    };
  }
}
