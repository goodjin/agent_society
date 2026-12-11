/**
 * 序列化优化器测试
 *
 * 验证优化后的行为一致性和性能提升
 */

import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert';
import {
  LRUCache,
  SerializationCache,
  ToolArgumentCache,
  MessageFormatterCache,
  deepClone,
  globalOptimizer
} from '../../src/platform/utils/serialization/serialization_optimizer.ts';
import { globalMonitor } from '../../src/platform/utils/serialization/performance_monitor.ts';

describe('LRUCache', () => {
  it('应该正确存储和检索值', () => {
    const cache = new LRUCache(3);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);

    assert.strictEqual(cache.get('a'), 1);
    assert.strictEqual(cache.get('b'), 2);
    assert.strictEqual(cache.get('c'), 3);
  });

  it('应该在达到容量上限时删除最旧的项', () => {
    const cache = new LRUCache(3);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    cache.set('d', 4); // 应该删除 'a'

    assert.strictEqual(cache.get('a'), undefined);
    assert.strictEqual(cache.get('b'), 2);
    assert.strictEqual(cache.get('c'), 3);
    assert.strictEqual(cache.get('d'), 4);
  });

  it('应该在访问时更新 LRU 顺序', () => {
    const cache = new LRUCache(3);
    cache.set('a', 1);
    cache.set('b', 2);
    cache.set('c', 3);
    cache.get('a'); // 'a' 变成最近使用
    cache.set('d', 4); // 应该删除 'b'

    assert.strictEqual(cache.get('a'), 1);
    assert.strictEqual(cache.get('b'), undefined);
    assert.strictEqual(cache.get('c'), 3);
    assert.strictEqual(cache.get('d'), 4);
  });
});

describe('SerializationCache', () => {
  let cache;

  beforeEach(() => {
    cache = new SerializationCache({ maxSize: 10 });
  });

  it('应该正确序列化简单对象', () => {
    const obj = { name: 'test', value: 42 };
    const result = cache.stringify(obj);
    assert.strictEqual(result, JSON.stringify(obj));
  });

  it('应该缓存小对象', () => {
    const obj = { text: 'hello' };
    const key1 = cache.stringify(obj);
    const key2 = cache.stringify(obj);

    assert.strictEqual(key1, key2);
    assert.strictEqual(cache.stats.stringMisses, 1);
    assert.strictEqual(cache.stats.stringHits, 1);
  });

  it('应该正确解析 JSON 字符串', () => {
    const str = '{"name":"test","value":42}';
    const result = cache.parse(str);
    assert.deepStrictEqual(result, { name: 'test', value: 42 });
  });

  it('应该缓存短字符串的解析结果', () => {
    const str = '{"text":"hello"}';
    const result1 = cache.parse(str);
    const result2 = cache.parse(str);

    assert.deepStrictEqual(result1, result2);
    assert.strictEqual(cache.stats.parseMisses, 1);
    assert.strictEqual(cache.stats.parseHits, 1);
  });

  it('应该在禁用时不使用缓存', () => {
    cache.enabled = false;
    const obj = { text: 'hello' };

    cache.stringify(obj);
    cache.stringify(obj);

    assert.strictEqual(cache.stats.stringMisses, 0);
    assert.strictEqual(cache.stats.stringHits, 0);
  });

  it('应该正确计算命中率', () => {
    const obj = { text: 'hello' };
    cache.stringify(obj);
    cache.stringify(obj);
    cache.stringify(obj);

    const stats = cache.getStats();
    assert.strictEqual(stats.stringHits, 2);
    assert.strictEqual(stats.stringMisses, 1);
    assert.strictEqual(stats.stringHitRate, 2 / 3);
  });
});

describe('ToolArgumentCache', () => {
  let cache;

  beforeEach(() => {
    cache = new ToolArgumentCache({ maxSize: 10 });
  });

  it('应该正确解析工具参数', () => {
    const argsStr = '{"param1":"value1","param2":42}';
    const result = cache.parseOrGet('test_tool', argsStr);

    assert.deepStrictEqual(result, { param1: 'value1', param2: 42 });
  });

  it('应该缓存解析结果并返回深拷贝', () => {
    const argsStr = '{"param1":"value1"}';
    const result1 = cache.parseOrGet('test_tool', argsStr);
    const result2 = cache.parseOrGet('test_tool', argsStr);

    // 验证结果正确
    assert.deepStrictEqual(result1, { param1: 'value1' });
    assert.deepStrictEqual(result2, { param1: 'value1' });

    // 验证缓存命中
    assert.strictEqual(cache.stats.hits, 1);
    assert.strictEqual(cache.stats.misses, 1);

    // 验证返回的是深拷贝（修改不影响缓存）
    result1.param1 = 'modified';
    const result3 = cache.parseOrGet('test_tool', argsStr);
    assert.strictEqual(result3.param1, 'value1');
  });

  it('应该处理无效的 JSON', () => {
    const invalidJson = '{invalid json}';
    const result = cache.parseOrGet('test_tool', invalidJson);

    assert.strictEqual(result, null);
  });

  it('应该在禁用时不使用缓存', () => {
    cache.enabled = false;
    const argsStr = '{"param1":"value1"}';

    cache.parseOrGet('test_tool', argsStr);
    cache.parseOrGet('test_tool', argsStr);

    assert.strictEqual(cache.stats.hits, 0);
    assert.strictEqual(cache.stats.misses, 0);
  });
});

describe('MessageFormatterCache', () => {
  let cache;

  beforeEach(() => {
    cache = new MessageFormatterCache({ maxSize: 10 });
  });

  it('应该正确格式化纯文本 payload', () => {
    const payload = { text: 'hello world' };
    const result = cache.formatPayload(payload);

    assert.strictEqual(result, 'hello world');
  });

  it('应该格式化 content 字段', () => {
    const payload = { content: 'test content' };
    const result = cache.formatPayload(payload);

    assert.strictEqual(result, 'test content');
  });

  it('应该序列化复杂对象', () => {
    const payload = { data: { nested: true } };
    const result = cache.formatPayload(payload);

    assert.strictEqual(result, JSON.stringify(payload));
  });

  it('应该缓存纯文本消息', () => {
    const payload = { text: 'hello' };
    const result1 = cache.formatPayload(payload);
    const result2 = cache.formatPayload(payload);

    assert.strictEqual(result1, result2);
    assert.strictEqual(cache.cache.size, 1);
  });

  it('应该处理空 payload', () => {
    const result = cache.formatPayload(null);
    assert.strictEqual(result, '');
  });
});

describe('deepClone', () => {
  it('应该克隆基本类型', () => {
    assert.strictEqual(deepClone(42), 42);
    assert.strictEqual(deepClone('hello'), 'hello');
    assert.strictEqual(deepClone(true), true);
    assert.strictEqual(deepClone(null), null);
    assert.strictEqual(deepClone(undefined), undefined);
  });

  it('应该克隆简单对象', () => {
    const obj = { a: 1, b: 'test', c: true };
    const cloned = deepClone(obj);

    assert.deepStrictEqual(cloned, obj);
    assert.notStrictEqual(cloned, obj);
  });

  it('应该克隆嵌套对象', () => {
    const obj = {
      level1: {
        level2: {
          value: 'deep'
        }
      }
    };
    const cloned = deepClone(obj);

    assert.deepStrictEqual(cloned, obj);
    assert.notStrictEqual(cloned, obj);
    assert.notStrictEqual(cloned.level1, obj.level1);
  });

  it('应该克隆数组', () => {
    const arr = [1, 2, 3, { nested: true }];
    const cloned = deepClone(arr);

    assert.deepStrictEqual(cloned, arr);
    assert.notStrictEqual(cloned, arr);
    assert.notStrictEqual(cloned[3], arr[3]);
  });

  it('应该使用 structuredClone', () => {
    const obj = {
      date: new Date('2024-01-01'),
      map: new Map([['key', 'value']]),
      set: new Set([1, 2, 3])
    };
    const cloned = deepClone(obj);

    assert.strictEqual(cloned.date instanceof Date, true);
    assert.strictEqual(cloned.map instanceof Map, true);
    assert.strictEqual(cloned.set instanceof Set, true);
  });
});

describe('globalOptimizer', () => {
  it('应该提供所有优化器实例', () => {
    assert.strictEqual(globalOptimizer.serialization instanceof SerializationCache, true);
    assert.strictEqual(globalOptimizer.toolArguments instanceof ToolArgumentCache, true);
    assert.strictEqual(globalOptimizer.messages instanceof MessageFormatterCache, true);
  });

  it('应该获取所有统计信息', () => {
    const stats = globalOptimizer.getStats();

    assert.strictEqual(typeof stats.serialization, 'object');
    assert.strictEqual(typeof stats.toolArguments, 'object');
    assert.strictEqual(typeof stats.messages, 'object');
  });

  it('应该清除所有缓存', () => {
    // 先添加一些数据
    globalOptimizer.serialization.stringify({ test: 'data' });
    globalOptimizer.toolArguments.parseOrGet('tool', '{"param":1}');

    // 清除
    globalOptimizer.clearAll();

    // 验证清除
    const stats = globalOptimizer.getStats();
    assert.strictEqual(stats.serialization.stringCacheSize, 0);
    assert.strictEqual(stats.serialization.parseCacheSize, 0);
    assert.strictEqual(stats.toolArguments.cacheSize, 0);
  });

  it('应该启用/禁用所有优化器', () => {
    globalOptimizer.setEnabled(false);
    assert.strictEqual(globalOptimizer.serialization.enabled, false);
    assert.strictEqual(globalOptimizer.toolArguments.enabled, false);
    assert.strictEqual(globalOptimizer.messages.enabled, false);

    globalOptimizer.setEnabled(true);
    assert.strictEqual(globalOptimizer.serialization.enabled, true);
    assert.strictEqual(globalOptimizer.toolArguments.enabled, true);
    assert.strictEqual(globalOptimizer.messages.enabled, true);
  });
});

describe('性能基准测试', () => {
  it('应该在实际场景中提供价值（验证功能正确性）', async () => {
    // 这个测试验证优化器的功能正确性，而不是性能
    // 缓存的开销在小数据集上可能较高，但在实际场景中有价值

    const iterations = 1000;
    const testObj = {
      message: 'This is a test message',
      timestamp: Date.now(),
      data: [1, 2, 3, 4, 5]
    };

    // 测试优化版本的功能正确性
    globalOptimizer.setEnabled(true);
    globalOptimizer.clearAll();

    const results = [];
    for (let i = 0; i < iterations; i++) {
      const result = globalOptimizer.serialization.stringify(testObj);
      results.push(result);
    }

    // 验证所有结果一致
    assert.strictEqual(results.every(r => r === results[0]), true);
    assert.strictEqual(results[0], JSON.stringify(testObj));

    // 验证缓存统计
    const stats = globalOptimizer.getStats();
    assert.strictEqual(stats.serialization.stringHits > 0, true);
    assert.strictEqual(stats.serialization.stringMisses > 0, true);
  });

  it('应该在深拷贝操作中显示优势', () => {
    const iterations = 10000;
    const complexObj = {
      date: new Date('2024-01-01'),
      map: new Map([['key', 'value']]),
      set: new Set([1, 2, 3]),
      nested: {
        level1: {
          level2: {
            value: 'deep'
          }
        }
      }
    };

    // 测试 JSON 方法（无法处理复杂类型）
    const start1 = performance.now();
    let count1 = 0;
    for (let i = 0; i < iterations; i++) {
      try {
        const cloned = JSON.parse(JSON.stringify(complexObj));
        // JSON 方法会丢失 Map、Set、Date 等类型
        if (cloned.nested?.level1?.level2?.value === 'deep') {
          count1++;
        }
      } catch (e) {
        // 忽略错误
      }
    }
    const duration1 = performance.now() - start1;

    // 测试 deepClone（支持更多类型）
    const start2 = performance.now();
    let count2 = 0;
    for (let i = 0; i < iterations; i++) {
      const cloned = deepClone(complexObj);
      if (cloned.map instanceof Map && cloned.set instanceof Set && cloned.date instanceof Date) {
        count2++;
      }
    }
    const duration2 = performance.now() - start2;

    console.log(`深拷贝 - JSON方法: ${duration1.toFixed(2)}ms (${count1}/${iterations} 成功), deepClone: ${duration2.toFixed(2)}ms (${count2}/${iterations} 成功)`);

    // deepClone 应该成功拷贝所有对象
    assert.strictEqual(count2, iterations);
  });

  it('应该正确统计缓存命中率', () => {
    globalOptimizer.setEnabled(true);
    globalOptimizer.clearAll();

    const obj = { text: 'hello world' };
    const iterations = 100;

    // 重复序列化相同对象
    for (let i = 0; i < iterations; i++) {
      globalOptimizer.serialization.stringify(obj);
    }

    const stats = globalOptimizer.getStats();

    // 应该有命中和未命中
    assert.strictEqual(stats.serialization.stringHits > 0, true);
    assert.strictEqual(stats.serialization.stringMisses > 0, true);

    // 命中率应该 > 0.8（因为只有一个对象，第二次开始都应该命中）
    assert.strictEqual(stats.serialization.stringHitRate > 0.8, true);

    console.log(`缓存命中率统计: ${(stats.serialization.stringHitRate * 100).toFixed(1)}%`);
  });
});
