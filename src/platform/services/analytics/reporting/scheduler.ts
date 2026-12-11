/**
 * Report Scheduler
 *
 * Handles automated report generation with flexible scheduling,
 * subscription management, and delivery options.
 */

import type {
  ReportSchedule,
  ReportSubscription,
  ScheduleType,
  ScheduleConfig,
  Report,
  ReportFormat,
  ReportGenerationOptions,
  DataConfig,
  OutputConfig,
  Destination,
  NotificationConfig,
} from './types.js';
import { ReportGenerator } from './report_generator.js';
import { TemplateEngine } from './template_engine.js';

/**
 * Report scheduler class
 */
export class ReportScheduler {
  private generator: ReportGenerator;
  private templateEngine: TemplateEngine;
  private schedules: Map<string, ReportSchedule>;
  private subscriptions: Map<string, ReportSubscription>;
  private timers: Map<string, NodeJS.Timeout>;
  private history: Map<string, ScheduleExecution[]>;

  constructor(generator?: ReportGenerator, templateEngine?: TemplateEngine) {
    this.generator = generator || new ReportGenerator(templateEngine);
    this.templateEngine = templateEngine || new TemplateEngine();
    this.schedules = new Map();
    this.subscriptions = new Map();
    this.timers = new Map();
    this.history = new Map();
  }

  /**
   * Create a new schedule
   */
  async createSchedule(
    schedule: Omit<ReportSchedule, 'id' | 'createdAt' | 'updatedAt' | 'nextRun'>
  ): Promise<ReportSchedule> {
    const id = this.generateId();
    const now = new Date();

    const nextRun = this.calculateNextRun(schedule.scheduleConfig);

    const newSchedule: ReportSchedule = {
      ...schedule,
      id,
      createdAt: now,
      updatedAt: now,
      nextRun,
    };

    this.schedules.set(id, newSchedule);
    this.history.set(id, []);

    // Start the schedule if enabled
    if (schedule.enabled) {
      await this.startSchedule(id);
    }

    return newSchedule;
  }

  /**
   * Get schedule by ID
   */
  async getSchedule(id: string): Promise<ReportSchedule | null> {
    return this.schedules.get(id) || null;
  }

  /**
   * List all schedules
   */
  async listSchedules(): Promise<ReportSchedule[]> {
    return Array.from(this.schedules.values());
  }

  /**
   * Update schedule
   */
  async updateSchedule(
    id: string,
    updates: Partial<Omit<ReportSchedule, 'id' | 'createdAt' | 'updatedAt'>>
  ): Promise<ReportSchedule> {
    const existing = this.schedules.get(id);
    if (!existing) {
      throw new Error(`Schedule ${id} not found`);
    }

    const updated: ReportSchedule = {
      ...existing,
      ...updates,
      id,
      createdAt: existing.createdAt,
      updatedAt: new Date(),
    };

    // Recalculate next run if schedule config changed
    if (updates.scheduleConfig) {
      updated.nextRun = this.calculateNextRun(updates.scheduleConfig);
    }

    // Restart schedule if enabled
    if (updated.enabled) {
      await this.stopSchedule(id);
      await this.startSchedule(id);
    } else {
      await this.stopSchedule(id);
    }

    this.schedules.set(id, updated);
    return updated;
  }

  /**
   * Delete schedule
   */
  async deleteSchedule(id: string): Promise<boolean> {
    await this.stopSchedule(id);
    this.history.delete(id);
    return this.schedules.delete(id);
  }

  /**
   * Start schedule
   */
  async startSchedule(id: string): Promise<void> {
    const schedule = this.schedules.get(id);
    if (!schedule) {
      throw new Error(`Schedule ${id} not found`);
    }

    if (!schedule.enabled) {
      throw new Error(`Schedule ${id} is not enabled`);
    }

    // Clear existing timer
    await this.stopSchedule(id);

    // Calculate initial delay
    const delay = this.calculateDelay(schedule.scheduleConfig, schedule.nextRun);

    // Set timer
    const timer = setTimeout(() => {
      this.executeSchedule(id);
    }, delay);

    this.timers.set(id, timer);
  }

  /**
   * Stop schedule
   */
  async stopSchedule(id: string): Promise<void> {
    const timer = this.timers.get(id);
    if (timer) {
      clearTimeout(timer);
      this.timers.delete(id);
    }
  }

  /**
   * Execute scheduled report
   */
  private async executeSchedule(id: string): Promise<void> {
    const schedule = this.schedules.get(id);
    if (!schedule) {
      return;
    }

    const execution: ScheduleExecution = {
      timestamp: new Date(),
      status: 'running',
    };

    try {
      // Generate reports in all configured formats
      const reports: Report[] = [];

      for (const format of schedule.outputConfig.formats) {
        const options: ReportGenerationOptions = {
          templateId: schedule.templateId,
          format,
          data: {
            variables: schedule.dataConfig.variables,
            datasets: {},
            metadata: {
              title: `Scheduled Report: ${schedule.name}`,
              date: new Date(),
            },
          },
        };

        // Execute queries if configured
        if (schedule.dataConfig.queries) {
          for (const query of schedule.dataConfig.queries) {
            // In a real implementation, execute the query
            // options.data.datasets[query.name] = await this.executeQuery(query);
          }
        }

        const report = await this.generator.generate(options);
        reports.push(report);
      }

      // Deliver reports
      await this.deliverReports(schedule.id, reports, schedule.outputConfig);

      // Send notification if configured
      if (schedule.outputConfig.notification) {
        await this.sendNotification(
          schedule.id,
          true,
          reports,
          schedule.outputConfig.notification
        );
      }

      // Update execution status
      execution.status = 'success';
      execution.reportIds = reports.map(r => r.id);

      // Update schedule
      schedule.lastRun = new Date();
      schedule.nextRun = this.calculateNextRun(schedule.scheduleConfig);

      // Restart timer for next run
      if (schedule.enabled) {
        await this.startSchedule(id);
      }
    } catch (error) {
      execution.status = 'failed';
      execution.error = error instanceof Error ? error.message : String(error);

      // Send failure notification
      if (schedule.outputConfig.notification) {
        await this.sendNotification(
          schedule.id,
          false,
          [],
          schedule.outputConfig.notification
        );
      }
    } finally {
      // Record execution
      const executions = this.history.get(id) || [];
      executions.push(execution);
      this.history.set(id, executions);
    }
  }

  /**
   * Deliver reports to destinations
   */
  private async deliverReports(
    scheduleId: string,
    reports: Report[],
    outputConfig: OutputConfig
  ): Promise<void> {
    for (const destination of outputConfig.destinations) {
      try {
        switch (destination.type) {
          case 'email':
            await this.deliverByEmail(reports, destination.config);
            break;
          case 'storage':
            await this.deliverToStorage(scheduleId, reports, destination.config);
            break;
          case 'webhook':
            await this.deliverByWebhook(reports, destination.config);
            break;
          case 'api':
            await this.deliverByAPI(reports, destination.config);
            break;
        }
      } catch (error) {
        console.error(`Failed to deliver to ${destination.type}:`, error);
        // Continue with other destinations
      }
    }
  }

  /**
   * Deliver report by email
   */
  private async deliverByEmail(
    reports: Report[],
    config: Record<string, unknown>
  ): Promise<void> {
    const to = config.to as string[];
    const subject = config.subject as string || 'Your Scheduled Report';
    const body = config.body as string || 'Please find attached reports.';

    // In a real implementation, send email with attachments
    console.log(`Sending email to ${to.join(', ')}: ${subject}`);
  }

  /**
   * Deliver report to storage
   */
  private async deliverToStorage(
    scheduleId: string,
    reports: Report[],
    config: Record<string, unknown>
  ): Promise<void> {
    const path = config.path as string;

    // In a real implementation, save to storage (S3, Azure Blob, etc.)
    console.log(`Saving ${reports.length} report(s) to ${path}`);
  }

  /**
   * Deliver report by webhook
   */
  private async deliverByWebhook(
    reports: Report[],
    config: Record<string, unknown>
  ): Promise<void> {
    const url = config.url as string;

    // In a real implementation, send POST request to webhook
    console.log(`Sending webhook to ${url}`);
  }

  /**
   * Deliver report by API
   */
  private async deliverByAPI(
    reports: Report[],
    config: Record<string, unknown>
  ): Promise<void> {
    const endpoint = config.endpoint as string;

    // In a real implementation, call API endpoint
    console.log(`Calling API endpoint ${endpoint}`);
  }

  /**
   * Send notification
   */
  private async sendNotification(
    scheduleId: string,
    success: boolean,
    reports: Report[],
    notification: NotificationConfig
  ): Promise<void> {
    const shouldNotify =
      (success && notification.onSuccess) || (!success && notification.onFailure);

    if (!shouldNotify) {
      return;
    }

    const recipients = notification.recipients || [];
    const message =
      notification.message ||
      (success
        ? 'Report generated successfully'
        : 'Report generation failed');

    // In a real implementation, send notification
    console.log(
      `Sending ${success ? 'success' : 'failure'} notification to ${recipients.join(', ')}`
    );
  }

  /**
   * Subscribe to schedule
   */
  async subscribe(
    scheduleId: string,
    userId: string,
    preferences?: Partial<ReportSubscription['preferences']>
  ): Promise<ReportSubscription> {
    const schedule = await this.getSchedule(scheduleId);
    if (!schedule) {
      throw new Error(`Schedule ${scheduleId} not found`);
    }

    const id = this.generateId();

    const subscription: ReportSubscription = {
      id,
      scheduleId,
      userId,
      enabled: true,
      preferences: {
        formats: preferences?.formats || ['pdf'],
        frequency: preferences?.frequency,
        customSchedule: preferences?.customSchedule,
      },
      subscribedAt: new Date(),
    };

    this.subscriptions.set(id, subscription);
    return subscription;
  }

  /**
   * Unsubscribe from schedule
   */
  async unsubscribe(subscriptionId: string): Promise<boolean> {
    return this.subscriptions.delete(subscriptionId);
  }

  /**
   * Get subscription
   */
  async getSubscription(subscriptionId: string): Promise<ReportSubscription | null> {
    return this.subscriptions.get(subscriptionId) || null;
  }

  /**
   * List subscriptions for schedule
   */
  async listSubscriptions(scheduleId: string): Promise<ReportSubscription[]> {
    return Array.from(this.subscriptions.values()).filter(
      s => s.scheduleId === scheduleId
    );
  }

  /**
   * Update subscription preferences
   */
  async updateSubscription(
    subscriptionId: string,
    updates: Partial<Omit<ReportSubscription, 'id' | 'scheduleId' | 'userId' | 'subscribedAt'>>
  ): Promise<ReportSubscription> {
    const existing = this.subscriptions.get(subscriptionId);
    if (!existing) {
      throw new Error(`Subscription ${subscriptionId} not found`);
    }

    const updated: ReportSubscription = {
      ...existing,
      ...updates,
      id: subscriptionId,
      scheduleId: existing.scheduleId,
      userId: existing.userId,
      subscribedAt: existing.subscribedAt,
    };

    this.subscriptions.set(subscriptionId, updated);
    return updated;
  }

  /**
   * Get schedule execution history
   */
  async getExecutionHistory(
    scheduleId: string,
    limit?: number
  ): Promise<ScheduleExecution[]> {
    const history = this.history.get(scheduleId) || [];

    if (limit) {
      return history.slice(-limit);
    }

    return history;
  }

  /**
   * Calculate next run time based on schedule configuration
   */
  private calculateNextRun(config: ScheduleConfig): Date {
    const now = new Date();
    const next = new Date(now);

    switch (config.type) {
      case 'once':
        // Run immediately
        return now;

      case 'daily':
        // Set to specified time today or tomorrow
        if (config.time) {
          const [hours, minutes] = config.time.split(':').map(Number);
          next.setHours(hours, minutes, 0, 0);

          if (next <= now) {
            next.setDate(next.getDate() + 1);
          }
        } else {
          next.setDate(next.getDate() + 1);
        }
        break;

      case 'weekly':
        // Set to specified day and time
        if (config.dayOfWeek !== undefined) {
          const currentDay = now.getDay();
          let daysUntilNext = config.dayOfWeek - currentDay;

          if (daysUntilNext <= 0) {
            daysUntilNext += 7;
          }

          next.setDate(next.getDate() + daysUntilNext);

          if (config.time) {
            const [hours, minutes] = config.time.split(':').map(Number);
            next.setHours(hours, minutes, 0, 0);
          }
        }
        break;

      case 'monthly':
        // Set to specified day of month
        if (config.dayOfMonth) {
          next.setDate(config.dayOfMonth);

          if (next <= now) {
            next.setMonth(next.getMonth() + 1);
          }

          if (config.time) {
            const [hours, minutes] = config.time.split(':').map(Number);
            next.setHours(hours, minutes, 0, 0);
          }
        }
        break;

      case 'cron':
        // For cron expressions, use a proper cron parser library
        // For now, just return next day
        next.setDate(next.getDate() + 1);
        break;
    }

    return next;
  }

  /**
   * Calculate delay until next run
   */
  private calculateDelay(config: ScheduleConfig, nextRun: Date): number {
    const now = Date.now();
    const next = nextRun.getTime();
    const delay = next - now;

    return Math.max(0, delay);
  }

  /**
   * Generate unique ID
   */
  private generateId(): string {
    return `sch_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
  }

  /**
   * Stop all schedules
   */
  async stopAll(): Promise<void> {
    for (const id of this.timers.keys()) {
      await this.stopSchedule(id);
    }
  }

  /**
   * Get scheduler statistics
   */
  async getStats(): Promise<SchedulerStats> {
    const totalSchedules = this.schedules.size;
    const activeSchedules = Array.from(this.schedules.values()).filter(
      s => s.enabled
    ).length;
    const totalSubscriptions = this.subscriptions.size;

    let totalExecutions = 0;
    let successfulExecutions = 0;
    let failedExecutions = 0;

    for (const executions of this.history.values()) {
      totalExecutions += executions.length;
      successfulExecutions += executions.filter(e => e.status === 'success').length;
      failedExecutions += executions.filter(e => e.status === 'failed').length;
    }

    return {
      totalSchedules,
      activeSchedules,
      totalSubscriptions,
      totalExecutions,
      successfulExecutions,
      failedExecutions,
      successRate: totalExecutions > 0 ? successfulExecutions / totalExecutions : 0,
    };
  }
}

/**
 * Schedule execution record
 */
interface ScheduleExecution {
  timestamp: Date;
  status: 'running' | 'success' | 'failed';
  reportIds?: string[];
  error?: string;
}

/**
 * Scheduler statistics
 */
interface SchedulerStats {
  totalSchedules: number;
  activeSchedules: number;
  totalSubscriptions: number;
  totalExecutions: number;
  successfulExecutions: number;
  failedExecutions: number;
  successRate: number;
}
