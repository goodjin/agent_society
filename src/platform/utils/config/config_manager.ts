/**
 * Configuration Manager
 *
 * This is the main configuration management module that integrates all
 * configuration features including validation, multiple sources, merging,
 * dynamic updates, and security.
 *
 * @module config_manager
 */

import * as path from 'node:path';
import type { ConfigSource, ConfigChangeEvent, ConfigSourcePriority } from './config_sources.js';
import { ConfigSourceFactory } from './config_sources.js';
import type { ConfigValidator, ValidationResult, Schema } from './config_schema.js';
import {
  createAppConfigValidator,
  createLlmServiceValidator,
  createLlmConfigValidator
} from './config_schema.js';
import { ConfigMerger, MergeOptions, ConflictResolution } from './config_merger.js';
import { DynamicConfigManager, DynamicConfigOptions } from './dynamic_config.js';
import {
  ConfigSecurityManager,
  SecurityConfig,
  AccessOperation,
  createSanitizeMiddleware,
  createAccessControlMiddleware,
  DEFAULT_ACCESS_RULES
} from './config_security.js';

/**
 * Configuration manager options
 */
export interface ConfigManagerOptions {
  /** Configuration directory path */
  configDir?: string;
  /** Merge options */
  mergeOptions?: MergeOptions;
  /** Dynamic configuration options */
  dynamicOptions?: DynamicConfigOptions;
  /** Security configuration */
  securityConfig?: SecurityConfig;
  /** Whether to enable validation */
  enableValidation?: boolean;
  /** Whether to use default access rules */
  useDefaultAccessRules?: boolean;
}

/**
 * Loaded configuration with metadata
 */
export interface LoadedConfig {
  /** Merged configuration object */
  config: Record<string, any>;
  /** Source of each configuration value */
  sources: Record<string, string>;
  /** Validation result (if validation enabled) */
  validation?: ValidationResult;
  /** Any merge conflicts that occurred */
  conflicts: any[];
}

/**
 * Main configuration manager class
 */
export class ConfigManager {
  private merger: ConfigMerger;
  private dynamic: DynamicConfigManager;
  private security: ConfigSecurityManager;
  private validator?: ConfigValidator;
  private enableValidation: boolean;
  private configDir: string;
  private initialized: boolean = false;

  // Cache for loaded configuration
  private cache: Record<string, any> = {};
  private cacheSources: Record<string, string> = {};
  private cacheTimestamp: Date = new Date();

  constructor(options: ConfigManagerOptions = {}) {
    this.configDir = options.configDir || path.resolve(process.cwd(), 'config');

    // Initialize components
    this.merger = new ConfigMerger(options.mergeOptions);
    this.dynamic = new DynamicConfigManager(options.dynamicOptions);
    this.security = new ConfigSecurityManager(options.securityConfig);
    this.enableValidation = options.enableValidation ?? true;

    // Set up default access rules if enabled
    if (options.useDefaultAccessRules !== false) {
      DEFAULT_ACCESS_RULES.forEach(rule => this.security.addAccessRule(rule));
    }

    // Set up dynamic config to use security for audit logging
    if (options.securityConfig?.enableAudit) {
      this.setupAuditLogging();
    }
  }

  /**
   * Initialize the configuration manager with default sources
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    // Add default configuration sources
    await this.setupDefaultSources();

    // Set up validator
    if (this.enableValidation) {
      this.validator = createAppConfigValidator();
    }

    this.initialized = true;
  }

  /**
   * Add a custom configuration source
   */
  addSource(source: ConfigSource): void {
    this.merger.addSource(source);
    this.dynamic.addSource(source);
    this.invalidateCache();
  }

  /**
   * Remove a configuration source
   */
  async removeSource(sourceName: string): Promise<void> {
    this.merger.removeSource(sourceName);
    await this.dynamic.removeSource(sourceName);
    this.invalidateCache();
  }

  /**
   * Get a configuration value
   */
  async get<T>(key: string, defaultValue?: T): Promise<T> {
    // Auto-load if cache is empty
    if (Object.keys(this.cache).length === 0) {
      await this.load();
    }

    // Check cache first
    if (key in this.cache) {
      return this.cache[key] as T;
    }

    // Get from dynamic manager
    const value = await this.dynamic.get<T>(key, defaultValue);

    // Cache the value
    if (value !== undefined) {
      this.cache[key] = value;
    }

    return value as T;
  }

  /**
   * Get a configuration value with its source
   */
  async getWithSource(key: string): Promise<{ value: any; source: string } | undefined> {
    const value = await this.get(key);
    const source = this.cacheSources[key] || 'unknown';

    if (value !== undefined) {
      return { value, source };
    }

    return undefined;
  }

  /**
   * Set a runtime configuration value
   */
  async set(key: string, value: any, principal: string = 'system'): Promise<void> {
    // Check access
    const { allowed, reason } = this.security.checkAccess(
      key,
      AccessOperation.WRITE,
      principal
    );

    if (!allowed) {
      throw new Error(`Access denied: ${reason}`);
    }

    // Skip validation for runtime values (validation on full load only)
    // Runtime values are temporary overrides

    // Set the value
    await this.dynamic.set(key, value);
    this.cache[key] = value;
    this.cacheSources[key] = 'runtime';

    // Log audit
    this.security.logAudit({
      operation: AccessOperation.WRITE,
      principal,
      key,
      newValue: value,
      allowed: true
    });
  }

  /**
   * Delete a runtime configuration value
   */
  async delete(key: string, principal: string = 'system'): Promise<void> {
    // Check access
    const { allowed, reason } = this.security.checkAccess(
      key,
      AccessOperation.DELETE,
      principal
    );

    if (!allowed) {
      throw new Error(`Access denied: ${reason}`);
    }

    // Delete the value
    await this.dynamic.delete(key);
    delete this.cache[key];
    delete this.cacheSources[key];

    // Log audit
    this.security.logAudit({
      operation: AccessOperation.DELETE,
      principal,
      key,
      allowed: true
    });
  }

  /**
   * Check if a key exists
   */
  has(key: string): boolean {
    return key in this.cache || this.merger.has(key);
  }

  /**
   * Load and merge all configuration
   */
  async load(): Promise<LoadedConfig> {
    // Merge configuration from all sources
    const mergeResult = await this.merger.merge();
    let config = mergeResult.config;

    // Add runtime configuration
    const runtimeConfig = await this.dynamic.getAllConfig();
    config = { ...config, ...runtimeConfig };

    // Validate if enabled
    let validation: ValidationResult | undefined;
    if (this.validator && this.enableValidation) {
      validation = this.validator.validate(config);
    }

    // Update cache
    this.cache = config;
    this.cacheSources = mergeResult.sources;
    this.cacheTimestamp = new Date();

    return {
      config,
      sources: mergeResult.sources,
      validation,
      conflicts: mergeResult.conflicts
    };
  }

  /**
   * Reload all configuration sources
   */
  async reload(): Promise<void> {
    await this.dynamic.reload();
    this.invalidateCache();
    await this.load();
  }

  /**
   * Validate the current configuration
   */
  async validate(): Promise<ValidationResult> {
    const config = await this.load();

    if (this.validator) {
      return this.validator.validate(config.config);
    }

    return { valid: true, errors: [] };
  }

  /**
   * Get sanitized configuration (safe for logging)
   */
  async getSanitizedConfig(): Promise<Record<string, any>> {
    const config = await this.load();
    return this.security.sanitizeConfig(config.config);
  }

  /**
   * Subscribe to configuration changes
   */
  onChange(key: string, callback: (event: ConfigChangeEvent) => void): () => void {
    return this.dynamic.onChange(key, callback);
  }

  /**
   * Subscribe to all configuration changes
   */
  onAnyChange(callback: (event: ConfigChangeEvent) => void): () => void {
    return this.dynamic.onAnyChange(callback);
  }

  /**
   * Push configuration updates
   */
  async push(config: Record<string, any>, principal: string = 'system'): Promise<void> {
    // Check access for each key
    for (const key of Object.keys(config)) {
      const { allowed, reason } = this.security.checkAccess(
        key,
        AccessOperation.WRITE,
        principal
      );

      if (!allowed) {
        throw new Error(`Access denied for key "${key}": ${reason}`);
      }
    }

    // Validate if enabled
    if (this.validator && this.enableValidation) {
      const result = this.validator.validate(config);
      if (!result.valid) {
        throw new Error(
          `Validation failed: ${result.errors.map(e => e.message).join(', ')}`
        );
      }
    }

    // Push configuration
    await this.dynamic.push(config);

    // Update cache
    Object.assign(this.cache, config);

    // Log audit
    for (const [key, value] of Object.entries(config)) {
      this.security.logAudit({
        operation: AccessOperation.WRITE,
        principal,
        key,
        newValue: value,
        allowed: true
      });
    }
  }

  /**
   * Get audit log entries
   */
  getAuditLog(filter?: {
    operation?: AccessOperation;
    principal?: string;
    key?: string;
    startDate?: Date;
    endDate?: Date;
  }) {
    return this.security.getAuditLog(filter);
  }

  /**
   * Clear audit log
   */
  clearAuditLog(): void {
    this.security.clearAuditLog();
  }

  /**
   * Get change history
   */
  getHistory(limit?: number) {
    return this.dynamic.getHistory(limit);
  }

  /**
   * Get cache statistics
   */
  getCacheStats() {
    return {
      size: Object.keys(this.cache).length,
      timestamp: this.cacheTimestamp,
      sources: this.cacheSources
    };
  }

  /**
   * Invalidate the configuration cache
   */
  private invalidateCache(): void {
    this.cache = {};
    this.cacheSources = {};
    this.cacheTimestamp = new Date();
  }

  /**
   * Setup default configuration sources
   */
  private async setupDefaultSources(): Promise<void> {
    // File sources
    const appJsonPath = path.join(this.configDir, 'app.json');
    const appLocalJsonPath = path.join(this.configDir, 'app.local.json');

    if (existsSync(appLocalJsonPath)) {
      this.addSource(ConfigSourceFactory.file(appLocalJsonPath, { required: false }));
    }
    if (existsSync(appJsonPath)) {
      this.addSource(ConfigSourceFactory.file(appJsonPath, { required: false }));
    }

    // Environment variables
    this.addSource(ConfigSourceFactory.environment({ prefix: 'APP_' }));

    // Command-line arguments
    this.addSource(ConfigSourceFactory.commandLine());
  }

  /**
   * Setup audit logging
   */
  private setupAuditLogging(): void {
    this.dynamic.onAnyChange((event) => {
      this.security.logAudit({
        operation: AccessOperation.READ,
        principal: 'system',
        key: event.key,
        oldValue: event.oldValue,
        newValue: event.newValue,
        allowed: true
      });
    });
  }

  /**
   * Cleanup resources
   */
  async dispose(): Promise<void> {
    await this.dynamic.dispose();
  }
}

/**
 * Create a configuration manager with default settings
 */
export async function createConfigManager(
  options?: ConfigManagerOptions
): Promise<ConfigManager> {
  const manager = new ConfigManager(options);
  await manager.initialize();
  return manager;
}

/**
 * Helper function to check if file exists
 */
function existsSync(filePath: string): boolean {
  try {
    const fs = require('node:fs');
    return fs.existsSync(filePath);
  } catch {
    return false;
  }
}

/**
 * Singleton instance for global access
 */
let globalConfigManager: ConfigManager | null = null;

/**
 * Get or create the global configuration manager
 */
export async function getGlobalConfigManager(
  options?: ConfigManagerOptions
): Promise<ConfigManager> {
  if (!globalConfigManager) {
    globalConfigManager = await createConfigManager(options);
  }
  return globalConfigManager;
}

/**
 * Reset the global configuration manager
 */
export function resetGlobalConfigManager(): void {
  if (globalConfigManager) {
    globalConfigManager.dispose();
    globalConfigManager = null;
  }
}

// Re-export all types and utilities
export * from './config_sources.js';
export * from './config_schema.js';
export * from './config_merger.js';
export * from './dynamic_config.js';
export * from './config_security.js';
