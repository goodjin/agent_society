/**
 * Log Storage Implementation
 * Implements T-035-03: Log Storage with rotation and compression
 */

import { promisify } from 'node:util';
import { gzip, unzip } from 'node:zlib';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createReadStream, createWriteStream } from 'node:fs';

const gzipAsync = promisify(gzip);
const unzipAsync = promisify(unzip);

export interface StorageConfig {
  logDir: string;
  maxFileSize?: number; // bytes
  maxFiles?: number;
  compressionThreshold?: number; // number of files to keep uncompressed
  archiveDir?: string;
  cleanupInterval?: number; // milliseconds
}

export interface LogFileInfo {
  path: string;
  size: number;
  created: Date;
  modified: Date;
  compressed: boolean;
}

/**
 * Log Storage Manager
 */
export class LogStorageManager {
  private config: Required<StorageConfig>;
  private cleanupTimer?: NodeJS.Timeout;
  private currentFileSize: Map<string, number> = new Map();
  private _ready: boolean = false;

  constructor(config: StorageConfig) {
    this.config = {
      logDir: config.logDir,
      maxFileSize: config.maxFileSize || 10 * 1024 * 1024, // 10MB
      maxFiles: config.maxFiles || 100,
      compressionThreshold: config.compressionThreshold || 10,
      archiveDir: config.archiveDir || path.join(config.logDir, 'archive'),
      cleanupInterval: config.cleanupInterval || 60 * 60 * 1000 // 1 hour
    };

    this.initialize();
    this.startCleanup();
  }

  /**
   * Initialize storage directories
   */
  private async initialize(): Promise<void> {
    await fs.mkdir(this.config.logDir, { recursive: true });
    await fs.mkdir(this.config.archiveDir, { recursive: true });
    this._ready = true;
  }

  /**
   * Write log entry to file
   */
  async writeLog(filename: string, data: string): Promise<void> {
    // Ensure directories are initialized
    if (!this._ready) {
      await this.initialize();
    }

    const filePath = path.join(this.config.logDir, filename);

    // Update file size tracking
    const currentSize = this.currentFileSize.get(filePath) || 0;
    const newSize = currentSize + data.length;

    // Check if rotation is needed
    if (newSize > this.config.maxFileSize) {
      await this.rotateFile(filePath);
      this.currentFileSize.set(filePath, data.length);
    } else {
      this.currentFileSize.set(filePath, newSize);
    }

    await fs.appendFile(filePath, data, 'utf8');
  }

  /**
   * Rotate log file
   */
  private async rotateFile(filePath: string): Promise<void> {
    const dir = path.dirname(filePath);
    const basename = path.basename(filePath, '.log');
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const rotatedPath = path.join(dir, `${basename}.${timestamp}.log`);

    // Rename current file to rotated file
    try {
      await fs.rename(filePath, rotatedPath);
    } catch (error) {
      // File might not exist yet
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
        throw error;
      }
    }

    // Check if we need to compress old files
    await this.checkAndCompress(dir);

    // Check if we need to archive files
    await this.checkAndArchive(dir);
  }

  /**
   * Compress old log files
   */
  private async checkAndCompress(dir: string): Promise<void> {
    const files = await this.listLogFiles(dir);
    const uncompressed = files.filter(f => !f.compressed);

    if (uncompressed.length > this.config.compressionThreshold) {
      // Compress the oldest uncompressed files
      const toCompress = uncompressed
        .sort((a, b) => a.created.getTime() - b.created.getTime())
        .slice(0, uncompressed.length - this.config.compressionThreshold);

      for (const file of toCompress) {
        await this.compressFile(file.path);
      }
    }
  }

  /**
   * Compress a single file
   */
  private async compressFile(filePath: string): Promise<void> {
    const compressedPath = `${filePath}.gz`;

    const data = await fs.readFile(filePath);
    const compressed = await gzipAsync(data);

    await fs.writeFile(compressedPath, compressed);
    await fs.unlink(filePath);
  }

  /**
   * Archive old log files
   */
  private async checkAndArchive(dir: string): Promise<void> {
    const files = await this.listLogFiles(dir);

    if (files.length > this.config.maxFiles) {
      // Archive the oldest files
      const toArchive = files
        .sort((a, b) => a.created.getTime() - b.created.getTime())
        .slice(0, files.length - this.config.maxFiles);

      for (const file of toArchive) {
        await this.archiveFile(file.path);
      }
    }
  }

  /**
   * Archive a file to the archive directory
   */
  private async archiveFile(filePath: string): Promise<void> {
    const basename = path.basename(filePath);
    const archivePath = path.join(this.config.archiveDir, basename);

    await fs.rename(filePath, archivePath);
  }

  /**
   * List all log files in a directory
   */
  async listLogFiles(dir: string): Promise<LogFileInfo[]> {
    const entries = await fs.readdir(dir, { withFileTypes: true });

    const files: LogFileInfo[] = [];

    for (const entry of entries) {
      if (entry.isDirectory()) continue;

      const filePath = path.join(dir, entry.name);
      const stats = await fs.stat(filePath);

      // Only process .log and .log.gz files
      if (!entry.name.endsWith('.log') && !entry.name.endsWith('.log.gz')) {
        continue;
      }

      files.push({
        path: filePath,
        size: stats.size,
        created: stats.birthtime,
        modified: stats.mtime,
        compressed: entry.name.endsWith('.gz')
      });
    }

    return files;
  }

  /**
   * Read and decompress a log file
   */
  async readLogFile(filePath: string): Promise<string> {
    if (filePath.endsWith('.gz')) {
      const compressed = await fs.readFile(filePath);
      const decompressed = await unzipAsync(compressed);
      return decompressed.toString('utf8');
    } else {
      return await fs.readFile(filePath, 'utf8');
    }
  }

  /**
   * Search log files by pattern
   */
  async searchLogs(
    pattern: RegExp,
    options?: {
      startDate?: Date;
      endDate?: Date;
      filePattern?: RegExp;
    }
  ): Promise<Array<{ file: string; line: string; lineNumber: number }>> {
    const files = await this.listLogFiles(this.config.logDir);

    const results: Array<{ file: string; line: string; lineNumber: number }> = [];

    for (const file of files) {
      // Filter by file pattern
      if (options?.filePattern && !options.filePattern.test(file.path)) {
        continue;
      }

      // Filter by date range
      if (options?.startDate && file.created < options.startDate) {
        continue;
      }

      if (options?.endDate && file.created > options.endDate) {
        continue;
      }

      // Read and search file
      const content = await this.readLogFile(file.path);
      const lines = content.split('\n');

      lines.forEach((line, index) => {
        if (pattern.test(line)) {
          results.push({
            file: file.path,
            line,
            lineNumber: index + 1
          });
        }
      });
    }

    return results;
  }

  /**
   * Clean up old archived files
   */
  private async cleanupArchives(): Promise<void> {
    const files = await this.listLogFiles(this.config.archiveDir);
    const now = Date.now();
    const maxAge = 30 * 24 * 60 * 60 * 1000; // 30 days

    for (const file of files) {
      const age = now - file.modified.getTime();
      if (age > maxAge) {
        await fs.unlink(file.path);
      }
    }
  }

  /**
   * Start periodic cleanup
   */
  private startCleanup(): void {
    this.cleanupTimer = setInterval(() => {
      this.cleanupArchives().catch(error => {
        console.error('Archive cleanup failed:', error);
      });
    }, this.config.cleanupInterval);
  }

  /**
   * Stop cleanup timer
   */
  stopCleanup(): void {
    if (this.cleanupTimer) {
      clearInterval(this.cleanupTimer);
      this.cleanupTimer = undefined;
    }
  }

  /**
   * Get storage statistics
   */
  async getStats(): Promise<{
    totalFiles: number;
    totalSize: number;
    compressedFiles: number;
    uncompressedFiles: number;
    archiveFiles: number;
    archiveSize: number;
  }> {
    const mainFiles = await this.listLogFiles(this.config.logDir);
    const archiveFiles = await this.listLogFiles(this.config.archiveDir);

    return {
      totalFiles: mainFiles.length,
      totalSize: mainFiles.reduce((sum, f) => sum + f.size, 0),
      compressedFiles: mainFiles.filter(f => f.compressed).length,
      uncompressedFiles: mainFiles.filter(f => !f.compressed).length,
      archiveFiles: archiveFiles.length,
      archiveSize: archiveFiles.reduce((sum, f) => sum + f.size, 0)
    };
  }

  /**
   * Cleanup resources
   */
  async cleanup(): Promise<void> {
    this.stopCleanup();
  }
}

/**
 * Stream-based log reader for large files
 */
export class LogStreamReader {
  async *readLines(filePath: string): AsyncGenerator<string> {
    const stream = createReadStream(filePath, { encoding: 'utf8' });

    let buffer = '';

    for await (const chunk of stream) {
      buffer += chunk;
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        yield line;
      }
    }

    if (buffer) {
      yield buffer;
    }
  }

  async *searchInFile(
    filePath: string,
    pattern: RegExp
  ): AsyncGenerator<{ line: string; lineNumber: number }> {
    let lineNumber = 0;

    for await (const line of this.readLines(filePath)) {
      lineNumber++;
      if (pattern.test(line)) {
        yield { line, lineNumber };
      }
    }
  }
}
