/**
 * Report Manager
 *
 * Manages report storage, versioning, search, and library functionality.
 */

import type {
  Report,
  ReportLibraryItem,
  ReportSearchFilters,
  ReportSearchResults,
  ReportFormat,
} from './types.js';

/**
 * Report manager class
 */
export class ReportManager {
  private library: Map<string, ReportLibraryItem>;
  private versions: Map<string, Report[]>; // parentVersion -> reports
  private storagePath: string;

  constructor(storagePath?: string) {
    this.library = new Map();
    this.versions = new Map();
    this.storagePath = storagePath || './reports';
  }

  /**
   * Save report to library
   */
  async saveReport(
    report: Report,
    metadata: {
      name: string;
      description?: string;
      createdBy: string;
      tags?: string[];
      isPublic?: boolean;
    }
  ): Promise<ReportLibraryItem> {
    const id = this.generateId();

    // Save report content to storage
    const filePath = await this.saveToStorage(report, id);

    const libraryItem: ReportLibraryItem = {
      id,
      name: metadata.name,
      description: metadata.description,
      templateId: report.templateId,
      format: report.format,
      size: report.size,
      createdAt: report.createdAt,
      createdBy: metadata.createdBy,
      tags: metadata.tags || [],
      version: 1,
      isPublic: metadata.isPublic ?? false,
      downloadCount: 0,
      path: filePath,
    };

    this.library.set(id, libraryItem);
    return libraryItem;
  }

  /**
   * Get report from library
   */
  async getReport(id: string): Promise<ReportLibraryItem | null> {
    return this.library.get(id) || null;
  }

  /**
   * Load report content
   */
  async loadReportContent(id: string): Promise<Buffer | string | null> {
    const item = this.library.get(id);
    if (!item || !item.path) {
      return null;
    }

    // In a real implementation, load from storage
    return null;
  }

  /**
   * Update report metadata
   */
  async updateReport(
    id: string,
    updates: Partial<Omit<ReportLibraryItem, 'id' | 'createdAt' | 'createdBy' | 'version'>>
  ): Promise<ReportLibraryItem> {
    const existing = this.library.get(id);
    if (!existing) {
      throw new Error(`Report ${id} not found`);
    }

    const updated: ReportLibraryItem = {
      ...existing,
      ...updates,
      id,
      createdAt: existing.createdAt,
      createdBy: existing.createdBy,
      version: existing.version,
    };

    this.library.set(id, updated);
    return updated;
  }

  /**
   * Delete report
   */
  async deleteReport(id: string): Promise<boolean> {
    const item = this.library.get(id);
    if (!item) {
      return false;
    }

    // Delete from storage
    if (item.path) {
      await this.deleteFromStorage(item.path);
    }

    // Remove from version tracking
    if (item.parentVersion) {
      const siblings = this.versions.get(item.parentVersion);
      if (siblings) {
        const filtered = siblings.filter(r => r.id !== id);
        if (filtered.length === 0) {
          this.versions.delete(item.parentVersion);
        } else {
          this.versions.set(item.parentVersion, filtered);
        }
      }
    }

    return this.library.delete(id);
  }

  /**
   * Search reports
   */
  async searchReports(filters: ReportSearchFilters): Promise<ReportSearchResults> {
    let items = Array.from(this.library.values());

    // Apply filters
    if (filters.query) {
      const query = filters.query.toLowerCase();
      items = items.filter(
        item =>
          item.name.toLowerCase().includes(query) ||
          item.description?.toLowerCase().includes(query) ||
          item.tags.some(tag => tag.toLowerCase().includes(query))
      );
    }

    if (filters.templateId) {
      items = items.filter(item => item.templateId === filters.templateId);
    }

    if (filters.format) {
      items = items.filter(item => item.format === filters.format);
    }

    if (filters.createdBy) {
      items = items.filter(item => item.createdBy === filters.createdBy);
    }

    if (filters.tags && filters.tags.length > 0) {
      items = items.filter(item =>
        filters.tags!.some(tag => item.tags.includes(tag))
      );
    }

    if (filters.dateFrom) {
      items = items.filter(item => item.createdAt >= filters.dateFrom!);
    }

    if (filters.dateTo) {
      items = items.filter(item => item.createdAt <= filters.dateTo!);
    }

    // Sort by creation date (newest first)
    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    // Apply pagination
    const total = items.length;
    const offset = filters.offset || 0;
    const limit = filters.limit || 20;

    const paginatedItems = items.slice(offset, offset + limit);

    return {
      items: paginatedItems,
      total,
      hasMore: offset + limit < total,
    };
  }

  /**
   * Create new version of report
   */
  async createVersion(
    parentReportId: string,
    newReport: Report,
    metadata: {
      name: string;
      description?: string;
      createdBy: string;
      tags?: string[];
      isPublic?: boolean;
    }
  ): Promise<ReportLibraryItem> {
    const parent = this.library.get(parentReportId);
    if (!parent) {
      throw new Error(`Parent report ${parentReportId} not found`);
    }

    // Save new report
    const newVersion = await this.saveReport(newReport, {
      ...metadata,
      name: metadata.name || `${parent.name} (v${parent.version + 1})`,
      tags: metadata.tags || parent.tags,
    });

    // Set parent version
    newVersion.parentVersion = parent.id;
    newVersion.version = parent.version + 1;

    // Track version relationship
    if (!this.versions.has(parent.id)) {
      this.versions.set(parent.id, []);
    }
    this.versions.get(parent.id)!.push(newReport);

    this.library.set(newVersion.id, newVersion);

    return newVersion;
  }

  /**
   * Get version history
   */
  async getVersionHistory(reportId: string): Promise<ReportLibraryItem[]> {
    const versions: ReportLibraryItem[] = [];

    // Get the root report
    let current = this.library.get(reportId);
    while (current?.parentVersion) {
      const parent = this.library.get(current.parentVersion);
      if (parent) {
        versions.unshift(parent);
        current = parent;
      } else {
        break;
      }
    }

    // Add current report
    const currentReport = this.library.get(reportId);
    if (currentReport) {
      versions.push(currentReport);
    }

    // Get child versions
    const children = this.versions.get(reportId) || [];
    for (const childReport of children) {
      const child = this.library.get(childReport.id);
      if (child) {
        versions.push(child);
      }
    }

    return versions.sort((a, b) => a.version - b.version);
  }

  /**
   * Increment download count
   */
  async incrementDownloadCount(id: string): Promise<void> {
    const item = this.library.get(id);
    if (item) {
      item.downloadCount++;
    }
  }

  /**
   * Get popular reports
   */
  async getPopularReports(limit: number = 10): Promise<ReportLibraryItem[]> {
    const items = Array.from(this.library.values());

    items.sort((a, b) => b.downloadCount - a.downloadCount);

    return items.slice(0, limit);
  }

  /**
   * Get recent reports
   */
  async getRecentReports(limit: number = 10): Promise<ReportLibraryItem[]> {
    const items = Array.from(this.library.values());

    items.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return items.slice(0, limit);
  }

  /**
   * Get reports by template
   */
  async getReportsByTemplate(templateId: string): Promise<ReportLibraryItem[]> {
    const items = Array.from(this.library.values());

    return items.filter(item => item.templateId === templateId);
  }

  /**
   * Get reports by user
   */
  async getReportsByUser(userId: string): Promise<ReportLibraryItem[]> {
    const items = Array.from(this.library.values());

    return items.filter(item => item.createdBy === userId);
  }

  /**
   * Get all tags
   */
  async getAllTags(): Promise<string[]> {
    const tags = new Set<string>();

    for (const item of this.library.values()) {
      for (const tag of item.tags) {
        tags.add(tag);
      }
    }

    return Array.from(tags).sort();
  }

  /**
   * Get statistics
   */
  async getStats(): Promise<ReportManagerStats> {
    const items = Array.from(this.library.values());

    const totalReports = items.length;
    const totalSize = items.reduce((sum, item) => sum + item.size, 0);
    const totalDownloads = items.reduce((sum, item) => sum + item.downloadCount, 0);

    const reportsByFormat: Record<ReportFormat, number> = {
      pdf: 0,
      html: 0,
      docx: 0,
      xlsx: 0,
    };

    for (const item of items) {
      reportsByFormat[item.format]++;
    }

    const publicReports = items.filter(item => item.isPublic).length;
    const privateReports = totalReports - publicReports;

    const avgReportSize = totalReports > 0 ? totalSize / totalReports : 0;

    return {
      totalReports,
      totalSize,
      avgReportSize,
      totalDownloads,
      publicReports,
      privateReports,
      reportsByFormat,
    };
  }

  /**
   * Save report to storage
   */
  private async saveToStorage(report: Report, id: string): Promise<string> {
    const extension = this.getFileExtension(report.format);
    const fileName = `${id}${extension}`;
    const filePath = `${this.storagePath}/${fileName}`;

    // In a real implementation, save to file system or cloud storage
    console.log(`Saving report to ${filePath}`);

    return filePath;
  }

  /**
   * Delete from storage
   */
  private async deleteFromStorage(path: string): Promise<void> {
    // In a real implementation, delete from file system or cloud storage
    console.log(`Deleting report from ${path}`);
  }

  /**
   * Get file extension for format
   */
  private getFileExtension(format: ReportFormat): string {
    const extensions: Record<ReportFormat, string> = {
      pdf: '.pdf',
      html: '.html',
      docx: '.docx',
      xlsx: '.xlsx',
    };

    return extensions[format];
  }

  /**
   * Generate unique ID
   */
  private generateId(): string {
    return `lib_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Cleanup old reports
   */
  async cleanupOldReports(daysOld: number = 30): Promise<number> {
    const cutoffDate = new Date();
    cutoffDate.setDate(cutoffDate.getDate() - daysOld);

    let deleted = 0;

    for (const [id, item] of this.library.entries()) {
      if (item.createdAt < cutoffDate && !item.isPublic) {
        await this.deleteReport(id);
        deleted++;
      }
    }

    return deleted;
  }

  /**
   * Export report metadata
   */
  async exportMetadata(): Promise<string> {
    const items = Array.from(this.library.values());

    const metadata = items.map(item => ({
      id: item.id,
      name: item.name,
      description: item.description,
      templateId: item.templateId,
      format: item.format,
      size: item.size,
      createdAt: item.createdAt,
      createdBy: item.createdBy,
      tags: item.tags,
      version: item.version,
      isPublic: item.isPublic,
      downloadCount: item.downloadCount,
    }));

    return JSON.stringify(metadata, null, 2);
  }

  /**
   * Import report metadata
   */
  async importMetadata(
    metadata: string,
    validateOnly: boolean = false
  ): Promise<{ imported: number; errors: string[] }> {
    const errors: string[] = [];
    let imported = 0;

    try {
      const items = JSON.parse(metadata) as ReportLibraryItem[];

      for (const item of items) {
        try {
          // Validate item
          if (!item.id || !item.name || !item.templateId || !item.format) {
            errors.push(`Invalid item: ${JSON.stringify(item)}`);
            continue;
          }

          if (!validateOnly) {
            this.library.set(item.id, item);
            imported++;
          }
        } catch (error) {
          errors.push(
            `Failed to import item ${item.id}: ${error instanceof Error ? error.message : String(error)}`
          );
        }
      }
    } catch (error) {
      errors.push(
        `Failed to parse metadata: ${error instanceof Error ? error.message : String(error)}`
      );
    }

    return { imported, errors };
  }
}

/**
 * Report manager statistics
 */
interface ReportManagerStats {
  totalReports: number;
  totalSize: number;
  avgReportSize: number;
  totalDownloads: number;
  publicReports: number;
  privateReports: number;
  reportsByFormat: Record<ReportFormat, number>;
}
