/**
 * Tests for Data Exporter
 *
 * @module test/unit/utils/export/data_exporter.test
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { promises as fs } from 'fs';
import * as path from 'path';
import { tempDir } from '../../fixtures/temp-dir.js';
import { DataExporter, exportData } from '../../../src/platform/utils/export/data_exporter.js';
import { ExportErrorType } from '../../../src/platform/utils/export/types.js';

describe('DataExporter', () => {
  let exporter: DataExporter;
  let tempPath: string;

  beforeEach(async () => {
    tempPath = await tempDir.create();
    exporter = new DataExporter();
  });

  afterEach(async () => {
    await tempDir.cleanup();
  });

  describe('export', () => {
    it('should create export directory', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      const result = await exporter.export({
        output: outputPath,
        format: 'directory',
        includeConversations: false,
        includeWorkspaces: false,
        includeArtifacts: false,
      });

      expect(result.success).toBe(true);
      expect(result.archivePath).toBe(outputPath);
      expect(result.metadata.version).toBe('1.0.0');
    });

    it('should create metadata.json file', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      await exporter.export({
        output: outputPath,
        format: 'directory',
        includeConversations: false,
        includeWorkspaces: false,
        includeArtifacts: false,
      });

      const metadataPath = path.join(outputPath, 'metadata.json');
      const exists = await fs.access(metadataPath).then(() => true).catch(() => false);
      expect(exists).toBe(true);

      const content = await fs.readFile(metadataPath, 'utf-8');
      const metadata = JSON.parse(content);
      expect(metadata.version).toBe('1.0.0');
      expect(metadata.exportDate).toBeDefined();
      expect(metadata.statistics).toBeDefined();
    });

    it('should create database directory when database export is enabled', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      await exporter.export({
        output: outputPath,
        format: 'directory',
        includeDatabase: true,
        includeConversations: false,
        includeWorkspaces: false,
        includeArtifacts: false,
      });

      const dbDir = path.join(outputPath, 'database');
      const exists = await fs.access(dbDir).then(() => true).catch(() => false);
      expect(exists).toBe(true);
    });

    it('should create conversations directory when conversations export is enabled', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      await exporter.export({
        output: outputPath,
        format: 'directory',
        includeConversations: true,
        includeWorkspaces: false,
        includeArtifacts: false,
      });

      const convDir = path.join(outputPath, 'conversations');
      const exists = await fs.access(convDir).then(() => true).catch(() => false);
      expect(exists).toBe(true);
    });

    it('should create workspaces directory when workspaces export is enabled', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      await exporter.export({
        output: outputPath,
        format: 'directory',
        includeConversations: false,
        includeWorkspaces: true,
        includeArtifacts: false,
      });

      const wsDir = path.join(outputPath, 'workspaces');
      const exists = await fs.access(wsDir).then(() => true).catch(() => false);
      expect(exists).toBe(true);
    });

    it('should create artifacts directory when artifacts export is enabled', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      await exporter.export({
        output: outputPath,
        format: 'directory',
        includeConversations: false,
        includeWorkspaces: false,
        includeArtifacts: true,
      });

      const artDir = path.join(outputPath, 'artifacts');
      const exists = await fs.access(artDir).then(() => true).catch(() => false);
      expect(exists).toBe(true);
    });

    it('should compress export to tar.gz when format is tar.gz', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      const result = await exporter.export({
        output: outputPath,
        format: 'tar.gz',
        includeConversations: false,
        includeWorkspaces: false,
        includeArtifacts: false,
      });

      expect(result.success).toBe(true);
      expect(result.archivePath.endsWith('.tar.gz')).toBe(true);

      // Check that archive exists
      const exists = await fs.access(result.archivePath).then(() => true).catch(() => false);
      expect(exists).toBe(true);

      // Check that temporary directory was removed
      const tempExists = await fs.access(outputPath).then(() => true).catch(() => false);
      expect(tempExists).toBe(false);
    });

    it('should handle export options correctly', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      const options = {
        output: outputPath,
        format: 'directory' as const,
        includeDatabase: false,
        includeConversations: false,
        includeWorkspaces: false,
        includeArtifacts: false,
        agentId: 'test-agent',
        afterDate: new Date('2024-01-01'),
        beforeDate: new Date('2024-12-31'),
      };

      const result = await exporter.export(options);

      expect(result.success).toBe(true);
      expect(result.metadata.exportOptions.agentId).toBe('test-agent');
      expect(result.metadata.exportOptions.afterDate).toBe('2024-01-01T00:00:00.000Z');
      expect(result.metadata.exportOptions.beforeDate).toBe('2024-12-31T00:00:00.000Z');
    });

    it('should report progress when callback is set', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      const progressUpdates: Array<{ stage: string; current: number; total: number; percentage: number }> = [];

      exporter.setProgressCallback((progress) => {
        progressUpdates.push(progress);
      });

      await exporter.export({
        output: outputPath,
        format: 'directory',
        includeConversations: false,
        includeWorkspaces: false,
        includeArtifacts: false,
      });

      expect(progressUpdates.length).toBeGreaterThan(0);
      expect(progressUpdates[progressUpdates.length - 1].percentage).toBe(100);
    });

    it('should return error result on failure', async () => {
      // Try to export to an invalid path
      const result = await exporter.export({
        output: '/root/invalid-path/test-export',
        format: 'directory',
        includeConversations: false,
        includeWorkspaces: false,
        includeArtifacts: false,
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.duration).toBeGreaterThanOrEqual(0);
    });
  });

  describe('exportData convenience function', () => {
    it('should export data with default options', async () => {
      const outputPath = path.join(tempPath, 'test-export');
      const progressUpdates: Array<{ stage: string; current: number; total: number; percentage: number }> = [];

      const result = await exportData(
        {
          output: outputPath,
          format: 'directory',
          includeConversations: false,
          includeWorkspaces: false,
          includeArtifacts: false,
        },
        (progress) => {
          progressUpdates.push(progress);
        }
      );

      expect(result.success).toBe(true);
      expect(progressUpdates.length).toBeGreaterThan(0);
    });
  });
});
