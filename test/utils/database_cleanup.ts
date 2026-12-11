/**
 * Database Cleanup Utilities
 *
 * Provides utilities to clean up database state between tests.
 */

import Database from 'better-sqlite3';
import { join } from 'path';
import { existsSync, unlinkSync } from 'fs';
import { TestHelpers } from './test_helpers.js';

/**
 * Database cleanup configuration
 */
export interface DatabaseCleanupConfig {
  databasePath: string;
  tables?: string[];
  cleanupType?: 'drop' | 'truncate' | 'delete';
}

/**
 * Database cleaner class
 */
export class DatabaseCleaner {
  private config: DatabaseCleanupConfig;

  constructor(config: DatabaseCleanupConfig) {
    this.config = {
      cleanupType: 'delete',
      ...config,
    };
  }

  /**
   * Clean the database
   */
  clean(): void {
    const db = new Database(this.config.databasePath);

    try {
      if (this.config.tables && this.config.tables.length > 0) {
        this.cleanTables(db, this.config.tables);
      } else {
        this.cleanAllTables(db);
      }
    } finally {
      db.close();
    }
  }

  /**
   * Clean specific tables
   */
  private cleanTables(db: Database.Database, tables: string[]): void {
    for (const table of tables) {
      this.cleanTable(db, table);
    }
  }

  /**
   * Clean all tables in the database
   */
  private cleanAllTables(db: Database.Database): void {
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'"
      )
      .all() as { name: string }[];

    for (const { name } of tables) {
      this.cleanTable(db, name);
    }
  }

  /**
   * Clean a single table
   */
  private cleanTable(db: Database.Database, tableName: string): void {
    switch (this.config.cleanupType) {
      case 'drop':
        db.prepare(`DROP TABLE IF EXISTS ${tableName}`).run();
        break;
      case 'truncate':
        db.prepare(`DELETE FROM ${tableName}`).run();
        db.prepare(`DELETE FROM sqlite_sequence WHERE name='${tableName}'`).run();
        break;
      case 'delete':
      default:
        db.prepare(`DELETE FROM ${tableName}`).run();
        break;
    }
  }
}

/**
 * Test database manager
 */
export class TestDatabaseManager {
  private databases: Map<string, Database.Database>;
  private baseDir: string;

  constructor(baseDir: string = '/tmp/test-databases') {
    this.databases = new Map();
    this.baseDir = baseDir;
  }

  /**
   * Create a test database
   */
  createDatabase(name: string, schema?: string): Database.Database {
    const dbPath = join(this.baseDir, `${name}.db`);
    const db = new Database(dbPath);

    if (schema) {
      db.exec(schema);
    }

    this.databases.set(name, db);
    return db;
  }

  /**
   * Get a test database
   */
  getDatabase(name: string): Database.Database | undefined {
    return this.databases.get(name);
  }

  /**
   * Clean a test database
   */
  cleanDatabase(name: string, tables?: string[]): void {
    const db = this.databases.get(name);
    if (!db) {
      throw new Error(`Database ${name} not found`);
    }

    const cleaner = new DatabaseCleaner({
      databasePath: db.pragma('database_list', { simple: true }) as string,
      tables,
    });

    cleaner.clean();
  }

  /**
   * Drop a test database
   */
  dropDatabase(name: string): void {
    const db = this.databases.get(name);
    if (db) {
      db.close();
      this.databases.delete(name);

      const dbPath = join(this.baseDir, `${name}.db`);
      if (existsSync(dbPath)) {
        unlinkSync(dbPath);
      }
    }
  }

  /**
   * Clean up all test databases
   */
  cleanupAll(): void {
    for (const [name] of this.databases) {
      this.dropDatabase(name);
    }
  }

  /**
   * Execute a transaction
   */
  transaction<T>(
    dbName: string,
    fn: (db: Database.Database) => T
  ): T {
    const db = this.databases.get(dbName);
    if (!db) {
      throw new Error(`Database ${dbName} not found`);
    }

    return db.transaction(fn)();
  }

  /**
   * Create a backup of a database
   */
  backupDatabase(name: string, backupName: string): void {
    const db = this.databases.get(name);
    if (!db) {
      throw new Error(`Database ${name} not found`);
    }

    const backupPath = join(this.baseDir, `${backupName}.db`);
    db.backup(backupPath).then(() => {
      // Backup complete
    });
  }

  /**
   * Restore a database from a backup
   */
  restoreDatabase(backupName: string, targetName: string): void {
    const backupPath = join(this.baseDir, `${backupName}.db`);

    if (!existsSync(backupPath)) {
      throw new Error(`Backup ${backupName} not found`);
    }

    const targetPath = join(this.baseDir, `${targetName}.db`);

    // Copy the backup file
    const backupDb = new Database(backupPath);
    const targetDb = new Database(targetPath);

    backupDb.backup(targetPath).then(() => {
      backupDb.close();
      targetDb.close();
    });
  }
}

/**
 * Helper function to run a test with a clean database
 */
export async function withCleanDatabase<T>(
  dbManager: TestDatabaseManager,
  dbName: string,
  tables: string[],
  fn: (db: Database.Database) => T | Promise<T>
): Promise<T> {
  dbManager.cleanDatabase(dbName, tables);

  try {
    const db = dbManager.getDatabase(dbName);
    if (!db) {
      throw new Error(`Database ${dbName} not found`);
    }

    return await fn(db);
  } catch (error) {
    // Clean up on error
    dbManager.cleanDatabase(dbName, tables);
    throw error;
  }
}

/**
 * Helper function to run a test with a transaction
 */
export async function withTransaction<T>(
  dbManager: TestDatabaseManager,
  dbName: string,
  fn: (db: Database.Database) => T | Promise<T>
): Promise<T> {
  const db = dbManager.getDatabase(dbName);
  if (!db) {
    throw new Error(`Database ${dbName} not found`);
  }

  try {
    const result = await fn(db);
    return result;
  } catch (error) {
    // Transaction will be rolled back automatically
    throw error;
  }
}

/**
 * Helper function to create a test database with a schema
 */
export function createTestDatabase(
  dbManager: TestDatabaseManager,
  name: string,
  schema: string
): Database.Database {
  return dbManager.createDatabase(name, schema);
}

/**
 * Helper function to clean up a test database
 */
export function cleanupTestDatabase(
  dbManager: TestDatabaseManager,
  name: string
): void {
  dbManager.dropDatabase(name);
}

/**
 * Seed data for tests
 */
export class TestDataSeeder {
  private db: Database.Database;

  constructor(db: Database.Database) {
    this.db = db;
  }

  /**
   * Seed a table with data
   */
  seedTable(tableName: string, data: Record<string, unknown>[]): void {
    const insert = this.buildInsertStatement(tableName, data[0]);
    const stmt = this.db.prepare(insert);

    const insertMany = this.db.transaction((rows: Record<string, unknown>[]) => {
      for (const row of rows) {
        stmt.run(row);
      }
    });

    insertMany(data);
  }

  /**
   * Build an INSERT statement
   */
  private buildInsertStatement(
    tableName: string,
    row: Record<string, unknown>
  ): string {
    const columns = Object.keys(row).join(', ');
    const placeholders = Object.keys(row)
      .map(() => '?')
      .join(', ');

    return `INSERT INTO ${tableName} (${columns}) VALUES (${placeholders})`;
  }

  /**
   * Seed multiple tables
   */
  seedTables(data: Record<string, Record<string, unknown>[]>): void {
    for (const [tableName, rows] of Object.entries(data)) {
      this.seedTable(tableName, rows);
    }
  }

  /**
   * Clear a table
   */
  clearTable(tableName: string): void {
    this.db.prepare(`DELETE FROM ${tableName}`).run();
  }

  /**
   * Clear multiple tables
   */
  clearTables(tableNames: string[]): void {
    for (const tableName of tableNames) {
      this.clearTable(tableName);
    }
  }
}

/**
 * Helper function to run a test with seeded data
 */
export async function withSeededData<T>(
  dbManager: TestDatabaseManager,
  dbName: string,
  data: Record<string, Record<string, unknown>[]>,
  fn: (db: Database.Database, seeder: TestDataSeeder) => T | Promise<T>
): Promise<T> {
  const db = dbManager.getDatabase(dbName);
  if (!db) {
    throw new Error(`Database ${dbName} not found`);
  }

  const seeder = new TestDataSeeder(db);
  seeder.seedTables(data);

  try {
    return await fn(db, seeder);
  } finally {
    // Clean up seeded data
    const tables = Object.keys(data);
    const cleaner = new DatabaseCleaner({
      databasePath: db.pragma('database_list', { simple: true }) as string,
      tables,
      cleanupType: 'delete',
    });
    cleaner.clean();
  }
}
