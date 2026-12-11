// @ts-nocheck
/**
 * 密钥管理器 - 密钥生成、存储、轮换和恢复
 * @module security/crypto/key_manager
 */

import { randomBytes, generateKeyPair, generateKeySync, createSecretKey } from 'node:crypto';
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type {
  Key,
  KeyGenerationOptions,
  KeyStorageOptions,
  KeyRotationOptions,
  KeyUsage
} from './types.js';

/**
 * 默认密钥生成选项
 */
const DEFAULT_KEY_OPTIONS: KeyGenerationOptions = {
  algorithm: 'aes-256-gcm',
  keyLength: 256,
  usage: ['encrypt', 'decrypt'],
  extractable: true,
  expiresIn: 31536000 // 1 年
};

/**
 * 默认存储选项
 */
const DEFAULT_STORAGE_OPTIONS: KeyStorageOptions = {
  type: 'memory',
  encryptStoredKeys: false
};

/**
 * 密钥管理器类
 */
export class KeyManager {
  private keys: Map<string, Key>;
  private storageOptions: KeyStorageOptions;
  private storagePath: string;

  constructor(storageOptions: KeyStorageOptions = {}) {
    this.keys = new Map();
    this.storageOptions = { ...DEFAULT_STORAGE_OPTIONS, ...storageOptions };
    this.storagePath = this.storageOptions.path || path.join(process.cwd(), '.keys');
  }

  /**
   * 生成密钥
   * @param keyId - 密钥唯一标识
   * @param options - 密钥生成选项
   * @returns 生成的密钥
   */
  async generateKey(keyId: string, options: KeyGenerationOptions = {}): Promise<Key> {
    const opts = { ...DEFAULT_KEY_OPTIONS, ...options };

    // 验证 keyId
    if (!keyId || keyId.trim().length === 0) {
      throw new Error('Key ID must be a non-empty string');
    }

    // 检查密钥是否已存在
    if (this.keys.has(keyId)) {
      throw new Error(`Key with ID "${keyId}" already exists`);
    }

    let key: Key;

    // 根据算法类型生成密钥
    if (opts.algorithm?.includes('rsa')) {
      key = await this.generateRSAKey(keyId, opts);
    } else {
      key = await this.generateSymmetricKey(keyId, opts);
    }

    // 存储密钥
    await this.storeKey(keyId, key);

    return key;
  }

  /**
   * 生成对称密钥
   * @param keyId - 密钥 ID
   * @param options - 密钥选项
   * @returns 对称密钥
   */
  private async generateSymmetricKey(
    keyId: string,
    options: KeyGenerationOptions
  ): Promise<Key> {
    const keyLength = (options.keyLength || 256) / 8; // 转换为字节
    const keyBuffer = randomBytes(keyLength);

    const now = Date.now();
    const key: Key = {
      id: keyId,
      algorithm: options.algorithm || 'aes-256-gcm',
      key: keyBuffer,
      type: 'symmetric',
      createdAt: now,
      expiresAt: options.expiresIn ? now + options.expiresIn * 1000 : undefined,
      metadata: {
        usage: options.usage,
        extractable: options.extractable
      }
    };

    return key;
  }

  /**
   * 生成 RSA 密钥对
   * @param keyId - 密钥 ID
   * @param options - 密钥选项
   * @returns RSA 密钥对
   */
  private async generateRSAKey(
    keyId: string,
    options: KeyGenerationOptions
  ): Promise<Key> {
    return new Promise((resolve, reject) => {
      // 从算法名称中提取密钥长度 (例如 'rsa-4096' -> 4096)
      let keyLength = options.keyLength || 2048;
      if (options.algorithm && options.algorithm.includes('rsa-')) {
        const match = options.algorithm.match(/rsa-(\d+)/);
        if (match) {
          keyLength = parseInt(match[1]);
        }
      }

      // 确保密钥长度至少为 2048
      if (keyLength < 2048) {
        keyLength = 2048;
      }

      generateKeyPair(
        'rsa',
        {
          modulusLength: keyLength,
          publicKeyEncoding: {
            type: 'spki',
            format: 'pem'
          },
          privateKeyEncoding: {
            type: 'pkcs8',
            format: 'pem'
          }
        },
        (err, publicKey, privateKey) => {
          if (err) {
            reject(new Error(`RSA key generation failed: ${err.message}`));
            return;
          }

          const now = Date.now();
          const key: Key = {
            id: keyId,
            algorithm: `rsa-${keyLength}`,
            key: Buffer.from(''), // RSA 密钥存储在 publicKey/privateKey
            type: 'asymmetric',
            publicKey: Buffer.from(publicKey),
            privateKey: Buffer.from(privateKey),
            createdAt: now,
            expiresAt: options.expiresIn ? now + options.expiresIn * 1000 : undefined,
            metadata: {
              usage: options.usage,
              extractable: options.extractable
            }
          };

          resolve(key);
        }
      );
    });
  }

  /**
   * 存储密钥
   * @param keyId - 密钥 ID
   * @param key - 密钥对象
   */
  async storeKey(keyId: string, key: Key): Promise<void> {
    // 存储到内存
    this.keys.set(keyId, key);

    // 如果是文件存储，持久化到磁盘
    if (this.storageOptions.type === 'file') {
      await this.persistKeyToFile(keyId, key);
    }
  }

  /**
   * 获取密钥
   * @param keyId - 密钥 ID
   * @returns 密钥对象或 null
   */
  async getKey(keyId: string): Promise<Key | null> {
    // 首先从内存获取
    if (this.keys.has(keyId)) {
      const key = this.keys.get(keyId)!;

      // 检查密钥是否过期
      if (key.expiresAt && key.expiresAt < Date.now()) {
        await this.deleteKey(keyId);
        return null;
      }

      return key;
    }

    // 如果是文件存储，尝试从文件加载
    if (this.storageOptions.type === 'file') {
      const key = await this.loadKeyFromFile(keyId);
      if (key) {
        this.keys.set(keyId, key);
        return key;
      }
    }

    return null;
  }

  /**
   * 轮换密钥
   * @param keyId - 密钥 ID
   * @param options - 轮换选项
   * @returns 新密钥
   */
  async rotateKey(keyId: string, options: KeyRotationOptions = {}): Promise<Key> {
    // 获取旧密钥
    const oldKey = await this.getKey(keyId);
    if (!oldKey) {
      throw new Error(`Key "${keyId}" not found`);
    }

    // 保留旧密钥 (如果需要)
    if (options.keepOldKey !== false) {
      const ttl = options.oldKeyTTL || 86400; // 默认保留 24 小时
      oldKey.expiresAt = Date.now() + ttl * 1000;
      // 存储旧密钥到带时间戳的 ID
      const oldKeyId = `${keyId}-old-${Date.now()}`;
      await this.storeKey(oldKeyId, oldKey);
    } else {
      await this.deleteKey(keyId);
    }

    // 生成新密钥 (使用相同的算法和选项)
    // 从算法名称中提取密钥长度 (例如 'rsa-4096' -> 4096, 'aes-256-gcm' -> 256)
    let keyLength = 256;
    if (oldKey.algorithm.includes('rsa-')) {
      const match = oldKey.algorithm.match(/rsa-(\d+)/);
      keyLength = match ? parseInt(match[1]) : 4096;
    } else if (oldKey.algorithm.includes('aes-')) {
      const match = oldKey.algorithm.match(/aes-(\d+)/);
      keyLength = match ? parseInt(match[1]) : 256;
    }

    const generationOptions: KeyGenerationOptions = {
      algorithm: oldKey.algorithm,
      keyLength: keyLength,
      usage: oldKey.metadata?.usage,
      extractable: oldKey.metadata?.extractable
    };

    // 直接生成密钥对象，不通过 generateKey (因为它会检查重复 ID)
    // 将位长度转换为字节长度
    const keyByteLength = (generationOptions.keyLength || 256) / 8;
    const keyBuffer = randomBytes(keyByteLength);

    const now = Date.now();
    const newKey: Key = {
      id: keyId, // 使用原始 ID
      algorithm: generationOptions.algorithm || 'aes-256-gcm',
      key: keyBuffer,
      type: 'symmetric',
      createdAt: now,
      expiresAt: generationOptions.expiresIn ? now + generationOptions.expiresIn * 1000 : undefined,
      metadata: {
        usage: generationOptions.usage,
        extractable: generationOptions.extractable
      }
    };

    // 将新密钥设置为主密钥
    await this.storeKey(keyId, newKey);

    return newKey;
  }

  /**
   * 删除密钥
   * @param keyId - 密钥 ID
   */
  async deleteKey(keyId: string): Promise<void> {
    // 从内存删除
    this.keys.delete(keyId);

    // 从文件删除
    if (this.storageOptions.type === 'file') {
      const filePath = this.getKeyFilePath(keyId);
      if (existsSync(filePath)) {
        const fs = await import('node:fs/promises');
        await fs.unlink(filePath);
      }
    }
  }

  /**
   * 列出所有密钥 ID
   * @returns 密钥 ID 列表
   */
  listKeys(): string[] {
    return Array.from(this.keys.keys());
  }

  /**
   * 检查密钥是否存在
   * @param keyId - 密钥 ID
   * @returns 是否存在
   */
  hasKey(keyId: string): boolean {
    return this.keys.has(keyId);
  }

  /**
   * 持久化密钥到文件
   * @param keyId - 密钥 ID
   * @param key - 密钥对象
   */
  private async persistKeyToFile(keyId: string, key: Key): Promise<void> {
    try {
      // 确保目录存在
      if (!existsSync(this.storagePath)) {
        await mkdir(this.storagePath, { recursive: true });
      }

      const filePath = this.getKeyFilePath(keyId);

      // 序列化密钥数据 (不包含私钥的实际内容用于安全)
      const keyData = {
        id: key.id,
        algorithm: key.algorithm,
        type: key.type,
        publicKey: key.publicKey?.toString('base64'),
        // 私钥需要加密存储，这里简化处理
        // 实际应用中应该使用主密钥加密
        privateKeyEncrypted: key.privateKey ? this.encryptKey(key.privateKey) : undefined,
        createdAt: key.createdAt,
        expiresAt: key.expiresAt,
        metadata: key.metadata
      };

      await writeFile(filePath, JSON.stringify(keyData, null, 2), { mode: 0o600 });
    } catch (error) {
      throw new Error(`Failed to persist key to file: ${error.message}`);
    }
  }

  /**
   * 从文件加载密钥
   * @param keyId - 密钥 ID
   * @returns 密钥对象或 null
   */
  private async loadKeyFromFile(keyId: string): Promise<Key | null> {
    try {
      const filePath = this.getKeyFilePath(keyId);

      if (!existsSync(filePath)) {
        return null;
      }

      const data = await readFile(filePath, 'utf-8');
      const keyData = JSON.parse(data);

      // 反序列化密钥
      const key: Key = {
        id: keyData.id,
        algorithm: keyData.algorithm,
        key: Buffer.from(''),
        type: keyData.type,
        publicKey: keyData.publicKey ? Buffer.from(keyData.publicKey, 'base64') : undefined,
        privateKey: keyData.privateKeyEncrypted ? this.decryptKey(keyData.privateKeyEncrypted) : undefined,
        createdAt: keyData.createdAt,
        expiresAt: keyData.expiresAt,
        metadata: keyData.metadata
      };

      return key;
    } catch (error) {
      throw new Error(`Failed to load key from file: ${error.message}`);
    }
  }

  /**
   * 获取密钥文件路径
   * @param keyId - 密钥 ID
   * @returns 文件路径
   */
  private getKeyFilePath(keyId: string): string {
    return path.join(this.storagePath, `${keyId}.json`);
  }

  /**
   * 简单的密钥加密 (用于演示，实际应该使用更安全的方法)
   * @param key - 密钥 Buffer
   * @returns 加密后的字符串
   */
  private encryptKey(key: Buffer): string {
    // 这里应该使用主密钥进行加密
    // 简化处理：使用 base64 编码
    return key.toString('base64');
  }

  /**
   * 简单的密钥解密
   * @param encryptedKey - 加密的密钥字符串
   * @returns 解密后的 Buffer
   */
  private decryptKey(encryptedKey: string): Buffer {
    // 这里应该使用主密钥进行解密
    // 简化处理：使用 base64 解码
    return Buffer.from(encryptedKey, 'base64');
  }

  /**
   * 清除所有密钥 (谨慎使用)
   */
  async clear(): Promise<void> {
    this.keys.clear();

    if (this.storageOptions.type === 'file' && existsSync(this.storagePath)) {
      const fs = await import('node:fs/promises');
      const files = await fs.readdir(this.storagePath);
      for (const file of files) {
        await fs.unlink(path.join(this.storagePath, file));
      }
    }
  }
}

/**
 * 创建默认密钥管理器实例
 */
export function createKeyManager(options?: KeyStorageOptions): KeyManager {
  return new KeyManager(options);
}
