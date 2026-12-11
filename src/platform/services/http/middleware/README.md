# API Gateway Middleware

Comprehensive middleware collection for API Gateway providing authentication, authorization, rate limiting, circuit breaking, and version management.

## Features

- **Authentication**: JWT, API Key, OAuth
- **Authorization**: RBAC with resource and operation-level controls
- **Rate Limiting**: Multiple algorithms (Token Bucket, Sliding Window, Fixed Window, Leaky Bucket)
- **Circuit Breaker**: Multiple degradation strategies (Fail Fast, Fallback, Cached, Retry)
- **Version Management**: Path and header-based versioning with deprecation warnings

## Installation

```typescript
import {
  createAuthMiddleware,
  createRBACMiddleware,
  createRateLimitMiddleware,
  createCircuitBreakerMiddleware,
  createVersionManagerMiddleware,
  GatewayMiddlewareChain,
  MiddlewarePresets
} from './middleware/index.js';
```

## Quick Start

### Basic Setup

```typescript
import { GatewayMiddlewareChain, MiddlewarePresets } from './middleware/index.js';

// Create a middleware chain
const chain = new GatewayMiddlewareChain();

// Add authentication
chain.use(
  createAuthMiddleware({
    authTypes: [AuthType.JWT],
    jwt: {
      secret: process.env.JWT_SECRET!,
      algorithm: 'HS256',
      accessTokenExpiration: 3600,
      refreshTokenExpiration: 86400,
      issuer: 'my-api',
      audience: 'my-api-users'
    },
    required: true
  }).createMiddleware()
);

// Add rate limiting
chain.use(
  createRateLimitMiddleware({
    default: {
      limit: 100,
      window: 60000,
      algorithm: RateLimitAlgorithm.SLIDING_WINDOW
    }
  }).createMiddleware()
);

// Use the chain
app.use(async (req, res, next) => {
  const response = await chain.handle(req, async () => {
    // Your request handler
    return { statusCode: 200, body: { success: true } };
  });

  res.status(response.statusCode).json(response.body);
});
```

### Using Presets

```typescript
// Public API preset
const publicAPI = GatewayMiddlewareChain.createDefaultStack(
  MiddlewarePresets.publicAPI({
    rateLimit: 100,
    window: 60000
  })
);

// Authenticated API preset
const authenticatedAPI = GatewayMiddlewareChain.createDefaultStack(
  MiddlewarePresets.authenticatedAPI({
    jwt: jwtConfig,
    rateLimit: 1000,
    window: 60000
  })
);

// Admin API preset
const adminAPI = GatewayMiddlewareChain.createDefaultStack(
  MiddlewarePresets.adminAPI({
    jwt: jwtConfig
  })
);
```

## Authentication

### JWT Authentication

```typescript
const authMiddleware = createJWTAuthMiddleware(
  {
    secret: 'your-secret-key',
    algorithm: 'HS256',
    accessTokenExpiration: 3600,
    refreshTokenExpiration: 86400,
    issuer: 'your-api',
    audience: 'your-users'
  },
  true // required
);

// Use in middleware chain
chain.use(authMiddleware.createMiddleware());
```

### API Key Authentication

```typescript
const apiKeyStore = new Map();

// Add API keys
apiKeyStore.set('key-123', {
  key: 'key-123',
  userId: 'user-1',
  permissions: ['read', 'write'],
  rateLimit: 1000,
  active: true,
  createdAt: Date.now()
});

const apiKeyAuth = createAPIKeyAuthMiddleware(apiKeyStore, true);
chain.use(apiKeyAuth.createMiddleware());
```

### OAuth Authentication

```typescript
const oauthAuth = createOAuthAuthMiddleware(
  {
    providers: {
      google: {
        clientId: 'your-client-id',
        clientSecret: 'your-client-secret',
        authorizationURL: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenURL: 'https://oauth2.googleapis.com/token',
        userInfoURL: 'https://www.googleapis.com/oauth2/v3/userinfo',
        scope: ['profile', 'email']
      }
    },
    validationEndpoint: 'https://your-api.com/oauth/validate'
  },
  true
);

chain.use(oauthAuth.createMiddleware());
```

### Multi-Strategy Authentication

```typescript
const multiAuth = createMultiAuthMiddleware({
  jwt: jwtConfig,
  apiKeyStore: apiKeyStore,
  oauth: oauthConfig,
  required: false // Try to authenticate, but don't require it
});

chain.use(multiAuth.createMiddleware());
```

## Authorization (RBAC)

### Basic RBAC

```typescript
const rbacMiddleware = createRBACMiddleware({
  initializeDefaultRoles: true
});

chain.use(rbacMiddleware.createMiddleware());
```

### Custom Roles

```typescript
await rbacMiddleware.addRole({
  id: 'moderator',
  name: 'Moderator',
  description: 'Content moderators',
  permissions: [
    {
      resource: ResourceType.MESSAGE,
      action: ActionType.READ
    },
    {
      resource: ResourceType.MESSAGE,
      action: ActionType.UPDATE,
      conditions: [
        { type: 'attribute', value: 'flagged' }
      ]
    }
  ]
});
```

### Require Specific Role

```typescript
import { requireRole } from './middleware/index.js';

// Only allow admins
chain.use(requireRole('admin'));
```

### Require Specific Permission

```typescript
import { requirePermission } from './middleware/index.js';

// Require user management permission
chain.use(
  requirePermission(ResourceType.USER, ActionType.MANAGE)
);
```

## Rate Limiting

### IP-Based Rate Limiting

```typescript
const ipRateLimit = createIPRateLimitMiddleware(
  100, // 100 requests
  60000, // per 60 seconds
  RateLimitAlgorithm.SLIDING_WINDOW
);

chain.use(ipRateLimit.createMiddleware());
```

### User-Based Rate Limiting

```typescript
const userRateLimit = createUserRateLimitMiddleware(
  1000, // 1000 requests for authenticated users
  500, // 500 requests for anonymous users (by IP)
  60000,
  RateLimitAlgorithm.SLIDING_WINDOW
);

chain.use(userRateLimit.createMiddleware());
```

### API-Level Rate Limiting

```typescript
const apiRateLimit = createAPIRateLimitMiddleware(
  {
    'GET:/api/popular': { limit: 1000, window: 60000 },
    'POST:/api/upload': { limit: 10, window: 60000 },
    'GET:/api/search': { limit: 100, window: 60000 }
  },
  100, // default limit
  60000, // default window
  RateLimitAlgorithm.TOKEN_BUCKET
);

chain.use(apiRateLimit.createMiddleware());
```

### Role-Based Rate Limiting

```typescript
const roleRateLimit = createRoleRateLimitMiddleware(
  {
    premium: { limit: 10000, window: 60000 },
    standard: { limit: 1000, window: 60000 },
    free: { limit: 100, window: 60000 }
  },
  100, // default limit
  60000,
  RateLimitAlgorithm.TOKEN_BUCKET
);

chain.use(roleRateLimit.createMiddleware());
```

### Rate Limiting Algorithms

- **Token Bucket**: Allows bursts up to capacity, refills at constant rate
- **Sliding Window**: Accurate rate limiting with rolling time window
- **Fixed Window**: Simple implementation, may allow bursts at window boundaries
- **Leaky Bucket**: Smooths out request rate, processes at constant rate

## Circuit Breaker

### Fail Fast Strategy

```typescript
const failFastBreaker = createFailFastCircuitBreaker(
  5, // failure threshold
  60000 // timeout before attempting recovery
);

chain.use(failFastBreaker.createMiddleware());
```

### Fallback Strategy

```typescript
const fallbackBreaker = createFallbackCircuitBreaker(
  5,
  60000,
  {
    message: 'Service temporarily unavailable',
    cachedData: null
  }
);

chain.use(fallbackBreaker.createMiddleware());
```

### Cached Strategy

```typescript
const cachedBreaker = createCachedCircuitBreaker(5, 60000);

chain.use(cachedBreaker.createMiddleware());
```

### Retry Strategy

```typescript
const retryBreaker = createRetryCircuitBreaker(
  5, // failure threshold
  60000, // timeout
  3, // max retries
  1000 // retry delay (ms)
);

chain.use(retryBreaker.createMiddleware());
```

### Circuit Breaker States

- **Closed**: Normal operation, requests pass through
- **Open**: Circuit is open, requests fail fast
- **Half-Open**: Testing if service has recovered

### Monitoring Circuit Breaker

```typescript
const breaker = fallbackBreaker.getBreaker('GET:/api/external');

if (breaker) {
  const state = breaker.getState();
  const stats = breaker.getStatistics();

  console.log('Circuit state:', state);
  console.log('Failure rate:', stats.failureRate);
  console.log('Total requests:', stats.totalRequests);
}
```

## Version Management

### Path-Based Versioning

```typescript
const pathVersioning = createPathVersionMiddleware(
  ['1.0', '2.0', '3.0'],
  '2.0' // default version
);

chain.use(pathVersioning.createMiddleware());
```

### Header-Based Versioning

```typescript
const headerVersioning = createHeaderVersionMiddleware(
  ['1.0', '2.0'],
  '2.0'
);

chain.use(headerVersioning.createMiddleware());
```

### Custom Version Management

```typescript
const versionManager = createVersionManagerMiddleware({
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

// Add documentation
vm.addDocumentation('2.0', {
  version: '2.0',
  description: 'Latest stable version',
  changes: {
    added: ['New feature X', 'Improved performance'],
    deprecated: ['Old endpoint Y']
  }
});

chain.use(versionManager.createMiddleware());
```

## Complete Example

```typescript
import {
  GatewayMiddlewareChain,
  MiddlewarePresets,
  AuthType,
  RateLimitAlgorithm,
  DegradationStrategy,
  VersionFormat,
  VersionStatus
} from './middleware/index.js';

// Create comprehensive API Gateway stack
const apiGateway = new GatewayMiddlewareChain();

// 1. Authentication (try JWT, then API Key)
apiGateway.use(
  createMultiAuthMiddleware({
    jwt: {
      secret: process.env.JWT_SECRET!,
      algorithm: 'HS256',
      accessTokenExpiration: 3600,
      refreshTokenExpiration: 86400,
      issuer: 'api-gateway',
      audience: 'api-users'
    },
    apiKeyStore: apiKeys,
    required: false
  }).createMiddleware()
);

// 2. Authorization (RBAC)
apiGateway.use(
  createRBACMiddleware({
    initializeDefaultRoles: true
  }).createMiddleware()
);

// 3. Rate Limiting (user-based with role tiers)
apiGateway.use(
  createRoleRateLimitMiddleware(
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

// 4. Circuit Breaker (with fallback)
apiGateway.use(
  createCircuitBreakerMiddleware({
    default: {
      failureThreshold: 5,
      successThreshold: 2,
      timeout: 30000,
      rollingWindow: 60000,
      minRequests: 3,
      degradationStrategy: DegradationStrategy.FALLBACK,
      fallbackResponse: {
        message: 'Service temporarily unavailable',
        retryLater: true
      }
    }
  }).createMiddleware()
);

// 5. Version Management
apiGateway.use(
  createVersionManagerMiddleware({
    defaultVersion: '2.0',
    versionFormats: [VersionFormat.PATH, VersionFormat.HEADER],
    addVersionHeaders: true,
    addDeprecationWarnings: true
  }).createMiddleware()
);

// Use the gateway
app.use(async (req, res) => {
  const response = await apiGateway.handle(req, async () => {
    // Your actual request handler
    return {
      statusCode: 200,
      body: { data: 'Response data' }
    };
  });

  res.status(response.statusCode).json(response.body);
});
```

## Response Headers

The middleware adds various headers to responses:

### Rate Limiting
- `X-RateLimit-Limit`: Maximum requests
- `X-RateLimit-Remaining`: Remaining requests
- `X-RateLimit-Reset`: Time when limit resets
- `Retry-After`: Seconds to wait before retrying (when limited)

### Circuit Breaker
- `X-Circuit-Breaker`: Current circuit state

### Version Management
- `API-Version`: Current API version
- `API-Default-Version`: Default API version
- `Deprecation`: "true" for deprecated versions
- `Sunset`: Date when version will be removed
- `Link`: Links to alternate versions

## Error Responses

All middleware return consistent error responses:

```json
{
  "error": "Error message",
  "errorCode": "ERROR_CODE",
  "timestamp": "2024-01-01T00:00:00.000Z"
}
```

Common error codes:
- `AUTH_REQUIRED`: Authentication required
- `AUTH_FAILED`: Authentication failed
- `PERMISSION_DENIED`: Insufficient permissions
- `RATE_LIMIT_EXCEEDED`: Rate limit exceeded
- `SERVICE_UNAVAILABLE`: Circuit breaker open
- `UNSUPPORTED_VERSION`: Unsupported API version

## Testing

See `test/unit/http/middleware/middleware.test.ts` for comprehensive tests.

## License

MIT
