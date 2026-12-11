/**
 * 加密系统类型定义
 * @module security/crypto/types
 */

/**
 * 加密数据结构
 */
export interface EncryptedData {
  /** 加密算法名称 */
  algorithm: string;
  /** 初始化向量 (IV) 或 Nonce */
  iv: Buffer;
  /** 密文数据 */
  ciphertext: Buffer;
  /** 认证标签 (GCM 模式) */
  authTag?: Buffer;
  /** 加密时间戳 */
  timestamp: number;
}

/**
 * 密钥接口
 */
export interface Key {
  /** 密钥唯一标识 */
  id: string;
  /** 密钥算法 */
  algorithm: string;
  /** 密钥数据 */
  key: Buffer;
  /** 密钥类型 (对称/非对称) */
  type: 'symmetric' | 'asymmetric';
  /** 公钥 (非对称加密) */
  publicKey?: Buffer;
  /** 私钥 (非对称加密) */
  privateKey?: Buffer;
  /** 密钥创建时间 */
  createdAt: number;
  /** 密钥过期时间 */
  expiresAt?: number;
  /** 密钥元数据 */
  metadata?: Record<string, any>;
}

/**
 * 密钥生成选项
 */
export interface KeyGenerationOptions {
  /** 密钥算法 */
  algorithm?: string;
  /** 密钥长度 (位) */
  keyLength?: number;
  /** 密钥用途 */
  usage?: KeyUsage[];
  /** 是否可导出 */
  extractable?: boolean;
  /** 过期时间 (秒) */
  expiresIn?: number;
}

/**
 * 密钥用途
 */
export type KeyUsage = 'encrypt' | 'decrypt' | 'sign' | 'verify' | 'deriveKey' | 'deriveBits';

/**
 * 加密算法选项
 */
export interface EncryptionOptions {
  /** 算法名称 */
  algorithm?: string;
  /** 是否使用认证加密 */
  authenticated?: boolean;
  /** 附加认证数据 (AAD) */
  aad?: Buffer;
}

/**
 * 密码哈希选项
 */
export interface HashOptions {
  /** 哈希算法 */
  algorithm?: 'bcrypt' | 'argon2';
  /** 盐值长度 */
  saltLength?: number;
  /** 迭代次数 (PBKDF2) */
  iterations?: number;
  /** 内存成本 (Argon2) */
  memoryCost?: number;
  /** 时间成本 (Argon2) */
  timeCost?: number;
  /** 并行度 (Argon2) */
  parallelism?: number;
}

/**
 * 密码策略
 */
export interface PasswordPolicy {
  /** 最小长度 */
  minLength?: number;
  /** 最大长度 */
  maxLength?: number;
  /** 是否需要大写字母 */
  requireUppercase?: boolean;
  /** 是否需要小写字母 */
  requireLowercase?: boolean;
  /** 是否需要数字 */
  requireNumbers?: boolean;
  /** 是否需要特殊字符 */
  requireSpecialChars?: boolean;
  /** 禁止的常见密码 */
  forbiddenPasswords?: string[];
}

/**
 * TLS 配置选项
 */
export interface TLSConfigOptions {
  /** 是否强制 HTTPS */
  forceHTTPS?: boolean;
  /** HTTP 到 HTTPS 重定向端口 */
  redirectPort?: number;
  /** TLS 协议版本 */
  minVersion?: 'TLSv1.2' | 'TLSv1.3';
  /** 加密套件 */
  ciphers?: string[];
  /** 是否请求客户端证书 */
  requestCert?: boolean;
  /** 是否拒绝未授权客户端 */
  rejectUnauthorized?: boolean;
  /** 证书文件路径 */
  certPath?: string;
  /** 私钥文件路径 */
  keyPath?: string;
  /** CA 证书路径 */
  caPath?: string;
}

/**
 * 密钥存储选项
 */
export interface KeyStorageOptions {
  /** 存储类型 */
  type?: 'memory' | 'file';
  /** 存储路径 (文件存储) */
  path?: string;
  /** 是否加密存储的密钥 */
  encryptStoredKeys?: boolean;
  /** 密钥加密主密钥路径 */
  masterKeyPath?: string;
}

/**
 * 密钥轮换选项
 */
export interface KeyRotationOptions {
  /** 保留旧密钥 */
  keepOldKey?: boolean;
  /** 旧密钥保留时间 (秒) */
  oldKeyTTL?: number;
  /** 是否重新加密所有数据 */
  reencryptData?: boolean;
}
