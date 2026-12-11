/**
 * Unit tests for Analytics Reporting System
 */

import { describe, it, expect, beforeEach, afterEach } from '@jest/globals';
import { TemplateEngine, TemplateEditor } from '../../../../src/platform/services/analytics/reporting/template_engine.js';
import { ReportGenerator, ReportUtils } from '../../../../src/platform/services/analytics/reporting/report_generator.js';
import { ReportScheduler } from '../../../../src/platform/services/analytics/reporting/scheduler.js';
import { ReportManager } from '../../../../src/platform/services/analytics/reporting/manager.js';
import type {
  ReportTemplate,
  ReportData,
  ReportFormat,
  TemplateSection,
} from '../../../../src/platform/services/analytics/reporting/types.js';

describe('Analytics Reporting System', () => {
  describe('Template Engine', () => {
    let templateEngine: TemplateEngine;

    beforeEach(() => {
      templateEngine = new TemplateEngine();
    });

    describe('Template Creation', () => {
      it('should create a new template', async () => {
        const template = await templateEngine.createTemplate({
          name: 'Test Template',
          layout: 'single-column',
          sections: [
            {
              id: 'header',
              type: 'header',
              content: { type: 'text', text: 'Welcome', format: 'plain' },
              order: 0,
            },
          ],
          variables: [],
          styles: {},
          metadata: { author: 'Test User' },
        });

        expect(template).toBeDefined();
        expect(template.id).toBeDefined();
        expect(template.name).toBe('Test Template');
        expect(template.version).toBe(1);
      });

      it('should get template by ID', async () => {
        const created = await templateEngine.createTemplate({
          name: 'Test Template',
          layout: 'single-column',
          sections: [
            {
              id: 'section1',
              type: 'text',
              content: { type: 'text', text: 'Test', format: 'plain' },
              order: 0,
            },
          ],
          variables: [],
          styles: {},
          metadata: {},
        });

        const retrieved = await templateEngine.getTemplate(created.id);
        expect(retrieved).toEqual(created);
      });

      it('should update template', async () => {
        const created = await templateEngine.createTemplate({
          name: 'Original Name',
          layout: 'single-column',
          sections: [
            {
              id: 'section1',
              type: 'text',
              content: { type: 'text', text: 'Test', format: 'plain' },
              order: 0,
            },
          ],
          variables: [],
          styles: {},
          metadata: {},
        });

        const updated = await templateEngine.updateTemplate(created.id, {
          name: 'Updated Name',
        });

        expect(updated.name).toBe('Updated Name');
        expect(updated.version).toBe(2);
      });

      it('should delete template', async () => {
        const created = await templateEngine.createTemplate({
          name: 'Test Template',
          layout: 'single-column',
          sections: [
            {
              id: 'section1',
              type: 'text',
              content: { type: 'text', text: 'Test', format: 'plain' },
              order: 0,
            },
          ],
          variables: [],
          styles: {},
          metadata: {},
        });

        const deleted = await templateEngine.deleteTemplate(created.id);
        expect(deleted).toBe(true);

        const retrieved = await templateEngine.getTemplate(created.id);
        expect(retrieved).toBeNull();
      });

      it('should list all templates', async () => {
        await templateEngine.createTemplate({
          name: 'Template 1',
          layout: 'single-column',
          sections: [
            {
              id: 'section1',
              type: 'text',
              content: { type: 'text', text: 'Test', format: 'plain' },
              order: 0,
            },
          ],
          variables: [],
          styles: {},
          metadata: {},
        });

        await templateEngine.createTemplate({
          name: 'Template 2',
          layout: 'two-column',
          sections: [
            {
              id: 'section1',
              type: 'text',
              content: { type: 'text', text: 'Test', format: 'plain' },
              order: 0,
            },
          ],
          variables: [],
          styles: {},
          metadata: {},
        });

        const templates = await templateEngine.listTemplates();
        expect(templates).toHaveLength(2);
      });
    });

    describe('Template Validation', () => {
      it('should validate a correct template', async () => {
        const template = {
          name: 'Valid Template',
          layout: 'single-column' as const,
          sections: [
            {
              id: 'section1',
              type: 'text' as const,
              content: { type: 'text', text: 'Test', format: 'plain' },
              order: 0,
            },
          ],
          variables: [],
          styles: {},
          metadata: {},
        };

        const errors = templateEngine.validateTemplate(template);
        expect(errors).toHaveLength(0);
      });

      it('should detect missing name', () => {
        const template = {
          name: '',
          layout: 'single-column' as const,
          sections: [],
          variables: [],
          styles: {},
          metadata: {},
        };

        const errors = templateEngine.validateTemplate(template);
        expect(errors.some(e => e.field === 'name')).toBe(true);
      });

      it('should detect duplicate variables', () => {
        const template = {
          name: 'Test',
          layout: 'single-column' as const,
          sections: [],
          variables: [
            { name: 'var1', type: 'string' as const, required: true },
            { name: 'var1', type: 'number' as const, required: false },
          ],
          styles: {},
          metadata: {},
        };

        const errors = templateEngine.validateTemplate(template);
        expect(errors.some(e => e.field.includes('variables'))).toBe(true);
      });
    });

    describe('Template Rendering', () => {
      it('should render template with variables', async () => {
        const template = await templateEngine.createTemplate({
          name: 'Test Template',
          layout: 'single-column',
          sections: [
            {
              id: 'section1',
              type: 'text',
              content: { type: 'text', text: 'Hello {{name}}!', format: 'plain' },
              order: 0,
            },
          ],
          variables: [
            { name: 'name', type: 'string', required: true, defaultValue: 'World' },
          ],
          styles: {},
          metadata: {},
        });

        const data: ReportData = {
          variables: { name: 'John' },
          datasets: {},
        };

        const rendered = await templateEngine.renderTemplate(template, data);
        expect(rendered).toHaveLength(1);
        expect(rendered[0].content.text).toBe('Hello John!');
      });

      it('should render repeating sections', async () => {
        const template = await templateEngine.createTemplate({
          name: 'Test Template',
          layout: 'single-column',
          sections: [
            {
              id: 'section1',
              type: 'text',
              content: { type: 'text', text: 'Item: {{item}}', format: 'plain' },
              order: 0,
              repeat: { variable: 'items' },
            },
          ],
          variables: [],
          styles: {},
          metadata: {},
        });

        const data: ReportData = {
          variables: {
            items: ['Apple', 'Banana', 'Cherry'],
          },
          datasets: {},
        };

        const rendered = await templateEngine.renderTemplate(template, data);
        expect(rendered).toHaveLength(3);
      });

      it('should handle conditional sections', async () => {
        const template = await templateEngine.createTemplate({
          name: 'Test Template',
          layout: 'single-column',
          sections: [
            {
              id: 'section1',
              type: 'text',
              content: { type: 'text', text: 'Show this', format: 'plain' },
              order: 0,
              condition: '{{show}}',
            },
          ],
          variables: [],
          styles: {},
          metadata: {},
        });

        const data1: ReportData = {
          variables: { show: true },
          datasets: {},
        };

        const rendered1 = await templateEngine.renderTemplate(template, data1);
        expect(rendered1).toHaveLength(1);

        const data2: ReportData = {
          variables: { show: false },
          datasets: {},
        };

        const rendered2 = await templateEngine.renderTemplate(template, data2);
        expect(rendered2).toHaveLength(0);
      });
    });

    describe('Template Inheritance', () => {
      it('should create template from base', async () => {
        const base = await templateEngine.createTemplate({
          name: 'Base Template',
          layout: 'single-column',
          sections: [
            {
              id: 'header',
              type: 'header',
              content: { type: 'text', text: 'Base Header', format: 'plain' },
              order: 0,
            },
          ],
          variables: [
            { name: 'title', type: 'string', required: true, defaultValue: 'Default' },
          ],
          styles: { colors: { primary: '#007bff' } },
          metadata: {},
        });

        const derived = await templateEngine.createFromBase(base.id, {
          name: 'Derived Template',
          layout: 'two-column',
          sections: [
            {
              id: 'content',
              type: 'text',
              content: { type: 'text', text: 'Derived Content', format: 'plain' },
              order: 0,
            },
          ],
          styles: {},
          metadata: {},
        });

        expect(derived.metadata.baseTemplateId).toBe(base.id);
        expect(derived.variables).toHaveLength(1);
        expect(derived.variables[0].name).toBe('title');
      });
    });
  });

  describe('Template Editor', () => {
    let templateEngine: TemplateEngine;
    let editor: TemplateEditor;
    let template: ReportTemplate;

    beforeEach(async () => {
      templateEngine = new TemplateEngine();
      editor = new TemplateEditor(templateEngine);

      template = await templateEngine.createTemplate({
        name: 'Editable Template',
        layout: 'single-column',
        sections: [
          {
            id: 'section1',
            type: 'text',
            content: { type: 'text', text: 'Original', format: 'plain' },
            order: 0,
          },
        ],
        variables: [],
        styles: {},
        metadata: {},
      });
    });

    it('should start editing session', async () => {
      const state = await editor.startEditing(template.id);
      expect(state).toBeDefined();
      expect(state.template.id).toBe(template.id);
      expect(state.unsavedChanges).toBe(false);
    });

    it('should update section', async () => {
      await editor.startEditing(template.id);

      const state = await editor.updateSection(template.id, 'section1', {
        content: { type: 'text', text: 'Updated', format: 'plain' },
      });

      expect(state.unsavedChanges).toBe(true);
      expect(state.template.sections[0].content.text).toBe('Updated');
    });

    it('should add section', async () => {
      await editor.startEditing(template.id);

      const state = await editor.addSection(template.id, {
        id: 'section2',
        type: 'text',
        content: { type: 'text', text: 'New Section', format: 'plain' },
      });

      expect(state.template.sections).toHaveLength(2);
      expect(state.unsavedChanges).toBe(true);
    });

    it('should remove section', async () => {
      await editor.startEditing(template.id);

      const state = await editor.removeSection(template.id, 'section1');

      expect(state.template.sections).toHaveLength(0);
      expect(state.unsavedChanges).toBe(true);
    });

    it('should reorder sections', async () => {
      const reorderTemplate = await templateEngine.createTemplate({
        name: 'Test',
        layout: 'single-column',
        sections: [
          { id: 's1', type: 'text', content: { type: 'text', text: '1', format: 'plain' }, order: 0 },
          { id: 's2', type: 'text', content: { type: 'text', text: '2', format: 'plain' }, order: 1 },
        ],
        variables: [],
        styles: {},
        metadata: {},
      });

      const state = await editor.startEditing(reorderTemplate.id);
      await editor.reorderSections(reorderTemplate.id, ['s2', 's1']);

      expect(state.template.sections[0].id).toBe('s2');
    });

    it('should save changes', async () => {
      await editor.startEditing(template.id);
      await editor.updateSection(template.id, 'section1', {
        content: { type: 'text', text: 'Updated', format: 'plain' },
      });

      const updated = await editor.saveTemplate(template.id);

      expect(updated.sections[0].content.text).toBe('Updated');
    });

    it('should discard changes', async () => {
      await editor.startEditing(template.id);
      await editor.updateSection(template.id, 'section1', {
        content: { type: 'text', text: 'Changed', format: 'plain' },
      });

      const state = await editor.discardChanges(template.id);

      expect(state.template.sections[0].content.text).toBe('Original');
      expect(state.unsavedChanges).toBe(false);
    });
  });

  describe('Report Generator', () => {
    let generator: ReportGenerator;
    let template: ReportTemplate;

    beforeEach(async () => {
      const templateEngine = new TemplateEngine();
      generator = new ReportGenerator(templateEngine);

      template = await templateEngine.createTemplate({
        name: 'Test Report Template',
        layout: 'single-column',
        sections: [
          {
            id: 'title',
            type: 'header',
            content: { type: 'text', text: '{{title}}', format: 'plain' },
            order: 0,
          },
          {
            id: 'summary',
            type: 'text',
            content: { type: 'text', text: '{{summary}}', format: 'plain' },
            order: 1,
          },
        ],
        variables: [
          { name: 'title', type: 'string', required: true, defaultValue: 'Report' },
          { name: 'summary', type: 'string', required: true, defaultValue: 'Summary' },
        ],
        styles: {},
        metadata: { author: 'Test Author' },
      });
    });

    it('should generate HTML report', async () => {
      const data: ReportData = {
        variables: {
          title: 'Monthly Sales Report',
          summary: 'Sales increased by 20%',
        },
        datasets: {},
        metadata: {
          title: 'Monthly Sales Report',
          author: 'John Doe',
          date: new Date(),
          description: 'Monthly sales performance',
        },
      };

      const report = await generator.generate({
        template,
        format: 'html',
        data,
      });

      expect(report.status).toBe('completed');
      expect(report.format).toBe('html');
      expect(report.size).toBeGreaterThan(0);
      expect(typeof report.content).toBe('string');
    });

    it('should generate PDF report', async () => {
      const data: ReportData = {
        variables: { title: 'Test', summary: 'Test summary' },
        datasets: {},
      };

      const report = await generator.generate({
        template,
        format: 'pdf',
        data,
      });

      expect(report.status).toBe('completed');
      expect(report.format).toBe('pdf');
      expect(Buffer.isBuffer(report.content)).toBe(true);
    });

    it('should generate multiple formats', async () => {
      const data: ReportData = {
        variables: { title: 'Test', summary: 'Test summary' },
        datasets: {},
      };

      const reports = await generator.generateMultiple(
        {
          template,
          format: 'html',
          data,
        },
        ['html', 'pdf', 'docx', 'xlsx']
      );

      expect(reports).toHaveLength(4);
      expect(reports.every(r => r.status === 'completed')).toBe(true);
    });

    it('should validate generation options', async () => {
      const validation = await generator.validateGeneration({
        templateId: 'non-existent',
        format: 'html',
        data: { variables: {}, datasets: {} },
      });

      expect(validation.valid).toBe(false);
      expect(validation.errors.length).toBeGreaterThan(0);
    });

    it('should track statistics', async () => {
      const data: ReportData = {
        variables: { title: 'Test', summary: 'Test summary' },
        datasets: {},
      };

      await generator.generate({ template, format: 'html', data });
      await generator.generate({ template, format: 'pdf', data });

      const stats = generator.getStats();
      expect(stats.totalReports).toBe(2);
      expect(stats.successfulReports).toBe(2);
      expect(stats.reportsByFormat.html).toBe(1);
      expect(stats.reportsByFormat.pdf).toBe(1);
    });
  });

  describe('Report Scheduler', () => {
    let scheduler: ReportScheduler;
    let templateEngine: TemplateEngine;
    let template: ReportTemplate;

    beforeEach(async () => {
      templateEngine = new TemplateEngine();
      scheduler = new ReportScheduler(undefined, templateEngine);

      template = await templateEngine.createTemplate({
        name: 'Scheduled Report Template',
        layout: 'single-column',
        sections: [
          {
            id: 'content',
            type: 'text',
            content: { type: 'text', text: 'Scheduled Content', format: 'plain' },
            order: 0,
          },
        ],
        variables: [],
        styles: {},
        metadata: {},
      });
    });

    afterEach(async () => {
      await scheduler.stopAll();
    });

    it('should create schedule', async () => {
      const schedule = await scheduler.createSchedule({
        name: 'Daily Report',
        templateId: template.id,
        scheduleType: 'daily',
        scheduleConfig: {
          type: 'daily',
          time: '09:00',
        },
        dataConfig: {
          variables: {},
        },
        outputConfig: {
          formats: ['html'],
          destinations: [],
        },
        enabled: false, // Don't auto-start
      });

      expect(schedule).toBeDefined();
      expect(schedule.id).toBeDefined();
      expect(schedule.name).toBe('Daily Report');
      expect(schedule.enabled).toBe(false);
    });

    it('should get schedule', async () => {
      const created = await scheduler.createSchedule({
        name: 'Test Schedule',
        templateId: template.id,
        scheduleType: 'once',
        scheduleConfig: { type: 'once' },
        dataConfig: { variables: {} },
        outputConfig: { formats: ['html'], destinations: [] },
        enabled: false,
      });

      const retrieved = await scheduler.getSchedule(created.id);
      expect(retrieved).toEqual(created);
    });

    it('should list schedules', async () => {
      await scheduler.createSchedule({
        name: 'Schedule 1',
        templateId: template.id,
        scheduleType: 'daily',
        scheduleConfig: { type: 'daily', time: '09:00' },
        dataConfig: { variables: {} },
        outputConfig: { formats: ['html'], destinations: [] },
        enabled: false,
      });

      await scheduler.createSchedule({
        name: 'Schedule 2',
        templateId: template.id,
        scheduleType: 'weekly',
        scheduleConfig: { type: 'weekly', dayOfWeek: 1, time: '10:00' },
        dataConfig: { variables: {} },
        outputConfig: { formats: ['html'], destinations: [] },
        enabled: false,
      });

      const schedules = await scheduler.listSchedules();
      expect(schedules).toHaveLength(2);
    });

    it('should update schedule', async () => {
      const created = await scheduler.createSchedule({
        name: 'Original Name',
        templateId: template.id,
        scheduleType: 'daily',
        scheduleConfig: { type: 'daily', time: '09:00' },
        dataConfig: { variables: {} },
        outputConfig: { formats: ['html'], destinations: [] },
        enabled: false,
      });

      const updated = await scheduler.updateSchedule(created.id, {
        name: 'Updated Name',
      });

      expect(updated.name).toBe('Updated Name');
    });

    it('should delete schedule', async () => {
      const created = await scheduler.createSchedule({
        name: 'Test Schedule',
        templateId: template.id,
        scheduleType: 'once',
        scheduleConfig: { type: 'once' },
        dataConfig: { variables: {} },
        outputConfig: { formats: ['html'], destinations: [] },
        enabled: false,
      });

      const deleted = await scheduler.deleteSchedule(created.id);
      expect(deleted).toBe(true);

      const retrieved = await scheduler.getSchedule(created.id);
      expect(retrieved).toBeNull();
    });

    it('should subscribe to schedule', async () => {
      const schedule = await scheduler.createSchedule({
        name: 'Test Schedule',
        templateId: template.id,
        scheduleType: 'daily',
        scheduleConfig: { type: 'daily', time: '09:00' },
        dataConfig: { variables: {} },
        outputConfig: { formats: ['html'], destinations: [] },
        enabled: false,
      });

      const subscription = await scheduler.subscribe(schedule.id, 'user123', {
        formats: ['pdf', 'html'],
      });

      expect(subscription).toBeDefined();
      expect(subscription.userId).toBe('user123');
      expect(subscription.enabled).toBe(true);
    });

    it('should unsubscribe', async () => {
      const schedule = await scheduler.createSchedule({
        name: 'Test Schedule',
        templateId: template.id,
        scheduleType: 'daily',
        scheduleConfig: { type: 'daily', time: '09:00' },
        dataConfig: { variables: {} },
        outputConfig: { formats: ['html'], destinations: [] },
        enabled: false,
      });

      const subscription = await scheduler.subscribe(schedule.id, 'user123');
      const unsubscribed = await scheduler.unsubscribe(subscription.id);

      expect(unsubscribed).toBe(true);
    });

    it('should get scheduler stats', async () => {
      await scheduler.createSchedule({
        name: 'Schedule 1',
        templateId: template.id,
        scheduleType: 'daily',
        scheduleConfig: { type: 'daily', time: '09:00' },
        dataConfig: { variables: {} },
        outputConfig: { formats: ['html'], destinations: [] },
        enabled: true,
      });

      const stats = await scheduler.getStats();
      expect(stats.totalSchedules).toBe(1);
      expect(stats.activeSchedules).toBe(1);
    });
  });

  describe('Report Manager', () => {
    let manager: ReportManager;

    beforeEach(() => {
      manager = new ReportManager('./test-reports');
    });

    it('should save report to library', async () => {
      const report = {
        id: 'report1',
        templateId: 'template1',
        format: 'html' as ReportFormat,
        status: 'completed' as const,
        content: '<html>Report</html>',
        metadata: {},
        createdAt: new Date(),
        size: 100,
      };

      const libraryItem = await manager.saveReport(report, {
        name: 'Test Report',
        description: 'Test Description',
        createdBy: 'user123',
        tags: ['test', 'sample'],
        isPublic: true,
      });

      expect(libraryItem).toBeDefined();
      expect(libraryItem.name).toBe('Test Report');
      expect(libraryItem.format).toBe('html');
      expect(libraryItem.tags).toEqual(['test', 'sample']);
    });

    it('should get report from library', async () => {
      const report = {
        id: 'report1',
        templateId: 'template1',
        format: 'pdf' as ReportFormat,
        status: 'completed' as const,
        content: Buffer.from('PDF Content'),
        metadata: {},
        createdAt: new Date(),
        size: 12,
      };

      const saved = await manager.saveReport(report, {
        name: 'PDF Report',
        createdBy: 'user123',
      });

      const retrieved = await manager.getReport(saved.id);
      expect(retrieved).toEqual(saved);
    });

    it('should search reports', async () => {
      const report1 = {
        id: 'report1',
        templateId: 'template1',
        format: 'html' as ReportFormat,
        status: 'completed' as const,
        content: 'Content',
        metadata: {},
        createdAt: new Date(),
        size: 100,
      };

      const report2 = {
        id: 'report2',
        templateId: 'template2',
        format: 'pdf' as ReportFormat,
        status: 'completed' as const,
        content: 'Content',
        metadata: {},
        createdAt: new Date(),
        size: 200,
      };

      await manager.saveReport(report1, {
        name: 'Sales Report',
        createdBy: 'user1',
        tags: ['sales'],
      });

      await manager.saveReport(report2, {
        name: 'Marketing Report',
        createdBy: 'user2',
        tags: ['marketing'],
      });

      const results = await manager.searchReports({
        query: 'sales',
      });

      expect(results.items).toHaveLength(1);
      expect(results.items[0].name).toBe('Sales Report');
    });

    it('should get version history', async () => {
      const report1 = {
        id: 'report1',
        templateId: 'template1',
        format: 'html' as ReportFormat,
        status: 'completed' as const,
        content: 'Content',
        metadata: {},
        createdAt: new Date(),
        size: 100,
      };

      const report2 = {
        id: 'report2',
        templateId: 'template1',
        format: 'html' as ReportFormat,
        status: 'completed' as const,
        content: 'Updated Content',
        metadata: {},
        createdAt: new Date(),
        size: 120,
      };

      const v1 = await manager.saveReport(report1, {
        name: 'Report v1',
        createdBy: 'user1',
      });

      const v2 = await manager.createVersion(v1.id, report2, {
        name: 'Report v2',
        createdBy: 'user1',
      });

      expect(v2.version).toBe(2);
      expect(v2.parentVersion).toBe(v1.id);
    });

    it('should increment download count', async () => {
      const report = {
        id: 'report1',
        templateId: 'template1',
        format: 'html' as ReportFormat,
        status: 'completed' as const,
        content: 'Content',
        metadata: {},
        createdAt: new Date(),
        size: 100,
      };

      const saved = await manager.saveReport(report, {
        name: 'Popular Report',
        createdBy: 'user1',
      });

      await manager.incrementDownloadCount(saved.id);
      await manager.incrementDownloadCount(saved.id);

      const retrieved = await manager.getReport(saved.id);
      expect(retrieved?.downloadCount).toBe(2);
    });

    it('should get popular reports', async () => {
      const report1 = {
        id: 'report1',
        templateId: 'template1',
        format: 'html' as ReportFormat,
        status: 'completed' as const,
        content: 'Content',
        metadata: {},
        createdAt: new Date(),
        size: 100,
      };

      const report2 = {
        id: 'report2',
        templateId: 'template2',
        format: 'pdf' as ReportFormat,
        status: 'completed' as const,
        content: 'Content',
        metadata: {},
        createdAt: new Date(),
        size: 200,
      };

      const saved1 = await manager.saveReport(report1, {
        name: 'Report 1',
        createdBy: 'user1',
      });

      const saved2 = await manager.saveReport(report2, {
        name: 'Report 2',
        createdBy: 'user1',
      });

      await manager.incrementDownloadCount(saved2.id);
      await manager.incrementDownloadCount(saved2.id);
      await manager.incrementDownloadCount(saved2.id);
      await manager.incrementDownloadCount(saved1.id);

      const popular = await manager.getPopularReports(2);
      expect(popular[0].id).toBe(saved2.id);
      expect(popular[1].id).toBe(saved1.id);
    });

    it('should get manager statistics', async () => {
      const report1 = {
        id: 'report1',
        templateId: 'template1',
        format: 'html' as ReportFormat,
        status: 'completed' as const,
        content: 'Content',
        metadata: {},
        createdAt: new Date(),
        size: 100,
      };

      const report2 = {
        id: 'report2',
        templateId: 'template2',
        format: 'pdf' as ReportFormat,
        status: 'completed' as const,
        content: 'Content',
        metadata: {},
        createdAt: new Date(),
        size: 200,
      };

      await manager.saveReport(report1, {
        name: 'Report 1',
        createdBy: 'user1',
        isPublic: true,
      });

      await manager.saveReport(report2, {
        name: 'Report 2',
        createdBy: 'user2',
        isPublic: false,
      });

      const stats = await manager.getStats();
      expect(stats.totalReports).toBe(2);
      expect(stats.publicReports).toBe(1);
      expect(stats.privateReports).toBe(1);
      expect(stats.reportsByFormat.html).toBe(1);
      expect(stats.reportsByFormat.pdf).toBe(1);
    });
  });

  describe('Report Utils', () => {
    describe('Size Estimation', () => {
      it('should estimate report size', () => {
        const sections: TemplateSection[] = [
          {
            id: 's1',
            type: 'text',
            content: { type: 'text', text: 'Short text', format: 'plain' },
            order: 0,
          },
          {
            id: 's2',
            type: 'chart',
            content: {
              type: 'chart',
              chartType: 'line',
              dataSource: { type: 'static', source: {} },
              options: {},
            },
            order: 1,
          },
        ];

        const htmlSize = ReportUtils.estimateSize(sections, 'html');
        const pdfSize = ReportUtils.estimateSize(sections, 'pdf');

        expect(htmlSize).toBeGreaterThan(0);
        expect(pdfSize).toBeGreaterThan(htmlSize);
      });
    });

    describe('Format Compatibility', () => {
      it('should validate format compatibility', () => {
        const result1 = ReportUtils.validateFormatCompatibility('pdf', [
          'charts',
          'tables',
          'images',
        ]);

        expect(result1.compatible).toBe(true);

        const result2 = ReportUtils.validateFormatCompatibility('xlsx', [
          'interactive',
        ]);

        expect(result2.compatible).toBe(false);
        expect(result2.issues.length).toBeGreaterThan(0);
      });
    });

    describe('Format Recommendation', () => {
      it('should recommend HTML for simple reports', () => {
        const sections: TemplateSection[] = [
          {
            id: 's1',
            type: 'text',
            content: { type: 'text', text: 'Text only', format: 'plain' },
            order: 0,
          },
          {
            id: 's2',
            type: 'image',
            content: { type: 'image', src: 'image.png' },
            order: 1,
          },
        ];

        const format = ReportUtils.getRecommendedFormat(sections);
        expect(format).toBe('html');
      });

      it('should recommend PDF for complex reports', () => {
        const sections: TemplateSection[] = [
          {
            id: 's1',
            type: 'chart',
            content: {
              type: 'chart',
              chartType: 'bar',
              dataSource: { type: 'static', source: {} },
              options: {},
            },
            order: 0,
          },
          {
            id: 's2',
            type: 'table',
            content: {
              type: 'table',
              dataSource: { type: 'static', source: [] },
              columns: [],
            },
            order: 1,
          },
          {
            id: 's3',
            type: 'image',
            content: { type: 'image', src: 'image.png' },
            order: 2,
          },
        ];

        const format = ReportUtils.getRecommendedFormat(sections);
        expect(format).toBe('pdf');
      });

      it('should recommend Excel for table-only reports', () => {
        const sections: TemplateSection[] = [
          {
            id: 's1',
            type: 'table',
            content: {
              type: 'table',
              dataSource: { type: 'static', source: [] },
              columns: [],
            },
            order: 0,
          },
        ];

        const format = ReportUtils.getRecommendedFormat(sections);
        expect(format).toBe('xlsx');
      });
    });
  });
});
