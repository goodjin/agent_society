// @ts-nocheck
/**
 * 性能监控工具
 *
 * 用于监控 JSON 序列化/反序列化的性能指标
 *
 * @module utils/serialization/performance_monitor
 */

/**
 * 性能统计收集器
 */
class PerformanceStats {
  constructor() {
    this.measurements = [];
    this.maxSamples = 1000;
  }

  /**
   * 记录一次测量
   * @param {string} operation - 操作名称
   * @param {number} duration - 耗时（毫秒）
   * @param {number} size - 数据大小（字节）
   */
  record(operation, duration, size = 0) {
    this.measurements.push({
      operation,
      duration,
      size,
      timestamp: Date.now()
    });

    // 限制样本数量
    if (this.measurements.length > this.maxSamples) {
      this.measurements.shift();
    }
  }

  /**
   * 获取统计信息
   * @param {string} [operation] - 过滤特定操作
   * @returns {object} 统计信息
   */
  getStats(operation = null) {
    let filtered = this.measurements;

    if (operation) {
      filtered = this.measurements.filter(m => m.operation === operation);
    }

    if (filtered.length === 0) {
      return null;
    }

    const durations = filtered.map(m => m.duration);
    const sizes = filtered.map(m => m.size).filter(s => s > 0);

    const total = durations.reduce((a, b) => a + b, 0);
    const avg = total / durations.length;
    const min = Math.min(...durations);
    const max = Math.max(...durations);

    // 计算中位数
    const sorted = [...durations].sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];

    // 计算 p95 和 p99
    const p95 = sorted[Math.floor(sorted.length * 0.95)];
    const p99 = sorted[Math.floor(sorted.length * 0.99)];

    return {
      count: filtered.length,
      total: parseFloat(total.toFixed(3)),
      avg: parseFloat(avg.toFixed(3)),
      min: parseFloat(min.toFixed(3)),
      max: parseFloat(max.toFixed(3)),
      median: parseFloat(median.toFixed(3)),
      p95: parseFloat(p95.toFixed(3)),
      p99: parseFloat(p99.toFixed(3)),
      avgSize: sizes.length > 0
        ? Math.round(sizes.reduce((a, b) => a + b, 0) / sizes.length)
        : 0,
      totalSize: sizes.reduce((a, b) => a + b, 0)
    };
  }

  /**
   * 清除所有测量记录
   */
  clear() {
    this.measurements = [];
  }
}

/**
 * 性能测量装饰器
 */
class PerformanceMonitor {
  constructor() {
    this.stats = new PerformanceStats();
    this.enabled = true;
  }

  /**
   * 测量函数执行时间
   * @param {string} operation - 操作名称
   * @param {Function} fn - 要测量的函数
   * @returns {any} 函数执行结果
   */
  measure(operation, fn) {
    if (!this.enabled) {
      return fn();
    }

    const start = performance.now();
    try {
      const result = fn();
      const duration = performance.now() - start;
      this.stats.record(operation, duration);
      return result;
    } catch (err) {
      const duration = performance.now() - start;
      this.stats.record(`${operation}_failed`, duration);
      throw err;
    }
  }

  /**
   * 测量异步函数执行时间
   * @param {string} operation - 操作名称
   * @param {Function} fn - 要测量的异步函数
   * @returns {Promise<any>} 函数执行结果
   */
  async measureAsync(operation, fn) {
    if (!this.enabled) {
      return await fn();
    }

    const start = performance.now();
    try {
      const result = await fn();
      const duration = performance.now() - start;
      this.stats.record(operation, duration);
      return result;
    } catch (err) {
      const duration = performance.now() - start;
      this.stats.record(`${operation}_failed`, duration);
      throw err;
    }
  }

  /**
   * 测量序列化操作
   * @param {any} value - 要序列化的值
   * @returns {string} JSON 字符串
   */
  measureStringify(value) {
    return this.measure('stringify', () => {
      const start = performance.now();
      const result = JSON.stringify(value);
      const duration = performance.now() - start;
      this.stats.record('stringify', duration, result.length);
      return result;
    });
  }

  /**
   * 测量反序列化操作
   * @param {string} str - JSON 字符串
   * @returns {any} 解析后的对象
   */
  measureParse(str) {
    return this.measure('parse', () => {
      const start = performance.now();
      const result = JSON.parse(str);
      const duration = performance.now() - start;
      this.stats.record('parse', duration, str.length);
      return result;
    });
  }

  /**
   * 获取统计信息
   * @param {string} [operation] - 过滤特定操作
   * @returns {object} 统计信息
   */
  getStats(operation = null) {
    return this.stats.getStats(operation);
  }

  /**
   * 打印统计报告
   */
  printReport() {
    const operations = [...new Set(this.stats.measurements.map(m => m.operation))];

    console.log('\n=== 性能监控报告 ===');
    console.log('时间单位: 毫秒 (ms)\n');

    for (const op of operations) {
      const stats = this.getStats(op);
      if (!stats) continue;

      console.log(`【${op}】`);
      console.log(`  调用次数: ${stats.count}`);
      console.log(`  总耗时: ${stats.total} ms`);
      console.log(`  平均耗时: ${stats.avg} ms`);
      console.log(`  最小耗时: ${stats.min} ms`);
      console.log(`  最大耗时: ${stats.max} ms`);
      console.log(`  中位数: ${stats.median} ms`);
      console.log(`  P95: ${stats.p95} ms`);
      console.log(`  P99: ${stats.p99} ms`);
      if (stats.avgSize > 0) {
        console.log(`  平均数据大小: ${(stats.avgSize / 1024).toFixed(2)} KB`);
      }
      console.log('');
    }

    console.log('==================\n');
  }

  /**
   * 清除所有统计
   */
  clear() {
    this.stats.clear();
  }

  /**
   * 启用/禁用监控
   * @param {boolean} enabled - 是否启用
   */
  setEnabled(enabled) {
    this.enabled = enabled;
  }
}

// 全局性能监控器实例
const globalMonitor = new PerformanceMonitor();

export {
  PerformanceStats,
  PerformanceMonitor,
  globalMonitor
};
