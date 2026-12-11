/**
 * Test Sandbox
 *
 * Provides isolated test environments to ensure tests don't interfere with each other.
 */

import { mkdirSync, rmSync, existsSync, copyFileSync, readFileSync, writeFileSync } from 'fs';
import { join, dirname } from 'path';
import { randomUUID } from 'crypto';
import { TestHelpers } from './test_helpers.js';

/**
 * Sandbox configuration
 */
export interface SandboxConfig {
  basePath?: string;
  enableFileSystem?: boolean;
  enableDatabase?: boolean;
  enableEnvironment?: boolean;
  enableNetwork?: boolean;
  persistent?: boolean;
}

/**
 * Sandbox context
 */
export interface SandboxContext {
  id: string;
  tempDir: string;
  originalEnv: Record<string, string>;
  cleanup: () => void | Promise<void>;
}

/**
 * File system sandbox
 */
export class FileSystemSandbox {
  private context: SandboxContext;

  constructor(config: SandboxConfig = {}) {
    const { basePath = '/tmp/test-sandbox' } = config;

    this.context = {
      id: randomUUID(),
      tempDir: join(basePath, randomUUID()),
      originalEnv: { ...process.env },
      cleanup: () => this.cleanup(),
    };

    mkdirSync(this.context.tempDir, { recursive: true });
  }

  /**
   * Get the sandbox temporary directory
   */
  getTempDir(): string {
    return this.context.tempDir;
  }

  /**
   * Create a file in the sandbox
   */
  createFile(relativePath: string, content: string): void {
    const fullPath = join(this.context.tempDir, relativePath);
    const dir = dirname(fullPath);

    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    writeFileSync(fullPath, content, 'utf-8');
  }

  /**
   * Read a file from the sandbox
   */
  readFile(relativePath: string): string {
    const fullPath = join(this.context.tempDir, relativePath);
    return readFileSync(fullPath, 'utf-8');
  }

  /**
   * Check if a file exists in the sandbox
   */
  fileExists(relativePath: string): boolean {
    const fullPath = join(this.context.tempDir, relativePath);
    return existsSync(fullPath);
  }

  /**
   * Copy a file to the sandbox
   */
  copyFile(sourcePath: string, relativePath: string): void {
    const fullPath = join(this.context.tempDir, relativePath);
    const dir = dirname(fullPath);

    if (!existsSync(dir)) {
      mkdirSync(dir, { recursive: true });
    }

    copyFileSync(sourcePath, fullPath);
  }

  /**
   * Create a directory in the sandbox
   */
  createDir(relativePath: string): void {
    const fullPath = join(this.context.tempDir, relativePath);
    mkdirSync(fullPath, { recursive: true });
  }

  /**
   * Clean up the sandbox
   */
  private cleanup(): void {
    if (existsSync(this.context.tempDir)) {
      rmSync(this.context.tempDir, { recursive: true, force: true });
    }
  }
}

/**
 * Environment sandbox
 */
export class EnvironmentSandbox {
  private originalEnv: Record<string, string>;
  private sandboxVars: Set<string>;

  constructor() {
    this.originalEnv = { ...process.env };
    this.sandboxVars = new Set();
  }

  /**
   * Set an environment variable in the sandbox
   */
  setEnv(key: string, value: string): void {
    process.env[key] = value;
    this.sandboxVars.add(key);
  }

  /**
   * Get an environment variable
   */
  getEnv(key: string): string | undefined {
    return process.env[key];
  }

  /**
   * Delete an environment variable from the sandbox
   */
  deleteEnv(key: string): void {
    delete process.env[key];
    this.sandboxVars.delete(key);
  }

  /**
   * Restore the original environment
   */
  restore(): void {
    for (const key of this.sandboxVars) {
      const originalValue = this.originalEnv[key];
      if (originalValue !== undefined) {
        process.env[key] = originalValue;
      } else {
        delete process.env[key];
      }
    }
    this.sandboxVars.clear();
  }
}

/**
 * Database sandbox
 */
export class DatabaseSandbox {
  private databases: Map<string, unknown>;
  private context: SandboxContext;

  constructor(config: SandboxConfig = {}) {
    this.databases = new Map();
    this.context = {
      id: randomUUID(),
      tempDir: TestHelpers.createTempDir(),
      originalEnv: { ...process.env },
      cleanup: () => this.cleanup(),
    };
  }

  /**
   * Create a test database
   */
  async createDatabase(name: string, schema?: unknown): Promise<void> {
    const dbPath = join(this.context.tempDir, `${name}.db`);

    // Mock database implementation
    // In a real scenario, this would create an actual SQLite database
    this.databases.set(name, {
      path: dbPath,
      schema,
      data: new Map(),
    });
  }

  /**
   * Get a test database
   */
  getDatabase(name: string): unknown {
    return this.databases.get(name);
  }

  /**
   * Drop a test database
   */
  dropDatabase(name: string): void {
    this.databases.delete(name);
  }

  /**
   * Clean up all databases
   */
  private cleanup(): void {
    this.databases.clear();
    TestHelpers.cleanupTempDir(this.context.tempDir);
  }
}

/**
 * Network sandbox
 */
export class NetworkSandbox {
  private blockedUrls: Set<string>;
  private mockedResponses: Map<string, { status: number; body: string }>;

  constructor() {
    this.blockedUrls = new Set();
    this.mockedResponses = new Map();
  }

  /**
   * Block a URL
   */
  blockUrl(url: string): void {
    this.blockedUrls.add(url);
  }

  /**
   * Unblock a URL
   */
  unblockUrl(url: string): void {
    this.blockedUrls.delete(url);
  }

  /**
   * Mock a response for a URL
   */
  mockResponse(url: string, status: number, body: string): void {
    this.mockedResponses.set(url, { status, body });
  }

  /**
   * Clear mocked responses
   */
  clearMocks(): void {
    this.mockedResponses.clear();
  }

  /**
   * Check if a URL is blocked
   */
  isBlocked(url: string): boolean {
    return this.blockedUrls.has(url);
  }

  /**
   * Get mocked response for a URL
   */
  getMockedResponse(url: string): { status: number; body: string } | undefined {
    return this.mockedResponses.get(url);
  }

  /**
   * Reset the sandbox
   */
  reset(): void {
    this.blockedUrls.clear();
    this.mockedResponses.clear();
  }
}

/**
 * Complete test sandbox
 */
export class TestSandbox {
  private fs?: FileSystemSandbox;
  private env?: EnvironmentSandbox;
  private db?: DatabaseSandbox;
  private network?: NetworkSandbox;
  private config: SandboxConfig;

  constructor(config: SandboxConfig = {}) {
    this.config = {
      enableFileSystem: true,
      enableEnvironment: true,
      enableDatabase: false,
      enableNetwork: false,
      ...config,
    };

    this.setup();
  }

  /**
   * Setup the sandbox
   */
  private setup(): void {
    if (this.config.enableFileSystem) {
      this.fs = new FileSystemSandbox(this.config);
    }

    if (this.config.enableEnvironment) {
      this.env = new EnvironmentSandbox();
    }

    if (this.config.enableDatabase) {
      this.db = new DatabaseSandbox(this.config);
    }

    if (this.config.enableNetwork) {
      this.network = new NetworkSandbox();
    }
  }

  /**
   * Get the file system sandbox
   */
  getFileSystem(): FileSystemSandbox | undefined {
    return this.fs;
  }

  /**
   * Get the environment sandbox
   */
  getEnvironment(): EnvironmentSandbox | undefined {
    return this.env;
  }

  /**
   * Get the database sandbox
   */
  getDatabase(): DatabaseSandbox | undefined {
    return this.db;
  }

  /**
   * Get the network sandbox
   */
  getNetwork(): NetworkSandbox | undefined {
    return this.network;
  }

  /**
   * Clean up the sandbox
   */
  async cleanup(): Promise<void> {
    if (this.env) {
      this.env.restore();
    }

    if (this.network) {
      this.network.reset();
    }

    // File system and database cleanup is handled by their own contexts
  }

  /**
   * Run a function in the sandbox
   */
  async run<T>(fn: (sandbox: TestSandbox) => T | Promise<T>): Promise<T> {
    try {
      return await fn(this);
    } finally {
      await this.cleanup();
    }
  }
}

/**
 * Helper function to run a test in a sandbox
 */
export async function withSandbox<T>(
  config: SandboxConfig,
  fn: (sandbox: TestSandbox) => T | Promise<T>
): Promise<T> {
  const sandbox = new TestSandbox(config);

  try {
    return await fn(sandbox);
  } finally {
    await sandbox.cleanup();
  }
}

/**
 * Helper function to run a test with a file system sandbox
 */
export async function withFileSystemSandbox<T>(
  fn: (sandbox: FileSystemSandbox) => T | Promise<T>
): Promise<T> {
  const sandbox = new FileSystemSandbox();

  try {
    return await fn(sandbox);
  } finally {
    // Cleanup is handled by the context
  }
}

/**
 * Helper function to run a test with an environment sandbox
 */
export async function withEnvironmentSandbox<T>(
  fn: (sandbox: EnvironmentSandbox) => T | Promise<T>
): Promise<T> {
  const sandbox = new EnvironmentSandbox();

  try {
    return await fn(sandbox);
  } finally {
    sandbox.restore();
  }
}

/**
 * Helper function to run a test with a database sandbox
 */
export async function withDatabaseSandbox<T>(
  fn: (sandbox: DatabaseSandbox) => T | Promise<T>
): Promise<T> {
  const sandbox = new DatabaseSandbox();

  try {
    return await fn(sandbox);
  } finally {
    // Cleanup is handled by the context
  }
}
