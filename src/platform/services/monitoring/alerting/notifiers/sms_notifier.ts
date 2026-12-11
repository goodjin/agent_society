/**
 * SMS Notifier
 *
 * Sends alert notifications via SMS.
 */

import type { AlertNotification } from '../../apm/types.js';
import type { ModuleLogger } from '../../../../utils/logger/logger.js';

/**
 * SMS provider type
 */
export type SMSProvider = 'twilio' | 'aliyun' | 'tencent' | 'custom';

/**
 * SMS configuration
 */
export interface SMSConfig {
  enabled: boolean;
  provider: SMSProvider;
  credentials: {
    accessKeyId?: string;
    accessKeySecret?: string;
    accountSid?: string;
    authToken?: string;
    apiKey?: string;
  };
  recipients: string[];
  template?: string;
}

/**
 * SMS notifier
 */
export class SMSNotifier {
  /** @type {ModuleLogger} */
  private log;

  /** @type {SMSConfig} */
  private config;

  /**
   * @param {SMSConfig} config
   * @param {ModuleLogger} logger
   */
  constructor(config: SMSConfig, logger?: ModuleLogger) {
    this.config = config;
    this.log = logger || console;
  }

  /**
   * Send notification
   * @param {AlertNotification} notification
   */
  async send(notification: AlertNotification): Promise<void> {
    if (!this.config.enabled) {
      void this.log?.debug?.('SMS notification disabled', { notificationId: notification.id });
      return;
    }

    try {
      const message = this._generateMessage(notification);

      switch (this.config.provider) {
        case 'twilio':
          await this._sendViaTwilio(notification, message);
          break;
        case 'aliyun':
          await this._sendViaAliyun(notification, message);
          break;
        case 'tencent':
          await this._sendViaTencent(notification, message);
          break;
        case 'custom':
          await this._sendViaCustom(notification, message);
          break;
      }

      void this.log?.info?.('SMS notification sent', {
        notificationId: notification.id,
        recipients: this.config.recipients.length,
        severity: notification.severity
      });
    } catch (err) {
      void this.log?.error?.('Failed to send SMS notification', {
        notificationId: notification.id,
        error: err
      });
      throw err;
    }
  }

  /**
   * Generate SMS message
   * @param {AlertNotification} notification
   * @returns {string}
   * @private
   */
  _generateMessage(notification: AlertNotification): string {
    if (this.config.template) {
      return this.config.template
        .replace('{{ruleName}}', notification.ruleName)
        .replace('{{severity}}', notification.severity)
        .replace('{{message}}', notification.message)
        .replace('{{value}}', String(notification.data.value || ''));
    }

    // Default message format
    const emoji = this._getSeverityEmoji(notification.severity);
    return `${emoji} [${notification.severity.toUpperCase()}] ${notification.ruleName}: ${notification.message}`;
  }

  /**
   * Send via Twilio
   * @param {AlertNotification} notification
   * @param {string} message
   * @private
   */
  async _sendViaTwilio(notification: AlertNotification, message: string): Promise<void> {
    // TODO: Implement Twilio SMS sending
    // const client = require('twilio')(this.config.credentials.accountSid, this.config.credentials.authToken);
    //
    // for (const recipient of this.config.recipients) {
    //   await client.messages.create({
    //     body: message,
    //     from: this.config.credentials.from,
    //     to: recipient
    //   });
    // }

    void this.log?.debug?.('Twilio SMS would be sent', { message, recipients: this.config.recipients });
  }

  /**
   * Send via Aliyun
   * @param {AlertNotification} notification
   * @param {string} message
   * @private
   */
  async _sendViaAliyun(notification: AlertNotification, message: string): Promise<void> {
    // TODO: Implement Aliyun SMS sending
    // const Core = require('@alicloud/pop-core');
    //
    // const client = new Core({
    //   accessKeyId: this.config.credentials.accessKeyId,
    //   accessKeySecret: this.config.credentials.accessKeySecret,
    //   endpoint: 'https://dysmsapi.aliyuncs.com'
    // });
    //
    // for (const recipient of this.config.recipients) {
    //   await client.request('SendSms', {
    //     PhoneNumbers: recipient,
    //     SignName: 'YourSignName',
    //     TemplateCode: 'YourTemplateCode',
    //     TemplateParam: JSON.stringify({ message })
    //   });
    // }

    void this.log?.debug?.('Aliyun SMS would be sent', { message, recipients: this.config.recipients });
  }

  /**
   * Send via Tencent
   * @param {AlertNotification} notification
   * @param {string} message
   * @private
   */
  async _sendViaTencent(notification: AlertNotification, message: string): Promise<void> {
    // TODO: Implement Tencent SMS sending
    void this.log?.debug?.('Tencent SMS would be sent', { message, recipients: this.config.recipients });
  }

  /**
   * Send via custom provider
   * @param {AlertNotification} notification
   * @param {string} message
   * @private
   */
  async _sendViaCustom(notification: AlertNotification, message: string): Promise<void> {
    // Custom implementation
    void this.log?.debug?.('Custom SMS would be sent', { message, recipients: this.config.recipients });
  }

  /**
   * Get severity emoji
   * @param {string} severity
   * @returns {string}
   * @private
   */
  _getSeverityEmoji(severity: string): string {
    switch (severity) {
      case 'critical':
        return '🔴';
      case 'warning':
        return '🟡';
      case 'info':
        return '🔵';
      default:
        return '⚪';
    }
  }
}

/**
 * Create an SMS notifier
 * @param {SMSConfig} config
 * @param {ModuleLogger} logger
 * @returns {SMSNotifier}
 */
export function createSMSNotifier(config: SMSConfig, logger?: ModuleLogger): SMSNotifier {
  return new SMSNotifier(config, logger);
}

/**
 * Create default SMS config
 * @returns {SMSConfig}
 */
export function createDefaultSMSConfig(): SMSConfig {
  return {
    enabled: false,
    provider: 'twilio',
    credentials: {
      accountSid: '',
      authToken: ''
    },
    recipients: []
  };
}
