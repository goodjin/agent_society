/**
 * Storage Module Index
 *
 * 统一导出存储模块的所有公共接口
 *
 * @module platform/services/storage
 */

// 核心接口
export type {
  Storage,
  StorageConfig,
  StorageStats,
  Query,
  Transaction,
  StorageDocument,
  StorageType,
} from './storage_interface.js';

export {
  QueryBuilder,
  StorageAdapter,
  StorageInitializationError,
  StorageOperationError,
  StorageTransactionError,
} from './storage_interface.js';

// 适配器
export { SQLiteAdapter } from './adapters/sqlite_adapter.js';
export { FileStorageAdapter } from './adapters/file_adapter.js';

// 缓存管理
export {
  CacheManager,
  CachedStorage,
  type CacheConfig,
  type CacheStats,
} from './cache_manager.js';

// 存储管理器
export {
  StorageManager,
  UnifiedStorage,
  type StorageManagerConfig,
  type StorageRoute,
  DEFAULT_ROUTES,
} from './storage_manager.js';
