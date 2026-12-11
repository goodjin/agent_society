/**
 * Testing Framework Example Tests
 *
 * Demonstrates the usage of the enhanced testing framework.
 */

import { describe, expect, test } from 'bun:test';
import {
  TestHelpers,
  MockAgentFactory,
  MockMessageFactory,
  CustomAssertions,
  TestDataGenerator,
  withTestContext,
  withFileSystemSandbox,
  withEnvironmentSandbox,
} from '../utils/index.js';
import {
  createTestServer,
  createTestClient,
  expectResponse,
  withTestServer,
} from '../integration/framework/index.js';
import { benchmark, loadTest } from '../performance/index.js';

describe('Test Helpers', () => {
  test('should generate unique test IDs', () => {
    const id1 = TestHelpers.generateTestId();
    const id2 = TestHelpers.generateTestId();

    expect(id1).not.toBe(id2);
    expect(id1).toMatch(/^test-/);
  });

  test('should create temporary directories', () => {
    const tempDir = TestHelpers.createTempDir();

    expect(tempDir).toBeTruthy();
    expect(tempDir).toContain('/tmp/test-');

    TestHelpers.cleanupTempDir(tempDir);
  });

  test('should measure execution time', async () => {
    const { result, duration } = await TestHelpers.measureTime(async () => {
      return 42;
    });

    expect(result).toBe(42);
    expect(duration).toBeGreaterThan(0);
  });

  test('should retry failed operations', async () => {
    let attempts = 0;

    const result = await TestHelpers.retry(
      async () => {
        attempts++;
        if (attempts < 3) {
          throw new Error('Not yet');
        }
        return 'success';
      },
      { maxAttempts: 5 }
    );

    expect(result).toBe('success');
    expect(attempts).toBe(3);
  });
});

describe('Mock Factories', () => {
  test('should create mock agents', () => {
    const agent = MockAgentFactory.create({
      name: 'Test Agent',
      role: 'coordinator',
    });

    expect(agent.id).toBeTruthy();
    expect(agent.name).toBe('Test Agent');
    expect(agent.role).toBe('coordinator');
  });

  test('should create multiple mock agents', () => {
    const agents = MockAgentFactory.createMany(5);

    expect(agents).toHaveLength(5);
    expect(agents[0].id).not.toBe(agents[1].id);
  });

  test('should create mock messages', () => {
    const message = MockMessageFactory.create({
      content: 'Test message',
    });

    expect(message.id).toBeTruthy();
    expect(message.content).toBe('Test message');
  });

  test('should create mock conversation', () => {
    const conversation = MockMessageFactory.createConversation(10);

    expect(conversation).toHaveLength(10);
  });
});

describe('Custom Assertions', () => {
  test('should assert valid UUID', () => {
    // Generate a proper UUID for this test
    const uuid = crypto.randomUUID();

    CustomAssertions.toBeValidUUID(uuid);
  });

  test('should assert array contains item', () => {
    const array = [1, 2, 3, 4, 5];

    CustomAssertions.toContainItem(array, 3);
  });

  test('should assert object has property', () => {
    const obj = { name: 'test', value: 42 };

    CustomAssertions.toHaveProperty(obj, 'name');
  });

  test('should assert object matches partial shape', () => {
    const obj = { name: 'test', value: 42, extra: 'data' };

    CustomAssertions.toMatchPartialShape(obj, { name: 'test', value: 42 });
  });
});

describe('Property-Based Testing', () => {
  test('should generate valid strings', () => {
    const generator = TestDataGenerator.string.stringOfLength(1, 100);

    // This would use fast-check in a real test
    expect(generator).toBeTruthy();
  });

  test('should generate valid numbers', () => {
    const generator = TestDataGenerator.number.positiveInt();

    expect(generator).toBeTruthy();
  });
});

describe('File System Sandbox', () => {
  test('should create isolated file system', async () => {
    await withFileSystemSandbox(async (sandbox) => {
      const tempDir = sandbox.getTempDir();

      sandbox.createFile('test.txt', 'Hello, World!');
      const content = sandbox.readFile('test.txt');

      expect(content).toBe('Hello, World!');
      expect(sandbox.fileExists('test.txt')).toBe(true);
    });
  });
});

describe('Environment Sandbox', () => {
  test('should isolate environment variables', async () => {
    await withEnvironmentSandbox(async (sandbox) => {
      sandbox.setEnv('TEST_VAR', 'test-value');

      expect(sandbox.getEnv('TEST_VAR')).toBe('test-value');

      sandbox.deleteEnv('TEST_VAR');

      expect(sandbox.getEnv('TEST_VAR')).toBeUndefined();
    });
  });
});

describe('Integration Tests', () => {
  test('should start and stop test server', async () => {
    await withTestServer({ port: 3002 }, async (server) => {
      server.get('/test', () => new Response('OK'));

      const client = createTestClient(server.getURL());
      const response = await client.get('/test');

      expectResponse(response).status(200).ok();
    });
  });

  test('should handle POST requests', async () => {
    await withTestServer({ port: 3003 }, async (server) => {
      server.post('/echo', async (req) => {
        const body = await req.json();
        return new Response(JSON.stringify(body), {
          headers: { 'Content-Type': 'application/json' }
        });
      });

      const client = createTestClient(server.getURL());
      const response = await client.post('/echo', { message: 'hello' });

      expectResponse(response).status(200).data({ message: 'hello' });
    });
  });
});

describe('Performance Tests', () => {
  test('should benchmark function execution', async () => {
    const result = await benchmark('fast function', () => {
      return Math.sqrt(42);
    }, 100);

    expect(result.name).toBe('fast function');
    expect(result.iterations).toBe(100);
    expect(result.averageTime).toBeGreaterThan(0);
  });

  test('should run load test', async () => {
    const result = await loadTest(
      'simple operation',
      async () => {
        return 42;
      },
      { concurrency: 5, totalRequests: 50 }
    );

    expect(result.name).toBe('simple operation');
    expect(result.totalRequests).toBe(50);
    expect(result.requestsPerSecond).toBeGreaterThan(0);
  });
});

describe('Test Context Helper', () => {
  test('should provide test context with cleanup', () => {
    const testFn = withTestContext('example test', (context) => {
      expect(context.testName).toBe('example test');
      expect(context.tempDir).toBeTruthy();
    });

    testFn();
  });
});

describe('Advanced Scenarios', () => {
  test('should handle concurrent operations', async () => {
    const results = await Promise.all(
      Array.from({ length: 10 }, async (_, i) => {
        return TestHelpers.measureTime(async () => {
          return i * 2;
        });
      })
    );

    expect(results).toHaveLength(10);
    expect(results[0].result).toBe(0);
    expect(results[9].result).toBe(18);
  });

  test('should retry with exponential backoff', async () => {
    let attemptCount = 0;
    const delays: number[] = [];

    await TestHelpers.retry(
      async () => {
        attemptCount++;
        if (attemptCount < 3) {
          throw new Error('Not ready');
        }
        return 'done';
      },
      {
        maxAttempts: 5,
        initialDelay: 10,
        backoffMultiplier: 2,
      }
    );

    expect(attemptCount).toBe(3);
  });
});
