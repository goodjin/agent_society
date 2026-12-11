// @ts-nocheck
/**
 * OTP/TOTP 认证实现
 * @module security/auth/otp_auth
 */

import { randomBytes, createHmac, timingSafeEqual } from 'node:crypto';
import type { OTPConfig } from './types.js';

/**
 * 将整数转换为指定位数的字符串
 */
function intToString(num: number, digits: number): string {
  const str = num.toString();
  if (str.length >= digits) {
    return str.slice(-digits);
  }
  return str.padStart(digits, '0');
}

/**
 * TOTP 认证器类
 */
export class TOTPAuth {
  private config: OTPConfig;

  constructor(config: Partial<OTPConfig> = {}) {
    this.config = {
      secret: '',
      digits: 6,
      algorithm: 'sha1',
      period: 30,
      window: 1,
      ...config
    };
  }

  /**
   * 生成随机密钥（使用 Base32 编码）
   */
  generateSecret(length: number = 20): string {
    const bytes = randomBytes(length);
    return this.base32Encode(bytes);
  }

  /**
   * Base32 编码
   */
  private base32Encode(buffer: Buffer): string {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    let output = '';

    for (const byte of buffer) {
      value = (value << 8) | byte;
      bits += 8;

      while (bits >= 5) {
        output += alphabet[(value >>> (bits - 5)) & 31];
        bits -= 5;
      }
    }

    if (bits > 0) {
      output += alphabet[(value << (5 - bits)) & 31];
    }

    return output;
  }

  /**
   * 生成 TOTP 代码
   */
  generateTOTP(secret: string, timestamp?: number): string {
    const time = timestamp || Date.now();
    const counter = Math.floor(time / 1000 / this.config.period);
    return this.generateHOTP(secret, counter);
  }

  /**
   * 生成 HOTP 代码
   */
  private generateHOTP(secret: string, counter: number): string {
    // 将密钥从 Base32 解码为 Buffer
    const secretBuffer = this.base32Decode(secret);

    // 将计数器转换为 8 字节的大端序 Buffer
    const counterBuffer = Buffer.alloc(8);
    counterBuffer.writeBigUInt64BE(BigInt(counter));

    // 计算 HMAC
    const hmac = createHmac(this.config.algorithm, secretBuffer);
    hmac.update(counterBuffer);
    const digest = hmac.digest();

    // 动态截取
    const offset = digest[digest.length - 1] & 0x0f;
    const binary =
      ((digest[offset] & 0x7f) << 24) |
      ((digest[offset + 1] & 0xff) << 16) |
      ((digest[offset + 2] & 0xff) << 8) |
      (digest[offset + 3] & 0xff);

    const otp = binary % Math.pow(10, this.config.digits);
    return intToString(otp, this.config.digits);
  }

  /**
   * 验证 TOTP 代码
   */
  verifyTOTP(secret: string, token: string, timestamp?: number): boolean {
    const time = timestamp || Date.now();
    const counter = Math.floor(time / 1000 / this.config.period);

    // 检查当前窗口和前后窗口
    for (let i = -this.config.window; i <= this.config.window; i++) {
      const expectedToken = this.generateHOTP(secret, counter + i);
      if (this.timingSafeEqualStrings(token, expectedToken)) {
        return true;
      }
    }

    return false;
  }

  /**
   * 时间安全的字符串比较
   */
  private timingSafeEqualStrings(a: string, b: string): boolean {
    if (a.length !== b.length) {
      return false;
    }

    const aBuffer = Buffer.from(a);
    const bBuffer = Buffer.from(b);

    try {
      return timingSafeEqual(aBuffer, bBuffer);
    } catch {
      return false;
    }
  }

  /**
   * Base32 解码
   */
  private base32Decode(input: string): Buffer {
    const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
    let bits = 0;
    let value = 0;
    const output: number[] = [];

    for (const char of input.toUpperCase().replace(/[^A-Z2-7]/g, '')) {
      const index = alphabet.indexOf(char);
      if (index === -1) {
        continue;
      }

      value = (value << 5) | index;
      bits += 5;

      if (bits >= 8) {
        output.push((value >>> (bits - 8)) & 255);
        bits -= 8;
      }
    }

    return Buffer.from(output);
  }

  /**
   * 生成 Google Authenticator 兼容的 URI
   */
  generateQRCodeURI(
    secret: string,
    account: string,
    issuer: string = 'AI Society'
  ): string {
    const encodedIssuer = encodeURIComponent(issuer);
    const encodedAccount = encodeURIComponent(account);
    const encodedSecret = encodeURIComponent(secret);

    return `otpauth://totp/${encodedIssuer}:${encodedAccount}?secret=${encodedSecret}&issuer=${encodedIssuer}&algorithm=${this.config.algorithm.toUpperCase()}&digits=${this.config.digits}&period=${this.config.period}`;
  }

  /**
   * 获取剩余时间（秒）
   */
  getTimeRemaining(timestamp?: number): number {
    const time = timestamp || Date.now();
    const period = this.config.period * 1000;
    const elapsed = time % period;
    return Math.ceil((period - elapsed) / 1000);
  }
}

/**
 * 备用验证代码生成器
 */
export class BackupCodesGenerator {
  /**
   * 生成备用代码
   */
  generateBackupCodes(count: number = 10): string[] {
    const codes: string[] = [];
    for (let i = 0; i < count; i++) {
      // 生成 16 位十六进制代码，格式化为 XXXX-XXXX-XXXX-XXXX
      const bytes = randomBytes(8);
      const code = bytes.toString('hex').toUpperCase();
      codes.push(this.formatBackupCode(code));
    }
    return codes;
  }

  /**
   * 格式化备用代码（XXXX-XXXX-XXXX-XXXX）
   */
  private formatBackupCode(code: string): string {
    // 确保代码至少 16 个字符
    while (code.length < 16) {
      code += '0';
    }
    // 只取前 16 个字符
    code = code.substring(0, 16);
    return code.match(/.{1,4}/g)?.join('-') || code;
  }

  /**
   * 验证备用代码格式
   */
  validateBackupCodeFormat(code: string): boolean {
    // 移除连字符
    const cleaned = code.replace(/-/g, '');
    // 检查是否为 16 位十六进制
    return /^[0-9A-F]{16}$/i.test(cleaned);
  }

  /**
   * 规范化备用代码
   */
  normalizeBackupCode(code: string): string {
    return code.replace(/-/g, '').toUpperCase();
  }
}

/**
 * 生物识别认证器类
 */
export class BiometricAuth {
  private registeredTemplates: Map<string, Map<string, Buffer>> = new Map();

  /**
   * 注册生物识别模板
   */
  registerTemplate(userId: string, type: string, template: Buffer): void {
    if (!this.registeredTemplates.has(userId)) {
      this.registeredTemplates.set(userId, new Map());
    }
    this.registeredTemplates.get(userId)!.set(type, template);
  }

  /**
   * 验证生物识别
   */
  async verifyBiometric(
    userId: string,
    type: string,
    template: Buffer,
    threshold: number = 0.8
  ): Promise<{ success: boolean; score?: number }> {
    const userTemplates = this.registeredTemplates.get(userId);
    if (!userTemplates) {
      return { success: false };
    }

    const registeredTemplate = userTemplates.get(type);
    if (!registeredTemplate) {
      return { success: false };
    }

    // 简化的相似度计算（实际应用应使用专业的生物识别算法）
    const score = this.calculateSimilarity(registeredTemplate, template);

    return {
      success: score >= threshold,
      score
    };
  }

  /**
   * 计算相似度（简化版）
   */
  private calculateSimilarity(template1: Buffer, template2: Buffer): number {
    if (template1.length !== template2.length) {
      return 0;
    }

    let matchingBytes = 0;
    for (let i = 0; i < template1.length; i++) {
      if (template1[i] === template2[i]) {
        matchingBytes++;
      }
    }

    return matchingBytes / template1.length;
  }

  /**
   * 移除生物识别模板
   */
  removeTemplate(userId: string, type?: string): void {
    if (type) {
      const userTemplates = this.registeredTemplates.get(userId);
      if (userTemplates) {
        userTemplates.delete(type);
      }
    } else {
      this.registeredTemplates.delete(userId);
    }
  }
}

/**
 * 多因素认证管理器
 */
export class MFAAuthManager {
  private totp: TOTPAuth;
  private backupCodes: BackupCodesGenerator;
  private biometric: BiometricAuth;
  private userBackupCodes: Map<string, Set<string>> = new Map();
  private usedBackupCodes: Map<string, Set<string>> = new Map();

  constructor(config?: Partial<OTPConfig>) {
    this.totp = new TOTPAuth(config);
    this.backupCodes = new BackupCodesGenerator();
    this.biometric = new BiometricAuth();
  }

  /**
   * 为用户启用 TOTP
   */
  enableUserTOTP(userId: string): { secret: string; qrCodeURI: string } {
    const secret = this.totp.generateSecret();
    const qrCodeURI = this.totp.generateQRCodeURI(secret, userId);

    return { secret, qrCodeURI };
  }

  /**
   * 验证 TOTP 代码
   */
  verifyTOTP(userId: string, secret: string, code: string): boolean {
    return this.totp.verifyTOTP(secret, code);
  }

  /**
   * 为用户生成备用代码
   */
  generateUserBackupCodes(userId: string, count: number = 10): string[] {
    const codes = this.backupCodes.generateBackupCodes(count);
    const normalizedCodes = codes.map(code => this.backupCodes.normalizeBackupCode(code));

    if (!this.userBackupCodes.has(userId)) {
      this.userBackupCodes.set(userId, new Set());
    }
    normalizedCodes.forEach(code => this.userBackupCodes.get(userId)!.add(code));

    return codes;
  }

  /**
   * 验证备用代码
   */
  verifyBackupCode(userId: string, code: string): boolean {
    const normalized = this.backupCodes.normalizeBackupCode(code);
    const userCodes = this.userBackupCodes.get(userId);
    const usedCodes = this.usedBackupCodes.get(userId);

    if (!userCodes || !userCodes.has(normalized)) {
      return false;
    }

    if (usedCodes && usedCodes.has(normalized)) {
      return false; // 代码已被使用
    }

    // 标记为已使用
    if (!this.usedBackupCodes.has(userId)) {
      this.usedBackupCodes.set(userId, new Set());
    }
    this.usedBackupCodes.get(userId)!.add(normalized);

    return true;
  }

  /**
   * 检查用户是否启用了 MFA
   */
  isUserMFAEnabled(userId: string): boolean {
    return this.userBackupCodes.has(userId);
  }

  /**
   * 禁用用户 MFA
   */
  disableUserMFA(userId: string): void {
    this.userBackupCodes.delete(userId);
    this.usedBackupCodes.delete(userId);
  }

  /**
   * 获取剩余备用代码数量
   */
  getRemainingBackupCodes(userId: string): number {
    const userCodes = this.userBackupCodes.get(userId);
    const usedCodes = this.usedBackupCodes.get(userId);

    if (!userCodes) {
      return 0;
    }

    const used = usedCodes ? usedCodes.size : 0;
    return userCodes.size - used;
  }

  /**
   * 获取 TOTP 剩余时间
   */
  getTOTPTimeRemaining(): number {
    return this.totp.getTimeRemaining();
  }
}

/**
 * 创建 TOTP 认证器实例
 */
export function createTOTPAuth(config?: Partial<OTPConfig>): TOTPAuth {
  return new TOTPAuth(config);
}

/**
 * 创建 MFA 认证管理器实例
 */
export function createMFAAuthManager(config?: Partial<OTPConfig>): MFAAuthManager {
  return new MFAAuthManager(config);
}
