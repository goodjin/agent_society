/**
 * Event Store Unit Tests
 *
 * 测试事件存储的核心功能
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { EventStore, StoredEvent, JsonEventSerializer } from '../../../src/platform/runtime/event_store.js';
import { rmSync, existsSync } from 'node:fs';

describe('EventStore', () => {
  const TEST_STORAGE_PATH = '/tmp/test_event_store';
  let eventStore: EventStore;

  beforeEach(() => {
    // 清理测试目录
    if (existsSync(TEST_STORAGE_PATH)) {
      rmSync(TEST_STORAGE_PATH, { recursive: true, force: true });
    }

    eventStore = new EventStore({
      storagePath: TEST_STORAGE_PATH,
      partitionSize: 10,
      enableIndex: true
    });
  });

  afterEach(() => {
    // 清理测试目录
    if (existsSync(TEST_STORAGE_PATH)) {
      rmSync(TEST_STORAGE_PATH, { recursive: true, force: true });
    }
  });

  describe('基本操作', () => {
    it('应该能够追加单个事件', async () => {
      const event: StoredEvent = {
        eventId: 'event_1',
        eventType: 'TestEvent',
        aggregateId: 'aggregate_1',
        version: 1,
        data: { message: 'test' },
        metadata: { source: 'test' },
        timestamp: new Date()
      };

      const result = await eventStore.append(event);

      expect(result.success).toBe(true);
      expect(result.sequenceNumber).toBe(1);
    });

    it('应该能够批量追加事件', async () => {
      const events: StoredEvent[] = [];
      for (let i = 0; i < 5; i++) {
        events.push({
          eventId: `event_${i}`,
          eventType: 'TestEvent',
          aggregateId: 'aggregate_1',
          version: i + 1,
          data: { index: i },
          metadata: { source: 'test' },
          timestamp: new Date()
        });
      }

      const result = await eventStore.appendBatch(events);

      expect(result.success).toBe(true);
      expect(result.appended).toBe(5);
      expect(result.failed).toBe(0);
    });

    it('应该能够通过ID读取事件', async () => {
      const event: StoredEvent = {
        eventId: 'event_1',
        eventType: 'TestEvent',
        aggregateId: 'aggregate_1',
        version: 1,
        data: { message: 'test' },
        metadata: { source: 'test' },
        timestamp: new Date()
      };

      await eventStore.append(event);
      const result = await eventStore.getEvent('event_1');

      expect(result.success).toBe(true);
      expect(result.event).toBeDefined();
      expect(result.event?.eventId).toBe('event_1');
      expect(result.event?.data).toEqual({ message: 'test' });
    });

    it('应该在事件不存在时返回错误', async () => {
      const result = await eventStore.getEvent('nonexistent');

      expect(result.success).toBe(false);
      expect(result.error).toContain('Event not found');
    });
  });

  describe('事件验证', () => {
    it('应该拒绝缺少eventId的事件', async () => {
      const event = {
        eventType: 'TestEvent',
        aggregateId: 'aggregate_1',
        version: 1,
        data: {},
        metadata: {},
        timestamp: new Date()
      } as StoredEvent;

      const result = await eventStore.append(event);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Invalid or missing eventId');
    });

    it('应该拒绝缺少eventType的事件', async () => {
      const event = {
        eventId: 'event_1',
        aggregateId: 'aggregate_1',
        version: 1,
        data: {},
        metadata: {},
        timestamp: new Date()
      } as StoredEvent;

      const result = await eventStore.append(event);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Invalid or missing eventType');
    });

    it('应该拒绝缺少aggregateId的事件', async () => {
      const event = {
        eventId: 'event_1',
        eventType: 'TestEvent',
        version: 1,
        data: {},
        metadata: {},
        timestamp: new Date()
      } as StoredEvent;

      const result = await eventStore.append(event);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Invalid or missing aggregateId');
    });

    it('应该拒绝无效版本号的事件', async () => {
      const event = {
        eventId: 'event_1',
        eventType: 'TestEvent',
        aggregateId: 'aggregate_1',
        version: -1,
        data: {},
        metadata: {},
        timestamp: new Date()
      } as StoredEvent;

      const result = await eventStore.append(event);

      expect(result.success).toBe(false);
      expect(result.error).toContain('Invalid or missing version');
    });
  });

  describe('按聚合根查询', () => {
    beforeEach(async () => {
      // 添加测试事件
      const events: StoredEvent[] = [];
      for (let i = 0; i < 10; i++) {
        events.push({
          eventId: `event_${i}`,
          eventType: 'TestEvent',
          aggregateId: 'aggregate_1',
          version: i + 1,
          data: { index: i },
          metadata: { source: 'test' },
          timestamp: new Date()
        });
      }
      await eventStore.appendBatch(events);
    });

    it('应该能够获取聚合根的所有事件', async () => {
      const result = await eventStore.getEventsByAggregate('aggregate_1');

      expect(result.success).toBe(true);
      expect(result.events).toHaveLength(10);
    });

    it('应该能够按版本范围获取事件', async () => {
      const result = await eventStore.getEventsByAggregate('aggregate_1', {
        fromVersion: 3,
        toVersion: 7
      });

      expect(result.success).toBe(true);
      expect(result.events).toHaveLength(5);
      expect(result.events?.[0].version).toBe(3);
      expect(result.events?.[4].version).toBe(7);
    });

    it('应该能够限制返回的事件数量', async () => {
      const result = await eventStore.getEventsByAggregate('aggregate_1', {
        limit: 5
      });

      expect(result.success).toBe(true);
      expect(result.events).toHaveLength(5);
    });

    it('应该按版本号排序返回事件', async () => {
      const result = await eventStore.getEventsByAggregate('aggregate_1');

      expect(result.success).toBe(true);
      for (let i = 1; i < result.events!.length; i++) {
        expect(result.events![i].version).toBeGreaterThan(result.events![i - 1].version);
      }
    });
  });

  describe('按事件类型查询', () => {
    beforeEach(async () => {
      // 添加不同类型的事件
      const events: StoredEvent[] = [];
      for (let i = 0; i < 5; i++) {
        events.push({
          eventId: `event_a_${i}`,
          eventType: 'TypeA',
          aggregateId: 'aggregate_1',
          version: i + 1,
          data: { type: 'A' },
          metadata: { source: 'test' },
          timestamp: new Date(Date.now() + i * 1000)
        });
      }
      for (let i = 0; i < 3; i++) {
        events.push({
          eventId: `event_b_${i}`,
          eventType: 'TypeB',
          aggregateId: 'aggregate_2',
          version: i + 1,
          data: { type: 'B' },
          metadata: { source: 'test' },
          timestamp: new Date(Date.now() + i * 1000)
        });
      }
      await eventStore.appendBatch(events);
    });

    it('应该能够按类型获取事件', async () => {
      const result = await eventStore.getEventsByType('TypeA');

      expect(result.success).toBe(true);
      expect(result.events).toHaveLength(5);
      expect(result.events?.every(e => e.eventType === 'TypeA')).toBe(true);
    });

    it('应该能够按时间范围过滤事件', async () => {
      const result = await eventStore.getEventsByType('TypeA', {
        fromTimestamp: new Date(Date.now() + 2000),
        toTimestamp: new Date(Date.now() + 4000)
      });

      expect(result.success).toBe(true);
      expect(result.events!.length).toBeGreaterThan(0);
      expect(result.events!.length).toBeLessThan(5);
    });

    it('应该按时间戳排序返回事件', async () => {
      const result = await eventStore.getEventsByType('TypeA');

      expect(result.success).toBe(true);
      for (let i = 1; i < result.events!.length; i++) {
        expect(result.events![i].timestamp.getTime()).toBeGreaterThanOrEqual(
          result.events![i - 1].timestamp.getTime()
        );
      }
    });
  });

  describe('分区管理', () => {
    it('应该在分区满时自动创建新分区', async () => {
      const eventCount = 25; // 超过 partitionSize (10) 的2倍

      for (let i = 0; i < eventCount; i++) {
        const event: StoredEvent = {
          eventId: `event_${i}`,
          eventType: 'TestEvent',
          aggregateId: `aggregate_${i % 3}`,
          version: i + 1,
          data: { index: i },
          metadata: { source: 'test' },
          timestamp: new Date()
        };
        await eventStore.append(event);
      }

      const partitions = eventStore.getPartitions();

      expect(partitions.length).toBeGreaterThanOrEqual(2);
    });

    it('应该正确记录分区中的事件数量', async () => {
      const eventCount = 15;

      for (let i = 0; i < eventCount; i++) {
        const event: StoredEvent = {
          eventId: `event_${i}`,
          eventType: 'TestEvent',
          aggregateId: 'aggregate_1',
          version: i + 1,
          data: { index: i },
          metadata: { source: 'test' },
          timestamp: new Date()
        };
        await eventStore.append(event);
      }

      const partitions = eventStore.getPartitions();
      const totalEvents = partitions.reduce((sum, p) => sum + p.eventCount, 0);

      expect(totalEvents).toBe(eventCount);
    });
  });

  describe('索引管理', () => {
    it('应该能够重建索引', async () => {
      const events: StoredEvent[] = [];
      for (let i = 0; i < 5; i++) {
        events.push({
          eventId: `event_${i}`,
          eventType: 'TestEvent',
          aggregateId: 'aggregate_1',
          version: i + 1,
          data: { index: i },
          metadata: { source: 'test' },
          timestamp: new Date()
        });
      }
      await eventStore.appendBatch(events);

      const result = await eventStore.rebuildIndex();

      expect(result.success).toBe(true);
    });

    it('重建索引后应该能够正确查询', async () => {
      const events: StoredEvent[] = [];
      for (let i = 0; i < 5; i++) {
        events.push({
          eventId: `event_${i}`,
          eventType: 'TestEvent',
          aggregateId: 'aggregate_1',
          version: i + 1,
          data: { index: i },
          metadata: { source: 'test' },
          timestamp: new Date()
        });
      }
      await eventStore.appendBatch(events);
      await eventStore.rebuildIndex();

      const result = await eventStore.getEventsByAggregate('aggregate_1');

      expect(result.success).toBe(true);
      expect(result.events).toHaveLength(5);
    });
  });

  describe('统计信息', () => {
    it('应该能够获取存储统计信息', async () => {
      const eventCount = 20;

      for (let i = 0; i < eventCount; i++) {
        const event: StoredEvent = {
          eventId: `event_${i}`,
          eventType: 'TestEvent',
          aggregateId: 'aggregate_1',
          version: i + 1,
          data: { index: i },
          metadata: { source: 'test' },
          timestamp: new Date()
        };
        await eventStore.append(event);
      }

      const stats = await eventStore.getStats();

      expect(stats.totalEvents).toBe(eventCount);
      expect(stats.partitionCount).toBeGreaterThan(0);
      expect(stats.indexSize).toBeGreaterThan(0);
    });
  });

  describe('序列化', () => {
    it('应该能够正确序列化和反序列化事件', () => {
      const serializer = new JsonEventSerializer();

      const event: StoredEvent = {
        eventId: 'event_1',
        eventType: 'TestEvent',
        aggregateId: 'aggregate_1',
        version: 1,
        data: { message: 'test', value: 123 },
        metadata: { source: 'test' },
        timestamp: new Date('2024-01-01T00:00:00Z')
      };

      const serialized = serializer.serialize(event);
      const deserialized = serializer.deserialize(serialized);

      expect(deserialized.eventId).toBe(event.eventId);
      expect(deserialized.eventType).toBe(event.eventType);
      expect(deserialized.aggregateId).toBe(event.aggregateId);
      expect(deserialized.version).toBe(event.version);
      expect(deserialized.data).toEqual(event.data);
      expect(deserialized.metadata).toEqual(event.metadata);
      expect(deserialized.timestamp.toISOString()).toBe(event.timestamp.toISOString());
    });
  });
});

describe('JsonEventSerializer', () => {
  describe('序列化和反序列化', () => {
    it('应该正确处理日期对象', () => {
      const serializer = new JsonEventSerializer();
      const testDate = new Date('2024-01-15T12:30:45.123Z');

      const event: StoredEvent = {
        eventId: 'event_1',
        eventType: 'TestEvent',
        aggregateId: 'aggregate_1',
        version: 1,
        data: { message: 'test' },
        metadata: { source: 'test' },
        timestamp: testDate
      };

      const serialized = serializer.serialize(event);
      const deserialized = serializer.deserialize(serialized);

      expect(deserialized.timestamp.getTime()).toBe(testDate.getTime());
    });

    it('应该正确处理嵌套数据对象', () => {
      const serializer = new JsonEventSerializer();

      const event: StoredEvent = {
        eventId: 'event_1',
        eventType: 'TestEvent',
        aggregateId: 'aggregate_1',
        version: 1,
        data: {
          level1: {
            level2: {
              value: 'deep'
            }
          },
          array: [1, 2, 3]
        },
        metadata: { source: 'test' },
        timestamp: new Date()
      };

      const serialized = serializer.serialize(event);
      const deserialized = serializer.deserialize(serialized);

      expect(deserialized.data).toEqual(event.data);
    });
  });
});
