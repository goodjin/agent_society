// @ts-nocheck
/**
 * 身份认证模块入口
 * @module security/auth
 */

// 类型定义
export * from './types.js';

// 配置管理
export * from './config.js';

// 认证上下文
export * from './context.js';

// JWT 认证
export * from './jwt_auth.js';

// OTP/TOTP 认证
export * from './otp_auth.js';

// OAuth 认证
export * from './oauth.js';

// 会话管理
export * from './session_manager.js';

// 重新导出常用创建函数
export {
  createAuthConfigManager,
  AuthConfigManager
} from './config.js';

export {
  createAuthContext,
  AuthContext,
  AsyncLocalStorage
} from './context.js';

export {
  createJWTAuth,
  JWTAuth
} from './jwt_auth.js';

export {
  createTOTPAuth,
  TOTPAuth,
  createMFAAuthManager,
  MFAAuthManager,
  BackupCodesGenerator,
  BiometricAuth
} from './otp_auth.js';

export {
  createOAuthClient,
  OAuthClient,
  createSocialLoginManager,
  SocialLoginManager,
  OpenIDConnectClient
} from './oauth.js';

export {
  createSessionManager,
  SessionManager,
  createSessionMiddleware,
  createSessionRotationMiddleware
} from './session_manager.js';
