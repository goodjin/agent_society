/**
 * Test Scenarios
 *
 * Provides scenario-based testing utilities for complex integration tests.
 */

import { TestServer } from './test_server.js';
import { TestClient, expectResponse } from './test_client.js';
import { TestHelpers } from '../../utils/test_helpers.js';

/**
 * Scenario step
 */
export interface ScenarioStep {
  name: string;
  execute: () => void | Promise<void>;
  cleanup?: () => void | Promise<void>;
}

/**
 * Scenario configuration
 */
export interface ScenarioConfig {
  name: string;
  description?: string;
  steps: ScenarioStep[];
  teardown?: () => void | Promise<void>;
}

/**
 * Test scenario
 */
export class TestScenario {
  private config: ScenarioConfig;
  private executedSteps: Set<string> = new Set();

  constructor(config: ScenarioConfig) {
    this.config = config;
  }

  /**
   * Execute a specific step
   */
  async executeStep(stepName: string): Promise<void> {
    const step = this.config.steps.find((s) => s.name === stepName);

    if (!step) {
      throw new Error(`Step "${stepName}" not found`);
    }

    await step.execute();
    this.executedSteps.add(stepName);
  }

  /**
   * Execute all steps
   */
  async executeAll(): Promise<void> {
    for (const step of this.config.steps) {
      await this.executeStep(step.name);
    }
  }

  /**
   * Execute steps up to a specific step
   */
  async executeUpTo(stepName: string): Promise<void> {
    for (const step of this.config.steps) {
      await this.executeStep(step.name);

      if (step.name === stepName) {
        break;
      }
    }
  }

  /**
   * Execute steps from a specific step
   */
  async executeFrom(stepName: string): Promise<void> {
    let found = false;

    for (const step of this.config.steps) {
      if (step.name === stepName) {
        found = true;
      }

      if (found) {
        await this.executeStep(step.name);
      }
    }

    if (!found) {
      throw new Error(`Step "${stepName}" not found`);
    }
  }

  /**
   * Clean up executed steps
   */
  async cleanup(): Promise<void> {
    // Clean up in reverse order
    const reversedSteps = [...this.config.steps].reverse();

    for (const step of reversedSteps) {
      if (this.executedSteps.has(step.name) && step.cleanup) {
        await step.cleanup();
      }
    }

    // Run scenario teardown
    if (this.config.teardown) {
      await this.config.teardown();
    }

    this.executedSteps.clear();
  }

  /**
   * Check if a step has been executed
   */
  hasExecuted(stepName: string): boolean {
    return this.executedSteps.has(stepName);
  }

  /**
   * Get all executed steps
   */
  getExecutedSteps(): string[] {
    return Array.from(this.executedSteps);
  }
}

/**
 * Scenario builder
 */
export class ScenarioBuilder {
  private config: ScenarioConfig = {
    name: '',
    steps: [],
  };

  constructor(name: string) {
    this.config.name = name;
  }

  description(desc: string): this {
    this.config.description = desc;
    return this;
  }

  step(name: string, execute: () => void | Promise<void>): this {
    this.config.steps.push({ name, execute });
    return this;
  }

  stepWithCleanup(
    name: string,
    execute: () => void | Promise<void>,
    cleanup: () => void | Promise<void>
  ): this {
    this.config.steps.push({ name, execute, cleanup });
    return this;
  }

  teardown(fn: () => void | Promise<void>): this {
    this.config.teardown = fn;
    return this;
  }

  build(): TestScenario {
    return new TestScenario(this.config);
  }
}

/**
 * Helper function to create a scenario
 */
export function createScenario(name: string): ScenarioBuilder {
  return new ScenarioBuilder(name);
}

/**
 * Helper function to run a scenario
 */
export async function withScenario<T>(
  scenario: TestScenario,
  fn: (scenario: TestScenario) => T | Promise<T>
): Promise<T> {
  try {
    return await fn(scenario);
  } finally {
    await scenario.cleanup();
  }
}

/**
 * Integration test scenario
 */
export class IntegrationTestScenario {
  private server: TestServer | null = null;
  private client: TestClient | null = null;
  private scenario: TestScenario;

  constructor(name: string) {
    this.scenario = new TestScenario({
      name,
      steps: [],
    });
  }

  /**
   * Setup test server
   */
  withServer(fn: (server: TestServer) => void | Promise<void>): this {
    this.scenario = new TestScenario({
      name: this.scenario.config.name,
      steps: [
        {
          name: 'setup-server',
          execute: async () => {
            this.server = new TestServer();
            await this.server.start();
            await fn(this.server);
          },
          cleanup: async () => {
            if (this.server) {
              await this.server.stop();
              this.server = null;
            }
          },
        },
      ],
      teardown: async () => {
        if (this.server) {
          await this.server.stop();
        }
      },
    });

    return this;
  }

  /**
   * Setup test client
   */
  withClient(fn: (client: TestClient) => void | Promise<void>): this {
    this.scenario.config.steps.push({
      name: 'setup-client',
      execute: async () => {
        if (!this.server) {
          throw new Error('Server must be set up before client');
        }

        this.client = new TestClient(this.server.getURL());
        await fn(this.client);
      },
      cleanup: async () => {
        this.client = null;
      },
    });

    return this;
  }

  /**
   * Add a test step
   */
  step(name: string, fn: () => void | Promise<void>): this {
    this.scenario.config.steps.push({
      name,
      execute: fn,
    });

    return this;
  }

  /**
   * Execute the scenario
   */
  async execute(): Promise<void> {
    await this.scenario.executeAll();
  }

  /**
   * Clean up the scenario
   */
  async cleanup(): Promise<void> {
    await this.scenario.cleanup();
  }

  /**
   * Get the test client
   */
  getClient(): TestClient {
    if (!this.client) {
      throw new Error('Client not set up');
    }

    return this.client;
  }

  /**
   * Get the test server
   */
  getServer(): TestServer {
    if (!this.server) {
      throw new Error('Server not set up');
    }

    return this.server;
  }
}

/**
 * Common test scenarios
 */
export const CommonScenarios = {
  /**
   * Scenario: CRUD operations
   */
  crudOperations: (resourceName: string) => {
    return createScenario(`CRUD ${resourceName}`)
      .step('Create', async () => {
        // Create resource
      })
      .step('Read', async () => {
        // Read resource
      })
      .step('Update', async () => {
        // Update resource
      })
      .step('Delete', async () => {
        // Delete resource
      })
      .build();
  },

  /**
   * Scenario: Authentication flow
   */
  authenticationFlow: () => {
    return createScenario('Authentication Flow')
      .step('Register', async () => {
        // Register user
      })
      .step('Login', async () => {
        // Login user
      })
      .step('Access Protected Resource', async () => {
        // Access protected resource
      })
      .step('Logout', async () => {
        // Logout user
      })
      .build();
  },

  /**
   * Scenario: Error handling
   */
  errorHandling: () => {
    return createScenario('Error Handling')
      .step('Handle 404', async () => {
        // Handle not found
      })
      .step('Handle 500', async () => {
        // Handle server error
      })
      .step('Handle validation error', async () => {
        // Handle validation error
      })
      .build();
  },
};

/**
 * Test flow builder
 */
export class TestFlowBuilder {
  private steps: Array<() => void | Promise<void>> = [];

  add(fn: () => void | Promise<void>): this {
    this.steps.push(fn);
    return this;
  }

  async execute(): Promise<void> {
    for (const step of this.steps) {
      await step();
    }
  }
}

/**
 * Helper function to create a test flow
 */
export function createFlow(): TestFlowBuilder {
  return new TestFlowBuilder();
}

/**
 * Helper function to run a test flow
 */
export async function withFlow<T>(
  flow: TestFlowBuilder,
  fn: () => T | Promise<T>
): Promise<T> {
  await flow.execute();
  return await fn();
}
