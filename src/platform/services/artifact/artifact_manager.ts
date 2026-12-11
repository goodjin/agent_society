// @ts-nocheck
/**
 * ArtifactManager - 统一工件管理器服务
 *
 * 集成工件存储、版本控制、访问控制和依赖管理功能，
 * 提供统一的工件管理接口。
 */

import { ArtifactStore } from './artifact_store.js';
import { ArtifactVersionControl } from './version_control.js';
import { ArtifactAccessControl, PermissionAction } from './access_control.js';
import { DependencyGraph } from './dependency_graph.js';
import { createNoopModuleLogger } from '../../utils/logger/logger.js';
import path from 'node:path';

/**
 * 工件创建输入
 */
export interface ArtifactCreateInput {
  /** 工件类型（MIME 类型） */
  type?: string;
  /** 工件内容 */
  content: any;
  /** 工件名称 */
  name: string;
  /** 扩展元数据 */
  meta?: Record<string, any>;
  /** 关联的消息 ID */
  messageId?: string;
}

/**
 * 跨智能体传递的工件引用合同。
 * 该结构只包含定位和展示所需元数据，不携带完整 content。
 */
export interface ArtifactReference {
  kind: 'artifact_reference';
  id: string;
  ref: string;
  type: string;
  name: string;
  ownerId?: string | null;
  taskId?: string | null;
  version: string;
  contentType: string;
  size: number;
  isBinary: boolean;
  createdAt?: string | null;
  expiresAt?: string | null;
  metadata?: Record<string, any>;
}

/**
 * 工件更新输入
 */
export interface ArtifactUpdateInput {
  /** 工件类型 */
  type?: string;
  /** 工件内容 */
  content?: any;
  /** 工件名称 */
  name?: string;
  /** 扩展元数据 */
  meta?: Record<string, any>;
}

/**
 * 工件过滤选项
 */
export interface ArtifactFilterOptions {
  /** 工件类型过滤 */
  type?: string;
  /** 名称模糊匹配 */
  name?: string;
  /** 消息 ID 过滤 */
  messageId?: string;
  /** 创建时间范围（起始） */
  createdAfter?: Date;
  /** 创建时间范围（结束） */
  createdBefore?: Date;
  /** 分页偏移量 */
  offset?: number;
  /** 分页大小 */
  limit?: number;
  /** 排序字段 */
  sortBy?: 'createdAt' | 'name' | 'type';
  /** 排序方向 */
  sortOrder?: 'asc' | 'desc';
}

/**
 * 工件列表结果
 */
export interface ArtifactListResult {
  /** 工件列表 */
  artifacts: Array<{
    id: string;
    name: string;
    type: string;
    createdAt: string;
    messageId?: string;
  }>;
  /** 总数量 */
  total: number;
  /** 当前页偏移量 */
  offset: number;
  /** 当前页大小 */
  limit: number;
}

/**
 * 搜索查询选项
 */
export interface ArtifactSearchOptions {
  /** 搜索关键词 */
  query: string;
  /** 搜索字段 */
  fields?: Array<'name' | 'type' | 'meta'>;
  /** 分页偏移量 */
  offset?: number;
  /** 分页大小 */
  limit?: number;
}

/**
 * 版本创建选项
 */
export interface VersionCreateOptions {
  /** 创建者 */
  createdBy?: string;
  /** 版本标签 */
  tags?: string[];
  /** 版本描述 */
  description?: string;
  /** 依赖列表 */
  dependencies?: Array<{
    artifactId: string;
    versionRange: string;
    optional: boolean;
  }>;
}

/**
 * 权限设置选项
 */
export interface PermissionSetOptions {
  /** 工件 ID */
  artifactId: string;
  /** 所有者 ID */
  ownerId?: string;
  /** 权限列表 */
  permissions?: Array<{
    principal: string;
    actions: PermissionAction[];
    expiresAt?: number;
  }>;
}

/**
 * 访问上下文
 */
export interface AccessContext {
  /** 主体 ID */
  principalId: string;
  /** 时间戳 */
  timestamp: number;
  /** IP 地址 */
  ipAddress?: string;
  /** User-Agent */
  userAgent?: string;
  /** 额外元数据 */
  metadata?: Record<string, any>;
}

/**
 * ArtifactManager 配置选项
 */
export interface ArtifactManagerOptions {
  /** 工件存储目录 */
  artifactsDir: string;
  /** 版本控制目录 */
  versionsDir?: string;
  /** 日志记录器 */
  logger?: any;
  /** 加密提供者 */
  encryptionProvider?: any;
}

/**
 * 统一工件管理器
 *
 * 集成以下功能模块：
 * - ArtifactStore: 工件存储
 * - ArtifactVersionControl: 版本控制
 * - ArtifactAccessControl: 访问控制
 * - DependencyGraph: 依赖管理
 */
export class ArtifactManager {
  private artifactStore: ArtifactStore;
  private versionControl: ArtifactVersionControl;
  private accessControl: ArtifactAccessControl;
  private dependencyGraph: DependencyGraph;
  private log: any;
  private artifactsCache: Map<string, any>;

  constructor(options: ArtifactManagerOptions) {
    // 初始化各模块
    this.artifactStore = new ArtifactStore({
      artifactsDir: options.artifactsDir,
      logger: options.logger,
    });

    this.versionControl = new ArtifactVersionControl({
      baseDir: options.versionsDir || path.join(options.artifactsDir, 'versions'),
      logger: options.logger,
    });

    this.accessControl = new ArtifactAccessControl({
      logger: options.logger,
      encryptionProvider: options.encryptionProvider,
    });

    this.dependencyGraph = new DependencyGraph({
      logger: options.logger,
    });

    this.log = options.logger || createNoopModuleLogger();
    this.artifactsCache = new Map();

    void this.log.info('ArtifactManager 初始化完成', {
      artifactsDir: options.artifactsDir,
    });
  }

  /**
   * 初始化管理器
   */
  async initialize(): Promise<void> {
    await this.artifactStore.ensureReady();
    await this.versionControl.ensureReady();
    void this.log.info('ArtifactManager 初始化完成');
  }

  // ==================== 基础 CRUD 方法 ====================

  /**
   * 创建新工件
   *
   * @param input - 工件创建输入
   * @returns 工件 ID
   */
  async createArtifact(input: ArtifactCreateInput): Promise<string> {
    try {
      const artifactId = await this.artifactStore.putArtifact(input);

      // 创建访问控制列表
      this.accessControl.createACL(artifactId, 'system');

      void this.log.info('创建工件成功', { artifactId, name: input.name });
      return artifactId;
    } catch (error) {
      void this.log.error('创建工件失败', { error: error.message, input });
      throw error;
    }
  }

  /**
   * 获取只含引用和必要元数据的工件引用对象，不读取完整内容。
   */
  async getArtifactReference(
    idOrRef: string | ArtifactReference,
    options?: { principalId?: string; expectedVersion?: string }
  ): Promise<ArtifactReference | null> {
    const artifactId = idOrRef && typeof idOrRef === 'object' ? idOrRef.ref || idOrRef.id : idOrRef;
    const normalizedId = (this.artifactStore as any).normalizeArtifactId(artifactId);
    const existingReference = await (this.artifactStore as any).getArtifactReference(normalizedId, {
      expectedVersion: options?.expectedVersion,
    });
    if (!existingReference) {
      return null;
    }

    if (options?.principalId) {
      const hasAccess = await this.checkAccess(
        normalizedId,
        options.principalId,
        PermissionAction.READ
      );
      if (!hasAccess) {
        throw new Error(`访问被拒绝：无读取权限`);
      }
    }

    return existingReference;
  }

  /**
   * 为消息传递序列化工件引用。返回对象不包含 content 字段。
   */
  async serializeArtifactReferenceForMessage(
    idOrRef: string | ArtifactReference,
    options?: { principalId?: string }
  ): Promise<{ type: 'artifact_reference'; artifactRef: ArtifactReference } | null> {
    const artifactRef = await this.getArtifactReference(idOrRef, options);
    if (!artifactRef) {
      return null;
    }

    return {
      type: 'artifact_reference',
      artifactRef,
    };
  }

  /**
   * 接收方通过引用读取授权工件内容。
   */
  async resolveArtifactReference(
    reference: string | ArtifactReference,
    options?: { principalId?: string; expectedVersion?: string }
  ): Promise<any | null> {
    const expectedVersion =
      options?.expectedVersion ||
      (reference && typeof reference === 'object' ? reference.version : undefined);
    const artifactRef = await this.getArtifactReference(reference, {
      principalId: options?.principalId,
      expectedVersion,
    });
    if (!artifactRef) {
      return null;
    }

    return this.getArtifact(artifactRef.id, {
      principalId: options?.principalId,
    });
  }

  /**
   * 获取单个工件
   *
   * @param id - 工件 ID
   * @param options - 访问上下文选项
   * @returns 工件内容或 null
   */
  async getArtifact(id: string, options?: { principalId?: string }): Promise<any | null> {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(id, options.principalId, PermissionAction.READ);
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无读取权限`);
        }
      }

      const artifact = await this.artifactStore.getArtifact(id);
      if (!artifact) {
        void this.log.warn('工件不存在', { id });
        return null;
      }

      // 标准化返回格式，将 meta.name 提升到顶层
      const normalized = {
        id: artifact.id,
        name: artifact.meta?.name || artifact.id,
        content: artifact.content,
        type: artifact.type,
        createdAt: artifact.createdAt,
        messageId: artifact.messageId,
        meta: artifact.meta,
        isBinary: artifact.isBinary,
        mimeType: artifact.mimeType,
      };

      void this.log.debug('获取工件成功', { id });
      return normalized;
    } catch (error) {
      void this.log.error('获取工件失败', { error: error.message, id });
      throw error;
    }
  }

  /**
   * 更新工件
   *
   * @param id - 工件 ID
   * @param updates - 更新内容
   * @param options - 访问上下文选项
   * @returns 是否更新成功
   */
  async updateArtifact(
    id: string,
    updates: ArtifactUpdateInput,
    options?: { principalId?: string }
  ): Promise<boolean> {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(id, options.principalId, PermissionAction.WRITE);
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无写入权限`);
        }
      }

      const current = await this.artifactStore.getArtifact(id);
      if (!current) {
        throw new Error(`工件不存在：${id}`);
      }

      // 获取元数据
      const metadata = await this.artifactStore.getMetadata(id);
      if (!metadata) {
        throw new Error(`工件元数据不存在：${id}`);
      }

      // 合并更新
      const newContent = updates.content !== undefined ? updates.content : current.content;
      const newName = updates.name ?? metadata.name ?? id;
      const newMeta = { ...(metadata.meta || {}), ...(updates.meta || {}) };

      // 更新元数据
      const updatedMetadata = {
        ...metadata,
        name: newName,
        meta: newMeta,
        type: updates.type ?? metadata.type,
      };
      await this.artifactStore._writeMetadata(id, updatedMetadata);

      // 更新内容文件（如果有内容更新）
      if (updates.content !== undefined) {
        const extension = metadata.extension || '.json';
        const filePath = path.join((this.artifactStore as any).artifactsDir, `${id}${extension}`);

        let contentToWrite;
        if (typeof newContent === 'string') {
          contentToWrite = newContent;
        } else if (Buffer.isBuffer(newContent)) {
          contentToWrite = newContent;
        } else {
          contentToWrite = JSON.stringify(newContent, null, 2);
        }

        await (
          await import('node:fs/promises')
        ).writeFile(filePath, contentToWrite, Buffer.isBuffer(contentToWrite) ? undefined : 'utf8');
      }

      void this.log.info('更新工件成功', { id });
      return true;
    } catch (error) {
      void this.log.error('更新工件失败', { error: error.message, id });
      throw error;
    }
  }

  /**
   * 删除工件
   *
   * @param id - 工件 ID
   * @param options - 访问上下文选项
   * @returns 是否删除成功
   */
  async deleteArtifact(id: string, options?: { principalId?: string }): Promise<boolean> {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(id, options.principalId, PermissionAction.DELETE);
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无删除权限`);
        }
      }

      // 检查依赖关系
      const canDelete = this.dependencyGraph.canSafelyDelete(id);
      if (!canDelete) {
        const reverseDeps = this.dependencyGraph.getReverseDependencies(id);
        throw new Error(
          `无法删除：存在其他工件依赖此工件 (${reverseDeps.map((d) => d.artifactId).join(', ')})`
        );
      }

      // 获取元数据以确定文件扩展名
      const metadata = await this.artifactStore.getMetadata(id);
      const extension = metadata?.extension || '.json';
      const artifactsDir = (this.artifactStore as any).artifactsDir;

      // 删除工件文件
      const filePath = path.join(artifactsDir, `${id}${extension}`);
      const { unlink } = await import('node:fs/promises');
      await unlink(filePath).catch(() => {
        // 文件不存在时忽略错误
      });

      // 删除元数据文件
      const metaFilePath = path.join(artifactsDir, `${id}.meta`);
      await unlink(metaFilePath).catch(() => {
        // 文件不存在时忽略错误
      });

      // 删除访问控制
      this.accessControl.deleteACL(id);

      // 注意：DependencyGraph 没有 removeNode 方法
      // 依赖关系会在图清理时自动处理

      // 清除缓存
      this.artifactsCache.delete(id);

      void this.log.info('删除工件成功', { id });
      return true;
    } catch (error) {
      void this.log.error('删除工件失败', { error: error.message, id });
      throw error;
    }
  }

  /**
   * 列出工件
   *
   * @param filter - 过滤选项
   * @param options - 访问上下文选项
   * @returns 工件列表结果
   */
  async list(
    filter: ArtifactFilterOptions = {},
    options?: { principalId?: string }
  ): Promise<ArtifactListResult> {
    try {
      const { offset = 0, limit = 50, sortBy = 'createdAt', sortOrder = 'desc' } = filter;

      // 获取所有版本控制的工件
      const artifactIds = await this.versionControl.listArtifacts();

      // 获取工件详情
      const artifacts: Array<{
        id: string;
        name: string;
        type: string;
        createdAt: string;
        messageId?: string;
      }> = [];

      for (const id of artifactIds) {
        // 检查访问权限
        if (options?.principalId) {
          const hasAccess = await this.checkAccess(id, options.principalId, PermissionAction.READ);
          if (!hasAccess) {
            continue;
          }
        }

        const current = await this.versionControl.getCurrentVersion(id);
        if (current) {
          const metadata = await this.artifactStore.getMetadata(id);
          artifacts.push({
            id,
            name: metadata?.name || id,
            type: metadata?.type || 'application/octet-stream',
            createdAt: current.createdAt.toISOString(),
            messageId: metadata?.messageId,
          });
        }
      }

      // 应用过滤
      let filtered = artifacts;

      if (filter.type) {
        filtered = filtered.filter((a) => a.type === filter.type);
      }

      if (filter.name) {
        const lowerName = filter.name.toLowerCase();
        filtered = filtered.filter((a) => a.name.toLowerCase().includes(lowerName));
      }

      if (filter.messageId) {
        filtered = filtered.filter((a) => a.messageId === filter.messageId);
      }

      if (filter.createdAfter) {
        filtered = filtered.filter((a) => new Date(a.createdAt) >= filter.createdAfter);
      }

      if (filter.createdBefore) {
        filtered = filtered.filter((a) => new Date(a.createdAt) <= filter.createdBefore);
      }

      // 排序
      filtered.sort((a, b) => {
        let comparison = 0;
        switch (sortBy) {
          case 'name':
            comparison = a.name.localeCompare(b.name);
            break;
          case 'type':
            comparison = a.type.localeCompare(b.type);
            break;
          case 'createdAt':
          default:
            comparison = new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime();
            break;
        }
        return sortOrder === 'asc' ? comparison : -comparison;
      });

      const total = filtered.length;
      const paginated = filtered.slice(offset, offset + limit);

      void this.log.debug('列出工件成功', {
        total,
        returned: paginated.length,
        offset,
        limit,
      });

      return {
        artifacts: paginated,
        total,
        offset,
        limit,
      };
    } catch (error) {
      void this.log.error('列出工件失败', { error: error.message });
      throw error;
    }
  }

  /**
   * 搜索工件
   *
   * @param query - 搜索查询
   * @param options - 访问上下文选项
   * @returns 搜索结果
   */
  async search(
    query: ArtifactSearchOptions,
    options?: { principalId?: string }
  ): Promise<ArtifactListResult> {
    try {
      const { fields = ['name', 'type', 'meta'], offset = 0, limit = 50 } = query;
      const lowerQuery = query.query.toLowerCase();

      const result = await this.list({}, options);

      // 搜索过滤
      const matched = result.artifacts.filter((artifact) => {
        // 搜索名称
        if (fields.includes('name')) {
          if (artifact.name.toLowerCase().includes(lowerQuery)) {
            return true;
          }
        }

        // 搜索类型
        if (fields.includes('type')) {
          if (artifact.type.toLowerCase().includes(lowerQuery)) {
            return true;
          }
        }

        // 搜索元数据需要额外获取
        if (fields.includes('meta')) {
          // 这里可以实现更复杂的元数据搜索
          return false;
        }

        return false;
      });

      void this.log.info('搜索工件', {
        query,
        matchedCount: matched.length,
      });

      return {
        artifacts: matched.slice(offset, offset + limit),
        total: matched.length,
        offset,
        limit,
      };
    } catch (error) {
      void this.log.error('搜索工件失败', { error: error.message });
      throw error;
    }
  }

  // ==================== 版本控制方法 ====================

  /**
   * 创建新版本
   *
   * @param artifactId - 工件 ID
   * @param content - 版本内容
   * @param metadata - 版本元数据
   * @param options - 访问上下文选项
   * @returns 创建的版本信息
   */
  async createVersion(
    artifactId: string,
    content: any,
    metadata: VersionCreateOptions = {},
    options?: { principalId?: string }
  ) {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(
          artifactId,
          options.principalId,
          PermissionAction.WRITE
        );
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无写入权限`);
        }
      }

      const version = await this.versionControl.createVersion(artifactId, content, metadata);

      // 更新依赖图
      if (metadata.dependencies) {
        for (const dep of metadata.dependencies) {
          this.dependencyGraph.addDependency(artifactId, dep);
        }
      }

      void this.log.info('创建版本成功', {
        artifactId,
        version: version.version,
      });

      return version;
    } catch (error) {
      void this.log.error('创建版本失败', {
        error: error.message,
        artifactId,
      });
      throw error;
    }
  }

  /**
   * 获取版本历史
   *
   * @param artifactId - 工件 ID
   * @param options - 访问上下文选项
   * @returns 版本历史列表
   */
  async getVersions(artifactId: string, options?: { principalId?: string }) {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(
          artifactId,
          options.principalId,
          PermissionAction.READ
        );
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无读取权限`);
        }
      }

      const history = await this.versionControl.getHistory(artifactId);

      void this.log.debug('获取版本历史成功', {
        artifactId,
        count: history.length,
      });

      return history;
    } catch (error) {
      void this.log.error('获取版本历史失败', {
        error: error.message,
        artifactId,
      });
      throw error;
    }
  }

  /**
   * 回滚到指定版本
   *
   * @param artifactId - 工件 ID
   * @param version - 目标版本号
   * @param options - 访问上下文选项
   * @returns 新创建的版本（回滚后的版本）
   */
  async rollback(artifactId: string, version: string, options?: { principalId?: string }) {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(
          artifactId,
          options.principalId,
          PermissionAction.WRITE
        );
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无写入权限`);
        }
      }

      const newVersion = await this.versionControl.rollback(artifactId, version);

      void this.log.info('版本回滚成功', {
        artifactId,
        fromVersion: version,
        toVersion: newVersion.version,
      });

      return newVersion;
    } catch (error) {
      void this.log.error('版本回滚失败', {
        error: error.message,
        artifactId,
        version,
      });
      throw error;
    }
  }

  // ==================== 访问控制方法 ====================

  /**
   * 设置权限
   *
   * @param artifactId - 工件 ID
   * @param permissions - 权限设置选项
   * @param options - 访问上下文选项
   */
  async setPermissions(
    artifactId: string,
    permissions: PermissionSetOptions,
    options?: { principalId?: string }
  ): Promise<void> {
    try {
      // 检查当前用户是否有 admin 权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(
          artifactId,
          options.principalId,
          PermissionAction.ADMIN
        );
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无管理员权限`);
        }
      }

      const acl = this.accessControl.getACL(artifactId);
      if (!acl) {
        throw new Error(`工件不存在：${artifactId}`);
      }

      // 更新所有者
      if (permissions.ownerId) {
        this.accessControl.setOwner(artifactId, permissions.ownerId, acl.ownerId);
      }

      // 更新权限列表
      if (permissions.permissions) {
        // 先清除现有权限
        for (const existing of acl.permissions) {
          this.accessControl.removePermission(artifactId, existing.principal);
        }

        // 添加新权限
        for (const perm of permissions.permissions) {
          this.accessControl.addPermission(artifactId, {
            principal: perm.principal,
            actions: perm.actions,
            expiresAt: perm.expiresAt,
          });
        }
      }

      void this.log.info('设置权限成功', { artifactId });
    } catch (error) {
      void this.log.error('设置权限失败', {
        error: error.message,
        artifactId,
      });
      throw error;
    }
  }

  /**
   * 获取权限列表
   *
   * @param artifactId - 工件 ID
   * @param options - 访问上下文选项
   * @returns ACL 信息
   */
  async getPermissions(artifactId: string, options?: { principalId?: string }) {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(
          artifactId,
          options.principalId,
          PermissionAction.READ
        );
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无读取权限`);
        }
      }

      const acl = this.accessControl.getACL(artifactId);
      if (!acl) {
        throw new Error(`工件不存在：${artifactId}`);
      }

      void this.log.debug('获取权限成功', { artifactId });
      return acl;
    } catch (error) {
      void this.log.error('获取权限失败', {
        error: error.message,
        artifactId,
      });
      throw error;
    }
  }

  /**
   * 检查访问权限
   *
   * @param artifactId - 工件 ID
   * @param principalId - 主体 ID
   * @param action - 动作类型
   * @returns 是否有权限
   */
  async checkAccess(
    artifactId: string,
    principalId: string,
    action: PermissionAction
  ): Promise<boolean> {
    try {
      const result = await this.accessControl.checkPermission({
        artifactId,
        action,
        context: {
          principalId,
          timestamp: Date.now(),
        },
      });

      void this.log.debug('检查访问权限', {
        artifactId,
        principalId,
        action,
        granted: result.granted,
      });

      return result.granted;
    } catch (error) {
      void this.log.error('检查访问权限失败', {
        error: error.message,
        artifactId,
        principalId,
        action,
      });
      return false;
    }
  }

  // ==================== 依赖管理方法 ====================

  /**
   * 添加依赖
   *
   * @param artifactId - 工件 ID
   * @param dependency - 依赖信息
   * @param options - 访问上下文选项
   */
  async addDependency(
    artifactId: string,
    dependency: {
      artifactId: string;
      versionRange: string;
      optional?: boolean;
    },
    options?: { principalId?: string }
  ): Promise<void> {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(
          artifactId,
          options.principalId,
          PermissionAction.WRITE
        );
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无写入权限`);
        }
      }

      this.dependencyGraph.addDependency(artifactId, {
        ...dependency,
        optional: dependency.optional ?? false,
      });

      // 检查循环依赖
      const cycles = this.dependencyGraph.detectCycles();
      if (cycles.length > 0) {
        this.dependencyGraph.removeDependency(artifactId, dependency.artifactId);
        throw new Error(`检测到循环依赖：${cycles.map((c) => c.join(' -> ')).join('; ')}`);
      }

      void this.log.info('添加依赖成功', {
        artifactId,
        dependsOn: dependency.artifactId,
      });
    } catch (error) {
      void this.log.error('添加依赖失败', {
        error: error.message,
        artifactId,
      });
      throw error;
    }
  }

  /**
   * 获取依赖关系树
   *
   * @param artifactId - 工件 ID
   * @param options - 访问上下文选项
   * @returns 依赖关系树
   */
  async getDependencies(artifactId: string, options?: { principalId?: string }) {
    try {
      // 检查访问权限
      if (options?.principalId) {
        const hasAccess = await this.checkAccess(
          artifactId,
          options.principalId,
          PermissionAction.READ
        );
        if (!hasAccess) {
          throw new Error(`访问被拒绝：无读取权限`);
        }
      }

      const tree = this.dependencyGraph.resolveDependencies(artifactId);

      void this.log.debug('获取依赖关系成功', { artifactId });
      return tree;
    } catch (error) {
      void this.log.error('获取依赖关系失败', {
        error: error.message,
        artifactId,
      });
      throw error;
    }
  }

  // ==================== 辅助方法 ====================

  /**
   * 获取工件统计信息
   */
  async getStats(): Promise<{
    artifactCount: number;
    dependencyStats: {
      nodeCount: number;
      edgeCount: number;
      avgDepsPerNode: number;
    };
    accessControlStats: {
      aclCount: number;
      totalAuditLogs: number;
    };
  }> {
    try {
      const artifactIds = await this.versionControl.listArtifacts();
      const dependencyStats = this.dependencyGraph.getStats();
      const allACLs = this.accessControl.getAllACLs();
      const auditLogStats = this.accessControl.getAuditLogStats();

      return {
        artifactCount: artifactIds.length,
        dependencyStats,
        accessControlStats: {
          aclCount: allACLs.length,
          totalAuditLogs: auditLogStats.totalLogs,
        },
      };
    } catch (error) {
      void this.log.error('获取统计信息失败', { error: error.message });
      throw error;
    }
  }

  /**
   * 清除所有缓存
   */
  clearCache(): void {
    this.artifactsCache.clear();
    void this.log.debug('清除缓存完成');
  }

  /**
   * 关闭管理器并释放资源
   */
  close(): void {
    this.clearCache();
    this.dependencyGraph.clear();
    this.accessControl.clearAuditLogs();
    void this.log.info('ArtifactManager 已关闭');
  }
}

/**
 * 创建 ArtifactManager 实例
 *
 * @param options - 配置选项
 * @returns ArtifactManager 实例
 */
export function createArtifactManager(options: ArtifactManagerOptions): ArtifactManager {
  return new ArtifactManager(options);
}
