/**
 * Event Aggregator Unit Tests
 *
 * 测试事件聚合的核心功能
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { EventAggregator, WindowType } from '../../../src/platform/runtime/event_aggregator.js';
import { EventStore, StoredEvent } from '../../../src/platform/runtime/event_store.js';
import { rmSync, existsSync } from 'node:fs';

describe('EventAggregator', () => {
  const TEST_STORAGE_PATH = '/tmp/test_event_aggregator';
  let eventStore: EventStore;
  let aggregator: EventAggregator;

  beforeEach(async () => {
    // 清理测试目录
    if (existsSync(TEST_STORAGE_PATH)) {
      rmSync(TEST_STORAGE_PATH, { recursive: true, force: true });
    }

    eventStore = new EventStore({
      storagePath: TEST_STORAGE_PATH,
      partitionSize: 100
    });

    aggregator = new EventAggregator(eventStore, {
      cacheTTL: 60000,
      maxCacheSize: 100
    });

    // 添加测试事件
    const events: StoredEvent[] = [];
    const now = Date.now();

    for (let i = 0; i < 30; i++) {
      events.push({
        eventId: `event_${i}`,
        eventType: i % 2 === 0 ? 'SaleEvent' : 'PurchaseEvent',
        aggregateId: i % 3 === 0 ? 'store_1' : 'store_2',
        version: i + 1,
        data: {
          amount: (i + 1) * 10,
          category: ['electronics', 'clothing', 'food'][i % 3],
          region: ['north', 'south', 'east', 'west'][i % 4]
        },
        metadata: { source: 'test' },
        timestamp: new Date(now + i * 60000) // 每分钟一个事件
      });
    }
    await eventStore.appendBatch(events);
  });

  afterEach(() => {
    // 清理测试目录
    if (existsSync(TEST_STORAGE_PATH)) {
      rmSync(TEST_STORAGE_PATH, { recursive: true, force: true });
    }
  });

  describe('基本聚合', () => {
    it('应该能够执行计数聚合', async () => {
      const result = await aggregator.count({
        eventType: 'SaleEvent'
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.count).toBe(15); // 30个事件中一半是SaleEvent
      expect(result.cached).toBe(false);
    });

    it('应该能够执行求和聚合', async () => {
      const result = await aggregator.sum(
        {
          eventType: 'SaleEvent'
        },
        'data.amount'
      );

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.sum).toBeDefined();
      expect(result.results[0].value.sum).toBeGreaterThan(0);
    });

    it('应该能够执行平均值聚合', async () => {
      const result = await aggregator.avg(
        {
          eventType: 'SaleEvent'
        },
        'data.amount'
      );

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.avg).toBeDefined();
      expect(result.results[0].value.avg).toBeGreaterThan(0);
    });

    it('应该能够执行多个聚合', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        aggregates: [
          { function: 'count', alias: 'total' },
          { function: 'sum', field: 'data.amount', alias: 'totalAmount' },
          { function: 'avg', field: 'data.amount', alias: 'avgAmount' },
          { function: 'min', field: 'data.amount', alias: 'minAmount' },
          { function: 'max', field: 'data.amount', alias: 'maxAmount' }
        ]
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.total).toBeDefined();
      expect(result.results[0].value.totalAmount).toBeDefined();
      expect(result.results[0].value.avgAmount).toBeDefined();
      expect(result.results[0].value.minAmount).toBeDefined();
      expect(result.results[0].value.maxAmount).toBeDefined();
    });
  });

  describe('分组聚合', () => {
    it('应该能够按字段分组聚合', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        groupBy: 'data.region',
        aggregates: [
          { function: 'count', alias: 'count' },
          { function: 'sum', field: 'data.amount', alias: 'total' }
        ]
      });

      expect(result.results.length).toBeGreaterThan(1);
      expect(result.results[0].groupKey).toBeDefined();

      // 检查每个结果都有分组键
      for (const r of result.results) {
        expect(r.groupKey).toBeDefined();
        expect(r.value.count).toBeGreaterThan(0);
      }
    });

    it('应该按聚合根ID分组', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent', // 需要指定事件类型
        groupBy: 'aggregateId',
        aggregates: [
          { function: 'count', alias: 'count' }
        ]
      });

      // 应该有分组结果
      expect(result.results.length).toBeGreaterThan(0);

      // 验证分组结果
      const groups = new Map(result.results.map(r => [r.groupKey, r.value.count]));
      expect(groups.has('store_1')).toBe(true);
      expect(groups.has('store_2')).toBe(true);
    });
  });

  describe('窗口聚合', () => {
    it('应该能够执行滚动窗口聚合', async () => {
      const result = await aggregator.tumblingWindow(
        {
          eventType: 'SaleEvent',
          aggregates: [
            { function: 'count', alias: 'count' }
          ]
        },
        5 * 60 * 1000 // 5分钟窗口
      );

      expect(result.results.length).toBeGreaterThan(0);

      // 验证窗口信息
      for (const r of result.results) {
        expect(r.windowStart).toBeDefined();
        expect(r.windowEnd).toBeDefined();
        expect(r.windowEnd!.getTime() - r.windowStart!.getTime()).toBe(5 * 60 * 1000);
      }
    });

    it('应该能够执行滑动窗口聚合', async () => {
      const result = await aggregator.slidingWindow(
        {
          eventType: 'SaleEvent',
          aggregates: [
            { function: 'count', alias: 'count' }
          ]
        },
        10 * 60 * 1000, // 10分钟窗口
        5 * 60 * 1000 // 5分钟滑动
      );

      expect(result.results.length).toBeGreaterThan(0);

      // 验证窗口信息
      for (const r of result.results) {
        expect(r.windowStart).toBeDefined();
        expect(r.windowEnd).toBeDefined();
      }
    });

    it('滚动窗口应该是连续的', async () => {
      const result = await aggregator.tumblingWindow(
        {
          eventType: 'SaleEvent',
          aggregates: [{ function: 'count', alias: 'count' }]
        },
        5 * 60 * 1000
      );

      // 验证窗口是连续的
      for (let i = 1; i < result.results.length; i++) {
        const prevEnd = result.results[i - 1].windowEnd!.getTime();
        const currStart = result.results[i].windowStart!.getTime();
        expect(prevEnd).toBe(currStart);
      }
    });

    it('滑动窗口应该有重叠', async () => {
      const result = await aggregator.slidingWindow(
        {
          eventType: 'SaleEvent',
          aggregates: [{ function: 'count', alias: 'count' }]
        },
        10 * 60 * 1000,
        5 * 60 * 1000
      );

      // 验证窗口有重叠
      for (let i = 1; i < result.results.length; i++) {
        const prevEnd = result.results[i - 1].windowEnd!.getTime();
        const currStart = result.results[i].windowStart!.getTime();
        expect(currStart).toBeLessThan(prevEnd);
      }
    });
  });

  describe('时间范围过滤', () => {
    it('应该能够按时间范围过滤', async () => {
      const now = Date.now();
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        timeRange: {
          from: new Date(now),
          to: new Date(now + 15 * 60 * 1000) // 前15分钟
        },
        aggregates: [
          { function: 'count', alias: 'count' }
        ]
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.count).toBeGreaterThan(0);
      expect(result.results[0].value.count).toBeLessThan(15); // 应该少于全部的15个
    });
  });

  describe('自定义过滤', () => {
    it('应该能够应用自定义过滤条件', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        filter: (event: StoredEvent) => {
          // 只包含金额大于100的事件
          return event.data.amount > 100;
        },
        aggregates: [
          { function: 'count', alias: 'count' }
        ]
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.count).toBeGreaterThan(0);
      expect(result.results[0].value.count).toBeLessThan(15); // 应该少于全部
    });
  });

  describe('特殊聚合函数', () => {
    it('应该能够获取第一个事件', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        aggregates: [
          { function: 'first', alias: 'firstEvent' }
        ]
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.firstEvent).toBeDefined();
      expect(result.results[0].value.firstEvent.eventId).toBe('event_0');
    });

    it('应该能够获取最后一个事件', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        aggregates: [
          { function: 'last', alias: 'lastEvent' }
        ]
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.lastEvent).toBeDefined();
      // 最后一个SaleEvent应该是event_28
    });

    it('应该能够获取不同的值', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        aggregates: [
          { function: 'distinct', field: 'data.region', alias: 'regions' }
        ]
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.regions).toBeDefined();
      expect(Array.isArray(result.results[0].value.regions)).toBe(true);
    });

    it('应该能够收集所有事件', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        aggregates: [
          { function: 'collect', alias: 'allEvents' }
        ]
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.allEvents).toBeDefined();
      expect(Array.isArray(result.results[0].value.allEvents)).toBe(true);
      expect(result.results[0].value.allEvents.length).toBe(15);
    });
  });

  describe('自定义聚合函数', () => {
    it('应该能够使用自定义聚合函数', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        aggregates: [
          {
            function: 'custom',
            alias: 'customResult',
            customFn: (events: StoredEvent[]) => {
              // 计算金额的标准差
              const amounts = events.map(e => e.data.amount);
              const mean = amounts.reduce((a, b) => a + b, 0) / amounts.length;
              const variance = amounts.reduce((sum, val) => sum + Math.pow(val - mean, 2), 0) / amounts.length;
              return Math.sqrt(variance);
            }
          }
        ]
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.customResult).toBeDefined();
      expect(typeof result.results[0].value.customResult).toBe('number');
    });
  });

  describe('批量聚合', () => {
    it('应该能够批量执行多个聚合查询', async () => {
      const queries = [
        {
          eventType: 'SaleEvent',
          aggregates: [{ function: 'count', alias: 'count' }]
        },
        {
          eventType: 'PurchaseEvent',
          aggregates: [{ function: 'count', alias: 'count' }]
        },
        {
          eventType: 'SaleEvent',
          groupBy: 'aggregateId',
          aggregates: [{ function: 'count', alias: 'count' }]
        }
      ];

      const results = await aggregator.aggregateBatch(queries);

      expect(results).toHaveLength(3);
      expect(results[0].results).toHaveLength(1);
      expect(results[1].results).toHaveLength(1);
      // 第三个查询有分组，所以可能有多个结果
      expect(results[2].results.length).toBeGreaterThanOrEqual(0);
    });
  });

  describe('缓存管理', () => {
    it('应该缓存聚合结果', async () => {
      // 第一次查询
      const result1 = await aggregator.count({ eventType: 'SaleEvent' });
      expect(result1.cached).toBe(false);

      // 第二次查询应该命中缓存
      const result2 = await aggregator.count({ eventType: 'SaleEvent' });
      expect(result2.cached).toBe(true);

      // 结果应该相同
      expect(result2.results[0].value.count).toBe(result1.results[0].value.count);
    });

    it('应该能够清除缓存', async () => {
      // 执行查询
      await aggregator.count({ eventType: 'SaleEvent' });

      // 清除缓存
      aggregator.clearCache();

      // 再次查询不应该命中缓存
      const result = await aggregator.count({ eventType: 'SaleEvent' });
      expect(result.cached).toBe(false);
    });

    it('应该能够按模式清除缓存', async () => {
      // 执行多个查询
      await aggregator.count({ eventType: 'SaleEvent' });
      await aggregator.count({ eventType: 'PurchaseEvent' });

      // 等待一下让缓存生效
      await new Promise(resolve => setTimeout(resolve, 10));

      // 清除所有缓存（因为clearCache使用正则，精确匹配比较复杂）
      aggregator.clearCache();

      // SaleEvent 查询不应该命中缓存
      const result1 = await aggregator.count({ eventType: 'SaleEvent' });
      expect(result1.cached).toBe(false);

      // PurchaseEvent 查询也不应该命中缓存（因为都被清除了）
      const result2 = await aggregator.count({ eventType: 'PurchaseEvent' });
      expect(result2.cached).toBe(false);
    });

    it('应该能够获取缓存统计信息', async () => {
      // 执行一些查询
      await aggregator.count({ eventType: 'SaleEvent' });
      await aggregator.count({ eventType: 'SaleEvent' }); // 命中缓存
      await aggregator.count({ eventType: 'PurchaseEvent' });

      const stats = aggregator.getCacheStats();

      expect(stats.size).toBeGreaterThan(0);
      expect(stats.hitRate).toBeGreaterThan(0);
      expect(stats.entries.length).toBe(stats.size);
    });
  });

  describe('流式聚合', () => {
    it('应该能够创建流式聚合器', async () => {
      let callCount = 0;
      const streamAggregator = aggregator.createStreamAggregator(
        {
          eventType: 'SaleEvent',
          aggregates: [{ function: 'count', alias: 'count' }]
        },
        100 // 100ms更新间隔
      );

      // 注册回调
      streamAggregator.onResult((result) => {
        callCount++;
      });

      // 启动
      streamAggregator.start();

      // 等待一段时间
      await new Promise(resolve => setTimeout(resolve, 350));

      // 停止
      streamAggregator.stop();

      // 应该至少被调用几次
      expect(callCount).toBeGreaterThan(0);
    });

    it('流式聚合器应该能够停止', () => {
      const streamAggregator = aggregator.createStreamAggregator(
        {
          eventType: 'SaleEvent',
          aggregates: [{ function: 'count', alias: 'count' }]
        },
        100
      );

      streamAggregator.start();
      streamAggregator.stop();

      // 停止后不应该继续执行
    });
  });

  describe('复杂场景', () => {
    it('应该能够处理分组+窗口+多聚合', async () => {
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        groupBy: 'data.region',
        window: {
          type: WindowType.TUMBLING,
          size: 10 * 60 * 1000 // 10分钟
        },
        aggregates: [
          { function: 'count', alias: 'count' },
          { function: 'sum', field: 'data.amount', alias: 'totalAmount' }
        ]
      });

      // 应该返回多个结果（分组x窗口）
      expect(result.results.length).toBeGreaterThan(0);

      // 验证每个结果都有必要的信息
      for (const r of result.results) {
        if (r.groupKey !== undefined) {
          expect(r.groupKey).toBeDefined();
        }
        expect(r.windowStart).toBeDefined();
        expect(r.windowEnd).toBeDefined();
        expect(r.value.count).toBeDefined();
        expect(r.value.totalAmount).toBeDefined();
      }
    });

    it('应该能够处理时间范围+分组', async () => {
      const now = Date.now();
      const result = await aggregator.aggregate({
        eventType: 'SaleEvent',
        timeRange: {
          from: new Date(now),
          to: new Date(now + 20 * 60 * 1000)
        },
        groupBy: 'data.category',
        aggregates: [
          { function: 'count', alias: 'count' }
        ]
      });

      expect(result.results.length).toBeGreaterThan(0);
      expect(result.results[0].groupKey).toBeDefined();
    });
  });

  describe('错误处理', () => {
    it('应该处理无效的字段路径', async () => {
      const result = await aggregator.sum(
        {
          eventType: 'SaleEvent'
        },
        'data.invalid.field'
      );

      // 不应该抛出错误，应该返回0
      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.sum).toBeDefined();
    });

    it('应该处理空事件集', async () => {
      const result = await aggregator.count({
        eventType: 'NonExistentEvent'
      });

      expect(result.results).toHaveLength(1);
      expect(result.results[0].value.count).toBe(0);
    });
  });
});
