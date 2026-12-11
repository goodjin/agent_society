/**
 * Benchmark Utilities
 *
 * Provides benchmarking utilities for performance testing.
 */

/**
 * Benchmark result
 */
export interface BenchmarkResult {
  name: string;
  iterations: number;
  totalTime: number;
  averageTime: number;
  minTime: number;
  maxTime: number;
  medianTime: number;
  percentile95: number;
  percentile99: number;
  opsPerSecond: number;
  samples: number[];
}

/**
 * Benchmark configuration
 */
export interface BenchmarkConfig {
  name: string;
  iterations?: number;
  warmupIterations?: number;
  timeout?: number;
  setup?: () => void | Promise<void>;
  teardown?: () => void | Promise<void>;
}

/**
 * Benchmark suite
 */
export class BenchmarkSuite {
  private benchmarks: Map<string, BenchmarkConfig> = new Map();
  private results: Map<string, BenchmarkResult> = new Map();

  /**
   * Add a benchmark
   */
  add(config: BenchmarkConfig): void {
    this.benchmarks.set(config.name, config);
  }

  /**
   * Run a specific benchmark
   */
  async run(name: string): Promise<BenchmarkResult> {
    const config = this.benchmarks.get(name);

    if (!config) {
      throw new Error(`Benchmark "${name}" not found`);
    }

    const iterations = config.iterations ?? 100;
    const warmupIterations = config.warmupIterations ?? 10;
    const samples: number[] = [];

    // Setup
    if (config.setup) {
      await config.setup();
    }

    // Warmup
    for (let i = 0; i < warmupIterations; i++) {
      await this.executeBenchmark(config);
    }

    // Benchmark
    for (let i = 0; i < iterations; i++) {
      const startTime = performance.now();
      await this.executeBenchmark(config);
      const endTime = performance.now();
      samples.push(endTime - startTime);
    }

    // Teardown
    if (config.teardown) {
      await config.teardown();
    }

    // Calculate statistics
    const result = this.calculateStatistics(config.name, iterations, samples);
    this.results.set(name, result);

    return result;
  }

  /**
   * Run all benchmarks
   */
  async runAll(): Promise<Map<string, BenchmarkResult>> {
    for (const name of this.benchmarks.keys()) {
      await this.run(name);
    }

    return this.results;
  }

  /**
   * Execute a single benchmark iteration
   */
  private async executeBenchmark(config: BenchmarkConfig): Promise<void> {
    // This is a placeholder - the actual benchmark logic would be provided by the user
    // In a real implementation, the config would include a `fn` to execute
  }

  /**
   * Calculate benchmark statistics
   */
  private calculateStatistics(
    name: string,
    iterations: number,
    samples: number[]
  ): BenchmarkResult {
    const totalTime = samples.reduce((sum, time) => sum + time, 0);
    const averageTime = totalTime / iterations;
    const minTime = Math.min(...samples);
    const maxTime = Math.max(...samples);

    const sorted = [...samples].sort((a, b) => a - b);
    const medianTime = sorted[Math.floor(iterations / 2)];
    const percentile95 = sorted[Math.floor(iterations * 0.95)];
    const percentile99 = sorted[Math.floor(iterations * 0.99)];

    const opsPerSecond = 1000 / averageTime;

    return {
      name,
      iterations,
      totalTime,
      averageTime,
      minTime,
      maxTime,
      medianTime,
      percentile95,
      percentile99,
      opsPerSecond,
      samples,
    };
  }

  /**
   * Get a benchmark result
   */
  getResult(name: string): BenchmarkResult | undefined {
    return this.results.get(name);
  }

  /**
   * Get all results
   */
  getResults(): Map<string, BenchmarkResult> {
    return this.results;
  }

  /**
   * Compare two benchmarks
   */
  compare(name1: string, name2: string): {
    faster: string;
    ratio: number;
    diff: number;
  } {
    const result1 = this.results.get(name1);
    const result2 = this.results.get(name2);

    if (!result1 || !result2) {
      throw new Error('Both benchmarks must have results');
    }

    const avg1 = result1.averageTime;
    const avg2 = result2.averageTime;

    if (avg1 < avg2) {
      return {
        faster: name1,
        ratio: avg2 / avg1,
        diff: avg2 - avg1,
      };
    } else {
      return {
        faster: name2,
        ratio: avg1 / avg2,
        diff: avg1 - avg2,
      };
    }
  }

  /**
   * Clear all benchmarks and results
   */
  clear(): void {
    this.benchmarks.clear();
    this.results.clear();
  }
}

/**
 * Helper function to run a benchmark
 */
export async function benchmark<T>(
  name: string,
  fn: () => T | Promise<T>,
  iterations: number = 100
): Promise<BenchmarkResult> {
  const suite = new BenchmarkSuite();

  suite.add({
    name,
    iterations,
    setup: async () => {},
    teardown: async () => {},
  });

  // Override executeBenchmark to use the provided function
  (suite as any).executeBenchmark = async () => {
    await fn();
  };

  return suite.run(name);
}

/**
 * Helper function to compare two functions
 */
export async function compareBenchmarks<T>(
  name1: string,
  fn1: () => T | Promise<T>,
  name2: string,
  fn2: () => T | Promise<T>,
  iterations: number = 100
): Promise<{
  result1: BenchmarkResult;
  result2: BenchmarkResult;
  comparison: { faster: string; ratio: number; diff: number };
}> {
  const suite = new BenchmarkSuite();

  suite.add({
    name: name1,
    iterations,
    setup: async () => {},
    teardown: async () => {},
  });

  suite.add({
    name: name2,
    iterations,
    setup: async () => {},
    teardown: async () => {},
  });

  // Override executeBenchmark to use the provided functions
  let currentFn = fn1;
  suite.add({
    name: name1,
    setup: async () => { currentFn = fn1; },
    teardown: async () => {},
  });
  suite.add({
    name: name2,
    setup: async () => { currentFn = fn2; },
    teardown: async () => {},
  });

  (suite as any).executeBenchmark = async () => {
    await currentFn();
  };

  const result1 = await suite.run(name1);
  const result2 = await suite.run(name2);
  const comparison = suite.compare(name1, name2);

  return { result1, result2, comparison };
}

/**
 * Benchmark assertion helpers
 */
export class BenchmarkAssertions {
  /**
   * Assert that a benchmark completes within a time limit
   */
  static async assertCompletesWithin<T>(
    fn: () => T | Promise<T>,
    maxTime: number
  ): Promise<void> {
    const startTime = performance.now();
    await fn();
    const endTime = performance.now();
    const duration = endTime - startTime;

    if (duration > maxTime) {
      throw new Error(
        `Expected function to complete within ${maxTime}ms, but took ${duration}ms`
      );
    }
  }

  /**
   * Assert that a benchmark is faster than another
   */
  static async assertFaster<T>(
    fn1: () => T | Promise<T>,
    fn2: () => T | Promise<T>,
    iterations: number = 100
  ): Promise<void> {
    const { comparison } = await compareBenchmarks(
      'fn1',
      fn1,
      'fn2',
      fn2,
      iterations
    );

    if (comparison.faster !== 'fn1') {
      throw new Error(
        `Expected fn1 to be faster than fn2, but fn2 was ${comparison.ratio}x faster`
      );
    }
  }

  /**
   * Assert that a benchmark meets a minimum ops/sec threshold
   */
  static async assertMinOpsPerSecond<T>(
    fn: () => T | Promise<T>,
    minOps: number,
    iterations: number = 100
  ): Promise<void> {
    const result = await benchmark('test', fn, iterations);

    if (result.opsPerSecond < minOps) {
      throw new Error(
        `Expected function to achieve at least ${minOps} ops/sec, but got ${result.opsPerSecond}`
      );
    }
  }
}

/**
 * Format benchmark results for display
 */
export function formatBenchmarkResult(result: BenchmarkResult): string {
  return `
Benchmark: ${result.name}
  Iterations: ${result.iterations}
  Total Time: ${result.totalTime.toFixed(2)}ms
  Average Time: ${result.averageTime.toFixed(4)}ms
  Min Time: ${result.minTime.toFixed(4)}ms
  Max Time: ${result.maxTime.toFixed(4)}ms
  Median Time: ${result.medianTime.toFixed(4)}ms
  95th Percentile: ${result.percentile95.toFixed(4)}ms
  99th Percentile: ${result.percentile99.toFixed(4)}ms
  Ops/sec: ${result.opsPerSecond.toFixed(2)}
`;
}

/**
 * Compare and format benchmark results
 */
export function formatBenchmarkComparison(
  name1: string,
  name2: string,
  comparison: { faster: string; ratio: number; diff: number }
): string {
  return `
Benchmark Comparison:
  ${name1} vs ${name2}
  Faster: ${comparison.faster}
  Ratio: ${comparison.ratio.toFixed(2)}x
  Difference: ${comparison.diff.toFixed(4)}ms
`;
}
