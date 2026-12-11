/**
 * Chat Notifier
 *
 * Sends alert notifications to chat platforms (DingTalk, WeChat Work, Slack).
 */

import type { AlertNotification } from '../../apm/types.js';
import type { ModuleLogger } from '../../../../utils/logger/logger.js';

/**
 * Chat platform type
 */
export type ChatPlatform = 'dingtalk' | 'wecom' | 'slack' | 'feishu';

/**
 * Chat configuration
 */
export interface ChatConfig {
  enabled: boolean;
  platform: ChatPlatform;
  webhook: string;
  secret?: string;
  atMobiles?: string[];
  atAll?: boolean;
}

/**
 * Chat notifier
 */
export class ChatNotifier {
  /** @type {ModuleLogger} */
  private log;

  /** @type {ChatConfig} */
  private config;

  /**
   * @param {ChatConfig} config
   * @param {ModuleLogger} logger
   */
  constructor(config: ChatConfig, logger?: ModuleLogger) {
    this.config = config;
    this.log = logger || console;
  }

  /**
   * Send notification
   * @param {AlertNotification} notification
   */
  async send(notification: AlertNotification): Promise<void> {
    if (!this.config.enabled) {
      void this.log?.debug?.('Chat notification disabled', { notificationId: notification.id });
      return;
    }

    try {
      switch (this.config.platform) {
        case 'dingtalk':
          await this._sendViaDingTalk(notification);
          break;
        case 'wecom':
          await this._sendViaWeCom(notification);
          break;
        case 'slack':
          await this._sendViaSlack(notification);
          break;
        case 'feishu':
          await this._sendViaFeishu(notification);
          break;
      }

      void this.log?.info?.('Chat notification sent', {
        notificationId: notification.id,
        platform: this.config.platform,
        severity: notification.severity
      });
    } catch (err) {
      void this.log?.error?.('Failed to send chat notification', {
        notificationId: notification.id,
        error: err
      });
      throw err;
    }
  }

  /**
   * Send via DingTalk
   * @param {AlertNotification} notification
   * @private
   */
  async _sendViaDingTalk(notification: AlertNotification): Promise<void> {
    const message = {
      msgtype: 'markdown',
      markdown: {
        title: notification.ruleName,
        text: this._generateDingTalkMarkdown(notification)
      },
      at: {
        atMobiles: this.config.atMobiles || [],
        isAtAll: this.config.atAll || false
      }
    };

    // TODO: Implement actual DingTalk webhook call
    // await fetch(this.config.webhook, {
    //   method: 'POST',
    //   headers: { 'Content-Type': 'application/json' },
    //   body: JSON.stringify(message)
    // });

    void this.log?.debug?.('DingTalk message would be sent', { message });
  }

  /**
   * Generate DingTalk markdown
   * @param {AlertNotification} notification
   * @returns {string}
   * @private
   */
  _generateDingTalkMarkdown(notification: AlertNotification): string {
    const emoji = this._getSeverityEmoji(notification.severity);
    const severityColor = this._getDingTalkColor(notification.severity);

    return `
### ${emoji} ${notification.ruleName}

> ${notification.message}

**Severity:** <font color="${severityColor}">${notification.severity}</font>
**Time:** ${notification.timestamp}
${notification.data.value ? `**Value:** ${notification.data.value}` : ''}

${this._atText()}
    `.trim();
  }

  /**
   * Generate @ text
   * @returns {string}
   * @private
   */
  _atText(): string {
    const ats: string[] = [];

    if (this.config.atAll) {
      ats.push('@all');
    } else if (this.config.atMobiles && this.config.atMobiles.length > 0) {
      for (const mobile of this.config.atMobiles) {
        ats.push(`@${mobile}`);
      }
    }

    return ats.length > 0 ? ats.join(' ') : '';
  }

  /**
   * Send via WeChat Work
   * @param {AlertNotification} notification
   * @private
   */
  async _sendViaWeCom(notification: AlertNotification): Promise<void> {
    const message = {
      msgtype: 'markdown',
      markdown: {
        content: this._generateWeComMarkdown(notification)
      }
    };

    // TODO: Implement actual WeCom webhook call
    // await fetch(this.config.webhook, {
    //   method: 'POST',
    //   headers: { 'Content-Type': 'application/json' },
    //   body: JSON.stringify(message)
    // });

    void this.log?.debug?.('WeCom message would be sent', { message });
  }

  /**
   * Generate WeCom markdown
   * @param {AlertNotification} notification
   * @returns {string}
   * @private
   */
  _generateWeComMarkdown(notification: AlertNotification): string {
    const emoji = this._getSeverityEmoji(notification.severity);

    return `
### ${emoji} ${notification.ruleName}

> ${notification.message}

**Severity:** ${notification.severity}
**Time:** ${notification.timestamp}
${notification.data.value ? `**Value:** ${notification.data.value}` : ''}
    `.trim();
  }

  /**
   * Send via Slack
   * @param {AlertNotification} notification
   * @private
   */
  async _sendViaSlack(notification: AlertNotification): Promise<void> {
    const message = {
      text: notification.ruleName,
      attachments: [
        {
          color: this._getSlackColor(notification.severity),
          fields: [
            { title: 'Severity', value: notification.severity, short: true },
            { title: 'Time', value: notification.timestamp, short: true },
            ...(notification.data.value ? [{ title: 'Value', value: String(notification.data.value), short: false }] : [])
          ],
          text: notification.message
        }
      ]
    };

    // TODO: Implement actual Slack webhook call
    // await fetch(this.config.webhook, {
    //   method: 'POST',
    //   headers: { 'Content-Type': 'application/json' },
    //   body: JSON.stringify(message)
    // });

    void this.log?.debug?.('Slack message would be sent', { message });
  }

  /**
   * Send via Feishu
   * @param {AlertNotification} notification
   * @private
   */
  async _sendViaFeishu(notification: AlertNotification): Promise<void> {
    const message = {
      msg_type: 'interactive',
      card: {
        header: {
          title: {
            tag: 'plain_text',
            content: notification.ruleName
          },
          template: this._getFeishuTemplate(notification.severity)
        },
        elements: [
          {
            tag: 'div',
            text: {
              tag: 'lark_md',
              content: notification.message
            }
          },
          {
            tag: 'hr'
          },
          {
            tag: 'div',
            fields: [
              {
                is_short: true,
                text: {
                  tag: 'plain_text',
                  content: `Severity: ${notification.severity}`
                }
              },
              {
                is_short: true,
                text: {
                  tag: 'plain_text',
                  content: `Time: ${notification.timestamp}`
                }
              }
            ]
          }
        ]
      }
    };

    // TODO: Implement actual Feishu webhook call
    // await fetch(this.config.webhook, {
    //   method: 'POST',
    //   headers: { 'Content-Type': 'application/json' },
    //   body: JSON.stringify(message)
    // });

    void this.log?.debug?.('Feishu message would be sent', { message });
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
   * Get DingTalk color
   * @param {string} severity
   * @returns {string}
   * @private
   */
  _getDingTalkColor(severity: string): string {
    switch (severity) {
      case 'critical':
        return 'red';
      case 'warning':
        return 'yellow';
      case 'info':
        return 'blue';
      default:
        return 'gray';
    }
  }

  /**
   * Get Slack color
   * @param {string} severity
   * @returns {string}
   * @private
   */
  _getSlackColor(severity: string): string {
    switch (severity) {
      case 'critical':
        return 'danger';
      case 'warning':
        return 'warning';
      case 'info':
        return 'good';
      default:
        return '#808080';
    }
  }

  /**
   * Get Feishu template
   * @param {string} severity
   * @returns {string}
   * @private
   */
  _getFeishuTemplate(severity: string): string {
    switch (severity) {
      case 'critical':
        return 'red';
      case 'warning':
        return 'yellow';
      case 'info':
        return 'blue';
      default:
        return 'gray';
    }
  }
}

/**
 * Create a chat notifier
 * @param {ChatConfig} config
 * @param {ModuleLogger} logger
 * @returns {ChatNotifier}
 */
export function createChatNotifier(config: ChatConfig, logger?: ModuleLogger): ChatNotifier {
  return new ChatNotifier(config, logger);
}

/**
 * Create default chat config
 * @param {ChatPlatform} platform
 * @returns {ChatConfig}
 */
export function createDefaultChatConfig(platform: ChatPlatform): ChatConfig {
  return {
    enabled: false,
    platform,
    webhook: '',
    atAll: false
  };
}
