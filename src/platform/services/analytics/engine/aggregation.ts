/**
 * Aggregation Analysis Engine
 *
 * 实现聚合分析功能，包括分组聚合、窗口函数、多维分析、透视表等
 *
 * @module platform/services/analytics/engine/aggregation
 */

/**
 * 聚合函数类型
 */
export type AggregateFunction =
  | 'sum'
  | 'avg'
  | 'count'
  | 'min'
  | 'max'
  | 'stddev'
  | 'variance'
  | 'median'
  | 'percentile';

/**
 * 分组配置接口
 */
export interface GroupByConfig {
  /** 分组字段 */
  fields: string[];
  /** 聚合配置 */
  aggregations: AggregateConfig[];
}

/**
 * 聚合配置接口
 */
export interface AggregateConfig {
  /** 目标字段 */
  field: string;
  /** 聚合函数 */
  func: AggregateFunction;
  /** 别名 */
  alias?: string;
  /** 百分位数值（仅用于percentile函数） */
  percentile?: number;
}

/**
 * 聚合结果接口
 */
export interface AggregateResult {
  /** 分组键 */
  groupKey: Record<string, unknown>;
  /** 聚合值 */
  values: Record<string, number>;
}

/**
 * 窗口函数配置接口
 */
export interface WindowConfig {
  /** 窗口大小 */
  size: number;
  /** 窗口类型 */
  type: 'rolling' | 'expanding' | 'exponential';
  /** 聚合函数 */
  func: AggregateFunction;
  /** 最小周期数 */
  minPeriods?: number;
  /** 中心对齐 */
  center?: boolean;
  /** 指数衰减因子（仅用于exponential） */
  alpha?: number;
}

/**
 * 窗口结果接口
 */
export interface WindowResult {
  /** 索引 */
  index: number;
  /** 窗口值 */
  value: number;
  /** 窗口内的数据点数 */
  count: number;
}

/**
 * 透视表配置接口
 */
export interface PivotConfig {
  /** 行字段 */
  rows: string[];
  /** 列字段 */
  columns: string[];
  /** 值字段 */
  values: AggregateConfig[];
  /** 填充值 */
  fillValue?: number;
}

/**
 * 透视表结果接口
 */
export interface PivotResult {
  /** 行标签 */
  rowLabels: unknown[];
  /** 列标签 */
  columnLabels: unknown[];
  /** 数据矩阵 */
  data: number[][];
}

/**
 * 多维分析结果接口
 */
export interface MultiDimAnalysisResult {
  /** 维度组合 */
  dimensions: Record<string, unknown>;
  /** 度量值 */
  metrics: Record<string, number>;
  /** 计数 */
  count: number;
}

/**
 * 聚合分析引擎
 */
export class AggregationEngine {
  /**
   * 按字段分组聚合
   * @param data 数据数组
   * @param config 分组配置
   * @returns 聚合结果数组
   */
  async groupBy<T extends Record<string, unknown>>(
    data: T[],
    config: GroupByConfig,
  ): Promise<AggregateResult[]> {
    // 分组
    const groups = new Map<string, T[]>();

    for (const item of data) {
      const key = this.createGroupKey(item, config.fields);
      if (!groups.has(key)) {
        groups.set(key, []);
      }
      groups.get(key)!.push(item);
    }

    // 对每个组执行聚合
    const results: AggregateResult[] = [];
    Array.from(groups.entries()).forEach(([key, group]) => {
      const groupKey = this.parseGroupKey(key, config.fields);
      const values: Record<string, number> = {};

      for (const agg of config.aggregations) {
        const alias = agg.alias || `${agg.field}_${agg.func}`;
        const numericData = this.extractNumericField(group, agg.field);
        values[alias] = this.applyAggregate(numericData, agg);
      }

      results.push({ groupKey, values });
    });

    return results;
  }

  /**
   * 应用窗口函数
   * @param data 数值数组
   * @param config 窗口配置
   * @returns 窗口结果数组
   */
  async applyWindow(data: number[], config: WindowConfig): Promise<WindowResult[]> {
    const results: WindowResult[] = [];
    const minPeriods = config.minPeriods || 1;

    if (config.type === 'rolling') {
      results.push(...this.applyRollingWindow(data, config, minPeriods));
    } else if (config.type === 'expanding') {
      results.push(...this.applyExpandingWindow(data, config, minPeriods));
    } else if (config.type === 'exponential') {
      results.push(...this.applyExponentialWindow(data, config, minPeriods));
    }

    return results;
  }

  /**
   * 创建透视表
   * @param data 数据数组
   * @param config 透视表配置
   * @returns 透视表结果
   */
  async pivotTable<T extends Record<string, unknown>>(
    data: T[],
    config: PivotConfig,
  ): Promise<PivotResult> {
    // 提取唯一的行和列标签
    const rowLabels = this.extractUniqueLabels(data, config.rows);
    const columnLabels = this.extractUniqueLabels(data, config.columns);

    // 创建数据矩阵
    const rowCount = rowLabels.length;
    const colCount = columnLabels.length;
    const dataMatrix: number[][] = [];

    for (let i = 0; i < rowCount; i++) {
      const row: number[] = [];
      for (let j = 0; j < colCount; j++) {
        // 筛选符合当前行列组合的数据
        const filtered = data.filter((item) => {
          const rowMatch = config.rows.every((field) => item[field] === rowLabels[i]);
          const colMatch = config.columns.every(
            (field) => item[field] === columnLabels[j],
          );
          return rowMatch && colMatch;
        });

        // 计算聚合值
        if (filtered.length === 0) {
          row.push(config.fillValue ?? 0);
        } else {
          // 对每个值配置进行聚合
          let aggValue = 0;
          for (const aggConfig of config.values) {
            const numericData = this.extractNumericField(filtered, aggConfig.field);
            aggValue += this.applyAggregate(numericData, aggConfig);
          }
          row.push(aggValue);
        }
      }
      dataMatrix.push(row);
    }

    return {
      rowLabels,
      columnLabels,
      data: dataMatrix,
    };
  }

  /**
   * 多维分析（交叉表）
   * @param data 数据数组
   * @param dimensions 维度字段
   * @param metrics 度量配置
   * @returns 多维分析结果
   */
  async multiDimAnalysis<T extends Record<string, unknown>>(
    data: T[],
    dimensions: string[],
    metrics: AggregateConfig[],
  ): Promise<MultiDimAnalysisResult[]> {
    const results: MultiDimAnalysisResult[] = [];
    const dimensionCombos = this.getDimensionCombinations(data, dimensions);

    for (const combo of dimensionCombos) {
      // 筛选符合当前维度组合的数据
      const filtered = data.filter((item) => {
        return dimensions.every((dim) => item[dim] === combo[dim]);
      });

      if (filtered.length === 0) continue;

      // 计算度量值
      const metricsResult: Record<string, number> = {};
      for (const metric of metrics) {
        const alias = metric.alias || `${metric.field}_${metric.func}`;
        const numericData = this.extractNumericField(filtered, metric.field);
        metricsResult[alias] = this.applyAggregate(numericData, metric);
      }

      results.push({
        dimensions: combo,
        metrics: metricsResult,
        count: filtered.length,
      });
    }

    return results;
  }

  /**
   * 分箱聚合（将连续变量离散化后聚合）
   * @param data 数据数组
   * @param field 分箱字段
   * @param binCount 分箱数量
   * @param aggregations 聚合配置
   * @returns 聚合结果
   */
  async binAggregate<T extends Record<string, unknown>>(
    data: T[],
    field: keyof T,
    binCount: number,
    aggregations: AggregateConfig[],
  ): Promise<AggregateResult[]> {
    const numericData = this.extractNumericField(data, field as string);
    const min = Math.min(...numericData);
    const max = Math.max(...numericData);
    const binSize = (max - min) / binCount;

    // 分箱
    const bins = new Map<number, T[]>();
    for (const item of data) {
      const value = item[field] as number;
      const binIndex = Math.min(Math.floor((value - min) / binSize), binCount - 1);
      if (!bins.has(binIndex)) {
        bins.set(binIndex, []);
      }
      bins.get(binIndex)!.push(item);
    }

    // 对每个箱执行聚合
    const results: AggregateResult[] = [];
    Array.from(bins.entries()).forEach(([binIndex, binData]) => {
      const binStart = min + binIndex * binSize;
      const binEnd = binStart + binSize;

      const values: Record<string, number> = {};
      for (const agg of aggregations) {
        const alias = agg.alias || `${agg.field}_${agg.func}`;
        const numericValue = this.extractNumericField(binData, agg.field);
        values[alias] = this.applyAggregate(numericValue, agg);
      }

      results.push({
        groupKey: { bin: binIndex, range: `${binStart.toFixed(2)}-${binEnd.toFixed(2)}` },
        values,
      });
    });

    return results.sort((a, b) => (a.groupKey.bin as number) - (b.groupKey.bin as number));
  }

  /**
   * 创建分组键
   */
  private createGroupKey<T extends Record<string, unknown>>(
    item: T,
    fields: string[],
  ): string {
    return fields.map((field) => JSON.stringify(item[field])).join('|');
  }

  /**
   * 解析分组键
   */
  private parseGroupKey(key: string, fields: string[]): Record<string, unknown> {
    const parts = key.split('|');
    const result: Record<string, unknown> = {};
    for (let i = 0; i < fields.length; i++) {
      result[fields[i]] = JSON.parse(parts[i]);
    }
    return result;
  }

  /**
   * 提取数值字段
   */
  private extractNumericField<T extends Record<string, unknown>>(
    data: T[],
    field: string,
  ): number[] {
    return data
      .map((item) => item[field])
      .filter((v): v is number => typeof v === 'number' && !isNaN(v));
  }

  /**
   * 应用聚合函数
   */
  private applyAggregate(data: number[], config: AggregateConfig): number {
    if (data.length === 0) {
      return 0;
    }

    switch (config.func) {
      case 'sum':
        return data.reduce((a, b) => a + b, 0);
      case 'avg':
        return data.reduce((a, b) => a + b, 0) / data.length;
      case 'count':
        return data.length;
      case 'min':
        return Math.min(...data);
      case 'max':
        return Math.max(...data);
      case 'stddev':
        return this.calculateStdDev(data);
      case 'variance':
        return this.calculateVariance(data);
      case 'median':
        return this.calculateMedian(data);
      case 'percentile':
        return this.calculatePercentile(data, config.percentile || 50);
      default:
        throw new Error(`Unknown aggregate function: ${config.func}`);
    }
  }

  /**
   * 计算标准差
   */
  private calculateStdDev(data: number[]): number {
    return Math.sqrt(this.calculateVariance(data));
  }

  /**
   * 计算方差
   */
  private calculateVariance(data: number[]): number {
    const mean = data.reduce((a, b) => a + b, 0) / data.length;
    return data.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / data.length;
  }

  /**
   * 计算中位数
   */
  private calculateMedian(data: number[]): number {
    const sorted = [...data].sort((a, b) => a - b);
    const mid = Math.floor(sorted.length / 2);
    return sorted.length % 2 !== 0
      ? sorted[mid]
      : (sorted[mid - 1] + sorted[mid]) / 2;
  }

  /**
   * 计算百分位数
   */
  private calculatePercentile(data: number[], percentile: number): number {
    const sorted = [...data].sort((a, b) => a - b);
    const index = (percentile / 100) * (sorted.length - 1);
    const lower = Math.floor(index);
    const upper = Math.ceil(index);
    const weight = index - lower;

    if (upper >= sorted.length) {
      return sorted[sorted.length - 1];
    }

    return sorted[lower] * (1 - weight) + sorted[upper] * weight;
  }

  /**
   * 应用滚动窗口
   */
  private applyRollingWindow(
    data: number[],
    config: WindowConfig,
    minPeriods: number,
  ): WindowResult[] {
    const results: WindowResult[] = [];
    const halfWindow = config.center ? Math.floor(config.size / 2) : 0;

    for (let i = 0; i < data.length; i++) {
      const start = config.center ? Math.max(0, i - halfWindow) : i;
      const end = config.center ? Math.min(data.length, i + halfWindow + 1) : i + config.size;
      const window = data.slice(start, Math.min(end, data.length));

      if (window.length < minPeriods) {
        results.push({ index: i, value: NaN, count: window.length });
        continue;
      }

      const value = this.applyAggregate(window, { field: '', func: config.func });
      results.push({ index: i, value, count: window.length });
    }

    return results;
  }

  /**
   * 应用扩展窗口
   */
  private applyExpandingWindow(
    data: number[],
    config: WindowConfig,
    minPeriods: number,
  ): WindowResult[] {
    const results: WindowResult[] = [];

    for (let i = 0; i < data.length; i++) {
      const window = data.slice(0, i + 1);

      if (window.length < minPeriods) {
        results.push({ index: i, value: NaN, count: window.length });
        continue;
      }

      const value = this.applyAggregate(window, { field: '', func: config.func });
      results.push({ index: i, value, count: window.length });
    }

    return results;
  }

  /**
   * 应用指数加权窗口
   */
  private applyExponentialWindow(
    data: number[],
    config: WindowConfig,
    minPeriods: number,
  ): WindowResult[] {
    const results: WindowResult[] = [];
    const alpha = config.alpha ?? 0.5;

    let ewma = data[0];
    results.push({ index: 0, value: ewma, count: 1 });

    for (let i = 1; i < data.length; i++) {
      ewma = alpha * data[i] + (1 - alpha) * ewma;

      if (i + 1 < minPeriods) {
        results.push({ index: i, value: NaN, count: i + 1 });
      } else {
        results.push({ index: i, value: ewma, count: i + 1 });
      }
    }

    return results;
  }

  /**
   * 提取唯一标签
   */
  private extractUniqueLabels<T extends Record<string, unknown>>(
    data: T[],
    fields: string[],
  ): unknown[] {
    const labels = new Set<string>();

    for (const item of data) {
      const key = fields.map((field) => JSON.stringify(item[field])).join('|');
      labels.add(key);
    }

    return Array.from(labels).map((key) => {
      const parts = key.split('|');
      return parts.length === 1 ? JSON.parse(parts[0]) : parts.map((p) => JSON.parse(p));
    });
  }

  /**
   * 获取维度组合
   */
  private getDimensionCombinations<T extends Record<string, unknown>>(
    data: T[],
    dimensions: string[],
  ): Record<string, unknown>[] {
    const combos = new Map<string, Record<string, unknown>>();

    for (const item of data) {
      const key = dimensions.map((dim) => JSON.stringify(item[dim])).join('|');
      if (!combos.has(key)) {
        const combo: Record<string, unknown> = {};
        for (const dim of dimensions) {
          combo[dim] = item[dim];
        }
        combos.set(key, combo);
      }
    }

    return Array.from(combos.values());
  }

  /**
   * 层级聚合（多级分组）
   */
  async hierarchicalAggregation<T extends Record<string, unknown>>(
    data: T[],
    hierarchy: string[],
    aggregations: AggregateConfig[],
  ): Promise<Map<string, AggregateResult[]>> {
    const results = new Map<string, AggregateResult[]>();

    for (let i = 0; i < hierarchy.length; i++) {
      const levelFields = hierarchy.slice(0, i + 1);
      const levelResults = await this.groupBy(data, {
        fields: levelFields,
        aggregations,
      });
      results.set(levelFields.join('>'), levelResults);
    }

    return results;
  }
}
