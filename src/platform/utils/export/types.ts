/**
 * Data Export and Recovery Type Definitions
 *
 * @module platform/utils/export/types
 */

/**
 * Export options interface
 */
export interface ExportOptions {
  /** Output directory path (default: auto-generated timestamp) */
  output?: string;
  /** Include database export */
  includeDatabase?: boolean;
  /** Include conversations export */
  includeConversations?: boolean;
  /** Include workspaces export */
  includeWorkspaces?: boolean;
  /** Include artifacts export */
  includeArtifacts?: boolean;
  /** Filter by agent ID */
  agentId?: string;
  /** Filter by date (only export data after this date) */
  afterDate?: Date;
  /** Filter by date (only export data before this date) */
  beforeDate?: Date;
  /** Show progress during export */
  showProgress?: boolean;
  /** Compression format (default: 'tar.gz') */
  format?: 'tar.gz' | 'zip' | 'directory';
}

/**
 * Export metadata interface
 */
export interface ExportMetadata {
  /** Export format version */
  version: string;
  /** Export timestamp (ISO 8601) */
  exportDate: string;
  /** Export options used */
  exportOptions: {
    includeDatabase: boolean;
    includeConversations: boolean;
    includeWorkspaces: boolean;
    includeArtifacts: boolean;
    agentId?: string;
    afterDate?: string;
    beforeDate?: string;
  };
  /** Export statistics */
  statistics: {
    conversationCount: number;
    workspaceCount: number;
    artifactCount: number;
    totalSize: string;
    totalFiles: number;
  };
  /** Application version */
  appVersion?: string;
  /** Checksum for integrity verification */
  checksum?: string;
}

/**
 * Restore options interface
 */
export interface RestoreOptions {
  /** Input export file path */
  input: string;
  /** Preview mode (show content without importing) */
  preview?: boolean;
  /** Overwrite existing data without confirmation */
  overwrite?: boolean;
  /** Selective restore options */
  selective?: {
    /** Restore database */
    database?: boolean;
    /** Restore conversations */
    conversations?: boolean;
    /** Restore workspaces */
    workspaces?: boolean;
    /** Restore artifacts */
    artifacts?: boolean;
  };
  /** Conflict resolution strategy */
  conflictResolution?: 'overwrite' | 'skip' | 'backup';
  /** Backup existing data before restore */
  backupBeforeRestore?: boolean;
  /** Show progress during restore */
  showProgress?: boolean;
}

/**
 * Export result interface
 */
export interface ExportResult {
  /** Path to the exported archive file */
  archivePath: string;
  /** Export metadata */
  metadata: ExportMetadata;
  /** Export duration in milliseconds */
  duration: number;
  /** Export success status */
  success: boolean;
  /** Export error message (if failed) */
  error?: string;
}

/**
 * Restore result interface
 */
export interface RestoreResult {
  /** Restore success status */
  success: boolean;
  /** Number of items restored */
  itemsRestored: {
    conversations: number;
    workspaces: number;
    artifacts: number;
  };
  /** Restore duration in milliseconds */
  duration: number;
  /** Backup path (if backup was created) */
  backupPath?: string;
  /** Restore error message (if failed) */
  error?: string;
}

/**
 * Export progress callback
 */
export type ExportProgressCallback = (progress: {
  stage: string;
  current: number;
  total: number;
  percentage: number;
}) => void;

/**
 * Restore progress callback
 */
export type RestoreProgressCallback = (progress: {
  stage: string;
  current: number;
  total: number;
  percentage: number;
}) => void;

/**
 * Export error types
 */
export enum ExportErrorType {
  FILE_NOT_FOUND = 'FILE_NOT_FOUND',
  PERMISSION_DENIED = 'PERMISSION_DENIED',
  DISK_FULL = 'DISK_FULL',
  DATA_CORRUPTED = 'DATA_CORRUPTED',
  INVALID_FORMAT = 'INVALID_FORMAT',
  VERSION_MISMATCH = 'VERSION_MISMATCH',
  CHECKSUM_MISMATCH = 'CHECKSUM_MISMATCH',
  UNKNOWN = 'UNKNOWN',
}

/**
 * Export error class
 */
export class ExportError extends Error {
  constructor(
    public type: ExportErrorType,
    message: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'ExportError';
  }
}

/**
 * Data item interface for export
 */
export interface DataItem {
  /** Item type */
  type: 'conversation' | 'workspace' | 'artifact' | 'database';
  /** Item ID */
  id: string;
  /** Item data */
  data: unknown;
  /** Item timestamp */
  timestamp: Date;
  /** Item size in bytes */
  size: number;
}
