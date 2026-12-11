/**
 * API Gateway Rate Limiting Middleware
 * @module http/middleware/rate_limiter
 *
 * Provides comprehensive rate limiting for API Gateway:
 * - IP-based rate limiting
 * - User-based rate limiting
 * - API-level rate limiting
 * - Multiple algorithms: Token Bucket, Sliding Window, Fixed Window
 */

/**
 * Rate limit algorithm type
 */
export enum RateLimitAlgorithm {
  TOKEN_BUCKET = 'token_bucket',
  SLIDING_WINDOW = 'sliding_window',
  FIXED_WINDOW = 'fixed_window',
  LEAKY_BUCKET = 'leaky_bucket'
}

/**
 * Rate limit result
 */
export interface RateLimitResult {
  /** Whether request is allowed */
  allowed: boolean;
  /** Remaining requests */
  remaining: number;
  /** Time until reset (milliseconds) */
  resetTime: number;
  /** Retry after (milliseconds) */
  retryAfter?: number;
  /** Limit exceeded at */
  limitExceededAt?: number;
}

/**
 * Rate limit configuration
 */
export interface RateLimitConfig {
  /** Maximum requests */
  limit: number;
  /** Window duration (milliseconds) */
  window: number;
  /** Algorithm to use */
  algorithm: RateLimitAlgorithm;
  /** Token refill rate (for token bucket) */
  refillRate?: number;
  /** Burst capacity (for token bucket) */
  burstCapacity?: number;
}

/**
 * Gateway request interface
 */
export interface GatewayRequest {
  /** Request headers */
  headers?: Record<string, string>;
  /** Query parameters */
  query?: Record<string, string>;
  /** Request path */
  path?: string;
  /** Request method */
  method?: string;
  /** Client IP */
  ip?: string;
  /** Authenticated user */
  user?: { id: string; roles: string[]; permissions: string[] };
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
 * Base rate limiter interface
 */
interface IRateLimiter {
  /** Check if request is allowed */
  check(identifier: string): Promise<RateLimitResult>;
  /** Reset rate limit for identifier */
  reset(identifier: string): Promise<void>;
  /** Get current state */
  getState(identifier: string): Promise<any>;
}

/**
 * Token Bucket Algorithm
 */
class TokenBucketLimiter implements IRateLimiter {
  private buckets: Map<string, { tokens: number; lastRefill: number }> = new Map();
  private config: RateLimitConfig;
  private refillRate: number; // tokens per millisecond
  private burstCapacity: number;

  constructor(config: RateLimitConfig) {
    this.config = config;
    this.refillRate = (config.refillRate || config.limit) / config.window;
    this.burstCapacity = config.burstCapacity || config.limit;
  }

  async check(identifier: string): Promise<RateLimitResult> {
    const now = Date.now();
    let bucket = this.buckets.get(identifier);

    // Initialize bucket if not exists
    if (!bucket) {
      bucket = { tokens: this.burstCapacity, lastRefill: now };
      this.buckets.set(identifier, bucket);
    }

    // Refill tokens
    const timePassed = now - bucket.lastRefill;
    const tokensToAdd = timePassed * this.refillRate;
    bucket.tokens = Math.min(this.burstCapacity, bucket.tokens + tokensToAdd);
    bucket.lastRefill = now;

    // Check if we have enough tokens
    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return {
        allowed: true,
        remaining: Math.floor(bucket.tokens),
        resetTime: now + Math.ceil((this.burstCapacity - bucket.tokens) / this.refillRate)
      };
    }

    // Rate limit exceeded
    const retryAfter = Math.ceil((1 - bucket.tokens) / this.refillRate);
    return {
      allowed: false,
      remaining: 0,
      resetTime: now + retryAfter,
      retryAfter
    };
  }

  async reset(identifier: string): Promise<void> {
    this.buckets.delete(identifier);
  }

  async getState(identifier: string): Promise<any> {
    return this.buckets.get(identifier);
  }
}

/**
 * Sliding Window Algorithm
 */
class SlidingWindowLimiter implements IRateLimiter {
  private windows: Map<string, number[]> = new Map();
  private config: RateLimitConfig;

  constructor(config: RateLimitConfig) {
    this.config = config;
  }

  async check(identifier: string): Promise<RateLimitResult> {
    const now = Date.now();
    const windowStart = now - this.config.window;

    let timestamps = this.windows.get(identifier);

    if (!timestamps) {
      timestamps = [];
      this.windows.set(identifier, timestamps);
    }

    // Remove timestamps outside the window
    timestamps = timestamps.filter(ts => ts > windowStart);
    this.windows.set(identifier, timestamps);

    // Check if limit is exceeded
    if (timestamps.length < this.config.limit) {
      timestamps.push(now);
      return {
        allowed: true,
        remaining: this.config.limit - timestamps.length - 1,
        resetTime: timestamps[0] + this.config.window
      };
    }

    // Find oldest timestamp to calculate retry after
    const oldestTimestamp = timestamps[0];
    const retryAfter = oldestTimestamp + this.config.window - now;

    return {
      allowed: false,
      remaining: 0,
      resetTime: oldestTimestamp + this.config.window,
      retryAfter,
      limitExceededAt: now
    };
  }

  async reset(identifier: string): Promise<void> {
    this.windows.delete(identifier);
  }

  async getState(identifier: string): Promise<any> {
    return { timestamps: this.windows.get(identifier) };
  }
}

/**
 * Fixed Window Algorithm
 */
class FixedWindowLimiter implements IRateLimiter {
  private counters: Map<string, { count: number; windowStart: number }> = new Map();
  private config: RateLimitConfig;

  constructor(config: RateLimitConfig) {
    this.config = config;
  }

  async check(identifier: string): Promise<RateLimitResult> {
    const now = Date.now();
    const currentWindowStart = Math.floor(now / this.config.window) * this.config.window;

    let state = this.counters.get(identifier);

    // Initialize or reset if window has passed
    if (!state || state.windowStart !== currentWindowStart) {
      state = { count: 0, windowStart: currentWindowStart };
      this.counters.set(identifier, state);
    }

    // Check if limit is exceeded
    if (state.count < this.config.limit) {
      state.count++;
      return {
        allowed: true,
        remaining: this.config.limit - state.count,
        resetTime: currentWindowStart + this.config.window
      };
    }

    // Rate limit exceeded
    const retryAfter = currentWindowStart + this.config.window - now;

    return {
      allowed: false,
      remaining: 0,
      resetTime: currentWindowStart + this.config.window,
      retryAfter,
      limitExceededAt: now
    };
  }

  async reset(identifier: string): Promise<void> {
    this.counters.delete(identifier);
  }

  async getState(identifier: string): Promise<any> {
    return this.counters.get(identifier);
  }
}

/**
 * Leaky Bucket Algorithm
 */
class LeakyBucketLimiter implements IRateLimiter {
  private buckets: Map<string, { queue: number[]; lastLeak: number }> = new Map();
  private config: RateLimitConfig;
  private leakRate: number; // requests per millisecond

  constructor(config: RateLimitConfig) {
    this.config = config;
    this.leakRate = config.limit / config.window;
  }

  async check(identifier: string): Promise<RateLimitResult> {
    const now = Date.now();
    let bucket = this.buckets.get(identifier);

    if (!bucket) {
      bucket = { queue: [], lastLeak: now };
      this.buckets.set(identifier, bucket);
    }

    // Leak requests
    const timePassed = now - bucket.lastLeak;
    const requestsToLeak = Math.floor(timePassed * this.leakRate);
    bucket.queue = bucket.queue.slice(requestsToLeak);
    bucket.lastLeak = now;

    // Check if bucket is full
    if (bucket.queue.length < this.config.limit) {
      bucket.queue.push(now);
      return {
        allowed: true,
        remaining: this.config.limit - bucket.queue.length,
        resetTime: now + Math.ceil(bucket.queue.length / this.leakRate)
      };
    }

    // Rate limit exceeded
    const retryAfter = Math.ceil(1 / this.leakRate);
    return {
      allowed: false,
      remaining: 0,
      resetTime: now + retryAfter,
      retryAfter,
      limitExceededAt: now
    };
  }

  async reset(identifier: string): Promise<void> {
    this.buckets.delete(identifier);
  }

  async getState(identifier: string): Promise<any> {
    return this.buckets.get(identifier);
  }
}

/**
 * Create rate limiter based on algorithm
 */
function createRateLimiter(config: RateLimitConfig): IRateLimiter {
  switch (config.algorithm) {
    case RateLimitAlgorithm.TOKEN_BUCKET:
      return new TokenBucketLimiter(config);
    case RateLimitAlgorithm.SLIDING_WINDOW:
      return new SlidingWindowLimiter(config);
    case RateLimitAlgorithm.FIXED_WINDOW:
      return new FixedWindowLimiter(config);
    case RateLimitAlgorithm.LEAKY_BUCKET:
      return new LeakyBucketLimiter(config);
    default:
      return new TokenBucketLimiter(config);
  }
}

/**
 * Rate limiter scope
 */
export enum RateLimitScope {
  IP = 'ip',
  USER = 'user',
  API = 'api',
  GLOBAL = 'global'
}

/**
 * Rate limiting middleware configuration
 */
export interface RateLimitMiddlewareConfig {
  /** Default rate limit configuration */
  default: RateLimitConfig;
  /** Rate limits by scope */
  byScope?: Partial<Record<RateLimitScope, RateLimitConfig>>;
  /** Rate limits by API endpoint */
  byEndpoint?: Record<string, RateLimitConfig>;
  /** Rate limits by user role */
  byRole?: Record<string, RateLimitConfig>;
  /** Whether to include rate limit headers */
  includeHeaders?: boolean;
  /** Custom key generator */
  keyGenerator?: (req: GatewayRequest, scope: RateLimitScope) => string;
  /** Custom error message */
  errorMessage?: string;
}

/**
 * Default key generator
 */
function defaultKeyGenerator(req: GatewayRequest, scope: RateLimitScope): string {
  switch (scope) {
    case RateLimitScope.IP:
      return `ip:${req.ip || 'unknown'}`;
    case RateLimitScope.USER:
      return `user:${req.user?.id || 'anonymous'}`;
    case RateLimitScope.API:
      return `api:${req.method}:${req.path}`;
    case RateLimitScope.GLOBAL:
      return 'global';
    default:
      return `unknown:${scope}`;
  }
}

/**
 * API Gateway Rate Limiting Middleware
 */
export class RateLimitMiddleware {
  private config: Required<RateLimitMiddlewareConfig>;
  private limiters: Map<string, IRateLimiter> = new Map();
  private keyGenerator: (req: GatewayRequest, scope: RateLimitScope) => string;

  constructor(config: RateLimitMiddlewareConfig) {
    this.config = {
      default: config.default,
      byScope: config.byScope || {},
      byEndpoint: config.byEndpoint || {},
      byRole: config.byRole || {},
      includeHeaders: config.includeHeaders ?? true,
      errorMessage: config.errorMessage || 'Rate limit exceeded',
      keyGenerator: config.keyGenerator || defaultKeyGenerator
    };
    this.keyGenerator = this.config.keyGenerator;
  }

  /**
   * Get or create limiter for configuration
   */
  private getLimiter(config: RateLimitConfig): IRateLimiter {
    const key = JSON.stringify(config);
    let limiter = this.limiters.get(key);

    if (!limiter) {
      limiter = createRateLimiter(config);
      this.limiters.set(key, limiter);
    }

    return limiter;
  }

  /**
   * Determine rate limit configuration for request
   */
  private determineConfig(req: GatewayRequest): RateLimitConfig {
    // Check by endpoint
    const endpointKey = `${req.method}:${req.path}`;
    if (this.config.byEndpoint[endpointKey]) {
      return this.config.byEndpoint[endpointKey];
    }

    // Check by user role
    if (req.user?.roles) {
      for (const role of req.user.roles) {
        if (this.config.byRole[role]) {
          return this.config.byRole[role];
        }
      }
    }

    // Check by scope (user has higher priority)
    if (this.config.byScope[RateLimitScope.USER] && req.user) {
      return this.config.byScope[RateLimitScope.USER]!;
    }

    if (this.config.byScope[RateLimitScope.IP]) {
      return this.config.byScope[RateLimitScope.IP]!;
    }

    // Return default
    return this.config.default;
  }

  /**
   * Determine scope for request
   */
  private determineScope(req: GatewayRequest): RateLimitScope {
    // If user is authenticated, use user-based limiting
    if (req.user) {
      return RateLimitScope.USER;
    }

    // Otherwise use IP-based limiting
    return RateLimitScope.IP;
  }

  /**
   * Create middleware function
   */
  createMiddleware(): MiddlewareFunction {
    return async (req: GatewayRequest, next: NextFunction): Promise<GatewayResponse> => {
      const config = this.determineConfig(req);
      const scope = this.determineScope(req);
      const key = this.keyGenerator(req, scope);

      const limiter = this.getLimiter(config);
      const result = await limiter.check(key);

      // Prepare response headers
      const headers: Record<string, string> = {};

      if (this.config.includeHeaders) {
        headers['X-RateLimit-Limit'] = String(config.limit);
        headers['X-RateLimit-Remaining'] = String(result.remaining);
        headers['X-RateLimit-Reset'] = String(new Date(result.resetTime).toISOString());

        if (!result.allowed && result.retryAfter) {
          headers['Retry-After'] = String(Math.ceil(result.retryAfter / 1000));
        }
      }

      // Check if request is allowed
      if (!result.allowed) {
        return {
          statusCode: 429,
          body: {
            error: this.config.errorMessage,
            errorCode: 'RATE_LIMIT_EXCEEDED',
            retryAfter: result.retryAfter,
            resetAt: new Date(result.resetTime).toISOString()
          },
          headers: {
            ...headers,
            'Content-Type': 'application/json'
          }
        };
      }

      // Request allowed, proceed to next middleware
      const response = await next();

      // Add rate limit headers to response
      return {
        ...response,
        headers: {
          ...response.headers,
          ...headers
        }
      };
    };
  }

  /**
   * Reset rate limit for identifier
   */
  async reset(identifier: string, scope?: RateLimitScope): Promise<void> {
    const key = scope ? `${scope}:${identifier}` : identifier;

    const limiters = Array.from(this.limiters.values());
    for (const limiter of limiters) {
      await limiter.reset(key);
    }
  }

  /**
   * Get rate limit state for identifier
   */
  async getState(identifier: string, scope?: RateLimitScope): Promise<any> {
    const key = scope ? `${scope}:${identifier}` : identifier;

    const limiters = Array.from(this.limiters.values());
    for (const limiter of limiters) {
      const state = await limiter.getState(key);
      if (state) {
        return state;
      }
    }

    return null;
  }
}

/**
 * Factory function to create rate limiting middleware
 */
export function createRateLimitMiddleware(config: RateLimitMiddlewareConfig): RateLimitMiddleware {
  return new RateLimitMiddleware(config);
}

/**
 * Create IP-based rate limiting middleware
 */
export function createIPRateLimitMiddleware(
  limit: number,
  window: number,
  algorithm: RateLimitAlgorithm = RateLimitAlgorithm.SLIDING_WINDOW
): RateLimitMiddleware {
  return new RateLimitMiddleware({
    default: { limit, window, algorithm },
    byScope: { [RateLimitScope.IP]: { limit, window, algorithm } }
  });
}

/**
 * Create user-based rate limiting middleware
 */
export function createUserRateLimitMiddleware(
  limit: number,
  window: number,
  algorithm: RateLimitAlgorithm = RateLimitAlgorithm.SLIDING_WINDOW
): RateLimitMiddleware {
  return new RateLimitMiddleware({
    default: { limit, window, algorithm },
    byScope: {
      [RateLimitScope.USER]: { limit, window, algorithm },
      [RateLimitScope.IP]: { limit: Math.floor(limit / 2), window, algorithm }
    }
  });
}

/**
 * Create API-level rate limiting middleware
 */
export function createAPIRateLimitMiddleware(
  endpointLimits: Record<string, { limit: number; window: number }>,
  defaultLimit: number,
  defaultWindow: number,
  algorithm: RateLimitAlgorithm = RateLimitAlgorithm.SLIDING_WINDOW
): RateLimitMiddleware {
  const byEndpoint: Record<string, RateLimitConfig> = {};

  for (const [endpoint, limits] of Object.entries(endpointLimits)) {
    byEndpoint[endpoint] = { limit: limits.limit, window: limits.window, algorithm };
  }

  return new RateLimitMiddleware({
    default: { limit: defaultLimit, window: defaultWindow, algorithm },
    byEndpoint
  });
}

/**
 * Create role-based rate limiting middleware
 */
export function createRoleRateLimitMiddleware(
  roleLimits: Record<string, { limit: number; window: number }>,
  defaultLimit: number,
  defaultWindow: number,
  algorithm: RateLimitAlgorithm = RateLimitAlgorithm.SLIDING_WINDOW
): RateLimitMiddleware {
  return new RateLimitMiddleware({
    default: { limit: defaultLimit, window: defaultWindow, algorithm },
    byRole: Object.fromEntries(
      Object.entries(roleLimits).map(([role, limits]) => [
        role,
        { limit: limits.limit, window: limits.window, algorithm }
      ])
    )
  });
}
