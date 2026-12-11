/**
 * Base Format Generator
 *
 * Abstract base class for all format generators
 */

import type {
  ReportTemplate,
  TemplateSection,
  ReportData,
  GenerationOptions,
} from './types.js';

/**
 * Assembled report structure
 */
export interface AssembledReport {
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
 * Base format generator
 */
export abstract class BaseFormatGenerator {
  abstract generate(
    report: AssembledReport,
    options: GenerationOptions
  ): Promise<Buffer | string>;

  /**
   * Apply styles to content
   */
  protected applyStyles(content: string, styles: Record<string, unknown>): string {
    // Base implementation - override in specific generators
    return content;
  }

  /**
   * Handle page breaks
   */
  protected handlePageBreaks(content: string, enabled: boolean): string {
    // Base implementation - override in specific generators
    return content;
  }

  /**
   * Process charts
   */
  protected async processCharts(
    sections: TemplateSection[]
  ): Promise<TemplateSection[]> {
    // Base implementation - override in specific generators
    return sections;
  }

  /**
   * Process tables with pagination
   */
  protected async processTables(
    sections: TemplateSection[],
    pageSize?: number
  ): Promise<TemplateSection[]> {
    // Base implementation - override in specific generators
    return sections;
  }
}
