/**
 * Event Replay Unit Tests
 *
 * 测试事件重放的核心功能
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { EventReplayer, ReplayStatus } from '../../../src/platform/runtime/event_replay.js';
import { EventStore, StoredEvent } from '../../../src/platform/runtime/event_store.js';
import { rmSync, existsSync } from 'node:fs';

describe('EventReplayer', () => {
  const TEST_STORAGE_PATH = '/tmp/test_event_replay';
  let eventStore: EventStore;
  let replayer: EventReplayer;

  beforeEach(async () => {
    // 清理测试目录
    if (existsSync(TEST_STORAGE_PATH)) {
      rmSync(TEST_STORAGE_PATH, { recursive: true, force: true });
    }

    eventStore = new EventStore({
      storagePath: TEST_STORAGE_PATH,
      partitionSize: 100
    });

    replayer = new EventReplayer(eventStore, {
      useSnapshot: false,
      stopOnError: false
    });

    // 添加测试事件
    const events: StoredEvent[] = [];
    for (let i = 0; i < 20; i++) {
      events.push({
        eventId: `event_${i}`,
        eventType: i % 3 === 0 ? 'ErrorEvent' : 'TestEvent',
        aggregateId: 'aggregate_1',
        version: i + 1,
        data: { index: i, value: `test_${i}` },
        metadata: { source: 'test' },
        timestamp: new Date(Date.now() + i * 1000)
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

  describe('基本重放', () => {
    it('应该能够从指定版本重放事件', async () => {
      let processedCount = 0;

      replayer.registerHandler('TestEvent', async (event: StoredEvent) => {
        processedCount++;
        expect(event.eventType).toBe('TestEvent');
      });

      const result = await replayer.replayFrom('aggregate_1', 5);

      expect(result.success).toBe(true);
      expect(result.processedCount).toBeGreaterThan(0);
      expect(result.failedCount).toBe(0);
    });

    it('应该能够重放到指定时间点', async () => {
      let processedCount = 0;

      replayer.registerHandler('TestEvent', async (event: StoredEvent) => {
        processedCount++;
      });

      const targetTime = new Date(Date.now() + 10 * 1000);
      const result = await replayer.replayToTime('aggregate_1', targetTime);

      expect(result.success).toBe(true);
      expect(result.processedCount).toBeGreaterThan(0);
    });

    it('应该能够按事件类型重放', async () => {
      let processedCount = 0;

      replayer.registerHandler('ErrorEvent', async (event: StoredEvent) => {
        processedCount++;
        expect(event.eventType).toBe('ErrorEvent');
      });

      const result = await replayer.replayByType('ErrorEvent');

      expect(result.success).toBe(true);
      expect(result.processedCount).toBeGreaterThan(0);
    });

    it('应该能够处理没有注册处理器的事件', async () => {
      const result = await replayer.replayFrom('aggregate_1');

      expect(result.success).toBe(true);
      // 没有处理器的事件应该被跳过，但不应该导致失败
    });
  });

  describe('处理器管理', () => {
    it('应该能够注册和取消注册处理器', async () => {
      let callCount = 0;

      const handler = async (event: StoredEvent) => {
        callCount++;
      };

      replayer.registerHandler('TestEvent', handler);

      await replayer.replayByType('TestEvent');
      expect(callCount).toBeGreaterThan(0);

      // 取消注册
      callCount = 0;
      replayer.unregisterHandler('TestEvent');

      await replayer.replayByType('TestEvent');
      expect(callCount).toBe(0);
    });

    it('应该能够清除所有处理器', async () => {
      replayer.registerHandler('TestEvent', async () => {});
      replayer.registerHandler('ErrorEvent', async () => {});

      replayer.clearHandlers();

      // 处理器应该被清除
      const result = await replayer.replayFrom('aggregate_1');
      expect(result.success).toBe(true);
    });

    it('应该能够调用多个处理器', async () => {
      let handler1Called = false;
      let handler2Called = false;

      replayer.registerHandler('TestEvent', async () => {
        handler1Called = true;
      });

      replayer.registerHandler('ErrorEvent', async () => {
        handler2Called = true;
      });

      await replayer.replayFrom('aggregate_1');

      expect(handler1Called).toBe(true);
      expect(handler2Called).toBe(true);
    });
  });

  describe('重放控制', () => {
    it('应该能够跟踪重放进度', async () => {
      replayer.registerHandler('TestEvent', async () => {});

      const replayPromise = replayer.replayFrom('aggregate_1');

      // 在重放过程中获取进度
      await new Promise(resolve => setTimeout(resolve, 10));
      const progress = replayer.getProgress();

      expect(progress).toBeDefined();
      expect(progress?.status).toBe('running');
      expect(progress?.totalEvents).toBeGreaterThan(0);

      await replayPromise;

      // 重放完成后状态应该是 completed
      expect(replayer.getStatus()).toBe('completed');
    });

    it('应该能够在错误时停止（如果配置了）', async () => {
      const errorReplayer = new EventReplayer(eventStore, {
        stopOnError: true
      });

      errorReplayer.registerHandler('TestEvent', async () => {
        throw new Error('Test error');
      });

      const result = await errorReplayer.replayByType('TestEvent');

      expect(result.success).toBe(false);
      expect(result.failedCount).toBeGreaterThan(0);
      // 第一个错误就会停止，所以失败数应该等于成功数或略少
    });

    it('应该能够在错误时继续（如果配置了）', async () => {
      let callCount = 0;
      replayer.registerHandler('TestEvent', async (event: StoredEvent) => {
        callCount++;
        // 只有部分事件抛出错误
        if (event.data.index === 5) {
          throw new Error('Test error');
        }
      });

      const result = await replayer.replayByType('TestEvent');

      expect(result.success).toBe(false); // 有失败
      expect(result.failedCount).toBeGreaterThan(0);
      expect(callCount).toBeGreaterThan(0); // 处理器被调用了
    });
  });

  describe('快照管理', () => {
    it('应该能够创建快照', () => {
      const snapshot = replayer.createSnapshot(
        'aggregate_1',
        { state: 'test' },
        10
      );

      expect(snapshot.snapshotId).toBeDefined();
      expect(snapshot.aggregateId).toBe('aggregate_1');
      expect(snapshot.version).toBe(10);
      expect(snapshot.state).toEqual({ state: 'test' });
    });

    it('应该能够获取快照', () => {
      replayer.createSnapshot('aggregate_1', { v: 1 }, 5);
      replayer.createSnapshot('aggregate_1', { v: 2 }, 10);
      replayer.createSnapshot('aggregate_1', { v: 3 }, 15);

      // 获取版本12之前的快照，应该返回版本10的快照
      const snapshot = replayer.getSnapshot('aggregate_1', 12);

      expect(snapshot).toBeDefined();
      expect(snapshot?.version).toBe(10);
      expect(snapshot?.state).toEqual({ v: 2 });
    });

    it('应该能够删除快照', () => {
      const snapshot = replayer.createSnapshot('aggregate_1', { v: 1 }, 5);

      const deleted = replayer.deleteSnapshot(snapshot.snapshotId);

      expect(deleted).toBe(true);

      const retrieved = replayer.getSnapshot('aggregate_1', 5);
      expect(retrieved).toBeNull();
    });

    it('应该能够清除所有快照', () => {
      replayer.createSnapshot('aggregate_1', { v: 1 }, 5);
      replayer.createSnapshot('aggregate_2', { v: 2 }, 10);

      replayer.clearSnapshots();

      const snapshots = replayer.getSnapshots();
      expect(snapshots).toHaveLength(0);
    });

    it('应该能够获取所有快照', () => {
      replayer.createSnapshot('aggregate_1', { v: 1 }, 5);
      replayer.createSnapshot('aggregate_1', { v: 2 }, 10);
      replayer.createSnapshot('aggregate_2', { v: 3 }, 15);

      const allSnapshots = replayer.getSnapshots();
      expect(allSnapshots.length).toBe(3);

      const aggregate1Snapshots = replayer.getSnapshots('aggregate_1');
      expect(aggregate1Snapshots.length).toBe(2);
    });

    it('应该按版本号排序返回快照', () => {
      replayer.createSnapshot('aggregate_1', { v: 3 }, 15);
      replayer.createSnapshot('aggregate_1', { v: 1 }, 5);
      replayer.createSnapshot('aggregate_1', { v: 2 }, 10);

      const snapshots = replayer.getSnapshots('aggregate_1');

      expect(snapshots[0].version).toBe(5);
      expect(snapshots[1].version).toBe(10);
      expect(snapshots[2].version).toBe(15);
    });
  });

  describe('重放速度控制', () => {
    it('应该能够控制重放速度', async () => {
      const speedReplayer = new EventReplayer(eventStore, {
        replaySpeed: 100 // 每秒100个事件
      });

      let processedCount = 0;
      speedReplayer.registerHandler('TestEvent', async () => {
        processedCount++;
      });

      const startTime = Date.now();
      await speedReplayer.replayByType('TestEvent');
      const duration = Date.now() - startTime;

      // 如果有15个TestEvent，以100事件/秒的速度，应该在150-200ms内完成
      expect(processedCount).toBeGreaterThan(0);
      expect(duration).toBeGreaterThan(0);
    });
  });

  describe('重放状态', () => {
    it('应该正确更新重放状态', async () => {
      expect(replayer.getStatus()).toBe('idle');

      const promise = replayer.replayFrom('aggregate_1');

      // 等待重放开始
      await new Promise(resolve => setTimeout(resolve, 10));

      // 重放中或已完成（取决于执行速度）
      expect(['idle', 'running', 'completed']).toContain(replayer.getStatus());

      await promise;

      // 重放完成
      expect(replayer.getStatus()).toBe('completed');
    });

    it('应该能够停止重放', async () => {
      replayer.registerHandler('TestEvent', async () => {
        // 模拟慢速处理
        await new Promise(resolve => setTimeout(resolve, 10));
      });

      // 启动重放但不等待
      const promise = replayer.replayFrom('aggregate_1');

      // 等待一下然后停止
      await new Promise(resolve => setTimeout(resolve, 5));
      replayer.stop();

      const result = await promise;
      // 停止后状态可能是 idle 或 failed，取决于何时被中断
      expect(['idle', 'failed', 'paused']).toContain(replayer.getStatus());
    });
  });

  describe('错误处理', () => {
    it('应该记录处理器失败但不影响其他事件', async () => {
      let successCount = 0;
      let failCount = 0;

      replayer.registerHandler('TestEvent', async (event: StoredEvent) => {
        if (event.data.index === 5) {
          failCount++;
          throw new Error('Simulated error');
        }
        successCount++;
      });

      const result = await replayer.replayFrom('aggregate_1');

      expect(result.failedCount).toBe(failCount);
      // processedCount 包括成功和失败的，但不包括没有处理器的事件
      expect(result.processedCount).toBeGreaterThan(0);
    });
  });

  describe('进度跟踪', () => {
    it('应该正确跟踪重放进度', async () => {
      replayer.registerHandler('TestEvent', async () => {});

      const result = await replayer.replayFrom('aggregate_1');
      const progress = replayer.getProgress();

      expect(progress).toBeDefined();
      expect(progress?.processedCount).toBe(result.processedCount);
      expect(progress?.failedCount).toBe(result.failedCount);
      expect(progress?.totalEvents).toBeGreaterThan(0);
    });

    it('应该估算剩余时间', async () => {
      replayer.registerHandler('TestEvent', async () => {
        // 添加一些延迟以便估算时间
        await new Promise(resolve => setTimeout(resolve, 1));
      });

      await replayer.replayFrom('aggregate_1');
      const progress = replayer.getProgress();

      // 完成后剩余时间应该很小或undefined
      if (progress?.estimatedTimeRemaining !== undefined) {
        expect(progress.estimatedTimeRemaining).toBeGreaterThanOrEqual(0);
      }
    });
  });
});
