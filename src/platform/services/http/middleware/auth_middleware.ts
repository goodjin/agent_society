/**
 * API Gateway Authentication Middleware
 * @module http/middleware/auth_middleware
 *
 * Provides multiple authentication methods for API Gateway:
 * - JWT Authentication
 * - API Key Authentication
 * - OAuth Authentication
 */

import { JWTAuth } from '../../security/auth/jwt_auth.js';
import type { JWTConfig, AuthUser, JWTPayload } from '../../security/auth/types.js';

/**
 * Authentication type enum
 */
export enum AuthType {
  JWT = 'jwt',
  API_KEY = 'api_key',
  OAUTH = 'oauth',
  NONE = 'none'
}

/**
 * Authentication result interface
 */
export interface AuthResult {
  /** Whether authentication succeeded */
  authenticated: boolean;
  /** Authenticated user */
  user?: AuthUser;
  /** Error message */
  error?: string;
  /** Error code */
  errorCode?: string;
}

/**
 * API Key interface
 */
export interface APIKey {
  /** The API key value */
  key: string;
  /** User ID associated with the key */
  userId: string;
  /** Permissions granted to this key */
  permissions: string[];
  /** Rate limit (requests per minute) */
  rateLimit?: number;
  /** Whether the key is active */
  active: boolean;
  /** Key expiration timestamp */
  expiresAt?: number;
  /** Key creation timestamp */
  createdAt: number;
}

/**
 * OAuth token interface
 */
export interface OAuthToken {
  /** Access token */
  accessToken: string;
  /** Token type */
  tokenType: string;
  /** Expires in */
  expiresIn: number;
  /** Refresh token */
  refreshToken?: string;
  /** Scope */
  scope?: string;
}

/**
 * Authentication middleware configuration
 */
export interface AuthMiddlewareConfig {
  /** Supported authentication types */
  authTypes: AuthType[];
  /** JWT configuration */
  jwt?: JWTConfig;
  /** API Key store (for validation) */
  apiKeyStore?: Map<string, APIKey>;
  /** OAuth configuration */
  oauth?: {
    /** OAuth providers */
    providers: Record<string, any>;
    /** Token validation endpoint */
    validationEndpoint?: string;
  };
  /** Whether authentication is required */
  required?: boolean;
  /** Token extraction sources */
  tokenSources?: {
    /** Extract from Authorization header */
    header?: boolean;
    /** Extract from query parameters */
    query?: boolean;
    /** Extract from cookies */
    cookie?: boolean;
  };
}

/**
 * Gateway request interface
 */
export interface GatewayRequest {
  /** Request headers */
  headers?: Record<string, string>;
  /** Query parameters */
  query?: Record<string, string>;
  /** Cookies */
  cookies?: Record<string, string>;
  /** Request body */
  body?: any;
  /** Request path */
  path?: string;
  /** Request method */
  method?: string;
  /** Client IP */
  ip?: string;
}

/**
 * Gateway response interface
 */
export interface GatewayResponse {
  /** Status code */
  statusCode: number;
  /** Response body */
  body: any;
  /** Response headers */
  headers?: Record<string, string>;
}

/**
 * Next function type
 */
export type NextFunction = () => Promise<GatewayResponse>;

/**
 * Middleware function type
 */
export type MiddlewareFunction = (
  req: GatewayRequest,
  next: NextFunction
) => Promise<GatewayResponse>;

/**
 * Extract token from various sources
 */
function extractToken(req: GatewayRequest, sources: { header?: boolean; query?: boolean; cookie?: boolean } = {}): {
  token: string | null;
  type: AuthType;
} {
  const defaultSources = { header: true, query: true, cookie: true, ...sources };

  // Try Authorization header (Bearer token)
  if (defaultSources.header && req.headers) {
    const authHeader = req.headers['authorization'] || req.headers['Authorization'];
    if (authHeader?.startsWith('Bearer ')) {
      return { token: authHeader.substring(7), type: AuthType.JWT };
    }
    if (authHeader?.startsWith('Key ')) {
      return { token: authHeader.substring(4), type: AuthType.API_KEY };
    }
  }

  // Try query parameters
  if (defaultSources.query && req.query) {
    if (req.query['token']) {
      return { token: req.query['token'], type: AuthType.JWT };
    }
    if (req.query['api_key']) {
      return { token: req.query['api_key'], type: AuthType.API_KEY };
    }
    if (req.query['access_token']) {
      return { token: req.query['access_token'], type: AuthType.OAUTH };
    }
  }

  // Try cookies
  if (defaultSources.cookie && req.cookies) {
    if (req.cookies['access_token']) {
      return { token: req.cookies['access_token'], type: AuthType.JWT };
    }
    if (req.cookies['api_key']) {
      return { token: req.cookies['api_key'], type: AuthType.API_KEY };
    }
  }

  return { token: null, type: AuthType.NONE };
}

/**
 * JWT Authentication Strategy
 */
class JWTAuthStrategy {
  private jwtAuth: JWTAuth;

  constructor(config: JWTConfig) {
    this.jwtAuth = new JWTAuth(config);
  }

  /**
   * Authenticate with JWT
   */
  async authenticate(token: string): Promise<AuthResult> {
    try {
      const verification = this.jwtAuth.verifyJWT(token);

      if (!verification.valid) {
        return {
          authenticated: false,
          error: verification.error || 'Invalid token',
          errorCode: 'INVALID_TOKEN'
        };
      }

      const payload = verification.payload!;
      const user: AuthUser = {
        id: payload.sub,
        username: payload.data?.username || '',
        email: payload.data?.email,
        roles: payload.roles || [],
        permissions: payload.scope || [],
        attributes: payload.data
      };

      return { authenticated: true, user };
    } catch (error) {
      return {
        authenticated: false,
        error: error instanceof Error ? error.message : 'Authentication failed',
        errorCode: 'AUTH_ERROR'
      };
    }
  }

  /**
   * Generate JWT token
   */
  generateToken(user: AuthUser): string {
    return this.jwtAuth.generateAccessToken(user);
  }
}

/**
 * API Key Authentication Strategy
 */
class APIKeyAuthStrategy {
  private apiKeyStore: Map<string, APIKey>;

  constructor(apiKeyStore: Map<string, APIKey> = new Map()) {
    this.apiKeyStore = apiKeyStore;
  }

  /**
   * Authenticate with API Key
   */
  async authenticate(apiKey: string): Promise<AuthResult> {
    try {
      const keyData = this.apiKeyStore.get(apiKey);

      if (!keyData) {
        return {
          authenticated: false,
          error: 'Invalid API key',
          errorCode: 'INVALID_API_KEY'
        };
      }

      // Check if key is active
      if (!keyData.active) {
        return {
          authenticated: false,
          error: 'API key is inactive',
          errorCode: 'INACTIVE_API_KEY'
        };
      }

      // Check expiration
      if (keyData.expiresAt && Date.now() > keyData.expiresAt) {
        return {
          authenticated: false,
          error: 'API key has expired',
          errorCode: 'EXPIRED_API_KEY'
        };
      }

      // Construct user from API key
      const user: AuthUser = {
        id: keyData.userId,
        username: `api_key_${keyData.userId}`,
        roles: ['api_key'],
        permissions: keyData.permissions,
        attributes: {
          apiKey: apiKey,
          rateLimit: keyData.rateLimit
        }
      };

      return { authenticated: true, user };
    } catch (error) {
      return {
        authenticated: false,
        error: error instanceof Error ? error.message : 'API key authentication failed',
        errorCode: 'API_KEY_AUTH_ERROR'
      };
    }
  }

  /**
   * Add API key to store
   */
  addAPIKey(key: string, data: APIKey): void {
    this.apiKeyStore.set(key, data);
  }

  /**
   * Remove API key from store
   */
  removeAPIKey(key: string): boolean {
    return this.apiKeyStore.delete(key);
  }
}

/**
 * OAuth Authentication Strategy
 */
class OAuthAuthStrategy {
  private providers: Record<string, any>;
  private validationEndpoint?: string;

  constructor(config: { providers: Record<string, any>; validationEndpoint?: string }) {
    this.providers = config.providers;
    this.validationEndpoint = config.validationEndpoint;
  }

  /**
   * Authenticate with OAuth token
   */
  async authenticate(token: string): Promise<AuthResult> {
    try {
      // In a real implementation, this would validate the token with the OAuth provider
      // For now, we'll do a basic validation

      if (!token || token.length < 10) {
        return {
          authenticated: false,
          error: 'Invalid OAuth token',
          errorCode: 'INVALID_OAUTH_TOKEN'
        };
      }

      // Parse token (simplified - in reality, decode and validate JWT)
      const parts = token.split('.');
      if (parts.length !== 3) {
        return {
          authenticated: false,
          error: 'Malformed OAuth token',
          errorCode: 'MALFORMED_TOKEN'
        };
      }

      // Extract user info from token (simplified)
      const user: AuthUser = {
        id: 'oauth_user',
        username: 'oauth_user',
        roles: ['oauth'],
        permissions: ['read'],
        attributes: { oauthToken: token }
      };

      return { authenticated: true, user };
    } catch (error) {
      return {
        authenticated: false,
        error: error instanceof Error ? error.message : 'OAuth authentication failed',
        errorCode: 'OAUTH_AUTH_ERROR'
      };
    }
  }
}

/**
 * API Gateway Authentication Middleware
 */
export class AuthMiddleware {
  private config: Required<AuthMiddlewareConfig>;
  private jwtStrategy?: JWTAuthStrategy;
  private apiKeyStrategy?: APIKeyAuthStrategy;
  private oauthStrategy?: OAuthAuthStrategy;

  constructor(config: AuthMiddlewareConfig) {
    this.config = {
      authTypes: config.authTypes || [AuthType.JWT],
      jwt: config.jwt,
      apiKeyStore: config.apiKeyStore || new Map(),
      oauth: config.oauth,
      required: config.required ?? true,
      tokenSources: config.tokenSources || { header: true, query: true, cookie: true }
    };

    // Initialize strategies based on configured auth types
    if (this.config.authTypes.includes(AuthType.JWT) && this.config.jwt) {
      this.jwtStrategy = new JWTAuthStrategy(this.config.jwt);
    }

    if (this.config.authTypes.includes(AuthType.API_KEY)) {
      this.apiKeyStrategy = new APIKeyAuthStrategy(this.config.apiKeyStore);
    }

    if (this.config.authTypes.includes(AuthType.OAUTH) && this.config.oauth) {
      this.oauthStrategy = new OAuthAuthStrategy(this.config.oauth);
    }
  }

  /**
   * Create middleware function
   */
  createMiddleware(): MiddlewareFunction {
    return async (req: GatewayRequest, next: NextFunction): Promise<GatewayResponse> => {
      try {
        // Extract token from request
        const { token, type } = extractToken(req, this.config.tokenSources);

        // If no token found
        if (!token) {
          if (this.config.required) {
            return this.createErrorResponse(401, 'Authentication required', 'AUTH_REQUIRED');
          }
          // Authentication not required, proceed
          return await next();
        }

        // Authenticate based on token type
        let result: AuthResult;

        switch (type) {
          case AuthType.JWT:
            if (!this.jwtStrategy) {
              return this.createErrorResponse(401, 'JWT authentication not configured', 'AUTH_NOT_CONFIGURED');
            }
            result = await this.jwtStrategy.authenticate(token);
            break;

          case AuthType.API_KEY:
            if (!this.apiKeyStrategy) {
              return this.createErrorResponse(401, 'API key authentication not configured', 'AUTH_NOT_CONFIGURED');
            }
            result = await this.apiKeyStrategy.authenticate(token);
            break;

          case AuthType.OAUTH:
            if (!this.oauthStrategy) {
              return this.createErrorResponse(401, 'OAuth authentication not configured', 'AUTH_NOT_CONFIGURED');
            }
            result = await this.oauthStrategy.authenticate(token);
            break;

          default:
            return this.createErrorResponse(401, 'Unsupported authentication type', 'UNSUPPORTED_AUTH_TYPE');
        }

        // Check if authentication succeeded
        if (!result.authenticated) {
          return this.createErrorResponse(
            401,
            result.error || 'Authentication failed',
            result.errorCode || 'AUTH_FAILED'
          );
        }

        // Attach user to request
        (req as any).user = result.user;

        // Proceed to next middleware
        return await next();
      } catch (error) {
        return this.createErrorResponse(
          500,
          error instanceof Error ? error.message : 'Internal authentication error',
          'AUTH_INTERNAL_ERROR'
        );
      }
    };
  }

  /**
   * Create error response
   */
  private createErrorResponse(
    statusCode: number,
    message: string,
    errorCode: string
  ): GatewayResponse {
    return {
      statusCode,
      body: {
        error: message,
        errorCode,
        timestamp: new Date().toISOString()
      },
      headers: {
        'Content-Type': 'application/json',
        'WWW-Authenticate': 'Bearer'
      }
    };
  }

  /**
   * Add API key
   */
  addAPIKey(key: string, data: APIKey): void {
    this.apiKeyStrategy?.addAPIKey(key, data);
  }

  /**
   * Remove API key
   */
  removeAPIKey(key: string): boolean {
    return this.apiKeyStrategy?.removeAPIKey(key) ?? false;
  }
}

/**
 * Factory function to create authentication middleware
 */
export function createAuthMiddleware(config: AuthMiddlewareConfig): AuthMiddleware {
  return new AuthMiddleware(config);
}

/**
 * Create JWT-only authentication middleware
 */
export function createJWTAuthMiddleware(config: JWTConfig, required: boolean = true): AuthMiddleware {
  return new AuthMiddleware({
    authTypes: [AuthType.JWT],
    jwt: config,
    required
  });
}

/**
 * Create API Key-only authentication middleware
 */
export function createAPIKeyAuthMiddleware(
  apiKeyStore: Map<string, APIKey>,
  required: boolean = true
): AuthMiddleware {
  return new AuthMiddleware({
    authTypes: [AuthType.API_KEY],
    apiKeyStore,
    required
  });
}

/**
 * Create OAuth-only authentication middleware
 */
export function createOAuthAuthMiddleware(
  oauthConfig: { providers: Record<string, any>; validationEndpoint?: string },
  required: boolean = true
): AuthMiddleware {
  return new AuthMiddleware({
    authTypes: [AuthType.OAUTH],
    oauth: oauthConfig,
    required
  });
}

/**
 * Create multi-strategy authentication middleware
 */
export function createMultiAuthMiddleware(config: {
  jwt?: JWTConfig;
  apiKeyStore?: Map<string, APIKey>;
  oauth?: { providers: Record<string, any>; validationEndpoint?: string };
  required?: boolean;
}): AuthMiddleware {
  const authTypes: AuthType[] = [];
  if (config.jwt) authTypes.push(AuthType.JWT);
  if (config.apiKeyStore) authTypes.push(AuthType.API_KEY);
  if (config.oauth) authTypes.push(AuthType.OAUTH);

  return new AuthMiddleware({
    authTypes,
    jwt: config.jwt,
    apiKeyStore: config.apiKeyStore,
    oauth: config.oauth,
    required: config.required ?? true
  });
}
