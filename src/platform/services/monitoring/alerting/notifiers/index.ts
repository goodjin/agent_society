/**
 * Notification Channels Module
 *
 * Provides multiple notification channels for alerts.
 */

export * from './email_notifier.js';
export * from './sms_notifier.js';
export * from './chat_notifier.js';
export * from './webhook_notifier.js';

// Re-export main classes for convenience
export {
  EmailNotifier,
  createEmailNotifier,
  createDefaultEmailConfig
} from './email_notifier.js';

export {
  SMSNotifier,
  createSMSNotifier,
  createDefaultSMSConfig
} from './sms_notifier.js';

export {
  ChatNotifier,
  createChatNotifier,
  createDefaultChatConfig
} from './chat_notifier.js';

export {
  WebhookNotifier,
  WebhookNotifierManager,
  createWebhookNotifier,
  createDefaultWebhookConfig,
  createWebhookNotifierManager
} from './webhook_notifier.js';

export type {
  EmailConfig
} from './email_notifier.js';

export type {
  SMSConfig,
  SMSProvider
} from './sms_notifier.js';

export type {
  ChatConfig,
  ChatPlatform
} from './chat_notifier.js';

export type {
  WebhookConfig
} from './webhook_notifier.js';

import type { AlertNotification } from '../../apm/types.js';
import type { ModuleLogger } from '../../../../utils/logger/logger.js';
import { EmailNotifier } from './email_notifier.js';
import { SMSNotifier } from './sms_notifier.js';
import { ChatNotifier } from './chat_notifier.js';
import { WebhookNotifierManager } from './webhook_notifier.js';

/**
 * Notification manager configuration
 */
export interface NotificationManagerConfig {
  email?: import('./email_notifier.js').EmailConfig;
  sms?: import('./sms_notifier.js').SMSConfig;
  chat?: import('./chat_notifier.js').ChatConfig;
  webhooks?: Record<string, import('./webhook_notifier.js').WebhookConfig>;
  logger?: ModuleLogger;
}

/**
 * Notification manager - coordinates all notification channels
 */
export class NotificationManager {
  /** @type {ModuleLogger} */
  private log;

  /** @type {EmailNotifier | undefined} */
  private emailNotifier?: EmailNotifier;

  /** @type {SMSNotifier | undefined} */
  private smsNotifier?: SMSNotifier;

  /** @type {ChatNotifier | undefined} */
  private chatNotifier?: ChatNotifier;

  /** @type {WebhookNotifierManager} */
  private webhookManager: WebhookNotifierManager;

  /**
   * @param {NotificationManagerConfig} config
   */
  constructor(config: NotificationManagerConfig = {}) {
    this.log = config.logger || console;
    this.webhookManager = new WebhookNotifierManager(this.log);

    // Initialize notifiers based on config
    if (config.email) {
      this.emailNotifier = new EmailNotifier(config.email, this.log);
    }

    if (config.sms) {
      this.smsNotifier = new SMSNotifier(config.sms, this.log);
    }

    if (config.chat) {
      this.chatNotifier = new ChatNotifier(config.chat, this.log);
    }

    if (config.webhooks) {
      for (const [id, webhookConfig] of Object.entries(config.webhooks)) {
        this.webhookManager.add(id, webhookConfig);
      }
    }

    void this.log?.info?.('NotificationManager initialized', {
      email: !!this.emailNotifier,
      sms: !!this.smsNotifier,
      chat: !!this.chatNotifier,
      webhooks: this.webhookManager.count()
    });
  }

  /**
   * Send notification to all enabled channels
   * @param {AlertNotification} notification
   * @param {{channels?: string[]}} options
   */
  async send(notification: AlertNotification, options: { channels?: string[] } = {}): Promise<void> {
    const channels = options.channels || ['email', 'sms', 'chat', 'webhook'];

    const promises: Promise<void>[] = [];

    if (channels.includes('email') && this.emailNotifier) {
      promises.push(
        this.emailNotifier.send(notification).catch(err => {
          void this.log?.error?.('Email notification failed', { notificationId: notification.id, error: err });
        })
      );
    }

    if (channels.includes('sms') && this.smsNotifier) {
      promises.push(
        this.smsNotifier.send(notification).catch(err => {
          void this.log?.error?.('SMS notification failed', { notificationId: notification.id, error: err });
        })
      );
    }

    if (channels.includes('chat') && this.chatNotifier) {
      promises.push(
        this.chatNotifier.send(notification).catch(err => {
          void this.log?.error?.('Chat notification failed', { notificationId: notification.id, error: err });
        })
      );
    }

    if (channels.includes('webhook') && this.webhookManager.count() > 0) {
      promises.push(
        this.webhookManager.sendToAll(notification).catch(err => {
          void this.log?.error?.('Webhook notifications failed', { notificationId: notification.id, error: err });
        })
      );
    }

    await Promise.allSettled(promises);
  }

  /**
   * Send notification to specific channels
   * @param {string[]} channels
   * @param {AlertNotification} notification
   */
  async sendToChannels(channels: string[], notification: AlertNotification): Promise<void> {
    await this.send(notification, { channels });
  }
}

/**
 * Create a notification manager
 * @param {NotificationManagerConfig} config
 * @returns {NotificationManager}
 */
export function createNotificationManager(config: NotificationManagerConfig = {}): NotificationManager {
  return new NotificationManager(config);
}
