/**
 * 消息存储单元测试
 */
import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { MessageStore } from '../../src/platform/services/message/message_store';
import { InMemoryStore } from '../../src/platform/services/message/in_memory_store';
import { HybridMessageStore } from '../../src/platform/services/message/hybrid_message_store';
import { MessageDeduplicator } from '../../src/platform/services/message/message_deduplicator';
import { DeadLetterQueue } from '../../src/platform/services/message/dead_letter_queue';
import { MessageTTLManager } from '../../src/platform/services/message/dead_letter_queue';
import { RetryPolicy } from '../../src/platform/services/message/retry_policy';
import { ObjectPool } from '../../src/platform/services/message/object_pool';
import { rm } from 'node:fs/promises';

// 测试数据目录
const TEST_DATA_DIR = './test/data/message_store';

describe('MessageStore', () => {
  let store: MessageStore;

  beforeEach(async () => {
    store = new MessageStore(TEST_DATA_DIR, { info: console.log, error: console.error });
    await store.initialize();
  });

  afterEach(async () => {
    await rm(TEST_DATA_DIR, { recursive: true, force: true });
  });

  it('应该保存和加载消息队列', async () => {
    const queues = new Map([
      ['agent1', [
        {
          id: 'msg1',
          createdAt: new Date().toISOString(),
          to: 'agent1',
          from: 'agent2',
          payload: { text: 'hello' },
          taskId: null,
          enqueuedAt: new Date().toISOString()
        }
      ]]
    ]);
    const delayedMessages = [];

    // 保存
    const result = await store.saveNow(queues, delayedMessages);
    expect(result.ok).toBe(true);

    // 加载
    const loaded = await store.load();
    expect(loaded.queues).toBeDefined();
    expect(Object.keys(loaded.queues).length).toBe(1);
    expect(loaded.queues['agent1']).toBeDefined();
    expect(loaded.queues['agent1'].length).toBe(1);
    expect(loaded.queues['agent1'][0].id).toBe('msg1');
  });

  it('应该清空消息队列', async () => {
    const queues = new Map([
      ['agent1', [{
        id: 'msg1',
        createdAt: new Date().toISOString(),
        to: 'agent1',
        from: 'agent2',
        payload: { text: 'hello' },
        taskId: null,
        enqueuedAt: new Date().toISOString()
      }]]
    ]);
    const delayedMessages = [];

    await store.saveNow(queues, delayedMessages);
    const result = await store.clear();
    expect(result.ok).toBe(true);

    const loaded = await store.load();
    expect(Object.keys(loaded.queues).length).toBe(0);
    expect(loaded.delayedMessages.length).toBe(0);
  });
});

describe('InMemoryStore', () => {
  let store: InMemoryStore;

  beforeEach(() => {
    store = new InMemoryStore({ maxMessages: 10 });
  });

  it('应该保存和恢复消息', () => {
    const message = {
      id: 'msg1',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hello' },
      taskId: null
    };

    store.save(message);
    const recovered = store.recover('msg1');

    expect(recovered).toBeDefined();
    expect(recovered?.id).toBe('msg1');
    expect(recovered?.to).toBe('agent1');
  });

  it('应该检查消息是否存在', () => {
    const message = {
      id: 'msg1',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hello' },
      taskId: null
    };

    expect(store.exists('msg1')).toBe(false);
    store.save(message);
    expect(store.exists('msg1')).toBe(true);
  });

  it('应该限制内存中的消息数量', () => {
    // 添加超过最大数量的消息
    for (let i = 0; i < 15; i++) {
      store.save({
        id: `msg${i}`,
        createdAt: new Date().toISOString(),
        to: 'agent1',
        from: 'agent2',
        payload: { index: i },
        taskId: null
      });
    }

    const stats = store.getStats();
    expect(stats.totalMessages).toBeLessThanOrEqual(10);
  });
});

describe('MessageDeduplicator', () => {
  let deduplicator: MessageDeduplicator;

  beforeEach(() => {
    deduplicator = new MessageDeduplicator({
      expectedMessages: 1000,
      falsePositiveRate: 0.01,
      maxRecentIds: 100
    });
  });

  it('应该检测重复消息', () => {
    expect(deduplicator.isDuplicate('msg1')).toBe(false);
    expect(deduplicator.isDuplicate('msg1')).toBe(true);
    expect(deduplicator.isDuplicate('msg2')).toBe(false);
  });

  it('应该手动添加消息ID', () => {
    deduplicator.add('msg1');
    expect(deduplicator.isDuplicate('msg1')).toBe(true);
  });

  it('应该提供统计信息', () => {
    deduplicator.isDuplicate('msg1');
    deduplicator.isDuplicate('msg1');
    deduplicator.isDuplicate('msg2');

    const stats = deduplicator.getStats();
    expect(stats.totalChecked).toBe(3);
    expect(stats.duplicateDetected).toBe(1);
  });

  it('应该重置', () => {
    deduplicator.isDuplicate('msg1');
    deduplicator.reset();
    expect(deduplicator.isDuplicate('msg1')).toBe(false);
  });
});

describe('RetryPolicy', () => {
  it('应该计算指数退避延迟', () => {
    const policy = new RetryPolicy({
      initialDelayMs: 1000,
      maxDelayMs: 60000,
      strategy: 'exponential'
    });

    expect(policy.calculateDelay(1)).toBe(1000);
    expect(policy.calculateDelay(2)).toBe(2000);
    expect(policy.calculateDelay(3)).toBe(4000);
    expect(policy.calculateDelay(4)).toBe(8000);
  });

  it('应该限制最大延迟', () => {
    const policy = new RetryPolicy({
      initialDelayMs: 1000,
      maxDelayMs: 5000,
      strategy: 'exponential'
    });

    expect(policy.calculateDelay(10)).toBeLessThanOrEqual(5000);
  });

  it('应该执行带重试的操作', async () => {
    let attempts = 0;
    const policy = new RetryPolicy({
      maxRetries: 3,
      initialDelayMs: 10,
      strategy: 'fixed'
    });

    const result = await policy.execute(async () => {
      attempts++;
      if (attempts < 3) {
        throw new Error('Not yet');
      }
      return 'success';
    });

    expect(result).toBe('success');
    expect(attempts).toBe(3);
  });

  it('应该在达到最大重试次数后失败', async () => {
    const policy = new RetryPolicy({
      maxRetries: 2,
      initialDelayMs: 10,
      strategy: 'fixed'
    });

    await expect(policy.execute(async () => {
      throw new Error('Always fails');
    })).rejects.toThrow('Always fails');
  });
});

describe('DeadLetterQueue', () => {
  let queue: DeadLetterQueue;

  beforeEach(async () => {
    queue = new DeadLetterQueue({
      dataDir: TEST_DATA_DIR,
      maxMessages: 100
    });
    await queue.initialize();
  });

  afterEach(async () => {
    await rm(TEST_DATA_DIR, { recursive: true, force: true });
  });

  it('应该添加死信消息', async () => {
    const message = {
      id: 'msg1',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hello' },
      taskId: null
    };

    await queue.add(message, 'Processing failed', 3);

    const all = queue.getAll();
    expect(all.length).toBe(1);
    expect(all[0].message.id).toBe('msg1');
    expect(all[0].originalError).toBe('Processing failed');
    expect(all[0].retryCount).toBe(3);
  });

  it('应该重新入队', async () => {
    const message = {
      id: 'msg1',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hello' },
      taskId: null
    };

    await queue.add(message, 'Processing failed', 3);
    const requeued = queue.requeue('msg1');

    expect(requeued).toBeDefined();
    expect(requeued?.id).toBe('msg1');
    expect(queue.getAll().length).toBe(0);
  });

  it('应该按智能体获取死信消息', async () => {
    const msg1 = {
      id: 'msg1',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hello' },
      taskId: null
    };

    const msg2 = {
      id: 'msg2',
      createdAt: new Date().toISOString(),
      to: 'agent2',
      from: 'agent1',
      payload: { text: 'hi' },
      taskId: null
    };

    await queue.add(msg1, 'Failed', 1);
    await queue.add(msg2, 'Failed', 1);

    const agent1Messages = queue.getByAgent('agent1');
    expect(agent1Messages.length).toBe(1);
    expect(agent1Messages[0].message.to).toBe('agent1');
  });
});

describe('MessageTTLManager', () => {
  let ttlManager: MessageTTLManager;

  beforeEach(() => {
    ttlManager = new MessageTTLManager({
      defaultTtlMs: 1000
    });
  });

  it('应该设置和检查 TTL', () => {
    const message = {
      id: 'msg1',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hello' },
      taskId: null
    };

    ttlManager.set(message, 100);
    expect(ttlManager.isExpired('msg1')).toBe(false);

    // 等待过期
    return new Promise(resolve => {
      setTimeout(() => {
        expect(ttlManager.isExpired('msg1')).toBe(true);
        resolve(null);
      }, 150);
    });
  });

  it('应该清理过期消息', () => {
    const msg1 = {
      id: 'msg1',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hello' },
      taskId: null
    };

    const msg2 = {
      id: 'msg2',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hi' },
      taskId: null
    };

    ttlManager.set(msg1, 50);
    ttlManager.set(msg2, 5000);

    return new Promise(resolve => {
      setTimeout(() => {
        const cleaned = ttlManager.cleanup();
        expect(cleaned).toBe(1);
        expect(ttlManager.isExpired('msg1')).toBe(false); // 已清理
        expect(ttlManager.isExpired('msg2')).toBe(false); // 未过期
        resolve(null);
      }, 100);
    });
  });

  it('应该获取剩余 TTL', () => {
    const message = {
      id: 'msg1',
      createdAt: new Date().toISOString(),
      to: 'agent1',
      from: 'agent2',
      payload: { text: 'hello' },
      taskId: null
    };

    ttlManager.set(message, 1000);
    const remaining = ttlManager.getRemainingTTL('msg1');

    expect(remaining).toBeDefined();
    expect(remaining!).toBeGreaterThan(0);
    expect(remaining!).toBeLessThanOrEqual(1000);
  });
});

describe('ObjectPool', () => {
  it('应该复用对象', () => {
    let createdCount = 0;
    const pool = new ObjectPool({
      initialSize: 5,
      maxSize: 10,
      factory: () => ({ value: createdCount++ }),
      reset: (obj) => { obj.value = -1; }
    });

    const obj1 = pool.acquire();
    expect(obj1.value).toBe(0); // 第一个创建的对象

    pool.release(obj1);

    const obj2 = pool.acquire();
    expect(obj2.value).toBe(-1); // 被重置的对象
    expect(obj2).toBe(obj1); // 同一个对象

    const stats = pool.getStats();
    expect(stats.hitCount).toBe(1);
  });

  it('应该在池为空时创建新对象', () => {
    let createdCount = 0;
    const pool = new ObjectPool({
      initialSize: 2,
      maxSize: 5,
      factory: () => ({ value: createdCount++ })
    });

    const obj1 = pool.acquire();
    const obj2 = pool.acquire();
    const obj3 = pool.acquire(); // 池为空，创建新对象

    expect(obj1.value).toBe(0);
    expect(obj2.value).toBe(1);
    expect(obj3.value).toBe(2);

    const stats = pool.getStats();
    expect(stats.missCount).toBe(1);
    expect(stats.totalCreated).toBe(3);
  });

  it('应该限制最大池大小', () => {
    let createdCount = 0;
    const pool = new ObjectPool({
      initialSize: 2,
      maxSize: 3,
      factory: () => ({ value: createdCount++ })
    });

    const obj1 = pool.acquire();
    const obj2 = pool.acquire();
    const obj3 = pool.acquire();
    const obj4 = pool.acquire(); // 创建新对象（池已满）

    // 归还所有对象
    pool.release(obj1);
    pool.release(obj2);
    pool.release(obj3);
    // obj4 超过最大池大小，不会被归还到池中

    const stats = pool.getStats();
    expect(stats.currentSize).toBeLessThanOrEqual(3);
  });
});
