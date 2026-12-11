/**
 * 身份认证系统类型定义
 * @module security/auth/types
 */

/**
 * JWT 载荷接口
 */
export interface JWTPayload {
  /** 用户 ID */
  sub: string;
  /** 签发者 */
  iss: string;
  /** 受众 */
  aud: string;
  /** 过期时间 */
  exp: number;
  /** 签发时间 */
  iat: number;
  /** JWT ID（用于撤销） */
  jti: string;
  /** 权限范围 */
  scope: string[];
  /** 用户角色 */
  roles?: string[];
  /** 额外数据 */
  data?: Record<string, any>;
}

/**
 * 认证用户接口
 */
export interface AuthUser {
  /** 用户 ID */
  id: string;
  /** 用户名 */
  username: string;
  /** 邮箱 */
  email?: string;
  /** 角色 */
  roles: string[];
  /** 权限 */
  permissions: string[];
  /** 是否启用多因素认证 */
  mfaEnabled?: boolean;
  /** 额外属性 */
  attributes?: Record<string, any>;
}

/**
 * 认证令牌接口
 */
export interface AuthToken {
  /** 访问令牌 */
  accessToken: string;
  /** 刷新令牌 */
  refreshToken: string;
  /** 令牌类型 */
  tokenType: 'Bearer';
  /** 过期时间（秒） */
  expiresIn: number;
  /** 获取令牌的时间 */
  issuedAt: number;
}

/**
 * 认证凭证接口
 */
export interface AuthCredentials {
  /** 认证类型 */
  type: 'password' | 'otp' | 'oauth' | 'biometric' | 'token';
  /** 用户标识 */
  identifier: string;
  /** 凭证数据 */
  credential: string | Record<string, any>;
  /** 额外参数 */
  params?: Record<string, any>;
}

/**
 * 认证结果接口
 */
export interface AuthResult {
  /** 是否成功 */
  success: boolean;
  /** 用户信息 */
  user?: AuthUser;
  /** 令牌 */
  token?: AuthToken;
  /** 错误信息 */
  error?: string;
  /** 错误代码 */
  errorCode?: string;
}

/**
 * 认证配置接口
 */
export interface AuthConfig {
  /** JWT 配置 */
  jwt: JWTConfig;
  /** 会话配置 */
  session: SessionConfig;
  /** MFA 配置 */
  mfa: MFAConfig;
  /** OAuth 配置 */
  oauth: OAuthConfig;
  /** 密码策略 */
  passwordPolicy: PasswordPolicyConfig;
}

/**
 * JWT 配置接口
 */
export interface JWTConfig {
  /** 密钥 */
  secret: string;
  /** 算法 */
  algorithm: 'HS256' | 'HS384' | 'HS512' | 'RS256' | 'RS384' | 'RS512';
  /** 访问令牌过期时间（秒） */
  accessTokenExpiration: number;
  /** 刷新令牌过期时间（秒） */
  refreshTokenExpiration: number;
  /** 签发者 */
  issuer: string;
  /** 受众 */
  audience: string;
}

/**
 * 会话配置接口
 */
export interface SessionConfig {
  /** 会话过期时间（秒） */
  expiration: number;
  /** 会话刷新时间（秒） */
  refreshThreshold: number;
  /** 最大并发会话数 */
  maxConcurrentSessions: number;
  /** 是否启用会话持久化 */
  persistent: boolean;
  /** 会话存储类型 */
  storage: 'memory' | 'redis' | 'database';
}

/**
 * MFA 配置接口
 */
export interface MFAConfig {
  /** 是否启用 */
  enabled: boolean;
  /** TOTP 配置 */
  totp: {
    /** 窗口大小 */
    window: number;
    /** 代码位数 */
    digits: 6 | 8;
  };
  /** 备用代码数量 */
  backupCodesCount: number;
}

/**
 * OAuth 配置接口
 */
export interface OAuthConfig {
  /** 提供商配置 */
  providers: Record<string, OAuthProviderConfig>;
  /** 回调 URL */
  callbackURL: string;
  /** 重定向 URL */
  redirectURL: string;
}

/**
 * OAuth 提供商配置接口
 */
export interface OAuthProviderConfig {
  /** 客户端 ID */
  clientId: string;
  /** 客户端密钥 */
  clientSecret: string;
  /** 授权端点 */
  authorizationURL: string;
  /** 令牌端点 */
  tokenURL: string;
  /** 用户信息端点 */
  userInfoURL: string;
  /** 作用域 */
  scope: string[];
}

/**
 * 密码策略配置接口
 */
export interface PasswordPolicyConfig {
  /** 最小长度 */
  minLength: number;
  /** 最大长度 */
  maxLength: number;
  /** 是否需要大写字母 */
  requireUppercase: boolean;
  /** 是否需要小写字母 */
  requireLowercase: boolean;
  /** 是否需要数字 */
  requireNumbers: boolean;
  /** 是否需要特殊字符 */
  requireSpecialChars: boolean;
}

/**
 * 会话数据接口
 */
export interface SessionData {
  /** 会话 ID */
  id: string;
  /** 用户 ID */
  userId: string;
  /** 创建时间 */
  createdAt: number;
  /** 最后活跃时间 */
  lastActivityAt: number;
  /** 过期时间 */
  expiresAt: number;
  /** IP 地址 */
  ipAddress?: string;
  /** User Agent */
  userAgent?: string;
  /** 额外数据 */
  data?: Record<string, any>;
}

/**
 * OTP 配置接口
 */
export interface OTPConfig {
  /** 密钥 */
  secret: string;
  /** 代码位数 */
  digits: 6 | 8;
  /** 哈希算法 */
  algorithm: 'sha1' | 'sha256' | 'sha512';
  /** 时间步长（秒） */
  period: number;
  /** 窗口大小 */
  window: number;
}

/**
 * 生物识别数据接口
 */
export interface BiometricData {
  /** 生物识别类型 */
  type: 'fingerprint' | 'face' | 'iris' | 'voice';
  /** 模板数据 */
  template: Buffer;
  /** 置信度 */
  confidence?: number;
  /** 设备信息 */
  deviceInfo?: Record<string, any>;
}

/**
 * 认证中间件选项接口
 */
export interface AuthMiddlewareOptions {
  /** 是否必需认证 */
  required?: boolean;
  /** 所需权限 */
  permissions?: string[];
  /** 所需角色 */
  roles?: string[];
  /** 自定义验证逻辑 */
  customValidator?: (user: AuthUser) => boolean | Promise<boolean>;
}
