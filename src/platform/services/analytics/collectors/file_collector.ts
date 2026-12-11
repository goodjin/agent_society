/**
 * File Data Collector
 *
 * Collects data from files and directories. Supports file monitoring,
 * log parsing, incremental reading, and log rotation handling.
 */

import { BaseCollector } from './base_collector.js';
import { readFileSync, readdirSync, statSync, existsSync, watch as fsWatch } from 'node:fs';
import type { CollectedData, FileCollectionConfig, ValidationResult } from '../types.js';
import type { ModuleLogger } from '../../../../types/global.js';

/**
 * File position tracker for incremental reading
 */
interface FilePosition {
  path: string;
  position: number;
  inode: number;
  lastModified: number;
}

/**
 * File Collector implementation
 */
export class FileCollector extends BaseCollector {
  readonly name = 'file';
  readonly sourceType = 'file' as const;

  private config: FileCollectionConfig;
  private filePositions = new Map<string, FilePosition>();
  private watchedFiles = new Set<string>();
  private watcher: ReturnType<typeof fsWatch> | null = null;
  private encoding: BufferEncoding;

  constructor(
    public id: string,
    config: FileCollectionConfig,
    options: { logger?: ModuleLogger } = {}
  ) {
    super(options);
    this.config = config;
    this.encoding = config.encoding || 'utf-8';
  }

  /**
   * Collect data from files
   */
  async collect(): Promise<CollectedData[]> {
    const results: CollectedData[] = [];

    try {
      const filePaths = await this._discoverFiles();

      for (const filePath of filePaths) {
        try {
          const fileData = await this._readFileIncremental(filePath);
          if (fileData) {
            results.push(fileData);
          }
        } catch (err) {
          const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
          void this.log?.error?.(`Failed to read file ${filePath}`, { error: message });
        }
      }

      return results;
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error?.('File collection failed', { error: message });
      throw err;
    }
  }

  /**
   * Validate file data
   */
  override validate(data: unknown): ValidationResult {
    const baseValidation = super.validate(data);
    if (!baseValidation.valid) {
      return baseValidation;
    }

    const errors: string[] = [];

    // Validate data is not empty
    if (typeof data === 'string' && data.trim().length === 0) {
      errors.push('File data is empty');
    }

    return {
      valid: errors.length === 0,
      errors: errors.length > 0 ? errors : undefined,
    };
  }

  /**
   * Start file watching
   */
  override async start(): Promise<void> {
    await super.start();

    if (this.config.followRolls) {
      await this._startWatching();
    }
  }

  /**
   * Stop file watching
   */
  override async stop(): Promise<void> {
    if (this.watcher) {
      this.watcher.close();
      this.watcher = null;
    }

    await super.stop();
  }

  /**
   * Discover files to collect
   */
  async _discoverFiles(): Promise<string[]> {
    const files: string[] = [];
    const targetPath = this.config.path;

    if (!existsSync(targetPath)) {
      void this.log?.warn('Path does not exist', { path: targetPath });
      return files;
    }

    const stat = statSync(targetPath);

    if (stat.isFile()) {
      files.push(targetPath);
    } else if (stat.isDirectory()) {
      const entries = readdirSync(targetPath, { withFileTypes: true });

      for (const entry of entries) {
        if (entry.isDirectory()) {
          continue;
        }

        const filePath = `${targetPath}/${entry.name}`;

        // Apply pattern filter if specified
        if (this.config.pattern) {
          const regex = new RegExp(this.config.pattern.replace(/\*/g, '.*'));
          if (!regex.test(entry.name)) {
            continue;
          }
        }

        files.push(filePath);
      }
    }

    return files;
  }

  /**
   * Read file incrementally (only new content since last read)
   */
  async _readFileIncremental(filePath: string): Promise<CollectedData | null> {
    const stat = statSync(filePath);
    const fileKey = filePath;

    // Get or create file position tracker
    let position = this.filePositions.get(fileKey);

    // Check for file rotation (inode change or size decrease)
    if (position && (stat.ino !== position.inode || stat.size < position.position)) {
      void this.log?.info('File rotation detected, starting from beginning', { path: filePath });
      position = undefined;
    }

    // Initialize position if needed
    if (!position) {
      position = {
        path: filePath,
        position: 0,
        inode: stat.ino,
        lastModified: stat.mtimeMs,
      };
      this.filePositions.set(fileKey, position);
    }

    // Check if file has new content
    if (stat.size <= position.position) {
      return null; // No new content
    }

    // Read new content
    const buffer = readFileSync(filePath, {
      flag: 'r'
    }).toString(this.encoding as BufferEncoding).slice(position.position);

    // Update position
    position.position = stat.size;
    position.lastModified = stat.mtimeMs;

    // Parse log entries if configured
    const parsedLines = this._parseLogLines(buffer);

    const collectedData: CollectedData = {
      source: this.id,
      type: this.sourceType,
      timestamp: new Date().toISOString(),
      data: parsedLines,
      metadata: {
        filePath,
        fileSize: stat.size,
        bytesProcessed: buffer.length,
        newPosition: position.position,
        encoding: this.encoding,
      },
    };

    void this.log?.debug?.(`Read ${buffer.length} bytes from ${filePath}`);
    return collectedData;
  }

  /**
   * Parse log lines from buffer
   */
  private _parseLogLines(buffer: string): string[] | Array<{ timestamp: string; level: string; message: string }> {
    const lines = buffer.split('\n').filter((line) => line.trim().length > 0);

    // Try to parse as structured logs
    const structuredLines: Array<{ timestamp: string; level: string; message: string }> = [];

    for (const line of lines) {
      // Common log format parsing
      const match = line.match(/^(\d{4}-\d{2}-\d{2}[T\s]\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})?)\s+(\w+)\s+(.+)$/);

      if (match) {
        structuredLines.push({
          timestamp: match[1],
          level: match[2],
          message: match[3],
        });
      }
    }

    // Return structured if we parsed most lines, otherwise return raw
    if (structuredLines.length > lines.length * 0.5) {
      return structuredLines;
    }

    return lines;
  }

  /**
   * Start watching files for changes
   */
  async _startWatching(): Promise<void> {
    const watchPath = this.config.path;

    try {
      this.watcher = fsWatch(watchPath, { persistent: false }, async (eventType, filename) => {
        if (!filename) {
          return;
        }

        const fullPath = `${watchPath}/${filename}`;

        // Apply pattern filter
        if (this.config.pattern) {
          const regex = new RegExp(this.config.pattern.replace(/\*/g, '.*'));
          if (!regex.test(filename)) {
            return;
          }
        }

        void this.log?.debug?.(`File event: ${eventType} on ${fullPath}`);

        // Trigger immediate collection on change
        try {
          const data = await this.collect();
          if (data.length > 0) {
            void this.log?.info?.(`Collected ${data.length} items from file change`);
          }
        } catch (err) {
          const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
          void this.log?.error?.('Collection triggered by file watch failed', { error: message });
        }
      });

      void this.log?.info?.(`Started watching ${watchPath}`);
    } catch (err) {
      const message = err && typeof err === 'object' && 'message' in err ? err.message : String(err);
      void this.log?.error('Failed to start file watching', { error: message });
    }
  }

  /**
   * Reset file positions
   */
  resetPositions(filePath?: string): void {
    if (filePath) {
      this.filePositions.delete(filePath);
    } else {
      this.filePositions.clear();
    }
    void this.log?.info?.('File positions reset');
  }

  /**
   * Get tracked file positions
   */
  getTrackedPositions(): Array<{
    path: string;
    position: number;
    inode: number;
    lastModified: number;
  }> {
    return Array.from(this.filePositions.values());
  }

  /**
   * Update collector configuration
   */
  updateConfig(config: Partial<FileCollectionConfig>): void {
    const wasWatching = this.watcher !== null;

    if (wasWatching) {
      void this.stop();
    }

    this.config = { ...this.config, ...config };

    if (wasWatching) {
      void this.start();
    }

    void this.log?.info?.('File collector configuration updated');
  }

  /**
   * Clean up resources
   */
  override async cleanup(): Promise<void> {
    await super.cleanup();
    this.filePositions.clear();
    this.watchedFiles.clear();
  }
}

/**
 * Log Parser - Parse various log formats
 */
export class LogParser {
  /**
   * Parse JSON log lines
   */
  static parseJsonLogs(lines: string[]): Array<{
    timestamp: string;
    level: string;
    message: string;
    [key: string]: unknown;
  }> {
    const results: Array<{
      timestamp: string;
      level: string;
      message: string;
      [key: string]: unknown;
    }> = [];

    for (const line of lines) {
      try {
        const parsed = JSON.parse(line);
        if (parsed.timestamp && (parsed.level || parsed.severity)) {
          results.push({
            timestamp: parsed.timestamp,
            level: parsed.level || parsed.severity,
            message: parsed.message || parsed.msg || line,
            ...parsed,
          });
        }
      } catch {
        // Skip invalid JSON lines
      }
    }

    return results;
  }

  /**
   * Parse Common Log Format (Apache/Nginx)
   */
  static parseCommonLogFormat(lines: string[]): Array<{
    timestamp: string;
    method: string;
    path: string;
    status: number;
    bytes: number;
  }> {
    const results: Array<{
      timestamp: string;
      method: string;
      path: string;
      status: number;
      bytes: number;
    }> = [];

    const logRegex = /^(\S+) \S+ \S+ \[([\w:\/]+\s[+\-]\d{4})\] "(\w+)\s+(\S+)\s+\S+" (\d{3}) (\d+|-)/;

    for (const line of lines) {
      const match = line.match(logRegex);
      if (match) {
        results.push({
          timestamp: match[2],
          method: match[3],
          path: match[4],
          status: parseInt(match[5], 10),
          bytes: match[6] === '-' ? 0 : parseInt(match[6], 10),
        });
      }
    }

    return results;
  }

  /**
   * Parse syslog format
   */
  static parseSyslog(lines: string[]): Array<{
    timestamp: string;
    host: string;
    process: string;
    pid: number | undefined;
    message: string;
  }> {
    const results: Array<{
      timestamp: string;
      host: string;
      process: string;
      pid: number | undefined;
      message: string;
    }> = [];

    const syslogRegex = /^(\w{3}\s+\d{1,2}\s+\d{2}:\d{2}:\d{2})\s+(\S+)\s+(\w+)(\[(\d+)\])?:\s+(.*)$/;

    for (const line of lines) {
      const match = line.match(syslogRegex);
      if (match) {
        results.push({
          timestamp: match[1],
          host: match[2],
          process: match[3],
          pid: match[5] ? parseInt(match[5], 10) : undefined,
          message: match[6],
        });
      }
    }

    return results;
  }
}
