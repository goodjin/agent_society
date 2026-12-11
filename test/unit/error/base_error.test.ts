/**
 * T-036-01: 错误类型系统单元测试
 */

import { describe, it, expect } from 'bun:test';
import {
  BaseError,
  ValidationError,
  AuthenticationError,
  AuthorizationError,
  NetworkError,
  DatabaseError,
  BusinessLogicError,
  ResourceError,
  DependencyError,
  ConfigurationError,
  SystemError,
  NotFoundError,
  TimeoutError,
  ConflictError,
  ErrorSeverity,
  ErrorCategory,
  toBaseError,
  isRetryable,
  getErrorCode,
  getStatusCode
} from '../../src/platform/utils/error/index.js';

describe('BaseError', () => {
  it('should create a base error with all properties', () => {
    const error = new BaseError(
      'Test error',
      'TEST_ERROR',
      500,
      ErrorCategory.SYSTEM,
      ErrorSeverity.HIGH,
      { key: 'value' }
    );

    expect(error.message).toBe('Test error');
    expect(error.code).toBe('TEST_ERROR');
    expect(error.statusCode).toBe(500);
    expect(error.category).toBe(ErrorCategory.SYSTEM);
    expect(error.severity).toBe(ErrorSeverity.HIGH);
    expect(error.context).toEqual({ key: 'value' });
    expect(error.errorId).toBeDefined();
    expect(error.timestamp).toBeDefined();
    expect(error.retryable).toBe(false);
  });

  it('should convert error to JSON', () => {
    const error = new BaseError(
      'Test error',
      'TEST_ERROR',
      500,
      ErrorCategory.SYSTEM,
      ErrorSeverity.HIGH
    );

    const json = error.toJSON();

    expect(json.name).toBe('BaseError');
    expect(json.code).toBe('TEST_ERROR');
    expect(json.message).toBe('Test error');
    expect(json.statusCode).toBe(500);
    expect(json.category).toBe(ErrorCategory.SYSTEM);
    expect(json.severity).toBe(ErrorSeverity.HIGH);
    expect(json.timestamp).toBeDefined();
    expect(json.errorId).toBeDefined();
  });

  it('should handle error chain with cause', () => {
    const rootError = new Error('Root error');
    const wrappedError = new BaseError(
      'Wrapped error',
      'WRAPPED_ERROR',
      500,
      ErrorCategory.SYSTEM,
      ErrorSeverity.HIGH,
      undefined,
      rootError
    );

    const chain = wrappedError.getErrorChain();
    expect(chain).toHaveLength(2);
    expect(chain[0]).toBe(wrappedError);
    expect(chain[1]).toBe(rootError);

    const rootCause = wrappedError.getRootCause();
    expect(rootCause).toBe(rootError);
  });

  it('should check error category', () => {
    const error = new BaseError(
      'Test error',
      'TEST_ERROR',
      500,
      ErrorCategory.DATABASE
    );

    expect(error.isCategory(ErrorCategory.DATABASE)).toBe(true);
    expect(error.isCategory(ErrorCategory.NETWORK)).toBe(false);
  });

  it('should check error code', () => {
    const error = new BaseError('Test error', 'TEST_ERROR');

    expect(error.isCode('TEST_ERROR')).toBe(true);
    expect(error.isCode('OTHER_ERROR')).toBe(false);
  });
});

describe('ValidationError', () => {
  it('should create validation error with correct defaults', () => {
    const error = new ValidationError('Invalid input');

    expect(error.message).toBe('Invalid input');
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.statusCode).toBe(400);
    expect(error.category).toBe(ErrorCategory.VALIDATION);
    expect(error.severity).toBe(ErrorSeverity.LOW);
    expect(error.retryable).toBe(false);
  });

  it('should accept context', () => {
    const error = new ValidationError('Invalid email', { field: 'email' });

    expect(error.context).toEqual({ field: 'email' });
  });
});

describe('AuthenticationError', () => {
  it('should create authentication error with correct defaults', () => {
    const error = new AuthenticationError();

    expect(error.code).toBe('AUTHENTICATION_ERROR');
    expect(error.statusCode).toBe(401);
    expect(error.category).toBe(ErrorCategory.AUTHENTICATION);
    expect(error.retryable).toBe(false);
  });
});

describe('AuthorizationError', () => {
  it('should create authorization error with correct defaults', () => {
    const error = new AuthorizationError();

    expect(error.code).toBe('AUTHORIZATION_ERROR');
    expect(error.statusCode).toBe(403);
    expect(error.category).toBe(ErrorCategory.AUTHORIZATION);
    expect(error.retryable).toBe(false);
  });
});

describe('NetworkError', () => {
  it('should create network error with correct defaults', () => {
    const error = new NetworkError('Connection failed');

    expect(error.code).toBe('NETWORK_ERROR');
    expect(error.statusCode).toBe(503);
    expect(error.category).toBe(ErrorCategory.NETWORK);
    expect(error.retryable).toBe(true);
  });
});

describe('DatabaseError', () => {
  it('should create database error with correct defaults', () => {
    const error = new DatabaseError('Query failed');

    expect(error.code).toBe('DATABASE_ERROR');
    expect(error.statusCode).toBe(500);
    expect(error.category).toBe(ErrorCategory.DATABASE);
    expect(error.retryable).toBe(true);
  });
});

describe('BusinessLogicError', () => {
  it('should create business logic error with correct defaults', () => {
    const error = new BusinessLogicError('Invalid operation');

    expect(error.code).toBe('BUSINESS_LOGIC_ERROR');
    expect(error.statusCode).toBe(400);
    expect(error.category).toBe(ErrorCategory.BUSINESS_LOGIC);
    expect(error.retryable).toBe(false);
  });
});

describe('ResourceError', () => {
  it('should create resource error with correct defaults', () => {
    const error = new ResourceError('Out of memory');

    expect(error.code).toBe('RESOURCE_ERROR');
    expect(error.statusCode).toBe(503);
    expect(error.category).toBe(ErrorCategory.RESOURCE);
    expect(error.retryable).toBe(true);
  });
});

describe('DependencyError', () => {
  it('should create dependency error with correct defaults', () => {
    const error = new DependencyError('Service unavailable');

    expect(error.code).toBe('DEPENDENCY_ERROR');
    expect(error.statusCode).toBe(502);
    expect(error.category).toBe(ErrorCategory.DEPENDENCY);
    expect(error.retryable).toBe(true);
  });
});

describe('ConfigurationError', () => {
  it('should create configuration error with correct defaults', () => {
    const error = new ConfigurationError('Missing config');

    expect(error.code).toBe('CONFIGURATION_ERROR');
    expect(error.statusCode).toBe(500);
    expect(error.category).toBe(ErrorCategory.CONFIGURATION);
    expect(error.severity).toBe(ErrorSeverity.CRITICAL);
    expect(error.retryable).toBe(false);
  });
});

describe('SystemError', () => {
  it('should create system error with correct defaults', () => {
    const error = new SystemError('System failure');

    expect(error.code).toBe('SYSTEM_ERROR');
    expect(error.statusCode).toBe(500);
    expect(error.category).toBe(ErrorCategory.SYSTEM);
    expect(error.severity).toBe(ErrorSeverity.CRITICAL);
    expect(error.retryable).toBe(false);
  });
});

describe('NotFoundError', () => {
  it('should create not found error with correct defaults', () => {
    const error = new NotFoundError();

    expect(error.code).toBe('NOT_FOUND');
    expect(error.statusCode).toBe(404);
    expect(error.category).toBe(ErrorCategory.BUSINESS_LOGIC);
    expect(error.retryable).toBe(false);
  });
});

describe('TimeoutError', () => {
  it('should create timeout error with correct defaults', () => {
    const error = new TimeoutError('Request timeout');

    expect(error.code).toBe('TIMEOUT_ERROR');
    expect(error.statusCode).toBe(408);
    expect(error.category).toBe(ErrorCategory.NETWORK);
    expect(error.retryable).toBe(true);
  });
});

describe('ConflictError', () => {
  it('should create conflict error with correct defaults', () => {
    const error = new ConflictError('Resource conflict');

    expect(error.code).toBe('CONFLICT_ERROR');
    expect(error.statusCode).toBe(409);
    expect(error.category).toBe(ErrorCategory.BUSINESS_LOGIC);
    expect(error.retryable).toBe(true);
  });
});

describe('Utility Functions', () => {
  describe('toBaseError', () => {
    it('should return BaseError as-is', () => {
      const baseError = new ValidationError('Test');
      const result = toBaseError(baseError);

      expect(result).toBe(baseError);
    });

    it('should convert Error to BaseError', () => {
      const error = new Error('Test error');
      const result = toBaseError(error);

      expect(result).toBeInstanceOf(BaseError);
      expect(result.message).toBe('Test error');
      expect(result.cause).toBe(error);
    });

    it('should convert unknown to BaseError', () => {
      const result = toBaseError('Unknown error');

      expect(result).toBeInstanceOf(BaseError);
      expect(result.message).toBe('Unknown error');
      expect(result.context).toEqual({ originalError: 'Unknown error' });
    });
  });

  describe('isRetryable', () => {
    it('should return true for retryable errors', () => {
      const error = new NetworkError('Test');
      expect(isRetryable(error)).toBe(true);
    });

    it('should return false for non-retryable errors', () => {
      const error = new ValidationError('Test');
      expect(isRetryable(error)).toBe(false);
    });

    it('should return false for plain Error', () => {
      const error = new Error('Test');
      expect(isRetryable(error)).toBe(false);
    });
  });

  describe('getErrorCode', () => {
    it('should return code for BaseError', () => {
      const error = new ValidationError('Test');
      expect(getErrorCode(error)).toBe('VALIDATION_ERROR');
    });

    it('should return UNKNOWN_ERROR for plain Error', () => {
      const error = new Error('Test');
      expect(getErrorCode(error)).toBe('UNKNOWN_ERROR');
    });
  });

  describe('getStatusCode', () => {
    it('should return statusCode for BaseError', () => {
      const error = new ValidationError('Test');
      expect(getStatusCode(error)).toBe(400);
    });

    it('should return 500 for plain Error', () => {
      const error = new Error('Test');
      expect(getStatusCode(error)).toBe(500);
    });
  });
});
