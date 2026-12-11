/**
 * API Gateway Middleware Integration Example
 * @example api-gateway-middleware
 *
 * This example demonstrates how to use all the API Gateway middleware components
 * together to create a comprehensive API Gateway.
 */

import {
  GatewayMiddlewareChain,
  MiddlewarePresets,
  AuthType,
  RateLimitAlgorithm,
  DegradationStrategy,
  VersionFormat,
  VersionStatus,
  ResourceType,
  ActionType
} from '../src/platform/services/http/middleware/index.js';

/**
 * Example 1: Basic API Gateway with Authentication
 */
async function example1_BasicGateway() {
  console.log('\n=== Example 1: Basic API Gateway ===\n');

  const chain = new GatewayMiddlewareChain();

  // Add JWT authentication
  const authMiddleware = await import('../src/platform/services/http/middleware/auth_middleware.js');
  chain.use(
    authMiddleware.createJWTAuthMiddleware(
      {
        secret: 'your-secret-key-here',
        algorithm: 'HS256',
        accessTokenExpiration: 3600,
        refreshTokenExpiration: 86400,
        issuer: 'my-api',
        audience: 'api-users'
      },
      true
    ).createMiddleware()
  );

  console.log('✓ JWT authentication middleware added');
  console.log('✓ Basic gateway chain created');
}

/**
 * Example 2: Rate Limited API Gateway
 */
async function example2_RateLimitedGateway() {
  console.log('\n=== Example 2: Rate Limited API Gateway ===\n');

  const chain = new GatewayMiddlewareChain();

  // Add rate limiting
  const rateLimiterMiddleware = await import('../src/platform/services/http/middleware/rate_limiter.js');

  const ipRateLimit = rateLimiterMiddleware.createIPRateLimitMiddleware(
    100, // 100 requests
    60000, // per 60 seconds
    rateLimiterMiddleware.RateLimitAlgorithm.SLIDING_WINDOW
  );

  chain.use(ipRateLimit.createMiddleware());

  console.log('✓ IP-based rate limiting added (100 requests/minute)');
  console.log('✓ Sliding window algorithm configured');
}

/**
 * Example 3: Protected API Gateway with RBAC
 */
async function example3_ProtectedGateway() {
  console.log('\n=== Example 3: Protected API Gateway with RBAC ===\n');

  const chain = new GatewayMiddlewareChain();

  // Add authentication
  const authMiddleware = await import('../src/platform/services/http/middleware/auth_middleware.js');
  chain.use(
    authMiddleware.createAuthMiddleware({
      authTypes: [AuthType.JWT, AuthType.API_KEY],
      jwt: {
        secret: 'your-secret-key',
        algorithm: 'HS256',
        accessTokenExpiration: 3600,
        refreshTokenExpiration: 86400,
        issuer: 'my-api',
        audience: 'api-users'
      },
      required: true
    }).createMiddleware()
  );

  // Add RBAC authorization
  const rbacMiddleware = await import('../src/platform/services/http/middleware/rbac_middleware.js');
  chain.use(
    rbacMiddleware.createRBACMiddleware({
      initializeDefaultRoles: true
    }).createMiddleware()
  );

  console.log('✓ Multi-strategy authentication added (JWT + API Key)');
  console.log('✓ RBAC authorization with default roles added');
  console.log('✓ Role-based access control enabled');
}

/**
 * Example 4: Resilient API Gateway with Circuit Breaker
 */
async function example4_ResilientGateway() {
  console.log('\n=== Example 4: Resilient API Gateway with Circuit Breaker ===\n');

  const chain = new GatewayMiddlewareChain();

  // Add rate limiting
  const rateLimiterMiddleware = await import('../src/platform/services/http/middleware/rate_limiter.js');
  chain.use(
    rateLimiterMiddleware.createRateLimitMiddleware({
      default: {
        limit: 100,
        window: 60000,
        algorithm: RateLimitAlgorithm.SLIDING_WINDOW
      }
    }).createMiddleware()
  );

  // Add circuit breaker with fallback
  const circuitBreakerMiddleware = await import('../src/platform/services/http/middleware/circuit_breaker.js');
  chain.use(
    circuitBreakerMiddleware.createCircuitBreakerMiddleware({
      default: {
        failureThreshold: 5,
        successThreshold: 2,
        timeout: 30000,
        rollingWindow: 60000,
        minRequests: 3,
        degradationStrategy: DegradationStrategy.FALLBACK,
        fallbackResponse: {
          message: 'Service temporarily unavailable',
          cachedData: null
        }
      }
    }).createMiddleware()
  );

  console.log('✓ Rate limiting added (100 requests/minute)');
  console.log('✓ Circuit breaker added with fallback strategy');
  console.log('✓ Automatic failure detection and recovery enabled');
}

/**
 * Example 5: Versioned API Gateway
 */
async function example5_VersionedGateway() {
  console.log('\n=== Example 5: Versioned API Gateway ===\n');

  const chain = new GatewayMiddlewareChain();

  // Add version management
  const versionMiddleware = await import('../src/platform/services/http/middleware/version_manager.js');

  const versionManager = versionMiddleware.createVersionManagerMiddleware({
    defaultVersion: '2.0',
    versionFormats: [VersionFormat.PATH, VersionFormat.HEADER],
    addVersionHeaders: true,
    addDeprecationWarnings: true
  });

  const vm = versionManager.getVersionManager();

  // Add versions
  vm.addVersion({
    version: '1.0',
    format: VersionFormat.PATH,
    status: VersionStatus.DEPRECATED,
    releaseDate: new Date('2024-01-01'),
    deprecationDate: new Date('2024-06-01'),
    sunsetDate: new Date('2024-12-31')
  });

  vm.addVersion({
    version: '2.0',
    format: VersionFormat.PATH,
    status: VersionStatus.ACTIVE,
    releaseDate: new Date('2024-06-01')
  });

  chain.use(versionManager.createMiddleware());

  console.log('✓ Version management added (path and header-based)');
  console.log('✓ Version 1.0 marked as deprecated');
  console.log('✓ Version 2.0 marked as active');
  console.log('✓ Deprecation warnings enabled');
}

/**
 * Example 6: Complete Production API Gateway
 */
async function example6_ProductionGateway() {
  console.log('\n=== Example 6: Complete Production API Gateway ===\n');

  // Use the public API preset
  const publicGateway = GatewayMiddlewareChain.createDefaultStack(
    MiddlewarePresets.publicAPI({
      rateLimit: 100,
      window: 60000
    })
  );

  console.log('✓ Public API Gateway created with preset:');
  console.log('  - Rate limiting: 100 requests/minute');
  console.log('  - Circuit breaker: Cached degradation');

  // Use the authenticated API preset
  const jwtConfig = {
    secret: 'your-secret-key',
    algorithm: 'HS256' as const,
    accessTokenExpiration: 3600,
    refreshTokenExpiration: 86400,
    issuer: 'my-api',
    audience: 'api-users'
  };

  const authenticatedGateway = GatewayMiddlewareChain.createDefaultStack(
    MiddlewarePresets.authenticatedAPI({
      jwt: jwtConfig,
      rateLimit: 1000,
      window: 60000
    })
  );

  console.log('\n✓ Authenticated API Gateway created with preset:');
  console.log('  - JWT authentication');
  console.log('  - User-based rate limiting: 1000 requests/minute');
  console.log('  - Circuit breaker: Fallback degradation');

  // Use the admin API preset
  const adminGateway = GatewayMiddlewareChain.createDefaultStack(
    MiddlewarePresets.adminAPI({
      jwt: jwtConfig
    })
  );

  console.log('\n✓ Admin API Gateway created with preset:');
  console.log('  - JWT authentication');
  console.log('  - RBAC authorization');
  console.log('  - Role-based rate limiting');
  console.log('  - Circuit breaker: Fail-fast degradation');
}

/**
 * Example 7: Custom Role-Based Rate Limiting
 */
async function example7_CustomRateLimiting() {
  console.log('\n=== Example 7: Custom Role-Based Rate Limiting ===\n');

  const chain = new GatewayMiddlewareChain();

  // Add authentication first
  const authMiddleware = await import('../src/platform/services/http/middleware/auth_middleware.js');
  chain.use(
    authMiddleware.createAuthMiddleware({
      authTypes: [AuthType.JWT],
      jwt: {
        secret: 'your-secret-key',
        algorithm: 'HS256',
        accessTokenExpiration: 3600,
        refreshTokenExpiration: 86400,
        issuer: 'my-api',
        audience: 'api-users'
      },
      required: true
    }).createMiddleware()
  );

  // Add role-based rate limiting
  const rateLimiterMiddleware = await import('../src/platform/services/http/middleware/rate_limiter.js');
  chain.use(
    rateLimiterMiddleware.createRoleRateLimitMiddleware(
      {
        premium: { limit: 10000, window: 60000 },
        standard: { limit: 1000, window: 60000 },
        free: { limit: 100, window: 60000 }
      },
      100, // default for anonymous
      60000,
      RateLimitAlgorithm.TOKEN_BUCKET
    ).createMiddleware()
  );

  console.log('✓ JWT authentication added');
  console.log('✓ Role-based rate limiting configured:');
  console.log('  - Premium: 10,000 requests/minute');
  console.log('  - Standard: 1,000 requests/minute');
  console.log('  - Free: 100 requests/minute');
  console.log('  - Anonymous: 100 requests/minute');
}

/**
 * Example 8: API-Specific Rate Limiting
 */
async function example8_APISpecificRateLimiting() {
  console.log('\n=== Example 8: API-Specific Rate Limiting ===\n');

  const chain = new GatewayMiddlewareChain();

  // Add API-specific rate limiting
  const rateLimiterMiddleware = await import('../src/platform/services/http/middleware/rate_limiter.js');
  chain.use(
    rateLimiterMiddleware.createAPIRateLimitMiddleware(
      {
        'GET:/api/popular': { limit: 1000, window: 60000 },
        'POST:/api/upload': { limit: 10, window: 60000 },
        'GET:/api/search': { limit: 100, window: 60000 },
        'POST:/api/webhooks': { limit: 1000, window: 60000 }
      },
      100, // default limit
      60000, // default window
      RateLimitAlgorithm.TOKEN_BUCKET
    ).createMiddleware()
  );

  console.log('✓ API-specific rate limiting configured:');
  console.log('  - GET /api/popular: 1,000 requests/minute');
  console.log('  - POST /api/upload: 10 requests/minute');
  console.log('  - GET /api/search: 100 requests/minute');
  console.log('  - POST /api/webhooks: 1,000 requests/minute');
  console.log('  - Default: 100 requests/minute');
}

/**
 * Example 9: Custom Circuit Breaker Configuration
 */
async function example9_CustomCircuitBreaker() {
  console.log('\n=== Example 9: Custom Circuit Breaker Configuration ===\n');

  const chain = new GatewayMiddlewareChain();

  // Add circuit breaker with custom configuration
  const circuitBreakerMiddleware = await import('../src/platform/services/http/middleware/circuit_breaker.js');
  chain.use(
    circuitBreakerMiddleware.createCircuitBreakerMiddleware({
      default: {
        failureThreshold: 3,
        successThreshold: 2,
        timeout: 10000,
        rollingWindow: 30000,
        minRequests: 2,
        degradationStrategy: DegradationStrategy.RETRY,
        maxRetries: 3,
        retryDelay: 1000
      },
      byEndpoint: {
        'GET:/api/external': {
          failureThreshold: 5,
          successThreshold: 2,
          timeout: 30000,
          rollingWindow: 60000,
          minRequests: 3,
          degradationStrategy: DegradationStrategy.FALLBACK,
          fallbackResponse: { data: 'cached response' }
        },
        'POST:/api/critical': {
          failureThreshold: 2,
          successThreshold: 3,
          timeout: 5000,
          rollingWindow: 15000,
          minRequests: 1,
          degradationStrategy: DegradationStrategy.FAIL_FAST
        }
      }
    }).createMiddleware()
  );

  console.log('✓ Custom circuit breaker configured:');
  console.log('  - Default: Retry strategy (3 retries, 1s delay)');
  console.log('  - GET /api/external: Fallback with cached response');
  console.log('  - POST /api/critical: Fail-fast (no retries)');
}

/**
 * Run all examples
 */
async function runAllExamples() {
  console.log('╔═══════════════════════════════════════════════════════════════╗');
  console.log('║   API Gateway Middleware - Integration Examples             ║');
  console.log('╚═══════════════════════════════════════════════════════════════╝');

  try {
    await example1_BasicGateway();
    await example2_RateLimitedGateway();
    await example3_ProtectedGateway();
    await example4_ResilientGateway();
    await example5_VersionedGateway();
    await example6_ProductionGateway();
    await example7_CustomRateLimiting();
    await example8_APISpecificRateLimiting();
    await example9_CustomCircuitBreaker();

    console.log('\n╔═══════════════════════════════════════════════════════════════╗');
    console.log('║   All examples completed successfully!                      ║');
    console.log('╚═══════════════════════════════════════════════════════════════╝\n');
  } catch (error) {
    console.error('Error running examples:', error);
  }
}

// Run examples if this file is executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  runAllExamples();
}

export {
  example1_BasicGateway,
  example2_RateLimitedGateway,
  example3_ProtectedGateway,
  example4_ResilientGateway,
  example5_VersionedGateway,
  example6_ProductionGateway,
  example7_CustomRateLimiting,
  example8_APISpecificRateLimiting,
  example9_CustomCircuitBreaker
};
