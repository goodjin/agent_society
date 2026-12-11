/**
 * Plugin Shared Data Store
 * Implements secure data sharing between plugins
 */

import type {
  DataStoreEntry,
  DataPermissions,
  DataChangeEvent
} from './plugin_types.js';
import { createNoopModuleLogger } from '../utils/logger/logger.js';

/**
 * Data change listener
 */
type DataChangeListener = (event: DataChangeEvent) => void | Promise<void>;

/**
 * Data conflict resolution strategy
 */
enum ConflictResolution {
  /** Last write wins */
  LAST_WRITE_WINS = 'last_write_wins',
  /** First write wins */
  FIRST_WRITE_WINS = 'first_write_wins',
  /** Manual resolution required */
  MANUAL = 'manual',
  /** Merge values if possible */
  MERGE = 'merge'
}

/**
 * Plugin Shared Data Store
 * Manages secure data sharing between plugins with isolation and conflict resolution
 */
export class PluginSharedDataStore {
  private data: Map<string, DataStoreEntry> = new Map();
  private changeListeners: Map<string, Set<DataChangeListener>> = new Map();
  private pluginNamespaces: Map<string, Set<string>> = new Map();
  private pendingConflicts: Map<string, DataStoreEntry[]> = new Map();
  private log: ReturnType<typeof createNoopModuleLogger>;
  private changeHistory: DataChangeEvent[] = [];
  private readonly maxHistorySize = 500;
  private defaultConflictResolution = ConflictResolution.LAST_WRITE_WINS;

  constructor(options?: { logger?: any }) {
    this.log = options?.logger ?? createNoopModuleLogger();
  }

  /**
   * Set a data value
   */
  async set(
    key: string,
    value: unknown,
    owner: string,
    permissions: DataPermissions = { read: [], write: [] }
  ): Promise<{ ok: boolean; error?: string; conflict?: boolean }> {
    // Validate key
    if (!key || typeof key !== 'string') {
      return { ok: false, error: 'Invalid key' };
    }

    // Validate owner
    if (!owner || typeof owner !== 'string') {
      return { ok: false, error: 'Invalid owner' };
    }

    // Check for existing entry (potential conflict)
    const existing = this.data.get(key);
    const now = Date.now();

    if (existing) {
      // Check write permission
      if (!this.canWrite(owner, existing)) {
        return { ok: false, error: 'Permission denied' };
      }

      // Handle conflict
      if (existing.owner !== owner) {
        const conflictResult = this.handleConflict(key, existing, {
          key,
          value,
          owner,
          permissions,
          modifiedAt: now,
          version: existing.version + 1
        });

        if (conflictResult.conflict) {
          return { ok: false, conflict: true, error: 'Data conflict detected' };
        }
      }
    }

    // Create or update entry
    const entry: DataStoreEntry = {
      key,
      value,
      owner,
      permissions: permissions || { read: [], write: [] },
      modifiedAt: now,
      version: existing ? existing.version + 1 : 1
    };

    this.data.set(key, entry);

    // Record change
    this.recordChange({
      type: existing ? 'update' : 'create',
      key,
      oldValue: existing?.value,
      newValue: value,
      source: owner,
      timestamp: now
    });

    // Notify listeners
    await this.notifyListeners(key, {
      type: existing ? 'update' : 'create',
      key,
      oldValue: existing?.value,
      newValue: value,
      source: owner,
      timestamp: now
    });

    void this.log.debug('Data stored', { key, owner, version: entry.version });
    return { ok: true };
  }

  /**
   * Get a data value
   */
  get(key: string, pluginId: string): { ok: boolean; data?: unknown; error?: string } {
    const entry = this.data.get(key);

    if (!entry) {
      return { ok: false, error: 'Key not found' };
    }

    // Check read permission
    if (!this.canRead(pluginId, entry)) {
      return { ok: false, error: 'Permission denied' };
    }

    return { ok: true, data: entry.value };
  }

  /**
   * Delete a data value
   */
  async delete(key: string, pluginId: string): Promise<{ ok: boolean; error?: string }> {
    const entry = this.data.get(key);

    if (!entry) {
      return { ok: false, error: 'Key not found' };
    }

    // Check write permission
    if (!this.canWrite(pluginId, entry)) {
      return { ok: false, error: 'Permission denied' };
    }

    const value = entry.value;
    this.data.delete(key);

    // Record change
    this.recordChange({
      type: 'delete',
      key,
      oldValue: value,
      source: pluginId,
      timestamp: Date.now()
    });

    // Notify listeners
    await this.notifyListeners(key, {
      type: 'delete',
      key,
      oldValue: value,
      source: pluginId,
      timestamp: Date.now()
    });

    void this.log.debug('Data deleted', { key, pluginId });
    return { ok: true };
  }

  /**
   * Check if a key exists
   */
  has(key: string): boolean {
    return this.data.has(key);
  }

  /**
   * Get all keys accessible to a plugin
   */
  getKeys(pluginId: string): string[] {
    const keys: string[] = [];

    for (const [key, entry] of this.data.entries()) {
      if (this.canRead(pluginId, entry)) {
        keys.push(key);
      }
    }

    return keys;
  }

  /**
   * Get all data for a plugin (filtered by permissions)
   */
  getAll(pluginId: string): Record<string, unknown> {
    const result: Record<string, unknown> = {};

    for (const [key, entry] of this.data.entries()) {
      if (this.canRead(pluginId, entry)) {
        result[key] = entry.value;
      }
    }

    return result;
  }

  /**
   * Create a namespace for a plugin
   */
  createNamespace(pluginId: string, namespace: string): { ok: boolean; error?: string } {
    if (!this.pluginNamespaces.has(namespace)) {
      this.pluginNamespaces.set(namespace, new Set());
    }

    const owners = this.pluginNamespaces.get(namespace)!;
    if (owners.has(pluginId)) {
      return { ok: false, error: 'Plugin already owns this namespace' };
    }

    if (owners.size > 0) {
      return { ok: false, error: 'Namespace already owned by another plugin' };
    }

    owners.add(pluginId);
    void this.log.info('Namespace created', { namespace, pluginId });
    return { ok: true };
  }

  /**
   * Set value in namespace
   */
  async setInNamespace(
    namespace: string,
    key: string,
    value: unknown,
    pluginId: string,
    permissions?: DataPermissions
  ): Promise<{ ok: boolean; error?: string }> {
    const owners = this.pluginNamespaces.get(namespace);
    if (!owners || !owners.has(pluginId)) {
      return { ok: false, error: 'Namespace not owned by plugin' };
    }

    const fullKey = `${namespace}:${key}`;
    return this.set(fullKey, value, pluginId, permissions);
  }

  /**
   * Get value from namespace
   */
  getFromNamespace(namespace: string, key: string, pluginId: string): { ok: boolean; data?: unknown; error?: string } {
    const fullKey = `${namespace}:${key}`;
    return this.get(fullKey, pluginId);
  }

  /**
   * Subscribe to data changes
   */
  subscribe(key: string, listener: DataChangeListener): string {
    if (!this.changeListeners.has(key)) {
      this.changeListeners.set(key, new Set());
    }

    const listenerId = `${key}-${Date.now()}-${Math.random()}`;
    this.changeListeners.get(key)!.add(listener);

    void this.log.debug('Data change subscription created', { key, listenerId });
    return listenerId;
  }

  /**
   * Unsubscribe from data changes
   */
  unsubscribe(key: string, listenerId: string): boolean {
    const listeners = this.changeListeners.get(key);
    if (!listeners) {
      return false;
    }

    for (const listener of listeners) {
      if ((listener as any).id === listenerId) {
        listeners.delete(listener);
        void this.log.debug('Data change subscription removed', { key, listenerId });
        return true;
      }
    }

    return false;
  }

  /**
   * Resolve a data conflict
   */
  resolveConflict(key: string, resolution: 'accept' | 'reject' | 'merge'): { ok: boolean; error?: string } {
    const conflicts = this.pendingConflicts.get(key);
    if (!conflicts || conflicts.length === 0) {
      return { ok: false, error: 'No pending conflict' };
    }

    if (resolution === 'accept') {
      // Accept the conflicting value
      const conflicting = conflicts[0];
      this.data.set(key, conflicting);
      this.pendingConflicts.delete(key);
      void this.log.info('Conflict resolved (accepted)', { key });
      return { ok: true };
    }

    if (resolution === 'reject') {
      // Keep original value
      this.pendingConflicts.delete(key);
      void this.log.info('Conflict resolved (rejected)', { key });
      return { ok: true };
    }

    if (resolution === 'merge') {
      // Attempt merge (simple version: concatenate arrays/objects)
      const original = this.data.get(key);
      const conflicting = conflicts[0];

      if (!original) {
        return { ok: false, error: 'Original value not found' };
      }

      let merged: unknown;
      if (Array.isArray(original.value) && Array.isArray(conflicting.value)) {
        merged = [...original.value, ...conflicting.value];
      } else if (typeof original.value === 'object' && typeof conflicting.value === 'object') {
        merged = { ...original.value as object, ...conflicting.value as object };
      } else {
        return { ok: false, error: 'Cannot merge values' };
      }

      this.data.set(key, {
        ...original,
        value: merged,
        version: original.version + 1,
        modifiedAt: Date.now()
      });

      this.pendingConflicts.delete(key);
      void this.log.info('Conflict resolved (merged)', { key });
      return { ok: true };
    }

    return { ok: false, error: 'Invalid resolution' };
  }

  /**
   * Get all pending conflicts
   */
  getConflicts(): Array<{ key: string; conflicts: DataStoreEntry[] }> {
    const result: Array<{ key: string; conflicts: DataStoreEntry[] }> = [];

    for (const [key, conflicts] of this.pendingConflicts.entries()) {
      result.push({ key, conflicts: conflicts.slice() });
    }

    return result;
  }

  /**
   * Get change history
   */
  getHistory(key?: string, limit?: number): DataChangeEvent[] {
    let history = this.changeHistory;

    if (key) {
      history = history.filter(e => e.key === key);
    }

    if (limit) {
      history = history.slice(-limit);
    }

    return history.slice();
  }

  /**
   * Clear change history
   */
  clearHistory(): void {
    this.changeHistory = [];
    void this.log.debug('Change history cleared');
  }

  /**
   * Clear all data for a plugin
   */
  clearPluginData(pluginId: string): number {
    let count = 0;
    const keysToDelete: string[] = [];

    for (const [key, entry] of this.data.entries()) {
      if (entry.owner === pluginId) {
        keysToDelete.push(key);
      }
    }

    for (const key of keysToDelete) {
      this.data.delete(key);
      count++;
    }

    // Clear plugin namespaces
    for (const [namespace, owners] of this.pluginNamespaces.entries()) {
      if (owners.has(pluginId)) {
        this.pluginNamespaces.delete(namespace);
      }
    }

    if (count > 0) {
      void this.log.info('Plugin data cleared', { pluginId, count });
    }

    return count;
  }

  /**
   * Get statistics
   */
  getStats(): {
    totalEntries: number;
    totalNamespaces: number;
    pendingConflicts: number;
    totalListeners: number;
    entriesByPlugin: Record<string, number>;
  } {
    const entriesByPlugin: Record<string, number> = {};
    let totalListeners = 0;

    for (const entry of this.data.values()) {
      entriesByPlugin[entry.owner] = (entriesByPlugin[entry.owner] || 0) + 1;
    }

    for (const listeners of this.changeListeners.values()) {
      totalListeners += listeners.size;
    }

    return {
      totalEntries: this.data.size,
      totalNamespaces: this.pluginNamespaces.size,
      pendingConflicts: this.pendingConflicts.size,
      totalListeners,
      entriesByPlugin
    };
  }

  /**
   * Shutdown the data store
   */
  async shutdown(): Promise<void> {
    this.data.clear();
    this.changeListeners.clear();
    this.pluginNamespaces.clear();
    this.pendingConflicts.clear();
    this.changeHistory = [];
    void this.log.info('Shared data store shut down');
  }

  /**
   * Check if plugin can read entry
   */
  private canRead(pluginId: string, entry: DataStoreEntry): boolean {
    // Owner can always read
    if (entry.owner === pluginId) {
      return true;
    }

    // Check read permissions
    const permissions = entry.permissions;
    if (permissions.read.length === 0) {
      // Empty list means everyone can read
      return true;
    }

    return permissions.read.includes(pluginId);
  }

  /**
   * Check if plugin can write to entry
   */
  private canWrite(pluginId: string, entry: DataStoreEntry): boolean {
    // Owner can always write
    if (entry.owner === pluginId) {
      return true;
    }

    // Check write permissions
    const permissions = entry.permissions;
    if (permissions.write.length === 0) {
      // Empty list means only owner can write
      return false;
    }

    return permissions.write.includes(pluginId);
  }

  /**
   * Handle data conflict
   */
  private handleConflict(
    key: string,
    existing: DataStoreEntry,
    incoming: DataStoreEntry
  ): { conflict: boolean } {
    switch (this.defaultConflictResolution) {
      case ConflictResolution.LAST_WRITE_WINS:
        // Accept incoming (already prepared by caller)
        return { conflict: false };

      case ConflictResolution.FIRST_WRITE_WINS:
        // Keep existing
        return { conflict: false };

      case ConflictResolution.MANUAL:
        // Queue for manual resolution
        if (!this.pendingConflicts.has(key)) {
          this.pendingConflicts.set(key, []);
        }
        this.pendingConflicts.get(key)!.push(incoming);
        void this.log.warn('Data conflict detected, queued for resolution', { key });
        return { conflict: true };

      case ConflictResolution.MERGE:
        // Try to merge
        if (Array.isArray(existing.value) && Array.isArray(incoming.value)) {
          this.data.set(key, {
            ...existing,
            value: [...existing.value, ...incoming.value],
            version: existing.version + 1,
            modifiedAt: Date.now()
          });
          return { conflict: false };
        }
        if (typeof existing.value === 'object' && typeof incoming.value === 'object') {
          this.data.set(key, {
            ...existing,
            value: { ...existing.value as object, ...incoming.value as object },
            version: existing.version + 1,
            modifiedAt: Date.now()
          });
          return { conflict: false };
        }
        // Fall through to manual resolution
        this.pendingConflicts.set(key, [incoming]);
        return { conflict: true };

      default:
        return { conflict: false };
    }
  }

  /**
   * Record a change event
   */
  private recordChange(event: DataChangeEvent): void {
    this.changeHistory.push(event);
    if (this.changeHistory.length > this.maxHistorySize) {
      this.changeHistory.shift();
    }
  }

  /**
   * Notify listeners of a change
   */
  private async notifyListeners(key: string, event: DataChangeEvent): Promise<void> {
    const listeners = this.changeListeners.get(key);
    if (!listeners || listeners.size === 0) {
      return;
    }

    const notifications = Array.from(listeners).map(listener => {
      try {
        return Promise.race([
          listener(event),
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error('Listener timeout')), 5000)
          )
        ]);
      } catch (error) {
        void this.log.error('Data change listener error', {
          key,
          error: error instanceof Error ? error.message : String(error)
        });
        return Promise.resolve();
      }
    });

    await Promise.allSettled(notifications);
  }
}
