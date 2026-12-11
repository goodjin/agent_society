// @ts-nocheck
/**
 * 加密提供者 - 提供对称和非对称加密功能
 * @module security/crypto/encryption_provider
 */

import { randomBytes, createCipheriv, createDecipheriv, publicEncrypt, privateDecrypt, constants } from 'node:crypto';
import { promisify } from 'node:util';
import type {
  EncryptedData,
  EncryptionOptions,
  Key
} from './types.js';

/**
 * 默认加密选项
 */
const DEFAULT_ENCRYPTION_OPTIONS: Required<EncryptionOptions> = {
  algorithm: 'aes-256-gcm',
  authenticated: true,
  aad: Buffer.alloc(0)
};

/**
 * 加密算法常量
 */
export const ENCRYPTION_ALGORITHMS = {
  AES_256_GCM: 'aes-256-gcm',
  AES_256_CBC: 'aes-256-cbc',
  RSA_2048: 'rsa-2048',
  RSA_4096: 'rsa-4096'
} as const;

/**
 * 加密提供者类
 */
export class EncryptionProvider {
  private options: Required<EncryptionOptions>;

  constructor(options: EncryptionOptions = {}) {
    this.options = { ...DEFAULT_ENCRYPTION_OPTIONS, ...options };
  }

  /**
   * 对称加密
   * @param data - 要加密的数据
   * @param key - 加密密钥 (32 字节用于 AES-256)
   * @param customOptions - 自定义加密选项
   * @returns 加密数据
   */
  async encrypt(
    data: Buffer,
    key: Buffer,
    customOptions?: EncryptionOptions
  ): Promise<EncryptedData> {
    const options = { ...this.options, ...customOptions };

    // 验证密钥长度
    if (options.algorithm === 'aes-256-gcm' && key.length !== 32) {
      throw new Error('AES-256-GCM requires a 32-byte key');
    }

    // 生成随机 IV
    const ivLength = this.getIVLength(options.algorithm);
    const iv = randomBytes(ivLength);

    // 创建加密器
    const cipher = createCipheriv(options.algorithm, key, iv);

    // 如果有 AAD，设置它
    if (options.aad && options.aad.length > 0 && options.authenticated) {
      cipher.setAAD(options.aad);
    }

    // 加密数据
    const ciphertext = Buffer.concat([cipher.update(data), cipher.final()]);

    // 构建结果
    const result: EncryptedData = {
      algorithm: options.algorithm,
      iv,
      ciphertext,
      timestamp: Date.now()
    };

    // 如果是认证加密模式，获取认证标签
    if (options.authenticated && cipher.getAuthTag) {
      result.authTag = cipher.getAuthTag();
    }

    return result;
  }

  /**
   * 对称解密
   * @param encrypted - 加密数据
   * @param key - 解密密钥
   * @returns 解密后的数据
   */
  async decrypt(encrypted: EncryptedData, key: Buffer): Promise<Buffer> {
    const { algorithm, iv, ciphertext, authTag, aad } = encrypted;

    // 创建解密器
    const decipher = createDecipheriv(algorithm, key, iv);

    // 如果有认证标签，设置它
    if (authTag && decipher.setAuthTag) {
      decipher.setAuthTag(authTag);
    }

    // 如果有 AAD，设置它
    if (aad && aad.length > 0 && decipher.setAAD) {
      decipher.setAAD(aad);
    }

    try {
      // 解密数据
      const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
      return plaintext;
    } catch (error) {
      throw new Error(`Decryption failed: ${error.message}`);
    }
  }

  /**
   * 使用公钥加密 (非对称)
   * @param data - 要加密的数据
   * @param publicKey - 公钥 (PEM 格式或 Buffer)
   * @param padding - 填充方案
   * @returns 加密后的数据
   */
  async encryptPublic(
    data: Buffer,
    publicKey: Buffer | string,
    padding = constants.RSA_PKCS1_OAEP_PADDING
  ): Promise<Buffer> {
    try {
      const publicKeyPem = this.ensurePEMFormat(publicKey, 'public');
      const encrypted = publicEncrypt(
        {
          key: publicKeyPem,
          padding
        },
        data
      );
      return encrypted;
    } catch (error) {
      throw new Error(`Public key encryption failed: ${error.message}`);
    }
  }

  /**
   * 使用私钥解密 (非对称)
   * @param data - 要解密的数据
   * @param privateKey - 私钥 (PEM 格式或 Buffer)
   * @param padding - 填充方案
   * @returns 解密后的数据
   */
  async decryptPrivate(
    data: Buffer,
    privateKey: Buffer | string,
    padding = constants.RSA_PKCS1_OAEP_PADDING
  ): Promise<Buffer> {
    try {
      const privateKeyPem = this.ensurePEMFormat(privateKey, 'private');
      const decrypted = privateDecrypt(
        {
          key: privateKeyPem,
          padding
        },
        data
      );
      return decrypted;
    } catch (error) {
      throw new Error(`Private key decryption failed: ${error.message}`);
    }
  }

  /**
   * 生成随机密钥
   * @param length - 密钥长度 (字节)
   * @returns 随机密钥
   */
  async generateKey(length: number = 32): Promise<Buffer> {
    return randomBytes(length);
  }

  /**
   * 生成随机 IV
   * @param algorithm - 加密算法
   * @returns 随机 IV
   */
  async generateIV(algorithm: string = this.options.algorithm): Promise<Buffer> {
    const length = this.getIVLength(algorithm);
    return randomBytes(length);
  }

  /**
   * 获取算法对应的 IV 长度
   * @param algorithm - 加密算法
   * @returns IV 长度 (字节)
   */
  private getIVLength(algorithm: string): number {
    if (algorithm.includes('gcm')) {
      return 12; // GCM 推荐使用 12 字节 IV
    } else if (algorithm.includes('cbc')) {
      return 16; // CBC 使用 16 字节 IV
    }
    return 12; // 默认
  }

  /**
   * 确保密钥是 PEM 格式
   * @param key - 密钥 (Buffer 或字符串)
   * @param type - 密钥类型 ('public' 或 'private')
   * @returns PEM 格式的密钥字符串
   */
  private ensurePEMFormat(key: Buffer | string, type: 'public' | 'private'): string {
    let keyStr = key instanceof Buffer ? key.toString('utf-8') : key;

    // 如果已经是 PEM 格式，直接返回
    if (keyStr.includes('-----BEGIN')) {
      return keyStr;
    }

    // 否则，转换为 PEM 格式
    const label = type === 'public' ? 'PUBLIC KEY' : 'PRIVATE KEY';
    const footer = type === 'public' ? 'PUBLIC KEY' : 'PRIVATE KEY';
    return `-----BEGIN ${label}-----\n${keyStr}\n-----END ${footer}-----`;
  }

  /**
   * 序列化加密数据
   * @param encrypted - 加密数据
   * @returns JSON 字符串
   */
  serialize(encrypted: EncryptedData): string {
    return JSON.stringify({
      algorithm: encrypted.algorithm,
      iv: encrypted.iv.toString('base64'),
      ciphertext: encrypted.ciphertext.toString('base64'),
      authTag: encrypted.authTag ? encrypted.authTag.toString('base64') : undefined,
      timestamp: encrypted.timestamp
    });
  }

  /**
   * 反序列化加密数据
   * @param data - JSON 字符串
   * @returns 加密数据对象
   */
  deserialize(data: string): EncryptedData {
    const parsed = JSON.parse(data);
    return {
      algorithm: parsed.algorithm,
      iv: Buffer.from(parsed.iv, 'base64'),
      ciphertext: Buffer.from(parsed.ciphertext, 'base64'),
      authTag: parsed.authTag ? Buffer.from(parsed.authTag, 'base64') : undefined,
      timestamp: parsed.timestamp
    };
  }
}

/**
 * 创建默认加密提供者实例
 */
export function createEncryptionProvider(options?: EncryptionOptions): EncryptionProvider {
  return new EncryptionProvider(options);
}
