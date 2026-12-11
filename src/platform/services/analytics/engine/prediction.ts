/**
 * Predictive Analysis Engine
 *
 * 实现预测分析功能，包括趋势预测、季节性分析、异常预测、预测模型等
 *
 * @module platform/services/analytics/engine/prediction
 */

/**
 * 预测模型类型
 */
export type ModelType = 'linear' | 'polynomial' | 'exponential' | 'moving-average' | 'arima';

/**
 * 预测配置接口
 */
export interface PredictionConfig {
  /** 模型类型 */
  model: ModelType;
  /** 预测步数 */
  steps: number;
  /** 置信水平 */
  confidenceLevel?: number;
  /** 模型参数 */
  params?: Record<string, unknown>;
}

/**
 * 预测结果接口
 */
export interface PredictionResult {
  /** 预测值 */
  values: number[];
  /** 置信区间下限 */
  lowerBound?: number[];
  /** 置信区间上限 */
  upperBound?: number[];
  /** 预测误差 */
  error?: number;
  /** 模型参数 */
  modelParams: Record<string, unknown>;
}

/**
 * 趋势分析结果接口
 */
export interface TrendAnalysisResult {
  /** 趋势类型 */
  trend: 'linear' | 'exponential' | 'logarithmic' | 'none';
  /** 趋势强度 */
  strength: number;
  /** 趋势方程 */
  equation: string;
  /** 趋势值 */
  values: number[];
  /** 去趋势序列 */
  detrended: number[];
}

/**
 * 季节性分析结果接口
 */
export interface SeasonalityResult {
  /** 是否存在季节性 */
  hasSeasonality: boolean;
  /** 季节性周期 */
  period: number;
  /** 季节性强度 */
  strength: number;
  /** 季节性模式 */
  pattern: number[];
}

/**
 * 异常预测结果接口
 */
export interface AnomalyPredictionResult {
  /** 异常索引 */
  indices: number[];
  /** 异常值 */
  values: number[];
  /** 异常分数 */
  scores: number[];
  /** 预测的正常值 */
  predicted?: number[];
}

/**
 * 时间序列预测接口
 */
export interface TimeSeriesPrediction {
  /** 历史数据 */
  history: number[];
  /** 预测数据 */
  forecast: number[];
  /** 预测区间 */
  intervals?: { lower: number[]; upper: number[] };
  /** 模型类型 */
  model: ModelType;
  /** 预测精度指标 */
  metrics: {
    mae: number;
    rmse: number;
    mape: number;
  };
}

/**
 * 预测分析引擎
 */
export class PredictionEngine {
  /**
   * 预测时间序列
   * @param data 历史数据
   * @param config 预测配置
   * @returns 预测结果
   */
  async predict(data: number[], config: PredictionConfig): Promise<PredictionResult> {
    switch (config.model) {
      case 'linear':
        return this.linearPredict(data, config);
      case 'polynomial':
        return this.polynomialPredict(data, config);
      case 'exponential':
        return this.exponentialPredict(data, config);
      case 'moving-average':
        return this.movingAveragePredict(data, config);
      case 'arima':
        return this.arimaPredict(data, config);
      default:
        throw new Error(`Unsupported model type: ${config.model}`);
    }
  }

  /**
   * 分析趋势
   * @param data 时间序列数据
   * @returns 趋势分析结果
   */
  async analyzeTrend(data: number[]): Promise<TrendAnalysisResult> {
    const n = data.length;
    const x = Array.from({ length: n }, (_, i) => i);

    // 尝试线性趋势
    const linearFit = this.fitLinear(x, data);
    const linearError = this.calculateRMSE(
      data,
      x.map((xi) => linearFit.intercept + linearFit.slope * xi),
    );

    // 尝试指数趋势
    const logData = data.map((v) => (v > 0 ? Math.log(v) : 0));
    const expFit = this.fitLinear(x, logData);
    const expPredictions = x.map((xi) => Math.exp(expFit.intercept + expFit.slope * xi));
    const expError = this.calculateRMSE(data, expPredictions);

    // 判断最佳趋势类型
    let trend: TrendAnalysisResult['trend'];
    let strength: number;
    let equation: string;
    let values: number[];

    if (linearError < expError && linearError < this.calculateStdDev(data) * 0.5) {
      trend = 'linear';
      strength = 1 - linearError / this.calculateStdDev(data);
      equation = `y = ${linearFit.slope.toFixed(4)}x + ${linearFit.intercept.toFixed(4)}`;
      values = x.map((xi) => linearFit.intercept + linearFit.slope * xi);
    } else if (expError < linearError && expError < this.calculateStdDev(data) * 0.5) {
      trend = 'exponential';
      strength = 1 - expError / this.calculateStdDev(data);
      equation = `y = ${Math.exp(expFit.intercept).toFixed(4)} * e^(${expFit.slope.toFixed(4)}x)`;
      values = expPredictions;
    } else {
      trend = 'none';
      strength = 0;
      equation = 'y ≈ constant';
      values = new Array(n).fill(data.reduce((a, b) => a + b, 0) / n);
    }

    const detrended = data.map((val, i) => val - values[i]);

    return {
      trend,
      strength: Math.max(0, Math.min(1, strength)),
      equation,
      values,
      detrended,
    };
  }

  /**
   * 分析季节性
   * @param data 时间序列数据
   * @param maxPeriod 最大周期
   * @returns 季节性分析结果
   */
  async analyzeSeasonality(data: number[], maxPeriod = Math.min(100, Math.floor(data.length / 2))): Promise<SeasonalityResult> {
    // 使用自相关检测季节性
    const autocorr = this.calculateAutocorrelation(data, maxPeriod);

    // 找到第一个显著的峰值
    let bestPeriod = 0;
    let bestStrength = 0;

    for (let lag = 1; lag < autocorr.length; lag++) {
      if (autocorr[lag] > bestStrength) {
        bestStrength = autocorr[lag];
        bestPeriod = lag;
      }
    }

    const hasSeasonality = bestStrength > 0.3 && bestPeriod > 1;

    // 提取季节性模式
    let pattern: number[] = [];
    if (hasSeasonality) {
      for (let i = 0; i < bestPeriod; i++) {
        const seasonalValues: number[] = [];
        for (let j = i; j < data.length; j += bestPeriod) {
          seasonalValues.push(data[j]);
        }
        pattern.push(
          seasonalValues.reduce((a, b) => a + b, 0) / seasonalValues.length,
        );
      }
    }

    return {
      hasSeasonality,
      period: bestPeriod,
      strength: bestStrength,
      pattern,
    };
  }

  /**
   * 预测异常
   * @param data 时间序列数据
   * @param steps 预测步数
   * @param threshold 异常阈值（标准差倍数）
   * @returns 异常预测结果
   */
  async predictAnomalies(data: number[], steps = 10, threshold = 2): Promise<AnomalyPredictionResult> {
    // 使用移动平均预测
    const windowSize = Math.min(20, Math.floor(data.length / 4));
    const predictions: number[] = [];
    let history = [...data];

    for (let i = 0; i < steps; i++) {
      const window = history.slice(-windowSize);
      const avg = window.reduce((a, b) => a + b, 0) / window.length;
      predictions.push(avg);
      history.push(avg);
    }

    // 计算预测的置信区间
    const residuals = data.map((val, i) => {
      if (i < windowSize) return 0;
      const window = data.slice(i - windowSize, i);
      const avg = window.reduce((a, b) => a + b, 0) / window.length;
      return val - avg;
    });

    const stdDev = Math.sqrt(
      residuals.reduce((sum, r) => sum + r * r, 0) / residuals.length,
    );

    // 检测异常
    const anomalies: number[] = [];
    const anomalyIndices: number[] = [];
    const anomalyScores: number[] = [];

    for (let i = 0; i < steps; i++) {
      const lower = predictions[i] - threshold * stdDev;
      const upper = predictions[i] + threshold * stdDev;

      if (predictions[i] < lower || predictions[i] > upper) {
        anomalies.push(predictions[i]);
        anomalyIndices.push(data.length + i);
        anomalyScores.push(Math.abs((predictions[i] - data[data.length - 1]) / stdDev));
      }
    }

    return {
      indices: anomalyIndices,
      values: anomalies,
      scores: anomalyScores,
      predicted: predictions,
    };
  }

  /**
   * 创建时间序列预测
   * @param data 历史数据
   * @param config 预测配置
   * @returns 时间序列预测结果
   */
  async timeSeriesForecast(data: number[], config: PredictionConfig): Promise<TimeSeriesPrediction> {
    const result = await this.predict(data, config);

    // 计算预测精度指标（使用回测）
    const trainSize = Math.floor(data.length * 0.8);
    const trainData = data.slice(0, trainSize);
    const testData = data.slice(trainSize);

    const backtest = await this.predict(trainData, { ...config, steps: testData.length });
    const mae = this.calculateMAE(testData, backtest.values);
    const rmse = this.calculateRMSE(testData, backtest.values);
    const mape = this.calculateMAPE(testData, backtest.values);

    return {
      history: data,
      forecast: result.values,
      intervals:
        result.lowerBound && result.upperBound
          ? { lower: result.lowerBound, upper: result.upperBound }
          : undefined,
      model: config.model,
      metrics: { mae, rmse, mape },
    };
  }

  /**
   * 线性预测
   */
  private linearPredict(data: number[], config: PredictionConfig): PredictionResult {
    const n = data.length;
    const x = Array.from({ length: n }, (_, i) => i);
    const fit = this.fitLinear(x, data);

    const predictions: number[] = [];
    for (let i = n; i < n + config.steps; i++) {
      predictions.push(fit.intercept + fit.slope * i);
    }

    // 计算置信区间
    const residuals = data.map((val, i) => val - (fit.intercept + fit.slope * i));
    const stdError = Math.sqrt(residuals.reduce((sum, r) => sum + r * r, 0) / (n - 2));

    const confidenceLevel = config.confidenceLevel ?? 0.95;
    const tValue = this.getTValue(confidenceLevel, n - 2);

    const lowerBound: number[] = [];
    const upperBound: number[] = [];

    for (let i = 0; i < predictions.length; i++) {
      const margin = tValue * stdError * Math.sqrt(1 + 1 / n + Math.pow(i + n - n / 2, 2) / n);
      lowerBound.push(predictions[i] - margin);
      upperBound.push(predictions[i] + margin);
    }

    return {
      values: predictions,
      lowerBound,
      upperBound,
      error: stdError,
      modelParams: { intercept: fit.intercept, slope: fit.slope },
    };
  }

  /**
   * 多项式预测
   */
  private polynomialPredict(data: number[], config: PredictionConfig): PredictionResult {
    const degree = (config.params?.degree as number) ?? 2;
    const n = data.length;
    const x = Array.from({ length: n }, (_, i) => i);

    const coeffs = this.fitPolynomial(x, data, degree);

    const predictions: number[] = [];
    for (let i = n; i < n + config.steps; i++) {
      let pred = 0;
      for (let j = 0; j < coeffs.length; j++) {
        pred += coeffs[j] * Math.pow(i, j);
      }
      predictions.push(pred);
    }

    return {
      values: predictions,
      modelParams: { coefficients: coeffs, degree },
    };
  }

  /**
   * 指数预测
   */
  private exponentialPredict(data: number[], config: PredictionConfig): PredictionResult {
    const n = data.length;
    const x = Array.from({ length: n }, (_, i) => i);

    // 转换为对数空间
    const logData = data.map((v) => (v > 0 ? Math.log(v) : 0));
    const fit = this.fitLinear(x, logData);

    const predictions: number[] = [];
    for (let i = n; i < n + config.steps; i++) {
      predictions.push(Math.exp(fit.intercept + fit.slope * i));
    }

    return {
      values: predictions,
      modelParams: { intercept: Math.exp(fit.intercept), growthRate: fit.slope },
    };
  }

  /**
   * 移动平均预测
   */
  private movingAveragePredict(data: number[], config: PredictionConfig): PredictionResult {
    const windowSize = (config.params?.windowSize as number) ?? Math.min(20, Math.floor(data.length / 4));
    const predictions: number[] = [];

    for (let i = 0; i < config.steps; i++) {
      const window = data.slice(-windowSize);
      const avg = window.reduce((a, b) => a + b, 0) / window.length;
      predictions.push(avg);
      data.push(avg);
    }

    return {
      values: predictions,
      modelParams: { windowSize },
    };
  }

  /**
   * ARIMA预测（简化版）
   */
  private arimaPredict(data: number[], config: PredictionConfig): PredictionResult {
    // 简化的ARIMA实现，使用差分+移动平均
    const d = (config.params?.d as number) ?? 1; // 差分阶数

    // 差分
    let diffData = [...data];
    for (let i = 0; i < d; i++) {
      diffData = diffData.slice(1).map((val, j) => val - diffData[j]);
    }

    // 移动平均预测
    const windowSize = Math.min(10, Math.floor(diffData.length / 4));
    const predictions: number[] = [];

    for (let i = 0; i < config.steps; i++) {
      const window = diffData.slice(-windowSize);
      const avg = window.reduce((a, b) => a + b, 0) / window.length;
      predictions.push(avg);
      diffData.push(avg);
    }

    // 反差分
    let result = predictions;
    for (let i = 0; i < d; i++) {
      result = result.map((val, j) => (j === 0 ? val + data[data.length - 1] : val + result[j - 1]));
    }

    return {
      values: result,
      modelParams: { d, windowSize },
    };
  }

  /**
   * 拟合线性回归
   */
  private fitLinear(x: number[], y: number[]): { intercept: number; slope: number } {
    const n = x.length;
    const sumX = x.reduce((a, b) => a + b, 0);
    const sumY = y.reduce((a, b) => a + b, 0);
    const sumXY = x.reduce((sum, xi, i) => sum + xi * y[i], 0);
    const sumX2 = x.reduce((sum, xi) => sum + xi * xi, 0);

    const slope = (n * sumXY - sumX * sumY) / (n * sumX2 - sumX * sumX);
    const intercept = (sumY - slope * sumX) / n;

    return { intercept, slope };
  }

  /**
   * 拟合多项式回归（使用最小二乘法）
   */
  private fitPolynomial(x: number[], y: number[], degree: number): number[] {
    const n = x.length;
    const X: number[][] = [];

    for (let i = 0; i < n; i++) {
      const row: number[] = [];
      for (let j = 0; j <= degree; j++) {
        row.push(Math.pow(x[i], j));
      }
      X.push(row);
    }

    // 解正规方程 X^T * X * coeffs = X^T * y
    const XT = this.transpose(X);
    const XTX = this.multiply(XT, X);
    const XTy = this.multiplyVector(XT, y);

    const coeffs = this.solveLinearSystem(XTX, XTy);
    return coeffs;
  }

  /**
   * 矩阵转置
   */
  private transpose(matrix: number[][]): number[][] {
    return matrix[0].map((_, i) => matrix.map((row) => row[i]));
  }

  /**
   * 矩阵乘法
   */
  private multiply(A: number[][], B: number[][]): number[][] {
    const result: number[][] = [];
    for (let i = 0; i < A.length; i++) {
      result[i] = [];
      for (let j = 0; j < B[0].length; j++) {
        let sum = 0;
        for (let k = 0; k < B.length; k++) {
          sum += A[i][k] * B[k][j];
        }
        result[i][j] = sum;
      }
    }
    return result;
  }

  /**
   * 矩阵向量乘法
   */
  private multiplyVector(matrix: number[][], vector: number[]): number[] {
    return matrix.map((row) => row.reduce((sum, val, i) => sum + val * vector[i], 0));
  }

  /**
   * 解线性方程组（使用高斯消元法）
   */
  private solveLinearSystem(A: number[][], b: number[]): number[] {
    const n = A.length;
    const augmented = A.map((row, i) => [...row, b[i]]);

    // 前向消元
    for (let i = 0; i < n; i++) {
      let maxRow = i;
      for (let k = i + 1; k < n; k++) {
        if (Math.abs(augmented[k][i]) > Math.abs(augmented[maxRow][i])) {
          maxRow = k;
        }
      }
      [augmented[i], augmented[maxRow]] = [augmented[maxRow], augmented[i]];

      for (let k = i + 1; k < n; k++) {
        const factor = augmented[k][i] / augmented[i][i];
        for (let j = i; j <= n; j++) {
          augmented[k][j] -= factor * augmented[i][j];
        }
      }
    }

    // 回代
    const x = new Array(n).fill(0);
    for (let i = n - 1; i >= 0; i--) {
      x[i] = augmented[i][n] / augmented[i][i];
      for (let k = i - 1; k >= 0; k--) {
        augmented[k][n] -= augmented[k][i] * x[i];
      }
    }

    return x;
  }

  /**
   * 计算自相关
   */
  private calculateAutocorrelation(data: number[], maxLag: number): number[] {
    const n = data.length;
    const mean = data.reduce((a, b) => a + b, 0) / n;
    const variance = data.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / n;

    const autocorr: number[] = [1];
    for (let lag = 1; lag <= maxLag; lag++) {
      let sum = 0;
      for (let i = 0; i < n - lag; i++) {
        sum += (data[i] - mean) * (data[i + lag] - mean);
      }
      autocorr.push(sum / ((n - lag) * variance));
    }

    return autocorr;
  }

  /**
   * 计算标准差
   */
  private calculateStdDev(data: number[]): number {
    const mean = data.reduce((a, b) => a + b, 0) / data.length;
    return Math.sqrt(data.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / data.length);
  }

  /**
   * 计算均方误差
   */
  private calculateRMSE(actual: number[], predicted: number[]): number {
    return Math.sqrt(
      actual.reduce((sum, val, i) => sum + Math.pow(val - predicted[i], 2), 0) / actual.length,
    );
  }

  /**
   * 计算平均绝对误差
   */
  private calculateMAE(actual: number[], predicted: number[]): number {
    return actual.reduce((sum, val, i) => sum + Math.abs(val - predicted[i]), 0) / actual.length;
  }

  /**
   * 计算平均绝对百分比误差
   */
  private calculateMAPE(actual: number[], predicted: number[]): number {
    return (
      actual.reduce((sum, val, i) => sum + Math.abs((val - predicted[i]) / val), 0) /
      actual.length *
      100
    );
  }

  /**
   * 获取t分布临界值（简化版）
   */
  private getTValue(confidenceLevel: number, df: number): number {
    // 简化的t值，实际应用中应该使用统计表
    if (confidenceLevel >= 0.99) return 2.576;
    if (confidenceLevel >= 0.95) return 1.96;
    if (confidenceLevel >= 0.90) return 1.645;
    return 1.28;
  }
}
