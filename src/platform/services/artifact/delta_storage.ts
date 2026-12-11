// @ts-nocheck
import { readFile, writeFile, mkdir, unlink } from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { createNoopModuleLogger } from "../../utils/logger/logger.js";

/**
 * 差异操作接口
 */
interface DiffOperation {
  type: "add" | "remove" | "replace" | "move";
  path?: string;
  from?: string;
  to?: string;
  value?: any;
  oldValue?: any;
}

/**
 * 增量接口
 */
interface Delta {
  baseVersion: string;
  operations: DiffOperation[];
  checksum: string;
  deltaPath: string;
  createdAt: Date;
  size: number;
}

/**
 * 引用计数信息
 */
interface RefCount {
  hash: string;
  count: number;
  size: number;
  paths: string[];
}

/**
 * 增量存储类
 * 负责增量存储和去重优化
 */
export class DeltaStorage {
  constructor(options) {
    this.baseDir = options.baseDir;
    this.deltasDir = path.join(this.baseDir, "deltas");
    this.objectsDir = path.join(this.baseDir, "objects");
    this.refsDir = path.join(this.baseDir, "refs");
    this.log = options.logger ?? createNoopModuleLogger();

    // 引用计数缓存
    this.refCounts = new Map();
  }

  /**
   * 确保目录结构存在
   */
  async ensureReady() {
    await mkdir(this.deltasDir, { recursive: true });
    await mkdir(this.objectsDir, { recursive: true });
    await mkdir(this.refsDir, { recursive: true });

    // 加载引用计数
    await this._loadRefCounts();

    void this.log.debug("增量存储目录已初始化", {
      deltasDir: this.deltasDir,
      objectsDir: this.objectsDir,
      refsDir: this.refsDir
    });
  }

  /**
   * 计算两个内容之间的差异
   */
  computeDiff(oldContent, newContent) {
    const operations = [];

    // 简化的差异算法
    // 对于对象：递归比较属性
    // 对于数组：逐元素比较
    // 对于其他类型：整体替换
    if (this._isObject(oldContent) && this._isObject(newContent)) {
      const oldKeys = Object.keys(oldContent);
      const newKeys = Object.keys(newContent);

      // 检测删除的属性
      for (const key of oldKeys) {
        if (!newKeys.includes(key)) {
          operations.push({
            type: "remove",
            path: key,
            oldValue: oldContent[key]
          });
        }
      }

      // 检测新增和修改的属性
      for (const key of newKeys) {
        if (!oldKeys.includes(key)) {
          operations.push({
            type: "add",
            path: key,
            value: newContent[key]
          });
        } else if (!this._isEqual(oldContent[key], newContent[key])) {
          operations.push({
            type: "replace",
            path: key,
            oldValue: oldContent[key],
            value: newContent[key]
          });
        }
      }
    } else if (Array.isArray(oldContent) && Array.isArray(newContent)) {
      // 数组差异
      const maxLen = Math.max(oldContent.length, newContent.length);

      for (let i = 0; i < maxLen; i++) {
        if (i >= oldContent.length) {
          operations.push({
            type: "add",
            path: `[${i}]`,
            value: newContent[i]
          });
        } else if (i >= newContent.length) {
          operations.push({
            type: "remove",
            path: `[${i}]`,
            oldValue: oldContent[i]
          });
        } else if (!this._isEqual(oldContent[i], newContent[i])) {
          operations.push({
            type: "replace",
            path: `[${i}]`,
            oldValue: oldContent[i],
            value: newContent[i]
          });
        }
      }
    } else {
      // 完全不同的类型或值
      operations.push({
        type: "replace",
        oldValue: oldContent,
        value: newContent
      });
    }

    return operations;
  }

  /**
   * 应用差异到基础内容
   */
  applyDelta(baseContent, delta) {
    let content = this._deepClone(baseContent);

    for (const op of delta.operations) {
      const result = this._applyOperation(content, op);
      if (result !== undefined) {
        content = result;
      }
    }

    return content;
  }

  /**
   * 应用单个操作
   */
  _applyOperation(content, operation) {
    switch (operation.type) {
      case "add":
        return this._applyAdd(content, operation);

      case "remove":
        return this._applyRemove(content, operation);

      case "replace":
        return this._applyReplace(content, operation);

      case "move":
        return this._applyMove(content, operation);

      default:
        throw new Error(`未知操作类型: ${operation.type}`);
    }
  }

  /**
   * 应用替换操作
   */
  _applyReplace(content, operation) {
    if (operation.path) {
      if (this._isObject(content)) {
        const result = { ...content };
        result[operation.path] = operation.value;
        return result;
      }
    }
    // 如果没有路径，替换整个内容
    return operation.value;
  }

  /**
   * 应用添加操作
   */
  _applyAdd(content, operation) {
    if (this._isObject(content) && operation.path) {
      const result = { ...content };
      result[operation.path] = operation.value;
      return result;
    }

    if (Array.isArray(content) && operation.path) {
      const match = operation.path.match(/\[(\d+)\]/);
      if (match) {
        const index = parseInt(match[1], 10);
        const result = [...content];
        result.splice(index, 0, operation.value);
        return result;
      }
    }

    return content;
  }

  /**
   * 应用删除操作
   */
  _applyRemove(content, operation) {
    if (this._isObject(content) && operation.path) {
      const result = { ...content };
      delete result[operation.path];
      return result;
    }

    if (Array.isArray(content) && operation.path) {
      const match = operation.path.match(/\[(\d+)\]/);
      if (match) {
        const index = parseInt(match[1], 10);
        const result = [...content];
        result.splice(index, 1);
        return result;
      }
    }

    return content;
  }

  /**
   * 应用移动操作
   */
  _applyMove(content, operation) {
    // 简化实现：暂不支持
    return content;
  }

  /**
   * 保存增量到文件
   */
  async saveDelta(artifactId, baseVersion, newVersion, oldContent, newContent) {
    await this.ensureReady();

    // 计算差异
    const operations = this.computeDiff(oldContent, newContent);

    // 计算校验和
    const checksum = this._computeDeltaChecksum(operations);

    // 构建增量对象
    const delta = {
      baseVersion,
      operations,
      checksum,
      deltaPath: "",
      createdAt: new Date(),
      size: this._computeDeltaSize(operations)
    };

    // 保存增量文件
    const artifactDeltaDir = path.join(this.deltasDir, artifactId);
    await mkdir(artifactDeltaDir, { recursive: true });

    const deltaFileName = `${baseVersion}_to_${newVersion}_${checksum.substring(0, 8)}.json`;
    const deltaPath = path.join(artifactDeltaDir, deltaFileName);

    const dataToSave = { ...delta };
    dataToSave.createdAt = delta.createdAt.toISOString();

    await writeFile(deltaPath, JSON.stringify(dataToSave, null, 2), "utf8");
    delta.deltaPath = deltaPath;

    void this.log.info("保存增量", {
      artifactId,
      baseVersion,
      newVersion,
      operationCount: operations.length,
      size: delta.size
    });

    return delta;
  }

  /**
   * 从文件加载增量
   */
  async loadDelta(deltaPath) {
    const raw = await readFile(deltaPath, "utf8");
    const delta = JSON.parse(raw);
    delta.createdAt = new Date(delta.createdAt);
    return delta;
  }

  /**
   * 存储内容（使用内容寻址和去重）
   */
  async storeContent(content) {
    await this.ensureReady();

    // 计算内容哈希
    const hash = this._computeHash(content);
    const objectPath = path.join(this.objectsDir, hash.substring(0, 2), hash);

    // 检查对象是否已存在
    let isNewObject = false;
    try {
      await readFile(objectPath);
      void this.log.debug("对象已存在（去重）", { hash: hash.substring(0, 8) });
    } catch (err) {
      // 对象不存在，创建新对象
      if (err && typeof err === "object" && err.code === "ENOENT") {
        const objectDir = path.dirname(objectPath);
        await mkdir(objectDir, { recursive: true });

        const data = typeof content === "string" ? content : JSON.stringify(content);
        await writeFile(objectPath, data, "utf8");

        isNewObject = true;
        void this.log.debug("创建新对象", { hash: hash.substring(0, 8) });
      } else {
        throw err;
      }
    }

    // 更新引用计数
    await this._incrementRef(hash, objectPath, isNewObject);

    return { hash, path: objectPath };
  }

  /**
   * 删除内容（减少引用计数）
   */
  async deleteContent(hash) {
    await this.ensureReady();

    const refCount = await this._decrementRef(hash);

    if (refCount === 0) {
      // 没有引用了，可以删除对象
      const objectPath = path.join(this.objectsDir, hash.substring(0, 2), hash);
      try {
        await unlink(objectPath);
        void this.log.info("删除无引用对象", { hash: hash.substring(0, 8) });
      } catch (err) {
        void this.log.warn("删除对象失败", { hash: hash.substring(0, 8), error: err.message });
      }
    }

    return refCount;
  }

  /**
   * 垃圾回收：删除所有无引用的对象
   */
  async garbageCollect() {
    await this.ensureReady();

    let deletedCount = 0;
    let savedSpace = 0;

    for (const [hash, refInfo] of this.refCounts.entries()) {
      if (refInfo.count === 0) {
        const objectPath = path.join(this.objectsDir, hash.substring(0, 2), hash);
        try {
          const stats = await readFile(objectPath);
          savedSpace += stats.length;
          await unlink(objectPath);
          deletedCount++;
        } catch (err) {
          // 文件可能已被删除
        }

        this.refCounts.delete(hash);
      }
    }

    // 保存更新后的引用计数
    await this._saveRefCounts();

    void this.log.info("垃圾回收完成", {
      deletedCount,
      savedSpace
    });

    return { deletedCount, savedSpace };
  }

  /**
   * 获取存储统计信息
   */
  async getStats() {
    await this.ensureReady();

    let totalObjects = 0;
    let totalSize = 0;
    let dedupSaved = 0;

    for (const [hash, refInfo] of this.refCounts.entries()) {
      totalObjects++;
      totalSize += refInfo.size;

      if (refInfo.count > 1) {
        dedupSaved += refInfo.size * (refInfo.count - 1);
      }
    }

    return {
      totalObjects,
      totalSize,
      dedupSaved,
      uniqueObjects: this.refCounts.size
    };
  }

  /**
   * 判断是否为对象
   */
  _isObject(value) {
    return typeof value === "object" && value !== null && !Array.isArray(value);
  }

  /**
   * 深度比较两个值是否相等
   */
  _isEqual(a, b) {
    if (a === b) return true;

    if (this._isObject(a) && this._isObject(b)) {
      const keysA = Object.keys(a);
      const keysB = Object.keys(b);

      if (keysA.length !== keysB.length) return false;

      for (const key of keysA) {
        if (!keysB.includes(key)) return false;
        if (!this._isEqual(a[key], b[key])) return false;
      }

      return true;
    }

    if (Array.isArray(a) && Array.isArray(b)) {
      if (a.length !== b.length) return false;

      for (let i = 0; i < a.length; i++) {
        if (!this._isEqual(a[i], b[i])) return false;
      }

      return true;
    }

    return false;
  }

  /**
   * 深度克隆对象
   */
  _deepClone(obj) {
    if (obj === null || typeof obj !== "object") {
      return obj;
    }

    if (Array.isArray(obj)) {
      return obj.map(item => this._deepClone(item));
    }

    const cloned = {};
    for (const key of Object.keys(obj)) {
      cloned[key] = this._deepClone(obj[key]);
    }

    return cloned;
  }

  /**
   * 计算哈希
   */
  _computeHash(content) {
    const str = typeof content === "string" ? content : JSON.stringify(content);
    return createHash("sha256").update(str).digest("hex");
  }

  /**
   * 计算增量校验和
   */
  _computeDeltaChecksum(operations) {
    const str = JSON.stringify(operations);
    return createHash("sha256").update(str).digest("hex");
  }

  /**
   * 计算增量大小
   */
  _computeDeltaSize(operations) {
    const str = JSON.stringify(operations);
    return Buffer.byteLength(str, "utf8");
  }

  /**
   * 增加引用计数
   */
  async _incrementRef(hash, objectPath, isNewObject = false) {
    if (!this.refCounts.has(hash)) {
      // 如果是新对象，需要获取文件大小
      let size = 0;
      if (isNewObject) {
        try {
          const stats = await readFile(objectPath);
          size = stats.length;
        } catch (err) {
          // 忽略错误
        }
      }

      this.refCounts.set(hash, {
        hash,
        count: 0,
        size,
        paths: []
      });
    }

    const refInfo = this.refCounts.get(hash);
    refInfo.count++;
    if (!refInfo.paths.includes(objectPath)) {
      refInfo.paths.push(objectPath);
    }

    await this._saveRefCounts();
  }

  /**
   * 减少引用计数
   */
  async _decrementRef(hash) {
    if (!this.refCounts.has(hash)) {
      return 0;
    }

    const refInfo = this.refCounts.get(hash);
    refInfo.count = Math.max(0, refInfo.count - 1);

    await this._saveRefCounts();

    return refInfo.count;
  }

  /**
   * 加载引用计数
   */
  async _loadRefCounts() {
    const refCountsPath = path.join(this.refsDir, "counts.json");

    try {
      const raw = await readFile(refCountsPath, "utf8");
      const data = JSON.parse(raw);
      this.refCounts = new Map(Object.entries(data));
      void this.log.debug("加载引用计数", { count: this.refCounts.size });
    } catch (err) {
      if (err && typeof err === "object" && err.code === "ENOENT") {
        this.refCounts = new Map();
      } else {
        throw err;
      }
    }
  }

  /**
   * 保存引用计数
   */
  async _saveRefCounts() {
    const refCountsPath = path.join(this.refsDir, "counts.json");
    const data = Object.fromEntries(this.refCounts);
    await writeFile(refCountsPath, JSON.stringify(data, null, 2), "utf8");
  }
}

export { Delta, DiffOperation, RefCount };
