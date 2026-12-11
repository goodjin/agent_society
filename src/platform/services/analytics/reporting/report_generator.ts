/**
 * Report Generator
 *
 * Main report generation engine that orchestrates template rendering,
 * data binding, chart embedding, and multi-format output generation.
 */

import type {
  Report,
  ReportTemplate,
  ReportData,
  ReportFormat,
  ReportGenerationOptions,
  GenerationOptions,
  TemplateSection,
  ReportStatus,
  ReportGenerationStats,
} from './types.js';
import { TemplateEngine } from './template_engine.js';
import { PDFGenerator } from './formats/pdf.js';
import { HTMLGenerator } from './formats/html.js';
import { WordGenerator } from './formats/word.js';
import { ExcelGenerator } from './formats/excel.js';

/**
 * Assembled report structure
 */
interface AssembledReport {
  template: ReportTemplate;
  sections: TemplateSection[];
  data: ReportData;
  metadata: {
    title: string;
    author?: string;
    date: Date;
    description?: string;
    tags: string[];
  };
}

/**
 * Base format generator interface
 */
interface BaseFormatGenerator {
  generate(
    report: AssembledReport,
    options: GenerationOptions
  ): Promise<Buffer | string>;
}

/**
 * Export GenerationOptions type
 */
export type { GenerationOptions };

/**
 * Report generator class
 */
export class ReportGenerator {
  private templateEngine: TemplateEngine;
  private generators: Map<ReportFormat, BaseFormatGenerator>;
  private stats: ReportGenerationStats;

  constructor(templateEngine?: TemplateEngine) {
    this.templateEngine = templateEngine || new TemplateEngine();
    this.generators = new Map();

    // Initialize format generators
    this.generators.set('pdf', new PDFGenerator());
    this.generators.set('html', new HTMLGenerator());
    this.generators.set('docx', new WordGenerator());
    this.generators.set('xlsx', new ExcelGenerator());

    this.stats = {
      totalReports: 0,
      successfulReports: 0,
      failedReports: 0,
      averageGenerationTime: 0,
      reportsByFormat: {
        pdf: 0,
        html: 0,
        docx: 0,
        xlsx: 0,
      },
      reportsByTemplate: {},
    };
  }

  /**
   * Generate report from options
   */
  async generate(options: ReportGenerationOptions): Promise<Report> {
    const startTime = Date.now();

    try {
      // Get template
      let template: ReportTemplate;
      if (options.template) {
        template = options.template;
      } else if (options.templateId) {
        const found = await this.templateEngine.getTemplate(options.templateId);
        if (!found) {
          throw new Error(`Template ${options.templateId} not found`);
        }
        template = found;
      } else {
        throw new Error('Either template or templateId must be provided');
      }

      // Generate report ID
      const reportId = this.generateReportId();

      // Create initial report
      const report: Report = {
        id: reportId,
        templateId: template.id,
        format: options.format,
        status: 'generating',
        content: '',
        metadata: options.data.metadata || {},
        createdAt: new Date(),
        size: 0,
      };

      // Render template with data
      const renderedSections = await this.templateEngine.renderTemplate(
        template,
        options.data
      );

      // Generate report content in specified format
      const generator = this.generators.get(options.format);
      if (!generator) {
        throw new Error(`Unsupported format: ${options.format}`);
      }

      // Assemble report
      const assembledReport = this.assembleReport(template, renderedSections, options.data);

      // Generate format-specific output
      const content = await generator.generate(assembledReport, options.options || {});

      // Update report
      report.status = 'completed';
      report.content = content;
      report.size = Buffer.byteLength(content.toString());

      // Update statistics
      this.updateStats(template.id, options.format, Date.now() - startTime, true);

      return report;
    } catch (error) {
      // Update statistics
      this.updateStats(
        options.templateId || 'unknown',
        options.format,
        Date.now() - startTime,
        false
      );

      // Return failed report
      return {
        id: this.generateReportId(),
        templateId: options.templateId || 'unknown',
        format: options.format,
        status: 'failed',
        content: '',
        metadata: options.data.metadata || {},
        createdAt: new Date(),
        size: 0,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /**
   * Generate multiple reports in different formats
   */
  async generateMultiple(
    options: ReportGenerationOptions,
    formats: ReportFormat[]
  ): Promise<Report[]> {
    const reports: Report[] = [];

    for (const format of formats) {
      const report = await this.generate({ ...options, format });
      reports.push(report);
    }

    return reports;
  }

  /**
   * Generate report with preview
   */
  async generatePreview(
    template: ReportTemplate,
    data: ReportData
  ): Promise<string> {
    // Render template
    const renderedSections = await this.templateEngine.renderTemplate(template, data);

    // Generate HTML preview
    const htmlGenerator = this.generators.get('html') as HTMLGenerator;
    const assembledReport = this.assembleReport(template, renderedSections, data);

    return htmlGenerator.generate(assembledReport, {});
  }

  /**
   * Assemble report from sections
   */
  private assembleReport(
    template: ReportTemplate,
    sections: TemplateSection[],
    data: ReportData
  ): AssembledReport {
    return {
      template,
      sections,
      data,
      metadata: {
        title: data.metadata?.title || template.name,
        author: data.metadata?.author || template.metadata.author,
        date: data.metadata?.date || new Date(),
        description: data.metadata?.description || template.description,
        tags: data.metadata?.tags || template.metadata.tags || [],
      },
    };
  }

  /**
   * Update generation statistics
   */
  private updateStats(
    templateId: string,
    format: ReportFormat,
    duration: number,
    success: boolean
  ): void {
    this.stats.totalReports++;

    if (success) {
      this.stats.successfulReports++;
    } else {
      this.stats.failedReports++;
    }

    // Update average generation time
    const totalTime =
      this.stats.averageGenerationTime * (this.stats.totalReports - 1) + duration;
    this.stats.averageGenerationTime = totalTime / this.stats.totalReports;

    // Update reports by template
    if (!this.stats.reportsByTemplate[templateId]) {
      this.stats.reportsByTemplate[templateId] = 0;
    }
    this.stats.reportsByTemplate[templateId]++;

    // Update reports by format
    if (!this.stats.reportsByFormat[format]) {
      this.stats.reportsByFormat[format] = 0;
    }
    this.stats.reportsByFormat[format]++;
  }

  /**
   * Get generation statistics
   */
  getStats(): ReportGenerationStats {
    return { ...this.stats };
  }

  /**
   * Reset statistics
   */
  resetStats(): void {
    this.stats = {
      totalReports: 0,
      successfulReports: 0,
      failedReports: 0,
      averageGenerationTime: 0,
      reportsByFormat: {
        pdf: 0,
        html: 0,
        docx: 0,
        xlsx: 0,
      },
      reportsByTemplate: {},
    };
  }

  /**
   * Generate unique report ID
   */
  private generateReportId(): string {
    return `rpt_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Validate report data before generation
   */
  async validateGeneration(options: ReportGenerationOptions): Promise<{
    valid: boolean;
    errors: string[];
  }> {
    const errors: string[] = [];

    // Validate template
    let template: ReportTemplate | null = null;
    if (options.template) {
      template = options.template;
    } else if (options.templateId) {
      template = await this.templateEngine.getTemplate(options.templateId);
      if (!template) {
        errors.push(`Template ${options.templateId} not found`);
      }
    } else {
      errors.push('Either template or templateId must be provided');
    }

    if (template) {
      // Validate template variables
      const validationErrors = this.templateEngine.validateTemplate(template);
      validationErrors.forEach(err => {
        if (err.severity === 'error') {
          errors.push(`${err.field}: ${err.message}`);
        }
      });
    }

    // Validate format
    if (!this.generators.has(options.format)) {
      errors.push(`Unsupported format: ${options.format}`);
    }

    // Validate data
    if (!options.data) {
      errors.push('Report data is required');
    }

    return {
      valid: errors.length === 0,
      errors,
    };
  }
}

/**
 * Export utility functions
 */
export class ReportUtils {
  /**
   * Estimate report size
   */
  static estimateSize(
    sections: TemplateSection[],
    format: ReportFormat
  ): number {
    let size = 1000; // Base size

    for (const section of sections) {
      if (section.content.type === 'text') {
        size += (section.content as any).text?.length || 0;
      } else if (section.content.type === 'chart') {
        size += 50000; // Estimate for chart image
      } else if (section.content.type === 'table') {
        size += 10000; // Estimate for table
      } else if (section.content.type === 'image') {
        size += 100000; // Estimate for image
      }
    }

    // Format-specific adjustments
    switch (format) {
      case 'pdf':
        size *= 1.5;
        break;
      case 'docx':
        size *= 2;
        break;
      case 'xlsx':
        size *= 0.8;
        break;
      case 'html':
        size *= 1.2;
        break;
    }

    return Math.round(size);
  }

  /**
   * Validate report format compatibility
   */
  static validateFormatCompatibility(
    format: ReportFormat,
    features: string[]
  ): { compatible: boolean; issues: string[] } {
    const issues: string[] = [];

    const formatCapabilities: Record<ReportFormat, string[]> = {
      pdf: ['charts', 'tables', 'images', 'pagination', 'headers', 'footers'],
      html: ['charts', 'tables', 'images', 'pagination', 'headers', 'footers', 'interactive'],
      docx: ['charts', 'tables', 'images', 'pagination', 'headers', 'footers'],
      xlsx: ['tables', 'charts', 'images'],
    };

    const capabilities = formatCapabilities[format];

    for (const feature of features) {
      if (!capabilities.includes(feature)) {
        issues.push(`Feature '${feature}' is not supported in ${format} format`);
      }
    }

    return {
      compatible: issues.length === 0,
      issues,
    };
  }

  /**
   * Get recommended format for report content
   */
  static getRecommendedFormat(sections: TemplateSection[]): ReportFormat {
    const hasCharts = sections.some(s => s.content.type === 'chart');
    const hasTables = sections.some(s => s.content.type === 'table');
    const hasImages = sections.some(s => s.content.type === 'image');
    const isComplex = sections.length > 10;

    if (hasCharts && hasTables && hasImages) {
      return 'pdf'; // Best for complex reports with mixed content
    } else if (hasTables && !hasCharts && !isComplex) {
      return 'xlsx'; // Best for tabular data
    } else if (!hasCharts && !hasTables) {
      return 'html'; // Good for simple text/image reports
    } else {
      return 'docx'; // Good balance for most reports
    }
  }
}
