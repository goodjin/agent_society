/**
 * Advanced Analysis Engine
 *
 * 实现高级分析功能，包括相关性分析、回归分析、异常值检测、时间序列分析等
 *
 * @module platform/services/analytics/engine/advanced_analysis
 */

/**
 * 数据点接口
 */
export interface DataPoint {
  x: number;
  y: number;
}

/**
 * 相关性分析结果接口
 */
export interface CorrelationResult {
  /** 相关系数 (Pearson) */
  pearson: number;
  /** 相关系数 (Spearman) */
  spearman: number;
  /** 相关性强度 */
  strength: 'none' | 'weak' | 'moderate' | 'strong' | 'very strong';
  /** 相关性方向 */
  direction: 'positive' | 'negative' | 'none';
  /** P值（显著性） */
  pValue: number;
  /** 是否显著 */
  isSignificant: boolean;
}

/**
 * 回归分析结果接口
 */
export interface RegressionResult {
  /** 截距 */
  intercept: number;
  /** 斜率 */
  slope: number;
  /** R平方值（决定系数） */
  rSquared: number;
  /** 预测值 */
  predictions: number[];
  /** 残差 */
  residuals: number[];
  /** 标准误差 */
  standardError: number;
}

/**
 * 异常值检测结果接口
 */
export interface OutlierResult {
  /** 异常值索引 */
  indices: number[];
  /** 异常值 */
  values: number[];
  /** 异常值分数 */
  scores: number[];
  /** 检测方法 */
  method: 'zscore' | 'iqr' | 'isolation';
}

/**
 * 时间序列分解结果接口
 */
export interface TimeSeriesDecomposition {
  /** 趋势分量 */
  trend: number[];
  /** 季节性分量 */
  seasonal: number[];
  /** 残差分量 */
  residual: number[];
}

/**
 * 时间序列统计接口
 */
export interface TimeSeriesStatistics {
  /** 自相关系数 */
  autocorrelation: number[];
  /** 偏自相关系数 */
  partialAutocorrelation: number[];
  /** 趋势 */
  trend: 'increasing' | 'decreasing' | 'stable';
  /** 趋势强度 */
  trendStrength: number;
}

/**
 * 高级分析引擎
 */
export class AdvancedAnalysisEngine {
  /**
   * 计算两组数据的相关性
   * @param x 第一组数据
   * @param y 第二组数据
   * @param alpha 显著性水平（默认0.05）
   * @returns 相关性分析结果
   */
  async correlate(x: number[], y: number[], alpha = 0.05): Promise<CorrelationResult> {
    if (x.length !== y.length) {
      throw new Error('Data arrays must have the same length');
    }
    if (x.length < 3) {
      throw new Error('Need at least 3 data points for correlation');
    }

    const pearson = this.calculatePearson(x, y);
    const spearman = this.calculateSpearman(x, y);
    const pValue = this.calculateCorrelationPValue(pearson, x.length);

    return {
      pearson,
      spearman,
      strength: this.getCorrelationStrength(Math.abs(pearson)),
      direction: this.getCorrelationDirection(pearson),
      pValue,
      isSignificant: pValue < alpha,
    };
  }

  /**
   * 执行线性回归分析
   * @param x 自变量
   * @param y 因变量
   * @returns 回归分析结果
   */
  async linearRegression(x: number[], y: number[]): Promise<RegressionResult> {
    if (x.length !== y.length) {
      throw new Error('Data arrays must have the same length');
    }
    if (x.length < 2) {
      throw new Error('Need at least 2 data points for regression');
    }

    const n = x.length;
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);
    const sumY2 = y.reduce((sum, yi) => sum + yi * yi, 0);

    const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;

    const predictions = x.map((xi) => intercept + slope * xi);
    const residuals = y.map((yi, i) => yi - predictions[i]);

    const ssRes = residuals.reduce((sum, r) => sum + r * r, 0);
    const ssTot = y.reduce((sum, yi) => sum + Math.pow(yi - sumY / n, 2), 0);
    const rSquared = 1 - ssRes / ssTot;

    const standardError = Math.sqrt(ssRes / (n - 2));

    return {
      intercept,
      slope,
      rSquared,
      predictions,
      residuals,
      standardError,
    };
  }

  /**
   * 使用IQR方法检测异常值
   * @param data 数据数组
   * @param multiplier IQR倍数（默认1.5）
   * @returns 异常值检测结果
   */
  async detectOutliersIQR(data: number[], multiplier = 1.5): Promise<OutlierResult> {
    const sorted = [...data].sort((a, b) => a - b);
    const q1 = this.calculatePercentile(sorted, 25);
    const q3 = this.calculatePercentile(sorted, 75);
    const iqr = q3 - q1;
    const lowerBound = q1 - multiplier * iqr;
    const upperBound = q3 + multiplier * iqr;

    const outliers: number[] = [];
    const outlierIndices: number[] = [];
    const scores: number[] = [];

    for (let i = 0; i < data.length; i++) {
      const value = data[i];
      if (value < lowerBound || value > upperBound) {
        outliers.push(value);
        outlierIndices.push(i);
        const score =
          value < lowerBound
            ? (value - lowerBound) / iqr
            : (value - upperBound) / iqr;
        scores.push(score);
      }
    }

    return {
      indices: outlierIndices,
      values: outliers,
      scores,
      method: 'iqr',
    };
  }

  /**
   * 使用Z-score方法检测异常值
   * @param data 数据数组
   * @param threshold Z-score阈值（默认3）
   * @returns 异常值检测结果
   */
  async detectOutliersZScore(data: number[], threshold = 3): Promise<OutlierResult> {
    const mean = data.reduce((a, b) => a + b, 0) / data.length;
    const variance = data.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / data.length;
    const stdDev = Math.sqrt(variance);

    const outliers: number[] = [];
    const outlierIndices: number[] = [];
    const scores: number[] = [];

    for (let i = 0; i < data.length; i++) {
      const zScore = Math.abs((data[i] - mean) / stdDev);
      if (zScore > threshold) {
        outliers.push(data[i]);
        outlierIndices.push(i);
        scores.push(zScore);
      }
    }

    return {
      indices: outlierIndices,
      values: outliers,
      scores,
      method: 'zscore',
    };
  }

  /**
   * 使用孤立森林方法检测异常值（简化版）
   * @param data 数据数组
   * @param contamination 异常值比例估计（默认0.1）
   * @returns 异常值检测结果
   */
  async detectOutliersIsolation(data: number[], contamination = 0.1): Promise<OutlierResult> {
    // 简化的异常检测：使用基于距离的方法
    const mean = data.reduce((a, b) => a + b, 0) / data.length;
    const distances = data.map((val) => Math.abs(val - mean));
    const avgDistance = distances.reduce((a, b) => a + b, 0) / distances.length;
    const stdDistance = Math.sqrt(
      distances.reduce((sum, d) => sum + Math.pow(d - avgDistance, 2), 0) / distances.length,
    );

    const threshold = avgDistance + 2 * stdDistance;

    const outliers: number[] = [];
    const outlierIndices: number[] = [];
    const scores: number[] = [];

    for (let i = 0; i < data.length; i++) {
      if (distances[i] > threshold) {
        outliers.push(data[i]);
        outlierIndices.push(i);
        scores.push(distances[i] / avgDistance);
      }
    }

    return {
      indices: outlierIndices,
      values: outliers,
      scores,
      method: 'isolation',
    };
  }

  /**
   * 时间序列分解（趋势-季节性-残差）
   * @param data 时间序列数据
   * @param period 季节性周期
   * @returns 分解结果
   */
  async decomposeTimeSeries(data: number[], period: number): Promise<TimeSeriesDecomposition> {
    // 计算趋势（移动平均）
    const trend: number[] = [];
    const halfPeriod = Math.floor(period / 2);

    for (let i = 0; i < data.length; i++) {
      const start = Math.max(0, i - halfPeriod);
      const end = Math.min(data.length, i + halfPeriod + 1);
      const window = data.slice(start, end);
      const avg = window.reduce((a, b) => a + b, 0) / window.length;
      trend.push(avg);
    }

    // 计算去趋势序列
    const detrended = data.map((val, i) => val - trend[i]);

    // 计算季节性分量
    const seasonal: number[] = [];
    for (let i = 0; i < data.length; i++) {
      const seasonalIndices: number[] = [];
      for (let j = i; j < data.length; j += period) {
        seasonalIndices.push(j);
      }
      const avgSeasonal =
        seasonalIndices.reduce((sum, idx) => sum + detrended[idx], 0) / seasonalIndices.length;
      seasonal.push(avgSeasonal);
    }

    // 计算残差
    const residual = data.map((val, i) => val - trend[i] - seasonal[i]);

    return {
      trend,
      seasonal,
      residual,
    };
  }

  /**
   * 计算时间序列统计
   * @param data 时间序列数据
   * @param maxLag 最大滞后阶数
   * @returns 时间序列统计
   */
  async analyzeTimeSeries(data: number[], maxLag = 10): Promise<TimeSeriesStatistics> {
    const autocorrelation = this.calculateAutocorrelation(data, maxLag);
    const partialAutocorrelation = this.calculatePartialAutocorrelation(data, maxLag);

    // 检测趋势
    const n = data.length;
    const x = Array.from({ length: n }, (_, i) => i);
    const regression = await this.linearRegression(x, data);

    let trend: 'increasing' | 'decreasing' | 'stable';
    if (Math.abs(regression.slope) < regression.standardError) {
      trend = 'stable';
    } else {
      trend = regression.slope > 0 ? 'increasing' : 'decreasing';
    }

    const trendStrength = Math.abs(regression.rSquared);

    return {
      autocorrelation,
      partialAutocorrelation,
      trend,
      trendStrength,
    };
  }

  /**
   * 计算Pearson相关系数
   */
  private calculatePearson(x: number[], y: number[]): number {
    const n = x.length;
    const meanX = x.reduce((a, b) => a + b, 0) / n;
    const meanY = y.reduce((a, b) => a + b, 0) / n;

    let numerator = 0;
    let denomX = 0;
    let denomY = 0;

    for (let i = 0; i < n; i++) {
      const dx = x[i] - meanX;
      const dy = y[i] - meanY;
      numerator += dx * dy;
      denomX += dx * dx;
      denomY += dy * dy;
    }

    return numerator / Math.sqrt(denomX * denomY);
  }

  /**
   * 计算Spearman秩相关系数
   */
  private calculateSpearman(x: number[], y: number[]): number {
    const rankX = this.getRanks(x);
    const rankY = this.getRanks(y);
    return this.calculatePearson(rankX, rankY);
  }

  /**
   * 获取数据的秩
   */
  private getRanks(data: number[]): number[] {
    const sorted = data
      .map((val, idx) => ({ val, idx }))
      .sort((a, b) => a.val - b.val);

    const ranks = new Array(data.length);
    for (let i = 0; i < sorted.length; i++) {
      ranks[sorted[i].idx] = i + 1;
    }

    // 处理并列情况
    for (let i = 0; i < sorted.length; ) {
      let j = i;
      while (j < sorted.length && sorted[j].val === sorted[i].val) {
        j++;
      }
      if (j > i + 1) {
        const avgRank = (i + 1 + j) / 2;
        for (let k = i; k < j; k++) {
          ranks[sorted[k].idx] = avgRank;
        }
      }
      i = j;
    }

    return ranks;
  }

  /**
   * 计算相关性P值
   */
  private calculateCorrelationPValue(r: number, n: number): number {
    // 使用t检验
    const t = (r * Math.sqrt(n - 2)) / Math.sqrt(1 - r * r);
    // 简化的P值计算
    return 2 * (1 - this.normalCDF(Math.abs(t)));
  }

  /**
   * 标准正态分布累积分布函数
   */
  private normalCDF(x: number): number {
    const a1 = 0.254829592;
    const a2 = -0.284496736;
    const a3 = 1.421413741;
    const a4 = -1.453152027;
    const a5 = 1.061405429;
    const p = 0.3275911;

    const sign = x < 0 ? -1 : 1;
    x = Math.abs(x) / Math.sqrt(2);

    const t = 1.0 / (1.0 + p * x);
    const y =
      1.0 -
      (((((a5 * t + a4) * t) + a3) * t + a2) * t + a1) * t * Math.exp(-x * x);

    return 0.5 * (1.0 + sign * y);
  }

  /**
   * 获取相关性强度
   */
  private getCorrelationStrength(r: number): CorrelationResult['strength'] {
    if (r < 0.1) return 'none';
    if (r < 0.3) return 'weak';
    if (r < 0.5) return 'moderate';
    if (r < 0.7) return 'strong';
    return 'very strong';
  }

  /**
   * 获取相关性方向
   */
  private getCorrelationDirection(r: number): CorrelationResult['direction'] {
    if (Math.abs(r) < 0.1) return 'none';
    return r > 0 ? 'positive' : 'negative';
  }

  /**
   * 计算百分位数
   */
  private calculatePercentile(sortedData: number[], percentile: number): number {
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
   * 计算自相关系数
   */
  private calculateAutocorrelation(data: number[], maxLag: number): number[] {
    const n = data.length;
    const mean = data.reduce((a, b) => a + b, 0) / n;
    const variance = data.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / n;

    const autocorr: number[] = [];
    for (let lag = 0; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i < n - lag; i++) {
        sum += (data[i] - mean) * (data[i + lag] - mean);
      }
      autocorr.push(sum / ((n - lag) * variance));
    }

    return autocorr;
  }

  /**
   * 计算偏自相关系数（使用Durbin-Levinson算法）
   */
  private calculatePartialAutocorrelation(data: number[], maxLag: number): number[] {
    const pacf: number[] = [1];
    const autocorr = this.calculateAutocorrelation(data, maxLag);

    for (let k = 1; k <= maxLag; k++) {
      let coeff = autocorr[k];
      for (let j = 1; j < k; j++) {
        coeff -= pacf[j] * autocorr[k - j];
      }
      pacf.push(coeff);
    }

    return pacf;
  }
}
