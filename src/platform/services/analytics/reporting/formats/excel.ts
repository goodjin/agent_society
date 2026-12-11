/**
 * Excel Report Generator
 *
 * Generates reports in Microsoft Excel (.xlsx) format with support for
 * multiple sheets, tables, charts, formulas, and formatting.
 */

import type {
  ReportTemplate,
  TemplateSection,
  ReportData,
  GenerationOptions,
} from '../types.js';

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
 * Base format generator
 */
abstract class BaseFormatGenerator {
  abstract generate(
    report: AssembledReport,
    options: GenerationOptions
  ): Promise<Buffer | string>;
}

/**
 * Excel Generator class
 */
export class ExcelGenerator extends BaseFormatGenerator {
  /**
   * Generate Excel report
   */
  async generate(
    report: AssembledReport,
    options: GenerationOptions
  ): Promise<Buffer> {
    const workbook = await this.buildWorkbook(report, options);
    const xlsxBuffer = await this.renderToXLSX(workbook);

    return Buffer.from(xlsxBuffer);
  }

  /**
   * Build Excel workbook structure
   */
  private async buildWorkbook(
    report: AssembledReport,
    options: GenerationOptions
  ): Promise<ExcelWorkbook> {
    const workbook: ExcelWorkbook = {
      metadata: {
        title: report.metadata.title,
        author: report.metadata.author || 'AI Society',
        subject: report.metadata.description,
        creationDate: report.metadata.date,
        keywords: report.metadata.tags.join(', '),
      },
      sheets: [],
    };

    // Add summary sheet
    workbook.sheets.push(this.buildSummarySheet(report));

    // Process sections into sheets
    for (const section of report.sections) {
      const sheet = await this.buildSheet(section, report.data);
      if (sheet) {
        workbook.sheets.push(sheet);
      }
    }

    return workbook;
  }

  /**
   * Build summary sheet
   */
  private buildSummarySheet(report: AssembledReport): ExcelSheet {
    const sheet: ExcelSheet = {
      name: 'Summary',
      rows: [
        // Header
        {
          cells: [
            {
              value: 'Report Summary',
              style: { bold: true, fontSize: 16, fontColor: '333333' },
            },
          ],
        },
        { cells: [{ value: '' }] },
        // Title
        {
          cells: [
            { value: 'Title:', style: { bold: true } },
            { value: report.metadata.title },
          ],
        },
        // Author
        ...(report.metadata.author
          ? [
              {
                cells: [
                  { value: 'Author:', style: { bold: true } },
                  { value: report.metadata.author },
                ],
              },
            ]
          : []),
        // Description
        ...(report.metadata.description
          ? [
              {
                cells: [
                  { value: 'Description:', style: { bold: true } },
                  { value: report.metadata.description },
                ],
              },
            ]
          : []),
        // Date
        {
          cells: [
            { value: 'Date:', style: { bold: true } },
            { value: report.metadata.date instanceof Date ? report.metadata.date.toLocaleDateString() : String(report.metadata.date) },
          ],
        },
        // Tags
        ...(report.metadata.tags.length > 0
          ? [
              {
                cells: [
                  { value: 'Tags:', style: { bold: true } },
                  { value: report.metadata.tags.join(', ') },
                ],
              },
            ]
          : []),
        { cells: [{ value: '' }] },
        // Section count
        {
          cells: [
            { value: 'Total Sections:', style: { bold: true } },
            { value: String(report.sections.length) },
          ],
        },
      ],
      columnWidths: [20, 40],
      freezeRows: 0,
    };

    return sheet;
  }

  /**
   * Build sheet from section
   */
  private async buildSheet(
    section: TemplateSection,
    data: ReportData
  ): Promise<ExcelSheet | null> {
    const sheetName = section.title || `Section_${section.id}`;
    const sanitizedSheetName = this.sanitizeSheetName(sheetName);

    switch (section.content.type) {
      case 'table':
        return await this.buildTableSheet(section, sanitizedSheetName);
      case 'chart':
        return await this.buildChartSheet(section, sanitizedSheetName);
      case 'text':
        return this.buildTextSheet(section, sanitizedSheetName);
      case 'image':
        return null; // Skip images in Excel
      case 'custom':
        return this.buildCustomSheet(section, sanitizedSheetName);
      default:
        return null;
    }
  }

  /**
   * Build table sheet
   */
  private async buildTableSheet(
    section: TemplateSection,
    sheetName: string
  ): Promise<ExcelSheet> {
    const content = section.content as any;
    const tableData = content.dataSource?.source || [];
    const columns = content.columns || [];

    const rows: ExcelRow[] = [];

    // Header row
    const headerCells: ExcelCell[] = columns.map((col: any) => ({
      value: col.label,
      style: {
        bold: true,
        backgroundColor: 'E9ECEF',
        fontColor: '333333',
        horizontalAlignment: col.align || 'left',
      },
    }));

    rows.push({ cells: headerCells });

    // Data rows
    for (const dataRow of tableData) {
      const cells: ExcelCell[] = columns.map((col: any) => {
        const value = dataRow[col.key];
        const formatted = this.formatCellValue(value, col.format);

        return {
          value: formatted,
          style: {
            horizontalAlignment: col.align || 'left',
            numberFormat: this.getNumberFormat(col.format),
          },
        };
      });

      rows.push({ cells });
    }

    return {
      name: sheetName,
      rows,
      columnWidths: columns.map((col: any) => col.width || 15),
      freezeRows: 1,
      hasHeaderRow: true,
    };
  }

  /**
   * Build chart sheet
   */
  private async buildChartSheet(
    section: TemplateSection,
    sheetName: string
  ): Promise<ExcelSheet> {
    const content = section.content as any;
    const chartData = content.dataSource?.source || {};

    // Create data sheet for chart
    const rows: ExcelRow[] = [];

    // Add chart info
    rows.push({
      cells: [
        {
          value: `Chart: ${content.chartType}`,
          style: { bold: true, fontSize: 14 },
        },
      ],
    });

    // Add data
    if (chartData.labels && chartData.datasets) {
      // Header row
      rows.push({
        cells: [
          { value: 'Label', style: { bold: true } },
          ...chartData.datasets.map((ds: any) => ({
            value: ds.label || 'Series',
            style: { bold: true },
          })),
        ],
      });

      // Data rows
      chartData.labels.forEach((label: string, index: number) => {
        const cells: ExcelCell[] = [
          { value: label },
          ...chartData.datasets.map((ds: any) => ({
            value: ds.data?.[index] || 0,
            style: { numberFormat: '0.00' },
          })),
        ];
        rows.push({ cells });
      });
    }

    return {
      name: sheetName,
      rows,
      columnWidths: [20],
      freezeRows: 0,
      charts: [
        {
          type: this.convertChartType(content.chartType),
          dataRange: 'A1:' + this.getColumnLetter(chartData.datasets?.length || 1) + (chartData.labels?.length || 1),
          title: content.options?.title || 'Chart',
          width: content.options?.width || 600,
          height: content.options?.height || 400,
        },
      ],
    };
  }

  /**
   * Build text sheet
   */
  private buildTextSheet(section: TemplateSection, sheetName: string): ExcelSheet {
    const content = section.content as any;
    const text = content.text || '';
    const lines = text.split('\n');

    const rows: ExcelRow[] = lines.map(line => ({
      cells: [
        {
          value: line,
          style: { wrapText: true },
        },
      ],
    }));

    return {
      name: sheetName,
      rows,
      columnWidths: [100],
      freezeRows: 0,
    };
  }

  /**
   * Build custom sheet
   */
  private buildCustomSheet(section: TemplateSection, sheetName: string): ExcelSheet {
    const renderer = section.content.type === 'custom' ? section.content.renderer : 'unknown';
    return {
      name: sheetName,
      rows: [
        {
          cells: [
            {
              value: `[Custom content: ${renderer}]`,
              style: { italics: true, fontColor: '999999' },
            },
          ],
        },
      ],
      columnWidths: [50],
      freezeRows: 0,
    };
  }

  /**
   * Render to XLSX
   */
  private async renderToXLSX(workbook: ExcelWorkbook): Promise<Uint8Array> {
    // In a real implementation, you would use a library like exceljs
    // For this implementation, we'll create a CSV-like representation

    let xlsx = `Report: ${workbook.metadata.title}\n`;
    xlsx += `Author: ${workbook.metadata.author}\n`;
    xlsx += `Date: ${workbook.metadata.creationDate instanceof Date ? workbook.metadata.creationDate.toISOString() : String(workbook.metadata.creationDate)}\n`;
    xlsx += '\n';

    for (const sheet of workbook.sheets) {
      xlsx += `Sheet: ${sheet.name}\n`;
      for (const row of sheet.rows) {
        const values = row.cells.map(cell => String(cell.value || ''));
        xlsx += values.join(',') + '\n';
      }
      xlsx += '\n';
    }

    // Convert to Uint8Array
    const encoder = new TextEncoder();
    return encoder.encode(xlsx);
  }

  /**
   * Sanitize sheet name (Excel has restrictions)
   */
  private sanitizeSheetName(name: string): string {
    // Remove invalid characters
    let sanitized = name.replace(/[\\\/\?\*\[\]]/g, '');

    // Limit to 31 characters
    if (sanitized.length > 31) {
      sanitized = sanitized.substring(0, 31);
    }

    // Ensure it doesn't start or end with apostrophe
    sanitized = sanitized.replace(/^'/, '').replace(/'$/, '');

    return sanitized || 'Sheet';
  }

  /**
   * Convert chart type to Excel chart type
   */
  private convertChartType(type: string): string {
    const typeMap: Record<string, string> = {
      line: 'line',
      bar: 'column',
      pie: 'pie',
      area: 'area',
      scatter: 'scatter',
      heatmap: 'heatmap',
    };

    return typeMap[type] || 'column';
  }

  /**
   * Get column letter from index
   */
  private getColumnLetter(index: number): string {
    let letter = '';
    let temp = index;

    while (temp >= 0) {
      letter = String.fromCharCode((temp % 26) + 65) + letter;
      temp = Math.floor(temp / 26) - 1;
    }

    return letter;
  }

  /**
   * Format cell value
   */
  private formatCellValue(value: unknown, format?: string): string | number | Date {
    if (value === null || value === undefined) {
      return '';
    }

    if (format) {
      switch (format) {
        case 'number':
          return Number(value);
        case 'currency':
          return Number(value);
        case 'percentage':
          return Number(value);
        case 'date':
          return new Date(value as string);
        default:
          return String(value);
      }
    }

    return typeof value === 'number' ? value : String(value);
  }

  /**
   * Get number format for cell
   */
  private getNumberFormat(format?: string): string | undefined {
    switch (format) {
      case 'number':
        return '#,##0';
      case 'currency':
        return '$#,##0.00';
      case 'percentage':
        return '0.00%';
      case 'date':
        return 'yyyy-mm-dd';
      default:
        return undefined;
    }
  }
}

/**
 * Excel Workbook structure
 */
interface ExcelWorkbook {
  metadata: {
    title: string;
    author?: string;
    subject?: string;
    creationDate?: Date;
    keywords?: string;
  };
  sheets: ExcelSheet[];
}

/**
 * Excel Sheet structure
 */
interface ExcelSheet {
  name: string;
  rows: ExcelRow[];
  columnWidths?: number[];
  freezeRows?: number;
  hasHeaderRow?: boolean;
  charts?: ExcelChart[];
}

/**
 * Excel Row structure
 */
interface ExcelRow {
  cells: ExcelCell[];
  height?: number;
  style?: ExcelCellStyle;
}

/**
 * Excel Cell structure
 */
interface ExcelCell {
  value: string | number | boolean | Date | unknown;
  style?: ExcelCellStyle;
  formula?: string;
}

/**
 * Excel Cell Style
 */
interface ExcelCellStyle {
  bold?: boolean;
  italics?: boolean;
  fontSize?: number;
  fontName?: string;
  fontColor?: string;
  backgroundColor?: string;
  horizontalAlignment?: 'left' | 'center' | 'right';
  verticalAlignment?: 'top' | 'middle' | 'bottom';
  wrapText?: boolean;
  numberFormat?: string;
  border?: {
    top?: string;
    bottom?: string;
    left?: string;
    right?: string;
  };
}

/**
 * Excel Chart structure
 */
interface ExcelChart {
  type: string;
  dataRange: string;
  title?: string;
  width?: number;
  height?: number;
}
