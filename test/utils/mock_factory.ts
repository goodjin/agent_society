/**
 * Mock Factory
 *
 * Provides factory functions to create mock objects for testing.
 */

import { TestHelpers } from './test_helpers.js';

/**
 * Mock Agent Factory
 */
export class MockAgentFactory {
  static create(overrides: Partial<MockAgent> = {}): MockAgent {
    return {
      id: TestHelpers.generateTestId(),
      name: 'Mock Agent',
      role: 'assistant',
      status: 'running',
      createdAt: new Date().toISOString(),
      capabilities: [],
      metadata: {},
      ...overrides,
    };
  }

  static createMany(count: number, overrides: Partial<MockAgent> = {}): MockAgent[] {
    return Array.from({ length: count }, () => this.create(overrides));
  }

  static createWithCapabilities(capabilities: string[]): MockAgent {
    return this.create({ capabilities });
  }

  static createWithRole(role: string): MockAgent {
    return this.create({ role });
  }
}

/**
 * Mock Message Factory
 */
export class MockMessageFactory {
  static create(overrides: Partial<MockMessage> = {}): MockMessage {
    return {
      id: TestHelpers.generateTestId(),
      roleId: 'test-role',
      content: 'Test message content',
      timestamp: Date.now(),
      type: 'text',
      metadata: {},
      ...overrides,
    };
  }

  static createMany(count: number, overrides: Partial<MockMessage> = {}): MockMessage[] {
    return Array.from({ length: count }, (_, i) =>
      this.create({ ...overrides, content: `Message ${i + 1}` })
    );
  }

  static createConversation(messageCount: number): MockMessage[] {
    return this.createMany(messageCount);
  }
}

/**
 * Mock Workspace Factory
 */
export class MockWorkspaceFactory {
  static create(overrides: Partial<MockWorkspace> = {}): MockWorkspace {
    const id = TestHelpers.generateTestId();
    return {
      id,
      name: 'Test Workspace',
      path: `/tmp/test-workspace-${id}`,
      createdAt: new Date().toISOString(),
      agents: [],
      metadata: {},
      ...overrides,
    };
  }

  static createMany(count: number): MockWorkspace[] {
    return Array.from({ length: count }, () => this.create());
  }

  static createWithAgents(agentCount: number): MockWorkspace {
    const agents = MockAgentFactory.createMany(agentCount);
    return this.create({ agents: agents.map((a) => a.id) });
  }
}

/**
 * Mock LLM Client Factory
 */
export class MockLLMClientFactory {
  static create(overrides: Partial<MockLLMClient> = {}): MockLLMClient {
    return {
      provider: 'openai',
      model: 'gpt-4',
      apiKey: 'test-api-key',
      baseUrl: 'https://api.openai.com/v1',
      ...overrides,
    };
  }

  static createResponse(overrides: Partial<MockLLMResponse> = {}): MockLLMResponse {
    return {
      content: 'Test response',
      finishReason: 'stop',
      usage: {
        promptTokens: 10,
        completionTokens: 20,
        totalTokens: 30,
      },
      model: 'gpt-4',
      ...overrides,
    };
  }

  static createStreamResponse(chunks: number = 3): MockLLMResponse[] {
    return Array.from({ length: chunks }, (_, i) =>
      this.createResponse({
        content: `Chunk ${i + 1}`,
        finishReason: i === chunks - 1 ? 'stop' : null,
      })
    );
  }
}

/**
 * Mock Database Factory
 */
export class MockDatabaseFactory {
  static create(overrides: Partial<MockDatabase> = {}): MockDatabase {
    return {
      path: ':memory:',
      tables: [],
      records: {},
      ...overrides,
    };
  }

  static createInMemory(): MockDatabase {
    return this.create({ path: ':memory:' });
  }

  static createWithRecords(records: Record<string, unknown[]>): MockDatabase {
    return this.create({
      records,
      tables: Object.keys(records),
    });
  }
}

/**
 * Mock HTTP Server Factory
 */
export class MockHTTPServerFactory {
  static create(overrides: Partial<MockHTTPServer> = {}): MockHTTPServer {
    return {
      port: 3000,
      host: 'localhost',
      routes: [],
      ...overrides,
    };
  }

  static createWithRoutes(routes: MockHTTPRoute[]): MockHTTPServer {
    return this.create({ routes });
  }

  static createRoute(overrides: Partial<MockHTTPRoute> = {}): MockHTTPRoute {
    return {
      method: 'GET',
      path: '/test',
      handler: () => ({ status: 200, body: 'OK' }),
      ...overrides,
    };
  }
}

/**
 * Mock Event Factory
 */
export class MockEventFactory {
  static create(overrides: Partial<MockEvent> = {}): MockEvent {
    return {
      id: TestHelpers.generateTestId(),
      type: 'test.event',
      timestamp: Date.now(),
      data: {},
      ...overrides,
    };
  }

  static createMany(count: number, eventType: string = 'test.event'): MockEvent[] {
    return Array.from({ length: count }, () => this.create({ type: eventType }));
  }

  static createError(error: Error): MockEvent {
    return this.create({
      type: 'error',
      data: {
        message: error.message,
        stack: error.stack,
        name: error.name,
      },
    });
  }
}

/**
 * Mock Artifact Factory
 */
export class MockArtifactFactory {
  static create(overrides: Partial<MockArtifact> = {}): MockArtifact {
    return {
      id: TestHelpers.generateTestId(),
      type: 'text',
      content: 'Test artifact content',
      createdAt: new Date().toISOString(),
      metadata: {},
      ...overrides,
    };
  }

  static createMany(count: number): MockArtifact[] {
    return Array.from({ length: count }, () => this.create());
  }

  static createWithType(type: string, content: unknown): MockArtifact {
    return this.create({
      type,
      content,
    });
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
  capabilities?: string[];
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MockMessage {
  id: string;
  roleId: string;
  content: string;
  timestamp: number;
  type?: string;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MockWorkspace {
  id: string;
  name: string;
  path: string;
  createdAt: string;
  agents?: string[];
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MockLLMClient {
  provider: string;
  model: string;
  apiKey: string;
  baseUrl: string;
  [key: string]: unknown;
}

export interface MockLLMResponse {
  content: string;
  finishReason: string | null;
  usage: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  };
  model: string;
  [key: string]: unknown;
}

export interface MockDatabase {
  path: string;
  tables: string[];
  records: Record<string, unknown[]>;
  [key: string]: unknown;
}

export interface MockHTTPServer {
  port: number;
  host: string;
  routes: MockHTTPRoute[];
  [key: string]: unknown;
}

export interface MockHTTPRoute {
  method: string;
  path: string;
  handler: () => { status: number; body: unknown };
  [key: string]: unknown;
}

export interface MockEvent {
  id: string;
  type: string;
  timestamp: number;
  data: Record<string, unknown>;
  [key: string]: unknown;
}

export interface MockArtifact {
  id: string;
  type: string;
  content: unknown;
  createdAt: string;
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}
