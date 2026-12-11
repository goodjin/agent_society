/**
 * Descriptive Statistics Engine
 *
 * 实现描述性统计分析，包括基本统计量、分布分析、百分位数计算等
 *
 * @module platform/services/analytics/engine/statistics
 */

/**
 * 数据集类型
 */
export type Dataset = number[] | Array<Record<string, unknown>>;

/**
 * 基本统计量接口
 */
export interface BasicStatistics {
  /** 数据数量 */
  count: number;
  /** 总和 */
  sum: number;
  /** 平均值 */
  mean: number;
  /** 中位数 */
  median: number;
  /** 众数 */
  mode: number[];
  /** 最小值 */
  min: number;
  /** 最大值 */
  max: number;
  /** 极差 */
  range: number;
}

/**
 * 分布统计接口
 */
export interface DistributionStatistics {
  /** 方差 */
  variance: number;
  /** 标准差 */
  stdDev: number;
  /** 变异系数 */
  coefficientOfVariation: number;
  /** 偏度 */
  skewness: number;
  /** 峰度 */
  kurtosis: number;
}

/**
 * 百分位数接口
 */
export interface PercentileStatistics {
  /** 第一四分位数 (25%) */
  q1: number;
  /** 第二四分位数 (50%, 即中位数) */
  q2: number;
  /** 第三四分位数 (75%) */
  q3: number;
  /** 四分位距 */
  iqr: number;
  /** 自定义百分位数 */
  percentiles: Map<number, number>;
}

/**
 * 统计摘要接口
 */
export interface StatisticalSummary {
  /** 基本统计量 */
  basic: BasicStatistics;
  /** 分布统计 */
  distribution: DistributionStatistics;
  /** 百分位数 */
  percentiles: PercentileStatistics;
  /** 分析时间戳 */
  timestamp: Date;
}

/**
 * 描述性统计分析引擎
 */
export class StatisticsEngine {
  /**
   * 分析数值数组
   * @param data 数值数组
   * @param options 可选配置
   * @returns 统计摘要
   */
  async analyze(
    data: number[],
    options?: {
      /** 是否计算偏度和峰度（计算量大） */
      includeMoments?: boolean;
      /** 自定义百分位数列表 */
      customPercentiles?: number[];
    },
  ): Promise<StatisticalSummary> {
    if (data.length === 0) {
      throw new Error('Cannot analyze empty dataset');
    }

    const numericData = data.filter((v) => typeof v === 'number' && !isNaN(v));

    if (numericData.length === 0) {
      throw new Error('No valid numeric data found');
    }

    const sortedData = [...numericData].sort((a, b) => a - b);

    return {
      basic: this.calculateBasicStatistics(numericData, sortedData),
      distribution: this.calculateDistributionStatistics(numericData, sortedData, options),
      percentiles: this.calculatePercentiles(sortedData, options?.customPercentiles),
      timestamp: new Date(),
    };
  }

  /**
   * 分析对象数组（提取指定字段的数值）
   * @param data 对象数组
   * @param field 要分析的字段名
   * @param options 可选配置
   * @returns 统计摘要
   */
  async analyzeObjectField<T extends Record<string, unknown>>(
    data: T[],
    field: keyof T,
    options?: {
      includeMoments?: boolean;
      customPercentiles?: number[];
    },
  ): Promise<StatisticalSummary> {
    const numericData: number[] = [];
    for (const item of data) {
      const value = item[field];
      if (typeof value === 'number' && !isNaN(value)) {
        numericData.push(value);
      }
    }

    return this.analyze(numericData, options);
  }

  /**
   * 计算基本统计量
   */
  private calculateBasicStatistics(data: number[], sortedData: number[]): BasicStatistics {
    const count = data.length;
    const sum = data.reduce((acc, val) => acc + val, 0);
    const mean = sum / count;
    const median = this.calculateMedian(sortedData);
    const mode = this.calculateMode(data);
    const min = sortedData[0];
    const max = sortedData[count - 1];
    const range = max - min;

    return {
      count,
      sum,
      mean,
      median,
      mode,
      min,
      max,
      range,
    };
  }

  /**
   * 计算分布统计量
   */
  private calculateDistributionStatistics(
    data: number[],
    sortedData: number[],
    options?: { includeMoments?: boolean },
  ): DistributionStatistics {
    const mean = data.reduce((acc, val) => acc + val, 0) / data.length;
    const variance = data.reduce((acc, val) => acc + Math.pow(val - mean, 2), 0) / data.length;
    const stdDev = Math.sqrt(variance);
    const coefficientOfVariation = stdDev / Math.abs(mean) || 0;

    return {
      variance,
      stdDev,
      coefficientOfVariation,
      skewness: options?.includeMoments ? this.calculateSkewness(data, mean, stdDev) : 0,
      kurtosis: options?.includeMoments ? this.calculateKurtosis(data, mean, stdDev) : 0,
    };
  }

  /**
   * 计算百分位数
   */
  private calculatePercentiles(
    sortedData: number[],
    customPercentiles: number[] = [10, 90, 95, 99],
  ): PercentileStatistics {
    const q1 = this.calculatePercentile(sortedData, 25);
    const q2 = this.calculatePercentile(sortedData, 50);
    const q3 = this.calculatePercentile(sortedData, 75);
    const iqr = q3 - q1;

    const percentiles = new Map<number, number>();
    for (const p of customPercentiles) {
      percentiles.set(p, this.calculatePercentile(sortedData, p));
    }

    return {
      q1,
      q2,
      q3,
      iqr,
      percentiles,
    };
  }

  /**
   * 计算中位数
   */
  private calculateMedian(sortedData: number[]): number {
    const mid = Math.floor(sortedData.length / 2);
    return sortedData.length % 2 !== 0
      ? sortedData[mid]
      : (sortedData[mid - 1] + sortedData[mid]) / 2;
  }

  /**
   * 计算众数
   */
  private calculateMode(data: number[]): number[] {
    const frequency = new Map<number, number>();
    let maxFreq = 0;

    for (const value of data) {
      const freq = (frequency.get(value) || 0) + 1;
      frequency.set(value, freq);
      maxFreq = Math.max(maxFreq, freq);
    }

    if (maxFreq === 1) {
      return []; // 无众数
    }

    const modes: number[] = [];
    Array.from(frequency.entries()).forEach(([value, freq]) => {
      if (freq === maxFreq) {
        modes.push(value);
      }
    });

    return modes;
  }

  /**
   * 计算百分位数值
   */
  private calculatePercentile(sortedData: number[], percentile: number): number {
    if (percentile < 0 || percentile > 100) {
      throw new Error('Percentile must be between 0 and 100');
    }

    const index = (percentile / 100) * (sortedData.length - 1);
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    const weight = index - lower;

    if (upper >= sortedData.length) {
      return sortedData[sortedData.length - 1];
    }

    return sortedData[lower] * (1 - weight) + sortedData[upper] * weight;
  }

  /**
   * 计算偏度 (Skewness)
   */
  private calculateSkewness(data: number[], mean: number, stdDev: number): number {
    const n = data.length;
    const skew =
      data.reduce((acc, val) => acc + Math.pow((val - mean) / stdDev, 3), 0) / n;
    return skew;
  }

  /**
   * 计算峰度 (Kurtosis)
   */
  private calculateKurtosis(data: number[], mean: number, stdDev: number): number {
    const n = data.length;
    const kurt =
      data.reduce((acc, val) => acc + Math.pow((val - mean) / stdDev, 4), 0) / n - 3;
    return kurt;
  }

  /**
   * 批量分析多个字段
   */
  async analyzeBatch<T extends Record<string, unknown>>(
    data: T[],
    fields: (keyof T)[],
    options?: {
      includeMoments?: boolean;
      customPercentiles?: number[];
    },
  ): Promise<Map<keyof T, StatisticalSummary>> {
    const results = new Map<keyof T, StatisticalSummary>();

    for (const field of fields) {
      try {
        const summary = await this.analyzeObjectField(data, field, options);
        results.set(field, summary);
      } catch (error) {
        console.error(`Failed to analyze field ${String(field)}:`, error);
      }
    }

    return results;
  }

  /**
   * 计算移动平均
   */
  calculateMovingAverage(data: number[], windowSize: number): number[] {
    if (windowSize <= 0 || windowSize > data.length) {
      throw new Error('Invalid window size');
    }

    const result: number[] = [];
    for (let i = 0; i <= data.length - windowSize; i++) {
      const window = data.slice(i, i + windowSize);
      const avg = window.reduce((a, b) => a + b, 0) / windowSize;
      result.push(avg);
    }

    return result;
  }

  /**
   * 计算累积和
   */
  calculateCumulativeSum(data: number[]): number[] {
    const result: number[] = [];
    let sum = 0;

    for (const value of data) {
      sum += value;
      result.push(sum);
    }

    return result;
  }

  /**
   * 计算变化率
   */
  calculateChangeRate(data: number[]): number[] {
    if (data.length < 2) {
      return [];
    }

    const result: number[] = [0];
    for (let i = 1; i < data.length; i++) {
      const change = ((data[i] - data[i - 1]) / data[i - 1]) * 100;
      result.push(change);
    }

    return result;
  }
}
