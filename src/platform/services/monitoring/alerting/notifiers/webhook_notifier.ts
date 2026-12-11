/**
 * Webhook Notifier
 *
 * Sends alert notifications via HTTP webhooks.
 */

import type { AlertNotification } from '../../apm/types.js';
import type { ModuleLogger } from '../../../../utils/logger/logger.js';

/**
 * Webhook configuration
 */
export interface WebhookConfig {
  enabled: boolean;
  url: string;
  method?: 'POST' | 'PUT' | 'PATCH';
  headers?: Record<string, string>;
  timeout?: number;
  retryAttempts?: number;
  retryDelay?: number;
}

/**
 * Webhook notifier
 */
export class WebhookNotifier {
  /** @type {ModuleLogger} */
  private log;

  /** @type {WebhookConfig} */
  private config;

  /**
   * @param {WebhookConfig} config
   * @param {ModuleLogger} logger
   */
  constructor(config: WebhookConfig, logger?: ModuleLogger) {
    this.config = config;
    this.log = logger || console;
  }

  /**
   * Send notification
   * @param {AlertNotification} notification
   */
  async send(notification: AlertNotification): Promise<void> {
    if (!this.config.enabled) {
      void this.log?.debug?.('Webhook notification disabled', { notificationId: notification.id });
      return;
    }

    const payload = this._generatePayload(notification);
    const attempts = this.config.retryAttempts || 3;
    const delay = this.config.retryDelay || 1000;

    for (let i = 0; i < attempts; i++) {
      try {
        await this._sendRequest(payload);
        void this.log?.info?.('Webhook notification sent', {
          notificationId: notification.id,
          url: this.config.url,
          attempt: i + 1
        });
        return;
      } catch (err) {
        void this.log?.error?.('Webhook request failed', {
          notificationId: notification.id,
          attempt: i + 1,
          error: err
        });

        if (i < attempts - 1) {
          await this._delay(delay);
        } else {
          throw err;
        }
      }
    }
  }

  /**
   * Send HTTP request
   * @param {Record<string, any>} payload
   * @private
   */
  async _sendRequest(payload: Record<string, any>): Promise<void> {
    const method = this.config.method || 'POST';
    const headers = {
      'Content-Type': 'application/json',
      ...this.config.headers
    };

    // TODO: Implement actual HTTP request
    // const response = await fetch(this.config.url, {
    //   method,
    //   headers,
    //   body: JSON.stringify(payload),
    //   timeout: this.config.timeout || 10000
    // });
    //
    // if (!response.ok) {
    //   throw new Error(`HTTP ${response.status}: ${response.statusText}`);
    // }

    void this.log?.debug?.('Webhook request would be sent', {
      url: this.config.url,
      method,
      payload
    });
  }

  /**
   * Generate webhook payload
   * @param {AlertNotification} notification
   * @returns {Record<string, any>}
   * @private
   */
  _generatePayload(notification: AlertNotification): Record<string, any> {
    return {
      id: notification.id,
      ruleId: notification.ruleId,
      ruleName: notification.ruleName,
      severity: notification.severity,
      message: notification.message,
      timestamp: notification.timestamp,
      data: notification.data,
      acknowledged: notification.acknowledged,
      metadata: {
        version: '1.0',
        source: 'ai-society-monitoring'
      }
    };
  }

  /**
   * Delay helper
   * @param {number} ms
   * @returns {Promise<void>}
   * @private
   */
  async _delay(ms: number): Promise<void> {
    return new Promise(resolve => setTimeout(resolve, ms));
  }
}

/**
 * Create a webhook notifier
 * @param {WebhookConfig} config
 * @param {ModuleLogger} logger
 * @returns {WebhookNotifier}
 */
export function createWebhookNotifier(config: WebhookConfig, logger?: ModuleLogger): WebhookNotifier {
  return new WebhookNotifier(config, logger);
}

/**
 * Create default webhook config
 * @returns {WebhookConfig}
 */
export function createDefaultWebhookConfig(): WebhookConfig {
  return {
    enabled: false,
    url: '',
    method: 'POST',
    headers: {
      'Content-Type': 'application/json'
    },
    timeout: 10000,
    retryAttempts: 3,
    retryDelay: 1000
  };
}

/**
 * Webhook notifier manager (supports multiple webhooks)
 */
export class WebhookNotifierManager {
  /** @type {ModuleLogger} */
  private log;

  /** @type {Map<string, WebhookNotifier>} */
  private notifiers = new Map<string, WebhookNotifier>();

  /**
   * @param {ModuleLogger} logger
   */
  constructor(logger?: ModuleLogger) {
    this.log = logger || console;
  }

  /**
   * Add a webhook notifier
   * @param {string} id
   * @param {WebhookConfig} config
   */
  add(id: string, config: WebhookConfig): void {
    const notifier = new WebhookNotifier(config, this.log);
    this.notifiers.set(id, notifier);
    void this.log?.info?.('Webhook notifier added', { id, url: config.url });
  }

  /**
   * Remove a webhook notifier
   * @param {string} id
   */
  remove(id: string): void {
    this.notifiers.delete(id);
    void this.log?.info?.('Webhook notifier removed', { id });
  }

  /**
   * Send notification to all webhooks
   * @param {AlertNotification} notification
   */
  async sendToAll(notification: AlertNotification): Promise<void> {
    const promises = Array.from(this.notifiers.values()).map(notifier =>
      notifier.send(notification).catch(err => {
        void this.log?.error?.('Webhook notification failed', {
          notificationId: notification.id,
          error: err
        });
      })
    );

    await Promise.allSettled(promises);
  }

  /**
   * Send notification to specific webhook
   * @param {string} id
   * @param {AlertNotification} notification
   */
  async sendTo(id: string, notification: AlertNotification): Promise<void> {
    const notifier = this.notifiers.get(id);
    if (notifier) {
      await notifier.send(notification);
    } else {
      void this.log?.warn?.('Webhook notifier not found', { id });
    }
  }

  /**
   * Get notifier count
   * @returns {number}
   */
  count(): number {
    return this.notifiers.size;
  }
}

/**
 * Create a webhook notifier manager
 * @param {ModuleLogger} logger
 * @returns {WebhookNotifierManager}
 */
export function createWebhookNotifierManager(logger?: ModuleLogger): WebhookNotifierManager {
  return new WebhookNotifierManager(logger);
}
