// @ts-nocheck
/**
 * 密码哈希器 - 提供安全的密码哈希和验证功能
 * @module security/crypto/password_hasher
 */

import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import type {
  HashOptions,
  PasswordPolicy
} from './types.js';

const scryptAsync = promisify(scrypt);

/**
 * 默认哈希选项
 */
const DEFAULT_HASH_OPTIONS: Required<HashOptions> = {
  algorithm: 'bcrypt',
  saltLength: 16,
  iterations: 100000,
  memoryCost: 65536,
  timeCost: 3,
  parallelism: 1
};

/**
 * 默认密码策略
 */
const DEFAULT_PASSWORD_POLICY: Required<PasswordPolicy> = {
  minLength: 8,
  maxLength: 128,
  requireUppercase: true,
  requireLowercase: true,
  requireNumbers: true,
  requireSpecialChars: false,
  forbiddenPasswords: []
};

/**
 * 哈希密码结构
 */
interface HashedPassword {
  /** 哈希算法 */
  algorithm: string;
  /** 盐值 (base64) */
  salt: string;
  /** 哈希值 (base64) */
  hash: string;
  /** 迭代次数 (scrypt) */
  iterations?: number;
  /** 密钥长度 */
  keyLength: number;
}

/**
 * 密码哈希器类
 */
export class PasswordHasher {
  private options: Required<HashOptions>;
  private policy: Required<PasswordPolicy>;

  constructor(
    hashOptions?: HashOptions,
    passwordPolicy?: PasswordPolicy
  ) {
    this.options = { ...DEFAULT_HASH_OPTIONS, ...hashOptions };
    this.policy = { ...DEFAULT_PASSWORD_POLICY, ...passwordPolicy };
  }

  /**
   * 哈希密码
   * @param password - 明文密码
   * @param customOptions - 自定义哈希选项
   * @returns 哈希后的密码 (格式化字符串)
   */
  async hash(password: string, customOptions?: HashOptions): Promise<string> {
    const options = { ...this.options, ...customOptions };

    // 生成盐值
    const salt = randomBytes(options.saltLength);

    // 根据算法选择哈希方法
    let hashResult: Buffer;

    if (options.algorithm === 'argon2') {
      // Argon2 需要外部库，这里使用 scrypt 作为替代
      hashResult = await this.hashWithScrypt(password, salt, options);
    } else {
      // 默认使用 scrypt (比 bcrypt 更好的 Node.js 原生支持)
      hashResult = await this.hashWithScrypt(password, salt, options);
    }

    // 构建哈希结果
    const hashedPassword: HashedPassword = {
      algorithm: options.algorithm,
      salt: salt.toString('base64'),
      hash: hashResult.toString('base64'),
      iterations: options.iterations,
      keyLength: hashResult.length
    };

    // 返回格式化的字符串
    return this.formatHashedPassword(hashedPassword);
  }

  /**
   * 使用 scrypt 哈希密码
   * @param password - 明文密码
   * @param salt - 盐值
   * @param options - 哈希选项
   * @returns 哈希值
   */
  private async hashWithScrypt(
    password: string,
    salt: Buffer,
    options: Required<HashOptions>
  ): Promise<Buffer> {
    const keyLength = 32; // 256 bits
    const derivedKey = await scryptAsync(
      password,
      salt,
      keyLength,
      {
        N: options.memoryCost,
        p: options.parallelism,
        maxmem: 128 * 1024 * 1024 // 128MB max
      } as any
    ) as Buffer;

    return derivedKey;
  }

  /**
   * 验证密码
   * @param password - 明文密码
   * @param hashedPassword - 哈希后的密码
   * @returns 是否匹配
   */
  async verify(password: string, hashedPassword: string): Promise<boolean> {
    try {
      // 解析哈希后的密码
      const parsed = this.parseHashedPassword(hashedPassword);

      // 使用相同的盐值重新哈希
      const salt = Buffer.from(parsed.salt, 'base64');
      let hashResult: Buffer;

      if (parsed.algorithm === 'argon2' || parsed.algorithm === 'scrypt') {
        const options = {
          ...this.options,
          iterations: parsed.iterations || this.options.iterations
        };
        hashResult = await this.hashWithScrypt(password, salt, options);
      } else {
        hashResult = await this.hashWithScrypt(password, salt, this.options);
      }

      // 使用时间安全的比较
      const storedHash = Buffer.from(parsed.hash, 'base64');
      return timingSafeEqual(hashResult, storedHash);
    } catch (error) {
      // 如果解析失败，返回 false
      return false;
    }
  }

  /**
   * 验证密码强度
   * @param password - 密码
   * @returns 验证结果
   */
  validateStrength(password: string): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];

    // 检查长度
    if (password.length < this.policy.minLength) {
      errors.push(`Password must be at least ${this.policy.minLength} characters long`);
    }

    if (password.length > this.policy.maxLength) {
      errors.push(`Password must not exceed ${this.policy.maxLength} characters`);
    }

    // 检查大写字母
    if (this.policy.requireUppercase && !/[A-Z]/.test(password)) {
      errors.push('Password must contain at least one uppercase letter');
    }

    // 检查小写字母
    if (this.policy.requireLowercase && !/[a-z]/.test(password)) {
      errors.push('Password must contain at least one lowercase letter');
    }

    // 检查数字
    if (this.policy.requireNumbers && !/\d/.test(password)) {
      errors.push('Password must contain at least one number');
    }

    // 检查特殊字符
    if (this.policy.requireSpecialChars && !/[!@#$%^&*(),.?":{}|<>]/.test(password)) {
      errors.push('Password must contain at least one special character');
    }

    // 检查常见密码
    if (this.policy.forbiddenPasswords.includes(password.toLowerCase())) {
      errors.push('Password is too common');
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * 生成随机密码
   * @param length - 密码长度
   * @param options - 选项
   * @returns 随机密码
   */
  generateRandomPassword(
    length: number = 16,
    options: {
      includeUppercase?: boolean;
      includeLowercase?: boolean;
      includeNumbers?: boolean;
      includeSpecialChars?: boolean;
    } = {}
  ): string {
    const opts = {
      includeUppercase: true,
      includeLowercase: true,
      includeNumbers: true,
      includeSpecialChars: true,
      ...options
    };

    let chars = '';
    if (opts.includeUppercase) chars += 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
    if (opts.includeLowercase) chars += 'abcdefghijklmnopqrstuvwxyz';
    if (opts.includeNumbers) chars += '0123456789';
    if (opts.includeSpecialChars) chars += '!@#$%^&*(),.?":{}|<>';

    if (chars.length === 0) {
      chars = 'abcdefghijklmnopqrstuvwxyz';
    }

    const randomBytesArray = randomBytes(length);
    let password = '';

    for (let i = 0; i < length; i++) {
      const index = randomBytesArray[i] % chars.length;
      password += chars[index];
    }

    // 确保密码满足策略要求
    const validation = this.validateStrength(password);
    if (!validation.valid) {
      // 如果不满足，递归重新生成
      return this.generateRandomPassword(length, options);
    }

    return password;
  }

  /**
   * 格式化哈希后的密码
   * @param hashedPassword - 哈希密码对象
   * @returns 格式化字符串
   */
  private formatHashedPassword(hashedPassword: HashedPassword): string {
    const parts = [
      hashedPassword.algorithm,
      hashedPassword.salt,
      hashedPassword.hash,
      hashedPassword.iterations?.toString() || '0',
      hashedPassword.keyLength.toString()
    ];

    return parts.join('$');
  }

  /**
   * 解析哈希后的密码
   * @param formatted - 格式化的字符串
   * @returns 哈希密码对象
   */
  private parseHashedPassword(formatted: string): HashedPassword {
    const parts = formatted.split('$');

    if (parts.length < 4) {
      throw new Error('Invalid hashed password format');
    }

    return {
      algorithm: parts[0],
      salt: parts[1],
      hash: parts[2],
      iterations: parseInt(parts[3]) || undefined,
      keyLength: parseInt(parts[4]) || 32
    };
  }

  /**
   * 检查密码是否需要重新哈希
   * @param hashedPassword - 哈希后的密码
   * @returns 是否需要重新哈希
   */
  needsRehash(hashedPassword: string): boolean {
    try {
      const parsed = this.parseHashedPassword(hashedPassword);

      // 检查算法是否过时
      if (parsed.algorithm !== this.options.algorithm) {
        return true;
      }

      // 检查参数是否需要更新
      if (parsed.iterations && parsed.iterations < this.options.iterations) {
        return true;
      }

      return false;
    } catch {
      return true;
    }
  }
}

/**
 * 创建默认密码哈希器实例
 */
export function createPasswordHasher(
  hashOptions?: HashOptions,
  passwordPolicy?: PasswordPolicy
): PasswordHasher {
  return new PasswordHasher(hashOptions, passwordPolicy);
}

/**
 * 快速哈希密码 (使用默认选项)
 */
export async function hashPassword(password: string): Promise<string> {
  const hasher = new PasswordHasher();
  return hasher.hash(password);
}

/**
 * 快速验证密码 (使用默认选项)
 */
export async function verifyPassword(
  password: string,
  hashedPassword: string
): Promise<boolean> {
  const hasher = new PasswordHasher();
  return hasher.verify(password, hashedPassword);
}
