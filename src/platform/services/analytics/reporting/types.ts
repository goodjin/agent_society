/**
 * Analytics Reporting System Type Definitions
 */

/**
 * Report output formats
 */
export type ReportFormat = 'pdf' | 'html' | 'docx' | 'xlsx';

/**
 * Report status
 */
export type ReportStatus = 'draft' | 'generating' | 'completed' | 'failed';

/**
 * Template layout types
 */
export type TemplateLayout = 'single-column' | 'two-column' | 'dashboard' | 'custom';

/**
 * Template section types
 */
export type SectionType =
  | 'header'
  | 'summary'
  | 'chart'
  | 'table'
  | 'text'
  | 'image'
  | 'footer'
  | 'custom';

/**
 * Variable types
 */
export type VariableType = 'string' | 'number' | 'date' | 'boolean' | 'array' | 'object';

/**
 * Schedule types
 */
export type ScheduleType = 'once' | 'daily' | 'weekly' | 'monthly' | 'cron';

/**
 * Report template definition
 */
export interface ReportTemplate {
  id: string;
  name: string;
  description?: string;
  layout: TemplateLayout;
  sections: TemplateSection[];
  variables: TemplateVariable[];
  styles: ReportStyles;
  metadata: TemplateMetadata;
  createdAt: Date;
  updatedAt: Date;
  version: number;
}

/**
 * Template section
 */
export interface TemplateSection {
  id: string;
  type: SectionType;
  title?: string;
  content: SectionContent;
  styles?: SectionStyles;
  condition?: string; // Conditional rendering expression
  repeat?: RepeatConfig; // For repeating sections
  order: number;
}

/**
 * Section content based on type
 */
export type SectionContent =
  | TextContent
  | ChartContent
  | TableContent
  | ImageContent
  | CustomContent;

/**
 * Text section content
 */
export interface TextContent {
  type: 'text';
  text: string; // Can contain variable placeholders like {{variableName}}
  format?: 'markdown' | 'html' | 'plain';
}

/**
 * Chart section content
 */
export interface ChartContent {
  type: 'chart';
  chartType: 'line' | 'bar' | 'pie' | 'area' | 'scatter' | 'heatmap';
  dataSource: ChartDataSource;
  options: ChartOptions;
}

/**
 * Chart data source
 */
export interface ChartDataSource {
  type: 'query' | 'static' | 'api';
  source: string; // Query ID, static data, or API endpoint
  params?: Record<string, unknown>;
}

/**
 * Chart options
 */
export interface ChartOptions {
  width?: number;
  height?: number;
  colors?: string[];
  legend?: boolean;
  title?: string;
  xAxis?: AxisConfig;
  yAxis?: AxisConfig;
  [key: string]: unknown;
}

/**
 * Axis configuration
 */
export interface AxisConfig {
  label?: string;
  format?: string;
  min?: number;
  max?: number;
}

/**
 * Table section content
 */
export interface TableContent {
  type: 'table';
  dataSource: ChartDataSource;
  columns: TableColumn[];
  pagination?: boolean;
  pageSize?: number;
  sorting?: boolean;
}

/**
 * Table column definition
 */
export interface TableColumn {
  key: string;
  label: string;
  width?: number;
  align?: 'left' | 'center' | 'right';
  format?: string;
  sortable?: boolean;
}

/**
 * Image section content
 */
export interface ImageContent {
  type: 'image';
  src: string;
  alt?: string;
  width?: number;
  height?: number;
}

/**
 * Custom section content
 */
export interface CustomContent {
  type: 'custom';
  renderer: string; // Custom renderer function name
  data: Record<string, unknown>;
  layout?: string;
}

/**
 * Repeat configuration for sections
 */
export interface RepeatConfig {
  variable: string; // Variable name to iterate over
  maxItems?: number;
}

/**
 * Template variable
 */
export interface TemplateVariable {
  name: string;
  type: VariableType;
  defaultValue?: unknown;
  required: boolean;
  description?: string;
  validation?: VariableValidation;
}

/**
 * Variable validation rules
 */
export interface VariableValidation {
  min?: number;
  max?: number;
  pattern?: string;
  enum?: unknown[];
  custom?: string; // Custom validation function
}

/**
 * Report styles
 */
export interface ReportStyles {
  fonts?: FontConfig;
  colors?: ColorScheme;
  spacing?: SpacingConfig;
  borders?: BorderConfig;
  header?: HeaderFooterStyles;
  footer?: HeaderFooterStyles;
  pageBreak?: boolean;
}

/**
 * Font configuration
 */
export interface FontConfig {
  family?: string;
  size?: number;
  sizeHeading?: number;
  sizeBody?: number;
  weight?: 'normal' | 'bold' | number;
}

/**
 * Color scheme
 */
export interface ColorScheme {
  primary?: string;
  secondary?: string;
  background?: string;
  text?: string;
  border?: string;
  accent?: string[];
}

/**
 * Spacing configuration
 */
export interface SpacingConfig {
  margin?: number | [number, number, number, number];
  padding?: number | [number, number, number, number];
  lineSpacing?: number;
}

/**
 * Border configuration
 */
export interface BorderConfig {
  width?: number;
  color?: string;
  style?: 'solid' | 'dashed' | 'dotted';
}

/**
 * Header/Footer styles
 */
export interface HeaderFooterStyles {
  backgroundColor?: string;
  textColor?: string;
  fontSize?: number;
  padding?: number;
  borderWidth?: number;
}

/**
 * Template metadata
 */
export interface TemplateMetadata {
  author?: string;
  category?: string;
  tags?: string[];
  baseTemplateId?: string; // For template inheritance
  isPublic?: boolean;
}

/**
 * Section styles
 */
export interface SectionStyles {
  backgroundColor?: string;
  padding?: number | [number, number, number, number];
  margin?: number | [number, number, number, number];
  border?: string;
  height?: string;
  width?: string;
}

/**
 * Report data for generation
 */
export interface ReportData {
  variables: Record<string, unknown>;
  datasets: Record<string, unknown[]>;
  metadata?: ReportMetadata;
}

/**
 * Report metadata
 */
export interface ReportMetadata {
  title?: string;
  author?: string;
  date?: Date;
  description?: string;
  tags?: string[];
}

/**
 * Generated report
 */
export interface Report {
  id: string;
  templateId: string;
  format: ReportFormat;
  status: ReportStatus;
  content: Buffer | string;
  metadata: ReportMetadata;
  createdAt: Date;
  size: number;
  error?: string;
}

/**
 * Report generation options
 */
export interface ReportGenerationOptions {
  format: ReportFormat;
  data: ReportData;
  template?: ReportTemplate;
  templateId?: string;
  options?: GenerationOptions;
}

/**
 * Generation options
 */
export interface GenerationOptions {
  quality?: 'low' | 'medium' | 'high';
  pageSize?: 'A4' | 'Letter' | 'Legal';
  orientation?: 'portrait' | 'landscape';
  includePageNumbers?: boolean;
  includeTableOfContents?: boolean;
  watermark?: string;
  password?: string;
}

/**
 * Report schedule configuration
 */
export interface ReportSchedule {
  id: string;
  name: string;
  templateId: string;
  scheduleType: ScheduleType;
  scheduleConfig: ScheduleConfig;
  dataConfig: DataConfig;
  outputConfig: OutputConfig;
  enabled: boolean;
  lastRun?: Date;
  nextRun?: Date;
  createdAt: Date;
  updatedAt: Date;
}

/**
 * Schedule configuration based on type
 */
export interface ScheduleConfig {
  type: ScheduleType;
  time?: string; // HH:MM format
  dayOfWeek?: number; // 0-6 (Sunday-Saturday)
  dayOfMonth?: number; // 1-31
  cronExpression?: string; // For cron schedules
  timezone?: string;
}

/**
 * Data configuration for scheduled reports
 */
export interface DataConfig {
  variables: Record<string, unknown>;
  queries?: Array<{
    name: string;
    query: string;
    params?: Record<string, unknown>;
  }>;
}

/**
 * Output configuration for scheduled reports
 */
export interface OutputConfig {
  formats: ReportFormat[];
  destinations: Destination[];
  notification?: NotificationConfig;
}

/**
 * Destination for report delivery
 */
export interface Destination {
  type: 'email' | 'storage' | 'webhook' | 'api';
  config: Record<string, unknown>;
}

/**
 * Notification configuration
 */
export interface NotificationConfig {
  onSuccess?: boolean;
  onFailure?: boolean;
  recipients?: string[];
  message?: string;
}

/**
 * Report subscription
 */
export interface ReportSubscription {
  id: string;
  scheduleId: string;
  userId: string;
  email?: string;
  enabled: boolean;
  preferences: SubscriptionPreferences;
  subscribedAt: Date;
}

/**
 * Subscription preferences
 */
export interface SubscriptionPreferences {
  formats: ReportFormat[];
  frequency?: ScheduleType;
  customSchedule?: ScheduleConfig;
}

/**
 * Report library item
 */
export interface ReportLibraryItem {
  id: string;
  name: string;
  description?: string;
  templateId: string;
  format: ReportFormat;
  size: number;
  createdAt: Date;
  createdBy: string;
  tags?: string[];
  version: number;
  parentVersion?: string; // For version history
  isPublic: boolean;
  downloadCount: number;
  path?: string; // Storage path
}

/**
 * Report search filters
 */
export interface ReportSearchFilters {
  query?: string;
  templateId?: string;
  format?: ReportFormat;
  createdBy?: string;
  tags?: string[];
  dateFrom?: Date;
  dateTo?: Date;
  limit?: number;
  offset?: number;
}

/**
 * Report search results
 */
export interface ReportSearchResults {
  items: ReportLibraryItem[];
  total: number;
  hasMore: boolean;
}

/**
 * Template editor state
 */
export interface TemplateEditorState {
  template: ReportTemplate;
  selectedSection?: string;
  unsavedChanges: boolean;
  validationErrors: ValidationError[];
  previewMode: boolean;
}

/**
 * Validation error
 */
export interface ValidationError {
  field: string;
  message: string;
  severity: 'error' | 'warning';
}

/**
 * Report generation statistics
 */
export interface ReportGenerationStats {
  totalReports: number;
  successfulReports: number;
  failedReports: number;
  averageGenerationTime: number;
  reportsByFormat: Record<ReportFormat, number>;
  reportsByTemplate: Record<string, number>;
}
