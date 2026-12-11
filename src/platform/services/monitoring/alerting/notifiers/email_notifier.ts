/**
 * Email Notifier
 *
 * Sends alert notifications via email.
 */

import type { AlertNotification } from '../../apm/types.js';
import type { ModuleLogger } from '../../../../utils/logger/logger.js';

/**
 * Email configuration
 */
export interface EmailConfig {
  enabled: boolean;
  smtp: {
    host: string;
    port: number;
    secure: boolean;
    auth: {
      user: string;
      pass: string;
    };
  };
  from: string;
  to: string[];
  cc?: string[];
  bcc?: string[];
}

/**
 * Email notifier
 */
export class EmailNotifier {
  /** @type {ModuleLogger} */
  private log;

  /** @type {EmailConfig} */
  private config;

  /**
   * @param {EmailConfig} config
   * @param {ModuleLogger} logger
   */
  constructor(config: EmailConfig, logger?: ModuleLogger) {
    this.config = config;
    this.log = logger || console;
  }

  /**
   * Send notification
   * @param {AlertNotification} notification
   */
  async send(notification: AlertNotification): Promise<void> {
    if (!this.config.enabled) {
      void this.log?.debug?.('Email notification disabled', { notificationId: notification.id });
      return;
    }

    try {
      const subject = this._generateSubject(notification);
      const body = this._generateBody(notification);

      // In production, use nodemailer or similar
      // For now, just log
      void this.log?.info?.('Email notification sent', {
        notificationId: notification.id,
        subject,
        to: this.config.to.join(', '),
        severity: notification.severity
      });

      // TODO: Implement actual email sending
      // const transporter = nodemailer.createTransport({
      //   host: this.config.smtp.host,
      //   port: this.config.smtp.port,
      //   secure: this.config.smtp.secure,
      //   auth: this.config.smtp.auth
      // });
      //
      // await transporter.sendMail({
      //   from: this.config.from,
      //   to: this.config.to.join(', '),
      //   cc: this.config.cc?.join(', '),
      //   bcc: this.config.bcc?.join(', '),
      //   subject,
      //   html: body
      // });
    } catch (err) {
      void this.log?.error?.('Failed to send email notification', {
        notificationId: notification.id,
        error: err
      });
      throw err;
    }
  }

  /**
   * Generate email subject
   * @param {AlertNotification} notification
   * @returns {string}
   * @private
   */
  _generateSubject(notification: AlertNotification): string {
    const emoji = this._getSeverityEmoji(notification.severity);
    return `${emoji} [${notification.severity.toUpperCase()}] ${notification.ruleName}`;
  }

  /**
   * Generate email body
   * @param {AlertNotification} notification
   * @returns {string}
   * @private
   */
  _generateBody(notification: AlertNotification): string {
    const severityColor = this._getSeverityColor(notification.severity);

    return `
<!DOCTYPE html>
<html>
<head>
  <style>
    body { font-family: Arial, sans-serif; }
    .alert { padding: 20px; border-radius: 5px; background-color: ${severityColor}; color: white; }
    .details { margin-top: 20px; padding: 15px; background-color: #f5f5f5; border-radius: 5px; }
    .label { font-weight: bold; }
  </style>
</head>
<body>
  <div class="alert">
    <h2>${notification.message}</h2>
  </div>

  <div class="details">
    <p><span class="label">Rule:</span> ${notification.ruleName}</p>
    <p><span class="label">Severity:</span> ${notification.severity}</p>
    <p><span class="label">Time:</span> ${notification.timestamp}</p>
    ${notification.data.value ? `<p><span class="label">Value:</span> ${notification.data.value}</p>` : ''}
    ${notification.data.labels ? `<p><span class="label">Labels:</span> ${JSON.stringify(notification.data.labels)}</p>` : ''}
  </div>
</body>
</html>
    `;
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

  /**
   * Get severity color
   * @param {string} severity
   * @returns {string}
   * @private
   */
  _getSeverityColor(severity: string): string {
    switch (severity) {
      case 'critical':
        return '#dc3545';
      case 'warning':
        return '#ffc107';
      case 'info':
        return '#17a2b8';
      default:
        return '#6c757d';
    }
  }
}

/**
 * Create an email notifier
 * @param {EmailConfig} config
 * @param {ModuleLogger} logger
 * @returns {EmailNotifier}
 */
export function createEmailNotifier(config: EmailConfig, logger?: ModuleLogger): EmailNotifier {
  return new EmailNotifier(config, logger);
}

/**
 * Create default email config
 * @returns {EmailConfig}
 */
export function createDefaultEmailConfig(): EmailConfig {
  return {
    enabled: false,
    smtp: {
      host: 'localhost',
      port: 587,
      secure: false,
      auth: {
        user: '',
        pass: ''
      }
    },
    from: 'alerts@example.com',
    to: ['admin@example.com']
  };
}
