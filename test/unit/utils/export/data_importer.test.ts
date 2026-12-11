/**
 * Tests for Data Importer
 *
 * @module test/unit/utils/export/data_importer.test
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { promises as fs } from 'fs';
import * as path from 'path';
import { tempDir } from '../../fixtures/temp-dir.js';
import { DataImporter, restoreData } from '../../../src/platform/utils/export/data_importer.js';
import { ExportErrorType } from '../../../src/platform/utils/export/types.js';

describe('DataImporter', () => {
  let importer: DataImporter;
  let tempPath: string;

  beforeEach(async () => {
    tempPath = await tempDir.create();
    importer = new DataImporter();
  });

  afterEach(async () => {
    await tempDir.cleanup();
  });

  describe('restore', () => {
    it('should validate export file exists', async () => {
      const result = await importer.restore({
        input: '/nonexistent/file.tar.gz',
        preview: true,
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
    });

    it('should preview export without importing', async () => {
      // First create an export
      const exportPath = path.join(tempPath, 'test-export');
      await fs.mkdir(exportPath, { recursive: true });

      const metadata = {
        version: '1.0.0',
        exportDate: new Date().toISOString(),
        exportOptions: {
          includeDatabase: true,
          includeConversations: false,
          includeWorkspaces: false,
          includeArtifacts: false,
        },
        statistics: {
          conversationCount: 0,
          workspaceCount: 0,
          artifactCount: 0,
          totalSize: '0 Bytes',
          totalFiles: 1,
        },
      };

      await fs.writeFile(
        path.join(exportPath, 'metadata.json'),
        JSON.stringify(metadata, null, 2)
      );

      // Create tar.gz archive
      const { tar } = await import('tar');
      const archivePath = `${exportPath}.tar.gz`;
      await tar.create({
        gzip: true,
        file: archivePath,
        cwd: tempPath,
      }, [path.basename(exportPath)]);

      // Preview the export
      const result = await importer.restore({
        input: archivePath,
        preview: true,
      });

      expect(result.success).toBe(true);
      expect(result.itemsRestored.conversations).toBe(0);
      expect(result.itemsRestored.workspaces).toBe(0);
      expect(result.itemsRestored.artifacts).toBe(0);
    });

    it('should read metadata from export', async () => {
      const exportPath = path.join(tempPath, 'test-export');
      await fs.mkdir(exportPath, { recursive: true });

      const metadata = {
        version: '1.0.0',
        exportDate: new Date().toISOString(),
        exportOptions: {
          includeDatabase: true,
          includeConversations: true,
          includeWorkspaces: true,
          includeArtifacts: true,
        },
        statistics: {
          conversationCount: 10,
          workspaceCount: 5,
          artifactCount: 20,
          totalSize: '1 MB',
          totalFiles: 36,
        },
      };

      await fs.writeFile(
        path.join(exportPath, 'metadata.json'),
        JSON.stringify(metadata, null, 2)
      );

      // Create tar.gz archive
      const { tar } = await import('tar');
      const archivePath = `${exportPath}.tar.gz`;
      await tar.create({
        gzip: true,
        file: archivePath,
        cwd: tempPath,
      }, [path.basename(exportPath)]);

      // Read metadata
      const readMetadata = async (filePath: string) => {
        const DataImporterClass = Object.getPrototypeOf(importer).constructor;
        // Access private method through prototype
        const instance = new DataImporter();
        return (instance as any).readMetadata(filePath);
      };

      const result = await readMetadata(archivePath);
      expect(result.version).toBe('1.0.0');
      expect(result.statistics.conversationCount).toBe(10);
      expect(result.statistics.artifactCount).toBe(20);
    });

    it('should handle selective restore options', async () => {
      const exportPath = path.join(tempPath, 'test-export');
      await fs.mkdir(exportPath, { recursive: true });

      const metadata = {
        version: '1.0.0',
        exportDate: new Date().toISOString(),
        exportOptions: {
          includeDatabase: true,
          includeConversations: true,
          includeWorkspaces: true,
          includeArtifacts: true,
        },
        statistics: {
          conversationCount: 0,
          workspaceCount: 0,
          artifactCount: 0,
          totalSize: '0 Bytes',
          totalFiles: 1,
        },
      };

      await fs.writeFile(
        path.join(exportPath, 'metadata.json'),
        JSON.stringify(metadata, null, 2)
      );

      // Create tar.gz archive
      const { tar } = await import('tar');
      const archivePath = `${exportPath}.tar.gz`;
      await tar.create({
        gzip: true,
        file: archivePath,
        cwd: tempPath,
      }, [path.basename(exportPath)]);

      // Restore with selective options
      const result = await importer.restore({
        input: archivePath,
        preview: true,
        selective: {
          database: true,
          conversations: false,
          workspaces: false,
          artifacts: false,
        },
      });

      expect(result.success).toBe(true);
    });

    it('should report progress when callback is set', async () => {
      const exportPath = path.join(tempPath, 'test-export');
      await fs.mkdir(exportPath, { recursive: true });

      const metadata = {
        version: '1.0.0',
        exportDate: new Date().toISOString(),
        exportOptions: {
          includeDatabase: false,
          includeConversations: false,
          includeWorkspaces: false,
          includeArtifacts: false,
        },
        statistics: {
          conversationCount: 0,
          workspaceCount: 0,
          artifactCount: 0,
          totalSize: '0 Bytes',
          totalFiles: 1,
        },
      };

      await fs.writeFile(
        path.join(exportPath, 'metadata.json'),
        JSON.stringify(metadata, null, 2)
      );

      // Create tar.gz archive
      const { tar } = await import('tar');
      const archivePath = `${exportPath}.tar.gz`;
      await tar.create({
        gzip: true,
        file: archivePath,
        cwd: tempPath,
      }, [path.basename(exportPath)]);

      const progressUpdates: Array<{ stage: string; current: number; total: number; percentage: number }> = [];

      importer.setProgressCallback((progress) => {
        progressUpdates.push(progress);
      });

      await importer.restore({
        input: archivePath,
        preview: true,
      });

      expect(progressUpdates.length).toBeGreaterThan(0);
    });

    it('should return error result on failure', async () => {
      const result = await importer.restore({
        input: '/nonexistent/file.tar.gz',
      });

      expect(result.success).toBe(false);
      expect(result.error).toBeDefined();
      expect(result.duration).toBeGreaterThanOrEqual(0);
    });
  });

  describe('restoreData convenience function', () => {
    it('should restore data with progress callback', async () => {
      const exportPath = path.join(tempPath, 'test-export');
      await fs.mkdir(exportPath, { recursive: true });

      const metadata = {
        version: '1.0.0',
        exportDate: new Date().toISOString(),
        exportOptions: {
          includeDatabase: false,
          includeConversations: false,
          includeWorkspaces: false,
          includeArtifacts: false,
        },
        statistics: {
          conversationCount: 0,
          workspaceCount: 0,
          artifactCount: 0,
          totalSize: '0 Bytes',
          totalFiles: 1,
        },
      };

      await fs.writeFile(
        path.join(exportPath, 'metadata.json'),
        JSON.stringify(metadata, null, 2)
      );

      // Create tar.gz archive
      const { tar } = await import('tar');
      const archivePath = `${exportPath}.tar.gz`;
      await tar.create({
        gzip: true,
        file: archivePath,
        cwd: tempPath,
      }, [path.basename(exportPath)]);

      const progressUpdates: Array<{ stage: string; current: number; total: number; percentage: number }> = [];

      const result = await restoreData(
        {
          input: archivePath,
          preview: true,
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
