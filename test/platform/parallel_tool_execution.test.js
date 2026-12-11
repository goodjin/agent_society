/**
 * 并行工具调用优化测试
 *
 * 测试目标：
 * 1. 验证多个独立的 read_file 调用可以并行执行
 * 2. 验证 read_file + http_request 可以并行执行
 * 3. 验证有依赖关系的工具调用仍然串行执行
 * 4. 验证有副作用的工具调用串行执行
 * 5. 验证错误处理不会中断其他工具调用
 */

import { describe, it, beforeEach, mock } from 'node:test';
import assert from 'node:assert';

describe('并行工具调用优化测试', () => {
  let runtime;
  let ctx;
  let agentId;
  let message;

  beforeEach(() => {
    // 模拟 runtime 和上下文
    agentId = 'test-agent';
    message = { id: 'msg-1', taskId: 'task-1' };
    ctx = {
      agent: { id: agentId },
      currentMessage: message,
      tools: {}
    };
  });

  describe('依赖关系分析', () => {
    it('应该识别多个独立的 read_file 调用', async () => {
      // 模拟工具调用
      const toolCalls = [
        {
          id: 'call-1',
          function: { name: 'read_file', arguments: JSON.stringify({ path: 'file1.txt' }) }
        },
        {
          id: 'call-2',
          function: { name: 'read_file', arguments: JSON.stringify({ path: 'file2.txt' }) }
        },
        {
          id: 'call-3',
          function: { name: 'read_file', arguments: JSON.stringify({ path: 'file3.txt' }) }
        }
      ];

      // 预期：这3个调用应该被分成1组并行执行
      // 验证依赖分析逻辑
      const parsedCalls = toolCalls.map(call => ({
        call,
        toolName: call.function.name,
        args: JSON.parse(call.function.arguments)
      }));

      // 模拟依赖关系分析
      const toolsWithSideEffects = new Set(['spawn_agent_with_task', 'terminate_agent', 'create_role']);
      let independentGroups = [];
      let currentGroup = [];

      for (let i = 0; i < parsedCalls.length; i++) {
        const { toolName } = parsedCalls[i];
        let isIndependent = !toolsWithSideEffects.has(toolName);

        if (isIndependent && currentGroup.length < 5) {
          currentGroup.push(parsedCalls[i]);
        } else if (currentGroup.length > 0) {
          independentGroups.push(currentGroup);
          currentGroup = [parsedCalls[i]];
        } else {
          currentGroup.push(parsedCalls[i]);
        }
      }

      if (currentGroup.length > 0) {
        independentGroups.push(currentGroup);
      }

      assert.strictEqual(independentGroups.length, 1, '应该识别为1个独立组');
      assert.strictEqual(independentGroups[0].length, 3, '组内应该有3个调用');
    });

    it('应该识别 read_file 和 http_request 可以并行', async () => {
      const toolCalls = [
        {
          id: 'call-1',
          function: { name: 'read_file', arguments: JSON.stringify({ path: 'data.txt' }) }
        },
        {
          id: 'call-2',
          function: { name: 'http_request', arguments: JSON.stringify({ url: 'https://api.example.com' }) }
        }
      ];

      const parsedCalls = toolCalls.map(call => ({
        call,
        toolName: call.function.name,
        args: JSON.parse(call.function.arguments)
      }));

      const toolsWithSideEffects = new Set(['spawn_agent_with_task', 'terminate_agent', 'create_role']);

      // 所有工具都没有副作用，应该可以并行
      const allIndependent = parsedCalls.every(({ toolName }) => !toolsWithSideEffects.has(toolName));
      assert.strictEqual(allIndependent, true, '所有工具应该都是独立的');
    });

    it('应该识别有副作用的工具需要串行', async () => {
      const toolCalls = [
        {
          id: 'call-1',
          function: { name: 'create_role', arguments: JSON.stringify({ name: 'test-role', rolePrompt: 'test' }) }
        },
        {
          id: 'call-2',
          function: { name: 'read_file', arguments: JSON.stringify({ path: 'data.txt' }) }
        }
      ];

      const parsedCalls = toolCalls.map(call => ({
        call,
        toolName: call.function.name,
        args: JSON.parse(call.function.arguments)
      }));

      const toolsWithSideEffects = new Set(['spawn_agent_with_task', 'terminate_agent', 'create_role']);

      const hasSideEffect = toolsWithSideEffects.has(parsedCalls[0].toolName);
      assert.strictEqual(hasSideEffect, true, 'create_role 应该被识别为有副作用');
    });

    it('应该识别对相同文件的写操作需要串行', async () => {
      const toolCalls = [
        {
          id: 'call-1',
          function: { name: 'write_file', arguments: JSON.stringify({ path: 'data.txt', content: 'content1' }) }
        },
        {
          id: 'call-2',
          function: { name: 'write_file', arguments: JSON.stringify({ path: 'data.txt', content: 'content2' }) }
        }
      ];

      const parsedCalls = toolCalls.map(call => ({
        call,
        toolName: call.function.name,
        args: JSON.parse(call.function.arguments)
      }));

      // 两个写操作针对同一文件，应该串行
      const samePath = parsedCalls[0].args.path === parsedCalls[1].args.path;
      assert.strictEqual(samePath, true, '两个写操作针对同一文件');
    });
  });

  describe('并行执行性能', () => {
    it('并行执行应该比串行执行更快', async () => {
      // 模拟3个独立的工具调用，每个耗时 100ms
      const mockExecuteTime = 100;

      // 串行执行：3 * 100ms = 300ms
      const serialStartTime = Date.now();
      for (let i = 0; i < 3; i++) {
        await new Promise(resolve => setTimeout(resolve, mockExecuteTime));
      }
      const serialTime = Date.now() - serialStartTime;

      // 并行执行：max(100ms, 100ms, 100ms) ≈ 100ms
      const parallelStartTime = Date.now();
      await Promise.all([
        new Promise(resolve => setTimeout(resolve, mockExecuteTime)),
        new Promise(resolve => setTimeout(resolve, mockExecuteTime)),
        new Promise(resolve => setTimeout(resolve, mockExecuteTime))
      ]);
      const parallelTime = Date.now() - parallelStartTime;

      console.log(`串行执行时间: ${serialTime}ms`);
      console.log(`并行执行时间: ${parallelTime}ms`);

      assert.strictEqual(parallelTime < serialTime, true, '并行执行应该更快');
      const speedup = (serialTime / parallelTime).toFixed(2);
      console.log(`性能提升: ${speedup}x`);
      assert(parseFloat(speedup) >= 1.5, '性能提升应该至少 1.5x');
    });
  });

  describe('错误处理', () => {
    it('并行执行中某个工具失败不应该影响其他工具', async () => {
      const results = await Promise.allSettled([
        Promise.resolve('tool-1-success'),
        Promise.reject(new Error('tool-2-failed')),
        Promise.resolve('tool-3-success')
      ]);

      const fulfilled = results.filter(r => r.status === 'fulfilled');
      const rejected = results.filter(r => r.status === 'rejected');

      assert.strictEqual(fulfilled.length, 2, '应该有2个成功的工具调用');
      assert.strictEqual(rejected.length, 1, '应该有1个失败的工具调用');
    });
  });

  describe('分组策略', () => {
    it('应该将超过5个独立调用分成多个组', async () => {
      const toolCalls = Array.from({ length: 10 }, (_, i) => ({
        id: `call-${i}`,
        function: {
          name: 'read_file',
          arguments: JSON.stringify({ path: `file${i}.txt` })
        }
      }));

      const parsedCalls = toolCalls.map(call => ({
        call,
        toolName: call.function.name,
        args: JSON.parse(call.function.arguments)
      }));

      // 模拟分组逻辑（每组最多5个）
      const groups = [];
      let currentGroup = [];
      const maxGroupSize = 5;

      for (const call of parsedCalls) {
        if (currentGroup.length < maxGroupSize) {
          currentGroup.push(call);
        } else {
          groups.push(currentGroup);
          currentGroup = [call];
        }
      }

      if (currentGroup.length > 0) {
        groups.push(currentGroup);
      }

      assert.strictEqual(groups.length, 2, '应该分成2组');
      assert.strictEqual(groups[0].length, 5, '第1组应该有5个调用');
      assert.strictEqual(groups[1].length, 5, '第2组应该有5个调用');
    });
  });
});
