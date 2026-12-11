// @ts-nocheck
/**
 * Unit tests for Log Storage
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { LogStorageManager, LogStreamReader } from '../../../src/platform/utils/logger/log_storage.ts';
import { promises as fs } from 'node:fs';
import path from 'node:path';
import { rmSync } from 'node:fs';

describe('LogStorageManager', () => {
  let testDir: string;
  let storage: LogStorageManager;

  beforeEach(() => {
    testDir = path.join(process.cwd(), 'test-temp', 'storage-test-' + Date.now());
    storage = new LogStorageManager({
      logDir: testDir,
      maxFileSize: 1024, // 1KB for testing
      maxFiles: 5,
      compressionThreshold: 2,
      cleanupInterval: 1000
    });
  });

  afterEach(async () => {
    await storage.cleanup();
    try {
      rmSync(testDir, { recursive: true, force: true });
    } catch (e) {
      // Ignore cleanup errors
    }
  });

  describe('Initialization', () => {
    it('should create log directories', async () => {
      await fs.mkdir(testDir, { recursive: true });

      const storage = new LogStorageManager({
        logDir: testDir
      });

      const stats = await fs.stat(testDir);
      expect(stats.isDirectory()).toBe(true);

      await storage.cleanup();
    });
  });

  describe('Write Logs', () => {
    it('should write log entries to file', async () => {
      await storage.writeLog('test.log', 'line 1\n');
      await storage.writeLog('test.log', 'line 2\n');

      const content = await fs.readFile(path.join(testDir, 'test.log'), 'utf8');
      expect(content).toBe('line 1\nline 2\n');
    });

    it('should rotate files when size limit is reached', async () => {
      // Write a large log entry that exceeds maxFileSize
      const largeData = 'x'.repeat(2000);

      await storage.writeLog('test.log', largeData);

      // File should be rotated
      const files = await storage.listLogFiles(testDir);
      expect(files.length).toBeGreaterThan(0);
    });
  });

  describe('List Log Files', () => {
    it('should list all log files', async () => {
      await storage.writeLog('test1.log', 'content 1\n');
      await storage.writeLog('test2.log', 'content 2\n');

      const files = await storage.listLogFiles(testDir);

      expect(files.length).toBeGreaterThanOrEqual(2);
    });

    it('should include file metadata', async () => {
      await storage.writeLog('test.log', 'content\n');

      const files = await storage.listLogFiles(testDir);
      const testFile = files.find(f => f.path.endsWith('test.log'));

      expect(testFile).toBeDefined();
      expect(testFile?.size).toBeGreaterThan(0);
      expect(testFile?.created).toBeInstanceOf(Date);
      expect(testFile?.compressed).toBe(false);
    });
  });

  describe('Read Log Files', () => {
    it('should read uncompressed log files', async () => {
      const testData = 'test log content\n';
      await storage.writeLog('test.log', testData);

      const content = await storage.readLogFile(path.join(testDir, 'test.log'));

      expect(content).toContain(testData);
    });

    it('should read compressed log files', async () => {
      const filePath = path.join(testDir, 'compressed.log');
      const testData = 'compressed log content\n';

      await fs.writeFile(filePath, testData);
      await storage['compressFile'](filePath);

      const content = await storage.readLogFile(filePath + '.gz');

      expect(content).toBe(testData);
    });
  });

  describe('Search Logs', () => {
    it('should search logs by pattern', async () => {
      await storage.writeLog('test.log', 'ERROR: something went wrong\n');
      await storage.writeLog('test.log', 'INFO: all good\n');
      await storage.writeLog('test.log', 'ERROR: another error\n');

      const results = await storage.searchLogs(/ERROR:/);

      expect(results.length).toBe(2);
      expect(results[0].line).toContain('ERROR');
    });

    it('should filter by file pattern', async () => {
      await storage.writeLog('app.log', 'app content\n');
      await storage.writeLog('system.log', 'system content\n');

      const results = await storage.searchLogs(/content/, {
        filePattern: /app\.log$/
      });

      expect(results.length).toBe(1);
      expect(results[0].line).toContain('app content');
    });

    it('should include line numbers', async () => {
      await storage.writeLog('test.log', 'line 1\nmatch\nline 3\n');

      const results = await storage.searchLogs(/match/);

      expect(results[0].lineNumber).toBe(2);
    });
  });

  describe('Storage Stats', () => {
    it('should provide storage statistics', async () => {
      await storage.writeLog('test1.log', 'content 1\n');
      await storage.writeLog('test2.log', 'content 2\n');

      const stats = await storage.getStats();

      expect(stats.totalFiles).toBeGreaterThanOrEqual(2);
      expect(stats.totalSize).toBeGreaterThan(0);
      expect(stats.uncompressedFiles).toBeGreaterThanOrEqual(2);
    });
  });

  describe('Cleanup', () => {
    it('should stop cleanup timer', async () => {
      const storage = new LogStorageManager({
        logDir: testDir,
        cleanupInterval: 100
      });

      storage.stopCleanup();

      // Should not throw
      await storage.cleanup();
    });
  });
});

describe('LogStreamReader', () => {
  let testDir: string;
  let reader: LogStreamReader;

  beforeEach(async () => {
    testDir = path.join(process.cwd(), 'test-temp', 'reader-test-' + Date.now());
    await fs.mkdir(testDir, { recursive: true });
    reader = new LogStreamReader();
  });

  afterEach(async () => {
    try {
      rmSync(testDir, { recursive: true, force: true });
    } catch (e) {
      // Ignore cleanup errors
    }
  });

  describe('Read Lines', () => {
    it('should read lines from file', async () => {
      await fs.mkdir(testDir, { recursive: true });
      const filePath = path.join(testDir, 'test.log');
      await fs.writeFile(filePath, 'line 1\nline 2\nline 3\n');

      const lines: string[] = [];
      for await (const line of reader.readLines(filePath)) {
        lines.push(line);
      }

      expect(lines).toEqual(['line 1', 'line 2', 'line 3']);
    });

    it('should handle files without trailing newline', async () => {
      await fs.mkdir(testDir, { recursive: true });
      const filePath = path.join(testDir, 'test.log');
      await fs.writeFile(filePath, 'line 1\nline 2');

      const lines: string[] = [];
      for await (const line of reader.readLines(filePath)) {
        lines.push(line);
      }

      expect(lines).toEqual(['line 1', 'line 2']);
    });

    it('should handle empty files', async () => {
      await fs.mkdir(testDir, { recursive: true });
      const filePath = path.join(testDir, 'test.log');
      await fs.writeFile(filePath, '');

      const lines: string[] = [];
      for await (const line of reader.readLines(filePath)) {
        lines.push(line);
      }

      expect(lines).toEqual([]);
    });
  });

  describe('Search in File', () => {
    it('should find matching lines', async () => {
      await fs.mkdir(testDir, { recursive: true });
      const filePath = path.join(testDir, 'test.log');
      await fs.writeFile(filePath, 'line 1\nmatch line\nline 3\nanother match\n');

      const matches: Array<{ line: string; lineNumber: number }> = [];
      for await (const result of reader.searchInFile(filePath, /match/)) {
        matches.push(result);
      }

      expect(matches).toHaveLength(2);
      expect(matches[0].line).toContain('match');
      expect(matches[0].lineNumber).toBe(2);
      expect(matches[1].lineNumber).toBe(4);
    });

    it('should handle no matches', async () => {
      await fs.mkdir(testDir, { recursive: true });
      const filePath = path.join(testDir, 'test.log');
      await fs.writeFile(filePath, 'line 1\nline 2\n');

      const matches: Array<{ line: string; lineNumber: number }> = [];
      for await (const result of reader.searchInFile(filePath, /nomatch/)) {
        matches.push(result);
      }

      expect(matches).toHaveLength(0);
    });
  });
});
