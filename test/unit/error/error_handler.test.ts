/**
 * T-036-02: 错误捕获系统单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  GlobalErrorHandler,
  asyncWrapper,
  syncWrapper,
  withErrorHandling,
  safeAsync,
  safeSync,
  ValidationError,
  NetworkError
} from '../../src/platform/utils/error/index.js';

describe('GlobalErrorHandler', () => {
  let handler: GlobalErrorHandler;

  beforeEach(() => {
    handler = new GlobalErrorHandler({
      enableUncaughtExceptionHandler: false, // 避免测试时退出进程
      enableUnhandledRejectionHandler: false
    });
  });

  afterEach(() => {
    handler.clearErrorLog();
  });

  it('should handle errors', () => {
    const error = new ValidationError('Test error');
    handler.handle(error);

    const logs = handler.getErrorLog();
    expect(logs).toHaveLength(1);
    expect(logs[0].error).toBe(error);
  });

  it('should handle async errors', async () => {
    const error = new ValidationError('Test error');
    await handler.handleAsync(error);

    const logs = handler.getErrorLog();
    expect(logs).toHaveLength(1);
  });

  it('should normalize non-Error objects', () => {
    handler.handle('Unknown error');

    const logs = handler.getErrorLog();
    expect(logs).toHaveLength(1);
    expect(logs[0].error).toBeInstanceOf(ValidationError);
  });

  it('should limit error log size', () => {
    for (let i = 0; i < 1500; i++) {
      handler.handle(new Error(`Error ${i}`));
    }

    const logs = handler.getErrorLog();
    expect(logs.length).toBeLessThanOrEqual(1000);
  });

  it('should clear error log', () => {
    handler.handle(new Error('Test'));
    handler.clearErrorLog();

    const logs = handler.getErrorLog();
    expect(logs).toHaveLength(0);
  });
});

describe('asyncWrapper', () => {
  it('should wrap async function and handle errors', async () => {
    let errorHandlerCalled = false;
    const fn = async () => {
      throw new Error('Async error');
    };

    const wrapped = asyncWrapper(fn, (error) => {
      errorHandlerCalled = true;
      expect(error.message).toBe('Async error');
    });

    await expect(wrapped()).rejects.toThrow('Async error');
    expect(errorHandlerCalled).toBe(true);
  });

  it('should pass through successful results', async () => {
    const fn = async () => 'success';
    const wrapped = asyncWrapper(fn);

    const result = await wrapped();
    expect(result).toBe('success');
  });
});

describe('syncWrapper', () => {
  it('should wrap sync function and handle errors', () => {
    let errorHandlerCalled = false;
    const fn = () => {
      throw new Error('Sync error');
    };

    const wrapped = syncWrapper(fn, (error) => {
      errorHandlerCalled = true;
      expect(error.message).toBe('Sync error');
    });

    expect(() => wrapped()).toThrow('Sync error');
    expect(errorHandlerCalled).toBe(true);
  });

  it('should pass through successful results', () => {
    const fn = () => 'success';
    const wrapped = syncWrapper(fn);

    const result = wrapped();
    expect(result).toBe('success');
  });
});

describe('withErrorHandling', () => {
  it('should handle Promise errors', async () => {
    let errorHandlerCalled = false;
    const promise = Promise.reject(new Error('Promise error'));

    const handled = withErrorHandling(promise, (error) => {
      errorHandlerCalled = true;
      expect(error.message).toBe('Promise error');
    });

    await expect(handled).rejects.toThrow('Promise error');
    expect(errorHandlerCalled).toBe(true);
  });

  it('should pass through successful Promise results', async () => {
    const promise = Promise.resolve('success');
    const handled = withErrorHandling(promise);

    const result = await handled;
    expect(result).toBe('success');
  });
});

describe('safeAsync', () => {
  it('should return default value on error', async () => {
    const fn = async () => {
      throw new Error('Error');
    };

    const safe = safeAsync(fn, 'default');
    const result = await safe();

    expect(result).toBe('default');
  });

  it('should return result on success', async () => {
    const fn = async () => 'success';
    const safe = safeAsync(fn, 'default');

    const result = await safe();
    expect(result).toBe('success');
  });
});

describe('safeSync', () => {
  it('should return default value on error', () => {
    const fn = () => {
      throw new Error('Error');
    };

    const safe = safeSync(fn, 'default');
    const result = safe();

    expect(result).toBe('default');
  });

  it('should return result on success', () => {
    const fn = () => 'success';
    const safe = safeSync(fn, 'default');

    const result = safe();
    expect(result).toBe('success');
  });
});
