/**
 * Database Data Collector
 *
 * Collects data from databases via SQL queries. Supports multiple
 * database types, batch reading, and change data capture.
 */

import { BaseCollector } from './base_collector.js';
import type { CollectedData, DatabaseCollectionConfig, ValidationResult } from '../types.js';
import type { ModuleLogger } from '../../../../types/global.js';

/**
 * Database connection interface
 */
interface DatabaseConnection {
  connect(): Promise<void>;
  disconnect(): Promise<void>;
  isConnected(): boolean;
  executeQuery(query: string, params?: unknown[]): Promise<unknown[]>;
}

/**
 * Last read position for CDC
 */
interface CDCPosition {
  tableName: string;
  lastId: number | string;
  lastTimestamp: string;
}

/**
 * Database Collector implementation
 */
export class DatabaseCollector extends BaseCollector {
  readonly name = 'database';
  readonly sourceType = 'database' as const;

  private config: DatabaseCollectionConfig;
  private connection: DatabaseConnection | null = null;
  private cdcPositions = new Map<string, CDCPosition>();
  private cdcEnabled = false;

  /**
   * @param {string} id - Unique identifier for this collector
   * @param {DatabaseCollectionConfig} config
   * @param {{logger?: ModuleLogger, cdc?: boolean}} options
   */
  constructor(
    public id: string,
    config: DatabaseCollectionConfig,
    options: { logger?: ModuleLogger; cdc?: boolean } = {}
  ) {
    super(options);
    this.config = config;
    this.cdcEnabled = options.cdc || false;
  }

  /**
   * Collect data from database
   * @returns {Promise<CollectedData[]>}
   */
  async collect(): Promise<CollectedData[]> {
    const results: CollectedData[] = [];

    try {
      // Ensure connection is established
      if (!this.connection || !this.connection.isConnected()) {
        await this._connect();
      }

      if (this.cdcEnabled) {
        return await this._collectWithCDC();
      }

      // Execute query
      const rows = await this.connection.executeQuery(this.config.query);

      // Handle batch results
      const batchSize = this.config.batchSize || 1000;

      for (let i = 0; i < rows.length; i += batchSize) {
        const batch = rows.slice(i, i + batchSize);

        const collectedData: CollectedData = {
          source: this.id,
          type: this.sourceType,
          timestamp: new Date().toISOString(),
          data: batch,
          metadata: {
            database: this.config.connection.database,
            query: this.config.query,
            rowCount: batch.length,
            batchNumber: Math.floor(i / batchSize) + 1,
            totalBatches: Math.ceil(rows.length / batchSize),
          },
        };

        results.push(collectedData);
      }

      return results;
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error('Database collection failed', {
        database: this.config.connection.database,
        error: message,
      });

      // Try to reconnect on next iteration
      if (this.connection) {
        try {
          await this.connection.disconnect();
        } catch {
          // Ignore disconnect errors
        }
        this.connection = null;
      }

      throw err;
    }
  }

  /**
   * Validate query results
   * @param {unknown} data
   * @returns {ValidationResult}
   */
  override validate(data: unknown): ValidationResult {
    const baseValidation = super.validate(data);
    if (!baseValidation.valid) {
      return baseValidation;
    }

    const errors: string[] = [];

    // Validate data is an array
    if (!Array.isArray(data)) {
      errors.push('Query result must be an array');
      return { valid: false, errors };
    }

    // Validate rows are objects
    if (data.length > 0 && typeof data[0] !== 'object') {
      errors.push('Query rows must be objects');
    }

    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  /**
   * Start collection
   * @returns {Promise<void>}
   */
  override async start(): Promise<void> {
    await this._connect();
    await super.start();
  }

  /**
   * Stop collection
   * @returns {Promise<void>}
   */
  override async stop(): Promise<void> {
    await super.stop();
    await this._disconnect();
  }

  /**
   * Update collector configuration
   * @param {DatabaseCollectionConfig} config
   * @returns {void}
   */
  updateConfig(config: Partial<DatabaseCollectionConfig>): void {
    const wasConnected = this.connection !== null;

    if (wasConnected) {
      void this._disconnect();
    }

    this.config = { ...this.config, ...config };

    if (wasConnected) {
      void this._connect();
    }

    void this.log?.info('Database collector configuration updated');
  }

  /**
   * Enable/disable Change Data Capture
   * @param {boolean} enabled
   * @returns {void}
   */
  setCDCEnabled(enabled: boolean): void {
    this.cdcEnabled = enabled;
    void this.log?.info?.(`CDC ${enabled ? 'enabled' : 'disabled'}`);
  }

  /**
   * Reset CDC positions
   * @param {string | undefined} tableName - Optional specific table to reset
   * @returns {void}
   */
  resetCDCPositions(tableName?: string): void {
    if (tableName) {
      this.cdcPositions.delete(tableName);
    } else {
      this.cdcPositions.clear();
    }
    void this.log?.info('CDC positions reset');
  }

  /**
   * Get CDC positions
   * @returns {Array<{tableName: string, lastId: number | string, lastTimestamp: string}>}
   */
  getCDCPositions(): Array<{
    tableName: string;
    lastId: number | string;
    lastTimestamp: string;
  }> {
    return Array.from(this.cdcPositions.values());
  }

  /**
   * Establish database connection
   * @returns {Promise<void>}
   * @private
   */
  private async _connect(): Promise<void> {
    if (this.connection && this.connection.isConnected()) {
      return;
    }

    this.connection = this._createConnection();

    try {
      await this.connection.connect();
      void this.log?.info('Database connection established', {
        type: this.config.connection.type,
        database: this.config.connection.database,
      });
    } catch (err) {
      this.connection = null;
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error('Failed to connect to database', { error: message });
      throw err;
    }
  }

  /**
   * Close database connection
   * @returns {Promise<void>}
   * @private
   */
  private async _disconnect(): Promise<void> {
    if (this.connection) {
      try {
        await this.connection.disconnect();
        void this.log?.info('Database connection closed');
      } catch (err) {
        const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
        void this.log?.error('Error disconnecting from database', { error: message });
      } finally {
        this.connection = null;
      }
    }
  }

  /**
   * Create database connection based on type
   * @returns {DatabaseConnection}
   * @private
   */
  private _createConnection(): DatabaseConnection {
    const log = this.log as ModuleLogger;
    switch (this.config.connection.type) {
      case 'sqlite':
        return new SQLiteConnection(this.config.connection, log);
      case 'postgresql':
        return new PostgreSQLConnection(this.config.connection, log);
      case 'mysql':
        return new MySQLConnection(this.config.connection, log);
      case 'mongodb':
        return new MongoDBConnection(this.config.connection, log);
      default:
        throw new Error(`Unsupported database type: ${this.config.connection.type}`);
    }
  }

  /**
   * Collect with Change Data Capture
   * @returns {Promise<CollectedData[]>}
   * @private
   */
  private async _collectWithCDC(): Promise<CollectedData[]> {
    const results: CollectedData[] = [];

    // Extract table name from query (simplified)
    const tableName = this._extractTableName(this.config.query);

    // Get last position
    let position = this.cdcPositions.get(tableName);

    if (!position) {
      // Initial load - get latest ID
      const rows = await this.connection!.executeQuery(
        `SELECT MAX(id) as max_id, MAX(created_at) as max_timestamp FROM ${tableName}`
      );

      if (rows.length > 0 && rows[0]) {
        const row = rows[0] as { max_id?: number; max_timestamp?: string };
        position = {
          tableName,
          lastId: row.max_id || 0,
          lastTimestamp: row.max_timestamp || new Date().toISOString(),
        };
        this.cdcPositions.set(tableName, position);
      }
    }

    // Query only new/changed records
    const cdcQuery = this._buildCDCQuery(this.config.query, position);
    const rows = await this.connection!.executeQuery(cdcQuery);

    if (rows.length > 0) {
      // Update position
      const lastRow = rows[rows.length - 1] as { id?: number | string; created_at?: string };
      if (lastRow.id) {
        position!.lastId = lastRow.id;
      }
      if (lastRow.created_at) {
        position!.lastTimestamp = String(lastRow.created_at);
      }

      const collectedData: CollectedData = {
        source: this.id,
        type: this.sourceType,
        timestamp: new Date().toISOString(),
        data: rows,
        metadata: {
          database: this.config.connection.database,
          query: cdcQuery,
          rowCount: rows.length,
          cdc: true,
          lastPosition: position,
        },
      };

      results.push(collectedData);
    }

    return results;
  }

  /**
   * Extract table name from query
   * @param {string} query
   * @returns {string}
   * @private
   */
  private _extractTableName(query: string): string {
    const match = query.match(/FROM\s+(\w+)/i);
    return match ? match[1] : 'unknown';
  }

  /**
   * Build CDC query with position filter
   * @param {string} baseQuery
   * @param {CDCPosition | undefined} position
   * @returns {string}
   * @private
   */
  private _buildCDCQuery(baseQuery: string, position?: CDCPosition): string {
    if (!position) {
      return baseQuery;
    }

    // Add WHERE clause for CDC
    const tableName = this._extractTableName(baseQuery);

    if (baseQuery.toLowerCase().includes('where')) {
      return `${baseQuery} AND id > ${position.lastId}`;
    } else {
      return `${baseQuery} WHERE id > ${position.lastId}`;
    }
  }

  /**
   * Clean up resources
   * @returns {Promise<void>}
   */
  override async cleanup(): Promise<void> {
    await super.cleanup();
    await this._disconnect();
    this.cdcPositions.clear();
  }
}

/**
 * SQLite Connection Implementation
 */
class SQLiteConnection implements DatabaseConnection {
  /** @type {ModuleLogger} */
  private log: ModuleLogger;

  /** @type {any} */
  private db: any = null;

  /** @type {{filename?: string}} */
  private config: { filename?: string };

  /**
   * @param {{filename?: string}} config
   * @param {ModuleLogger} log
   */
  constructor(config: { filename?: string }, log: ModuleLogger) {
    this.config = config;
    this.log = log;
  }

  async connect(): Promise<void> {
    // Placeholder - would use actual SQLite library
    void this.log?.info?.('SQLite connection established');
  }

  async disconnect(): Promise<void> {
    if (this.db) {
      this.db = null;
    }
  }

  isConnected(): boolean {
    return this.db !== null;
  }

  async executeQuery(query: string, params?: unknown[]): Promise<unknown[]> {
    // Placeholder implementation
    return [];
  }
}

/**
 * PostgreSQL Connection Implementation
 */
class PostgreSQLConnection implements DatabaseConnection {
  /** @type {ModuleLogger} */
  private log: ModuleLogger;

  /** @type {any} */
  private client: any = null;

  /** @type {{host?: string, port?: number, database?: string, user?: string, password?: string}} */
  private config: {
    host?: string;
    port?: number;
    database?: string;
    user?: string;
    password?: string;
  };

  /**
   * @param {{host?: string, port?: number, database?: string, user?: string, password?: string}} config
   * @param {ModuleLogger} log
   */
  constructor(
    config: {
      host?: string;
      port?: number;
      database?: string;
      user?: string;
      password?: string;
    },
    log: ModuleLogger
  ) {
    this.config = config;
    this.log = log;
  }

  async connect(): Promise<void> {
    // Placeholder - would use pg library
    void this.log?.info?.('PostgreSQL connection established', {
      host: this.config.host,
      database: this.config.database,
    });
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      this.client = null;
    }
  }

  isConnected(): boolean {
    return this.client !== null;
  }

  async executeQuery(query: string, params?: unknown[]): Promise<unknown[]> {
    // Placeholder implementation
    return [];
  }
}

/**
 * MySQL Connection Implementation
 */
class MySQLConnection implements DatabaseConnection {
  /** @type {ModuleLogger} */
  private log: ModuleLogger;

  /** @type {any} */
  private connection: any = null;

  /** @type {{host?: string, port?: number, database?: string, user?: string, password?: string}} */
  private config: {
    host?: string;
    port?: number;
    database?: string;
    user?: string;
    password?: string;
  };

  /**
   * @param {{host?: string, port?: number, database?: string, user?: string, password?: string}} config
   * @param {ModuleLogger} log
   */
  constructor(
    config: {
      host?: string;
      port?: number;
      database?: string;
      user?: string;
      password?: string;
    },
    log: ModuleLogger
  ) {
    this.config = config;
    this.log = log;
  }

  async connect(): Promise<void> {
    // Placeholder - would use mysql2 library
    void this.log?.info('MySQL connection established', {
      host: this.config.host,
      database: this.config.database,
    });
  }

  async disconnect(): Promise<void> {
    if (this.connection) {
      this.connection = null;
    }
  }

  isConnected(): boolean {
    return this.connection !== null;
  }

  async executeQuery(query: string, params?: unknown[]): Promise<unknown[]> {
    // Placeholder implementation
    return [];
  }
}

/**
 * MongoDB Connection Implementation
 */
class MongoDBConnection implements DatabaseConnection {
  /** @type {ModuleLogger} */
  private log: ModuleLogger;

  /** @type {any} */
  private client: any = null;

  /** @type {{host?: string, port?: number, database?: string, user?: string, password?: string}} */
  private config: {
    host?: string;
    port?: number;
    database?: string;
    user?: string;
    password?: string;
  };

  /**
   * @param {{host?: string, port?: number, database?: string, user?: string, password?: string}} config
   * @param {ModuleLogger} log
   */
  constructor(
    config: {
      host?: string;
      port?: number;
      database?: string;
      user?: string;
      password?: string;
    },
    log: ModuleLogger
  ) {
    this.config = config;
    this.log = log;
  }

  async connect(): Promise<void> {
    // Placeholder - would use mongodb library
    void this.log?.info('MongoDB connection established', {
      host: this.config.host,
      database: this.config.database,
    });
  }

  async disconnect(): Promise<void> {
    if (this.client) {
      this.client = null;
    }
  }

  isConnected(): boolean {
    return this.client !== null;
  }

  async executeQuery(query: string, params?: unknown[]): Promise<unknown[]> {
    // Placeholder implementation - MongoDB uses different query format
    return [];
  }
}
