/**
 * Data Importer
 *
 * Handles importing/restoring data from export archives.
 *
 * @module platform/utils/export/data_importer
 */

import { promises as fs } from 'fs';
import * as path from 'path';
import { createReadStream, createWriteStream } from 'fs';
import { createGunzip } from 'zlib';
import { pipeline } from 'stream/promises';
import * as tar from 'tar';
import type {
  RestoreOptions,
  RestoreResult,
  ExportMetadata,
  RestoreProgressCallback,
} from './types.js';
import { ExportError, ExportErrorType } from './types.js';

/**
 * Data Importer Class
 */
export class DataImporter {
  private progressCallback?: RestoreProgressCallback;
  private startTime: number = 0;

  /**
   * Restore data from export archive
   */
  async restore(options: RestoreOptions): Promise<RestoreResult> {
    this.startTime = Date.now();

    try {
      // Validate input file
      const valid = await this.validateExportFile(options.input);
      if (!valid) {
        throw new ExportError(ExportErrorType.INVALID_FORMAT, 'Invalid export file');
      }

      // Read metadata
      const metadata = await this.readMetadata(options.input);
      this.reportProgress('Reading metadata', 1, 10);

      // Preview mode
      if (options.preview) {
        this.displayPreview(metadata);
        return {
          success: true,
          itemsRestored: { conversations: 0, workspaces: 0, artifacts: 0 },
          duration: Date.now() - this.startTime,
        };
      }

      // Confirm restore (if not overwrite mode)
      if (!options.overwrite) {
        const confirmed = await this.confirmRestore(metadata);
        if (!confirmed) {
          return {
            success: false,
            itemsRestored: { conversations: 0, workspaces: 0, artifacts: 0 },
            duration: Date.now() - this.startTime,
            error: 'Restore cancelled by user',
          };
        }
      }

      // Create backup if requested
      let backupPath: string | undefined;
      if (options.backupBeforeRestore) {
        backupPath = await this.createBackup();
        this.reportProgress('Creating backup', 2, 10);
      }

      // Extract archive
      const tempDir = await this.extractExport(options.input);
      this.reportProgress('Extracting archive', 3, 10);

      // Restore database
      let conversationCount = 0;
      if (options.selective?.database !== false) {
        await this.restoreDatabase(tempDir, options);
        this.reportProgress('Restoring database', 5, 10);
      }

      // Restore conversations
      if (options.selective?.conversations !== false && metadata.exportOptions.includeConversations) {
        conversationCount = await this.restoreConversations(tempDir, options);
        this.reportProgress('Restoring conversations', 7, 10);
      }

      // Restore workspaces
      let workspaceCount = 0;
      if (options.selective?.workspaces !== false && metadata.exportOptions.includeWorkspaces) {
        workspaceCount = await this.restoreWorkspaces(tempDir, options);
        this.reportProgress('Restoring workspaces', 8, 10);
      }

      // Restore artifacts
      let artifactCount = 0;
      if (options.selective?.artifacts !== false && metadata.exportOptions.includeArtifacts) {
        artifactCount = await this.restoreArtifacts(tempDir, options);
        this.reportProgress('Restoring artifacts', 9, 10);
      }

      // Cleanup temp directory
      await fs.rm(tempDir, { recursive: true, force: true });
      this.reportProgress('Restore complete', 10, 10);

      const duration = Date.now() - this.startTime;
      return {
        success: true,
        itemsRestored: {
          conversations: conversationCount,
          workspaces: workspaceCount,
          artifacts: artifactCount,
        },
        duration,
        backupPath,
      };
    } catch (error) {
      const duration = Date.now() - this.startTime;
      return {
        success: false,
        itemsRestored: { conversations: 0, workspaces: 0, artifacts: 0 },
        duration,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Set progress callback
   */
  setProgressCallback(callback: RestoreProgressCallback): void {
    this.progressCallback = callback;
  }

  /**
   * Validate export file
   */
  private async validateExportFile(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  /**
   * Read metadata from export archive
   */
  private async readMetadata(filePath: string): Promise<ExportMetadata> {
    // Extract to temp directory
    const tempDir = path.join(process.cwd(), '.temp-import-' + Date.now());
    await fs.mkdir(tempDir, { recursive: true });

    try {
      if (filePath.endsWith('.tar.gz')) {
        await tar.extract({
          file: filePath,
          cwd: tempDir,
        });
      } else {
        throw new ExportError(ExportErrorType.INVALID_FORMAT, 'Unsupported archive format');
      }

      // Find metadata.json (it could be in the root or in a subdirectory)
      let metadataPath = path.join(tempDir, 'metadata.json');
      let metadataContent: string;

      try {
        metadataContent = await fs.readFile(metadataPath, 'utf-8');
      } catch {
        // Try to find in subdirectories
        const entries = await fs.readdir(tempDir, { withFileTypes: true });
        for (const entry of entries) {
          if (entry.isDirectory()) {
            const subPath = path.join(tempDir, entry.name, 'metadata.json');
            try {
              metadataContent = await fs.readFile(subPath, 'utf-8');
              metadataPath = subPath;
              break;
            } catch {
              // Continue to next directory
            }
          }
        }
        if (!metadataContent) {
          throw new ExportError(ExportErrorType.INVALID_FORMAT, 'metadata.json not found in archive');
        }
      }

      const metadata = JSON.parse(metadataContent) as ExportMetadata;
      return metadata;
    } finally {
      // Cleanup temp directory
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  }

  /**
   * Display preview of export
   */
  private displayPreview(metadata: ExportMetadata): void {
    console.log('\n=== Export Preview ===');
    console.log(`Version: ${metadata.version}`);
    console.log(`Export Date: ${metadata.exportDate}`);
    console.log(`\nExport Options:`);
    console.log(`  Database: ${metadata.exportOptions.includeDatabase ? 'Yes' : 'No'}`);
    console.log(`  Conversations: ${metadata.exportOptions.includeConversations ? 'Yes' : 'No'}`);
    console.log(`  Workspaces: ${metadata.exportOptions.includeWorkspaces ? 'Yes' : 'No'}`);
    console.log(`  Artifacts: ${metadata.exportOptions.includeArtifacts ? 'Yes' : 'No'}`);
    console.log(`\nStatistics:`);
    console.log(`  Conversations: ${metadata.statistics.conversationCount}`);
    console.log(`  Workspaces: ${metadata.statistics.workspaceCount}`);
    console.log(`  Artifacts: ${metadata.statistics.artifactCount}`);
    console.log(`  Total Size: ${metadata.statistics.totalSize}`);
    console.log(`  Total Files: ${metadata.statistics.totalFiles}`);
    console.log('=====================\n');
  }

  /**
   * Confirm restore operation
   */
  private async confirmRestore(metadata: ExportMetadata): Promise<boolean> {
    // In non-interactive mode, default to true
    if (process.env.CI || process.env.NON_INTERACTIVE) {
      return true;
    }

    // TODO: Implement interactive confirmation
    // For now, default to true
    return true;
  }

  /**
   * Create backup of current data
   */
  private async createBackup(): Promise<string> {
    const timestamp = new Date().toISOString().split('T')[0];
    const backupPath = path.join(process.cwd(), 'backups', `backup-${timestamp}`);

    await fs.mkdir(backupPath, { recursive: true });

    // Backup database if exists
    const dbPaths = [
      path.join(process.cwd(), 'data', 'runtime', 'ai_society.db'),
      path.join(process.cwd(), 'data', 'ai_society.db'),
    ];

    for (const dbPath of dbPaths) {
      try {
        await fs.access(dbPath);
        const backupDbPath = path.join(backupPath, 'ai_society.db');
        await fs.copyFile(dbPath, backupDbPath);
        break;
      } catch {
        // Continue to next path
      }
    }

    return backupPath;
  }

  /**
   * Extract export archive
   */
  private async extractExport(filePath: string): Promise<string> {
    const tempDir = path.join(process.cwd(), '.temp-import-' + Date.now());
    await fs.mkdir(tempDir, { recursive: true });

    if (filePath.endsWith('.tar.gz')) {
      await tar.extract({
        file: filePath,
        cwd: path.dirname(tempDir),
        strip: 0,
      });
    } else {
      throw new ExportError(ExportErrorType.INVALID_FORMAT, 'Unsupported archive format');
    }

    return tempDir;
  }

  /**
   * Restore database
   */
  private async restoreDatabase(tempDir: string, options: RestoreOptions): Promise<void> {
    const dbSource = path.join(tempDir, 'database', 'ai_society.db');

    try {
      await fs.access(dbSource);
    } catch {
      // No database in export
      return;
    }

    // Determine target path
    const targetDir = path.join(process.cwd(), 'data', 'runtime');
    await fs.mkdir(targetDir, { recursive: true });
    const dbTarget = path.join(targetDir, 'ai_society.db');

    // Handle conflict
    if (await this.fileExists(dbTarget)) {
      switch (options.conflictResolution || 'backup') {
        case 'overwrite':
          await fs.copyFile(dbSource, dbTarget);
          break;
        case 'skip':
          // Skip restore
          break;
        case 'backup':
          const backupPath = `${dbTarget}.backup-${Date.now()}`;
          await fs.rename(dbTarget, backupPath);
          await fs.copyFile(dbSource, dbTarget);
          break;
      }
    } else {
      await fs.copyFile(dbSource, dbTarget);
    }
  }

  /**
   * Restore conversations
   */
  private async restoreConversations(tempDir: string, options: RestoreOptions): Promise<number> {
    const convDir = path.join(tempDir, 'conversations');

    try {
      await fs.access(convDir);
    } catch {
      // No conversations in export
      return 0;
    }

    // TODO: Implement actual conversation restore
    // This is a placeholder implementation

    return 0;
  }

  /**
   * Restore workspaces
   */
  private async restoreWorkspaces(tempDir: string, options: RestoreOptions): Promise<number> {
    const wsDir = path.join(tempDir, 'workspaces');

    try {
      await fs.access(wsDir);
    } catch {
      // No workspaces in export
      return 0;
    }

    // TODO: Implement actual workspace restore
    // This is a placeholder implementation

    return 0;
  }

  /**
   * Restore artifacts
   */
  private async restoreArtifacts(tempDir: string, options: RestoreOptions): Promise<number> {
    const artDir = path.join(tempDir, 'artifacts');

    try {
      await fs.access(artDir);
    } catch {
      // No artifacts in export
      return 0;
    }

    // TODO: Implement actual artifact restore
    // This is a placeholder implementation

    return 0;
  }

  /**
   * Check if file exists
   */
  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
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
 * Convenience function to restore data
 */
export async function restoreData(
  options: RestoreOptions,
  progressCallback?: RestoreProgressCallback
): Promise<RestoreResult> {
  const importer = new DataImporter();
  if (progressCallback) {
    importer.setProgressCallback(progressCallback);
  }
  return importer.restore(options);
}
