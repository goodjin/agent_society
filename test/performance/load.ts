/**
 * Load Testing Utilities
 *
 * Provides load testing utilities for performance testing.
 */

/**
 * Load test configuration
 */
export interface LoadTestConfig {
  name: string;
  concurrency: number;
  totalRequests: number;
  rampUpTime?: number;
  requestInterval?: number;
  timeout?: number;
}

/**
 * Load test result
 */
export interface LoadTestResult {
  name: string;
  totalRequests: number;
  successfulRequests: number;
  failedRequests: number;
  duration: number;
  averageResponseTime: number;
  minResponseTime: number;
  maxResponseTime: number;
  percentile95: number;
  percentile99: number;
  requestsPerSecond: number;
  errors: Error[];
  responseTimes: number[];
}

/**
 * Load test runner
 */
export class LoadTestRunner {
  private config: LoadTestConfig;
  private results: LoadTestResult | null = null;

  constructor(config: LoadTestConfig) {
    this.config = config;
  }

  /**
   * Run the load test
   */
  async run(fn: () => void | Promise<void>): Promise<LoadTestResult> {
    const { concurrency, totalRequests, rampUpTime = 0, requestInterval = 0, timeout = 30000 } =
      this.config;

    const responseTimes: number[] = [];
    const errors: Error[] = [];
    let successfulRequests = 0;
    let failedRequests = 0;

    const startTime = performance.now();
    const requestsPerWorker = Math.ceil(totalRequests / concurrency);
    const workers: Promise<void>[] = [];

    // Create workers
    for (let i = 0; i < concurrency; i++) {
      workers.push(
        this.runWorker(fn, requestsPerWorker, rampUpTime / concurrency, i, responseTimes, errors)
      );
    }

    // Wait for all workers to complete
    await Promise.all(workers);

    const endTime = performance.now();
    const duration = endTime - startTime;

    successfulRequests = responseTimes.length;
    failedRequests = errors.length;

    // Calculate statistics
    const result = this.calculateStatistics(
      this.config.name,
      totalRequests,
      successfulRequests,
      failedRequests,
      duration,
      responseTimes,
      errors
    );

    this.results = result;
    return result;
  }

  /**
   * Run a worker
   */
  private async runWorker(
    fn: () => void | Promise<void>,
    requests: number,
    rampUpDelay: number,
    workerIndex: number,
    responseTimes: number[],
    errors: Error[]
  ): Promise<void> {
    // Ramp up delay
    if (rampUpDelay > 0) {
      await new Promise((resolve) => setTimeout(resolve, rampUpDelay * workerIndex));
    }

    for (let i = 0; i < requests; i++) {
      try {
        const startTime = performance.now();
        await fn();
        const endTime = performance.now();
        responseTimes.push(endTime - startTime);
      } catch (error) {
        errors.push(error as Error);
      }

      // Request interval
      if (this.config.requestInterval && this.config.requestInterval > 0) {
        await new Promise((resolve) => setTimeout(resolve, this.config.requestInterval));
      }
    }
  }

  /**
   * Calculate load test statistics
   */
  private calculateStatistics(
    name: string,
    totalRequests: number,
    successfulRequests: number,
    failedRequests: number,
    duration: number,
    responseTimes: number[],
    errors: Error[]
  ): LoadTestResult {
    if (responseTimes.length === 0) {
      return {
        name,
        totalRequests,
        successfulRequests: 0,
        failedRequests,
        duration,
        averageResponseTime: 0,
        minResponseTime: 0,
        maxResponseTime: 0,
        percentile95: 0,
        percentile99: 0,
        requestsPerSecond: 0,
        errors,
        responseTimes,
      };
    }

    const averageResponseTime =
      responseTimes.reduce((sum, time) => sum + time, 0) / responseTimes.length;
    const minResponseTime = Math.min(...responseTimes);
    const maxResponseTime = Math.max(...responseTimes);

    const sorted = [...responseTimes].sort((a, b) => a - b);
    const percentile95 = sorted[Math.floor(responseTimes.length * 0.95)];
    const percentile99 = sorted[Math.floor(responseTimes.length * 0.99)];

    const requestsPerSecond = (successfulRequests / duration) * 1000;

    return {
      name,
      totalRequests,
      successfulRequests,
      failedRequests,
      duration,
      averageResponseTime,
      minResponseTime,
      maxResponseTime,
      percentile95,
      percentile99,
      requestsPerSecond,
      errors,
      responseTimes,
    };
  }

  /**
   * Get the load test result
   */
  getResult(): LoadTestResult | null {
    return this.results;
  }
}

/**
 * Helper function to run a load test
 */
export async function loadTest<T>(
  name: string,
  fn: () => T | Promise<T>,
  config: Partial<LoadTestConfig> = {}
): Promise<LoadTestResult> {
  const finalConfig: LoadTestConfig = {
    name,
    concurrency: config.concurrency ?? 10,
    totalRequests: config.totalRequests ?? 100,
    rampUpTime: config.rampUpTime ?? 0,
    requestInterval: config.requestInterval ?? 0,
    timeout: config.timeout ?? 30000,
  };

  const runner = new LoadTestRunner(finalConfig);
  return runner.run(fn);
}

/**
 * Load test assertion helpers
 */
export class LoadTestAssertions {
  /**
   * Assert that a load test meets a minimum success rate
   */
  static assertMinSuccessRate(result: LoadTestResult, minSuccessRate: number): void {
    const actualSuccessRate = result.successfulRequests / result.totalRequests;

    if (actualSuccessRate < minSuccessRate) {
      throw new Error(
        `Expected success rate to be at least ${(minSuccessRate * 100).toFixed(2)}%, ` +
          `but got ${(actualSuccessRate * 100).toFixed(2)}%`
      );
    }
  }

  /**
   * Assert that a load test meets a maximum error rate
   */
  static assertMaxErrorRate(result: LoadTestResult, maxErrorRate: number): void {
    const actualErrorRate = result.failedRequests / result.totalRequests;

    if (actualErrorRate > maxErrorRate) {
      throw new Error(
        `Expected error rate to be at most ${(maxErrorRate * 100).toFixed(2)}%, ` +
          `but got ${(actualErrorRate * 100).toFixed(2)}%`
      );
    }
  }

  /**
   * Assert that a load test meets a minimum requests per second
   */
  static assertMinRequestsPerSecond(result: LoadTestResult, minRps: number): void {
    if (result.requestsPerSecond < minRps) {
      throw new Error(
        `Expected requests per second to be at least ${minRps}, ` +
          `but got ${result.requestsPerSecond.toFixed(2)}`
      );
    }
  }

  /**
   * Assert that a load test meets a maximum average response time
   */
  static assertMaxAverageResponseTime(result: LoadTestResult, maxTime: number): void {
    if (result.averageResponseTime > maxTime) {
      throw new Error(
        `Expected average response time to be at most ${maxTime}ms, ` +
          `but got ${result.averageResponseTime.toFixed(2)}ms`
      );
    }
  }

  /**
   * Assert that a load test meets a maximum percentile response time
   */
  static assertMaxPercentileResponseTime(
    result: LoadTestResult,
    percentile: 95 | 99,
    maxTime: number
  ): void {
    const actualTime =
      percentile === 95 ? result.percentile95 : result.percentile99;

    if (actualTime > maxTime) {
      throw new Error(
        `Expected ${percentile}th percentile response time to be at most ${maxTime}ms, ` +
          `but got ${actualTime.toFixed(2)}ms`
      );
    }
  }
}

/**
 * Format load test results for display
 */
export function formatLoadTestResult(result: LoadTestResult): string {
  const successRate = (result.successfulRequests / result.totalRequests) * 100;
  const errorRate = (result.failedRequests / result.totalRequests) * 100;

  return `
Load Test: ${result.name}
  Total Requests: ${result.totalRequests}
  Successful: ${result.successfulRequests} (${successRate.toFixed(2)}%)
  Failed: ${result.failedRequests} (${errorRate.toFixed(2)}%)
  Duration: ${result.duration.toFixed(2)}ms
  Average Response Time: ${result.averageResponseTime.toFixed(2)}ms
  Min Response Time: ${result.minResponseTime.toFixed(2)}ms
  Max Response Time: ${result.maxResponseTime.toFixed(2)}ms
  95th Percentile: ${result.percentile95.toFixed(2)}ms
  99th Percentile: ${result.percentile99.toFixed(2)}ms
  Requests/sec: ${result.requestsPerSecond.toFixed(2)}
`;
}

/**
 * HTTP load test runner
 */
export class HTTPLoadTestRunner extends LoadTestRunner {
  async runHTTP(url: string): Promise<LoadTestResult> {
    return this.run(async () => {
      const response = await fetch(url);
      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }
    });
  }
}

/**
 * Helper function to run an HTTP load test
 */
export async function httpLoadTest(
  name: string,
  url: string,
  config: Partial<LoadTestConfig> = {}
): Promise<LoadTestResult> {
  const runner = new HTTPLoadTestRunner({
    name,
    concurrency: config.concurrency ?? 10,
    totalRequests: config.totalRequests ?? 100,
    rampUpTime: config.rampUpTime ?? 0,
    requestInterval: config.requestInterval ?? 0,
    timeout: config.timeout ?? 30000,
  });

  return runner.runHTTP(url);
}
