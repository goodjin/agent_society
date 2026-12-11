/**
 * Analytics Data Collection System Type Definitions
 */

/**
 * Data source types
 */
export type DataSourceType = 'http' | 'file' | 'database' | 'webhook';

/**
 * Collection status
 */
export type CollectionStatus = 'idle' | 'collecting' | 'buffering' | 'error';

/**
 * Collected data structure
 */
export interface CollectedData {
  source: string; // Source identifier
  type: DataSourceType;
  timestamp: string; // ISO timestamp
  data: unknown; // Raw collected data
  metadata?: Record<string, unknown>;
}

/**
 * Validation result
 */
export interface ValidationResult {
  valid: boolean;
  errors?: string[];
}

/**
 * Collection statistics
 */
export interface CollectionStats {
  totalCollected: number;
  totalValidated: number;
  totalErrors: number;
  lastCollectionTime?: string;
  status: CollectionStatus;
}

/**
 * Data collector interface
 */
export interface DataCollector {
  /** Collector name */
  readonly name: string;
  /** Collection interval in milliseconds */
  readonly interval: number;
  /** Source type */
  readonly sourceType: DataSourceType;

  /** Collect data from source */
  collect(): Promise<CollectedData[]>;

  /** Validate collected data */
  validate(data: unknown): ValidationResult;

  /** Get collection statistics */
  getStats(): CollectionStats;

  /** Start collection */
  start(): Promise<void>;

  /** Stop collection */
  stop(): Promise<void>;
}

/**
 * HTTP collection config
 */
export interface HttpCollectionConfig {
  url: string;
  method?: 'GET' | 'POST';
  headers?: Record<string, string>;
  auth?: {
    type: 'basic' | 'bearer' | 'apiKey';
    credentials: Record<string, string>;
  };
  interval?: number;
  timeout?: number;
  expectedFields?: string[];
}

/**
 * File collection config
 */
export interface FileCollectionConfig {
  path: string;
  pattern?: string; // Glob pattern for file matching
  encoding?: BufferEncoding;
  interval?: number;
  followRolls?: boolean; // Follow log rotation
}

/**
 * Database collection config
 */
export interface DatabaseCollectionConfig {
  connection: {
    type: 'postgresql' | 'mysql' | 'sqlite' | 'mongodb';
    host?: string;
    port?: number;
    database?: string;
    user?: string;
    password?: string;
    filename?: string; // For SQLite
  };
  query: string;
  interval?: number;
  batchSize?: number;
}

/**
 * Buffer config
 */
export interface BufferConfig {
  maxSize: number; // Maximum buffer size in bytes
  maxItems: number; // Maximum number of items
  flushInterval: number; // Auto-flush interval in ms
  persistentPath?: string; // Path for persistent buffer storage
  overflowStrategy: 'drop' | 'flush' | 'block';
}

/**
 * Batch write result
 */
export interface BatchResult {
  written: number;
  failed: number;
  errors: Array<{ data: CollectedData; error: string }>;
}

/**
 * Buffer statistics
 */
export interface BufferStats {
  currentSize: number;
  currentItems: number;
  totalWritten: number;
  totalFlushed: number;
  overflowCount: number;
}
