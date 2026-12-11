/**
 * Test Helpers
 *
 * Provides utility functions for testing to reduce boilerplate and improve test reliability.
 */

import { rmSync, mkdirSync, existsSync } from 'fs';
import { join } from 'path';
import { randomUUID } from 'crypto';

/**
 * Test context interface
 */
export interface TestContext {
  testName: string;
  tempDir: string;
  cleanup: () => void;
}

/**
 * Test helper class providing common utilities
 */
export class TestHelpers {
  /**
   * Generate a unique test ID
   */
  static generateTestId(): string {
    return `test-${randomUUID()}`;
  }

  /**
   * Generate a unique test name
   */
  static generateTestName(prefix: string = 'test'): string {
    return `${prefix}-${Date.now()}-${randomUUID().slice(0, 8)}`;
  }

  /**
   * Create a temporary directory for testing
   */
  static createTempDir(baseDir: string = '/tmp/test-agent-society'): string {
    const tempDir = join(baseDir, randomUUID());
    mkdirSync(tempDir, { recursive: true });
    return tempDir;
  }

  /**
   * Clean up a temporary directory
   */
  static cleanupTempDir(tempDir: string): void {
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }

  /**
   * Create a test context with automatic cleanup
   */
  static createTestContext(testName: string): TestContext {
    const tempDir = this.createTempDir();

    return {
      testName,
      tempDir,
      cleanup: () => {
        this.cleanupTempDir(tempDir);
      },
    };
  }

  /**
   * Wait for a condition to be true
   */
  static async waitFor(
    condition: () => boolean | Promise<boolean>,
    options: {
      timeout?: number;
      interval?: number;
      message?: string;
    } = {}
  ): Promise<void> {
    const { timeout = 5000, interval = 100, message = 'Condition not met' } = options;

    const startTime = Date.now();

    while (Date.now() - startTime < timeout) {
      if (await condition()) {
        return;
      }
      await new Promise((resolve) => setTimeout(resolve, interval));
    }

    throw new Error(`${message} (timeout: ${timeout}ms)`);
  }

  /**
   * Retry a function with exponential backoff
   */
  static async retry<T>(
    fn: () => T | Promise<T>,
    options: {
      maxAttempts?: number;
      initialDelay?: number;
      maxDelay?: number;
      backoffMultiplier?: number;
    } = {}
  ): Promise<T> {
    const {
      maxAttempts = 3,
      initialDelay = 100,
      maxDelay = 1000,
      backoffMultiplier = 2,
    } = options;

    let lastError: Error | undefined;
    let delay = initialDelay;

    for (let attempt = 1; attempt <= maxAttempts; attempt++) {
      try {
        return await fn();
      } catch (error) {
        lastError = error as Error;

        if (attempt === maxAttempts) {
          break;
        }

        await new Promise((resolve) => setTimeout(resolve, delay));
        delay = Math.min(delay * backoffMultiplier, maxDelay);
      }
    }

    throw lastError;
  }

  /**
   * Measure execution time of a function
   */
  static async measureTime<T>(
    fn: () => T | Promise<T>
  ): Promise<{ result: T; duration: number }> {
    const startTime = performance.now();
    const result = await fn();
    const duration = performance.now() - startTime;

    return { result, duration };
  }

  /**
   * Create a mock agent object
   */
  static createMockAgent(overrides: Partial<MockAgent> = {}): MockAgent {
    return {
      id: this.generateTestId(),
      name: 'Test Agent',
      role: 'assistant',
      status: 'running',
      createdAt: new Date().toISOString(),
      ...overrides,
    };
  }

  /**
   * Create a mock message object
   */
  static createMockMessage(overrides: Partial<MockMessage> = {}): MockMessage {
    return {
      id: this.generateTestId(),
      roleId: 'test-role',
      content: 'Test message',
      timestamp: Date.now(),
      ...overrides,
    };
  }

  /**
   * Create a mock workspace object
   */
  static createMockWorkspace(overrides: Partial<MockWorkspace> = {}): MockWorkspace {
    return {
      id: this.generateTestId(),
      name: 'Test Workspace',
      path: '/tmp/test-workspace',
      createdAt: new Date().toISOString(),
      ...overrides,
    };
  }

  /**
   * Assert that a promise rejects with a specific error
   */
  static async assertRejects(
    promise: Promise<unknown>,
    errorMatcher?: string | RegExp | ((error: Error) => boolean)
  ): Promise<Error> {
    try {
      await promise;
      throw new Error('Expected promise to reject, but it resolved');
    } catch (error) {
      if (!(error instanceof Error)) {
        throw new Error(`Expected Error, but got ${typeof error}`);
      }

      if (errorMatcher) {
        if (typeof errorMatcher === 'string') {
          if (!error.message.includes(errorMatcher)) {
            throw new Error(
              `Expected error message to include "${errorMatcher}", but got "${error.message}"`
            );
          }
        } else if (errorMatcher instanceof RegExp) {
          if (!errorMatcher.test(error.message)) {
            throw new Error(
              `Expected error message to match ${errorMatcher}, but got "${error.message}"`
            );
          }
        } else if (typeof errorMatcher === 'function') {
          if (!errorMatcher(error)) {
            throw new Error(`Error did not match the provided predicate function`);
          }
        }
      }

      return error;
    }
  }

  /**
   * Assert that a function throws with a specific error
   */
  static assertThrows(
    fn: () => unknown,
    errorMatcher?: string | RegExp | ((error: Error) => boolean)
  ): Error {
    try {
      fn();
      throw new Error('Expected function to throw, but it did not');
    } catch (error) {
      if (!(error instanceof Error)) {
        throw new Error(`Expected Error, but got ${typeof error}`);
      }

      if (errorMatcher) {
        if (typeof errorMatcher === 'string') {
          if (!error.message.includes(errorMatcher)) {
            throw new Error(
              `Expected error message to include "${errorMatcher}", but got "${error.message}"`
            );
          }
        } else if (errorMatcher instanceof RegExp) {
          if (!errorMatcher.test(error.message)) {
            throw new Error(
              `Expected error message to match ${errorMatcher}, but got "${error.message}"`
            );
          }
        } else if (typeof errorMatcher === 'function') {
          if (!errorMatcher(error)) {
            throw new Error(`Error did not match the provided predicate function`);
          }
        }
      }

      return error;
    }
  }

  /**
   * Deep clone an object (for test isolation)
   */
  static deepClone<T>(obj: T): T {
    return JSON.parse(JSON.stringify(obj));
  }

  /**
   * Assert deep equality
   */
  static assertDeepEqual<T>(actual: T, expected: T): void {
    const actualStr = JSON.stringify(actual, null, 2);
    const expectedStr = JSON.stringify(expected, null, 2);

    if (actualStr !== expectedStr) {
      throw new Error(
        `Deep equality failed:\nExpected: ${expectedStr}\nActual: ${actualStr}`
      );
    }
  }
}

/**
 * Mock interfaces
 */
export interface MockAgent {
  id: string;
  name: string;
  role: string;
  status: string;
  createdAt: string;
  [key: string]: unknown;
}

export interface MockMessage {
  id: string;
  roleId: string;
  content: string;
  timestamp: number;
  [key: string]: unknown;
}

export interface MockWorkspace {
  id: string;
  name: string;
  path: string;
  createdAt: string;
  [key: string]: unknown;
}

/**
 * Helper function to create a test with automatic cleanup
 */
export function withTestContext(
  testName: string,
  fn: (context: TestContext) => void | Promise<void>
): () => void {
  return () => {
    const context = TestHelpers.createTestContext(testName);

    try {
      const result = fn(context);

      if (result instanceof Promise) {
        return result
          .then(() => context.cleanup())
          .catch((error) => {
            context.cleanup();
            throw error;
          });
      } else {
        context.cleanup();
      }
    } catch (error) {
      context.cleanup();
      throw error;
    }
  };
}

/**
 * Helper function to run a test with a temporary directory
 */
export async function withTempDir<T>(
  fn: (tempDir: string) => T | Promise<T>
): Promise<T> {
  const tempDir = TestHelpers.createTempDir();

  try {
    return await fn(tempDir);
  } finally {
    TestHelpers.cleanupTempDir(tempDir);
  }
}
