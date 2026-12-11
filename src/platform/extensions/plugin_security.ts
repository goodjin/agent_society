/**
 * Plugin Security Manager
 * Implements security isolation, permissions, and audit logging
 */

import type {
  SecurityPolicy,
  ResourceLimits,
  AuditEntry
} from './plugin_types.js';
import { createNoopModuleLogger } from '../utils/logger/logger.js';

/**
 * Permission type
 */
enum PermissionType {
  /** Can publish events */
  PUBLISH_EVENTS = 'publish_events',
  /** Can subscribe to events */
  SUBSCRIBE_EVENTS = 'subscribe_events',
  /** Can register services */
  REGISTER_SERVICES = 'register_services',
  /** Can call services */
  CALL_SERVICES = 'call_services',
  /** Can read shared data */
  READ_DATA = 'read_data',
  /** Can write shared data */
  WRITE_DATA = 'write_data',
  /** Can create channels */
  CREATE_CHANNELS = 'create_channels',
  /** Can access network */
  NETWORK_ACCESS = 'network_access',
  /** Can access filesystem */
  FILESYSTEM_ACCESS = 'filesystem_access'
}

/**
 * Plugin security profile
 */
interface SecurityProfile {
  /** Plugin ID */
  pluginId: string;
  /** Granted permissions */
  permissions: Set<PermissionType>;
  /** Resource limits */
  limits: ResourceLimits;
  /** Is sandboxed */
  sandboxed: boolean;
  /** Creation timestamp */
  createdAt: number;
  /** Last activity timestamp */
  lastActivity: number;
}

/**
 * Resource usage tracker
 */
interface ResourceUsage {
  /** Current memory usage (bytes) */
  memory: number;
  /** Current CPU usage percentage */
  cpuPercent: number;
  /** Current concurrent operations */
  concurrentOps: number;
  /** Total events published */
  eventsPublished: number;
  /** Total service calls made */
  serviceCalls: number;
  /** Total data accesses */
  dataAccesses: number;
}

/**
 * Rate limiter state
 */
interface RateLimiterState {
  /** Request timestamps */
  requests: number[];
  /** Window size in ms */
  windowSize: number;
  /** Max requests per window */
  maxRequests: number;
}

/**
 * Plugin Security Manager
 * Manages plugin security, permissions, resource limits, and audit logging
 */
export class PluginSecurityManager {
  private profiles: Map<string, SecurityProfile> = new Map();
  private usage: Map<string, ResourceUsage> = new Map();
  private rateLimiters: Map<string, RateLimiterState> = new Map();
  private auditLog: AuditEntry[] = [];
  private blockedPlugins: Set<string> = new Set();
  private globalPolicy: SecurityPolicy;
  private log: ReturnType<typeof createNoopModuleLogger>;
  private readonly maxAuditLogSize = 1000;
  private readonly defaultLimits: ResourceLimits = {
    maxMemory: 100 * 1024 * 1024, // 100MB
    maxCpuPercent: 50,
    maxConcurrentOps: 10
  };

  constructor(options?: {
    logger?: any;
    policy?: Partial<SecurityPolicy>;
  }) {
    this.log = options?.logger ?? createNoopModuleLogger();
    this.globalPolicy = {
      maxMessageSize: options?.policy?.maxMessageSize ?? 1024 * 1024, // 1MB
      maxEventRate: options?.policy?.maxEventRate ?? 100, // per minute
      allowedEventTypes: options?.policy?.allowedEventTypes ?? [],
      blockedPlugins: options?.policy?.blockedPlugins ?? []
    };
  }

  /**
   * Register a plugin security profile
   */
  registerProfile(
    pluginId: string,
    options: {
      permissions?: PermissionType[];
      limits?: Partial<ResourceLimits>;
      sandboxed?: boolean;
    } = {}
  ): { ok: boolean; error?: string } {
    if (this.profiles.has(pluginId)) {
      return { ok: false, error: 'Profile already exists' };
    }

    const profile: SecurityProfile = {
      pluginId,
      permissions: new Set(options.permissions ?? []),
      limits: { ...this.defaultLimits, ...options.limits },
      sandboxed: options.sandboxed ?? true,
      createdAt: Date.now(),
      lastActivity: Date.now()
    };

    this.profiles.set(pluginId, profile);
    this.usage.set(pluginId, {
      memory: 0,
      cpuPercent: 0,
      concurrentOps: 0,
      eventsPublished: 0,
      serviceCalls: 0,
      dataAccesses: 0
    });

    // Initialize rate limiter
    this.rateLimiters.set(pluginId, {
      requests: [],
      windowSize: 60000, // 1 minute
      maxRequests: this.globalPolicy.maxEventRate
    });

    this.recordAudit({
      timestamp: Date.now(),
      pluginId,
      action: 'register_profile',
      target: pluginId,
      result: 'success'
    });

    void this.log.info('Security profile registered', { pluginId });
    return { ok: true };
  }

  /**
   * Unregister a plugin profile
   */
  unregisterProfile(pluginId: string): boolean {
    const result = this.profiles.delete(pluginId);
    this.usage.delete(pluginId);
    this.rateLimiters.delete(pluginId);
    this.blockedPlugins.delete(pluginId);

    if (result) {
      void this.log.info('Security profile unregistered', { pluginId });
    }

    return result;
  }

  /**
   * Check if plugin has permission
   */
  hasPermission(pluginId: string, permission: PermissionType): boolean {
    // Check if plugin is blocked
    if (this.blockedPlugins.has(pluginId)) {
      return false;
    }

    // Check if plugin is blocked by global policy
    if (this.globalPolicy.blockedPlugins.includes(pluginId)) {
      return false;
    }

    const profile = this.profiles.get(pluginId);
    if (!profile) {
      return false;
    }

    return profile.permissions.has(permission);
  }

  /**
   * Grant permission to plugin
   */
  grantPermission(pluginId: string, permission: PermissionType): { ok: boolean; error?: string } {
    const profile = this.profiles.get(pluginId);
    if (!profile) {
      return { ok: false, error: 'Profile not found' };
    }

    profile.permissions.add(permission);
    this.recordAudit({
      timestamp: Date.now(),
      pluginId,
      action: 'grant_permission',
      target: permission,
      result: 'success'
    });

    void this.log.debug('Permission granted', { pluginId, permission });
    return { ok: true };
  }

  /**
   * Revoke permission from plugin
   */
  revokePermission(pluginId: string, permission: PermissionType): { ok: boolean; error?: string } {
    const profile = this.profiles.get(pluginId);
    if (!profile) {
      return { ok: false, error: 'Profile not found' };
    }

    profile.permissions.delete(permission);
    this.recordAudit({
      timestamp: Date.now(),
      pluginId,
      action: 'revoke_permission',
      target: permission,
      result: 'success'
    });

    void this.log.debug('Permission revoked', { pluginId, permission });
    return { ok: true };
  }

  /**
   * Check rate limit
   */
  checkRateLimit(pluginId: string): { allowed: boolean; retryAfter?: number } {
    const limiter = this.rateLimiters.get(pluginId);
    if (!limiter) {
      return { allowed: false };
    }

    const now = Date.now();

    // Clean old requests
    limiter.requests = limiter.requests.filter(t => now - t < limiter.windowSize);

    // Check limit
    if (limiter.requests.length >= limiter.maxRequests) {
      const oldestRequest = limiter.requests[0];
      const retryAfter = limiter.windowSize - (now - oldestRequest);
      return { allowed: false, retryAfter };
    }

    // Add current request
    limiter.requests.push(now);
    return { allowed: true };
  }

  /**
   * Check resource limits
   */
  checkResourceLimits(pluginId: string): { ok: boolean; exceeded?: string[] } {
    const profile = this.profiles.get(pluginId);
    const usage = this.usage.get(pluginId);

    if (!profile || !usage) {
      return { ok: false, exceeded: ['profile_not_found'] };
    }

    const exceeded: string[] = [];

    if (usage.memory > profile.limits.maxMemory) {
      exceeded.push('memory');
    }

    if (usage.cpuPercent > profile.limits.maxCpuPercent) {
      exceeded.push('cpu');
    }

    if (usage.concurrentOps > profile.limits.maxConcurrentOps) {
      exceeded.push('concurrent_ops');
    }

    return { ok: exceeded.length === 0, exceeded: exceeded.length > 0 ? exceeded : undefined };
  }

  /**
   * Update resource usage
   */
  updateUsage(
    pluginId: string,
    delta: Partial<ResourceUsage>
  ): { ok: boolean; error?: string } {
    const usage = this.usage.get(pluginId);
    if (!usage) {
      return { ok: false, error: 'Usage tracker not found' };
    }

    if (delta.memory !== undefined) {
      usage.memory += delta.memory;
    }

    if (delta.cpuPercent !== undefined) {
      usage.cpuPercent = delta.cpuPercent;
    }

    if (delta.concurrentOps !== undefined) {
      usage.concurrentOps = delta.concurrentOps;
    }

    if (delta.eventsPublished !== undefined) {
      usage.eventsPublished += delta.eventsPublished;
    }

    if (delta.serviceCalls !== undefined) {
      usage.serviceCalls += delta.serviceCalls;
    }

    if (delta.dataAccesses !== undefined) {
      usage.dataAccesses += delta.dataAccesses;
    }

    // Update last activity
    const profile = this.profiles.get(pluginId);
    if (profile) {
      profile.lastActivity = Date.now();
    }

    return { ok: true };
  }

  /**
   * Block a plugin
   */
  blockPlugin(pluginId: string, reason?: string): { ok: boolean; error?: string } {
    if (!this.profiles.has(pluginId)) {
      return { ok: false, error: 'Profile not found' };
    }

    this.blockedPlugins.add(pluginId);
    this.recordAudit({
      timestamp: Date.now(),
      pluginId,
      action: 'block_plugin',
      target: pluginId,
      result: 'success',
      details: reason ? { reason } : undefined
    });

    void this.log.warn('Plugin blocked', { pluginId, reason });
    return { ok: true };
  }

  /**
   * Unblock a plugin
   */
  unblockPlugin(pluginId: string): boolean {
    const result = this.blockedPlugins.delete(pluginId);
    if (result) {
      this.recordAudit({
        timestamp: Date.now(),
        pluginId,
        action: 'unblock_plugin',
        target: pluginId,
        result: 'success'
      });
      void this.log.info('Plugin unblocked', { pluginId });
    }
    return result;
  }

  /**
   * Check if plugin is blocked
   */
  isBlocked(pluginId: string): boolean {
    return this.blockedPlugins.has(pluginId) || this.globalPolicy.blockedPlugins.includes(pluginId);
  }

  /**
   * Validate message against security policy
   */
  validateMessage(pluginId: string, messageSize: number, eventType: string): {
    ok: boolean;
    error?: string;
  } {
    // Check if plugin is blocked
    if (this.isBlocked(pluginId)) {
      return { ok: false, error: 'Plugin is blocked' };
    }

    // Check message size
    if (messageSize > this.globalPolicy.maxMessageSize) {
      return { ok: false, error: 'Message size exceeds limit' };
    }

    // Check event type whitelist
    if (this.globalPolicy.allowedEventTypes.length > 0 &&
        !this.globalPolicy.allowedEventTypes.includes(eventType)) {
      return { ok: false, error: 'Event type not allowed' };
    }

    return { ok: true };
  }

  /**
   * Get audit log
   */
  getAuditLog(filter?: {
    pluginId?: string;
    action?: string;
    result?: 'success' | 'failure' | 'blocked';
    limit?: number;
  }): AuditEntry[] {
    let log = this.auditLog;

    if (filter) {
      if (filter.pluginId) {
        log = log.filter(e => e.pluginId === filter.pluginId);
      }
      if (filter.action) {
        log = log.filter(e => e.action === filter.action);
      }
      if (filter.result) {
        log = log.filter(e => e.result === filter.result);
      }
      if (filter.limit) {
        log = log.slice(-filter.limit);
      }
    }

    return log.slice();
  }

  /**
   * Clear audit log
   */
  clearAuditLog(): void {
    this.auditLog = [];
    void this.log.debug('Audit log cleared');
  }

  /**
   * Get security statistics
   */
  getStats(): {
    totalProfiles: number;
    blockedPlugins: number;
    auditLogSize: number;
    totalEvents: number;
    totalServiceCalls: number;
    totalDataAccesses: number;
    pluginsByPermission: Record<string, number>;
  } {
    const pluginsByPermission: Record<string, number> = {};

    for (const profile of this.profiles.values()) {
      for (const permission of profile.permissions) {
        pluginsByPermission[permission] = (pluginsByPermission[permission] || 0) + 1;
      }
    }

    let totalEvents = 0;
    let totalServiceCalls = 0;
    let totalDataAccesses = 0;

    for (const usage of this.usage.values()) {
      totalEvents += usage.eventsPublished;
      totalServiceCalls += usage.serviceCalls;
      totalDataAccesses += usage.dataAccesses;
    }

    return {
      totalProfiles: this.profiles.size,
      blockedPlugins: this.blockedPlugins.size,
      auditLogSize: this.auditLog.length,
      totalEvents,
      totalServiceCalls,
      totalDataAccesses,
      pluginsByPermission
    };
  }

  /**
   * Get plugin resource usage
   */
  getUsage(pluginId: string): ResourceUsage | null {
    return this.usage.get(pluginId) ?? null;
  }

  /**
   * Get plugin profile
   */
  getProfile(pluginId: string): SecurityProfile | null {
    const profile = this.profiles.get(pluginId);
    if (!profile) {
      return null;
    }

    return {
      ...profile,
      permissions: new Set(profile.permissions) // Clone
    };
  }

  /**
   * Update global security policy
   */
  updatePolicy(policy: Partial<SecurityPolicy>): void {
    this.globalPolicy = { ...this.globalPolicy, ...policy };
    void this.log.info('Security policy updated', { policy: this.globalPolicy });
  }

  /**
   * Shutdown the security manager
   */
  async shutdown(): Promise<void> {
    this.profiles.clear();
    this.usage.clear();
    this.rateLimiters.clear();
    this.blockedPlugins.clear();
    void this.log.info('Security manager shut down');
  }

  /**
   * Record audit entry
   */
  private recordAudit(entry: AuditEntry): void {
    this.auditLog.push(entry);
    if (this.auditLog.length > this.maxAuditLogSize) {
      this.auditLog.shift();
    }
  }
}

/**
 * Export permission type enum
 */
export { PermissionType };
