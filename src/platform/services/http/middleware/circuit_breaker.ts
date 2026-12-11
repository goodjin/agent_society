/**
 * API Gateway Circuit Breaker & Degradation Middleware
 * @module http/middleware/circuit_breaker
 *
 * Provides circuit breaker pattern and service degradation:
 * - Circuit breaker state management
 * - Automatic failure detection
 * - Degradation strategies
 * - Automatic recovery
 */

/**
 * Circuit breaker state enum
 */
export enum CircuitState {
  CLOSED = 'closed',        // Normal operation
  OPEN = 'open',            // Circuit is open, requests fail fast
  HALF_OPEN = 'half_open'   // Testing if service has recovered
}

/**
 * Degradation strategy enum
 */
export enum DegradationStrategy {
  FAIL_FAST = 'fail_fast',           // Immediately return error
  FALLBACK = 'fallback',             // Use fallback response
  CACHED = 'cached',                 // Use cached response
  DEFAULT = 'default',               // Use default response
  THROTTLED = 'throttled',           // Throttle requests
  RETRY = 'retry'                    // Retry with backoff
}

/**
 * Circuit breaker configuration
 */
export interface CircuitBreakerConfig {
  /** Failure threshold to open circuit */
  failureThreshold: number;
  /** Success threshold to close circuit (in half-open state) */
  successThreshold: number;
  /** Timeout before attempting recovery (milliseconds) */
  timeout: number;
  /** Rolling window size for statistics */
  rollingWindow: number;
  /** Minimum requests before opening circuit */
  minRequests: number;
  /** Degradation strategy to use */
  degradationStrategy: DegradationStrategy;
  /** Fallback response */
  fallbackResponse?: any;
  /** Maximum retry attempts (for retry strategy) */
  maxRetries?: number;
  /** Retry delay (milliseconds) */
  retryDelay?: number;
}

/**
 * Circuit statistics
 */
export interface CircuitStatistics {
  /** Total requests */
  totalRequests: number;
  /** Successful requests */
  successCount: number;
  /** Failed requests */
  failureCount: number;
  /** Current failure rate */
  failureRate: number;
  /** Last failure time */
  lastFailureTime?: number;
  /** Last success time */
  lastSuccessTime?: number;
}

/**
 * Gateway request interface
 */
export interface GatewayRequest {
  /** Request headers */
  headers?: Record<string, string>;
  /** Request path */
  path?: string;
  /** Request method */
  method?: string;
  /** Request body */
  body?: any;
  /** Query parameters */
  query?: Record<string, string>;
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
 * Request record for rolling window
 */
interface RequestRecord {
  /** Timestamp */
  timestamp: number;
  /** Whether request was successful */
  success: boolean;
}

/**
 * Circuit Breaker class
 */
export class CircuitBreaker {
  private config: CircuitBreakerConfig;
  private state: CircuitState;
  private statistics: CircuitStatistics;
  private requestHistory: RequestRecord[] = [];
  private lastStateChange: number;
  private cache: Map<string, { response: GatewayResponse; timestamp: number }> = new Map();
  private retryAttempts: Map<string, number> = new Map();

  constructor(config: CircuitBreakerConfig) {
    this.config = config;
    this.state = CircuitState.CLOSED;
    this.statistics = {
      totalRequests: 0,
      successCount: 0,
      failureCount: 0,
      failureRate: 0
    };
    this.lastStateChange = Date.now();
  }

  /**
   * Execute request with circuit breaker protection
   */
  async execute(
    key: string,
    request: GatewayRequest,
    next: NextFunction
  ): Promise<GatewayResponse> {
    // Clean old request history
    this.cleanRequestHistory();

    // Check circuit state
    if (this.state === CircuitState.OPEN) {
      // Check if we should attempt recovery
      if (Date.now() - this.lastStateChange > this.config.timeout) {
        this.transitionTo(CircuitState.HALF_OPEN);
      } else {
        return this.handleDegradation(key, request, 'Circuit is open');
      }
    }

    try {
      // Execute request
      const response = await this.executeRequest(key, request, next);

      // Record success
      this.recordSuccess();

      // If in half-open state, check if we should close circuit
      if (this.state === CircuitState.HALF_OPEN) {
        const recentSuccesses = this.getRecentSuccesses();
        if (recentSuccesses >= this.config.successThreshold) {
          this.transitionTo(CircuitState.CLOSED);
        }
      }

      // Cache successful response
      this.cacheResponse(key, response);

      return response;
    } catch (error) {
      // Record failure
      this.recordFailure();

      // Check if we should open circuit
      if (this.shouldOpenCircuit()) {
        this.transitionTo(CircuitState.OPEN);
      }

      // Handle degradation
      return this.handleDegradation(key, request, error instanceof Error ? error.message : 'Request failed');
    }
  }

  /**
   * Execute request with retry logic
   */
  private async executeRequest(
    key: string,
    request: GatewayRequest,
    next: NextFunction
  ): Promise<GatewayResponse> {
    // Check retry strategy
    if (this.config.degradationStrategy === DegradationStrategy.RETRY) {
      const attempts = this.retryAttempts.get(key) || 0;
      const maxRetries = this.config.maxRetries || 3;

      if (attempts >= maxRetries) {
        this.retryAttempts.delete(key);
        throw new Error('Max retry attempts exceeded');
      }

      this.retryAttempts.set(key, attempts + 1);

      try {
        const response = await next();
        this.retryAttempts.delete(key);
        return response;
      } catch (error) {
        // Retry with delay
        await new Promise(resolve => setTimeout(resolve, this.config.retryDelay || 1000));
        return this.executeRequest(key, request, next);
      }
    }

    return await next();
  }

  /**
   * Handle service degradation
   */
  private handleDegradation(
    key: string,
    request: GatewayRequest,
    reason: string
  ): GatewayResponse {
    switch (this.config.degradationStrategy) {
      case DegradationStrategy.FAIL_FAST:
        return this.createErrorResponse(503, 'Service unavailable', 'SERVICE_UNAVAILABLE');

      case DegradationStrategy.FALLBACK:
        if (this.config.fallbackResponse !== undefined) {
          return {
            statusCode: 200,
            body: this.config.fallbackResponse,
            headers: {
              'X-Circuit-Breaker': 'fallback',
              'Content-Type': 'application/json'
            }
          };
        }
        return this.createErrorResponse(503, 'Service unavailable', 'SERVICE_UNAVAILABLE');

      case DegradationStrategy.CACHED:
        const cached = this.cache.get(key);
        if (cached) {
          return {
            ...cached.response,
            headers: {
              ...cached.response.headers,
              'X-Circuit-Breaker': 'cached',
              'X-Cached-At': new Date(cached.timestamp).toISOString()
            }
          };
        }
        return this.createErrorResponse(503, 'Service unavailable', 'SERVICE_UNAVAILABLE');

      case DegradationStrategy.DEFAULT:
        return {
          statusCode: 200,
          body: { message: 'Service is temporarily unavailable', data: null },
          headers: {
            'X-Circuit-Breaker': 'default',
            'Content-Type': 'application/json'
          }
        };

      case DegradationStrategy.THROTTLED:
        return this.createErrorResponse(429, 'Too many requests', 'THROTTLED');

      case DegradationStrategy.RETRY:
        return this.createErrorResponse(503, 'Service unavailable, retrying', 'RETRYING');

      default:
        return this.createErrorResponse(503, 'Service unavailable', 'SERVICE_UNAVAILABLE');
    }
  }

  /**
   * Create error response
   */
  private createErrorResponse(statusCode: number, message: string, errorCode: string): GatewayResponse {
    return {
      statusCode,
      body: {
        error: message,
        errorCode,
        timestamp: new Date().toISOString(),
        circuitState: this.state
      },
      headers: {
        'Content-Type': 'application/json',
        'X-Circuit-Breaker': this.state
      }
    };
  }

  /**
   * Record successful request
   */
  private recordSuccess(): void {
    this.statistics.totalRequests++;
    this.statistics.successCount++;
    this.statistics.failureRate = this.statistics.failureCount / this.statistics.totalRequests;
    this.statistics.lastSuccessTime = Date.now();

    this.requestHistory.push({
      timestamp: Date.now(),
      success: true
    });
  }

  /**
   * Record failed request
   */
  private recordFailure(): void {
    this.statistics.totalRequests++;
    this.statistics.failureCount++;
    this.statistics.failureRate = this.statistics.failureCount / this.statistics.totalRequests;
    this.statistics.lastFailureTime = Date.now();

    this.requestHistory.push({
      timestamp: Date.now(),
      success: false
    });
  }

  /**
   * Check if circuit should be opened
   */
  private shouldOpenCircuit(): boolean {
    if (this.statistics.totalRequests < this.config.minRequests) {
      return false;
    }

    if (this.statistics.failureCount >= this.config.failureThreshold) {
      return true;
    }

    return false;
  }

  /**
   * Get recent success count
   */
  private getRecentSuccesses(): number {
    const now = Date.now();
    const windowStart = now - this.config.rollingWindow;

    return this.requestHistory.filter(
      record => record.timestamp > windowStart && record.success
    ).length;
  }

  /**
   * Clean old request history
   */
  private cleanRequestHistory(): void {
    const now = Date.now();
    const windowStart = now - this.config.rollingWindow;

    this.requestHistory = this.requestHistory.filter(
      record => record.timestamp > windowStart
    );
  }

  /**
   * Transition to new state
   */
  private transitionTo(newState: CircuitState): void {
    this.state = newState;
    this.lastStateChange = Date.now();

    // Reset statistics when closing circuit
    if (newState === CircuitState.CLOSED) {
      this.statistics = {
        totalRequests: 0,
        successCount: 0,
        failureCount: 0,
        failureRate: 0
      };
      this.requestHistory = [];
    }
  }

  /**
   * Cache response
   */
  private cacheResponse(key: string, response: GatewayResponse): void {
    this.cache.set(key, {
      response,
      timestamp: Date.now()
    });

    // Clean old cache entries
    const now = Date.now();
    const cacheEntries = Array.from(this.cache.entries());
    for (const [cacheKey, value] of cacheEntries) {
      if (now - value.timestamp > this.config.rollingWindow) {
        this.cache.delete(cacheKey);
      }
    }
  }

  /**
   * Get current state
   */
  getState(): CircuitState {
    return this.state;
  }

  /**
   * Get statistics
   */
  getStatistics(): CircuitStatistics {
    return { ...this.statistics };
  }

  /**
   * Reset circuit breaker
   */
  reset(): void {
    this.state = CircuitState.CLOSED;
    this.statistics = {
      totalRequests: 0,
      successCount: 0,
      failureCount: 0,
      failureRate: 0
    };
    this.requestHistory = [];
    this.lastStateChange = Date.now();
    this.cache.clear();
    this.retryAttempts.clear();
  }
}

/**
 * Circuit breaker registry
 */
class CircuitBreakerRegistry {
  private breakers: Map<string, CircuitBreaker> = new Map();

  /**
   * Get or create circuit breaker
   */
  get(key: string, config: CircuitBreakerConfig): CircuitBreaker {
    let breaker = this.breakers.get(key);

    if (!breaker) {
      breaker = new CircuitBreaker(config);
      this.breakers.set(key, breaker);
    }

    return breaker;
  }

  /**
   * Reset circuit breaker
   */
  reset(key: string): boolean {
    const breaker = this.breakers.get(key);
    if (breaker) {
      breaker.reset();
      return true;
    }
    return false;
  }

  /**
   * Get all circuit breakers
   */
  getAll(): Map<string, CircuitBreaker> {
    return this.breakers;
  }
}

/**
 * Global circuit breaker registry
 */
const globalRegistry = new CircuitBreakerRegistry();

/**
 * Circuit Breaker Middleware configuration
 */
export interface CircuitBreakerMiddlewareConfig {
  /** Default circuit breaker configuration */
  default: CircuitBreakerConfig;
  /** Configuration by endpoint */
  byEndpoint?: Record<string, CircuitBreakerConfig>;
  /** Configuration by service */
  byService?: Record<string, CircuitBreakerConfig>;
  /** Custom key generator */
  keyGenerator?: (req: GatewayRequest) => string;
}

/**
 * Default key generator
 */
function defaultKeyGenerator(req: GatewayRequest): string {
  return `${req.method}:${req.path}`;
}

/**
 * API Gateway Circuit Breaker Middleware
 */
export class CircuitBreakerMiddleware {
  private config: CircuitBreakerMiddlewareConfig;
  private keyGenerator: (req: GatewayRequest) => string;

  constructor(config: CircuitBreakerMiddlewareConfig) {
    this.config = config;
    this.keyGenerator = config.keyGenerator || defaultKeyGenerator;
  }

  /**
   * Determine configuration for request
   */
  private determineConfig(req: GatewayRequest): CircuitBreakerConfig {
    const endpointKey = `${req.method}:${req.path}`;

    // Check by endpoint
    if (this.config.byEndpoint?.[endpointKey]) {
      return this.config.byEndpoint[endpointKey];
    }

    // Check by service (extract from path)
    const serviceMatch = req.path?.match(/^\/api\/([^\/]+)/);
    if (serviceMatch) {
      const service = serviceMatch[1];
      if (this.config.byService?.[service]) {
        return this.config.byService[service];
      }
    }

    // Return default
    return this.config.default;
  }

  /**
   * Create middleware function
   */
  createMiddleware(): MiddlewareFunction {
    return async (req: GatewayRequest, next: NextFunction): Promise<GatewayResponse> => {
      const key = this.keyGenerator(req);
      const config = this.determineConfig(req);

      const breaker = globalRegistry.get(key, config);

      return await breaker.execute(key, req, next);
    };
  }

  /**
   * Get circuit breaker for key
   */
  getBreaker(key: string): CircuitBreaker | undefined {
    return globalRegistry.getAll().get(key);
  }

  /**
   * Reset circuit breaker for key
   */
  reset(key: string): boolean {
    return globalRegistry.reset(key);
  }

  /**
   * Get all circuit breakers
   */
  getAllBreakers(): Map<string, CircuitBreaker> {
    return globalRegistry.getAll();
  }
}

/**
 * Factory function to create circuit breaker middleware
 */
export function createCircuitBreakerMiddleware(
  config: CircuitBreakerMiddlewareConfig
): CircuitBreakerMiddleware {
  return new CircuitBreakerMiddleware(config);
}

/**
 * Create circuit breaker with fail-fast strategy
 */
export function createFailFastCircuitBreaker(
  failureThreshold: number = 5,
  timeout: number = 60000
): CircuitBreakerMiddleware {
  return new CircuitBreakerMiddleware({
    default: {
      failureThreshold,
      successThreshold: 2,
      timeout,
      rollingWindow: 60000,
      minRequests: 3,
      degradationStrategy: DegradationStrategy.FAIL_FAST
    }
  });
}

/**
 * Create circuit breaker with fallback strategy
 */
export function createFallbackCircuitBreaker(
  failureThreshold: number = 5,
  timeout: number = 60000,
  fallbackResponse: any = { message: 'Service temporarily unavailable' }
): CircuitBreakerMiddleware {
  return new CircuitBreakerMiddleware({
    default: {
      failureThreshold,
      successThreshold: 2,
      timeout,
      rollingWindow: 60000,
      minRequests: 3,
      degradationStrategy: DegradationStrategy.FALLBACK,
      fallbackResponse
    }
  });
}

/**
 * Create circuit breaker with cached fallback strategy
 */
export function createCachedCircuitBreaker(
  failureThreshold: number = 5,
  timeout: number = 60000
): CircuitBreakerMiddleware {
  return new CircuitBreakerMiddleware({
    default: {
      failureThreshold,
      successThreshold: 2,
      timeout,
      rollingWindow: 60000,
      minRequests: 3,
      degradationStrategy: DegradationStrategy.CACHED
    }
  });
}

/**
 * Create circuit breaker with retry strategy
 */
export function createRetryCircuitBreaker(
  failureThreshold: number = 5,
  timeout: number = 60000,
  maxRetries: number = 3,
  retryDelay: number = 1000
): CircuitBreakerMiddleware {
  return new CircuitBreakerMiddleware({
    default: {
      failureThreshold,
      successThreshold: 2,
      timeout,
      rollingWindow: 60000,
      minRequests: 3,
      degradationStrategy: DegradationStrategy.RETRY,
      maxRetries,
      retryDelay
    }
  });
}
