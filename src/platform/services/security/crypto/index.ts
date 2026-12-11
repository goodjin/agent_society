// @ts-nocheck
/**
 * 加密服务模块入口
 * @module security/crypto
 */

export * from './types.js';
export * from './encryption_provider.js';
export * from './key_manager.js';
export * from './password_hasher.js';
export * from './tls_config.js';

// 重新导出常用创建函数
export {
  createEncryptionProvider,
  EncryptionProvider,
  ENCRYPTION_ALGORITHMS
} from './encryption_provider.js';

export {
  createKeyManager,
  KeyManager
} from './key_manager.js';

export {
  createPasswordHasher,
  PasswordHasher,
  hashPassword,
  verifyPassword
} from './password_hasher.js';

export {
  createTLSConfig,
  TLSConfig,
  getRecommendedTLSConfig
} from './tls_config.js';
