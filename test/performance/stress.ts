/**
 * Stress Testing Utilities
 *
 * Provides stress testing utilities for performance testing.
 */

/**
 * Stress test configuration
 */
export interface StressTestConfig {
  name: string;
  initialConcurrency: number;
  maxConcurrency: number;
  concurrencyIncrement: number;
  iterationsPerLevel: number;
  maxDuration?: number;
  maxErrorRate?: number;
  stopOnError?: boolean;
}

/**
 * Stress test level result
 */
export interface StressTestLevelResult {
  level: number;
  concurrency: number;
  successfulRequests: number;
  failedRequests: number;
  duration: number;
  averageResponseTime: number;
  minResponseTime: number;
  maxResponseTime: number;
  percentile95: number;
  percentile99: number;
  requestsPerSecond: number;
  errorRate: number;
}

/**
 * Stress test result
 */
export interface StressTestResult {
  name: string;
  levels: StressTestLevelResult[];
  maxLevelReached: number;
  totalDuration: number;
  breakdown: string;
}

/**
 * Stress test runner
 */
export class StressTestRunner {
  private config: StressTestConfig;

  constructor(config: StressTestConfig) {
    this.config = config;
  }

  /**
   * Run the stress test
   */
  async run(fn: () => void | Promise<void>): Promise<StressTestResult> {
    const {
      name,
      initialConcurrency,
      maxConcurrency,
      concurrencyIncrement,
      iterationsPerLevel,
      maxDuration = 60000,
      maxErrorRate = 0.05,
      stopOnError = true,
    } = this.config;

    const levels: StressTestLevelResult[] = [];
    const startTime = performance.now();
    let currentConcurrency = initialConcurrency;
    let level = 0;
    let stoppedEarly = false;

    while (currentConcurrency <= maxConcurrency) {
      // Check max duration
      const elapsed = performance.now() - startTime;
      if (elapsed > maxDuration) {
        break;
      }

      // Run level
      const levelResult = await this.runLevel(fn, currentConcurrency, iterationsPerLevel);
      levels.push(levelResult);

      // Check error rate
      if (levelResult.errorRate > maxErrorRate) {
        stoppedEarly = true;
        break;
      }

      // Increment concurrency
      currentConcurrency += concurrencyIncrement;
      level++;
    }

    const endTime = performance.now();
    const totalDuration = endTime - startTime;

    return {
      name,
      levels,
      maxLevelReached: stoppedEarly ? level : level + 1,
      totalDuration,
      breakdown: this.generateBreakdown(levels),
    };
  }

  /**
   * Run a single stress test level
   */
  private async runLevel(
    fn: () => void | Promise<void>,
    concurrency: number,
    iterations: number
  ): Promise<StressTestLevelResult> {
    const responseTimes: number[] = [];
    const errors: Error[] = [];
    const workers: Promise<void>[] = [];

    const levelStartTime = performance.now();

    // Create workers
    for (let i = 0; i < concurrency; i++) {
      workers.push(this.runWorker(fn, iterations, responseTimes, errors));
    }

    // Wait for all workers to complete
    await Promise.all(workers);

    const levelEndTime = performance.now();
    const duration = levelEndTime - levelStartTime;

    const successfulRequests = responseTimes.length;
    const failedRequests = errors.length;
    const errorRate = failedRequests / (successfulRequests + failedRequests);

    // Calculate statistics
    if (responseTimes.length === 0) {
      return {
        level: this.config.levels?.length ?? 0,
        concurrency,
        successfulRequests: 0,
        failedRequests,
        duration,
        averageResponseTime: 0,
        minResponseTime: 0,
        maxResponseTime: 0,
        percentile95: 0,
        percentile99: 0,
        requestsPerSecond: 0,
        errorRate,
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
      level: this.config.levels?.length ?? 0,
      concurrency,
      successfulRequests,
      failedRequests,
      duration,
      averageResponseTime,
      minResponseTime,
      maxResponseTime,
      percentile95,
      percentile99,
      requestsPerSecond,
      errorRate,
    };
  }

  /**
   * Run a worker
   */
  private async runWorker(
    fn: () => void | Promise<void>,
    iterations: number,
    responseTimes: number[],
    errors: Error[]
  ): Promise<void> {
    for (let i = 0; i < iterations; i++) {
      try {
        const startTime = performance.now();
        await fn();
        const endTime = performance.now();
        responseTimes.push(endTime - startTime);
      } catch (error) {
        errors.push(error as Error);
      }
    }
  }

  /**
   * Generate a breakdown of the stress test results
   */
  private generateBreakdown(levels: StressTestLevelResult[]): string {
    let breakdown = 'Stress Test Breakdown:\n';

    for (const level of levels) {
      breakdown += `
Level ${level.level}:
  Concurrency: ${level.concurrency}
  Successful: ${level.successfulRequests}
  Failed: ${level.failedRequests}
  Duration: ${level.duration.toFixed(2)}ms
  Avg Response Time: ${level.averageResponseTime.toFixed(2)}ms
  Requests/sec: ${level.requestsPerSecond.toFixed(2)}
  Error Rate: ${(level.errorRate * 100).toFixed(2)}%
`;
    }

    return breakdown;
  }
}

/**
 * Helper function to run a stress test
 */
export async function stressTest<T>(
  name: string,
  fn: () => T | Promise<T>,
  config: Partial<StressTestConfig> = {}
): Promise<StressTestResult> {
  const finalConfig: StressTestConfig = {
    name,
    initialConcurrency: config.initialConcurrency ?? 1,
    maxConcurrency: config.maxConcurrency ?? 100,
    concurrencyIncrement: config.concurrencyIncrement ?? 10,
    iterationsPerLevel: config.iterationsPerLevel ?? 100,
    maxDuration: config.maxDuration ?? 60000,
    maxErrorRate: config.maxErrorRate ?? 0.05,
    stopOnError: config.stopOnError ?? true,
  };

  const runner = new StressTestRunner(finalConfig);
  return runner.run(fn);
}

/**
 * Stress test assertion helpers
 */
export class StressTestAssertions {
  /**
   * Assert that a stress test reaches a minimum concurrency level
   */
  static assertMinConcurrencyReached(result: StressTestResult, minLevel: number): void {
    if (result.maxLevelReached < minLevel) {
      throw new Error(
        `Expected stress test to reach at least level ${minLevel}, ` +
          `but only reached level ${result.maxLevelReached}`
      );
    }
  }

  /**
   * Assert that a stress test maintains an acceptable error rate
   */
  static assertMaxErrorRate(
    result: StressTestResult,
    maxErrorRate: number
  ): void {
    for (const level of result.levels) {
      if (level.errorRate > maxErrorRate) {
        throw new Error(
          `Expected error rate to be at most ${(maxErrorRate * 100).toFixed(2)}%, ` +
            `but level ${level.level} had ${(level.errorRate * 100).toFixed(2)}%`
        );
      }
    }
  }

  /**
   * Assert that a stress test maintains an acceptable response time
   */
  static assertMaxAverageResponseTime(
    result: StressTestResult,
    maxTime: number
  ): void {
    for (const level of result.levels) {
      if (level.averageResponseTime > maxTime) {
        throw new Error(
          `Expected average response time to be at most ${maxTime}ms, ` +
            `but level ${level.level} had ${level.averageResponseTime.toFixed(2)}ms`
        );
      }
    }
  }
}

/**
 * Format stress test results for display
 */
export function formatStressTestResult(result: StressTestResult): string {
  return `
Stress Test: ${result.name}
  Max Level Reached: ${result.maxLevelReached}
  Total Duration: ${result.totalDuration.toFixed(2)}ms
  Levels Completed: ${result.levels.length}

${result.breakdown}
`;
}

/**
 * Find the breaking point of a stress test
 */
export function findBreakingPoint(result: StressTestResult): {
  level: number;
  concurrency: number;
  errorRate: number;
} | null {
  for (let i = 0; i < result.levels.length; i++) {
    const level = result.levels[i];
    if (level.errorRate > 0.05) {
      return {
        level: level.level,
        concurrency: level.concurrency,
        errorRate: level.errorRate,
      };
    }
  }

  return null;
}
