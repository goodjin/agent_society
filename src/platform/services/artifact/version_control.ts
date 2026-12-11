// @ts-nocheck
import { readFile, writeFile, mkdir, readdir } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { createNoopModuleLogger } from "../../utils/logger/logger.js";

/**
 * 语义化版本接口
 */
interface SemanticVersion {
  major: number;
  minor: number;
  patch: number;
  preRelease?: string;
  build?: string;
}

/**
 * 依赖接口
 */
interface Dependency {
  artifactId: string;
  versionRange: string;
  optional: boolean;
}

/**
 * 工件版本接口
 */
interface ArtifactVersion {
  // 版本信息
  artifactId: string;
  version: string;
  semanticVersion: SemanticVersion;

  // 时间信息
  createdAt: Date;
  createdBy: string;

  // 内容信息
  contentHash: string;
  size: number;
  filePath: string;

  // 关系信息
  parentVersion?: string;
  dependencies: Dependency[];

  // 元数据
  tags: string[];
  description?: string;
}

/**
 * 版本元数据接口
 */
interface VersionMetadata {
  createdBy?: string;
  tags?: string[];
  description?: string;
  dependencies?: Dependency[];
}

/**
 * 版本存储索引接口
 */
interface VersionIndex {
  artifactId: string;
  versions: string[];
  currentVersion: string;
}

/**
 * 工件版本控制类
 * 负责管理工件的多版本存储、历史追踪和版本回滚
 */
export class ArtifactVersionControl {
  constructor(options) {
    this.baseDir = options.baseDir;
    this.versionsDir = path.join(this.baseDir, "versions");
    this.objectsDir = path.join(this.baseDir, "objects");
    this.indexDir = path.join(this.baseDir, "indexes");
    this.log = options.logger ?? createNoopModuleLogger();
  }

  /**
   * 确保版本控制目录结构存在
   */
  async ensureReady() {
    await mkdir(this.versionsDir, { recursive: true });
    await mkdir(this.objectsDir, { recursive: true });
    await mkdir(this.indexDir, { recursive: true });
    void this.log.debug("版本控制目录已初始化", {
      versionsDir: this.versionsDir,
      objectsDir: this.objectsDir,
      indexDir: this.indexDir
    });
  }

  /**
   * 创建新版本
   */
  async createVersion(artifactId, content, metadata = {}) {
    await this.ensureReady();

    // 获取当前版本
    const currentIndex = await this._loadIndex(artifactId);
    const currentVersion = currentIndex?.currentVersion
      ? this._parseVersion(currentIndex.currentVersion)
      : { major: 0, minor: 0, patch: 0 };

    // 生成新版本号（默认为 patch）
    const newVersion = this._incrementVersion(currentVersion, "patch");
    const versionString = this._formatVersion(newVersion);

    // 计算内容哈希
    const contentHash = this._computeHash(content);

    // 保存内容到对象存储
    const objectPath = await this._storeContent(artifactId, versionString, content);

    // 创建版本记录
    const version = {
      artifactId,
      version: versionString,
      semanticVersion: newVersion,
      createdAt: new Date(),
      createdBy: metadata.createdBy || "system",
      contentHash,
      size: this._computeSize(content),
      filePath: objectPath,
      parentVersion: currentIndex?.currentVersion,
      dependencies: metadata.dependencies || [],
      tags: metadata.tags || [],
      description: metadata.description,
      content: content  // 包含内容字段
    };

    // 保存版本元数据
    await this._saveVersionMetadata(version);

    // 更新索引
    await this._updateIndex(artifactId, versionString);

    void this.log.info("创建新版本", {
      artifactId,
      version: versionString,
      hash: contentHash.substring(0, 8)
    });

    return version;
  }

  /**
   * 获取指定版本
   */
  async getVersion(artifactId, version) {
    await this.ensureReady();

    const versionPath = path.join(this.versionsDir, artifactId, `${version}.json`);

    try {
      const raw = await readFile(versionPath, "utf8");
      const versionData = JSON.parse(raw);
      versionData.createdAt = new Date(versionData.createdAt);

      // 读取内容
      let content;
      try {
        const rawContent = await readFile(versionData.filePath, "utf8");
        try {
          content = JSON.parse(rawContent);
        } catch {
          content = rawContent;
        }
      } catch (contentErr) {
        void this.log.warn("无法读取版本内容", { filePath: versionData.filePath });
        content = null;
      }

      void this.log.debug("读取版本成功", { artifactId, version });
      return { ...versionData, content };
    } catch (err) {
      if (err && typeof err === "object" && err.code === "ENOENT") {
        void this.log.warn("版本不存在", { artifactId, version });
        return null;
      }
      throw err;
    }
  }

  /**
   * 获取当前版本
   */
  async getCurrentVersion(artifactId) {
    const index = await this._loadIndex(artifactId);
    if (!index?.currentVersion) {
      return null;
    }
    return await this.getVersion(artifactId, index.currentVersion);
  }

  /**
   * 获取版本历史
   */
  async getHistory(artifactId) {
    await this.ensureReady();

    const index = await this._loadIndex(artifactId);
    if (!index) {
      return [];
    }

    const versions = [];
    for (const version of index.versions) {
      const versionData = await this.getVersion(artifactId, version);
      if (versionData) {
        versions.push(versionData);
      }
    }

    // 按创建时间排序
    versions.sort((a, b) => a.createdAt - b.createdAt);

    void this.log.debug("获取版本历史", { artifactId, count: versions.length });
    return versions;
  }

  /**
   * 比较两个版本
   * @returns {number} -1: v1 < v2, 0: v1 == v2, 1: v1 > v2
   */
  compareVersions(v1, v2) {
    const parsed1 = this._parseVersion(v1);
    const parsed2 = this._parseVersion(v2);

    if (parsed1.major !== parsed2.major) {
      return parsed1.major > parsed2.major ? 1 : -1;
    }
    if (parsed1.minor !== parsed2.minor) {
      return parsed1.minor > parsed2.minor ? 1 : -1;
    }
    if (parsed1.patch !== parsed2.patch) {
      return parsed1.patch > parsed2.patch ? 1 : -1;
    }
    return 0;
  }

  /**
   * 回滚到指定版本
   */
  async rollback(artifactId, version) {
    await this.ensureReady();

    // 验证目标版本存在
    const targetVersion = await this.getVersion(artifactId, version);
    if (!targetVersion) {
      throw new Error(`版本 ${version} 不存在`);
    }

    // 创建一个新版本，内容与目标版本相同
    const newVersion = await this.createVersion(
      artifactId,
      targetVersion.content,
      {
        createdBy: "rollback",
        description: `回滚到版本 ${version}`,
        tags: ["rollback"],
        dependencies: targetVersion.dependencies
      }
    );

    void this.log.info("版本回滚完成", {
      artifactId,
      fromVersion: version,
      toVersion: newVersion.version
    });

    return newVersion;
  }

  /**
   * 删除指定版本
   */
  async deleteVersion(artifactId, version) {
    await this.ensureReady();

    const index = await this._loadIndex(artifactId);
    if (!index || !index.versions.includes(version)) {
      throw new Error(`版本 ${version} 不存在`);
    }

    // 不能删除当前版本
    if (index.currentVersion === version) {
      throw new Error("不能删除当前版本");
    }

    // 删除版本元数据文件
    const versionPath = path.join(this.versionsDir, artifactId, `${version}.json`);
    try {
      await readFile(versionPath); // 确认文件存在
      // 实际删除可以在这里实现，但为了安全起见，暂时只从索引中移除
    } catch (err) {
      // 文件不存在，继续
    }

    // 从索引中移除
    index.versions = index.versions.filter(v => v !== version);
    await this._saveIndex(artifactId, index);

    void this.log.info("删除版本", { artifactId, version });
  }

  /**
   * 递增版本号
   */
  _incrementVersion(version, type = "patch") {
    const newVersion = { ...version };

    switch (type) {
      case "major":
        newVersion.major++;
        newVersion.minor = 0;
        newVersion.patch = 0;
        break;
      case "minor":
        newVersion.minor++;
        newVersion.patch = 0;
        break;
      case "patch":
        newVersion.patch++;
        break;
    }

    delete newVersion.preRelease;
    delete newVersion.build;

    return newVersion;
  }

  /**
   * 格式化版本号为字符串
   */
  _formatVersion(version) {
    let str = `${version.major}.${version.minor}.${version.patch}`;
    if (version.preRelease) {
      str += `-${version.preRelease}`;
    }
    if (version.build) {
      str += `+${version.build}`;
    }
    return str;
  }

  /**
   * 解析版本字符串
   */
  _parseVersion(versionStr) {
    const match = versionStr.match(/^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z-]+))?(?:\+([0-9A-Za-z-]+))?$/);

    if (!match) {
      throw new Error(`无效的版本号: ${versionStr}`);
    }

    return {
      major: parseInt(match[1], 10),
      minor: parseInt(match[2], 10),
      patch: parseInt(match[3], 10),
      preRelease: match[4],
      build: match[5]
    };
  }

  /**
   * 计算内容哈希
   */
  _computeHash(content) {
    const str = typeof content === "string" ? content : JSON.stringify(content);
    return createHash("sha256").update(str).digest("hex");
  }

  /**
   * 计算内容大小
   */
  _computeSize(content) {
    const str = typeof content === "string" ? content : JSON.stringify(content);
    return Buffer.byteLength(str, "utf8");
  }

  /**
   * 存储内容到对象存储
   */
  async _storeContent(artifactId, version, content) {
    const hash = this._computeHash(content);
    const objectDir = path.join(this.objectsDir, hash.substring(0, 2));
    await mkdir(objectDir, { recursive: true });

    const objectPath = path.join(objectDir, hash);
    const data = typeof content === "string" ? content : JSON.stringify(content, null, 2);

    await writeFile(objectPath, data, "utf8");

    void this.log.debug("存储内容对象", { hash: hash.substring(0, 8) });
    return objectPath;
  }

  /**
   * 从对象存储加载内容
   */
  async _loadContent(filePath) {
    const raw = await readFile(filePath, "utf8");
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }

  /**
   * 保存版本元数据
   */
  async _saveVersionMetadata(version) {
    const artifactDir = path.join(this.versionsDir, version.artifactId);
    await mkdir(artifactDir, { recursive: true });

    const versionPath = path.join(artifactDir, `${version.version}.json`);
    const dataToSave = { ...version };
    dataToSave.createdAt = version.createdAt.toISOString();

    await writeFile(versionPath, JSON.stringify(dataToSave, null, 2), "utf8");

    void this.log.debug("保存版本元数据", {
      artifactId: version.artifactId,
      version: version.version
    });
  }

  /**
   * 加载版本索引
   */
  async _loadIndex(artifactId) {
    const indexPath = path.join(this.indexDir, `${artifactId}.json`);

    try {
      const raw = await readFile(indexPath, "utf8");
      return JSON.parse(raw);
    } catch (err) {
      if (err && typeof err === "object" && err.code === "ENOENT") {
        return null;
      }
      throw err;
    }
  }

  /**
   * 保存版本索引
   */
  async _saveIndex(artifactId, index) {
    const indexPath = path.join(this.indexDir, `${artifactId}.json`);
    await writeFile(indexPath, JSON.stringify(index, null, 2), "utf8");
  }

  /**
   * 更新版本索引
   */
  async _updateIndex(artifactId, version) {
    let index = await this._loadIndex(artifactId);

    if (!index) {
      index = {
        artifactId,
        versions: [],
        currentVersion: version
      };
    }

    if (!index.versions.includes(version)) {
      index.versions.push(version);
    }
    index.currentVersion = version;

    await this._saveIndex(artifactId, index);
  }

  /**
   * 获取所有工件列表
   */
  async listArtifacts() {
    await this.ensureReady();

    const files = await readdir(this.indexDir);
    const artifactIds = files
      .filter(f => f.endsWith(".json"))
      .map(f => f.slice(0, -5));

    void this.log.debug("列出所有工件", { count: artifactIds.length });
    return artifactIds;
  }
}

export { ArtifactVersion, SemanticVersion, Dependency, VersionMetadata, VersionIndex };
