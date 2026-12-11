/**
 * T-036-05: 错误响应系统单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  ResponseFormatter,
  ErrorLogger,
  HTTPResponse,
  ErrorCode,
  ErrorMessages,
  StatusCodeMap,
  globalFormatter,
  globalErrorLogger,
  formatError,
  formatSuccess,
  logError,
  getErrorMessage,
  getHttpStatusCode,
  type ErrorResponse,
  type SuccessResponse,
  ValidationError,
  AuthenticationError,
  NotFoundError
} from '../../src/platform/utils/error/index.js';

describe('ResponseFormatter', () => {
  let formatter: ResponseFormatter;

  beforeEach(() => {
    formatter = new ResponseFormatter({
      environment: 'development'
    });
  });

  describe('formatError', () => {
    it('should format BaseError', () => {
      const error = new ValidationError('Invalid input');
      const response = formatter.formatError(error);

      expect(response.success).toBe(false);
      expect(response.error.code).toBe('VALIDATION_ERROR');
      expect(response.error.message).toBe('Invalid input');
      expect(response.error.errorId).toBeDefined();
      expect(response.error.timestamp).toBeDefined();
    });

    it('should include stack trace in development', () => {
      const error = new ValidationError('Invalid input');
      const response = formatter.formatError(error);

      expect(response.stack).toBeDefined();
    });

    it('should not include stack trace in production', () => {
      const prodFormatter = new ResponseFormatter({
        environment: 'production'
      });

      const error = new ValidationError('Invalid input');
      const response = prodFormatter.formatError(error);

      expect(response.stack).toBeUndefined();
    });

    it('should include details in development', () => {
      const error = new ValidationError('Invalid input');
      const response = formatter.formatError(error);

      expect(response.error.details).toBeDefined();
      expect(response.error.details?.category).toBeDefined();
      expect(response.error.details?.severity).toBeDefined();
    });

    it('should include requestId', () => {
      const error = new ValidationError('Invalid input');
      const response = formatter.formatError(error, 'req-123');

      expect(response.error.requestId).toBe('req-123');
    });

    it('should handle plain Error', () => {
      const error = new Error('Unknown error');
      const response = formatter.formatError(error);

      expect(response.success).toBe(false);
      expect(response.error.code).toBe('UNKNOWN_ERROR');
      expect(response.error.message).toBe('Unknown error');
    });
  });

  describe('formatSuccess', () => {
    it('should format success response', () => {
      const response = formatter.formatSuccess({ id: 123 }, 'Success');

      expect(response.success).toBe(true);
      expect(response.data).toEqual({ id: 123 });
      expect(response.message).toBe('Success');
    });

    it('should include requestId', () => {
      const response = formatter.formatSuccess({ id: 123 }, undefined, 'req-123');

      expect(response.requestId).toBe('req-123');
    });

    it('should not require message', () => {
      const response = formatter.formatSuccess({ id: 123 });

      expect(response.success).toBe(true);
      expect(response.data).toEqual({ id: 123 });
      expect(response.message).toBeUndefined();
    });
  });
});

describe('ErrorLogger', () => {
  let logger: ErrorLogger;

  beforeEach(() => {
    logger = new ErrorLogger();
  });

  afterEach(() => {
    logger.clearLogs();
  });

  it('should log error', async () => {
    const error = new ValidationError('Test error');

    await logger.logError(error, { userId: '123' });

    const logs = logger.getLogs();
    expect(logs).toHaveLength(1);
    expect(logs[0].error).toBe(error);
    expect(logs[0].context).toEqual({ userId: '123' });
  });

  it('should limit log size', async () => {
    for (let i = 0; i < 15000; i++) {
      await logger.logError(new ValidationError(`Error ${i}`));
    }

    const logs = logger.getLogs();
    expect(logs.length).toBeLessThanOrEqual(10000);
  });

  it('should clear logs', async () => {
    await logger.logError(new ValidationError('Test error'));
    logger.clearLogs();

    const logs = logger.getLogs();
    expect(logs).toHaveLength(0);
  });

  it('should get logs with limit', async () => {
    for (let i = 0; i < 10; i++) {
      await logger.logError(new ValidationError(`Error ${i}`));
    }

    const logs = logger.getLogs(5);
    expect(logs.length).toBeLessThanOrEqual(5);
  });
});

describe('HTTPResponse', () => {
  it('should send error response', () => {
    const res = {
      status: (code: number) => ({
        json: (data: any) => ({ code, data })
      })
    };

    const error = new ValidationError('Invalid input');
    const result = HTTPResponse.sendError(res, error, 'req-123');

    expect(result.code).toBe(400);
    expect(result.data.success).toBe(false);
    expect(result.data.error.code).toBe('VALIDATION_ERROR');
    expect(result.data.error.requestId).toBe('req-123');
  });

  it('should send success response', () => {
    const res = {
      status: (code: number) => ({
        json: (data: any) => ({ code, data })
      })
    };

    const result = HTTPResponse.sendSuccess(res, { id: 123 }, 'Success', 'req-123');

    expect(result.code).toBe(200);
    expect(result.data.success).toBe(true);
    expect(result.data.data).toEqual({ id: 123 });
    expect(result.data.message).toBe('Success');
    expect(result.data.requestId).toBe('req-123');
  });
});

describe('Error Codes and Messages', () => {
  it('should have error codes for all error types', () => {
    expect(ErrorCode.VALIDATION_ERROR).toBe('2000');
    expect(ErrorCode.AUTHENTICATION_ERROR).toBe('3000');
    expect(ErrorCode.NOT_FOUND).toBe('4000');
    expect(ErrorCode.NETWORK_ERROR).toBe('6000');
    expect(ErrorCode.DATABASE_ERROR).toBe('7000');
  });

  it('should have error messages for all error codes', () => {
    expect(ErrorMessages[ErrorCode.VALIDATION_ERROR]).toBe('Validation failed');
    expect(ErrorMessages[ErrorCode.AUTHENTICATION_ERROR]).toBe('Authentication failed');
    expect(ErrorMessages[ErrorCode.NOT_FOUND]).toBe('Resource not found');
  });

  it('should have status code mappings', () => {
    expect(StatusCodeMap[ErrorCode.VALIDATION_ERROR]).toBe(400);
    expect(StatusCodeMap[ErrorCode.AUTHENTICATION_ERROR]).toBe(401);
    expect(StatusCodeMap[ErrorCode.NOT_FOUND]).toBe(404);
    expect(StatusCodeMap[ErrorCode.INTERNAL_ERROR]).toBe(500);
  });
});

describe('Global Instances and Shortcuts', () => {
  it('should export global formatter', () => {
    expect(globalFormatter).toBeInstanceOf(ResponseFormatter);
  });

  it('should export global error logger', () => {
    expect(globalErrorLogger).toBeInstanceOf(ErrorLogger);
  });

  it('formatError shortcut should work', () => {
    const error = new ValidationError('Test error');
    const response = formatError(error);

    expect(response.success).toBe(false);
    expect(response.error.code).toBe('VALIDATION_ERROR');
  });

  it('formatSuccess shortcut should work', () => {
    const response = formatSuccess({ id: 123 }, 'Success');

    expect(response.success).toBe(true);
    expect(response.data).toEqual({ id: 123 });
  });

  it('logError shortcut should work', async () => {
    const error = new ValidationError('Test error');

    await logError(error, { userId: '123' });

    const logs = globalErrorLogger.getLogs();
    expect(logs.length).toBeGreaterThan(0);
    globalErrorLogger.clearLogs();
  });

  it('getErrorMessage shortcut should work', () => {
    const message = getErrorMessage(ErrorCode.VALIDATION_ERROR);

    expect(message).toBe('Validation failed');
  });

  it('getStatusCode shortcut should work', () => {
    const statusCode = getHttpStatusCode(ErrorCode.VALIDATION_ERROR);

    expect(statusCode).toBe(400);
  });
});

describe('Integration Tests', () => {
  it('should handle complete error flow', async () => {
    // 1. Create error
    const error = new ValidationError('Invalid email format', { field: 'email' });

    // 2. Log error
    await logError(error, { userId: '123' });

    // 3. Format error response
    const response = formatError(error, 'req-123');

    // Verify
    expect(response.success).toBe(false);
    expect(response.error.code).toBe('VALIDATION_ERROR');
    expect(response.error.message).toBe('Invalid email format');
    expect(response.error.requestId).toBe('req-123');

    // Clear logs
    globalErrorLogger.clearLogs();
  });

  it('should handle complete success flow', () => {
    // Format success response
    const response = formatSuccess({ id: 123 }, 'User created', 'req-123');

    // Verify
    expect(response.success).toBe(true);
    expect(response.data).toEqual({ id: 123 });
    expect(response.message).toBe('User created');
    expect(response.requestId).toBe('req-123');
  });

  it('should handle different error types', () => {
    const errors = [
      new ValidationError('Validation error'),
      new AuthenticationError('Auth failed'),
      new NotFoundError('Not found')
    ];

    const responses = errors.map(e => formatError(e));

    expect(responses[0].error.code).toBe('VALIDATION_ERROR');
    expect(responses[1].error.code).toBe('AUTHENTICATION_ERROR');
    expect(responses[2].error.code).toBe('NOT_FOUND');

    expect(responses[0].error.message).toBe('Validation error');
    expect(responses[1].error.message).toBe('Auth failed');
    expect(responses[2].error.message).toBe('Not found');
  });
});
