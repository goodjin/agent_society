/**
 * API Gateway Middleware Bundle
 * @module http/middleware
 *
 * Comprehensive middleware collection for API Gateway:
 * - Authentication (JWT, API Key, OAuth)
 * - Authorization (RBAC)
 * - Rate Limiting (Multiple algorithms)
 * - Circuit Breaker & Degradation
 * - API Version Management
 */

// Import types and values for internal use
import type { MiddlewareFunction, GatewayRequest, GatewayResponse, NextFunction } from './auth_middleware';
import { AuthType } from './auth_middleware';
import type { ResourceType, ActionType } from './rbac_middleware';
import { RateLimitAlgorithm, RateLimitScope } from './rate_limiter';
import { CircuitState, DegradationStrategy } from './circuit_breaker';

// Import factory functions for internal use
import { createAuthMiddleware } from './auth_middleware';
import { createRBACMiddleware } from './rbac_middleware';
import { createRateLimitMiddleware } from './rate_limiter';
import { createCircuitBreakerMiddleware } from './circuit_breaker';
import { createVersionManagerMiddleware } from './version_manager';

// Authentication Middleware
export {
  AuthMiddleware,
  createAuthMiddleware,
  createJWTAuthMiddleware,
  createAPIKeyAuthMiddleware,
  createOAuthAuthMiddleware,
  createMultiAuthMiddleware
} from './auth_middleware';
export {
  AuthType,
  type AuthResult,
  type APIKey,
  type OAuthToken,
  type AuthMiddlewareConfig,
  type GatewayRequest,
  type GatewayResponse,
  type NextFunction,
  type MiddlewareFunction
} from './auth_middleware';

// RBAC Authorization Middleware
export {
  RBACMiddleware,
  createRBACMiddleware,
  requireRole,
  requirePermission
} from './rbac_middleware';
export {
  ResourceType,
  ActionType,
  type Permission,
  type PermissionCondition,
  type Role,
  type AuthContext,
  type AuthzResult,
  type RBACMiddlewareConfig
} from './rbac_middleware';

// Rate Limiting Middleware
export {
  RateLimitMiddleware,
  createRateLimitMiddleware,
  createIPRateLimitMiddleware,
  createUserRateLimitMiddleware,
  createAPIRateLimitMiddleware,
  createRoleRateLimitMiddleware
} from './rate_limiter';
export {
  RateLimitAlgorithm,
  RateLimitScope,
  type RateLimitResult,
  type RateLimitConfig,
  type RateLimitMiddlewareConfig
} from './rate_limiter';

// Circuit Breaker Middleware
export {
  CircuitBreaker,
  CircuitBreakerMiddleware,
  createCircuitBreakerMiddleware,
  createFailFastCircuitBreaker,
  createFallbackCircuitBreaker,
  createCachedCircuitBreaker,
  createRetryCircuitBreaker
} from './circuit_breaker';
export {
  CircuitState,
  DegradationStrategy,
  type CircuitBreakerConfig,
  type CircuitStatistics,
  type CircuitBreakerMiddlewareConfig
} from './circuit_breaker';

// Version Management Middleware
export {
  APIVersionManager,
  VersionManagerMiddleware,
  createVersionManagerMiddleware,
  createPathVersionMiddleware,
  createHeaderVersionMiddleware,
  createVersionDocumentationEndpoint
} from './version_manager';
export {
  VersionFormat,
  VersionStatus,
  type VersionConfig,
  type VersionTransform,
  type VersionDocumentation,
  type VersionManagerMiddlewareConfig
} from './version_manager';

/**
 * Gateway Middleware Chain
 * Provides a convenient way to chain multiple middleware
 */
export class GatewayMiddlewareChain {
  private middlewares: MiddlewareFunction[] = [];

  /**
   * Add middleware to chain
   */
  use(middleware: MiddlewareFunction): this {
    this.middlewares.push(middleware);
    return this;
  }

  /**
   * Execute middleware chain
   */
  async handle(req: GatewayRequest, handler: () => Promise<GatewayResponse>): Promise<GatewayResponse> {
    let index = 0;

    const next: NextFunction = async () => {
      if (index < this.middlewares.length) {
        return await this.middlewares[index++](req, next);
      }
      return await handler();
    };

    return next();
  }

  /**
   * Create a complete API Gateway middleware stack
   */
  static createDefaultStack(config: {
    auth?: any;
    rbac?: any;
    rateLimit?: any;
    circuitBreaker?: any;
    version?: any;
  }): GatewayMiddlewareChain {
    const chain = new GatewayMiddlewareChain();

    // Add authentication middleware
    if (config.auth) {
      chain.use(createAuthMiddleware(config.auth).createMiddleware());
    }

    // Add RBAC middleware
    if (config.rbac) {
      chain.use(createRBACMiddleware(config.rbac).createMiddleware());
    }

    // Add rate limiting middleware
    if (config.rateLimit) {
      chain.use(createRateLimitMiddleware(config.rateLimit).createMiddleware());
    }

    // Add circuit breaker middleware
    if (config.circuitBreaker) {
      chain.use(createCircuitBreakerMiddleware(config.circuitBreaker).createMiddleware());
    }

    // Add version management middleware
    if (config.version) {
      chain.use(createVersionManagerMiddleware(config.version).createMiddleware());
    }

    return chain;
  }
}

/**
 * Middleware Presets
 * Common middleware configurations for different use cases
 */
export const MiddlewarePresets = {
  /**
   * Public API preset (rate limited, circuit breaker)
   */
  publicAPI: (config: { rateLimit: number; window: number }) => ({
    rateLimit: {
      default: { limit: config.rateLimit, window: config.window, algorithm: RateLimitAlgorithm.SLIDING_WINDOW }
    },
    circuitBreaker: {
      default: {
        failureThreshold: 10,
        successThreshold: 2,
        timeout: 60000,
        rollingWindow: 60000,
        minRequests: 5,
        degradationStrategy: DegradationStrategy.CACHED
      }
    }
  }),

  /**
   * Authenticated API preset (auth, rate limit, circuit breaker)
   */
  authenticatedAPI: (config: {
    jwt: any;
    rateLimit: number;
    window: number;
  }) => ({
    auth: {
      authTypes: [AuthType.JWT],
      jwt: config.jwt,
      required: true
    },
    rateLimit: {
      default: { limit: config.rateLimit, window: config.window, algorithm: RateLimitAlgorithm.SLIDING_WINDOW },
      byScope: {
        [RateLimitScope.USER]: { limit: config.rateLimit, window: config.window, algorithm: RateLimitAlgorithm.SLIDING_WINDOW }
      }
    },
    circuitBreaker: {
      default: {
        failureThreshold: 5,
        successThreshold: 2,
        timeout: 30000,
        rollingWindow: 60000,
        minRequests: 3,
        degradationStrategy: DegradationStrategy.FALLBACK,
        fallbackResponse: { message: 'Service temporarily unavailable' }
      }
    }
  }),

  /**
   * Admin API preset (auth, rbac, rate limit, circuit breaker)
   */
  adminAPI: (config: { jwt: any }) => ({
    auth: {
      authTypes: [AuthType.JWT],
      jwt: config.jwt,
      required: true
    },
    rbac: {
      initializeDefaultRoles: true
    },
    rateLimit: {
      default: { limit: 100, window: 60000, algorithm: RateLimitAlgorithm.TOKEN_BUCKET },
      byRole: {
        admin: { limit: 1000, window: 60000, algorithm: RateLimitAlgorithm.TOKEN_BUCKET }
      }
    },
    circuitBreaker: {
      default: {
        failureThreshold: 3,
        successThreshold: 2,
        timeout: 10000,
        rollingWindow: 30000,
        minRequests: 2,
        degradationStrategy: DegradationStrategy.FAIL_FAST
      }
    }
  }),

  /**
   * Internal API preset (minimal protection)
   */
  internalAPI: () => ({
    rateLimit: {
      default: { limit: 10000, window: 60000, algorithm: RateLimitAlgorithm.TOKEN_BUCKET }
    },
    circuitBreaker: {
      default: {
        failureThreshold: 20,
        successThreshold: 5,
        timeout: 30000,
        rollingWindow: 120000,
        minRequests: 10,
        degradationStrategy: DegradationStrategy.RETRY,
        maxRetries: 5,
        retryDelay: 500
      }
    }
  })
};
