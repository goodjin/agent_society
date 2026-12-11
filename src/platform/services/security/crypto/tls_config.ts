// @ts-nocheck
/**
 * TLS 配置 - 提供传输层安全配置
 * @module security/crypto/tls_config
 */

import { readFileSync } from 'node:fs';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { TLSConfigOptions } from './types.js';

/**
 * 推荐的 TLS 1.3 加密套件
 */
const TLS_1_3_CIPHERS = [
  'TLS_AES_256_GCM_SHA384',
  'TLS_CHACHA20_POLY1305_SHA256',
  'TLS_AES_128_GCM_SHA256'
].join(':');

/**
 * 推荐的 TLS 1.2 加密套件
 */
const TLS_1_2_CIPHERS = [
  'ECDHE-RSA-AES256-GCM-SHA384',
  'ECDHE-RSA-AES128-GCM-SHA256',
  'ECDHE-RSA-CHACHA20-POLY1305',
  'ECDHE-ECDSA-AES256-GCM-SHA384',
  'ECDHE-ECDSA-AES128-GCM-SHA256',
  'ECDHE-ECDSA-CHACHA20-POLY1305'
].join(':');

/**
 * 默认 TLS 配置选项
 */
const DEFAULT_TLS_OPTIONS: Required<TLSConfigOptions> = {
  forceHTTPS: true,
  redirectPort: 80,
  minVersion: 'TLSv1.2',
  ciphers: [...TLS_1_3_CIPHERS.split(':'), ...TLS_1_2_CIPHERS.split(':')],
  requestCert: false,
  rejectUnauthorized: true,
  certPath: '',
  keyPath: '',
  caPath: ''
};

/**
 * TLS 配置类
 */
export class TLSConfig {
  private options: Required<TLSConfigOptions>;
  private certLoaded: boolean = false;
  private keyLoaded: boolean = false;
  private caLoaded: boolean = false;

  constructor(options: TLSConfigOptions = {}) {
    this.options = { ...DEFAULT_TLS_OPTIONS, ...options };
  }

  /**
   * 获取 HTTPS 服务器选项
   * @returns HTTPS 服务器配置对象
   */
  getServerOptions(): {
    key: Buffer;
    cert: Buffer;
    ca?: Buffer[];
    minVersion: string;
    ciphers: string;
    requestCert: boolean;
    rejectUnauthorized: boolean;
    honorCipherOrder: boolean;
    secureOptions: number;
  } {
    // 验证证书和密钥已加载
    if (!this.certLoaded || !this.keyLoaded) {
      this.loadCertificates();
    }

    const serverOptions: any = {
      minVersion: this.options.minVersion,
      ciphers: this.options.ciphers.join(':'),
      requestCert: this.options.requestCert,
      rejectUnauthorized: this.options.rejectUnauthorized,
      honorCipherOrder: true,
      secureOptions: this.getSecureOptions()
    };

    // 添加证书
    if (this.options.certPath && existsSync(this.options.certPath)) {
      serverOptions.cert = readFileSync(this.options.certPath);
    }

    // 添加私钥
    if (this.options.keyPath && existsSync(this.options.keyPath)) {
      serverOptions.key = readFileSync(this.options.keyPath);
    }

    // 添加 CA 证书
    if (this.options.caPath && existsSync(this.options.caPath)) {
      serverOptions.ca = readFileSync(this.options.caPath);
    }

    return serverOptions;
  }

  /**
   * 获取 HTTP 重定向端口
   * @returns 重定向端口号
   */
  getRedirectPort(): number {
    return this.options.redirectPort;
  }

  /**
   * 是否强制 HTTPS
   * @returns 是否强制
   */
  shouldForceHTTPS(): boolean {
    return this.options.forceHTTPS;
  }

  /**
   * 加载证书文件
   */
  loadCertificates(): void {
    if (this.options.certPath && existsSync(this.options.certPath)) {
      this.certLoaded = true;
    } else {
      throw new Error(`Certificate file not found: ${this.options.certPath}`);
    }

    if (this.options.keyPath && existsSync(this.options.keyPath)) {
      this.keyLoaded = true;
    } else {
      throw new Error(`Private key file not found: ${this.options.keyPath}`);
    }

    if (this.options.caPath && existsSync(this.options.caPath)) {
      this.caLoaded = true;
    }
  }

  /**
   * 验证证书配置
   * @returns 验证结果
   */
  validateCertificates(): {
    valid: boolean;
    errors: string[];
  } {
    const errors: string[] = [];

    if (!this.options.certPath) {
      errors.push('Certificate path not specified');
    } else if (!existsSync(this.options.certPath)) {
      errors.push(`Certificate file not found: ${this.options.certPath}`);
    }

    if (!this.options.keyPath) {
      errors.push('Private key path not specified');
    } else if (!existsSync(this.options.keyPath)) {
      errors.push(`Private key file not found: ${this.options.keyPath}`);
    }

    // CA 证书是可选的
    if (this.options.caPath && !existsSync(this.options.caPath)) {
      errors.push(`CA certificate file not found: ${this.options.caPath}`);
    }

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * 设置证书路径
   * @param certPath - 证书文件路径
   * @param keyPath - 私钥文件路径
   * @param caPath - CA 证书文件路径 (可选)
   */
  setCertificatePaths(
    certPath: string,
    keyPath: string,
    caPath?: string
  ): void {
    this.options.certPath = certPath;
    this.options.keyPath = keyPath;
    if (caPath) {
      this.options.caPath = caPath;
    }
    this.certLoaded = false;
    this.keyLoaded = false;
    this.caLoaded = false;
  }

  /**
   * 更新 TLS 配置选项
   * @param options - 新的配置选项
   */
  updateOptions(options: Partial<TLSConfigOptions>): void {
    this.options = { ...this.options, ...options };
  }

  /**
   * 获取当前配置
   * @returns 当前配置选项
   */
  getOptions(): TLSConfigOptions {
    return { ...this.options };
  }

  /**
   * 获取安全选项标志位
   * @returns 安全选项
   */
  private getSecureOptions(): number {
    // 组合各种安全选项
    const SSL_OP_NO_SSLv3 = 0x02000000;
    const SSL_OP_NO_TLSv1 = 0x04000000;
    const SSL_OP_NO_TLSv1_1 = 0x10000000;
    const SSL_OP_NO_RENEGOTIATION = 0x40000000;
    const SSL_OP_NO_COMPRESSION = 0x00020000;

    return (
      SSL_OP_NO_SSLv3 |
      SSL_OP_NO_TLSv1 |
      SSL_OP_NO_TLSv1_1 |
      SSL_OP_NO_RENEGOTIATION |
      SSL_OP_NO_COMPRESSION
    );
  }

  /**
   * 创建中间件以强制 HTTPS
   * @returns Express/Connect 中间件
   */
  createHTTPSRedirectMiddleware() {
    return (req: any, res: any, next: any) => {
      if (!this.options.forceHTTPS) {
        return next();
      }

      // 检查是否已经是 HTTPS
      if (req.secure || req.protocol === 'https') {
        return next();
      }

      // 重定向到 HTTPS
      const httpsPort = req.headers['x-forwarded-proto'] === 'https' ? '' : ':443';
      const redirectUrl = `https://${req.hostname}${httpsPort}${req.originalUrl}`;

      res.redirect(301, redirectUrl);
    };
  }

  /**
   * 创建 HSTS (HTTP Strict Transport Security) 中间件
   * @param maxAge - 最大年龄 (秒)，默认 180 天
   * @param includeSubDomains - 是否包含子域
   * @returns Express/Connect 中间件
   */
  createHSTSMiddleware(
    maxAge: number = 15552000,
    includeSubDomains: boolean = true
  ) {
    return (req: any, res: any, next: any) => {
      if (req.secure || req.protocol === 'https') {
        let hstsValue = `max-age=${maxAge}`;

        if (includeSubDomains) {
          hstsValue += '; includeSubDomains';
        }

        res.setHeader('Strict-Transport-Security', hstsValue);
      }

      next();
    };
  }

  /**
   * 创建安全头中间件
   * @returns Express/Connect 中间件
   */
  createSecurityHeadersMiddleware() {
    return (req: any, res: any, next: any) => {
      // 防止 MIME 类型嗅探
      res.setHeader('X-Content-Type-Options', 'nosniff');

      // 防止点击劫持
      res.setHeader('X-Frame-Options', 'DENY');

      // 启用浏览器 XSS 保护
      res.setHeader('X-XSS-Protection', '1; mode=block');

      // 限制引用来源
      res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');

      next();
    };
  }
}

/**
 * 创建默认 TLS 配置实例
 */
export function createTLSConfig(options?: TLSConfigOptions): TLSConfig {
  return new TLSConfig(options);
}

/**
 * 获取推荐的 TLS 配置
 * @returns 推荐的 TLS 配置选项
 */
export function getRecommendedTLSConfig(): TLSConfigOptions {
  return {
    forceHTTPS: true,
    minVersion: 'TLSv1.2',
    ciphers: [...TLS_1_3_CIPHERS.split(':'), ...TLS_1_2_CIPHERS.split(':')],
    rejectUnauthorized: true
  };
}
