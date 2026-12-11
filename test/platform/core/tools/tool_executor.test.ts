/**
 * ToolExecutor 单元测试
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ToolExecutor,
  createToolExecutor,
  ExecuteOptions,
  ExecuteResult,
  ValidationResult,
  ToolPermissionChecker
} from '../../../src/platform/core/tools/tool_executor';
import {
  ToolFinder,
  createToolFinder
} from '../../../src/platform/core/tools/tool_finder';
import {
  ToolRegistrar,
  createToolRegistrar
} from '../../../src/platform/core/tools/tool_registrar';

describe('ToolExecutor', () => {
  let registrar: ToolRegistrar;
  let finder: ToolFinder;
  let executor: ToolExecutor;

  beforeEach(() => {
    registrar = createToolRegistrar();
    finder = createToolFinder(registrar);
    executor = createToolExecutor(finder);

    // 注册一些测试工具
    registrar.register('syncTool', (args: any) => {
      return args.result * 2;
    }, {
      parameters: {
        type: 'object',
        properties: {
          result: { type: 'number', required: true }
        }
      }
    });

    registrar.register('asyncTool', async (args: any) => {
      await new Promise(resolve => setTimeout(resolve, 10));
      return args.result * 2;
    });

    registrar.register('errorTool', () => {
      throw new Error('Tool execution failed');
    });

    registrar.register('timeoutTool', () => {
      return new Promise(resolve => setTimeout(resolve, 10000)); // 10 秒
    });
  });

  afterEach(() => {
    executor.dispose();
    finder.dispose();
    registrar.dispose();
  });

  describe('工具执行', () => {
    it('应该能够执行同步工具', async () => {
      const result = await executor.execute('syncTool', { result: 5 });

      expect(result.success).toBe(true);
      expect(result.data).toBe(10);
      expect(result.duration).toBeGreaterThan(0);
      expect(result.toolName).toBe('syncTool');
    });

    it('应该能够执行异步工具', async () => {
      const result = await executor.execute('asyncTool', { result: 5 });

      expect(result.success).toBe(true);
      expect(result.data).toBe(10);
      expect(result.duration).toBeGreaterThan(0);
    });

    it('执行不存在的工具应该返回失败', async () => {
      const result = await executor.execute('nonexistent', {});

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.error?.message).toContain('not found');
      expect(result.toolName).toBe('nonexistent');
    });

    it('执行出错应该返回失败结果', async () => {
      const result = await executor.execute('errorTool', {});

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.error?.message).toBe('Tool execution failed');
      expect(result.duration).toBeGreaterThan(0);
    });

    it('超时应该返回失败结果', async () => {
      const result = await executor.execute('timeoutTool', {}, { timeout: 100 });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.error?.message).toContain('timeout');
    });

    it('应该支持自定义超时时间', async () => {
      const fastTool = () => 'fast';
      registrar.register('fastTool', fastTool);

      const result = await executor.execute('fastTool', {}, { timeout: 5000 });

      expect(result.success).toBe(true);
      expect(result.data).toBe('fast');
    });

    it('应该支持上下文传递', async () => {
      let capturedContext: any;

      registrar.register('contextTool', (args: any, context?: any) => {
        capturedContext = context;
        return context;
      });

      const context = { userId: 'test', action: 'execute' };
      const result = await executor.execute('contextTool', {}, { context });

      expect(result.success).toBe(true);
      expect(result.data).toEqual(context);
    });

    it('应该支持禁用参数验证', async () => {
      const toolWithSchema = () => 'valid';
      registrar.register('toolWithSchema', toolWithSchema, {
        parameters: {
          type: 'object',
          properties: {
            requiredField: { type: 'string', required: true }
          }
        }
      });

      const result = await executor.execute('toolWithSchema', {}, { validateArgs: false });

      expect(result.success).toBe(true);
      expect(result.data).toBe('valid');
    });
  });

  describe('带重试的工具执行', () => {
    it('应该能够在失败时重试', async () => {
      let attemptCount = 0;
      const flakyTool = () => {
        attemptCount++;
        if (attemptCount < 2) {
          throw new Error('Temporary error');
        }
        return 'success';
      };
      registrar.register('flakyTool', flakyTool);

      const result = await executor.executeWithRetry('flakyTool', {}, { retries: 3 });

      expect(result.success).toBe(true);
      expect(result.data).toBe('success');
      expect(result.retries).toBe(1); // 重试了 1 次
    });

    it('重试次数用尽应该返回失败', async () => {
      const alwaysFails = () => {
        throw new Error('Always fails');
      };
      registrar.register('alwaysFails', alwaysFails);

      const result = await executor.executeWithRetry('alwaysFails', {}, { retries: 2 });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.retries).toBe(2); // 重试了 2 次
    });

    it('工具不存在不应该重试', async () => {
      const result = await executor.executeWithRetry('nonexistent', {}, { retries: 5 });

      expect(result.success).toBe(false);
      expect(result.retries).toBeUndefined(); // 没有重试
    });

    it('权限错误不应该重试', async () => {
      const permissionChecker: ToolPermissionChecker = {
        checkPermission: async () => false
      };

      const executorWithPermission = createToolExecutor(finder, permissionChecker);

      const result = await executorWithPermission.executeWithRetry(
        'syncTool',
        { result: 5 },
        { retries: 3 }
      );

      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Permission denied');
      expect(result.retries).toBeUndefined(); // 没有重试

      executorWithPermission.dispose();
    });

    it('应该使用指数退避', async () => {
      const timestamps: number[] = [];
      const slowFailingTool = () => {
        timestamps.push(Date.now());
        throw new Error('Fail');
      };
      registrar.register('slowFailingTool', slowFailingTool);

      const startTime = Date.now();
      await executor.executeWithRetry('slowFailingTool', {}, { retries: 2 });

      // 检查延迟
      const delay1 = timestamps[1] - timestamps[0];
      const delay2 = timestamps[2] - timestamps[1];

      expect(delay1).toBeGreaterThan(0);
      expect(delay2).toBeGreaterThan(delay1); // 第二次延迟应该更长
    });
  });

  describe('参数验证', () => {
    it('应该验证必需参数', () => {
      const schema = {
        type: 'object',
        properties: {
          requiredField: { type: 'string', required: true }
        }
      };

      const result = executor.validateArgs(schema, {});

      expect(result.valid).toBe(false);
      expect(result.errors).toContain("Required field 'requiredField' is missing");
    });

    it('应该验证参数类型', () => {
      const schema = {
        type: 'object',
        properties: {
          numberField: { type: 'number', required: true }
        }
      };

      const result = executor.validateArgs(schema, { numberField: 'not a number' });

      expect(result.valid).toBe(false);
      expect(result.errors).toContain("Field 'numberField' must be a number");
    });

    it('应该验证枚举值', () => {
      const schema = {
        type: 'object',
        properties: {
          enumField: { type: 'string', enum: ['option1', 'option2', 'option3'] }
        }
      };

      const result = executor.validateArgs(schema, { enumField: 'invalid' });

      expect(result.valid).toBe(false);
      expect(result.errors).toContain("Field 'enumField' must be one of");
    });

    it('验证通过应该返回 true', () => {
      const schema = {
        type: 'object',
        properties: {
          stringField: { type: 'string', required: true },
          numberField: { type: 'number' }
        }
      };

      const result = executor.validateArgs(schema, {
        stringField: 'valid',
        numberField: 123
      });

      expect(result.valid).toBe(true);
      expect(result.errors).toBeUndefined();
    });

    it('空参数应该是有效的', () => {
      const result = executor.validateArgs({}, {});

      expect(result.valid).toBe(true);
    });

    it('应该验证数组类型', () => {
      const schema = {
        type: 'object',
        properties: {
          arrayField: { type: 'array', required: true }
        }
      };

      const result = executor.validateArgs(schema, { arrayField: 'not an array' });

      expect(result.valid).toBe(false);
      expect(result.errors).toContain("Field 'arrayField' must be an array");
    });

    it('应该验证布尔类型', () => {
      const schema = {
        type: 'object',
        properties: {
          boolField: { type: 'boolean', required: true }
        }
      };

      const result = executor.validateArgs(schema, { boolField: 'not a boolean' });

      expect(result.valid).toBe(false);
      expect(result.errors).toContain("Field 'boolField' must be a boolean");
    });

    it('应该允许可选字段缺失', () => {
      const schema = {
        type: 'object',
        properties: {
          requiredField: { type: 'string', required: true },
          optionalField: { type: 'string', required: false }
        }
      };

      const result = executor.validateArgs(schema, { requiredField: 'valid' });

      expect(result.valid).toBe(true);
    });
  });

  describe('执行统计', () => {
    it('应该能够获取执行统计', async () => {
      await executor.execute('syncTool', { result: 5 });

      const stats = executor.getExecutionStats();

      expect(stats.totalExecutions).toBe(1);
      expect(stats.successfulExecutions).toBe(1);
      expect(stats.failedExecutions).toBe(0);
      expect(stats.totalDuration).toBeGreaterThan(0);
      expect(stats.averageDuration).toBeGreaterThan(0);
      expect(stats.lastExecuted).toBe('syncTool');
      expect(stats.lastExecutionTime).toBeDefined();
    });

    it('应该能够统计失败执行', async () => {
      await executor.execute('nonexistent', {});

      const stats = executor.getExecutionStats();

      expect(stats.totalExecutions).toBe(1);
      expect(stats.successfulExecutions).toBe(0);
      expect(stats.failedExecutions).toBe(1);
    });

    it('应该能够按工具统计错误', async () => {
      await executor.execute('nonexistent', {});
      await executor.execute('errorTool', {});
      await executor.execute('nonexistent2', {});
      await executor.execute('errorTool', {});

      const stats = executor.getExecutionStats();

      const errorCount1 = stats.errorsByTool.get('nonexistent') || 0;
      const errorCount2 = stats.errorsByTool.get('errorTool') || 0;

      expect(errorCount1).toBe(1);
      expect(errorCount2).toBe(2);
    });

    it('应该能够重置统计信息', async () => {
      await executor.execute('syncTool', { result: 5 });

      let stats = executor.getExecutionStats();
      expect(stats.totalExecutions).toBeGreaterThan(0);

      executor.resetStats();

      stats = executor.getExecutionStats();
      expect(stats.totalExecutions).toBe(0);
      expect(stats.successfulExecutions).toBe(0);
      expect(stats.failedExecutions).toBe(0);
      expect(stats.totalDuration).toBe(0);
      expect(stats.averageDuration).toBe(0);
      expect(stats.errorsByTool.size).toBe(0);
      expect(stats.lastExecuted).toBeUndefined();
      expect(stats.lastExecutionTime).toBeUndefined();
    });

    it('应该能够计算平均执行时间', async () => {
      await executor.execute('syncTool', { result: 5 });
      await executor.execute('syncTool', { result: 10 });

      const stats = executor.getExecutionStats();

      expect(stats.averageDuration).toBe(stats.totalDuration / stats.totalExecutions);
    });
  });

  describe('权限检查', () => {
    it('应该使用权限检查器', async () => {
      const permissionChecker: ToolPermissionChecker = {
        checkPermission: async (toolName) => {
          return toolName === 'syncTool';
        }
      };

      const executorWithPermission = createToolExecutor(finder, permissionChecker);

      const result1 = await executorWithPermission.execute('syncTool', { result: 5 });
      const result2 = await executorWithPermission.execute('asyncTool', { result: 5 });

      expect(result1.success).toBe(true);
      expect(result2.success).toBe(false);
      expect(result2.error?.message).toContain('Permission denied');

      executorWithPermission.dispose();
    });

    it('应该能够设置权限检查器', async () => {
      const permissionChecker1: ToolPermissionChecker = {
        checkPermission: async () => true
      };

      const permissionChecker2: ToolPermissionChecker = {
        checkPermission: async () => false
      };

      executor.setPermissionChecker(permissionChecker1);

      let result = await executor.execute('syncTool', { result: 5 });
      expect(result.success).toBe(true);

      executor.setPermissionChecker(permissionChecker2);

      result = await executor.execute('syncTool', { result: 5 });
      expect(result.success).toBe(false);
      expect(result.error?.message).toContain('Permission denied');
    });

    it('无权限检查器时应该跳过检查', async () => {
      const result = await executor.execute('syncTool', { result: 5 });

      expect(result.success).toBe(true);
    });

    it('权限检查器检查时应该传递上下文', async () => {
      let capturedContext: any;

      const permissionChecker: ToolPermissionChecker = {
        checkPermission: async (toolName, context) => {
          capturedContext = context;
          return true;
        }
      };

      const executorWithPermission = createToolExecutor(finder, permissionChecker);

      const context = { userId: 'test', action: 'execute' };
      await executorWithPermission.execute('syncTool', { result: 5 }, { context });

      expect(capturedContext).toEqual(context);

      executorWithPermission.dispose();
    });
  });

  describe('错误处理', () => {
    it('应该包装工具执行错误', async () => {
      const result = await executor.execute('errorTool', {});

      expect(result.success).toBe(false);
      expect(result.error).toBeInstanceOf(Error);
      expect(result.error?.message).toBe('Tool execution failed');
    });

    it('应该包装超时错误', async () => {
      const result = await executor.execute('timeoutTool', {}, { timeout: 100 });

      expect(result.success).toBe(false);
      expect(result.error).toBeInstanceOf(Error);
      expect(result.error?.message).toContain('timeout');
    });

    it('应该包装工具不存在错误', async () => {
      const result = await executor.execute('nonexistent', {});

      expect(result.success).toBe(false);
      expect(result.error).toBeInstanceOf(Error);
      expect(result.error?.message).toContain('not found');
    });

    it('应该包装参数验证错误', async () => {
      registrar.register('validTool', () => 'valid', {
        parameters: {
          type: 'object',
          properties: {
            requiredField: { type: 'string', required: true }
          }
        }
      });

      const result = await executor.execute('validTool', {});

      expect(result.success).toBe(false);
      expect(result.error).toBeInstanceOf(Error);
      expect(result.error?.message).toContain('validation failed');
    });
  });

  describe('生命周期管理', () => {
    it('应该能够销毁工具执行器', () => {
      expect(executor.isDisposed()).toBe(false);

      executor.dispose();

      expect(executor.isDisposed()).toBe(true);
    });

    it('销毁后的操作应该抛出错误', async () => {
      executor.dispose();

      await expect(executor.execute('syncTool', { result: 5 })).rejects.toThrow('has been disposed');
      await expect(executor.executeWithRetry('syncTool', {})).rejects.toThrow('has been disposed');
      expect(() => executor.validateArgs({}, {})).toThrow('has been disposed');
      expect(() => executor.getExecutionStats()).toThrow('has been disposed');
      expect(() => executor.resetStats()).toThrow('has been disposed');
      expect(() => executor.setPermissionChecker(undefined)).toThrow('has been disposed');
    });

    it('重复销毁不应该抛出错误', () => {
      executor.dispose();
      expect(() => {
        executor.dispose();
      }).not.toThrow();
    });

    it('销毁后应该能够重新创建', async () => {
      executor.dispose();

      const newExecutor = createToolExecutor(finder);
      expect(newExecutor.isDisposed()).toBe(false);

      const result = await newExecutor.execute('syncTool', { result: 5 });
      expect(result.success).toBe(true);

      newExecutor.dispose();
    });
  });

  describe('工厂函数', () => {
    it('createToolExecutor 应该创建实例', () => {
      const executor = createToolExecutor(finder);

      expect(executor).toBeInstanceOf(ToolExecutor);
      expect(executor.isDisposed()).toBe(false);

      executor.dispose();
    });

    it('createToolExecutor 应该支持权限检查器', () => {
      const permissionChecker: ToolPermissionChecker = {
        checkPermission: async () => true
      };

      const executor = createToolExecutor(finder, permissionChecker);

      expect(executor).toBeInstanceOf(ToolExecutor);
      expect(executor.isDisposed()).toBe(false);

      executor.dispose();
    });
  });

  describe('边界情况', () => {
    it('应该能够处理零超时', async () => {
      const result = await executor.execute('syncTool', { result: 5 }, { timeout: 0 });

      expect(result.success).toBe(true);
      expect(result.data).toBe(10);
    });

    it('应该能够处理负超时', async () => {
      const result = await executor.execute('syncTool', { result: 5 }, { timeout: -1 });

      expect(result.success).toBe(true);
      expect(result.data).toBe(10);
    });

    it('应该能够处理零重试', async () => {
      const flakyTool = () => {
        throw new Error('Always fails');
      };
      registrar.register('flakyTool', flakyTool);

      const result = await executor.executeWithRetry('flakyTool', {}, { retries: 0 });

      expect(result.success).toBe(false);
      expect(result.retries).toBeUndefined();
    });

    it('应该能够处理大量重试', async () => {
      const flakyTool = () => {
        throw new Error('Always fails');
      };
      registrar.register('flakyTool', flakyTool);

      const result = await executor.executeWithRetry('flakyTool', {}, { retries: 10 });

      expect(result.success).toBe(false);
      expect(result.retries).toBe(10);
    });

    it('应该能够处理空参数', async () => {
      const emptyParamTool = () => 'ok';
      registrar.register('emptyParamTool', emptyParamTool);

      const result = await executor.execute('emptyParamTool', null as any);

      expect(result.success).toBe(true);
      expect(result.data).toBe('ok');
    });

    it('应该能够处理 undefined 参数', async () => {
      const undefinedParamTool = () => 'ok';
      registrar.register('undefinedParamTool', undefinedParamTool);

      const result = await executor.execute('undefinedParamTool', undefined as any);

      expect(result.success).toBe(true);
      expect(result.data).toBe('ok');
    });

    it('应该能够处理返回 undefined 的工具', async () => {
      const undefinedReturnTool = () => undefined;
      registrar.register('undefinedReturnTool', undefinedReturnTool);

      const result = await executor.execute('undefinedReturnTool', {});

      expect(result.success).toBe(true);
      expect(result.data).toBeUndefined();
    });

    it('应该能够处理返回 null 的工具', async () => {
      const nullReturnTool = () => null;
      registrar.register('nullReturnTool', nullReturnTool);

      const result = await executor.execute('nullReturnTool', {});

      expect(result.success).toBe(true);
      expect(result.data).toBeNull();
    });

    it('应该能够处理返回复杂对象的工具', async () => {
      const complexTool = () => {
        return {
          status: 'success',
          data: { message: 'Hello', items: [1, 2, 3] }
        };
      };
      registrar.register('complexTool', complexTool);

      const result = await executor.execute('complexTool', {});

      expect(result.success).toBe(true);
      expect(result.data).toEqual({
        status: 'success',
        data: { message: 'Hello', items: [1, 2, 3] }
      });
    });

    it('应该能够处理返回数组的工具', async () => {
      const arrayTool = () => [1, 2, 3, 4, 5];
      registrar.register('arrayTool', arrayTool);

      const result = await executor.execute('arrayTool', {});

      expect(result.success).toBe(true);
      expect(result.data).toEqual([1, 2, 3, 4, 5]);
    });
  });

  describe('性能测试', () => {
    it('应该能够快速执行大量工具', async () => {
      for (let i = 0; i < 100; i++) {
        registrar.register(`tool${i}`, () => i * 2);
      }

      const results = [];
      for (let i = 0; i < 100; i++) {
        const result = await executor.execute(`tool${i}`, {});
        results.push(result);
      }

      const successCount = results.filter(r => r.success).length;
      expect(successCount).toBe(100);

      const stats = executor.getExecutionStats();
      expect(stats.totalExecutions).toBe(100);
      expect(stats.successfulExecutions).toBe(100);
    });

    it('执行时间应该被正确记录', async () => {
      const slowTool = async () => {
        await new Promise(resolve => setTimeout(resolve, 100));
        return 'done';
      };
      registrar.register('slowTool', slowTool);

      const result = await executor.execute('slowTool', {});

      expect(result.duration).toBeGreaterThanOrEqual(100);
    });
  });
});
