// @ts-nocheck
/* eslint-disable */
import { mkdir, readFile, writeFile, readdir, stat, rename, unlink } from 'node:fs/promises';
import { existsSync, readdirSync, rmSync } from 'node:fs';
import path from 'node:path';
import { createNoopModuleLogger } from '../../utils/logger/logger.js';

const WINDOWS_ABSOLUTE_PATH_RE = /^(?:[a-zA-Z]:[\\/]|\\)/;

/**
 * 工作空间管理器
 * 负责任务工作空间的文件操作，确保路径安全
 */
export class WorkspaceManager {
  /**
   * @param {{logger?: {trace:(m:string,d?:any)=>Promise<void>, debug:(m:string,d?:any)=>Promise<void>, info:(m:string,d?:any)=>Promise<void>, warn:(m:string,d?:any)=>Promise<void>, error:(m:string,d?:any)=>Promise<void>}, dataDir?: string, basePath?: string, workspaceRoot?: string, store?: any}} options
   */
  constructor(options = {}) {
    /** @type {Map<string, {workspacePath: string, createdAt: string, lazyCreated: boolean}>} */
    this._workspaces = new Map();
    this.log = options.logger ?? createNoopModuleLogger();
    /** @type {string} 数据目录路径（向后兼容） */
    this._dataDir = options.dataDir ?? null;
    /** @type {string} 工作空间基础路径 */
    this.basePath = options.basePath || path.join(process.cwd(), '.workspaces');
    /**
     * 工作空间根目录（新创建的 workspace 都落在此目录下）。
     * 注意：出于兼容与可迁移性，从持久化加载的历史 workspacePath 不再做“允许目录”拦截。
     */
    this.workspaceRoot =
      typeof options.workspaceRoot === 'string' && options.workspaceRoot.trim()
        ? path.resolve(options.workspaceRoot)
        : path.resolve(process.cwd(), 'agent-society-data');
    /** @type {Map<string, {id:string, path:string, name:string, description:string, absolutePath:string}>} 所有可用的 dataDir（历史字段，保留兼容） */
    this._dataDirs = new Map();
    /** @type {string} 工作空间映射文件路径 */
    this._mappingFilePath = null;
    /** @type {any} 工作空间存储 */
    this.store = options.store;
    /** @type {any} 沙箱控制器 */
    this.sandbox = options.sandbox;

    if (this._dataDir) {
      this._mappingFilePath = path.join(this._dataDir, 'state', 'workspaces.json');
    }

    this._ensureBaseDirectory();
  }

  /**
   * 从持久化文件加载工作空间映射
   * @returns {Promise<void>}
   */
  async load() {
    if (!this._mappingFilePath) {
      void this.log.debug('未设置 dataDir，跳过加载工作空间映射');
      return;
    }

    try {
      const content = await readFile(this._mappingFilePath, 'utf8');
      const data = JSON.parse(content);

      // 清空现有映射
      this._workspaces.clear();

      // 加载映射数据：只做绝对路径规范化，不做允许目录拦截（兼容历史数据 / 迁移）
      for (const [key, value] of Object.entries(data.workspaces ?? {})) {
        if (!value || typeof value !== 'object') {
          this._workspaces.set(key, value);
          continue;
        }
        const wp = value.workspacePath;
        if (typeof wp !== 'string' || !wp.trim()) {
          this._workspaces.set(key, value);
          continue;
        }
        const resolved = path.resolve(wp);
        this._workspaces.set(key, { ...value, workspacePath: resolved });
      }

      void this.log.info('工作空间映射加载成功', {
        count: this._workspaces.size,
      });
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
        void this.log.debug('工作空间映射文件不存在，使用空映射');
      } else {
        const message =
          err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log.warn('加载工作空间映射失败', { error: message });
      }
    }
  }

  /**
   * 设置多个 dataDir
   * @param {Array<{id:string, path:string, name:string, description:string, absolutePath:string}>} dataDirs
   */
  setDataDirs(dataDirs) {
    this._dataDirs.clear();

    for (const config of dataDirs) {
      this._dataDirs.set(config.id, {
        id: config.id,
        path: config.path,
        name: config.name,
        description: config.description,
        absolutePath: config.absolutePath,
      });
    }

    void this.log.info('dataDir 配置已更新', {
      count: this._dataDirs.size,
    });
  }

  /**
   * 获取所有 dataDir 配置
   * @returns {Map<string, {id:string, path:string, name:string, description:string, absolutePath:string}>}
   */
  getDataDirs() {
    return this._dataDirs;
  }

  /**
   * 根据 ID 获取 dataDir 配置
   * @param {string} dataDirId
   * @returns {{id:string, path:string, name:string, description:string, absolutePath:string}|null}
   */
  getDataDir(dataDirId) {
    return this._dataDirs.get(dataDirId) || null;
  }

  /**
   * 保存工作空间映射到持久化文件
   * @returns {Promise<void>}
   */
  async save() {
    if (!this._mappingFilePath) {
      void this.log.debug('未设置 dataDir，跳过保存工作空间映射');
      return;
    }

    try {
      // 确保目录存在
      const dir = path.dirname(this._mappingFilePath);
      await mkdir(dir, { recursive: true });

      // 转换 Map 为普通对象
      const data = {
        version: 1,
        updatedAt: new Date().toISOString(),
        workspaces: Object.fromEntries(this._workspaces),
      };

      await writeFile(this._mappingFilePath, JSON.stringify(data, null, 2), 'utf8');
      void this.log.debug('工作空间映射保存成功', {
        count: this._workspaces.size,
      });
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('保存工作空间映射失败', { error: message });
    }
  }

  /**
   * 为任务绑定工作空间
   * @param {string} taskId
   * @param {string} workspacePath - 绝对路径
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async bindWorkspace(taskId, workspacePath) {
    if (!taskId || typeof taskId !== 'string') {
      return { ok: false, error: 'invalid_task_id' };
    }
    // 不允许在绑定后变更路径；未指定路径时落在 workspaceRoot 下。
    if (this._workspaces.has(taskId)) {
      return { ok: true };
    }
    const workspaceIdValidation = this._validateWorkspaceId(taskId);
    if (!workspaceIdValidation.valid) {
      return { ok: false, error: workspaceIdValidation.error };
    }
    const absolutePath =
      typeof workspacePath === 'string' && workspacePath.trim()
        ? path.resolve(workspacePath)
        : path.join(this.workspaceRoot, taskId);

    try {
      // 自动创建工作空间目录（Requirements 11.3）
      await mkdir(absolutePath, { recursive: true });

      this._workspaces.set(taskId, {
        workspacePath: absolutePath,
        createdAt: new Date().toISOString(),
        lazyCreated: true,
      });

      // 持久化工作空间映射
      await this.save();

      void this.log.info('工作空间绑定成功', { taskId, workspacePath: absolutePath });
      return { ok: true };
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('工作空间绑定失败', { taskId, workspacePath, error: message });
      return { ok: false, error: `bind_failed: ${message}` };
    }
  }

  /**
   * 为工作空间分配路径（懒加载，不立即创建文件夹）
   * @param {string} workspaceId - 工作空间ID（通常是 root 直接子智能体的 agentId）
   * @param {string} workspacePath - 工作空间绝对路径
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async assignWorkspace(workspaceId, workspacePath) {
    if (!workspaceId || typeof workspaceId !== 'string') {
      return { ok: false, error: 'invalid_workspace_id' };
    }
    // 不允许在分配后变更路径；未指定路径时落在 workspaceRoot 下。
    if (this._workspaces.has(workspaceId)) {
      return { ok: true };
    }
    const workspaceIdValidation = this._validateWorkspaceId(workspaceId);
    if (!workspaceIdValidation.valid) {
      return { ok: false, error: workspaceIdValidation.error };
    }
    const absolutePath =
      typeof workspacePath === 'string' && workspacePath.trim()
        ? path.resolve(workspacePath)
        : path.join(this.workspaceRoot, workspaceId);

    // 现在改为：分配时即创建目录，保证 /api/workspaces 可见，list_files 也不会返回空
    await mkdir(absolutePath, { recursive: true });

    this._workspaces.set(workspaceId, {
      workspacePath: absolutePath,
      createdAt: new Date().toISOString(),
      lazyCreated: true,
    });

    // 持久化工作空间映射
    await this.save();

    void this.log.info('工作空间分配成功（懒加载）', { workspaceId, workspacePath: absolutePath });
    return { ok: true };
  }

  /**
   * 检查工作空间是否已分配
   * @param {string} workspaceId
   * @returns {boolean}
   */
  hasWorkspace(workspaceId) {
    return this._workspaces.has(workspaceId);
  }

  /**
   * 确保工作空间文件夹存在（懒加载创建）
   * @param {string} workspaceId
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async ensureWorkspaceExists(workspaceId) {
    const entry = this._workspaces.get(workspaceId);
    if (!entry) {
      return { ok: false, error: 'workspace_not_assigned' };
    }

    if (entry.lazyCreated) {
      return { ok: true };
    }

    try {
      await mkdir(entry.workspacePath, { recursive: true });
      entry.lazyCreated = true;
      void this.log.info('工作空间文件夹已创建', {
        workspaceId,
        workspacePath: entry.workspacePath,
      });
      return { ok: true };
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('工作空间文件夹创建失败', { workspaceId, error: message });
      return { ok: false, error: `create_failed: ${message}` };
    }
  }

  /**
   * 获取工作空间路径（从映射表）
   * @param {string} workspaceId
   * @returns {string|null}
   */
  getWorkspacePath(workspaceId) {
    const entry = this._workspaces.get(workspaceId);
    return entry ? entry.workspacePath : null;
  }

  /**
   * 验证路径是否在工作空间内（防止路径遍历攻击）
   * @param {string} workspacePath
   * @param {string} targetPath
   * @returns {boolean}
   */
  _isPathSafe(workspacePath, targetPath) {
    return this._resolveWorkspacePath(workspacePath, targetPath).ok;
  }

  /**
   * 解析工作空间内相对路径，并返回明确错误原因。
   * @param {string} workspacePath
   * @param {string} targetPath
   * @returns {{ok: true, fullPath: string, relativePath: string}|{ok: false, error: string}}
   */
  _resolveWorkspacePath(workspacePath, targetPath) {
    if (typeof targetPath !== 'string' || targetPath.trim().length === 0) {
      return { ok: false, error: 'invalid_relative_path' };
    }

    if (path.isAbsolute(targetPath) || WINDOWS_ABSOLUTE_PATH_RE.test(targetPath)) {
      return { ok: false, error: 'absolute_path_blocked' };
    }

    if (targetPath.split(/[\\/]+/).includes('..')) {
      return { ok: false, error: 'path_traversal_blocked' };
    }

    const normalizedRelativePath = path.normalize(targetPath);
    if (
      normalizedRelativePath === '..' ||
      normalizedRelativePath.startsWith(`..${path.sep}`) ||
      normalizedRelativePath.split(/[\\/]+/).includes('..')
    ) {
      return { ok: false, error: 'path_traversal_blocked' };
    }

    const normalizedWorkspace = path.resolve(workspacePath);
    const fullPath = path.resolve(normalizedWorkspace, normalizedRelativePath);
    const relativeToWorkspace = path.relative(normalizedWorkspace, fullPath);

    if (
      relativeToWorkspace === '..' ||
      relativeToWorkspace.startsWith(`..${path.sep}`) ||
      path.isAbsolute(relativeToWorkspace)
    ) {
      return { ok: false, error: 'path_traversal_blocked' };
    }

    return { ok: true, fullPath, relativePath: normalizedRelativePath };
  }

  /**
   * 验证 workspaceId 只能作为 workspaceRoot 的直接子目录。
   * @param {string} workspaceId
   * @returns {{valid: true}|{valid: false, error: string}}
   */
  _validateWorkspaceId(workspaceId) {
    if (!workspaceId || typeof workspaceId !== 'string' || !workspaceId.trim()) {
      return { valid: false, error: 'invalid_workspace_id' };
    }
    if (path.isAbsolute(workspaceId) || WINDOWS_ABSOLUTE_PATH_RE.test(workspaceId)) {
      return { valid: false, error: 'invalid_workspace_id:absolute_path_blocked' };
    }
    const normalized = path.normalize(workspaceId);
    if (
      normalized === '..' ||
      normalized.startsWith(`..${path.sep}`) ||
      normalized.split(/[\\/]+/).includes('..') ||
      normalized.includes(path.sep) ||
      /[\\/]/.test(workspaceId)
    ) {
      return { valid: false, error: 'invalid_workspace_id:path_traversal_blocked' };
    }
    return { valid: true };
  }

  /**
   * 读取文件内容
   * @param {string} taskId
   * @param {string} relativePath - 相对于工作空间的路径
   * @returns {Promise<{content?: string, error?: string}>}
   */
  async readFile(taskId, relativePath) {
    const workspacePath = this.getWorkspacePath(taskId);
    if (!workspacePath) {
      return { error: 'workspace_not_bound' };
    }

    const resolvedPath = this._resolveWorkspacePath(workspacePath, relativePath);
    if (!resolvedPath.ok) {
      void this.log.warn('路径遍历攻击被拦截', { taskId, relativePath });
      return { error: resolvedPath.error };
    }

    const fullPath = resolvedPath.fullPath;

    try {
      const content = await readFile(fullPath, 'utf8');
      void this.log.debug('读取文件成功', { taskId, relativePath });
      return { content };
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err) {
        if (err.code === 'ENOENT') {
          return { error: 'file_not_found' };
        }
        if (err.code === 'EACCES') {
          return { error: 'permission_denied' };
        }
      }
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      return { error: `read_failed: ${message}` };
    }
  }

  /**
   * 写入文件内容
   * @param {string} taskId
   * @param {string} relativePath
   * @param {string} content
   * @param {{messageId?: string, agentId?: string, [key: string]: any}} [meta] - 可选的元信息
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async writeFile(taskId, relativePath, content, meta = null) {
    const workspacePath = this.getWorkspacePath(taskId);
    if (!workspacePath) {
      return { ok: false, error: 'workspace_not_bound' };
    }

    const resolvedPath = this._resolveWorkspacePath(workspacePath, relativePath);
    if (!resolvedPath.ok) {
      void this.log.warn('路径遍历攻击被拦截', { taskId, relativePath });
      return { ok: false, error: resolvedPath.error };
    }

    // 懒加载：首次写入时创建工作空间文件夹
    const ensureResult = await this.ensureWorkspaceExists(taskId);
    if (!ensureResult.ok) {
      return { ok: false, error: ensureResult.error };
    }

    const fullPath = resolvedPath.fullPath;

    try {
      // 确保父目录存在
      const parentDir = path.dirname(fullPath);
      await mkdir(parentDir, { recursive: true });

      await writeFile(fullPath, content, 'utf8');
      void this.log.debug('写入文件成功', { taskId, relativePath });

      // 如果提供了元信息，保存到工作空间元信息文件
      if (meta && (meta.messageId || meta.agentId || Object.keys(meta).length > 0)) {
        await this._updateWorkspaceMeta(taskId, relativePath, meta);
      }

      return { ok: true };
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'EACCES') {
        return { ok: false, error: 'permission_denied' };
      }
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      return { ok: false, error: `write_failed: ${message}` };
    }
  }

  /**
   * 更新工作空间元信息文件
   * @param {string} taskId - 工作空间ID
   * @param {string} relativePath - 文件相对路径
   * @param {object} fileMeta - 文件元信息
   * @returns {Promise<void>}
   */
  async _updateWorkspaceMeta(taskId, relativePath, fileMeta) {
    const entry = this._workspaces.get(taskId);
    if (!entry) {
      return;
    }

    // 元信息文件保存在工作空间目录的上一级，与工作空间同名
    const workspacesDir = path.dirname(entry.workspacePath);
    const metaFilePath = path.join(workspacesDir, `${taskId}.meta.json`);

    try {
      // 读取现有的元信息
      let workspaceMeta = {
        workspaceId: taskId,
        createdAt: entry.createdAt,
        files: {},
      };

      try {
        const existingContent = await readFile(metaFilePath, 'utf8');
        workspaceMeta = JSON.parse(existingContent);
        if (!workspaceMeta.files) {
          workspaceMeta.files = {};
        }
      } catch (err) {
        // 文件不存在或解析失败，使用默认值
      }

      // 更新文件元信息
      const normalizedPath = path.normalize(relativePath).replace(/\\/g, '/');
      workspaceMeta.files[normalizedPath] = {
        ...fileMeta,
        updatedAt: new Date().toISOString(),
      };

      // 写入元信息文件
      await writeFile(metaFilePath, JSON.stringify(workspaceMeta, null, 2), 'utf8');
      void this.log.debug('更新工作空间元信息成功', { taskId, relativePath });
    } catch (err) {
      // 元信息写入失败不影响主流程
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.warn('更新工作空间元信息失败', { taskId, relativePath, error: message });
    }
  }

  /**
   * 列出目录内容
   * @param {string} taskId
   * @param {string} relativePath - 默认为 "."
   * @returns {Promise<{files?: Array<{name: string, type: 'file'|'directory', size: number}>, error?: string}>}
   */
  async listFiles(taskId, relativePath = '.') {
    const workspacePath = this.getWorkspacePath(taskId);
    if (!workspacePath) {
      return { error: 'workspace_not_bound' };
    }

    const resolvedPath = this._resolveWorkspacePath(workspacePath, relativePath);
    if (!resolvedPath.ok) {
      void this.log.warn('路径遍历攻击被拦截', { taskId, relativePath });
      return { error: resolvedPath.error };
    }

    const fullPath = resolvedPath.fullPath;

    try {
      const entries = await readdir(fullPath, { withFileTypes: true });
      const files = await Promise.all(
        entries.map(async (entry) => {
          const entryPath = path.join(fullPath, entry.name);
          let size = 0;
          try {
            const stats = await stat(entryPath);
            size = stats.size;
          } catch {
            // 忽略无法获取大小的文件
          }
          return {
            name: entry.name,
            type: entry.isDirectory() ? 'directory' : 'file',
            size,
          };
        })
      );

      void this.log.debug('列出目录成功', { taskId, relativePath, count: files.length });
      return { files };
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err) {
        if (err.code === 'ENOENT') {
          // 懒加载：工作空间文件夹不存在时返回空列表而不是错误
          void this.log.debug('工作空间文件夹不存在，返回空列表', { taskId, relativePath });
          return { files: [] };
        }
        if (err.code === 'EACCES') {
          return { error: 'permission_denied' };
        }
        if (err.code === 'ENOTDIR') {
          return { error: 'not_a_directory' };
        }
      }
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      return { error: `list_failed: ${message}` };
    }
  }

  /**
   * 获取工作空间信息
   * @param {string} taskId
   * @returns {Promise<{fileCount: number, dirCount: number, totalSize: number, lastModified: string}|{error: string}>}
   */
  async getWorkspaceInfo(taskId) {
    const workspacePath = this.getWorkspacePath(taskId);
    if (!workspacePath) {
      // 工作空间未绑定，返回错误信息
      const dataDir = this._dataDir || 'agent-society-data';
      const expectedPath = path.resolve(dataDir, 'workspaces', taskId);
      return {
        error: 'workspace_not_bound',
        taskId,
        expectedPath,
        exists: false,
        message: `工作空间未绑定，预期路径: ${expectedPath}`,
      };
    }

    try {
      const info = await this._collectWorkspaceInfo(workspacePath);
      void this.log.debug('获取工作空间信息成功', { taskId, workspacePath, ...info });
      return {
        ...info,
        workspacePath,
        exists: true,
      };
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err) {
        if (err.code === 'ENOENT') {
          // 懒加载：工作空间文件夹不存在时返回空的统计信息
          void this.log.debug('工作空间文件夹不存在，返回空统计信息', { taskId, workspacePath });
          return {
            fileCount: 0,
            dirCount: 0,
            totalSize: 0,
            lastModified: new Date(0).toISOString(),
            workspacePath,
            exists: false,
            message: `工作空间路径已绑定但文件夹不存在: ${workspacePath}`,
          };
        }
        if (err.code === 'EACCES') {
          return {
            error: 'permission_denied',
            workspacePath,
            exists: true,
          };
        }
      }
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      return {
        error: `info_failed: ${message}`,
        workspacePath,
        exists: true,
      };
    }
  }

  /**
   * 递归收集工作空间信息
   * @param {string} dirPath
   * @returns {Promise<{fileCount: number, dirCount: number, totalSize: number, lastModified: string}>}
   */
  async _collectWorkspaceInfo(dirPath) {
    let fileCount = 0;
    let dirCount = 0;
    let totalSize = 0;
    let lastModified = new Date(0);

    const processDir = async (currentPath) => {
      const entries = await readdir(currentPath, { withFileTypes: true });

      for (const entry of entries) {
        const entryPath = path.join(currentPath, entry.name);

        try {
          const stats = await stat(entryPath);

          if (stats.mtime > lastModified) {
            lastModified = stats.mtime;
          }

          if (entry.isDirectory()) {
            dirCount++;
            await processDir(entryPath);
          } else {
            fileCount++;
            totalSize += stats.size;
          }
        } catch {
          // 忽略无法访问的文件
        }
      }
    };

    await processDir(dirPath);

    return {
      fileCount,
      dirCount,
      totalSize,
      lastModified: lastModified.toISOString(),
    };
  }

  /**
   * 归档工作空间
   * @param {string} taskId
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async archive(taskId) {
    const workspacePath = this.getWorkspacePath(taskId);
    if (!workspacePath) {
      return { ok: false, error: 'workspace_not_bound' };
    }

    try {
      // 创建归档目录
      const archiveDir = path.join(this.basePath, '.archived');
      await mkdir(archiveDir, { recursive: true });

      // 生成归档路径
      const archiveName = `${taskId}_${Date.now()}`;
      const archivePath = path.join(archiveDir, archiveName);

      // 移动工作空间目录到归档目录
      if (existsSync(workspacePath)) {
        await rename(workspacePath, archivePath);
      }

      // 更新工作空间条目标记为已归档
      const entry = this._workspaces.get(taskId);
      if (entry) {
        entry.archived = true;
        entry.archivedAt = new Date().toISOString();
        entry.archivePath = archivePath;
      }

      await this.save();

      void this.log.info('工作空间已归档', { taskId, archivePath });
      return { ok: true };
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('归档工作空间失败', { taskId, error: message });
      return { ok: false, error: `archive_failed: ${message}` };
    }
  }

  /**
   * 恢复工作空间
   * @param {string} taskId
   * @param {string|undefined} archivePath - 可选的归档路径
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async restore(taskId, archivePath) {
    const entry = this._workspaces.get(taskId);
    if (!entry) {
      return { ok: false, error: 'workspace_not_bound' };
    }

    if (!entry.archived) {
      return { ok: false, error: 'workspace_not_archived' };
    }

    try {
      // 如果没有指定归档路径，从条目中获取
      const sourceArchivePath = archivePath || entry.archivePath;
      if (!sourceArchivePath || !existsSync(sourceArchivePath)) {
        return { ok: false, error: 'archive_not_found' };
      }

      // 目标工作空间路径
      const workspacePath = entry.workspacePath;

      // 确保目标目录的父目录存在
      const parentDir = path.dirname(workspacePath);
      await mkdir(parentDir, { recursive: true });

      // 移回工作空间目录
      await rename(sourceArchivePath, workspacePath);

      // 更新工作空间条目
      entry.archived = false;
      entry.archivedAt = undefined;
      entry.archivePath = undefined;
      entry.lazyCreated = true;

      await this.save();

      void this.log.info('工作空间已恢复', { taskId, workspacePath });
      return { ok: true };
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('恢复工作空间失败', { taskId, error: message });
      return { ok: false, error: `restore_failed: ${message}` };
    }
  }

  /**
   * 删除工作空间
   * @param {string} taskId
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async deleteWorkspace(taskId) {
    const workspacePath = this.getWorkspacePath(taskId);
    if (!workspacePath) {
      return { ok: false, error: 'workspace_not_bound' };
    }

    try {
      // 删除目录及其内容
      if (existsSync(workspacePath)) {
        rmSync(workspacePath, { recursive: true, force: true });
      }

      // 从映射中移除
      this._workspaces.delete(taskId);

      // 从存储中删除（如果有）
      if (this.store) {
        await this.store.delete(taskId);
      }

      // 从沙箱中注销（如果有）
      if (this.sandbox) {
        this.sandbox.unregisterWorkspace(taskId);
      }

      await this.save();

      void this.log.info('工作空间已删除', { taskId });
      return { ok: true };
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('删除工作空间失败', { taskId, error: message });
      return { ok: false, error: `delete_failed: ${message}` };
    }
  }

  /**
   * 清空工作空间内容
   * @param {string} taskId
   * @returns {Promise<{ok: boolean, error?: string}>}
   */
  async clearWorkspace(taskId) {
    const workspacePath = this.getWorkspacePath(taskId);
    if (!workspacePath) {
      return { ok: false, error: 'workspace_not_bound' };
    }

    try {
      // 确保工作空间目录存在
      if (!existsSync(workspacePath)) {
        await mkdir(workspacePath, { recursive: true });
        return { ok: true };
      }

      // 删除目录内容但保留目录
      const entries = readdirSync(workspacePath, { withFileTypes: true });
      for (const entry of entries) {
        const entryPath = path.join(workspacePath, entry.name);
        if (entry.isDirectory()) {
          rmSync(entryPath, { recursive: true, force: true });
        } else {
          await unlink(entryPath);
        }
      }

      void this.log.info('工作空间已清空', { taskId });
      return { ok: true };
    } catch (err) {
      const message =
        err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log.error('清空工作空间失败', { taskId, error: message });
      return { ok: false, error: `clear_failed: ${message}` };
    }
  }

  /**
   * 确保基础目录存在
   * @private
   */
  async _ensureBaseDirectory() {
    if (!existsSync(this.basePath)) {
      await mkdir(this.basePath, { recursive: true });
    }

    // 创建归档目录
    const archiveDir = path.join(this.basePath, '.archived');
    if (!existsSync(archiveDir)) {
      await mkdir(archiveDir, { recursive: true });
    }
  }
}
