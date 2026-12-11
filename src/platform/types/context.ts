/**
 * Context-related type definitions
 */

/**
 * Context data structure for storing agent context information
 */
export interface Context {
  /** Unique context identifier */
  id: string;
  /** Context name */
  name: string;
  /** Context data */
  data: Record<string, unknown>;
  /** Creation timestamp */
  createdAt: string;
  /** Last update timestamp */
  updatedAt: string;
  /** Context status */
  status: ContextStatus;
  /** Optional parent context ID */
  parentId?: string | null;
  /** Context metadata */
  metadata?: Record<string, unknown>;
}

/**
 * Context status enumeration
 */
export type ContextStatus = 'active' | 'archived' | 'deleted';

/**
 * Context creation input
 */
export interface CreateContextInput {
  name: string;
  initialData?: Record<string, unknown>;
  parentId?: string;
  metadata?: Record<string, unknown>;
}

/**
 * Context update input
 */
export interface UpdateContextInput {
  data?: Record<string, unknown>;
  status?: ContextStatus;
  metadata?: Record<string, unknown>;
}

/**
 * Context query result
 */
export interface ContextQueryResult {
  context: Context | null;
  error?: string;
}

/**
 * Context list options
 */
export interface ContextListOptions {
  status?: ContextStatus;
  parentId?: string;
  limit?: number;
  offset?: number;
}

/**
 * Context primitive operations interface
 */
export interface ContextPrimitives {
  /**
   * Create a new context
   * @param input - Context creation input
   * @returns The created context
   */
  createContext(input: CreateContextInput): Promise<Context>;

  /**
   * Destroy a context
   * @param contextId - Context ID to destroy
   * @returns True if destroyed, false if not found
   */
  destroyContext(contextId: string): Promise<boolean>;

  /**
   * Query a context by ID
   * @param contextId - Context ID to query
   * @returns The context or null if not found
   */
  queryContext(contextId: string): Promise<ContextQueryResult>;

  /**
   * Update a context
   * @param contextId - Context ID to update
   * @param updates - Update data
   * @returns The updated context
   */
  updateContext(contextId: string, updates: UpdateContextInput): Promise<Context>;

  /**
   * List contexts with optional filters
   * @param options - List options
   * @returns Array of contexts
   */
  listContexts(options?: ContextListOptions): Promise<Context[]>;

  /**
   * Archive a context
   * @param contextId - Context ID to archive
   * @returns The archived context
   */
  archiveContext(contextId: string): Promise<Context>;
}
