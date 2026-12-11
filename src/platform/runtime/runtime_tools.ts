// @ts-nocheck
/* global setInterval, clearInterval */
/**
 * Runtime 工具管理模块
 *
 * 本模块负责管理 Runtime 的工具相关功能，包括：
 * - 工具定义管理
 * - 工具执行
 * - 工具组管理
 * - 工具权限检查
 *
 * 【设计目标】
 * 将 Runtime 类中的工具管理职责提取到独立模块，降低 Runtime 类的复杂度。
 *
 * 【主要功能】
 * 1. 注册内置工具组
 * 2. 获取工具定义（全局和按智能体）
 * 3. 检查工具权限
 * 4. 执行工具调用
 *
 * 【与其他模块的关系】
 * - 使用 ToolGroupManager 管理工具组
 * - 使用 ModuleLoader 加载模块工具
 * - 使用 ToolExecutor 执行工具调用
 * - 被 Runtime 调用提供工具管理功能
 *
 * @module runtime/runtime_tools
 */

import path from 'node:path';
import fs from 'node:fs';
import { BASE_AGENT_TOOLS, resolveToolGroupsForRole } from '../core/role_types.js';

/**
 * 简单的 LRU (Least Recently Used) 缓存实现
 * 用于缓存工具权限检查结果，避免重复的文件 I/O 操作
 *
 * @template K
 * @template V
 */
class LRUCache {
  /**
   * 创建 LRU 缓存实例
   *
   * @param {number} maxSize - 最大缓存条目数
   * @param {number} ttl - 缓存条目的生存时间（毫秒），默认 60000ms (60秒)
   */
  constructor(maxSize = 100, ttl = 60000) {
    /** @type {number} 最大缓存条目数 */
    this.maxSize = maxSize;

    /** @type {number} 缓存条目的生存时间（毫秒） */
    this.ttl = ttl;

    /** @type {Map<K, {value: V, expires: number}>} 缓存存储 */
    this.cache = new Map();

    /** @type {number} 缓存命中次数（用于统计） */
    this.hits = 0;

    /** @type {number} 缓存未命中次数（用于统计） */
    this.misses = 0;
  }

  /**
   * 获取缓存值
   *
   * @param {K} key - 缓存键
   * @returns {V|undefined} 缓存值，如果不存在或已过期则返回 undefined
   */
  get(key) {
    const entry = this.cache.get(key);

    // 缓存未命中
    if (!entry) {
      this.misses++;
      return undefined;
    }

    // 检查是否过期
    const now = Date.now();
    if (now > entry.expires) {
      // 已过期，删除缓存
      this.cache.delete(key);
      this.misses++;
      return undefined;
    }

    // 缓存命中，更新访问时间（移到末尾，表示最近使用）
    this.cache.delete(key);
    this.cache.set(key, entry);
    this.hits++;

    return entry.value;
  }

  /**
   * 设置缓存值
   *
   * @param {K} key - 缓存键
   * @param {V} value - 缓存值
   * @returns {void}
   */
  set(key, value) {
    // 如果缓存已满，删除最旧的条目（Map 的第一个条目）
    if (this.cache.size >= this.maxSize && !this.cache.has(key)) {
      const oldestKey = this.cache.keys().next().value;
      this.cache.delete(oldestKey);
    }

    // 设置缓存值，包含过期时间
    this.cache.set(key, {
      value,
      expires: Date.now() + this.ttl
    });
  }

  /**
   * 清除缓存
   *
   * @returns {void}
   */
  clear() {
    this.cache.clear();
    this.hits = 0;
    this.misses = 0;
  }

  /**
   * 获取缓存大小
   *
   * @returns {number} 当前缓存条目数
   */
  get size() {
    return this.cache.size;
  }

  /**
   * 获取缓存命中率
   *
   * @returns {number} 命中率（0-1）
   */
  get hitRate() {
    const total = this.hits + this.misses;
    return total > 0 ? this.hits / total : 0;
  }

  /**
   * 清理过期的缓存条目
   *
   * @returns {number} 清理的条目数
   */
  cleanupExpired() {
    const now = Date.now();
    let cleaned = 0;

    for (const [key, entry] of this.cache.entries()) {
      if (now > entry.expires) {
        this.cache.delete(key);
        cleaned++;
      }
    }

    return cleaned;
  }
}

/**
 * Runtime 工具管理类
 *
 * 封装 Runtime 的工具管理功能。
 */
export class RuntimeTools {
  /**
   * 创建工具管理实例
   *
   * @param {object} runtime - Runtime 实例引用
   */
  constructor(runtime) {
    /** @type {object} Runtime 实例引用 */
    this.runtime = runtime;

    /**
     * 工具权限检查缓存（性能优化）
     * 避免每次工具调用都进行文件 I/O 和权限检查
     * @type {LRUCache}
     * @private
     */
    this._permissionCache = new LRUCache(
      200,  // 最多缓存 200 个权限检查结果
      60000 // 缓存 60 秒
    );

    /**
     * 定时清理过期缓存的定时器
     * @type {NodeJS.Timeout|null}
     * @private
     */
    this._cacheCleanupTimer = null;

    // 启动定时清理缓存（每 30 秒清理一次过期条目）
    this._startCacheCleanup();
  }

  /**
   * 启动定时清理缓存
   *
   * @private
   * @returns {void}
   */
  _startCacheCleanup() {
    // 每 30 秒清理一次过期的缓存条目
    this._cacheCleanupTimer = setInterval(() => {
      const cleaned = this._permissionCache.cleanupExpired();
      if (cleaned > 0) {
        void this.runtime.log?.debug?.('清理过期的权限检查缓存', {
          cleanedCount: cleaned,
          remainingSize: this._permissionCache.size,
          hitRate: `${(this._permissionCache.hitRate * 100).toFixed(1)  }%`
        });
      }
    }, 30000);
  }

  /**
   * 停止定时清理缓存
   *
   * @returns {void}
   */
  _stopCacheCleanup() {
    if (this._cacheCleanupTimer) {
      clearInterval(this._cacheCleanupTimer);
      this._cacheCleanupTimer = null;
    }
  }

  /**
   * 生成权限检查的缓存键
   *
   * @param {string} agentId - 智能体ID
   * @param {string} toolName - 工具名称
   * @returns {string} 缓存键
   * @private
   */
  _getPermissionCacheKey(agentId, toolName) {
    return `${agentId}:${toolName}`;
  }

  /**
   * 注册内置工具组的实际工具定义。
   * 在 Runtime.init() 中调用，用实际的工具定义替换 ToolGroupManager 中的占位符。
   *
   * 【实现说明】
   * 1. 获取所有内置工具定义
   * 2. 按工具名映射到工具组
   * 3. 更新 ToolGroupManager 中的工具定义
   *
   * @returns {void}
   */
  registerBuiltinToolGroups() {
    const runtime = this.runtime;

    // 获取所有内置工具定义
    const allTools = this.getToolDefinitions();

    // 工具名到工具组的映射
    const toolGroupMapping = {
      find_role_by_name: 'org_management',
      create_role: 'org_management',
      spawn_agent_with_task: 'org_management',
      terminate_agent: 'org_management',
      send_message: 'org_management',
      // 定时任务工具（仅 root 可用）
      schedule_task: 'org_management',
      list_scheduled_tasks: 'org_management',
      cancel_scheduled_task: 'org_management',
      toggle_scheduled_task: 'org_management',
      scheduleDelayedTask: 'org_management',
      get_task_executions: 'org_management',
      // 其他工具
      put_artifact: 'artifact',
      get_artifact: 'artifact',
      show_artifacts: 'artifact',
      read_file: 'workspace',
      write_file: 'workspace',
      list_files: 'workspace',
      get_workspace_info: 'workspace',
      run_command: 'command',
      run_javascript: 'command',
      http_request: 'network',
      compress_context: 'context',
      get_context_status: 'context',
      get_conversation_history: 'context',
      get_conversation_stats: 'context',
      read_agent_history: 'context',
      list_available_conversations: 'context',
      console_print: 'console',
      // 多模态工具
      generate_image: 'multimodal',
      image_to_image: 'multimodal',
      understand_image: 'multimodal',
      generate_video: 'multimodal',
      image_to_video: 'multimodal',
      understand_video: 'multimodal',
      text_to_speech: 'multimodal'
    };

    // 按工具组分类
    const toolsByGroup = {
      org_management: [],
      artifact: [],
      workspace: [],
      command: [],
      network: [],
      context: [],
      console: [],
      multimodal: []
    };

    // 分类工具定义（去重）
    const seenTools = new Set();
    for (const tool of allTools) {
      const toolName = tool?.function?.name;
      if (!toolName || seenTools.has(toolName)) {continue;}

      const groupId = toolGroupMapping[toolName];
      if (groupId && toolsByGroup[groupId]) {
        toolsByGroup[groupId].push(tool);
        seenTools.add(toolName);
      }
    }

    // 更新每个内置工具组的工具定义
    for (const [groupId, tools] of Object.entries(toolsByGroup)) {
      if (tools.length > 0) {
        runtime.toolGroupManager.updateGroupTools(groupId, tools);
      }
    }

    void runtime.log?.debug?.('内置工具组工具定义已更新', {
      groups: Object.keys(toolsByGroup),
      toolCounts: Object.fromEntries(
        Object.entries(toolsByGroup).map(([k, v]) => [k, v.length])
      )
    });
  }

  /**
   * 获取指定智能体可用的工具定义。
   * 根据智能体角色配置的工具组返回相应的工具定义。
   *
   * 【权限规则】
   * - root 角色：只有 org_management 工具组
   * - 其他角色：根据角色配置的 toolGroups 返回工具
   * - 未配置 toolGroups：根据 roleType 返回默认工具组
   * - 模块工具：对所有非 root 角色可用
   *
   * @param {string} agentId - 智能体ID
   * @returns {any[]} 工具定义列表
   */
  getToolDefinitionsForAgent(agentId) {
    const runtime = this.runtime;

    // root 角色硬编码只有 org_management
    if (agentId === 'root') {
      return runtime.toolGroupManager.getToolDefinitions(['org_management']);
    }

    // 获取智能体元数据
    const meta = runtime._agentMetaById.get(agentId);
    if (!meta) {
      // 智能体不存在，返回所有工具（向后兼容）
      return this.getToolDefinitions();
    }

    // 获取角色信息
    const role = runtime.org.getRole(meta.roleId);
    if (!role) {
      // 角色不存在，返回所有工具（向后兼容）
      return this.getToolDefinitions();
    }

    // 获取角色配置的工具组，未配置则按 roleType 使用默认工具组
    const toolGroups = resolveToolGroupsForRole(role);
    const builtinTools = runtime.toolGroupManager.getToolDefinitions(toolGroups);

    // 注意：模块工具已经通过工具组管理器注册并包含在 builtinTools 中
    // 不需要再次添加 moduleLoader.getToolDefinitions()
    return this._withBaseAgentTools(builtinTools);
  }

  /**
   * 补齐所有非 root 智能体始终可用的基础工具（如 send_message）。
   * 角色 toolGroups 只决定扩展能力，不能剥夺子智能体向上级汇报的能力。
   *
   * @param {any[]} toolDefs - 按工具组解析出的工具定义
   * @returns {any[]} 含基础工具的工具定义列表
   * @private
   */
  _withBaseAgentTools(toolDefs) {
    const present = new Set(toolDefs.map((def) => def?.function?.name));
    const missing = BASE_AGENT_TOOLS.filter((name) => !present.has(name));
    if (missing.length === 0) {
      return toolDefs;
    }
    const baseDefs = this.getToolDefinitions().filter((def) => missing.includes(def?.function?.name));
    return [...toolDefs, ...baseDefs];
  }

  /**
   * 检查工具是否对指定智能体可用。
   *
   * 使用 LRU 缓存优化性能，避免每次工具调用都进行文件 I/O 和权限检查。
   * 缓存基于 (agentId, toolName) 键，有效期 60 秒。
   *
   * 【权限规则】
   * - 模块工具：对所有非 root 角色可用
   * - root 角色：只能使用 org_management 工具组
   * - 其他角色：根据角色配置的 toolGroups 检查
   *
   * @param {string} agentId - 智能体ID
   * @param {string} toolName - 工具名称
   * @returns {Promise<boolean>} 是否可用
   */
  async isToolAvailableForAgent(agentId, toolName) {
    const runtime = this.runtime;

    // 生成缓存键
    const cacheKey = this._getPermissionCacheKey(agentId, toolName);

    // 检查缓存
    const cachedResult = this._permissionCache.get(cacheKey);
    if (cachedResult !== undefined) {
      void runtime.log?.debug?.('权限检查缓存命中', {
        agentId,
        toolName,
        isAvailable: cachedResult
      });
      return cachedResult;
    }

    // 缓存未命中，执行完整的权限检查
    const isAvailable = await this._checkToolPermission(agentId, toolName);

    // 缓存结果
    this._permissionCache.set(cacheKey, isAvailable);

    void runtime.log?.debug?.('权限检查完成', {
      agentId,
      toolName,
      isAvailable,
      cacheSize: this._permissionCache.size,
      hitRate: `${(this._permissionCache.hitRate * 100).toFixed(1)  }%`
    });

    return isAvailable;
  }

  /**
   * 执行完整的工具权限检查（不使用缓存）
   *
   * @param {string} agentId - 智能体ID
   * @param {string} toolName - 工具名称
   * @returns {Promise<boolean>} 是否可用
   * @private
   */
  async _checkToolPermission(agentId, toolName) {
    const runtime = this.runtime;

    // 检查工具是否被禁用（root 角色不受限制）
    if (agentId !== 'root') {
      const disabledToolsConfigPath = path.join(process.cwd(), 'config', 'disabled_tools.local.json');
      try {
        if (fs.existsSync(disabledToolsConfigPath)) {
          const content = await fs.promises.readFile(disabledToolsConfigPath, 'utf-8');
          const disabledTools = JSON.parse(content);
          if (disabledTools.tools?.includes(toolName)) {
            return false;
          }
        }
      } catch (error) {
        // 配置文件读取失败，忽略禁用限制（安全优先）
        console.warn(`读取禁用工具配置失败: ${error.message}`);
      }
    }

    // 检查是否是模块工具
    if (runtime.moduleLoader.hasToolName(toolName)) {
      // 检查模块工具是否可用（根据服务配置）
      const moduleName = runtime.moduleLoader._toolNameToModule.get(toolName);
      const moduleInstance = runtime.moduleLoader._modules.get(moduleName);

      // 如果模块提供了 isToolAvailable 方法，使用它来检查
      if (moduleInstance && typeof moduleInstance.isToolAvailable === 'function') {
        const isAvailable = moduleInstance.isToolAvailable(runtime, toolName);
        if (!isAvailable) {
          // 工具不可用（可能是没有配置 API Key 或 enabled=false）
          return false;
        }
      }

      // 模块工具对所有非 root 角色可用
      return agentId !== 'root';
    }

    // root 角色硬编码只有 org_management
    if (agentId === 'root') {
      return runtime.toolGroupManager.isToolInGroups(toolName, ['org_management']);
    }

    // 基础工具对所有非 root 智能体可用，不受角色 toolGroups 限制
    if (BASE_AGENT_TOOLS.includes(toolName)) {
      return true;
    }

    // 获取智能体元数据
    const meta = runtime._agentMetaById.get(agentId);
    if (!meta) {
      // 智能体不存在，允许所有工具（向后兼容）
      return true;
    }

    // 获取角色信息
    const role = runtime.org.getRole(meta.roleId);
    if (!role) {
      // 角色不存在，允许所有工具（向后兼容）
      return true;
    }

    // 获取角色配置的工具组，未配置则按 roleType 使用默认工具组
    const toolGroups = resolveToolGroupsForRole(role);
    return runtime.toolGroupManager.isToolInGroups(toolName, toolGroups);
  }

  /**
   * 生成工具组可选值的描述文本。
   * 从 toolGroupManager 动态获取所有已注册的工具组。
   *
   * 【用途】
   * 用于 create_role 工具的 toolGroups 参数描述，让 LLM 知道可用的工具组。
   *
   * @returns {string} 工具组描述文本
   */
  generateToolGroupsDescription() {
    const runtime = this.runtime;
    const groups = runtime.toolGroupManager.listGroups();

    if (groups.length === 0) {
      return '工具组标识符列表，限制该角色可用的工具函数。不指定则按 roleType 使用默认工具组。';
    }

    const groupDescriptions = groups
      .map(g => `${g.id}（${g.description}）`)
      .join('、');

    return `工具组标识符列表，限制该角色可用的工具函数。可选值：${groupDescriptions}。不指定则按 roleType 使用默认工具组。`;
  }

  /**
   * 返回可供 LLM 工具调用的工具定义（OpenAI tools schema）。
   *
   * 【实现说明】
   * 委托给 ToolExecutor 获取工具定义，这里只是提供一个统一的入口。
   *
   * @returns {any[]} 工具定义数组
   */
  getToolDefinitions() {
    const runtime = this.runtime;
    // 使用增强版工具定义（从配置文件加载详细描述）
    return runtime._toolExecutor.getToolDefinitionsEnriched();
  }

  /**
   * 执行一次工具调用并返回可序列化结果。
   *
   * 【实现说明】
   * 委托给 ToolExecutor 执行工具调用，这里只是提供一个统一的入口并处理错误。
   *
   * @param {any} ctx - 智能体上下文
   * @param {string} toolName - 工具名称
   * @param {any} args - 工具参数
   * @returns {Promise<any>} 执行结果
   */
  async executeToolCall(ctx, toolName, args) {
    const runtime = this.runtime;

    try {
      void runtime.log?.debug?.('执行工具调用', {
        agentId: ctx.agent?.id ?? null,
        toolName,
        args: args ?? null
      });

      // 自动更新关联任务的活跃时间（工具执行时）
      const agentId = ctx.agent?.id ?? null;
      const taskId = runtime._getTaskIdForAgent?.(agentId);
      if (taskId && runtime.taskStateManager) {
        runtime.taskStateManager.touchTask(taskId);
      }

      // 委托给 ToolExecutor 处理所有工具调用
      return await runtime._toolExecutor.executeToolCall(ctx, toolName, args);
    } catch (err) {
      const message = err && typeof err.message === 'string' ? err.message : String(err ?? 'unknown error');
      void runtime.log?.error?.('工具调用执行失败', { toolName, message });
      return { error: 'tool_execution_failed', toolName, message };
    }
  }
}
