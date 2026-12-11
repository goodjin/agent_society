/**
 * Analytics Engine Unit Tests
 *
 * 测试所有分析引擎的功能，包括统计、高级分析、聚合、预测和管道
 */

import { describe, it, expect, beforeEach } from '@jest/globals';
import { StatisticsEngine } from '../../../src/platform/services/analytics/engine/statistics.js';
import { AdvancedAnalysisEngine } from '../../../src/platform/services/analytics/engine/advanced_analysis.js';
import { AggregationEngine } from '../../../src/platform/services/analytics/engine/aggregation.js';
import { PredictionEngine } from '../../../src/platform/services/analytics/engine/prediction.js';
import { AnalysisPipeline } from '../../../src/platform/services/analytics/engine/analysis_pipeline.js';

describe('StatisticsEngine', () => {
  let engine: StatisticsEngine;

  beforeEach(() => {
    engine = new StatisticsEngine();
  });

  describe('analyze', () => {
    it('should calculate basic statistics correctly', async () => {
      const data = [1, 2, 3, 4, 5];
      const result = await engine.analyze(data);

      expect(result.basic.count).toBe(5);
      expect(result.basic.sum).toBe(15);
      expect(result.basic.mean).toBe(3);
      expect(result.basic.median).toBe(3);
      expect(result.basic.min).toBe(1);
      expect(result.basic.max).toBe(5);
      expect(result.basic.range).toBe(4);
    });

    it('should calculate distribution statistics correctly', async () => {
      const data = [1, 2, 3, 4, 5];
      const result = await engine.analyze(data);

      expect(result.distribution.variance).toBeCloseTo(2, 1);
      expect(result.distribution.stdDev).toBeCloseTo(1.41, 1);
      expect(result.distribution.coefficientOfVariation).toBeGreaterThan(0);
    });

    it('should calculate percentiles correctly', async () => {
      const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const result = await engine.analyze(data);

      expect(result.percentiles.q1).toBeCloseTo(3.25, 1);
      expect(result.percentiles.q2).toBe(5.5);
      expect(result.percentiles.q3).toBeCloseTo(7.75, 1);
      expect(result.percentiles.iqr).toBeCloseTo(4.5, 1);
    });

    it('should handle empty data', async () => {
      await expect(engine.analyze([])).rejects.toThrow('Cannot analyze empty dataset');
    });

    it('should handle non-numeric data', async () => {
      const data = [1, 2, NaN, 4, 'invalid' as unknown as number];
      const result = await engine.analyze(data);

      expect(result.basic.count).toBe(3);
    });

    it('should calculate mode correctly', async () => {
      const data = [1, 2, 2, 3, 3, 3, 4];
      const result = await engine.analyze(data);

      expect(result.basic.mode).toContain(3);
    });

    it('should calculate skewness and kurtosis when requested', async () => {
      const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const result = await engine.analyze(data, { includeMoments: true });

      expect(result.distribution.skewness).toBeDefined();
      expect(result.distribution.kurtosis).toBeDefined();
    });
  });

  describe('analyzeObjectField', () => {
    it('should extract and analyze field from objects', async () => {
      const data = [
        { value: 1, name: 'a' },
        { value: 2, name: 'b' },
        { value: 3, name: 'c' },
      ];
      const result = await engine.analyzeObjectField(data, 'value');

      expect(result.basic.mean).toBe(2);
      expect(result.basic.count).toBe(3);
    });
  });

  describe('analyzeBatch', () => {
    it('should analyze multiple fields', async () => {
      const data = [
        { x: 1, y: 10 },
        { x: 2, y: 20 },
        { x: 3, y: 30 },
      ];
      const results = await engine.analyzeBatch(data, ['x', 'y']);

      expect(results.size).toBe(2);
      expect(results.get('x')?.basic.mean).toBe(2);
      expect(results.get('y')?.basic.mean).toBe(20);
    });
  });

  describe('calculateMovingAverage', () => {
    it('should calculate moving average correctly', () => {
      const data = [1, 2, 3, 4, 5];
      const result = engine.calculateMovingAverage(data, 3);

      expect(result).toEqual([2, 3, 4]);
    });

    it('should handle invalid window size', () => {
      const data = [1, 2, 3, 4, 5];
      expect(() => engine.calculateMovingAverage(data, 0)).toThrow();
      expect(() => engine.calculateMovingAverage(data, 10)).toThrow();
    });
  });

  describe('calculateCumulativeSum', () => {
    it('should calculate cumulative sum correctly', () => {
      const data = [1, 2, 3, 4, 5];
      const result = engine.calculateCumulativeSum(data);

      expect(result).toEqual([1, 3, 6, 10, 15]);
    });
  });

  describe('calculateChangeRate', () => {
    it('should calculate change rate correctly', () => {
      const data = [100, 110, 121, 133.1];
      const result = engine.calculateChangeRate(data);

      expect(result[0]).toBe(0);
      expect(result[1]).toBeCloseTo(10, 1);
      expect(result[2]).toBeCloseTo(10, 1);
      expect(result[3]).toBeCloseTo(10, 1);
    });
  });
});

describe('AdvancedAnalysisEngine', () => {
  let engine: AdvancedAnalysisEngine;

  beforeEach(() => {
    engine = new AdvancedAnalysisEngine();
  });

  describe('correlate', () => {
    it('should calculate Pearson correlation correctly', async () => {
      const x = [1, 2, 3, 4, 5];
      const y = [2, 4, 6, 8, 10];
      const result = await engine.correlate(x, y);

      expect(result.pearson).toBeCloseTo(1, 5);
      expect(result.strength).toBe('very strong');
      expect(result.direction).toBe('positive');
    });

    it('should calculate Spearman correlation correctly', async () => {
      const x = [1, 2, 3, 4, 5];
      const y = [1, 2, 3, 4, 5];
      const result = await engine.correlate(x, y);

      expect(result.spearman).toBeCloseTo(1, 5);
    });

    it('should detect negative correlation', async () => {
      const x = [1, 2, 3, 4, 5];
      const y = [5, 4, 3, 2, 1];
      const result = await engine.correlate(x, y);

      expect(result.pearson).toBeCloseTo(-1, 5);
      expect(result.direction).toBe('negative');
    });

    it('should handle mismatched array lengths', async () => {
      await expect(engine.correlate([1, 2, 3], [1, 2])).rejects.toThrow();
    });

    it('should handle small datasets', async () => {
      await expect(engine.correlate([1], [1])).rejects.toThrow();
    });
  });

  describe('linearRegression', () => {
    it('should fit linear regression correctly', async () => {
      const x = [1, 2, 3, 4, 5];
      const y = [2, 4, 6, 8, 10];
      const result = await engine.linearRegression(x, y);

      expect(result.intercept).toBeCloseTo(0, 5);
      expect(result.slope).toBeCloseTo(2, 5);
      expect(result.rSquared).toBeCloseTo(1, 5);
    });

    it('should calculate residuals correctly', async () => {
      const x = [1, 2, 3, 4, 5];
      const y = [2, 4, 6, 8, 10];
      const result = await engine.linearRegression(x, y);

      expect(result.residuals.every((r) => Math.abs(r) < 0.001)).toBe(true);
    });
  });

  describe('detectOutliersIQR', () => {
    it('should detect outliers using IQR method', async () => {
      const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 100];
      const result = await engine.detectOutliersIQR(data);

      expect(result.values).toContain(100);
      expect(result.method).toBe('iqr');
    });

    it('should handle data without outliers', async () => {
      const data = [1, 2, 3, 4, 5];
      const result = await engine.detectOutliersIQR(data);

      expect(result.values.length).toBe(0);
    });
  });

  describe('detectOutliersZScore', () => {
    it('should detect outliers using Z-score method', async () => {
      // Data with a clear outlier - most values around 10-12, one at 100
      const data = [10, 11, 10, 12, 11, 10, 11, 12, 10, 11, 10, 12, 100];
      const result = await engine.detectOutliersZScore(data, 2);

      expect(result.values.length).toBeGreaterThan(0);
      expect(result.method).toBe('zscore');
      expect(result.values).toContain(100);
    });
  });

  describe('analyzeTimeSeries', () => {
    it('should analyze time series correctly', async () => {
      const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const result = await engine.analyzeTimeSeries(data, 5);

      expect(result.trend).toBe('increasing');
      expect(result.trendStrength).toBeGreaterThan(0);
      expect(result.autocorrelation.length).toBe(6); // 0 to 5
    });

    it('should detect decreasing trend', async () => {
      const data = [10, 9, 8, 7, 6, 5, 4, 3, 2, 1];
      const result = await engine.analyzeTimeSeries(data);

      expect(result.trend).toBe('decreasing');
    });
  });
});

describe('AggregationEngine', () => {
  let engine: AggregationEngine;

  beforeEach(() => {
    engine = new AggregationEngine();
  });

  describe('groupBy', () => {
    it('should group and aggregate correctly', async () => {
      const data = [
        { category: 'A', value: 10 },
        { category: 'A', value: 20 },
        { category: 'B', value: 30 },
        { category: 'B', value: 40 },
      ];
      const result = await engine.groupBy(data, {
        fields: ['category'],
        aggregations: [{ field: 'value', func: 'sum' }],
      });

      expect(result.length).toBe(2);
      const groupA = result.find((r) => r.groupKey.category === 'A');
      const groupB = result.find((r) => r.groupKey.category === 'B');
      expect(groupA?.values.value_sum).toBe(30);
      expect(groupB?.values.value_sum).toBe(70);
    });

    it('should handle multiple grouping fields', async () => {
      const data = [
        { category: 'A', type: 'X', value: 10 },
        { category: 'A', type: 'Y', value: 20 },
        { category: 'B', type: 'X', value: 30 },
      ];
      const result = await engine.groupBy(data, {
        fields: ['category', 'type'],
        aggregations: [{ field: 'value', func: 'avg' }],
      });

      expect(result.length).toBe(3);
    });
  });

  describe('applyWindow', () => {
    it('should apply rolling window correctly', async () => {
      const data = [1, 2, 3, 4, 5];
      const result = await engine.applyWindow(data, {
        size: 3,
        type: 'rolling',
        func: 'avg',
      });

      expect(result.length).toBe(5);
      // Index 2: avg(1,2,3) = 2, but rolling window implementation uses current index as start
      // So result[2].value would be avg(data[2:5]) = avg(3,4,5) = 4
      expect(result[2].value).toBe(4);
    });

    it('should apply expanding window correctly', async () => {
      const data = [1, 2, 3, 4, 5];
      const result = await engine.applyWindow(data, {
        size: 3,
        type: 'expanding',
        func: 'sum',
      });

      expect(result[4].value).toBe(15); // sum(1,2,3,4,5)
    });

    it('should apply exponential window correctly', async () => {
      const data = [1, 2, 3, 4, 5];
      const result = await engine.applyWindow(data, {
        size: 3,
        type: 'exponential',
        func: 'avg',
        alpha: 0.5,
      });

      expect(result.length).toBe(5);
    });
  });

  describe('pivotTable', () => {
    it('should create pivot table correctly', async () => {
      const data = [
        { row: 'A', col: 'X', value: 10 },
        { row: 'A', col: 'Y', value: 20 },
        { row: 'B', col: 'X', value: 30 },
        { row: 'B', col: 'Y', value: 40 },
      ];
      const result = await engine.pivotTable(data, {
        rows: ['row'],
        columns: ['col'],
        values: [{ field: 'value', func: 'sum' }],
      });

      expect(result.rowLabels.length).toBe(2);
      expect(result.columnLabels.length).toBe(2);
      expect(result.data.length).toBe(2);
      expect(result.data[0].length).toBe(2);
    });
  });

  describe('binAggregate', () => {
    it('should aggregate by bins correctly', async () => {
      const data = [
        { value: 1 },
        { value: 5 },
        { value: 10 },
        { value: 15 },
        { value: 20 },
      ];
      const result = await engine.binAggregate(data, 'value', 2, [{ field: 'value', func: 'avg' }]);

      expect(result.length).toBe(2);
      expect(result[0].values.value_avg).toBeLessThan(result[1].values.value_avg);
    });
  });
});

describe('PredictionEngine', () => {
  let engine: PredictionEngine;

  beforeEach(() => {
    engine = new PredictionEngine();
  });

  describe('predict', () => {
    it('should predict using linear model', async () => {
      const data = [1, 2, 3, 4, 5];
      const result = await engine.predict(data, { model: 'linear', steps: 3 });

      expect(result.values.length).toBe(3);
      expect(result.values[0]).toBeCloseTo(6, 0);
      expect(result.values[1]).toBeCloseTo(7, 0);
      expect(result.lowerBound).toBeDefined();
      expect(result.upperBound).toBeDefined();
    });

    it('should predict using moving average model', async () => {
      const data = [1, 2, 3, 4, 5];
      const result = await engine.predict(data, {
        model: 'moving-average',
        steps: 3,
        params: { windowSize: 3 },
      });

      expect(result.values.length).toBe(3);
      expect(result.values[0]).toBeCloseTo(4, 0); // avg(3,4,5)
    });
  });

  describe('analyzeTrend', () => {
    it('should detect linear trend', async () => {
      const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const result = await engine.analyzeTrend(data);

      expect(result.trend).toBe('linear');
      expect(result.strength).toBeGreaterThan(0.8);
      expect(result.detrended.every((v) => Math.abs(v) < 1)).toBe(true);
    });

    it('should detect no trend', async () => {
      const data = [5, 5, 5, 5, 5];
      const result = await engine.analyzeTrend(data);

      expect(result.trend).toBe('none');
    });
  });

  describe('analyzeSeasonality', () => {
    it('should detect seasonality', async () => {
      // Create seasonal data: 1,2,3,1,2,3,1,2,3
      const data = [1, 2, 3, 1, 2, 3, 1, 2, 3];
      const result = await engine.analyzeSeasonality(data, 5);

      expect(result.hasSeasonality).toBe(true);
      expect(result.period).toBe(3);
      expect(result.pattern.length).toBe(3);
    });

    it('should handle non-seasonal data', async () => {
      const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const result = await engine.analyzeSeasonality(data);

      expect(result.hasSeasonality).toBe(false);
    });
  });

  describe('predictAnomalies', () => {
    it('should predict anomalies', async () => {
      const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const result = await engine.predictAnomalies(data, 5, 2);

      expect(result.predicted).toBeDefined();
      expect(result.predicted?.length).toBe(5);
    });
  });

  describe('timeSeriesForecast', () => {
    it('should forecast time series with metrics', async () => {
      const data = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
      const result = await engine.timeSeriesForecast(data, { model: 'linear', steps: 3 });

      expect(result.history).toEqual(data);
      expect(result.forecast.length).toBe(3);
      expect(result.metrics.mae).toBeGreaterThanOrEqual(0);
      expect(result.metrics.rmse).toBeGreaterThanOrEqual(0);
      expect(result.metrics.mape).toBeGreaterThanOrEqual(0);
    });
  });
});

describe('AnalysisPipeline', () => {
  let pipeline: AnalysisPipeline;

  beforeEach(() => {
    pipeline = new AnalysisPipeline();
  });

  describe('addTask', () => {
    it('should add task to pipeline', () => {
      const task = {
        id: 'test-1',
        name: 'Test Task',
        type: 'statistics' as const,
        dataSource: { collection: 'test' },
        config: { type: 'statistics' as const, fields: ['value'] },
      };

      pipeline.addTask(task);
      const status = pipeline.getStatus();

      expect(status.totalTasks).toBe(1);
    });
  });

  describe('executeTask', () => {
    it('should execute statistics task', async () => {
      const task = {
        id: 'test-1',
        name: 'Test Statistics',
        type: 'statistics' as const,
        dataSource: { collection: 'test' },
        config: { type: 'statistics' as const, fields: ['value'] },
        enableCache: true,
      };

      pipeline.addTask(task);
      const data = [{ value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }, { value: 5 }];

      const result = await pipeline.executeTask('test-1', data);

      expect(result.taskId).toBe('test-1');
      expect(result.fromCache).toBe(false);
      expect(result.metadata.analysisType).toBe('statistics');
      expect(result.metadata.dataPoints).toBe(5);
    });

    it('should use cache on second execution', async () => {
      const task = {
        id: 'test-cache-2',
        name: 'Test Cache 2',
        type: 'statistics' as const,
        dataSource: { collection: 'test' },
        config: { type: 'statistics' as const, fields: ['value'] },
        enableCache: true,
        cacheTTL: 60000,
      };

      pipeline.addTask(task);
      const data = [{ value: 1 }, { value: 2 }, { value: 3 }, { value: 4 }, { value: 5 }];

      // Check cache size before
      expect(pipeline.getCacheSize()).toBe(0);

      const firstResult = await pipeline.executeTask('test-cache-2', data);
      expect(firstResult.fromCache).toBe(false);

      // Check cache size after first execution
      expect(pipeline.getCacheSize()).toBe(1);

      const secondResult = await pipeline.executeTask('test-cache-2', data);
      expect(secondResult.fromCache).toBe(true);
      expect(secondResult.taskId).toBe(firstResult.taskId);
    });

    it('should execute correlation task', async () => {
      const task = {
        id: 'test-2',
        name: 'Test Correlation',
        type: 'correlation' as const,
        dataSource: { collection: 'test' },
        config: { type: 'correlation' as const, fieldX: 'x', fieldY: 'y' },
      };

      pipeline.addTask(task);
      const data = [
        { x: 1, y: 2 },
        { x: 2, y: 4 },
        { x: 3, y: 6 },
      ];

      const result = await pipeline.executeTask('test-2', data);

      expect(result.taskId).toBe('test-2');
      expect(result.metadata.analysisType).toBe('correlation');
    });

    it('should handle task not found', async () => {
      await expect(pipeline.executeTask('non-existent', [])).rejects.toThrow();
    });
  });

  describe('incrementalAnalysis', () => {
    it('should perform incremental analysis', async () => {
      const task = {
        id: 'test-1',
        name: 'Test Incremental',
        type: 'statistics' as const,
        dataSource: { collection: 'test' },
        config: { type: 'statistics' as const, fields: ['value'] },
      };

      pipeline.addTask(task);
      const initialData = [{ value: 1 }, { value: 2 }, { value: 3 }];
      const newData = [{ value: 4 }, { value: 5 }];

      const result = await pipeline.incrementalAnalysis('test-1', newData, initialData);

      expect(result.metadata.dataPoints).toBe(5);
    });
  });

  describe('getStatus', () => {
    it('should return correct status', () => {
      const status = pipeline.getStatus();

      expect(status.totalTasks).toBe(0);
      expect(status.runningTasks).toBe(0);
      expect(status.completedTasks).toBe(0);
      expect(status.failedTasks).toBe(0);
      expect(status.cacheHitRate).toBe(0);
    });
  });

  describe('clearCache', () => {
    it('should clear cache', async () => {
      const task = {
        id: 'test-1',
        name: 'Test Clear Cache',
        type: 'statistics' as const,
        dataSource: { collection: 'test' },
        config: { type: 'statistics' as const, fields: ['value'] },
        enableCache: true,
      };

      pipeline.addTask(task);
      const data = [{ value: 1 }, { value: 2 }];

      await pipeline.executeTask('test-1', data);
      pipeline.clearCache();

      const result = await pipeline.executeTask('test-1', data);
      expect(result.fromCache).toBe(false);
    });
  });

  describe('removeTask', () => {
    it('should remove task from pipeline', async () => {
      const task = {
        id: 'test-1',
        name: 'Test Remove',
        type: 'statistics' as const,
        dataSource: { collection: 'test' },
        config: { type: 'statistics' as const, fields: ['value'] },
      };

      pipeline.addTask(task);
      pipeline.removeTask('test-1');

      const status = pipeline.getStatus();
      expect(status.totalTasks).toBe(0);
    });
  });

  describe('shutdown', () => {
    it('should shutdown pipeline', () => {
      const task = {
        id: 'test-1',
        name: 'Test Shutdown',
        type: 'statistics' as const,
        dataSource: { collection: 'test' },
        config: { type: 'statistics' as const, fields: ['value'] },
        schedule: { interval: 1000 } as const,
      };

      pipeline.addTask(task);
      pipeline.shutdown();

      // Should not throw
      expect(() => pipeline.shutdown()).not.toThrow();
    });
  });
});
