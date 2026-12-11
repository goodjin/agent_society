// @ts-nocheck
/**
 * 智能体归档服务
 *
 * 核心理念：
 * - 任务完成 → 立即归档（从内存移除，保存到磁盘）
 * - 用户需要时 → 重新加载到内存
 * - 不等待超时，节省资源
 */

import path from "node:path";
import { mkdir, writeFile, readFile, rm } from "node:fs/promises";

export class AgentArchiveService {
  /**
   * @param {{runtime: object, logger: object, config: object}} options
   */
  constructor(options) {
    this.runtime = options.runtime;
    this.logger = options.logger;
    this.config = options.config || {};

    // 归档存储目录
    this.archiveDir = path.join(this.runtime.config?.runtimeDir || "agent-society-data", "archives");
  }

  /**
   * 初始化归档服务
   * @returns {Promise<void>}
   */
  async initialize() {
    // 确保归档目录存在
    await mkdir(this.archiveDir, { recursive: true });
    this.logger?.info?.("智能体归档服务初始化完成", { archiveDir: this.archiveDir });
  }

  /**
   * 归档智能体
   * @param {string} agentId - 智能体ID
   * @returns {Promise<{ok: boolean, archivedAgentId?: string, error?: string}>}
   */
  async archiveAgent(agentId) {
    try {
      // 安全检查
      if (agentId === "root" || agentId === "user") {
        return { ok: false, error: "cannot_archive_root_or_user" };
      }

      // 获取智能体元数据
      const orgAgent = this.runtime.org.getAgent(agentId);
      if (!orgAgent) {
        return { ok: false, error: "agent_not_found" };
      }

      // 收集智能体完整状态
      const snapshot = await this._captureAgentSnapshot(agentId);

      // 保存到磁盘
      const archivePath = path.join(this.archiveDir, `${agentId}.json`);
      await writeFile(archivePath, JSON.stringify(snapshot, null, 2), "utf8");

      // 从内存中移除智能体（但不删除元数据）
      await this._unloadAgentFromMemory(agentId);

      this.logger?.info?.("智能体已归档", {
        agentId,
        archivePath,
        conversationLength: snapshot.conversation?.length || 0,
        hasTaskBrief: !!snapshot.taskBrief
      });

      return { ok: true, archivedAgentId: agentId };
    } catch (error) {
      this.logger?.error?.("归档智能体失败", {
        agentId,
        error: error.message
      });
      return { ok: false, error: error.message };
    }
  }

  /**
   * 恢复已归档的智能体
   * @param {string} agentId - 智能体ID
   * @returns {Promise<{ok: boolean, restoredAgentId?: string, error?: string}>}
   */
  async restoreAgent(agentId) {
    try {
      // 读取归档文件
      const archivePath = path.join(this.archiveDir, `${agentId}.json`);
      const archiveData = await readFile(archivePath, "utf8");
      const snapshot = JSON.parse(archiveData);

      // 检查智能体是否已存在
      const existingAgent = this.runtime.listAgentInstances().find(a => a.id === agentId);
      if (existingAgent) {
        return { ok: false, error: "agent_already_exists" };
      }

      // 恢复智能体到内存
      await this._loadAgentToMemory(snapshot);

      this.logger?.info?.("智能体已恢复", {
        agentId,
        conversationLength: snapshot.conversation?.length || 0
      });

      return { ok: true, restoredAgentId: agentId };
    } catch (error) {
      if (error.code === "ENOENT") {
        return { ok: false, error: "archive_not_found" };
      }
      this.logger?.error?.("恢复智能体失败", {
        agentId,
        error: error.message
      });
      return { ok: false, error: error.message };
    }
  }

  /**
   * 检查智能体是否已归档
   * @param {string} agentId - 智能体ID
   * @returns {Promise<boolean>}
   */
  async isArchived(agentId) {
    const archivePath = path.join(this.archiveDir, `${agentId}.json`);
    try {
      await readFile(archivePath, "utf8");
      return true;
    } catch {
      return false;
    }
  }

  /**
   * 删除归档文件
   * @param {string} agentId - 智能体ID
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async deleteArchive(agentId) {
    try {
      const archivePath = path.join(this.archiveDir, `${agentId}.json`);
      await rm(archivePath);

      this.logger?.info?.("归档文件已删除", { agentId });

      return { ok: true };
    } catch (error) {
      if (error.code === "ENOENT") {
        return { ok: true }; // 文件不存在也算成功
      }
      this.logger?.error?.("删除归档文件失败", {
        agentId,
        error: error.message
      });
      return { ok: false, error: error.message };
    }
  }

  /**
   * 列出所有归档的智能体
   * @returns {Promise<Array<{agentId: string, archivedAt: string}>>}
   */
  async listArchivedAgents() {
    // TODO: 实现列表功能
    // 需要遍历归档目录，读取所有归档文件
    return [];
  }

  /**
   * 捕获智能体完整状态快照
   * @private
   * @param {string} agentId
   * @returns {Promise<object>}
   */
  async _captureAgentSnapshot(agentId) {
    const runtime = this.runtime;

    // 获取对话历史
    const conversation = runtime._conversationManager?.getConversation(agentId) || [];

    // 获取任务委托书
    const taskBrief = runtime._agentTaskBriefs?.get(agentId);

    // 获取元数据
    const orgAgent = runtime.org.getAgent(agentId);
    const agentMeta = runtime._agentMetaById?.get(agentId);

    // 获取 token 使用统计
    const tokenUsage = runtime._conversationManager?.getTokenUsage(agentId);

    return {
      agentId,
      roleId: orgAgent?.roleId,
      roleName: agentMeta?.roleName,
      parentAgentId: orgAgent?.parentAgentId,
      taskId: orgAgent?.taskId,

      // 对话历史
      conversation: conversation.map(msg => ({
        role: msg.role,
        content: msg.content,
        timestamp: msg.timestamp
      })),

      // 任务上下文
      taskBrief: taskBrief ? {
        objective: taskBrief.objective,
        context: taskBrief.context,
        constraints: taskBrief.constraints
      } : null,

      // 元数据
      metadata: {
        createdAt: orgAgent?.createdAt,
        status: orgAgent?.status,
        lastActiveAt: orgAgent?.lastActiveAt
      },

      // Token 使用
      tokenUsage: tokenUsage ? {
        total: tokenUsage.total,
        prompt: tokenUsage.prompt,
        completion: tokenUsage.completion
      } : null,

      // 归档时间
      archivedAt: new Date().toISOString()
    };
  }

  /**
   * 从内存中卸载智能体
   * @private
   * @param {string} agentId
   * @returns {Promise<void>}
   */
  async _unloadAgentFromMemory(agentId) {
    const runtime = this.runtime;

    // 从运行时注册表中移除
    runtime._agents?.delete(agentId);

    // 保留元数据在 org.json 中（不删除）
    // 只从内存中移除实例

    // 清空对话缓存（不清空历史，只清空缓存）
    // conversation 已经持久化到磁盘，不需要额外处理
  }

  /**
   * 加载智能体到内存
   * @private
   * @param {object} snapshot
   * @returns {Promise<void>}
   */
  async _loadAgentToMemory(snapshot) {
    const { Agent } = await import("../../agents/agent.js");

    // 恢复对话历史
    if (snapshot.conversation && snapshot.conversation.length > 0) {
      for (const msg of snapshot.conversation) {
        await this.runtime._conversationManager.addMessage(snapshot.agentId, {
          role: msg.role,
          content: msg.content,
          timestamp: new Date(msg.timestamp)
        });
      }
    }

    // 恢复任务委托书
    if (snapshot.taskBrief) {
      this.runtime._agentTaskBriefs?.set(snapshot.agentId, snapshot.taskBrief);
    }

    // 创建智能体实例（但使用已存在的 ID）
    const role = this.runtime.org.getRole(snapshot.roleId);
    const agent = new Agent({
      id: snapshot.agentId,
      roleId: snapshot.roleId,
      roleName: snapshot.roleName,
      rolePrompt: role?.rolePrompt || "",
      behavior: async () => {} // 默认空行为
    });

    // 注册到运行时
    this.runtime.registerAgentInstance(agent);

    // 更新元数据（标记为活跃）
    await this.runtime.org.updateAgent(snapshot.agentId, {
      status: "active",
      lastActiveAt: new Date().toISOString()
    });
  }
}
