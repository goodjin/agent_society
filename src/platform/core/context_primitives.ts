/**
 * Context Primitives Implementation
 *
 * Provides core CRUD operations for managing agent contexts.
 * Contexts are used to store and retrieve agent-specific data during execution.
 *
 * @module core/context_primitives
 */

import { randomUUID } from 'node:crypto';
import { readFile, writeFile, unlink, mkdir } from 'node:fs/promises';
import path from 'node:path';
import type {
  Context,
  CreateContextInput,
  UpdateContextInput,
  ContextQueryResult,
  ContextListOptions,
  ContextStatus,
  ContextPrimitives as IContextPrimitives
} from '../types/context.js';
import type { Logger } from '../../types/global.js';

/**
 * Context validation result
 */
interface ContextValidationResult {
  valid: boolean;
  errors: string[];
}

/**
 * Context storage data structure
 */
interface ContextStorage {
  contexts: Context[];
}

/**
 * Context Primitives constructor options
 */
export interface ContextPrimitivesOptions {
  /** Directory for persisting contexts */
  storageDir: string;
  /** Optional logger instance */
  logger?: Logger;
}

/**
 * Validate context data structure
 */
function validateContext(context: unknown): ContextValidationResult {
  const errors: string[] = [];

  if (!context || typeof context !== 'object') {
    errors.push('Context must be an object');
    return { valid: false, errors };
  }

  const ctx = context as Record<string, unknown>;

  if (typeof ctx['id'] !== 'string' || ctx['id'].length === 0) {
    errors.push('Context ID must be a non-empty string');
  }

  if (typeof ctx['name'] !== 'string' || ctx['name'].length === 0) {
    errors.push('Context name must be a non-empty string');
  }

  if (typeof ctx['data'] !== 'object' || ctx['data'] === null) {
    errors.push('Context data must be an object');
  }

  if (typeof ctx['createdAt'] !== 'string' || ctx['createdAt'].length === 0) {
    errors.push('Context createdAt must be a non-empty string');
  }

  if (typeof ctx['updatedAt'] !== 'string' || ctx['updatedAt'].length === 0) {
    errors.push('Context updatedAt must be a non-empty string');
  }

  const validStatuses: ContextStatus[] = ['active', 'archived', 'deleted'];
  if (!validStatuses.includes(ctx['status'] as ContextStatus)) {
    errors.push(`Context status must be one of: ${validStatuses.join(', ')}`);
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Format local timestamp
 */
function formatLocalTimestamp(date: Date = new Date()): string {
  const pad2 = (n: number) => String(n).padStart(2, '0');
  const pad3 = (n: number) => String(n).padStart(3, '0');

  const yyyy = date.getFullYear();
  const MM = pad2(date.getMonth() + 1);
  const dd = pad2(date.getDate());
  const hh = pad2(date.getHours());
  const mm = pad2(date.getMinutes());
  const ss = pad2(date.getSeconds());
  const SSS = pad3(date.getMilliseconds());

  const offsetMin = -date.getTimezoneOffset();
  const sign = offsetMin >= 0 ? '+' : '-';
  const abs = Math.abs(offsetMin);
  const offH = pad2(Math.floor(abs / 60));
  const offM = pad2(abs % 60);

  return `${yyyy}-${MM}-${dd}T${hh}:${mm}:${ss}.${SSS}${sign}${offH}:${offM}`;
}

/**
 * Context Primitives Implementation
 *
 * Manages agent contexts with CRUD operations and persistence.
 */
export class ContextPrimitives implements IContextPrimitives {
  private storageDir: string;
  private _contexts: Map<string, Context>;
  private log: Logger | Console;

  constructor(options: ContextPrimitivesOptions) {
    this.storageDir = options.storageDir;
    this._contexts = new Map<string, Context>();
    this.log = options.logger ?? console;
  }

  /**
   * Initialize storage directory
   */
  async ensureReady(): Promise<void> {
    await mkdir(this.storageDir, { recursive: true });
  }

  /**
   * Load contexts from storage if exists
   */
  async loadIfExists(): Promise<void> {
    await this.ensureReady();
    const filePath = path.resolve(this.storageDir, 'contexts.json');

    try {
      const raw = await readFile(filePath, 'utf8');
      let data: unknown;

      try {
        data = JSON.parse(raw);
      } catch (parseErr: unknown) {
        const errMsg = parseErr instanceof Error ? parseErr.message : String(parseErr);
        this.log.error('Failed to parse contexts JSON', { filePath, error: errMsg });
        return;
      }

      if (!data || typeof data !== 'object') {
        this.log.warn('Invalid contexts data structure');
        return;
      }

      const storage = data as ContextStorage;
      if (!Array.isArray(storage.contexts)) {
        this.log.warn('Contexts data must contain an array');
        return;
      }

      // Validate and load contexts
      let validCount = 0;
      for (const context of storage.contexts) {
        const validation = validateContext(context);
        if (validation.valid) {
          this._contexts.set(context['id'], context as Context);
          validCount++;
        } else {
          this.log.warn('Invalid context data, skipping', {
            contextId: (context as Context).id,
            errors: validation.errors
          });
        }
      }

      this.log.info('Loaded contexts from storage', {
        total: storage.contexts.length,
        valid: validCount
      });
    } catch (err: unknown) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr.code !== 'ENOENT') {
        const errMsg = err instanceof Error ? err.message : String(err);
        this.log.warn('Failed to load contexts, starting with empty state', {
          filePath,
          error: errMsg
        });
      }
    }
  }

  /**
   * Persist contexts to storage
   */
  async persist(): Promise<void> {
    await this.ensureReady();
    const filePath = path.resolve(this.storageDir, 'contexts.json');

    const storage: ContextStorage = {
      contexts: Array.from(this._contexts.values())
    };

    try {
      await writeFile(filePath, JSON.stringify(storage, null, 2), 'utf8');
      this.log.debug('Persisted contexts', { count: this._contexts.size });
    } catch (err: unknown) {
      const errMsg = err instanceof Error ? err.message : String(err);
      this.log.error('Failed to persist contexts', { filePath, error: errMsg });
      throw err;
    }
  }

  /**
   * Create a new context
   */
  async createContext(input: CreateContextInput): Promise<Context> {
    const id = randomUUID();
    const now = formatLocalTimestamp();

    const context: Context = {
      id,
      name: input['name'],
      data: input.initialData ?? {},
      createdAt: now,
      updatedAt: now,
      status: 'active',
      parentId: input.parentId ?? null,
      metadata: input.metadata ?? {}
    };

    // Validate parent context exists if specified
    if (context.parentId && !this._contexts.has(context.parentId)) {
      throw new Error(`Parent context not found: ${context.parentId}`);
    }

    this._contexts.set(id, context);
    await this.persist();

    this.log.info('Created context', {
      id,
      name: context['name'],
      parentId: context.parentId
    });

    return context;
  }

  /**
   * Destroy a context
   */
  async destroyContext(contextId: string): Promise<boolean> {
    const context = this._contexts.get(contextId);
    if (!context) {
      this.log.warn('Context not found for destruction', { contextId });
      return false;
    }

    // Check if context has children
    const hasChildren = Array.from(this._contexts.values()).some(
      ctx => ctx.parentId === contextId
    );

    if (hasChildren) {
      throw new Error(`Cannot destroy context with child contexts: ${contextId}`);
    }

    this._contexts.delete(contextId);
    await this.persist();

    this.log.info('Destroyed context', { contextId, name: context['name'] });
    return true;
  }

  /**
   * Query a context by ID
   */
  async queryContext(contextId: string): Promise<ContextQueryResult> {
    const context = this._contexts.get(contextId) ?? null;

    if (!context) {
      this.log.debug('Context not found', { contextId });
      return { context: null, error: `Context not found: ${contextId}` };
    }

    this.log.debug('Queried context', { contextId, name: context['name'] });
    return { context };
  }

  /**
   * Update a context
   */
  async updateContext(contextId: string, updates: UpdateContextInput): Promise<Context> {
    const context = this._contexts.get(contextId);

    if (!context) {
      throw new Error(`Context not found: ${contextId}`);
    }

    // Apply updates
    if (updates['data'] !== undefined) {
      context['data'] = { ...context['data'], ...updates['data'] };
    }

    if (updates['status'] !== undefined) {
      context['status'] = updates['status'];
    }

    if (updates.metadata !== undefined) {
      context.metadata = { ...context.metadata, ...updates.metadata };
    }

    context['updatedAt'] = formatLocalTimestamp();

    this._contexts.set(contextId, context);
    await this.persist();

    this.log.info('Updated context', {
      contextId,
      name: context['name'],
      status: context['status']
    });

    return context;
  }

  /**
   * List contexts with optional filters
   */
  async listContexts(options: ContextListOptions = {}): Promise<Context[]> {
    let contexts = Array.from(this._contexts.values());

    // Filter by status
    if (options['status']) {
      contexts = contexts.filter(ctx => ctx['status'] === options['status']);
    }

    // Filter by parent
    if (options.parentId !== undefined) {
      contexts = contexts.filter(ctx => ctx.parentId === options.parentId);
    }

    // Sort by creation time (newest first)
    contexts.sort((a, b) => b['createdAt'].localeCompare(a['createdAt']));

    // Apply pagination
    if (options.offset !== undefined && options.offset > 0) {
      contexts = contexts.slice(options.offset);
    }

    if (options.limit !== undefined && options.limit > 0) {
      contexts = contexts.slice(0, options.limit);
    }

    return contexts;
  }

  /**
   * Archive a context
   */
  async archiveContext(contextId: string): Promise<Context> {
    return this.updateContext(contextId, { status: 'archived' });
  }

  /**
   * Get context count by status
   */
  getCountByStatus(): Record<string, number> {
    const counts: Record<string, number> = {};

    for (const context of this._contexts.values()) {
      counts[context['status']] = (counts[context['status']] ?? 0) + 1;
    }

    return counts;
  }

  /**
   * Reset to empty state (for testing)
   */
  resetToEmpty(): void {
    this._contexts.clear();
    this.log.info('Reset contexts to empty state');
  }

  /**
   * Delete storage file (for testing)
   */
  async deleteStorage(): Promise<void> {
    const filePath = path.resolve(this.storageDir, 'contexts.json');
    try {
      await unlink(filePath);
      this.log.info('Deleted contexts storage file', { filePath });
    } catch (err: unknown) {
      const nodeErr = err as NodeJS.ErrnoException;
      if (nodeErr.code !== 'ENOENT') {
        throw err;
      }
    }
  }
}
