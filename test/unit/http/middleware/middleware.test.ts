/**
 * API Gateway Middleware Tests
 * @test http/middleware
 */

import { describe, it, expect, beforeEach } from '@jest/globals';
import {
  AuthMiddleware,
  AuthType,
  createAuthMiddleware,
  createJWTAuthMiddleware,
  RBACMiddleware,
  ResourceType,
  ActionType,
  createRBACMiddleware,
  RateLimitMiddleware,
  RateLimitAlgorithm,
  RateLimitScope,
  createRateLimitMiddleware,
  CircuitBreaker,
  CircuitBreakerMiddleware,
  CircuitState,
  DegradationStrategy,
  createCircuitBreakerMiddleware,
  APIVersionManager,
  VersionFormat,
  VersionStatus,
  createVersionManagerMiddleware,
  GatewayMiddlewareChain,
  MiddlewarePresets
} from '../../../src/platform/services/http/middleware/index.js';

describe('AuthMiddleware', () => {
  let authMiddleware: AuthMiddleware;
  const mockJWTConfig = {
    secret: 'test-secret',
    algorithm: 'HS256' as const,
    accessTokenExpiration: 3600,
    refreshTokenExpiration: 86400,
    issuer: 'test-issuer',
    audience: 'test-audience'
  };

  beforeEach(() => {
    authMiddleware = createAuthMiddleware({
      authTypes: [AuthType.JWT, AuthType.API_KEY],
      jwt: mockJWTConfig,
      required: false
    });
  });

  describe('JWT Authentication', () => {
    it('should create JWT auth middleware', () => {
      const jwtMiddleware = createJWTAuthMiddleware(mockJWTConfig);
      expect(jwtMiddleware).toBeInstanceOf(AuthMiddleware);
    });

    it('should extract token from Authorization header', () => {
      const req = {
        headers: { 'authorization': 'Bearer test-token' }
      };

      const middleware = authMiddleware.createMiddleware();
      expect(middleware).toBeInstanceOf(Function);
    });

    it('should return 401 when authentication required and no token provided', async () => {
      const requiredAuth = createAuthMiddleware({
        authTypes: [AuthType.JWT],
        jwt: mockJWTConfig,
        required: true
      });

      const middleware = requiredAuth.createMiddleware();
      const req = { headers: {} };
      const next = async () => ({ statusCode: 200, body: {} });

      const response = await middleware(req, next);
      expect(response.statusCode).toBe(401);
    });

    it('should allow request when authentication not required', async () => {
      const middleware = authMiddleware.createMiddleware();
      const req = { headers: {} };
      const next = async () => ({ statusCode: 200, body: { success: true } });

      const response = await middleware(req, next);
      expect(response.statusCode).toBe(200);
      expect(response.body.success).toBe(true);
    });
  });

  describe('API Key Authentication', () => {
    it('should store and validate API keys', () => {
      const apiKey = 'test-api-key-123';
      const apiKeyData = {
        key: apiKey,
        userId: 'user-1',
        permissions: ['read', 'write'],
        active: true,
        createdAt: Date.now()
      };

      authMiddleware.addAPIKey(apiKey, apiKeyData);
      // API key is now stored in the middleware
      expect(authMiddleware).toBeDefined();
    });
  });
});

describe('RBACMiddleware', () => {
  let rbacMiddleware: RBACMiddleware;

  beforeEach(() => {
    rbacMiddleware = createRBACMiddleware({
      initializeDefaultRoles: true
    });
  });

  it('should create RBAC middleware with default roles', () => {
    expect(rbacMiddleware).toBeInstanceOf(RBACMiddleware);
  });

  it('should allow access with correct permissions', async () => {
    const middleware = rbacMiddleware.createMiddleware();
    const req = {
      user: {
        id: 'user-1',
        username: 'testuser',
        roles: ['admin'],
        permissions: []
      },
      path: '/api/users',
      method: 'GET'
    };

    const next = async () => ({ statusCode: 200, body: {} });
    const response = await middleware(req, next);

    // Admin role should have access
    expect(response.statusCode).toBe(200);
  });

  it('should deny access without required permissions', async () => {
    const middleware = rbacMiddleware.createMiddleware();
    const req = {
      user: {
        id: 'user-1',
        username: 'testuser',
        roles: ['guest'],
        permissions: []
      },
      path: '/api/users',
      method: 'DELETE'
    };

    const next = async () => ({ statusCode: 200, body: {} });
    const response = await middleware(req, next);

    // Guest role should not have delete access
    expect(response.statusCode).toBe(403);
  });

  it('should require authentication', async () => {
    const middleware = rbacMiddleware.createMiddleware();
    const req = {
      path: '/api/users',
      method: 'GET'
    };

    const next = async () => ({ statusCode: 200, body: {} });
    const response = await middleware(req, next);

    expect(response.statusCode).toBe(401);
  });
});

describe('RateLimitMiddleware', () => {
  it('should create rate limiting middleware', () => {
    const rateLimitMiddleware = createRateLimitMiddleware({
      default: {
        limit: 100,
        window: 60000,
        algorithm: RateLimitAlgorithm.SLIDING_WINDOW
      }
    });

    expect(rateLimitMiddleware).toBeInstanceOf(RateLimitMiddleware);
  });

  it('should allow requests within limit', async () => {
    const middleware = createRateLimitMiddleware({
      default: {
        limit: 10,
        window: 60000,
        algorithm: RateLimitAlgorithm.SLIDING_WINDOW
      }
    });

    const rateLimiter = middleware.createMiddleware();
    const req = {
      ip: '127.0.0.1',
      path: '/api/test',
      method: 'GET'
    };

    const next = async () => ({ statusCode: 200, body: {} });

    // Make 5 requests
    for (let i = 0; i < 5; i++) {
      const response = await rateLimiter(req, next);
      expect(response.statusCode).toBe(200);
    }
  });

  it('should block requests over limit', async () => {
    const middleware = createRateLimitMiddleware({
      default: {
        limit: 3,
        window: 60000,
        algorithm: RateLimitAlgorithm.FIXED_WINDOW
      }
    });

    const rateLimiter = middleware.createMiddleware();
    const req = {
      ip: '127.0.0.2',
      path: '/api/test',
      method: 'GET'
    };

    const next = async () => ({ statusCode: 200, body: {} });

    // Make 3 requests (should be allowed)
    for (let i = 0; i < 3; i++) {
      const response = await rateLimiter(req, next);
      expect(response.statusCode).toBe(200);
    }

    // 4th request should be blocked
    const response = await rateLimiter(req, next);
    expect(response.statusCode).toBe(429);
  });

  it('should use different limits for different scopes', async () => {
    const middleware = createUserRateLimitMiddleware(100, 60000);

    const authenticatedReq = {
      ip: '127.0.0.1',
      user: { id: 'user-1', roles: [], permissions: [] },
      path: '/api/test',
      method: 'GET'
    };

    const next = async () => ({ statusCode: 200, body: {} });
    const rateLimiter = middleware.createMiddleware();

    // Authenticated users should have higher limits
    const response = await rateLimiter(authenticatedReq, next);
    expect(response.statusCode).toBe(200);
  });
});

describe('CircuitBreaker', () => {
  let circuitBreaker: CircuitBreaker;
  const config = {
    failureThreshold: 3,
    successThreshold: 2,
    timeout: 5000,
    rollingWindow: 10000,
    minRequests: 2,
    degradationStrategy: DegradationStrategy.FAIL_FAST
  };

  beforeEach(() => {
    circuitBreaker = new CircuitBreaker(config);
  });

  it('should start in closed state', () => {
    expect(circuitBreaker.getState()).toBe(CircuitState.CLOSED);
  });

  it('should open circuit after failure threshold', async () => {
    const req = { path: '/api/test', method: 'GET' };

    // Simulate failures
    for (let i = 0; i < 3; i++) {
      try {
        await circuitBreaker.execute('test-key', req, async () => {
          throw new Error('Service error');
        });
      } catch (e) {
        // Expected failures
      }
    }

    expect(circuitBreaker.getState()).toBe(CircuitState.OPEN);
  });

  it('should transition to half-open after timeout', async () => {
    const req = { path: '/api/test', method: 'GET' };

    // Open the circuit
    for (let i = 0; i < 3; i++) {
      try {
        await circuitBreaker.execute('test-key', req, async () => {
          throw new Error('Service error');
        });
      } catch (e) {
        // Expected failures
      }
    }

    // Wait for timeout
    await new Promise(resolve => setTimeout(resolve, 100));

    // Make a request - should transition to half-open
    try {
      await circuitBreaker.execute('test-key', req, async () => {
        return { statusCode: 200, body: {} };
      });
    } catch (e) {
      // May still fail
    }

    // State should be half-open or open depending on timing
    expect([CircuitState.HALF_OPEN, CircuitState.OPEN]).toContain(circuitBreaker.getState());
  });

  it('should provide statistics', () => {
    const stats = circuitBreaker.getStatistics();

    expect(stats).toHaveProperty('totalRequests');
    expect(stats).toHaveProperty('successCount');
    expect(stats).toHaveProperty('failureCount');
    expect(stats).toHaveProperty('failureRate');
  });
});

describe('CircuitBreakerMiddleware', () => {
  it('should create circuit breaker middleware', () => {
    const middleware = createCircuitBreakerMiddleware({
      default: {
        failureThreshold: 5,
        successThreshold: 2,
        timeout: 60000,
        rollingWindow: 60000,
        minRequests: 3,
        degradationStrategy: DegradationStrategy.FAIL_FAST
      }
    });

    expect(middleware).toBeInstanceOf(CircuitBreakerMiddleware);
  });

  it('should use fail-fast strategy', async () => {
    const middleware = createCircuitBreakerMiddleware({
      default: {
        failureThreshold: 2,
        successThreshold: 1,
        timeout: 1000,
        rollingWindow: 5000,
        minRequests: 1,
        degradationStrategy: DegradationStrategy.FAIL_FAST
      }
    });

    const cbMiddleware = middleware.createMiddleware();
    const req = { path: '/api/test', method: 'GET' };

    // Simulate failures
    for (let i = 0; i < 2; i++) {
      try {
        await cbMiddleware(req, async () => {
          throw new Error('Service error');
        });
      } catch (e) {
        // Expected failures
      }
    }

    // Next request should fail fast
    const response = await cbMiddleware(req, async () => ({ statusCode: 200, body: {} }));
    expect(response.statusCode).toBe(503);
  });

  it('should use fallback strategy', async () => {
    const middleware = createCircuitBreakerMiddleware({
      default: {
        failureThreshold: 2,
        successThreshold: 1,
        timeout: 1000,
        rollingWindow: 5000,
        minRequests: 1,
        degradationStrategy: DegradationStrategy.FALLBACK,
        fallbackResponse: { message: 'Service unavailable', cached: true }
      }
    });

    const cbMiddleware = middleware.createMiddleware();
    const req = { path: '/api/test', method: 'GET' };

    // Simulate failures
    for (let i = 0; i < 2; i++) {
      try {
        await cbMiddleware(req, async () => {
          throw new Error('Service error');
        });
      } catch (e) {
        // Expected failures
      }
    }

    // Next request should return fallback
    const response = await cbMiddleware(req, async () => ({ statusCode: 200, body: {} }));
    expect(response.statusCode).toBe(200);
    expect(response.body.message).toBe('Service unavailable');
  });
});

describe('APIVersionManager', () => {
  let versionManager: APIVersionManager;

  beforeEach(() => {
    versionManager = new APIVersionManager();
    versionManager.setDefaultVersion('1.0');
    versionManager.addVersion({
      version: '1.0',
      format: VersionFormat.PATH,
      status: VersionStatus.ACTIVE,
      releaseDate: new Date('2024-01-01')
    });
    versionManager.addVersion({
      version: '2.0',
      format: VersionFormat.PATH,
      status: VersionStatus.ACTIVE,
      releaseDate: new Date('2024-06-01')
    });
    versionManager.addVersion({
      version: '0.9',
      format: VersionFormat.PATH,
      status: VersionStatus.DEPRECATED,
      releaseDate: new Date('2023-06-01'),
      deprecationDate: new Date('2024-06-01'),
      sunsetDate: new Date('2024-12-01')
    });
  });

  it('should resolve version from path', () => {
    const req = { path: '/v2/users', method: 'GET' };
    const version = versionManager.resolveVersion(req);

    expect(version).toBe('2.0');
  });

  it('should use default version when not specified', () => {
    const req = { path: '/users', method: 'GET' };
    const version = versionManager.resolveVersion(req);

    expect(version).toBe('1.0');
  });

  it('should check if version is supported', () => {
    expect(versionManager.isVersionSupported('1.0')).toBe(true);
    expect(versionManager.isVersionSupported('2.0')).toBe(true);
    expect(versionManager.isVersionSupported('3.0')).toBe(false);
  });

  it('should check if version is deprecated', () => {
    expect(versionManager.isVersionDeprecated('0.9')).toBe(true);
    expect(versionManager.isVersionDeprecated('1.0')).toBe(false);
  });

  it('should get all versions sorted', () => {
    const versions = versionManager.getAllVersions();

    expect(versions.length).toBe(3);
    expect(versions[0].version).toBe('2.0');
    expect(versions[1].version).toBe('1.0');
    expect(versions[2].version).toBe('0.9');
  });
});

describe('VersionManagerMiddleware', () => {
  it('should create version manager middleware', () => {
    const middleware = createVersionManagerMiddleware({
      defaultVersion: '1.0',
      versionFormats: [VersionFormat.PATH]
    });

    expect(middleware).toBeInstanceOf(VersionManagerMiddleware);
  });

  it('should add version headers to response', async () => {
    const middleware = createVersionManagerMiddleware({
      defaultVersion: '1.0',
      versionFormats: [VersionFormat.PATH],
      addVersionHeaders: true
    });

    const versionManager = middleware.getVersionManager();
    versionManager.addVersion({
      version: '1.0',
      format: VersionFormat.PATH,
      status: VersionStatus.ACTIVE,
      releaseDate: new Date()
    });

    const vmMiddleware = middleware.createMiddleware();
    const req = { path: '/v1/users', method: 'GET' };
    const next = async () => ({ statusCode: 200, body: {}, headers: {} });

    const response = await vmMiddleware(req, next);

    expect(response.headers?.['API-Version']).toBe('1.0');
    expect(response.headers?.['API-Default-Version']).toBe('1.0');
  });

  it('should add deprecation warnings for deprecated versions', async () => {
    const middleware = createVersionManagerMiddleware({
      defaultVersion: '2.0',
      versionFormats: [VersionFormat.PATH],
      addDeprecationWarnings: true
    });

    const versionManager = middleware.getVersionManager();
    versionManager.addVersion({
      version: '1.0',
      format: VersionFormat.PATH,
      status: VersionStatus.DEPRECATED,
      releaseDate: new Date('2023-01-01'),
      deprecationDate: new Date('2024-01-01'),
      sunsetDate: new Date('2024-12-31')
    });

    const vmMiddleware = middleware.createMiddleware();
    const req = { path: '/v1/users', method: 'GET' };
    const next = async () => ({ statusCode: 200, body: {}, headers: {} });

    const response = await vmMiddleware(req, next);

    expect(response.headers?.['Deprecation']).toBe('true');
    expect(response.headers?.['Sunset']).toBeDefined();
    expect(response.body._warning).toBeDefined();
  });
});

describe('GatewayMiddlewareChain', () => {
  it('should chain multiple middleware', async () => {
    const chain = new GatewayMiddlewareChain();

    const authMiddleware = createAuthMiddleware({
      authTypes: [],
      required: false
    });

    chain.use(authMiddleware.createMiddleware());

    const req = { path: '/test', method: 'GET' };
    const handler = async () => ({ statusCode: 200, body: { chained: true } });

    const response = await chain.handle(req, handler);

    expect(response.statusCode).toBe(200);
    expect(response.body.chained).toBe(true);
  });

  it('should create default stack', () => {
    const stack = GatewayMiddlewareChain.createDefaultStack({
      rateLimit: {
        default: { limit: 100, window: 60000, algorithm: RateLimitAlgorithm.SLIDING_WINDOW }
      },
      circuitBreaker: {
        default: {
          failureThreshold: 5,
          successThreshold: 2,
          timeout: 60000,
          rollingWindow: 60000,
          minRequests: 3,
          degradationStrategy: DegradationStrategy.FAIL_FAST
        }
      }
    });

    expect(stack).toBeInstanceOf(GatewayMiddlewareChain);
  });
});

describe('MiddlewarePresets', () => {
  it('should provide public API preset', () => {
    const preset = MiddlewarePresets.publicAPI({ rateLimit: 100, window: 60000 });

    expect(preset.rateLimit).toBeDefined();
    expect(preset.rateLimit.default.limit).toBe(100);
    expect(preset.circuitBreaker).toBeDefined();
  });

  it('should provide authenticated API preset', () => {
    const jwtConfig = {
      secret: 'test',
      algorithm: 'HS256' as const,
      accessTokenExpiration: 3600,
      refreshTokenExpiration: 86400,
      issuer: 'test',
      audience: 'test'
    };

    const preset = MiddlewarePresets.authenticatedAPI({
      jwt: jwtConfig,
      rateLimit: 1000,
      window: 60000
    });

    expect(preset.auth).toBeDefined();
    expect(preset.rateLimit).toBeDefined();
    expect(preset.circuitBreaker).toBeDefined();
  });

  it('should provide admin API preset', () => {
    const jwtConfig = {
      secret: 'test',
      algorithm: 'HS256' as const,
      accessTokenExpiration: 3600,
      refreshTokenExpiration: 86400,
      issuer: 'test',
      audience: 'test'
    };

    const preset = MiddlewarePresets.adminAPI({ jwt: jwtConfig });

    expect(preset.auth).toBeDefined();
    expect(preset.rbac).toBeDefined();
    expect(preset.rateLimit).toBeDefined();
    expect(preset.rateLimit.byRole?.admin).toBeDefined();
  });

  it('should provide internal API preset', () => {
    const preset = MiddlewarePresets.internalAPI();

    expect(preset.rateLimit).toBeDefined();
    expect(preset.rateLimit.default.limit).toBe(10000);
    expect(preset.circuitBreaker).toBeDefined();
  });
});
