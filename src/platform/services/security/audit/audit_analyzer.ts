/**
 * 审计日志分析器
 * @module security/audit/audit_analyzer
 */

import { AuditEvent, EventQuery, AuditEventType } from './types.js';
import { IAuditStorage } from './audit_storage.js';
import { AuditQueryManager } from './audit_query.js';

/**
 * 异常检测结果接口
 */
export interface AnomalyDetectionResult {
  /** 异常 ID */
  id: string;
  /** 异常类型 */
  type: 'statistical' | 'behavioral' | 'pattern' | 'threshold';
  /** 异常严重程度 */
  severity: 'low' | 'medium' | 'high' | 'critical';
  /** 异常描述 */
  description: string;
  /** 检测时间 */
  detectedAt: Date;
  /** 相关事件 */
  relatedEvents: AuditEvent[];
  /** 异常分数 */
  score: number;
  /** 置信度 */
  confidence: number;
  /** 建议措施 */
  recommendations: string[];
}

/**
 * 行为分析结果接口
 */
export interface BehaviorAnalysisResult {
  /** 主体 ID */
  subjectId: string;
  /** 主体类型 */
  subjectType: 'user' | 'agent' | 'service';
  /** 分析时间段 */
  timeRange: {
    start: Date;
    end: Date;
  };
  /** 行为模式 */
  patterns: {
    /** 常规模式 */
    normal: string[];
    /** 异常模式 */
    abnormal: string[];
  };
  /** 行为分数 */
  behaviorScore: number;
  /** 风险评估 */
  riskAssessment: {
    level: 'low' | 'medium' | 'high' | 'critical';
    factors: string[];
  };
  /** 基线统计 */
  baselineStats: {
    avgEventsPerDay: number;
    avgUniqueResourcesPerDay: number;
    peakHours: number[];
    commonLocations: string[];
    commonActions: string[];
  };
}

/**
 * 风险评估结果接口
 */
export interface RiskAssessmentResult {
  /** 评估 ID */
  id: string;
  /** 评估时间 */
  assessedAt: Date;
  /** 整体风险级别 */
  overallRiskLevel: 'low' | 'medium' | 'high' | 'critical';
  /** 风险分数 */
  riskScore: number;
  /** 风险因素 */
  riskFactors: {
    /** 因素名称 */
    name: string;
    /** 因子权重 */
    weight: number;
    /** 因子分数 */
    score: number;
    /** 因子描述 */
    description: string;
  }[];
  /** 高风险主体 */
  highRiskSubjects: {
    id: string;
    type: string;
    score: number;
    reasons: string[];
  }[];
  /** 脆弱资源 */
  vulnerableResources: {
    type: string;
    id: string;
    attackCount: number;
    riskLevel: string;
  }[];
  /** 建议措施 */
  recommendations: string[];
}

/**
 * 预测分析结果接口
 */
export interface PredictionAnalysisResult {
  /** 预测 ID */
  id: string;
  /** 预测时间 */
  predictedAt: Date;
  /** 预测类型 */
  type: 'attack' | 'failure' | 'trend' | 'capacity';
  /** 预测描述 */
  description: string;
  /** 预测时间范围 */
  timeHorizon: {
    start: Date;
    end: Date;
  };
  /** 预测结果 */
  prediction: any;
  /** 置信度 */
  confidence: number;
  /** 建议行动 */
  suggestedActions: string[];
}

/**
 * 审计分析器
 */
export class AuditAnalyzer {
  private storage: IAuditStorage;
  private queryManager: AuditQueryManager;

  constructor(storage: IAuditStorage, queryManager: AuditQueryManager) {
    this.storage = storage;
    this.queryManager = queryManager;
  }

  /**
   * 异常检测
   */
  async detectAnomalies(query: EventQuery): Promise<AnomalyDetectionResult[]> {
    const events = await this.storage.query(query);
    const anomalies: AnomalyDetectionResult[] = [];

    // 统计异常检测
    const statisticalAnomalies = this.detectStatisticalAnomalies(events);
    anomalies.push(...statisticalAnomalies);

    // 行为异常检测
    const behavioralAnomalies = await this.detectBehavioralAnomalies(events);
    anomalies.push(...behavioralAnomalies);

    // 模式异常检测
    const patternAnomalies = this.detectPatternAnomalies(events);
    anomalies.push(...patternAnomalies);

    // 阈值异常检测
    const thresholdAnomalies = this.detectThresholdAnomalies(events);
    anomalies.push(...thresholdAnomalies);

    // 按严重程度和分数排序
    return anomalies.sort((a, b) => {
      const severityOrder = { critical: 4, high: 3, medium: 2, low: 1 };
      const severityDiff = severityOrder[b.severity] - severityOrder[a.severity];
      if (severityDiff !== 0) return severityDiff;
      return b.score - a.score;
    });
  }

  /**
   * 行为分析
   */
  async analyzeBehavior(
    subjectId: string,
    subjectType: 'user' | 'agent' | 'service',
    timeRange: { start: Date; end: Date }
  ): Promise<BehaviorAnalysisResult> {
    const query: EventQuery = {
      startTime: timeRange.start,
      endTime: timeRange.end
    };

    if (subjectType === 'user') {
      query.userId = subjectId;
    } else if (subjectType === 'agent') {
      query.agentId = subjectId;
    } else {
      query.serviceId = subjectId;
    }

    const events = await this.storage.query(query);

    // 分析行为模式
    const patterns = this.analyzeBehaviorPatterns(events);

    // 计算行为分数
    const behaviorScore = this.calculateBehaviorScore(events, patterns);

    // 风险评估
    const riskAssessment = this.assessBehaviorRisk(events, patterns);

    // 基线统计
    const baselineStats = this.calculateBaselineStats(events);

    return {
      subjectId,
      subjectType,
      timeRange,
      patterns,
      behaviorScore,
      riskAssessment,
      baselineStats
    };
  }

  /**
   * 风险评估
   */
  async assessRisk(query: EventQuery): Promise<RiskAssessmentResult> {
    const events = await this.storage.query(query);

    // 计算风险因素
    const riskFactors = this.calculateRiskFactors(events);

    // 计算总风险分数
    const riskScore = riskFactors.reduce((sum, factor) => {
      return sum + (factor.score * factor.weight);
    }, 0);

    // 确定整体风险级别
    const overallRiskLevel = this.getRiskLevel(riskScore);

    // 识别高风险主体
    const highRiskSubjects = await this.identifyHighRiskSubjects(events);

    // 识别脆弱资源
    const vulnerableResources = this.identifyVulnerableResources(events);

    // 生成建议
    const recommendations = this.generateRiskRecommendations(
      riskScore,
      riskFactors,
      highRiskSubjects,
      vulnerableResources
    );

    return {
      id: this.generateAnalysisId(),
      assessedAt: new Date(),
      overallRiskLevel,
      riskScore,
      riskFactors,
      highRiskSubjects,
      vulnerableResources,
      recommendations
    };
  }

  /**
   * 预测分析
   */
  async predict(query: EventQuery, predictionType: 'attack' | 'failure' | 'trend' | 'capacity'): Promise<PredictionAnalysisResult> {
    const now = new Date();
    const timeHorizon = {
      start: now,
      end: new Date(now.getTime() + 7 * 24 * 60 * 60 * 1000) // 预测未来7天
    };

    let prediction: any;
    let description: string;
    let confidence: number;
    let suggestedActions: string[] = [];

    switch (predictionType) {
      case 'attack':
        const attackPrediction = await this.predictAttacks(query);
        prediction = attackPrediction.data;
        description = attackPrediction.description;
        confidence = attackPrediction.confidence;
        suggestedActions = attackPrediction.actions;
        break;

      case 'failure':
        const failurePrediction = await this.predictFailures(query);
        prediction = failurePrediction.data;
        description = failurePrediction.description;
        confidence = failurePrediction.confidence;
        suggestedActions = failurePrediction.actions;
        break;

      case 'trend':
        const trendPrediction = await this.predictTrends(query);
        prediction = trendPrediction.data;
        description = trendPrediction.description;
        confidence = trendPrediction.confidence;
        suggestedActions = trendPrediction.actions;
        break;

      case 'capacity':
        const capacityPrediction = await this.predictCapacity(query);
        prediction = capacityPrediction.data;
        description = capacityPrediction.description;
        confidence = capacityPrediction.confidence;
        suggestedActions = capacityPrediction.actions;
        break;
    }

    return {
      id: this.generateAnalysisId(),
      predictedAt: now,
      type: predictionType,
      description,
      timeHorizon,
      prediction,
      confidence,
      suggestedActions
    };
  }

  /**
   * 统计异常检测
   */
  private detectStatisticalAnomalies(events: AuditEvent[]): AnomalyDetectionResult[] {
    const anomalies: AnomalyDetectionResult[] = [];

    // 按事件类型分组
    const typeGroups = new Map<string, AuditEvent[]>();
    for (const event of events) {
      if (!typeGroups.has(event.eventType)) {
        typeGroups.set(event.eventType, []);
      }
      typeGroups.get(event.eventType)!.push(event);
    }

    // 检测每种事件类型的异常
    for (const [eventType, typeEvents] of typeGroups.entries()) {
      if (typeEvents.length < 10) continue; // 样本太少

      // 计算统计量
      const timestamps = typeEvents.map(e => e.timestamp.getTime());
      const mean = timestamps.reduce((a, b) => a + b) / timestamps.length;
      const variance = timestamps.reduce((sum, t) => sum + Math.pow(t - mean, 2), 0) / timestamps.length;
      const stdDev = Math.sqrt(variance);

      // 检测超过3个标准差的异常点
      for (const event of typeEvents) {
        const zScore = Math.abs((event.timestamp.getTime() - mean) / stdDev);
        if (zScore > 3) {
          anomalies.push({
            id: this.generateAnalysisId(),
            type: 'statistical',
            severity: zScore > 5 ? 'critical' : 'high',
            description: `Unusual timing detected for ${eventType}`,
            detectedAt: new Date(),
            relatedEvents: [event],
            score: zScore,
            confidence: Math.min(zScore / 3, 1),
            recommendations: ['Investigate the unusual event timing', 'Check for automated attacks']
          });
        }
      }
    }

    return anomalies;
  }

  /**
   * 行为异常检测
   */
  private async detectBehavioralAnomalies(events: AuditEvent[]): Promise<AnomalyDetectionResult[]> {
    const anomalies: AnomalyDetectionResult[] = [];

    // 按用户分组
    const userGroups = new Map<string, AuditEvent[]>();
    for (const event of events) {
      if (event.actor.userId) {
        if (!userGroups.has(event.actor.userId)) {
          userGroups.set(event.actor.userId, []);
        }
        userGroups.get(event.actor.userId)!.push(event);
      }
    }

    // 检测每个用户的行为异常
    for (const [userId, userEvents] of userGroups.entries()) {
      if (userEvents.length < 20) continue;

      // 检测异常时间访问
      const unusualTimeEvents = userEvents.filter(e =>
        e.context?.timeInfo?.isUnusualTime
      );
      if (unusualTimeEvents.length > userEvents.length * 0.3) {
        anomalies.push({
          id: this.generateAnalysisId(),
          type: 'behavioral',
          severity: 'medium',
          description: `User ${userId} showing unusual time access pattern`,
          detectedAt: new Date(),
          relatedEvents: unusualTimeEvents.slice(0, 10),
          score: unusualTimeEvents.length / userEvents.length,
          confidence: 0.8,
          recommendations: ['Verify user identity', 'Check if user timezone changed']
        });
      }

      // 检测异常位置访问
      const unusualLocationEvents = userEvents.filter(e =>
        e.context?.location?.isUnusualLocation
      );
      if (unusualLocationEvents.length > 0) {
        anomalies.push({
          id: this.generateAnalysisId(),
          type: 'behavioral',
          severity: 'high',
          description: `User ${userId} accessing from unusual locations`,
          detectedAt: new Date(),
          relatedEvents: unusualLocationEvents,
          score: unusualLocationEvents.length,
          confidence: 0.9,
          recommendations: ['Verify user location', 'Enable MFA', 'Consider account lockdown']
        });
      }

      // 检测批量操作异常
      const bulkOperations = userEvents.filter(e => e.context?.bulkOperation);
      if (bulkOperations.length > 5) {
        anomalies.push({
          id: this.generateAnalysisId(),
          type: 'behavioral',
          severity: 'high',
          description: `User ${userId} performing unusual number of bulk operations`,
          detectedAt: new Date(),
          relatedEvents: bulkOperations,
          score: bulkOperations.length,
          confidence: 0.85,
          recommendations: ['Review bulk operation permissions', 'Monitor for data exfiltration']
        });
      }
    }

    return anomalies;
  }

  /**
   * 模式异常检测
   */
  private detectPatternAnomalies(events: AuditEvent[]): AnomalyDetectionResult[] {
    const anomalies: AnomalyDetectionResult[] = [];

    // 检测暴力破解模式
    const authFailures = events.filter(e => e.eventType === AuditEventType.AUTH_FAILURE);
    const failuresByUser = new Map<string, AuditEvent[]>();

    for (const failure of authFailures) {
      if (failure.actor.userId) {
        if (!failuresByUser.has(failure.actor.userId)) {
          failuresByUser.set(failure.actor.userId, []);
        }
        failuresByUser.get(failure.actor.userId)!.push(failure);
      }
    }

    for (const [userId, failures] of failuresByUser.entries()) {
      if (failures.length >= 5) {
        anomalies.push({
          id: this.generateAnalysisId(),
          type: 'pattern',
          severity: failures.length >= 10 ? 'critical' : 'high',
          description: `Potential brute force attack detected for user ${userId}`,
          detectedAt: new Date(),
          relatedEvents: failures,
          score: failures.length,
          confidence: 0.95,
          recommendations: ['Lock account temporarily', 'Notify user', 'Strengthen password policy']
        });
      }
    }

    // 检测权限提升模式
    const roleAssignments = events.filter(e => e.eventType === AuditEventType.RBAC_ROLE_ASSIGN);
    if (roleAssignments.length > 10) {
      anomalies.push({
        id: this.generateAnalysisId(),
        type: 'pattern',
        severity: 'medium',
        description: 'Unusual number of role assignments detected',
        detectedAt: new Date(),
        relatedEvents: roleAssignments,
        score: roleAssignments.length,
        confidence: 0.7,
        recommendations: ['Review role assignment logs', 'Verify authorization for each assignment']
      });
    }

    return anomalies;
  }

  /**
   * 阈值异常检测
   */
  private detectThresholdAnomalies(events: AuditEvent[]): AnomalyDetectionResult[] {
    const anomalies: AnomalyDetectionResult[] = [];

    // 检测高失败率
    const failures = events.filter(e => e.result === 'failure');
    const failureRate = failures.length / events.length;

    if (events.length >= 100 && failureRate > 0.3) {
      anomalies.push({
        id: this.generateAnalysisId(),
        type: 'threshold',
        severity: failureRate > 0.5 ? 'critical' : 'high',
        description: `High failure rate detected: ${(failureRate * 100).toFixed(1)}%`,
        detectedAt: new Date(),
        relatedEvents: failures.slice(0, 50),
        score: failureRate,
        confidence: 1.0,
        recommendations: ['Investigate root cause of failures', 'Check system health', 'Review recent changes']
      });
    }

    // 检测高风险事件激增
    const highRiskEvents = events.filter(e =>
      e.riskLevel === 'high' || e.riskLevel === 'critical'
    );

    if (highRiskEvents.length > events.length * 0.2) {
      anomalies.push({
        id: this.generateAnalysisId(),
        type: 'threshold',
        severity: 'critical',
        description: 'Unusual spike in high-risk events',
        detectedAt: new Date(),
        relatedEvents: highRiskEvents.slice(0, 50),
        score: highRiskEvents.length / events.length,
        confidence: 0.95,
        recommendations: ['Immediate security review required', 'Escalate to security team']
      });
    }

    return anomalies;
  }

  /**
   * 分析行为模式
   */
  private analyzeBehaviorPatterns(events: AuditEvent[]): {
    normal: string[];
    abnormal: string[];
  } {
    const normal: string[] = [];
    const abnormal: string[] = [];

    // 分析访问时间模式
    const workHoursEvents = events.filter(e => e.context?.timeInfo?.isWorkHours);
    if (workHoursEvents.length > events.length * 0.7) {
      normal.push('Primarily accesses during work hours');
    } else {
      abnormal.push('Significant access outside work hours');
    }

    // 分析位置模式
    const unusualLocationEvents = events.filter(e => e.context?.location?.isUnusualLocation);
    if (unusualLocationEvents.length === 0) {
      normal.push('Consistent access location');
    } else {
      abnormal.push('Access from unusual locations detected');
    }

    // 分析资源访问模式
    const resourceTypes = new Set(events.map(e => e.resource.type));
    if (resourceTypes.size <= 3) {
      normal.push('Focused resource access pattern');
    } else {
      abnormal.push('Broad resource access pattern');
    }

    return { normal, abnormal };
  }

  /**
   * 计算行为分数
   */
  private calculateBehaviorScore(
    events: AuditEvent[],
    patterns: { normal: string[]; abnormal: string[] }
  ): number {
    let score = 100;

    // 每个异常模式扣分
    score -= patterns.abnormal.length * 10;

    // 失败率扣分
    const failures = events.filter(e => e.result === 'failure').length;
    score -= (failures / events.length) * 30;

    // 高风险事件扣分
    const highRisk = events.filter(e => e.riskLevel === 'high' || e.riskLevel === 'critical').length;
    score -= (highRisk / events.length) * 20;

    return Math.max(0, Math.min(100, score));
  }

  /**
   * 评估行为风险
   */
  private assessBehaviorRisk(
    events: AuditEvent[],
    patterns: { normal: string[]; abnormal: string[] }
  ): {
    level: 'low' | 'medium' | 'high' | 'critical';
    factors: string[];
  } {
    const factors: string[] = [];
    let riskScore = 0;

    if (patterns.abnormal.includes('Significant access outside work hours')) {
      factors.push('Unusual access times');
      riskScore += 2;
    }

    if (patterns.abnormal.includes('Access from unusual locations detected')) {
      factors.push('Unusual access locations');
      riskScore += 3;
    }

    if (patterns.abnormal.includes('Broad resource access pattern')) {
      factors.push('Excessive resource access');
      riskScore += 2;
    }

    const failureRate = events.filter(e => e.result === 'failure').length / events.length;
    if (failureRate > 0.2) {
      factors.push('High failure rate');
      riskScore += 2;
    }

    let level: 'low' | 'medium' | 'high' | 'critical';
    if (riskScore >= 7) level = 'critical';
    else if (riskScore >= 5) level = 'high';
    else if (riskScore >= 3) level = 'medium';
    else level = 'low';

    return { level, factors };
  }

  /**
   * 计算基线统计
   */
  private calculateBaselineStats(events: AuditEvent[]): {
    avgEventsPerDay: number;
    avgUniqueResourcesPerDay: number;
    peakHours: number[];
    commonLocations: string[];
    commonActions: string[];
  } {
    // 计算每天事件数
    const eventsByDay = new Map<string, AuditEvent[]>();
    for (const event of events) {
      const day = event.timestamp.toISOString().split('T')[0];
      if (!eventsByDay.has(day)) {
        eventsByDay.set(day, []);
      }
      eventsByDay.get(day)!.push(event);
    }

    const avgEventsPerDay = events.length / eventsByDay.size;

    // 计算每小时事件分布
    const eventsByHour = new Map<number, number>();
    for (const event of events) {
      const hour = event.timestamp.getHours();
      eventsByHour.set(hour, (eventsByHour.get(hour) ?? 0) + 1);
    }

    const sortedHours = Array.from(eventsByHour.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 3)
      .map(e => e[0]);

    // 常见动作
    const actionCounts = new Map<string, number>();
    for (const event of events) {
      actionCounts.set(event.action, (actionCounts.get(event.action) ?? 0) + 1);
    }

    const commonActions = Array.from(actionCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(e => e[0]);

    // 每天唯一资源数
    let totalUniqueResources = 0;
    for (const dayEvents of eventsByDay.values()) {
      const uniqueResources = new Set(dayEvents.map(e => `${e.resource.type}:${e.resource.id}`));
      totalUniqueResources += uniqueResources.size;
    }

    return {
      avgEventsPerDay: Math.round(avgEventsPerDay),
      avgUniqueResourcesPerDay: Math.round(totalUniqueResources / eventsByDay.size),
      peakHours: sortedHours,
      commonLocations: [], // 需要从上下文中提取
      commonActions
    };
  }

  /**
   * 计算风险因素
   */
  private calculateRiskFactors(events: AuditEvent[]): RiskAssessmentResult['riskFactors'] {
    const factors: RiskAssessmentResult['riskFactors'] = [];

    // 失败率风险
    const failureRate = events.filter(e => e.result === 'failure').length / events.length;
    factors.push({
      name: 'failure_rate',
      weight: 0.3,
      score: failureRate * 100,
      description: `Failure rate: ${(failureRate * 100).toFixed(1)}%`
    });

    // 高风险事件风险
    const highRiskRate = events.filter(e =>
      e.riskLevel === 'high' || e.riskLevel === 'critical'
    ).length / events.length;
    factors.push({
      name: 'high_risk_events',
      weight: 0.25,
      score: highRiskRate * 100,
      description: `High-risk events: ${(highRiskRate * 100).toFixed(1)}%`
    });

    // 认证失败风险
    const authFailures = events.filter(e => e.eventType === AuditEventType.AUTH_FAILURE).length;
    factors.push({
      name: 'auth_failures',
      weight: 0.2,
      score: Math.min(authFailures * 10, 100),
      description: `${authFailures} authentication failures`
    });

    // 权限拒绝风险
    const permissionDenials = events.filter(e =>
      e.eventType.startsWith('rbac.') && e.result === 'failure'
    ).length;
    factors.push({
      name: 'permission_denials',
      weight: 0.15,
      score: Math.min(permissionDenials * 5, 100),
      description: `${permissionDenials} permission denials`
    });

    // 异常时间访问风险
    const unusualTimeAccess = events.filter(e => e.context?.timeInfo?.isUnusualTime).length;
    factors.push({
      name: 'unusual_time_access',
      weight: 0.1,
      score: Math.min(unusualTimeAccess * 2, 100),
      description: `${unusualTimeAccess} unusual time accesses`
    });

    return factors;
  }

  /**
   * 获取风险级别
   */
  private getRiskLevel(score: number): 'low' | 'medium' | 'high' | 'critical' {
    if (score >= 70) return 'critical';
    if (score >= 50) return 'high';
    if (score >= 30) return 'medium';
    return 'low';
  }

  /**
   * 识别高风险主体
   */
  private async identifyHighRiskSubjects(events: AuditEvent[]): Promise<{
    id: string;
    type: string;
    score: number;
    reasons: string[];
  }[]> {
    const subjectScores = new Map<string, { score: number; reasons: string[] }>();

    for (const event of events) {
      const subjectId = event.actor.userId ?? event.actor.agentId ?? event.actor.serviceId ?? 'system';
      const subjectType = event.actor.userId ? 'user' : event.actor.agentId ? 'agent' : 'service';

      if (!subjectScores.has(subjectId)) {
        subjectScores.set(subjectId, { score: 0, reasons: [] });
      }

      const subject = subjectScores.get(subjectId)!;

      if (event.result === 'failure') {
        subject.score += 5;
        subject.reasons.push('Multiple failures');
      }

      if (event.riskLevel === 'high' || event.riskLevel === 'critical') {
        subject.score += 10;
        subject.reasons.push('High-risk events');
      }

      if (event.eventType === AuditEventType.AUTH_FAILURE) {
        subject.score += 15;
        subject.reasons.push('Authentication failures');
      }
    }

    return Array.from(subjectScores.entries())
      .filter(([_, data]) => data.score >= 20)
      .map(([id, data]) => ({
        id,
        type: 'user', // 简化
        score: data.score,
        reasons: data.reasons
      }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 10);
  }

  /**
   * 识别脆弱资源
   */
  private identifyVulnerableResources(events: AuditEvent[]): {
    type: string;
    id: string;
    attackCount: number;
    riskLevel: string;
  }[] {
    const resourceAttacks = new Map<string, { type: string; count: number }>();

    for (const event of events) {
      if (event.result === 'failure' || event.riskLevel === 'high' || event.riskLevel === 'critical') {
        const key = `${event.resource.type}:${event.resource.id ?? '*'}`;
        if (!resourceAttacks.has(key)) {
          resourceAttacks.set(key, { type: event.resource.type, count: 0 });
        }
        resourceAttacks.get(key)!.count++;
      }
    }

    return Array.from(resourceAttacks.entries())
      .filter(([_, data]) => data.count >= 5)
      .map(([key, data]) => {
        const [type, id] = key.split(':');
        return {
          type,
          id,
          attackCount: data.count,
          riskLevel: data.count >= 20 ? 'critical' : data.count >= 10 ? 'high' : 'medium'
        };
      })
      .sort((a, b) => b.attackCount - a.attackCount)
      .slice(0, 10);
  }

  /**
   * 生成风险建议
   */
  private generateRiskRecommendations(
    riskScore: number,
    riskFactors: RiskAssessmentResult['riskFactors'],
    highRiskSubjects: any[],
    vulnerableResources: any[]
  ): string[] {
    const recommendations: string[] = [];

    if (riskScore >= 70) {
      recommendations.push('Critical risk level: Immediate action required');
    } else if (riskScore >= 50) {
      recommendations.push('High risk level: Prompt action recommended');
    }

    const failureFactor = riskFactors.find(f => f.name === 'failure_rate');
    if (failureFactor && failureFactor.score > 30) {
      recommendations.push('Investigate and address high failure rate');
    }

    const authFactor = riskFactors.find(f => f.name === 'auth_failures');
    if (authFactor && authFactor.score > 50) {
      recommendations.push('Review authentication mechanisms and policies');
    }

    if (highRiskSubjects.length > 0) {
      recommendations.push(`Review ${highRiskSubjects.length} high-risk subjects`);
    }

    if (vulnerableResources.length > 0) {
      recommendations.push(`Strengthen security for ${vulnerableResources.length} vulnerable resources`);
    }

    return recommendations;
  }

  /**
   * 预测攻击
   */
  private async predictAttacks(query: EventQuery): Promise<{
    data: any;
    description: string;
    confidence: number;
    actions: string[];
  }> {
    const recentEvents = await this.storage.query(query);
    const authFailures = recentEvents.filter(e => e.eventType === AuditEventType.AUTH_FAILURE);

    // 简化的预测逻辑
    const predictedAttacks = Math.ceil(authFailures.length * 1.5);

    return {
      data: {
        predictedAttacks,
        highRiskTargets: ['user', 'admin'],
        likelyAttackTypes: ['brute_force', 'credential_stuffing']
      },
      description: `Based on recent patterns, approximately ${predictedAttacks} attack attempts predicted in the next 7 days`,
      confidence: authFailures.length > 10 ? 0.8 : 0.5,
      actions: [
        'Strengthen authentication mechanisms',
        'Enable rate limiting',
        'Monitor for suspicious activity'
      ]
    };
  }

  /**
   * 预测失败
   */
  private async predictFailures(query: EventQuery): Promise<{
    data: any;
    description: string;
    confidence: number;
    actions: string[];
  }> {
    const recentEvents = await this.storage.query(query);
    const failures = recentEvents.filter(e => e.result === 'failure');

    const failureRate = failures.length / recentEvents.length;
    const predictedFailures = Math.ceil(recentEvents.length * failureRate * 1.2);

    return {
      data: {
        predictedFailures,
        failureRate: (failureRate * 100).toFixed(1) + '%',
        topFailureTypes: this.getTopFailureTypes(failures)
      },
      description: `Approximately ${predictedFailures} failures predicted in the next 7 days`,
      confidence: 0.7,
      actions: [
        'Review system health',
        'Address common failure patterns',
        'Implement preventive measures'
      ]
    };
  }

  /**
   * 预测趋势
   */
  private async predictTrends(query: EventQuery): Promise<{
    data: any;
    description: string;
    confidence: number;
    actions: string[];
  }> {
    const trendData = await this.queryManager.timeSeriesAnalysis(query, 'day');

    // 简单线性趋势预测
    const recentTrend = trendData.slice(-7);
    const avgGrowth = recentTrend.reduce((sum, day) => {
      const prevDay = trendData[trendData.indexOf(day) - 1];
      if (!prevDay) return sum;
      return sum + (day.count - prevDay.count);
    }, 0) / recentTrend.length;

    const predictedDailyVolume = recentTrend[recentTrend.length - 1].count + avgGrowth;

    return {
      data: {
        trend: avgGrowth > 0 ? 'increasing' : 'decreasing',
        predictedDailyVolume: Math.round(predictedDailyVolume),
        growthRate: avgGrowth.toFixed(1)
      },
      description: `Event volume is ${avgGrowth > 0 ? 'increasing' : 'decreasing'} with an average change of ${avgGrowth.toFixed(1)} events per day`,
      confidence: 0.6,
      actions: avgGrowth > 20 ? ['Plan for increased capacity', 'Monitor performance'] : []
    };
  }

  /**
   * 预测容量
   */
  private async predictCapacity(query: EventQuery): Promise<{
    data: any;
    description: string;
    confidence: number;
    actions: string[];
  }> {
    const stats = await this.storage.getStats();
    const trendData = await this.queryManager.timeSeriesAnalysis(query, 'day');

    const recentAvg = trendData.slice(-7).reduce((sum, day) => sum + day.count, 0) / 7;
    const projectedDailyGrowth = recentAvg * 0.1; // 假设10%增长率

    return {
      data: {
        currentCapacity: stats.totalEvents,
        projectedGrowth: Math.round(projectedDailyGrowth),
        daysUntilFull: stats.totalEvents > 0 ? Math.round(100000 / stats.totalEvents) : 0
      },
      description: `At current growth rate, storage capacity may be reached in approximately ${Math.round(100000 / stats.totalEvents)} days`,
      confidence: 0.65,
      actions: [
        'Monitor storage usage',
        'Plan for capacity expansion',
        'Consider implementing archiving policies'
      ]
    };
  }

  /**
   * 获取主要失败类型
   */
  private getTopFailureTypes(failures: AuditEvent[]): string[] {
    const typeCounts = new Map<string, number>();
    for (const failure of failures) {
      typeCounts.set(failure.eventType, (typeCounts.get(failure.eventType) ?? 0) + 1);
    }

    return Array.from(typeCounts.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(e => e[0]);
  }

  /**
   * 生成分析 ID
   */
  private generateAnalysisId(): string {
    return `analysis:${Date.now()}:${Math.random().toString(36).substring(2, 15)}`;
  }
}

/**
 * 创建审计分析器
 */
export function createAuditAnalyzer(
  storage: IAuditStorage,
  queryManager: AuditQueryManager
): AuditAnalyzer {
  return new AuditAnalyzer(storage, queryManager);
}
