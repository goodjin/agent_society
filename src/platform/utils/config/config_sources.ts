/**
 * Configuration Sources
 *
 * This module provides various configuration sources including files, environment variables,
 * command-line arguments, and remote configuration sources.
 *
 * @module config_sources
 */

import { readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import * as path from "node:path";

/**
 * Priority level for configuration sources
 */
export enum ConfigSourcePriority {
  /** Lowest priority - base defaults */
  DEFAULT = 0,
  /** Configuration files */
  FILE = 100,
  /** Environment variables */
  ENVIRONMENT = 200,
  /** Command-line arguments */
  COMMAND_LINE = 300,
  /** Remote configuration */
  REMOTE = 400,
  /** Highest priority - runtime overrides */
  RUNTIME = 500
}

/**
 * Configuration change event
 */
export interface ConfigChangeEvent {
  /** Source that triggered the change */
  source: string;
  /** Configuration key that changed */
  key: string;
  /** Old value (if available) */
  oldValue?: any;
  /** New value */
  newValue: any;
  /** Timestamp of the change */
  timestamp: Date;
}

/**
 * Listener for configuration changes
 */
export type ConfigChangeListener = (event: ConfigChangeEvent) => void;

/**
 * Base interface for all configuration sources
 */
export interface ConfigSource {
  /** Unique source identifier */
  readonly name: string;
  /** Source priority (higher values override lower values) */
  readonly priority: ConfigSourcePriority;
  /** Whether the source supports watching for changes */
  readonly watchable: boolean;

  /**
   * Load configuration from this source
   */
  load(): Promise<Record<string, any>>;

  /**
   * Get a specific configuration value
   */
  get(key: string): any;

  /**
   * Check if the source has a specific key
   */
  has(key: string): boolean;

  /**
   * Watch for configuration changes (if supported)
   */
  watch?(listener: ConfigChangeListener): () => void;

  /**
   * Reload configuration from the source
   */
  reload?(): Promise<void>;

  /**
   * Cleanup resources
   */
  dispose?(): Promise<void>;
}

/**
 * File-based configuration source
 */
export class FileConfigSource implements ConfigSource {
  readonly name = 'file';
  readonly priority = ConfigSourcePriority.FILE;
  readonly watchable = true;

  private config: Record<string, any> = {};
  private watchers: Set<ConfigChangeListener> = new Set();
  private watcherCleanup?: () => void;

  constructor(
    private filePath: string,
    private options: {
      required?: boolean;
      encoding?: BufferEncoding;
    } = {}
  ) {
    this.options = {
      required: false,
      encoding: 'utf8',
      ...options
    };
  }

  async load(): Promise<Record<string, any>> {
    if (!existsSync(this.filePath)) {
      if (this.options.required) {
        throw new Error(`Required configuration file not found: ${this.filePath}`);
      }
      return {};
    }

    try {
      const content = await readFile(this.filePath, this.options.encoding!);
      this.config = JSON.parse(content);
      return this.config;
    } catch (error) {
      if (this.options.required) {
        throw new Error(`Failed to load configuration file: ${this.filePath}`);
      }
      return {};
    }
  }

  get(key: string): any {
    return this.getNestedValue(this.config, key);
  }

  has(key: string): boolean {
    return this.getNestedValue(this.config, key) !== undefined;
  }

  watch(listener: ConfigChangeListener): () => void {
    this.watchers.add(listener);

    // Lazy initialization of file watcher
    if (!this.watcherCleanup) {
      this.watcherCleanup = this.setupWatcher();
    }

    // Return cleanup function
    return () => {
      this.watchers.delete(listener);
      if (this.watchers.size === 0 && this.watcherCleanup) {
        this.watcherCleanup();
        this.watcherCleanup = undefined;
      }
    };
  }

  async reload(): Promise<void> {
    const oldConfig = { ...this.config };
    await this.load();

    // Detect changes and notify listeners
    this.detectChanges(oldConfig, this.config);
  }

  async dispose(): Promise<void> {
    if (this.watcherCleanup) {
      this.watcherCleanup();
      this.watcherCleanup = undefined;
    }
    this.watchers.clear();
  }

  private getNestedValue(obj: any, key: string): any {
    const parts = key.split('.');
    let current = obj;

    for (const part of parts) {
      if (current && typeof current === 'object' && part in current) {
        current = current[part];
      } else {
        return undefined;
      }
    }

    return current;
  }

  private setupWatcher(): () => void {
    // For now, use polling. In production, use fs.watch or chokidar
    const interval = setInterval(async () => {
      try {
        await this.reload();
      } catch (error) {
        // Silently ignore reload errors
      }
    }, 5000); // Poll every 5 seconds

    return () => clearInterval(interval);
  }

  private detectChanges(oldConfig: any, newConfig: any, prefix: string = ''): void {
    const allKeys = new Set([
      ...Object.keys(oldConfig || {}),
      ...Object.keys(newConfig || {})
    ]);

    for (const key of Array.from(allKeys)) {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      const oldValue = oldConfig?.[key];
      const newValue = newConfig?.[key];

      if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
        this.notifyChange(fullKey, oldValue, newValue);
      }

      // Recursively check nested objects
      if (typeof oldValue === 'object' && typeof newValue === 'object' &&
          oldValue !== null && newValue !== null) {
        this.detectChanges(oldValue, newValue, fullKey);
      }
    }
  }

  private notifyChange(key: string, oldValue: any, newValue: any): void {
    const event: ConfigChangeEvent = {
      source: this.name,
      key,
      oldValue,
      newValue,
      timestamp: new Date()
    };

    this.watchers.forEach(listener => {
      try {
        listener(event);
      } catch (error) {
        // Ignore listener errors
      }
    });
  }
}

/**
 * Environment variable configuration source
 */
export class EnvironmentConfigSource implements ConfigSource {
  readonly name = 'environment';
  readonly priority = ConfigSourcePriority.ENVIRONMENT;
  readonly watchable = false;

  private config: Record<string, any> = {};
  private prefix: string;

  constructor(options: { prefix?: string; separator?: string } = {}) {
    this.prefix = options.prefix || '';
    this.loadConfig();
  }

  async load(): Promise<Record<string, any>> {
    this.loadConfig();
    return this.config;
  }

  get(key: string): any {
    // Convert dot notation to environment variable format
    const envKey = this.convertKeyToEnv(key);
    const value = process.env[envKey];
    return value !== undefined ? this.parseValue(value) : undefined;
  }

  has(key: string): boolean {
    const envKey = this.convertKeyToEnv(key);
    return envKey in process.env;
  }

  private loadConfig(): void {
    this.config = {};

    for (const [key, value] of Object.entries(process.env)) {
      if (!this.prefix || key.startsWith(this.prefix)) {
        const configKey = this.convertEnvToKey(key);
        this.config[configKey] = this.parseValue(value);
      }
    }
  }

  private convertKeyToEnv(key: string): string {
    const envKey = key.toUpperCase().replace(/\./g, '_');
    return this.prefix ? `${this.prefix}${envKey}` : envKey;
  }

  private convertEnvToKey(envKey: string): string {
    const key = envKey
      .replace(this.prefix, '')
      .toLowerCase()
      .replace(/_+/g, '.');
    return key;
  }

  private parseValue(value: string): any {
    // Try to parse as JSON
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (value === 'null') return null;

    const num = Number(value);
    if (!isNaN(num)) return num;

    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
}

/**
 * Command-line argument configuration source
 */
export class CommandLineConfigSource implements ConfigSource {
  readonly name = 'command-line';
  readonly priority = ConfigSourcePriority.COMMAND_LINE;
  readonly watchable = false;

  private config: Record<string, any> = {};

  constructor(args: string[] = process.argv) {
    this.parseArgs(args);
  }

  async load(): Promise<Record<string, any>> {
    return this.config;
  }

  get(key: string): any {
    return this.config[key];
  }

  has(key: string): boolean {
    return key in this.config;
  }

  private parseArgs(args: string[]): void {
    this.config = {};

    for (let i = 0; i < args.length; i++) {
      const arg = args[i];

      // Parse --key=value or --key value
      if (arg.startsWith('--')) {
        const eqIndex = arg.indexOf('=');

        if (eqIndex > 0) {
          // --key=value format
          const key = arg.slice(2, eqIndex);
          const value = this.parseValue(arg.slice(eqIndex + 1));
          this.config[key] = value;
        } else {
          // --key value format
          const key = arg.slice(2);
          const nextArg = args[i + 1];

          if (nextArg && !nextArg.startsWith('--')) {
            this.config[key] = this.parseValue(nextArg);
            i++; // Skip next arg
          } else {
            this.config[key] = true;
          }
        }
      }

      // Parse -k value format (short options)
      if (arg.startsWith('-') && !arg.startsWith('--')) {
        const key = arg.slice(1);
        const nextArg = args[i + 1];

        if (nextArg && !nextArg.startsWith('-')) {
          this.config[key] = this.parseValue(nextArg);
          i++; // Skip next arg
        } else {
          this.config[key] = true;
        }
      }
    }
  }

  private parseValue(value: string): any {
    if (value === 'true') return true;
    if (value === 'false') return false;
    if (value === 'null') return null;

    const num = Number(value);
    if (!isNaN(num)) return num;

    try {
      return JSON.parse(value);
    } catch {
      return value;
    }
  }
}

/**
 * Remote configuration source (HTTP/HTTPS)
 */
export class RemoteConfigSource implements ConfigSource {
  readonly name = 'remote';
  readonly priority = ConfigSourcePriority.REMOTE;
  readonly watchable = true;

  private config: Record<string, any> = {};
  private watchers: Set<ConfigChangeListener> = new Set();
  private pollInterval?: NodeJS.Timeout;
  private lastETag?: string;

  constructor(
    private url: string,
    private options: {
      pollInterval?: number;
      headers?: Record<string, string>;
      required?: boolean;
    } = {}
  ) {
    this.options = {
      pollInterval: 60000, // 1 minute
      required: false,
      ...options
    };
  }

  async load(): Promise<Record<string, any>> {
    try {
      const headers: Record<string, string> = {
        'Accept': 'application/json',
        ...this.options.headers
      };

      if (this.lastETag) {
        headers['If-None-Match'] = this.lastETag;
      }

      const response = await fetch(this.url, {
        method: 'GET',
        headers
      });

      if (response.status === 304) {
        // Not modified
        return this.config;
      }

      if (!response.ok) {
        throw new Error(`HTTP ${response.status}: ${response.statusText}`);
      }

      const newETag = response.headers.get('ETag');
      if (newETag) {
        this.lastETag = newETag;
      }

      const contentType = response.headers.get('Content-Type');
      if (contentType && contentType.includes('application/json')) {
        const oldConfig = { ...this.config };
        this.config = await response.json();
        this.detectChanges(oldConfig, this.config);
      }

      return this.config;
    } catch (error) {
      if (this.options.required) {
        throw new Error(`Failed to load remote configuration: ${error}`);
      }
      return {};
    }
  }

  get(key: string): any {
    return this.getNestedValue(this.config, key);
  }

  has(key: string): boolean {
    return this.getNestedValue(this.config, key) !== undefined;
  }

  watch(listener: ConfigChangeListener): () => void {
    this.watchers.add(listener);

    // Start polling if not already started
    if (!this.pollInterval) {
      this.startPolling();
    }

    return () => {
      this.watchers.delete(listener);
      if (this.watchers.size === 0 && this.pollInterval) {
        clearInterval(this.pollInterval);
        this.pollInterval = undefined;
      }
    };
  }

  async reload(): Promise<void> {
    await this.load();
  }

  async dispose(): Promise<void> {
    if (this.pollInterval) {
      clearInterval(this.pollInterval);
      this.pollInterval = undefined;
    }
    this.watchers.clear();
  }

  private getNestedValue(obj: any, key: string): any {
    const parts = key.split('.');
    let current = obj;

    for (const part of parts) {
      if (current && typeof current === 'object' && part in current) {
        current = current[part];
      } else {
        return undefined;
      }
    }

    return current;
  }

  private startPolling(): void {
    this.pollInterval = setInterval(async () => {
      try {
        await this.reload();
      } catch (error) {
        // Silently ignore reload errors
      }
    }, this.options.pollInterval);
  }

  private detectChanges(oldConfig: any, newConfig: any, prefix: string = ''): void {
    const allKeys = new Set([
      ...Object.keys(oldConfig || {}),
      ...Object.keys(newConfig || {})
    ]);

    for (const key of Array.from(allKeys)) {
      const fullKey = prefix ? `${prefix}.${key}` : key;
      const oldValue = oldConfig?.[key];
      const newValue = newConfig?.[key];

      if (JSON.stringify(oldValue) !== JSON.stringify(newValue)) {
        this.notifyChange(fullKey, oldValue, newValue);
      }

      // Recursively check nested objects
      if (typeof oldValue === 'object' && typeof newValue === 'object' &&
          oldValue !== null && newValue !== null) {
        this.detectChanges(oldValue, newValue, fullKey);
      }
    }
  }

  private notifyChange(key: string, oldValue: any, newValue: any): void {
    const event: ConfigChangeEvent = {
      source: this.name,
      key,
      oldValue,
      newValue,
      timestamp: new Date()
    };

    this.watchers.forEach(listener => {
      try {
        listener(event);
      } catch (error) {
        // Ignore listener errors
      }
    });
  }
}

/**
 * Default configuration source
 */
export class DefaultConfigSource implements ConfigSource {
  readonly name = 'default';
  readonly priority = ConfigSourcePriority.DEFAULT;
  readonly watchable = false;

  constructor(private defaults: Record<string, any> = {}) {}

  async load(): Promise<Record<string, any>> {
    return { ...this.defaults };
  }

  get(key: string): any {
    return this.defaults[key];
  }

  has(key: string): boolean {
    return key in this.defaults;
  }
}

/**
 * Runtime configuration source (highest priority)
 */
export class RuntimeConfigSource implements ConfigSource {
  readonly name = 'runtime';
  readonly priority = ConfigSourcePriority.RUNTIME;
  readonly watchable = false;

  private config: Record<string, any> = {};

  constructor(initialConfig: Record<string, any> = {}) {
    this.config = { ...initialConfig };
  }

  async load(): Promise<Record<string, any>> {
    return { ...this.config };
  }

  get(key: string): any {
    return this.config[key];
  }

  has(key: string): boolean {
    return key in this.config;
  }

  /**
   * Set a configuration value at runtime
   */
  set(key: string, value: any): void {
    this.config[key] = value;
  }

  /**
   * Remove a configuration value
   */
  delete(key: string): void {
    delete this.config[key];
  }

  /**
   * Clear all runtime configuration
   */
  clear(): void {
    this.config = {};
  }
}

/**
 * Factory function to create configuration sources
 */
export class ConfigSourceFactory {
  /**
   * Create a file configuration source
   */
  static file(filePath: string, options?: { required?: boolean; encoding?: BufferEncoding }): FileConfigSource {
    return new FileConfigSource(filePath, options);
  }

  /**
   * Create an environment variable configuration source
   */
  static environment(options?: { prefix?: string; separator?: string }): EnvironmentConfigSource {
    return new EnvironmentConfigSource(options);
  }

  /**
   * Create a command-line argument configuration source
   */
  static commandLine(args?: string[]): CommandLineConfigSource {
    return new CommandLineConfigSource(args);
  }

  /**
   * Create a remote configuration source
   */
  static remote(url: string, options?: {
    pollInterval?: number;
    headers?: Record<string, string>;
    required?: boolean;
  }): RemoteConfigSource {
    return new RemoteConfigSource(url, options);
  }

  /**
   * Create a default configuration source
   */
  static defaults(config: Record<string, any>): DefaultConfigSource {
    return new DefaultConfigSource(config);
  }

  /**
   * Create a runtime configuration source
   */
  static runtime(initialConfig?: Record<string, any>): RuntimeConfigSource {
    return new RuntimeConfigSource(initialConfig);
  }
}
