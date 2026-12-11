/**
 * Report Template Engine
 *
 * Provides template management, editing, and rendering capabilities
 * for report generation with support for inheritance and variables.
 */

import type {
  ReportTemplate,
  TemplateSection,
  TemplateVariable,
  TemplateEditorState,
  ValidationError,
  ReportData,
  SectionContent,
} from './types.js';

/**
 * Template engine class
 */
export class TemplateEngine {
  private templates: Map<string, ReportTemplate>;
  private validators: Map<string, (value: unknown) => boolean>;

  constructor() {
    this.templates = new Map();
    this.validators = new Map();
    this.initializeDefaultValidators();
  }

  /**
   * Create a new template
   */
  async createTemplate(
    template: Omit<ReportTemplate, 'id' | 'createdAt' | 'updatedAt' | 'version'>
  ): Promise<ReportTemplate> {
    const id = this.generateId();
    const now = new Date();

    const newTemplate: ReportTemplate = {
      ...template,
      id,
      createdAt: now,
      updatedAt: now,
      version: 1,
    };

    // Validate template
    const errors = this.validateTemplate(newTemplate);
    if (errors.length > 0) {
      throw new Error(`Template validation failed: ${errors.map(e => e.message).join(', ')}`);
    }

    this.templates.set(id, newTemplate);
    return newTemplate;
  }

  /**
   * Get template by ID
   */
  async getTemplate(id: string): Promise<ReportTemplate | null> {
    return this.templates.get(id) || null;
  }

  /**
   * Update template
   */
  async updateTemplate(
    id: string,
    updates: Partial<Omit<ReportTemplate, 'id' | 'createdAt' | 'version'>>
  ): Promise<ReportTemplate> {
    const existing = this.templates.get(id);
    if (!existing) {
      throw new Error(`Template ${id} not found`);
    }

    const updated: ReportTemplate = {
      ...existing,
      ...updates,
      id,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
      version: existing.version + 1,
    };

    const errors = this.validateTemplate(updated);
    if (errors.length > 0) {
      throw new Error(`Template validation failed: ${errors.map(e => e.message).join(', ')}`);
    }

    this.templates.set(id, updated);
    return updated;
  }

  /**
   * Delete template
   */
  async deleteTemplate(id: string): Promise<boolean> {
    // Check if template is being used as base
    for (const [, template] of this.templates) {
      if (template.metadata.baseTemplateId === id) {
        throw new Error(`Cannot delete template ${id}: it is used as base template`);
      }
    }

    return this.templates.delete(id);
  }

  /**
   * List all templates
   */
  async listTemplates(): Promise<ReportTemplate[]> {
    return Array.from(this.templates.values());
  }

  /**
   * Create template from base template (inheritance)
   */
  async createFromBase(
    baseId: string,
    overrides: Partial<Omit<ReportTemplate, 'id' | 'createdAt' | 'updatedAt' | 'version'>>
  ): Promise<ReportTemplate> {
    const base = await this.getTemplate(baseId);
    if (!base) {
      throw new Error(`Base template ${baseId} not found`);
    }

    const inherited: ReportTemplate = {
      ...base,
      ...overrides,
      metadata: {
        ...base.metadata,
        ...overrides.metadata,
        baseTemplateId: baseId,
      },
      sections: overrides.sections || base.sections,
      variables: overrides.variables || base.variables,
    };

    return this.createTemplate(inherited);
  }

  /**
   * Validate template
   */
  validateTemplate(template: ReportTemplate): ValidationError[] {
    const errors: ValidationError[] = [];

    // Validate name
    if (!template.name || template.name.trim().length === 0) {
      errors.push({ field: 'name', message: 'Template name is required', severity: 'error' });
    }

    // Validate sections
    if (!template.sections || template.sections.length === 0) {
      errors.push({
        field: 'sections',
        message: 'Template must have at least one section',
        severity: 'error',
      });
    } else {
      template.sections.forEach((section, index) => {
        const sectionErrors = this.validateSection(section);
        sectionErrors.forEach(err => {
          errors.push({
            ...err,
            field: `sections[${index}].${err.field}`,
          });
        });
      });
    }

    // Validate variables
    const variableNames = new Set<string>();
    template.variables.forEach((variable, index) => {
      if (variableNames.has(variable.name)) {
        errors.push({
          field: `variables[${index}].name`,
          message: `Duplicate variable name: ${variable.name}`,
          severity: 'error',
        });
      }
      variableNames.add(variable.name);

      if (variable.required && variable.defaultValue === undefined) {
        errors.push({
          field: `variables[${index}].defaultValue`,
          message: `Required variable ${variable.name} must have a default value`,
          severity: 'warning',
        });
      }
    });

    // Validate template inheritance
    if (template.metadata.baseTemplateId) {
      const base = this.templates.get(template.metadata.baseTemplateId);
      if (!base) {
        errors.push({
          field: 'metadata.baseTemplateId',
          message: `Base template ${template.metadata.baseTemplateId} not found`,
          severity: 'error',
        });
      }
    }

    return errors;
  }

  /**
   * Validate section
   */
  private validateSection(section: TemplateSection): ValidationError[] {
    const errors: ValidationError[] = [];

    if (!section.id) {
      errors.push({ field: 'id', message: 'Section ID is required', severity: 'error' });
    }

    if (!section.type) {
      errors.push({ field: 'type', message: 'Section type is required', severity: 'error' });
    }

    if (!section.content) {
      errors.push({ field: 'content', message: 'Section content is required', severity: 'error' });
    }

    if (typeof section.order !== 'number') {
      errors.push({ field: 'order', message: 'Section order is required', severity: 'error' });
    }

    return errors;
  }

  /**
   * Render template with data
   */
  async renderTemplate(template: ReportTemplate, data: ReportData): Promise<TemplateSection[]> {
    // Validate variables
    const validationErrors = this.validateVariables(template, data);
    if (validationErrors.length > 0) {
      throw new Error(`Variable validation failed: ${validationErrors.map(e => e.message).join(', ')}`);
    }

    // Render each section
    const renderedSections: TemplateSection[] = [];

    for (const section of template.sections) {
      // Check conditional rendering
      if (section.condition && !this.evaluateCondition(section.condition, data)) {
        continue;
      }

      // Handle repeating sections
      if (section.repeat) {
        const repeatedSections = await this.renderRepeatingSection(section, data);
        renderedSections.push(...repeatedSections);
      } else {
        const renderedSection = await this.renderSection(section, data);
        renderedSections.push(renderedSection);
      }
    }

    return renderedSections;
  }

  /**
   * Render a single section
   */
  private async renderSection(
    section: TemplateSection,
    data: ReportData
  ): Promise<TemplateSection> {
    const renderedSection: TemplateSection = { ...section };

    switch (section.content.type) {
      case 'text':
        renderedSection.content = this.renderTextContent(section.content, data);
        break;
      case 'chart':
        renderedSection.content = await this.renderChartContent(section.content, data);
        break;
      case 'table':
        renderedSection.content = await this.renderTableContent(section.content, data);
        break;
      case 'image':
        renderedSection.content = this.renderImageContent(section.content, data);
        break;
      case 'custom':
        renderedSection.content = await this.renderCustomContent(section.content, data);
        break;
    }

    return renderedSection;
  }

  /**
   * Render text content with variable substitution
   */
  private renderTextContent(content: SectionContent, data: ReportData): SectionContent {
    if (content.type !== 'text') {
      return content;
    }

    let text = content.text;
    const variables = data.variables || {};

    // Replace variable placeholders {{variableName}}
    text = text.replace(/\{\{(\w+)\}\}/g, (match, varName) => {
      const value = variables[varName];
      if (value === undefined) {
        return match;
      }
      return String(value);
    });

    return { ...content, text };
  }

  /**
   * Render chart content
   */
  private async renderChartContent(content: SectionContent, data: ReportData): Promise<SectionContent> {
    if (content.type !== 'chart') {
      return content;
    }

    const { dataSource } = content;
    let chartData = dataSource;

    if (dataSource.type === 'query') {
      // Execute query and get data
      const queryData = data.datasets[dataSource.source];
      if (queryData) {
        chartData = { ...dataSource, type: 'static', source: queryData as any };
      }
    }

    return { ...content, dataSource: chartData };
  }

  /**
   * Render table content
   */
  private async renderTableContent(content: SectionContent, data: ReportData): Promise<SectionContent> {
    if (content.type !== 'table') {
      return content;
    }

    const { dataSource } = content;
    let tableData = dataSource;

    if (dataSource.type === 'query') {
      const queryData = data.datasets[dataSource.source];
      if (queryData) {
        tableData = { ...dataSource, type: 'static', source: queryData as any };
      }
    }

    return { ...content, dataSource: tableData };
  }

  /**
   * Render image content
   */
  private renderImageContent(content: SectionContent, data: ReportData): SectionContent {
    if (content.type !== 'image') {
      return content;
    }

    let src = content.src;
    const variables = data.variables || {};

    // Replace variables in image source
    src = src.replace(/\{\{(\w+)\}\}/g, (match, varName) => {
      const value = variables[varName];
      if (value === undefined) {
        return match;
      }
      return String(value);
    });

    return { ...content, src };
  }

  /**
   * Render custom content
   */
  private async renderCustomContent(content: SectionContent, data: ReportData): Promise<SectionContent> {
    if (content.type !== 'custom') {
      return content;
    }

    // Custom rendering would be implemented by external renderers
    return content;
  }

  /**
   * Render repeating sections
   */
  private async renderRepeatingSection(
    section: TemplateSection,
    data: ReportData
  ): Promise<TemplateSection[]> {
    const repeatVar = section.repeat?.variable;
    if (!repeatVar) {
      return [section];
    }

    const items = data.variables[repeatVar] as unknown[];
    if (!Array.isArray(items)) {
      return [section];
    }

    const maxItems = section.repeat?.maxItems || items.length;
    const limitedItems = items.slice(0, maxItems);

    const sections: TemplateSection[] = [];

    for (let i = 0; i < limitedItems.length; i++) {
      const itemData = {
        ...data,
        variables: {
          ...data.variables,
          item: limitedItems[i],
          index: i,
        },
      };

      const renderedSection = await this.renderSection(section, itemData);
      sections.push(renderedSection);
    }

    return sections;
  }

  /**
   * Validate variables against template
   */
  private validateVariables(template: ReportTemplate, data: ReportData): ValidationError[] {
    const errors: ValidationError[] = [];
    const variables = data.variables || {};

    for (const variable of template.variables) {
      const value = variables[variable.name];

      // Check required variables
      if (variable.required && value === undefined) {
        errors.push({
          field: `variables.${variable.name}`,
          message: `Required variable ${variable.name} is missing`,
          severity: 'error',
        });
        continue;
      }

      if (value === undefined) {
        continue;
      }

      // Type validation
      if (!this.validateType(value, variable.type)) {
        errors.push({
          field: `variables.${variable.name}`,
          message: `Variable ${variable.name} should be of type ${variable.type}`,
          severity: 'error',
        });
        continue;
      }

      // Custom validation
      if (variable.validation) {
        const validationError = this.validateVariableValue(value, variable);
        if (validationError) {
          errors.push({
            field: `variables.${variable.name}`,
            message: validationError,
            severity: 'error',
          });
        }
      }
    }

    return errors;
  }

  /**
   * Validate variable type
   */
  private validateType(value: unknown, expectedType: string): boolean {
    switch (expectedType) {
      case 'string':
        return typeof value === 'string';
      case 'number':
        return typeof value === 'number';
      case 'boolean':
        return typeof value === 'boolean';
      case 'array':
        return Array.isArray(value);
      case 'object':
        return typeof value === 'object' && value !== null && !Array.isArray(value);
      case 'date':
        return value instanceof Date || !isNaN(Date.parse(String(value)));
      default:
        return true;
    }
  }

  /**
   * Validate variable value against validation rules
   */
  private validateVariableValue(value: unknown, variable: TemplateVariable): string | null {
    const validation = variable.validation;
    if (!validation) {
      return null;
    }

    if (typeof value === 'number') {
      if (validation.min !== undefined && value < validation.min) {
        return `Value must be at least ${validation.min}`;
      }
      if (validation.max !== undefined && value > validation.max) {
        return `Value must be at most ${validation.max}`;
      }
    }

    if (typeof value === 'string' && validation.pattern) {
      const regex = new RegExp(validation.pattern);
      if (!regex.test(value)) {
        return `Value does not match required pattern`;
      }
    }

    if (validation.enum && !validation.enum.includes(value)) {
      return `Value must be one of: ${validation.enum.join(', ')}`;
    }

    return null;
  }

  /**
   * Evaluate conditional expression
   */
  private evaluateCondition(condition: string, data: ReportData): boolean {
    try {
      // Simple variable check: {{variableName}}
      const match = condition.match(/\{\{(\w+)\}\}/);
      if (match) {
        const varName = match[1];
        const value = data.variables[varName];
        return value !== undefined && value !== null && value !== false;
      }

      // More complex conditions would require a proper expression parser
      // For now, return true for unknown conditions
      return true;
    } catch {
      return true;
    }
  }

  /**
   * Initialize default validators
   */
  private initializeDefaultValidators(): void {
    // Email validator
    this.validators.set('email', (value: unknown) => {
      if (typeof value !== 'string') return false;
      return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
    });

    // URL validator
    this.validators.set('url', (value: unknown) => {
      if (typeof value !== 'string') return false;
      try {
        new URL(value);
        return true;
      } catch {
        return false;
      }
    });
  }

  /**
   * Generate unique ID
   */
  private generateId(): string {
    return `tpl_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }
}

/**
 * Template editor for creating and modifying templates
 */
export class TemplateEditor {
  private engine: TemplateEngine;
  private state: Map<string, TemplateEditorState>;

  constructor(engine?: TemplateEngine) {
    this.engine = engine || new TemplateEngine();
    this.state = new Map();
  }

  /**
   * Start editing a template
   */
  async startEditing(templateId: string): Promise<TemplateEditorState> {
    const template = await this.engine.getTemplate(templateId);
    if (!template) {
      throw new Error(`Template ${templateId} not found`);
    }

    const clonedTemplate = this.cloneTemplate(template);

    const editorState: TemplateEditorState = {
      template: clonedTemplate,
      unsavedChanges: false,
      validationErrors: [],
      previewMode: false,
    };

    this.state.set(templateId, editorState);
    return editorState;
  }

  /**
   * Get editor state
   */
  getEditorState(templateId: string): TemplateEditorState | undefined {
    return this.state.get(templateId);
  }

  /**
   * Update template section
   */
  async updateSection(
    templateId: string,
    sectionId: string,
    updates: Partial<TemplateSection>
  ): Promise<TemplateEditorState> {
    const editorState = this.state.get(templateId);
    if (!editorState) {
      throw new Error(`No active editing session for template ${templateId}`);
    }

    const sectionIndex = editorState.template.sections.findIndex(s => s.id === sectionId);
    if (sectionIndex === -1) {
      throw new Error(`Section ${sectionId} not found`);
    }

    editorState.template.sections[sectionIndex] = {
      ...editorState.template.sections[sectionIndex],
      ...updates,
    };

    editorState.unsavedChanges = true;
    editorState.validationErrors = this.engine.validateTemplate(editorState.template);

    this.state.set(templateId, editorState);
    return editorState;
  }

  /**
   * Add new section
   */
  async addSection(
    templateId: string,
    section: Omit<TemplateSection, 'order'>
  ): Promise<TemplateEditorState> {
    const editorState = this.state.get(templateId);
    if (!editorState) {
      throw new Error(`No active editing session for template ${templateId}`);
    }

    const maxOrder = Math.max(...editorState.template.sections.map(s => s.order), -1);
    const newSection: TemplateSection = {
      ...section,
      order: maxOrder + 1,
    };

    editorState.template.sections.push(newSection);
    editorState.unsavedChanges = true;
    editorState.validationErrors = this.engine.validateTemplate(editorState.template);

    this.state.set(templateId, editorState);
    return editorState;
  }

  /**
   * Remove section
   */
  async removeSection(templateId: string, sectionId: string): Promise<TemplateEditorState> {
    const editorState = this.state.get(templateId);
    if (!editorState) {
      throw new Error(`No active editing session for template ${templateId}`);
    }

    editorState.template.sections = editorState.template.sections.filter(
      s => s.id !== sectionId
    );

    editorState.unsavedChanges = true;
    editorState.validationErrors = this.engine.validateTemplate(editorState.template);

    this.state.set(templateId, editorState);
    return editorState;
  }

  /**
   * Reorder sections
   */
  async reorderSections(
    templateId: string,
    sectionIds: string[]
  ): Promise<TemplateEditorState> {
    const editorState = this.state.get(templateId);
    if (!editorState) {
      throw new Error(`No active editing session for template ${templateId}`);
    }

    const sectionMap = new Map(
      editorState.template.sections.map(s => [s.id, s])
    );

    const reorderedSections: TemplateSection[] = [];
    sectionIds.forEach((id, index) => {
      const section = sectionMap.get(id);
      if (section) {
        reorderedSections.push({ ...section, order: index });
      }
    });

    editorState.template.sections = reorderedSections;
    editorState.unsavedChanges = true;

    this.state.set(templateId, editorState);
    return editorState;
  }

  /**
   * Save template
   */
  async saveTemplate(templateId: string): Promise<ReportTemplate> {
    const editorState = this.state.get(templateId);
    if (!editorState) {
      throw new Error(`No active editing session for template ${templateId}`);
    }

    const validationErrors = this.engine.validateTemplate(editorState.template);
    if (validationErrors.some(e => e.severity === 'error')) {
      throw new Error(
        `Cannot save template with validation errors: ${validationErrors.map(e => e.message).join(', ')}`
      );
    }

    const updated = await this.engine.updateTemplate(
      templateId,
      editorState.template
    );

    const newState: TemplateEditorState = {
      ...editorState,
      template: updated,
      unsavedChanges: false,
      validationErrors: [],
    };

    this.state.set(templateId, newState);
    return updated;
  }

  /**
   * Discard changes
   */
  async discardChanges(templateId: string): Promise<TemplateEditorState> {
    const template = await this.engine.getTemplate(templateId);
    if (!template) {
      throw new Error(`Template ${templateId} not found`);
    }

    const clonedTemplate = this.cloneTemplate(template);

    const editorState: TemplateEditorState = {
      template: clonedTemplate,
      unsavedChanges: false,
      validationErrors: [],
      previewMode: false,
    };

    this.state.set(templateId, editorState);
    return editorState;
  }

  /**
   * Clone template helper
   */
  private cloneTemplate(template: ReportTemplate): ReportTemplate {
    return {
      ...template,
      sections: template.sections.map(section => ({
        ...section,
        content: JSON.parse(JSON.stringify(section.content)),
        styles: section.styles ? JSON.parse(JSON.stringify(section.styles)) : undefined,
      })),
      variables: template.variables.map(v => ({ ...v })),
      metadata: { ...template.metadata },
      styles: template.styles ? JSON.parse(JSON.stringify(template.styles)) : {},
    };
  }

  /**
   * Toggle preview mode
   */
  togglePreview(templateId: string, previewMode: boolean): TemplateEditorState | undefined {
    const editorState = this.state.get(templateId);
    if (!editorState) {
      return undefined;
    }

    editorState.previewMode = previewMode;
    this.state.set(templateId, editorState);
    return editorState;
  }

  /**
   * End editing session
   */
  endEditing(templateId: string): void {
    this.state.delete(templateId);
  }
}
