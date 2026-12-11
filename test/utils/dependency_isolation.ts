/**
 * Dependency Isolation Utilities
 *
 * Provides utilities to isolate dependencies between tests.
 */

import { TestHelpers } from './test_helpers.js';

/**
 * Dependency container for tests
 */
export class TestDependencyContainer {
  private dependencies: Map<string, unknown>;
  private singletons: Map<string, unknown>;
  private mocks: Map<string, unknown>;

  constructor() {
    this.dependencies = new Map();
    this.singletons = new Map();
    this.mocks = new Map();
  }

  /**
   * Register a dependency
   */
  register<T>(key: string, factory: () => T): void {
    this.dependencies.set(key, factory);
  }

  /**
   * Register a singleton dependency
   */
  registerSingleton<T>(key: string, factory: () => T): void {
    this.singletons.set(key, factory);
  }

  /**
   * Register a mock dependency
   */
  registerMock<T>(key: string, mock: T): void {
    this.mocks.set(key, mock);
  }

  /**
   * Resolve a dependency
   */
  resolve<T>(key: string): T {
    // Check mocks first
    if (this.mocks.has(key)) {
      return this.mocks.get(key) as T;
    }

    // Check singletons
    if (this.singletons.has(key)) {
      const factory = this.singletons.get(key) as () => T;
      const instance = factory();
      this.singletons.set(key, instance);
      return instance as T;
    }

    // Check regular dependencies
    if (this.dependencies.has(key)) {
      const factory = this.dependencies.get(key) as () => T;
      return factory();
    }

    throw new Error(`Dependency ${key} not found`);
  }

  /**
   * Check if a dependency exists
   */
  has(key: string): boolean {
    return (
      this.dependencies.has(key) ||
      this.singletons.has(key) ||
      this.mocks.has(key)
    );
  }

  /**
   * Clear all dependencies
   */
  clear(): void {
    this.dependencies.clear();
    this.singletons.clear();
    this.mocks.clear();
  }

  /**
   * Clear mocks
   */
  clearMocks(): void {
    this.mocks.clear();
  }

  /**
   * Clear singletons
   */
  clearSingletons(): void {
    this.singletons.clear();
  }
}

/**
 * Test context manager
 */
export class TestContextManager {
  private contexts: Map<string, Map<string, unknown>>;
  private currentContext: string;

  constructor() {
    this.contexts = new Map();
    this.currentContext = 'default';
    this.contexts.set(this.currentContext, new Map());
  }

  /**
   * Set the current context
   */
  setContext(contextName: string): void {
    this.currentContext = contextName;

    if (!this.contexts.has(contextName)) {
      this.contexts.set(contextName, new Map());
    }
  }

  /**
   * Get the current context
   */
  getContext(): string {
    return this.currentContext;
  }

  /**
   * Set a value in the current context
   */
  set(key: string, value: unknown): void {
    const context = this.contexts.get(this.currentContext);
    if (context) {
      context.set(key, value);
    }
  }

  /**
   * Get a value from the current context
   */
  get<T>(key: string): T | undefined {
    const context = this.contexts.get(this.currentContext);
    return context?.get(key) as T;
  }

  /**
   * Delete a value from the current context
   */
  delete(key: string): void {
    const context = this.contexts.get(this.currentContext);
    context?.delete(key);
  }

  /**
   * Clear the current context
   */
  clearCurrent(): void {
    const context = this.contexts.get(this.currentContext);
    context?.clear();
  }

  /**
   * Clear all contexts
   */
  clearAll(): void {
    this.contexts.clear();
    this.currentContext = 'default';
    this.contexts.set(this.currentContext, new Map());
  }

  /**
   * Remove a specific context
   */
  removeContext(contextName: string): void {
    if (contextName === this.currentContext) {
      throw new Error('Cannot remove current context');
    }

    this.contexts.delete(contextName);
  }
}

/**
 * Global state isolation
 */
export class GlobalStateIsolation {
  private originalGlobals: Map<string, unknown>;

  constructor() {
    this.originalGlobals = new Map();
  }

  /**
   * Backup a global value
   */
  backup(key: string): void {
    if (key in globalThis) {
      this.originalGlobals.set(key, (globalThis as Record<string, unknown>)[key]);
    }
  }

  /**
   * Restore a global value
   */
  restore(key: string): void {
    if (this.originalGlobals.has(key)) {
      (globalThis as Record<string, unknown>)[key] = this.originalGlobals.get(key);
      this.originalGlobals.delete(key);
    }
  }

  /**
   * Restore all globals
   */
  restoreAll(): void {
    for (const key of this.originalGlobals.keys()) {
      this.restore(key);
    }
  }

  /**
   * Set a global value
   */
  set(key: string, value: unknown): void {
    this.backup(key);
    (globalThis as Record<string, unknown>)[key] = value;
  }

  /**
   * Delete a global value
   */
  delete(key: string): void {
    this.backup(key);
    delete (globalThis as Record<string, unknown>)[key];
  }
}

/**
 * Module mock isolation
 */
export class ModuleMockIsolation {
  private mocks: Map<string, unknown>;
  private requireCache: Map<string, unknown>;

  constructor() {
    this.mocks = new Map();
    this.requireCache = new Map();
  }

  /**
   * Mock a module
   */
  mock(modulePath: string, mockImplementation: unknown): void {
    this.mocks.set(modulePath, mockImplementation);
  }

  /**
   * Get a mock for a module
   */
  getMock<T>(modulePath: string): T | undefined {
    return this.mocks.get(modulePath) as T;
  }

  /**
   * Clear all mocks
   */
  clearMocks(): void {
    this.mocks.clear();
  }

  /**
   * Check if a module is mocked
   */
  isMocked(modulePath: string): boolean {
    return this.mocks.has(modulePath);
  }
}

/**
 * Test isolation manager
 */
export class TestIsolationManager {
  private container: TestDependencyContainer;
  private contextManager: TestContextManager;
  private globalState: GlobalStateIsolation;
  private moduleMocks: ModuleMockIsolation;

  constructor() {
    this.container = new TestDependencyContainer();
    this.contextManager = new TestContextManager();
    this.globalState = new GlobalStateIsolation();
    this.moduleMocks = new ModuleMockIsolation();
  }

  /**
   * Get the dependency container
   */
  getContainer(): TestDependencyContainer {
    return this.container;
  }

  /**
   * Get the context manager
   */
  getContextManager(): TestContextManager {
    return this.contextManager;
  }

  /**
   * Get the global state isolation
   */
  getGlobalState(): GlobalStateIsolation {
    return this.globalState;
  }

  /**
   * Get the module mock isolation
   */
  getModuleMocks(): ModuleMockIsolation {
    return this.moduleMocks;
  }

  /**
   * Isolate a test
   */
  async isolate<T>(testName: string, fn: () => T | Promise<T>): Promise<T> {
    // Set up test context
    this.contextManager.setContext(testName);

    try {
      return await fn();
    } finally {
      // Clean up after test
      this.contextManager.clearCurrent();
      this.container.clearMocks();
      this.globalState.restoreAll();
      this.moduleMocks.clearMocks();
    }
  }

  /**
   * Reset all isolation
   */
  reset(): void {
    this.contextManager.clearAll();
    this.container.clear();
    this.globalState.restoreAll();
    this.moduleMocks.clearMocks();
  }
}

/**
 * Global isolation manager instance
 */
const globalIsolationManager = new TestIsolationManager();

/**
 * Helper function to isolate a test
 */
export async function withIsolation<T>(
  testName: string,
  fn: () => T | Promise<T>
): Promise<T> {
  return globalIsolationManager.isolate(testName, fn);
}

/**
 * Helper function to run a test with dependencies
 */
export async function withDependencies<T>(
  dependencies: Record<string, () => unknown>,
  fn: (container: TestDependencyContainer) => T | Promise<T>
): Promise<T> {
  const container = globalIsolationManager.getContainer();

  // Register dependencies
  for (const [key, factory] of Object.entries(dependencies)) {
    container.register(key, factory);
  }

  try {
    return await fn(container);
  } finally {
    container.clear();
  }
}

/**
 * Helper function to run a test with mocks
 */
export async function withMocks<T>(
  mocks: Record<string, unknown>,
  fn: (container: TestDependencyContainer) => T | Promise<T>
): Promise<T> {
  const container = globalIsolationManager.getContainer();

  // Register mocks
  for (const [key, mock] of Object.entries(mocks)) {
    container.registerMock(key, mock);
  }

  try {
    return await fn(container);
  } finally {
    container.clearMocks();
  }
}

/**
 * Helper function to run a test with global state isolation
 */
export async function withGlobalIsolation<T>(
  fn: (isolation: GlobalStateIsolation) => T | Promise<T>
): Promise<T> {
  const isolation = globalIsolationManager.getGlobalState();

  try {
    return await fn(isolation);
  } finally {
    isolation.restoreAll();
  }
}

/**
 * Helper function to run a test with module mocks
 */
export async function withModuleMocks<T>(
  mocks: Record<string, unknown>,
  fn: (mocks: ModuleMockIsolation) => T | Promise<T>
): Promise<T> {
  const moduleMocks = globalIsolationManager.getModuleMocks();

  // Register mocks
  for (const [modulePath, mock] of Object.entries(mocks)) {
    moduleMocks.mock(modulePath, mock);
  }

  try {
    return await fn(moduleMocks);
  } finally {
    moduleMocks.clearMocks();
  }
}

/**
 * Helper function to run a test with complete isolation
 */
export async function withCompleteIsolation<T>(
  testName: string,
  fn: (
    container: TestDependencyContainer,
    context: TestContextManager,
    globalState: GlobalStateIsolation,
    moduleMocks: ModuleMockIsolation
  ) => T | Promise<T>
): Promise<T> {
  return globalIsolationManager.isolate(testName, () =>
    fn(
      globalIsolationManager.getContainer(),
      globalIsolationManager.getContextManager(),
      globalIsolationManager.getGlobalState(),
      globalIsolationManager.getModuleMocks()
    )
  );
}

export {
  globalIsolationManager,
};
