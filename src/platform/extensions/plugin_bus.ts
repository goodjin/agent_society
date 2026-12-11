/**
 * Plugin Communication Bus
 * Main entry point for inter-plugin communication system
 *
 * Integrates:
 * - Event Bus (T-021-01)
 * - Service Registry (T-021-02)
 * - Shared Data Store (T-021-03)
 * - Protocol Manager (T-021-04)
 * - Security Manager (T-021-05)
 */

import { PluginEventBus } from './plugin_event_bus.js';
import { PluginServiceRegistry } from './plugin_service_registry.js';
import { PluginSharedDataStore } from './plugin_shared_data.js';
import { PluginProtocolManager } from './plugin_protocol.js';
import { PluginSecurityManager, PermissionType } from './plugin_security.js';
import { createNoopModuleLogger } from '../utils/logger/logger.js';

/**
 * Plugin Communication Bus Options
 */
export interface PluginBusOptions {
  logger?: any;
  securityPolicy?: {
    maxMessageSize?: number;
    maxEventRate?: number;
    allowedEventTypes?: string[];
    blockedPlugins?: string[];
  };
}

/**
 * Plugin Communication Bus
 * Central hub for all inter-plugin communication
 */
export class PluginCommunicationBus {
  private eventBus: PluginEventBus;
  private serviceRegistry: PluginServiceRegistry;
  private dataStore: PluginSharedDataStore;
  private protocolManager: PluginProtocolManager;
  private securityManager: PluginSecurityManager;
  private log: ReturnType<typeof createNoopModuleLogger>;
  private initialized = false;

  constructor(options?: PluginBusOptions) {
    this.log = options?.logger ?? createNoopModuleLogger();

    // Initialize components
    this.eventBus = new PluginEventBus({ logger: this.log });
    this.serviceRegistry = new PluginServiceRegistry({ logger: this.log });
    this.dataStore = new PluginSharedDataStore({ logger: this.log });
    this.protocolManager = new PluginProtocolManager({ logger: this.log });
    this.securityManager = new PluginSecurityManager({
      logger: this.log,
      policy: options?.securityPolicy
    });
  }

  /**
   * Initialize the communication bus
   */
  async initialize(): Promise<void> {
    if (this.initialized) {
      return;
    }

    void this.log.info('Initializing Plugin Communication Bus');
    this.initialized = true;
    void this.log.info('Plugin Communication Bus initialized');
  }

  /**
   * Register a plugin
   */
  async registerPlugin(
    pluginId: string,
    options?: {
      permissions?: string[];
      resourceLimits?: {
        maxMemory?: number;
        maxCpuPercent?: number;
        maxConcurrentOps?: number;
      };
      sandboxed?: boolean;
    }
  ): Promise<{ ok: boolean; error?: string }> {
    // Convert string permissions to PermissionType
    const permissions = (options?.permissions ?? [])
      .map(p => this.stringToPermission(p))
      .filter((p): p is PermissionType => p !== null);

    // Register security profile
    const profileResult = this.securityManager.registerProfile(pluginId, {
      permissions,
      limits: options?.resourceLimits,
      sandboxed: options?.sandboxed
    });

    if (!profileResult.ok) {
      return profileResult;
    }

    void this.log.info('Plugin registered', { pluginId });
    return { ok: true };
  }

  /**
   * Unregister a plugin
   */
  async unregisterPlugin(pluginId: string): Promise<void> {
    // Unsubscribe from all events
    this.eventBus.unsubscribeAll(pluginId);

    // Unregister all services
    this.serviceRegistry.unregisterAllServices(pluginId);

    // Clear data store entries
    this.dataStore.clearPluginData(pluginId);

    // Unregister security profile
    this.securityManager.unregisterProfile(pluginId);

    void this.log.info('Plugin unregistered', { pluginId });
  }

  /**
   * Get event bus
   */
  getEventBus(): PluginEventBus {
    return this.eventBus;
  }

  /**
   * Get service registry
   */
  getServiceRegistry(): PluginServiceRegistry {
    return this.serviceRegistry;
  }

  /**
   * Get data store
   */
  getDataStore(): PluginSharedDataStore {
    return this.dataStore;
  }

  /**
   * Get protocol manager
   */
  getProtocolManager(): PluginProtocolManager {
    return this.protocolManager;
  }

  /**
   * Get security manager
   */
  getSecurityManager(): PluginSecurityManager {
    return this.securityManager;
  }

  /**
   * Get comprehensive statistics
   */
  getStats(): {
    eventBus: ReturnType<PluginEventBus['getStats']>;
    serviceRegistry: ReturnType<PluginServiceRegistry['getStats']>;
    dataStore: ReturnType<PluginSharedDataStore['getStats']>;
    security: ReturnType<PluginSecurityManager['getStats']>;
    protocol: ReturnType<PluginProtocolManager['getProtocolInfo']>;
  } {
    return {
      eventBus: this.eventBus.getStats(),
      serviceRegistry: this.serviceRegistry.getStats(),
      dataStore: this.dataStore.getStats(),
      security: this.securityManager.getStats(),
      protocol: this.protocolManager.getProtocolInfo()
    };
  }

  /**
   * Shutdown the communication bus
   */
  async shutdown(): Promise<void> {
    void this.log.info('Shutting down Plugin Communication Bus');

    await this.eventBus.shutdown();
    await this.serviceRegistry.shutdown();
    await this.dataStore.shutdown();
    await this.protocolManager.shutdown();
    await this.securityManager.shutdown();

    this.initialized = false;
    void this.log.info('Plugin Communication Bus shut down');
  }

  /**
   * Convert string to PermissionType
   */
  private stringToPermission(permission: string): PermissionType | null {
    const enumValues = Object.values(PermissionType) as string[];
    if (enumValues.includes(permission)) {
      return permission as PermissionType;
    }
    return null;
  }
}

/**
 * Re-export types for convenience
 */
export * from './plugin_types.js';
export { PermissionType } from './plugin_security.js';
