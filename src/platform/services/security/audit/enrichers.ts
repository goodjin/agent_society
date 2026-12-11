/**
 * 审计事件丰富器
 * @module security/audit/enrichers
 */

import { AuditEvent, AuditEventEnricher } from './types.js';

/**
 * IP 地址位置丰富器
 */
export class IPLocationEnricher implements AuditEventEnricher {
  name = 'ip_location';

  async enrich(event: AuditEvent): Promise<Partial<AuditEvent>> {
    if (!event.actor.ipAddress) {
      return {};
    }

    // 这里应该调用真实的 IP 地理位置服务
    // 为了示例，我们使用简化的逻辑
    const location = await this.getLocationFromIP(event.actor.ipAddress);

    return {
      context: {
        ...event.context,
        location,
        isUnusualLocation: this.isUnusualLocation(location)
      }
    };
  }

  private async getLocationFromIP(ip: string): Promise<{
    country?: string;
    city?: string;
    timezone?: string;
  }> {
    // 实际实现应该调用 IP 地理位置 API
    // 这里返回模拟数据
    if (ip === '127.0.0.1' || ip === '::1') {
      return { country: 'Local', city: 'Localhost', timezone: 'Local' };
    }

    return {
      country: 'Unknown',
      city: 'Unknown',
      timezone: 'Unknown'
    };
  }

  private isUnusualLocation(location: any): boolean {
    // 这里应该与用户历史位置比较
    // 简化实现：未知位置视为异常
    return location.country === 'Unknown';
  }
}

/**
 * User Agent 解析丰富器
 */
export class UserAgentEnricher implements AuditEventEnricher {
  name = 'user_agent';

  async enrich(event: AuditEvent): Promise<Partial<AuditEvent>> {
    if (!event.actor.userAgent) {
      return {};
    }

    const parsedUA = this.parseUserAgent(event.actor.userAgent);

    return {
      context: {
        ...event.context,
        userAgent: parsedUA
      }
    };
  }

  private parseUserAgent(ua: string): {
    browser?: string;
    browserVersion?: string;
    os?: string;
    osVersion?: string;
    device?: string;
    isMobile: boolean;
    isBot: boolean;
  } {
    // 简化的 UA 解析逻辑
    const isMobile = /mobile|android|iphone|ipad/i.test(ua);
    const isBot = /bot|crawler|spider/i.test(ua);

    let browser = 'Unknown';
    let browserVersion = 'Unknown';
    let os = 'Unknown';
    let osVersion = 'Unknown';
    let device = 'Unknown';

    // 检测浏览器
    if (ua.includes('Chrome')) {
      browser = 'Chrome';
      const match = ua.match(/Chrome\/(\d+\.\d+\.\d+\.\d+)/);
      if (match) browserVersion = match[1];
    } else if (ua.includes('Firefox')) {
      browser = 'Firefox';
      const match = ua.match(/Firefox\/(\d+\.\d+)/);
      if (match) browserVersion = match[1];
    } else if (ua.includes('Safari')) {
      browser = 'Safari';
      const match = ua.match(/Version\/(\d+\.\d+)/);
      if (match) browserVersion = match[1];
    }

    // 检测操作系统
    if (ua.includes('Windows')) {
      os = 'Windows';
      const match = ua.match(/Windows NT (\d+\.\d+)/);
      if (match) osVersion = match[1];
    } else if (ua.includes('Mac OS X')) {
      os = 'macOS';
      const match = ua.match(/Mac OS X (\d+[._]\d+)/);
      if (match) osVersion = match[1].replace('_', '.');
    } else if (ua.includes('Android')) {
      os = 'Android';
      const match = ua.match(/Android (\d+\.\d+)/);
      if (match) osVersion = match[1];
    } else if (ua.includes('iOS')) {
      os = 'iOS';
      const match = ua.match(/OS (\d+[._]\d+)/);
      if (match) osVersion = match[1].replace('_', '.');
    }

    return {
      browser,
      browserVersion,
      os,
      osVersion,
      device: isMobile ? 'Mobile' : 'Desktop',
      isMobile,
      isBot
    };
  }
}

/**
 * 时间范围丰富器
 */
export class TimeRangeEnricher implements AuditEventEnricher {
  name = 'time_range';

  async enrich(event: AuditEvent): Promise<Partial<AuditEvent>> {
    const timestamp = event.timestamp;
    const hour = timestamp.getHours();
    const dayOfWeek = timestamp.getDay();

    // 判断是否为工作时间（9:00-18:00，工作日）
    const isWorkHours = hour >= 9 && hour < 18 && dayOfWeek >= 1 && dayOfWeek <= 5;

    // 判断是否为异常时间（深夜或凌晨）
    const isUnusualTime = hour < 6 || hour >= 23;

    return {
      context: {
        ...event.context,
        timeInfo: {
          hour,
          dayOfWeek,
          isWorkHours,
          isUnusualTime,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone
        }
      }
    };
  }
}

/**
 * 会话上下文丰富器
 */
export class SessionContextEnricher implements AuditEventEnricher {
  private sessionHistory: Map<string, {
    firstSeen: Date;
    lastSeen: Date;
    eventCount: number;
    ipAddresses: Set<string>;
    userAgents: Set<string>;
  }> = new Map();

  name = 'session_context';

  async enrich(event: AuditEvent): Promise<Partial<AuditEvent>> {
    const sessionId = event.actor.sessionId;
    if (!sessionId) {
      return {};
    }

    const history = this.sessionHistory.get(sessionId);
    const now = new Date();

    if (!history) {
      // 新会话
      const newHistory = {
        firstSeen: now,
        lastSeen: now,
        eventCount: 1,
        ipAddresses: new Set(event.actor.ipAddress ? [event.actor.ipAddress] : []),
        userAgents: new Set(event.actor.userAgent ? [event.actor.userAgent] : [])
      };
      this.sessionHistory.set(sessionId, newHistory);

      return {
        context: {
          ...event.context,
          sessionInfo: {
            isFirstEvent: true,
            sessionDuration: 0,
            eventCount: 1,
            uniqueIPs: 1,
            uniqueUserAgents: 1,
            isNewSession: true
          }
        }
      };
    }

    // 更新现有会话
    history.lastSeen = now;
    history.eventCount++;
    if (event.actor.ipAddress) history.ipAddresses.add(event.actor.ipAddress);
    if (event.actor.userAgent) history.userAgents.add(event.actor.userAgent);

    const sessionDuration = now.getTime() - history.firstSeen.getTime();

    // 检测会话异常
    const hasMultipleIPs = history.ipAddresses.size > 1;
    const hasMultipleUserAgents = history.userAgents.size > 1;
    const isLongSession = sessionDuration > 24 * 60 * 60 * 1000; // 超过24小时

    return {
      context: {
        ...event.context,
        sessionInfo: {
          isFirstEvent: false,
          sessionDuration,
          eventCount: history.eventCount,
          uniqueIPs: history.ipAddresses.size,
          uniqueUserAgents: history.userAgents.size,
          isNewSession: false,
          hasMultipleIPs,
          hasMultipleUserAgents,
          isLongSession
        }
      }
    };
  }
}

/**
 * 操作链路追踪丰富器
 */
export class OperationTracerEnricher implements AuditEventEnricher {
  private operationChain: Map<string, {
    startTime: Date;
    events: string[];
    operationType: string;
  }> = new Map();

  name = 'operation_tracer';

  async enrich(event: AuditEvent): Promise<Partial<AuditEvent>> {
    const requestId = event.actor.requestId;
    if (!requestId) {
      return {};
    }

    const chain = this.operationChain.get(requestId);

    if (!chain) {
      // 新操作链路
      this.operationChain.set(requestId, {
        startTime: event.timestamp,
        events: [event.eventId],
        operationType: event.action
      });

      return {
        context: {
          ...event.context,
          operationTrace: {
            isRootOperation: true,
            operationDepth: 0,
            totalOperations: 1,
            operationDuration: 0
          }
        }
      };
    }

    // 更新现有操作链路
    chain.events.push(event.eventId);
    const duration = event.timestamp.getTime() - chain.startTime.getTime();

    return {
      context: {
        ...event.context,
        operationTrace: {
          isRootOperation: false,
          operationDepth: chain.events.length - 1,
          totalOperations: chain.events.length,
          operationDuration: duration
        },
        relatedEventIds: chain.events
      }
    };
  }
}

/**
 * 资源访问频率丰富器
 */
export class AccessFrequencyEnricher implements AuditEventEnricher {
  private accessHistory: Map<string, {
    count: number;
    firstAccess: Date;
    lastAccess: Date;
    accessors: Set<string>;
  }> = new Map();

  name = 'access_frequency';

  async enrich(event: AuditEvent): Promise<Partial<AuditEvent>> {
    const resourceKey = `${event.resource.type}:${event.resource.id ?? '*'}`;
    const accessorKey = event.actor.userId ?? event.actor.agentId ?? 'anonymous';

    const history = this.accessHistory.get(resourceKey);
    const now = new Date();

    if (!history) {
      this.accessHistory.set(resourceKey, {
        count: 1,
        firstAccess: now,
        lastAccess: now,
        accessors: new Set([accessorKey])
      });

      return {
        context: {
          ...event.context,
          accessFrequency: {
            accessCount: 1,
            isFirstAccess: true,
            uniqueAccessors: 1,
            timeSinceLastAccess: 0,
            accessRate: 0
          }
        }
      };
    }

    history.count++;
    history.lastAccess = now;
    history.accessors.add(accessorKey);

    const timeSinceLastAccess = now.getTime() - history.lastAccess.getTime();
    const timeSinceFirstAccess = now.getTime() - history.firstAccess.getTime();
    const accessRate = timeSinceFirstAccess > 0 ? (history.count / (timeSinceFirstAccess / 1000 / 60)) : 0; // 每分钟访问次数

    return {
      context: {
        ...event.context,
        accessFrequency: {
          accessCount: history.count,
          isFirstAccess: false,
          uniqueAccessors: history.accessors.size,
          timeSinceLastAccess,
          accessRate: Math.round(accessRate * 100) / 100
        }
      }
    };
  }
}

/**
 * 创建默认丰富器集合
 */
export function createDefaultEnrichers(): AuditEventEnricher[] {
  return [
    new IPLocationEnricher(),
    new UserAgentEnricher(),
    new TimeRangeEnricher(),
    new SessionContextEnricher(),
    new OperationTracerEnricher(),
    new AccessFrequencyEnricher()
  ];
}
