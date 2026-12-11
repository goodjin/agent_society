/**
 * Storage Interface
 *
 * 统一的存储接口定义,支持多种存储后端(SQLite, File, Memory等)
 * 提供统一的 CRUD 操作、查询操作、批量操作和事务支持
 *
 * @module platform/services/storage/storage_interface
 */

/**
 * 查询条件接口
 */
export interface Query {
  /** 过滤条件 */
  filter?: Record<string, unknown>;
  /** 排序字段和顺序 */
  sort?: { field: string; order: 'asc' | 'desc' };
  /** 限制返回数量 */
  limit?: number;
  /** 偏移量 */
  offset?: number;
}

/**
 * 查询构建器
 */
export class QueryBuilder {
  private _query: Query = {};

  /**
   * 添加过滤条件
   * @param criteria 过滤条件
   * @returns 查询构建器实例
   */
  filter(criteria: Record<string, unknown>): this {
    this._query.filter = { ...this._query.filter, ...criteria };
    return this;
  }

  /**
   * 添加排序条件
   * @param field 排序字段
   * @param order 排序顺序
   * @returns 查询构建器实例
   */
  sort(field: string, order: 'asc' | 'desc' = 'asc'): this {
    this._query.sort = { field, order };
    return this;
  }

  /**
   * 限制返回数量
   * @param n 返回数量
   * @returns 查询构建器实例
   */
  limit(n: number): this {
    this._query.limit = n;
    return this;
  }

  /**
   * 设置偏移量
   * @param n 偏移量
   * @returns 查询构建器实例
   */
  offset(n: number): this {
    this._query.offset = n;
    return this;
  }

  /**
   * 构建查询对象
   * @returns 查询对象
   */
  build(): Query {
    return { ...this._query };
  }
}

/**
 * 事务接口
 */
export interface Transaction {
  /** 提交事务 */
  commit(): Promise<void>;
  /** 回滚事务 */
  rollback(): Promise<void>;
}

/**
 * 存储文档接口
 */
export interface StorageDocument<T = unknown> {
  /** 集合名称 */
  collection: string;
  /** 文档ID */
  id: string;
  /** 文档数据 */
  data: T;
  /** 元数据 */
  metadata: {
    /** 创建时间 */
    createdAt: Date;
    /** 更新时间 */
    updatedAt: Date;
    /** 版本号 */
    version: number;
  };
}

/**
 * 存储统计信息
 */
export interface StorageStats {
  /** 存储类型 */
  type: string;
  /** 总文档数 */
  totalDocuments: number;
  /** 集合列表 */
  collections: string[];
  /** 存储大小(字节) */
  size: number;
  /** 健康状态 */
  healthy: boolean;
}

/**
 * 统一存储接口
 * 定义所有存储适配器必须实现的基本操作
 */
export interface Storage {
  /**
   * 获取单个文档
   * @param collection 集合名称
   * @param id 文档ID
   * @returns 文档数据,不存在则返回 null
   */
  get<T>(collection: string, id: string): Promise<T | null>;

  /**
   * 设置单个文档
   * @param collection 集合名称
   * @param id 文档ID
   * @param value 文档数据
   */
  set<T>(collection: string, id: string, value: T): Promise<void>;

  /**
   * 删除单个文档
   * @param collection 集合名称
   * @param id 文档ID
   */
  delete(collection: string, id: string): Promise<void>;

  /**
   * 检查文档是否存在
   * @param collection 集合名称
   * @param id 文档ID
   * @returns 是否存在
   */
  exists(collection: string, id: string): Promise<boolean>;

  /**
   * 查询文档列表
   * @param collection 集合名称
   * @param query 查询条件
   * @returns 文档列表
   */
  find<T>(collection: string, query: Query): Promise<T[]>;

  /**
   * 统计文档数量
   * @param collection 集合名称
   * @param query 查询条件
   * @returns 文档数量
   */
  count(collection: string, query: Query): Promise<number>;

  /**
   * 批量设置文档
   * @param collection 集合名称
   * @param items 文档列表
   */
  batchSet<T>(collection: string, items: Array<{ id: string; value: T }>): Promise<void>;

  /**
   * 批量删除文档
   * @param collection 集合名称
   * @param ids 文档ID列表
   */
  batchDelete(collection: string, ids: string[]): Promise<void>;

  /**
   * 执行事务
   * @param callback 事务回调函数
   * @returns 事务执行结果
   */
  transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T>;

  /**
   * 获取存储统计信息
   * @returns 存储统计信息
   */
  getStats(): Promise<StorageStats>;
}

/**
 * 存储适配器抽象基类
 * 所有存储适配器都应该继承这个类
 */
export abstract class StorageAdapter implements Storage {
  protected _connected = false;
  protected _config: StorageConfig;

  constructor(config: StorageConfig) {
    this._config = config;
  }

  /**
   * 连接到存储后端
   */
  abstract connect(): Promise<void>;

  /**
   * 断开存储连接
   */
  abstract disconnect(): Promise<void>;

  /**
   * 健康检查
   * @returns 是否健康
   */
  abstract healthCheck(): Promise<boolean>;

  /**
   * 获取单个文档
   */
  abstract get<T>(collection: string, id: string): Promise<T | null>;

  /**
   * 设置单个文档
   */
  abstract set<T>(collection: string, id: string, value: T): Promise<void>;

  /**
   * 删除单个文档
   */
  abstract delete(collection: string, id: string): Promise<void>;

  /**
   * 检查文档是否存在
   */
  abstract exists(collection: string, id: string): Promise<boolean>;

  /**
   * 查询文档列表
   */
  abstract find<T>(collection: string, query: Query): Promise<T[]>;

  /**
   * 统计文档数量
   */
  abstract count(collection: string, query: Query): Promise<number>;

  /**
   * 批量设置文档
   */
  abstract batchSet<T>(collection: string, items: Array<{ id: string; value: T }>): Promise<void>;

  /**
   * 批量删除文档
   */
  abstract batchDelete(collection: string, ids: string[]): Promise<void>;

  /**
   * 执行事务
   */
  abstract transaction<T>(callback: (tx: Transaction) => Promise<T>): Promise<T>;

  /**
   * 获取存储统计信息
   */
  abstract getStats(): Promise<StorageStats>;

  /**
   * 检查是否已连接
   */
  get connected(): boolean {
    return this._connected;
  }

  /**
   * 获取配置
   */
  get config(): StorageConfig {
    return this._config;
  }
}

/**
 * 存储类型枚举
 */
export enum StorageType {
  /** SQLite 数据库 */
  SQLite = 'sqlite',
  /** 文件存储 */
  File = 'file',
  /** 内存存储 */
  Memory = 'memory',
}

/**
 * 存储配置接口
 */
export interface StorageConfig {
  /** 存储类型 */
  type: StorageType;
  /** 连接配置 */
  connection: {
    /** SQLite 数据库路径或文件存储目录 */
    path?: string;
    /** 数据库连接字符串(可选) */
    connectionString?: string;
  };
  /** 缓存配置 */
  cache?: {
    /** 是否启用缓存 */
    enabled?: boolean;
    /** 最大缓存大小 */
    maxSize?: number;
    /** 缓存过期时间(毫秒) */
    ttl?: number;
  };
  /** 其他选项 */
  options?: Record<string, unknown>;
}

/**
 * 存储适配器工厂函数类型
 */
export type StorageAdapterFactory = (config: StorageConfig) => StorageAdapter;

/**
 * 存储初始化错误
 */
export class StorageInitializationError extends Error {
  constructor(message: string, public readonly cause?: Error) {
    super(message);
    this.name = 'StorageInitializationError';
  }
}

/**
 * 存储操作错误
 */
export class StorageOperationError extends Error {
  constructor(
    message: string,
    public readonly operation: string,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = 'StorageOperationError';
  }
}

/**
 * 存储事务错误
 */
export class StorageTransactionError extends Error {
  constructor(message: string, public readonly cause?: Error) {
    super(message);
    this.name = 'StorageTransactionError';
  }
}
