/**
 * Data Exporter
 *
 * Handles exporting data from AI Society to various formats.
 *
 * @module platform/utils/export/data_exporter
 */

import { promises as fs } from 'fs';
import * as path from 'path';
import { createReadStream, createWriteStream } from 'fs';
import { createGzip } from 'zlib';
import { pipeline } from 'stream/promises';
import type {
  ExportOptions,
  ExportMetadata,
  ExportResult,
  ExportProgressCallback,
  DataItem,
} from './types.js';
import { ExportError, ExportErrorType } from './types.js';

/**
 * Data Exporter Class
 */
export class DataExporter {
  private progressCallback?: ExportProgressCallback;
  private startTime: number = 0;

  /**
   * Export data with specified options
   */
  async export(options: ExportOptions): Promise<ExportResult> {
    this.startTime = Date.now();

    try {
      // Generate export directory name
      const timestamp = new Date().toISOString().split('T')[0];
      const exportDir = options.output || path.join(process.cwd(), `ai-society-export-${timestamp}`);

      // Create export directory
      await fs.mkdir(exportDir, { recursive: true });
      this.reportProgress('Creating export directory', 0, 10);

      // Collect data items
      const dataItems = await this.collectDataItems(options);
      this.reportProgress('Collecting data', 2, 10);

      // Export database if requested
      let dbSize = 0;
      if (options.includeDatabase !== false) {
        dbSize = await this.exportDatabase(exportDir, options);
        this.reportProgress('Exporting database', 4, 10);
      }

      // Export conversations if requested
      let conversationCount = 0;
      let conversationsSize = 0;
      if (options.includeConversations !== false) {
        const result = await this.exportConversations(exportDir, options);
        conversationCount = result.count;
        conversationsSize = result.size;
        this.reportProgress('Exporting conversations', 6, 10);
      }

      // Export workspaces if requested
      let workspaceCount = 0;
      let workspacesSize = 0;
      if (options.includeWorkspaces !== false) {
        const result = await this.exportWorkspaces(exportDir, options);
        workspaceCount = result.count;
        workspacesSize = result.size;
        this.reportProgress('Exporting workspaces', 7, 10);
      }

      // Export artifacts if requested
      let artifactCount = 0;
      let artifactsSize = 0;
      if (options.includeArtifacts !== false) {
        const result = await this.exportArtifacts(exportDir, options);
        artifactCount = result.count;
        artifactsSize = result.size;
        this.reportProgress('Exporting artifacts', 8, 10);
      }

      // Generate metadata
      const totalSize = dbSize + conversationsSize + workspacesSize + artifactsSize;
      const totalFiles = await this.countFiles(exportDir);
      const metadata: ExportMetadata = {
        version: '1.0.0',
        exportDate: new Date().toISOString(),
        exportOptions: {
          includeDatabase: options.includeDatabase !== false,
          includeConversations: options.includeConversations !== false,
          includeWorkspaces: options.includeWorkspaces !== false,
          includeArtifacts: options.includeArtifacts !== false,
          agentId: options.agentId,
          afterDate: options.afterDate?.toISOString(),
          beforeDate: options.beforeDate?.toISOString(),
        },
        statistics: {
          conversationCount,
          workspaceCount,
          artifactCount,
          totalSize: this.formatBytes(totalSize),
          totalFiles,
        },
      };

      // Write metadata
      const metadataPath = path.join(exportDir, 'metadata.json');
      await fs.writeFile(metadataPath, JSON.stringify(metadata, null, 2));
      this.reportProgress('Generating metadata', 9, 10);

      // Compress if requested
      let archivePath = exportDir;
      if (options.format !== 'directory') {
        archivePath = await this.compressDirectory(exportDir, options.format);
        // Remove temporary directory
        await fs.rm(exportDir, { recursive: true, force: true });
      }

      this.reportProgress('Export complete', 10, 10);

      const duration = Date.now() - this.startTime;
      return {
        archivePath,
        metadata,
        duration,
        success: true,
      };
    } catch (error) {
      const duration = Date.now() - this.startTime;
      return {
        archivePath: '',
        metadata: {} as ExportMetadata,
        duration,
        success: false,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Set progress callback
   */
  setProgressCallback(callback: ExportProgressCallback): void {
    this.progressCallback = callback;
  }

  /**
   * Collect data items based on options
   */
  private async collectDataItems(options: ExportOptions): Promise<DataItem[]> {
    const items: DataItem[] = [];

    // TODO: Implement actual data collection from storage
    // This is a placeholder implementation

    return items;
  }

  /**
   * Export database
   */
  private async exportDatabase(exportDir: string, options: ExportOptions): Promise<number> {
    const dbDir = path.join(exportDir, 'database');
    await fs.mkdir(dbDir, { recursive: true });

    // Check if database exists
    const dbPaths = [
      path.join(process.cwd(), 'data', 'runtime', 'ai_society.db'),
      path.join(process.cwd(), 'data', 'ai_society.db'),
    ];

    let sourceDb = '';
    for (const dbPath of dbPaths) {
      try {
        await fs.access(dbPath);
        sourceDb = dbPath;
        break;
      } catch {
        // Continue to next path
      }
    }

    if (!sourceDb) {
      // No database found, create empty database directory
      return 0;
    }

    const destDb = path.join(dbDir, 'ai_society.db');
    await fs.copyFile(sourceDb, destDb);

    // Get file size
    const stats = await fs.stat(destDb);
    return stats.size;
  }

  /**
   * Export conversations
   */
  private async exportConversations(
    exportDir: string,
    options: ExportOptions
  ): Promise<{ count: number; size: number }> {
    const convDir = path.join(exportDir, 'conversations');
    await fs.mkdir(convDir, { recursive: true });

    // TODO: Implement actual conversation export
    // This is a placeholder implementation

    return { count: 0, size: 0 };
  }

  /**
   * Export workspaces
   */
  private async exportWorkspaces(
    exportDir: string,
    options: ExportOptions
  ): Promise<{ count: number; size: number }> {
    const wsDir = path.join(exportDir, 'workspaces');
    await fs.mkdir(wsDir, { recursive: true });

    // TODO: Implement actual workspace export
    // This is a placeholder implementation

    return { count: 0, size: 0 };
  }

  /**
   * Export artifacts
   */
  private async exportArtifacts(
    exportDir: string,
    options: ExportOptions
  ): Promise<{ count: number; size: number }> {
    const artDir = path.join(exportDir, 'artifacts');
    await fs.mkdir(artDir, { recursive: true });

    // TODO: Implement actual artifact export
    // This is a placeholder implementation

    return { count: 0, size: 0 };
  }

  /**
   * Compress directory into archive
   */
  private async compressDirectory(
    sourceDir: string,
    format: 'tar.gz' | 'zip'
  ): Promise<string> {
    const archivePath = format === 'tar.gz' ? `${sourceDir}.tar.gz` : `${sourceDir}.zip`;

    if (format === 'tar.gz') {
      // Create tar.gz using tar command (most reliable)
      const { exec } = await import('child_process');
      await new Promise<void>((resolve, reject) => {
        exec(`tar -czf "${archivePath}" -C "${path.dirname(sourceDir)}" "${path.basename(sourceDir)}"`,
          (error) => {
            if (error) {
              reject(error);
            } else {
              resolve();
            }
          }
        );
      });
    } else {
      throw new ExportError(ExportErrorType.INVALID_FORMAT, 'ZIP format not yet implemented');
    }

    return archivePath;
  }

  /**
   * Count files in directory recursively
   */
  private async countFiles(dir: string): Promise<number> {
    let count = 0;
    const entries = await fs.readdir(dir, { withFileTypes: true });

    for (const entry of entries) {
      const fullPath = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        count += await this.countFiles(fullPath);
      } else if (entry.isFile()) {
        count++;
      }
    }

    return count;
  }

  /**
   * Format bytes to human readable string
   */
  private formatBytes(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return Math.round(bytes / Math.pow(k, i) * 100) / 100 + ' ' + sizes[i];
  }

  /**
   * Report progress
   */
  private reportProgress(stage: string, current: number, total: number): void {
    if (this.progressCallback) {
      const percentage = Math.round((current / total) * 100);
      this.progressCallback({ stage, current, total, percentage });
    }
  }
}

/**
 * Convenience function to export data
 */
export async function exportData(
  options: ExportOptions,
  progressCallback?: ExportProgressCallback
): Promise<ExportResult> {
  const exporter = new DataExporter();
  if (progressCallback) {
    exporter.setProgressCallback(progressCallback);
  }
  return exporter.export(options);
}
