/**
 * Plugin Service Registry
 * Implements service registration, discovery, and calling
 */

import type {
  ServiceDefinition,
  ServiceMethod,
  ServiceRegistrationOptions,
  ServiceCallOptions,
  ServiceCallResult
} from './plugin_types.js';
import { createNoopModuleLogger } from '../utils/logger/logger.js';

/**
 * Service registration record
 */
interface ServiceRecord {
  /** Service definition */
  definition: ServiceDefinition;
  /** Registration options */
  options: Required<ServiceRegistrationOptions>;
  /** Registration timestamp */
  registeredAt: number;
  /** Last health check timestamp */
  lastHealthCheck: number;
  /** Whether service is healthy */
  healthy: boolean;
  /** Service implementation */
  implementation: Record<string, (...args: unknown[]) => Promise<unknown>>;
}

/**
 * Service call request
 */
interface ServiceCallRequest {
  /** Request ID */
  id: string;
  /** Service name */
  service: string;
  /** Method name */
  method: string;
  /** Parameters */
  params: unknown[];
  /** Options */
  options: ServiceCallOptions;
  /** Caller plugin ID */
  caller: string;
  /** Request timestamp */
  timestamp: number;
}

/**
 * Service call response
 */
interface ServiceCallResponse {
  /** Request ID */
  requestId: string;
  /** Result */
  result: ServiceCallResult;
  /** Completion timestamp */
  timestamp: number;
  /** Duration */
  duration: number;
}

/**
 * Plugin Service Registry
 * Manages service registration, discovery, and inter-plugin service calls
 */
export class PluginServiceRegistry {
  private services: Map<string, ServiceRecord> = new Map();
  private pendingCalls: Map<string, ServiceCallRequest> = new Map();
  private callHistory: ServiceCallResponse[] = [];
  private readonly maxHistorySize = 500;
  private log: ReturnType<typeof createNoopModuleLogger>;
  private nextRequestId = 0;
  private healthCheckInterval?: ReturnType<typeof setInterval>;

  constructor(options?: { logger?: any }) {
    this.log = options?.logger ?? createNoopModuleLogger();
  }

  /**
   * Register a service
   */
  registerService(
    definition: ServiceDefinition,
    implementation: Record<string, (...args: unknown[]) => Promise<unknown>>,
    options: ServiceRegistrationOptions = {}
  ): { ok: boolean; error?: string } {
    // Validate service definition
    const validation = this.validateServiceDefinition(definition);
    if (!validation.ok) {
      return { ok: false, error: validation.error };
    }

    // Validate implementation matches definition
    const implValidation = this.validateImplementation(definition, implementation);
    if (!implValidation.ok) {
      return { ok: false, error: implValidation.error };
    }

    const serviceKey = this.getServiceKey(definition.name, definition.pluginId);

    // Check if service already exists
    if (this.services.has(serviceKey)) {
      return { ok: false, error: `Service already registered: ${serviceKey}` };
    }

    const record: ServiceRecord = {
      definition,
      options: {
        priority: options.priority ?? 0,
        singleton: options.singleton ?? false,
        healthCheckInterval: options.healthCheckInterval ?? 60000
      },
      registeredAt: Date.now(),
      lastHealthCheck: Date.now(),
      healthy: true,
      implementation
    };

    this.services.set(serviceKey, record);

    void this.log.info('Service registered', {
      service: definition.name,
      version: definition.version,
      plugin: definition.pluginId,
      methodCount: Object.keys(definition.methods).length
    });

    // Start health check for this service
    this.scheduleHealthCheck(serviceKey);

    return { ok: true };
  }

  /**
   * Unregister a service
   */
  unregisterService(serviceName: string, pluginId: string): boolean {
    const serviceKey = this.getServiceKey(serviceName, pluginId);
    const result = this.services.delete(serviceKey);

    if (result) {
      void this.log.info('Service unregistered', { service: serviceName, plugin: pluginId });
    }

    return result;
  }

  /**
   * Unregister all services for a plugin
   */
  unregisterAllServices(pluginId: string): number {
    let count = 0;
    for (const [serviceKey] of this.services.entries()) {
      if (serviceKey.endsWith(`:${pluginId}`)) {
        this.services.delete(serviceKey);
        count++;
      }
    }

    if (count > 0) {
      void this.log.info('All plugin services unregistered', { pluginId, count });
    }

    return count;
  }

  /**
   * Discover services by name
   */
  discoverServices(serviceName: string): ServiceDefinition[] {
    const results: ServiceDefinition[] = [];

    for (const record of this.services.values()) {
      if (record.definition.name === serviceName && record.healthy) {
        results.push(record.definition);
      }
    }

    // Sort by priority (descending)
    results.sort((a, b) => {
      const keyA = this.getServiceKey(a.name, a.pluginId);
      const keyB = this.getServiceKey(b.name, b.pluginId);
      return this.services.get(keyB)!.options.priority - this.services.get(keyA)!.options.priority;
    });

    return results;
  }

  /**
   * Get service by name and plugin
   */
  getService(serviceName: string, pluginId: string): ServiceDefinition | null {
    const serviceKey = this.getServiceKey(serviceName, pluginId);
    const record = this.services.get(serviceKey);
    return record?.definition ?? null;
  }

  /**
   * Get all registered services
   */
  getAllServices(): ServiceDefinition[] {
    return Array.from(this.services.values())
      .filter(r => r.healthy)
      .map(r => r.definition);
  }

  /**
   * Call a service method
   */
  async callService<T = unknown>(
    serviceName: string,
    methodName: string,
    params: unknown[],
    options: ServiceCallOptions = {},
    caller: string
  ): Promise<ServiceCallResult<T>> {
    const requestId = this.generateRequestId();
    const request: ServiceCallRequest = {
      id: requestId,
      service: serviceName,
      method: methodName,
      params,
      options,
      caller,
      timestamp: Date.now()
    };

    this.pendingCalls.set(requestId, request);

    const startTime = Date.now();
    let result: ServiceCallResult<T>;

    try {
      // Find the best service instance
      const service = this.findBestService(serviceName);
      if (!service) {
        throw new Error(`Service not found: ${serviceName}`);
      }

      // Check if method exists
      const methodDef = service.definition.methods[methodName];
      if (!methodDef) {
        throw new Error(`Method not found: ${serviceName}.${methodName}`);
      }

      // Get implementation
      const implementation = service.implementation[methodName];
      if (!implementation) {
        throw new Error(`Method implementation not found: ${serviceName}.${methodName}`);
      }

      // Call with timeout and retry
      const timeout = options.timeout ?? 5000;
      const maxRetries = options.retry ?? 0;

      let lastError: Error | null = null;
      for (let attempt = 0; attempt <= maxRetries; attempt++) {
        try {
          const data = await Promise.race([
            implementation(...params),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('Service call timeout')), timeout)
            )
          ]) as T;

          result = { success: true, data };
          break;
        } catch (error) {
          lastError = error as Error;
          if (attempt < maxRetries) {
            void this.log.debug('Service call retry', {
              service: serviceName,
              method: methodName,
              attempt: attempt + 1,
              maxRetries: maxRetries + 1
            });
            await this.delay(100 * (attempt + 1)); // Exponential backoff
          }
        }
      }

      if (!result) {
        throw lastError ?? new Error('Service call failed');
      }

      void this.log.debug('Service call succeeded', {
        service: serviceName,
        method: methodName,
        caller,
        duration: Date.now() - startTime
      });
    } catch (error) {
      result = {
        success: false,
        error: error instanceof Error ? error.message : String(error),
        code: 'SERVICE_CALL_ERROR'
      };

      void this.log.error('Service call failed', {
        service: serviceName,
        method: methodName,
        caller,
        error: result.error
      });
    }

    // Record response
    const response: ServiceCallResponse = {
      requestId,
      result,
      timestamp: Date.now(),
      duration: Date.now() - startTime
    };

    this.addToHistory(response);
    this.pendingCalls.delete(requestId);

    return result;
  }

  /**
   * Check service health
   */
  async checkHealth(serviceName: string, pluginId: string): Promise<boolean> {
    const serviceKey = this.getServiceKey(serviceName, pluginId);
    const record = this.services.get(serviceKey);

    if (!record) {
      return false;
    }

    record.lastHealthCheck = Date.now();

    // If service has a health check method, call it
    const healthCheckMethod = record.implementation['healthCheck'];
    if (typeof healthCheckMethod === 'function') {
      try {
        const healthy = await healthCheckMethod();
        record.healthy = Boolean(healthy);
        return record.healthy;
      } catch {
        record.healthy = false;
        return false;
      }
    }

    return record.healthy;
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalServices: number;
    healthyServices: number;
    pendingCalls: number;
    historySize: number;
    servicesByPlugin: Record<string, number>;
    servicesByPriority: Record<number, number>;
  } {
    let healthyServices = 0;
    const servicesByPlugin: Record<string, number> = {};
    const servicesByPriority: Record<number, number> = {};

    for (const record of this.services.values()) {
      if (record.healthy) {
        healthyServices++;
      }
      servicesByPlugin[record.definition.pluginId] = (servicesByPlugin[record.definition.pluginId] || 0) + 1;
      servicesByPriority[record.options.priority] = (servicesByPriority[record.options.priority] || 0) + 1;
    }

    return {
      totalServices: this.services.size,
      healthyServices,
      pendingCalls: this.pendingCalls.size,
      historySize: this.callHistory.length,
      servicesByPlugin,
      servicesByPriority
    };
  }

  /**
   * Get call history
   */
  getCallHistory(serviceName?: string, limit?: number): ServiceCallResponse[] {
    let history = this.callHistory;

    if (serviceName) {
      history = history.filter(r => {
        const request = this.pendingCalls.get(r.requestId);
        return request?.service === serviceName;
      });
    }

    if (limit) {
      history = history.slice(-limit);
    }

    return history.slice();
  }

  /**
   * Clear call history
   */
  clearHistory(): void {
    this.callHistory = [];
    void this.log.debug('Service call history cleared');
  }

  /**
   * Shutdown the registry
   */
  async shutdown(): Promise<void> {
    if (this.healthCheckInterval) {
      clearInterval(this.healthCheckInterval);
    }

    this.services.clear();
    this.pendingCalls.clear();
    this.callHistory = [];

    void this.log.info('Service registry shut down');
  }

  /**
   * Validate service definition
   */
  private validateServiceDefinition(definition: ServiceDefinition): { ok: boolean; error?: string } {
    if (!definition.name || typeof definition.name !== 'string') {
      return { ok: false, error: 'Invalid service name' };
    }

    if (!definition.version || typeof definition.version !== 'string') {
      return { ok: false, error: 'Invalid service version' };
    }

    if (!definition.pluginId || typeof definition.pluginId !== 'string') {
      return { ok: false, error: 'Invalid plugin ID' };
    }

    if (!definition.methods || typeof definition.methods !== 'object') {
      return { ok: false, error: 'Invalid methods definition' };
    }

    return { ok: true };
  }

  /**
   * Validate implementation matches definition
   */
  private validateImplementation(
    definition: ServiceDefinition,
    implementation: Record<string, (...args: unknown[]) => Promise<unknown>>
  ): { ok: boolean; error?: string } {
    for (const methodName of Object.keys(definition.methods)) {
      if (typeof implementation[methodName] !== 'function') {
        return { ok: false, error: `Missing implementation for method: ${methodName}` };
      }
    }

    return { ok: true };
  }

  /**
   * Get service key
   */
  private getServiceKey(serviceName: string, pluginId: string): string {
    return `${serviceName}:${pluginId}`;
  }

  /**
   * Find best service instance (by priority)
   */
  private findBestService(serviceName: string): ServiceRecord | null {
    const candidates: ServiceRecord[] = [];

    for (const record of this.services.values()) {
      if (record.definition.name === serviceName && record.healthy) {
        candidates.push(record);
      }
    }

    if (candidates.length === 0) {
      return null;
    }

    // Sort by priority and return highest
    candidates.sort((a, b) => b.options.priority - a.options.priority);
    return candidates[0];
  }

  /**
   * Schedule health check for a service
   */
  private scheduleHealthCheck(serviceKey: string): void {
    // Health checks are performed periodically
    if (!this.healthCheckInterval) {
      this.healthCheckInterval = setInterval(async () => {
        for (const [key, record] of this.services.entries()) {
          const now = Date.now();
          if (now - record.lastHealthCheck > record.options.healthCheckInterval) {
            const [serviceName, pluginId] = key.split(':');
            await this.checkHealth(serviceName, pluginId);
          }
        }
      }, 30000); // Check every 30 seconds
    }
  }

  /**
   * Add call to history
   */
  private addToHistory(response: ServiceCallResponse): void {
    this.callHistory.push(response);
    if (this.callHistory.length > this.maxHistorySize) {
      this.callHistory.shift();
    }
  }

  /**
   * Generate unique request ID
   */
  private generateRequestId(): string {
    return `req-${Date.now()}-${++this.nextRequestId}`;
  }

  /**
   * Delay helper
   */
  private delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}
