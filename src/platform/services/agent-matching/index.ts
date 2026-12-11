// @ts-nocheck
/**
 * 智能体匹配服务
 *
 * 帮助 Root 智能体为任务匹配合适的智能体
 */

import { readFile } from "node:fs/promises";
import path from "node:path";

/**
 * 智能体匹配服务类
 */
export class AgentMatchingService {
  /**
   * @param {object} runtime - Runtime 实例
   */
  constructor(runtime) {
    this.runtime = runtime;
    this.matchHistory = new Map(); // agentId -> { matches: [], wins: number }
  }

  /**
   * 为任务匹配合适的智能体
   * @param {object} taskRequirements - 任务需求
   * @returns {Promise<object>} 匹配结果
   */
  async matchAgent(taskRequirements) {
    const {
      taskDescription,
      requiredSkills = [],
      difficulty = 3,
      preferences = {}
    } = taskRequirements;

    // 1. 提取任务特征
    const taskFeatures = await this._extractTaskFeatures(taskDescription);

    // 2. 获取所有可用智能体
    const availableAgents = await this._getAvailableAgents();

    if (availableAgents.length === 0) {
      return {
        bestMatch: null,
        alternatives: [],
        reasoning: '没有可用的智能体',
        suggestion: 'create_new'
      };
    }

    // 3. 为每个智能体计算匹配分数
    const scoredAgents = await Promise.all(
      availableAgents.map(async agent => {
        const profile = await this._getAgentProfile(agent.id);
        return {
          agent,
          profile,
          score: await this._calculateMatchScore(agent, profile, {
            taskFeatures,
            requiredSkills,
            difficulty,
            preferences
          })
        };
      })
    );

    // 4. 排序（按总分）
    scoredAgents.sort((a, b) => b.score.total - a.score.total);

    // 5. 返回结果
    const bestMatch = scoredAgents[0];
    const alternatives = scoredAgents.slice(1, 4);

    return {
      bestMatch: {
        agent: this._serializeAgent(bestMatch.agent),
        profile: this._summarizeProfile(bestMatch.profile),
        score: bestMatch.score
      },
      alternatives: alternatives.map(a => ({
        agent: this._serializeAgent(a.agent),
        score: a.score,
        reasoning: this._generateScoreReasoning(a.score)
      })),
      reasoning: this._generateReasoning(bestMatch),
      suggestion: bestMatch.score.total >= 50 ? 'reuse' : 'create_new'
    };
  }

  /**
   * 计算匹配分数
   * @private
   */
  async _calculateMatchScore(agent, profile, requirements) {
    let scores = {
      skillMatch: 0,        // 技能匹配度 (0-40分)
      experienceMatch: 0,    // 经验匹配度 (0-25分)
      workloadScore: 0,      // 负载分数 (0-20分)
      performanceScore: 0,   // 性能分数 (0-15分)
      total: 0
    };

    // 1. 技能匹配度 (40分)
    if (profile && profile.skills) {
      for (const skill of requirements.requiredSkills) {
        const skillLevel = await this._getSkillLevel(profile, skill);
        scores.skillMatch += Math.min(skillLevel, 40 / requirements.requiredSkills.length);
      }

      // 任务特征与专业领域匹配
      if (profile.domains) {
        for (const feature of requirements.taskFeatures) {
          const domainScore = await this._getDomainScore(profile, feature);
          scores.skillMatch += Math.min(domainScore / 10, 10);
        }
      }
    } else {
      // 没有档案时，从角色推断
      const inferredScore = await this._inferSkillScore(agent, requirements);
      scores.skillMatch = inferredScore;
    }

    // 2. 经验匹配度 (25分)
    if (profile && profile.successCases) {
      const relevantCases = profile.successCases.filter(
        cases => cases.difficulty >= requirements.difficulty - 1
      );
      scores.experienceMatch = Math.min(relevantCases.length * 5, 25);
    } else {
      // 从记忆系统推断
      const experienceScore = await this._inferExperienceScore(agent, requirements);
      scores.experienceMatch = experienceScore;
    }

    // 3. 负载分数 (20分) - 负载越低分数越高
    const queueDepth = this.runtime.bus.getQueueDepth(agent.id);
    scores.workloadScore = Math.max(20 - queueDepth * 5, 0);

    // 4. 性能分数 (15分) - 基于历史成功率
    if (profile && profile.metrics && profile.metrics.successRate) {
      scores.performanceScore = profile.metrics.successRate * 15;
    } else {
      const perfScore = await this._inferPerformanceScore(agent);
      scores.performanceScore = perfScore;
    }

    // 5. 计算总分
    scores.total = scores.skillMatch + scores.experienceMatch +
                  scores.workloadScore + scores.performanceScore;

    return scores;
  }

  /**
   * 获取技能等级
   * @private
   */
  async _getSkillLevel(profile, skillName) {
    if (!profile.skills) return 0;

    // 精确匹配
    if (profile.skills[skillName]) {
      return profile.skills[skillName];
    }

    // 模糊匹配
    for (const [skill, level] of Object.entries(profile.skills)) {
      if (skill.includes(skillName) || skillName.includes(skill)) {
        return level * 0.8; // 模糊匹配打8折
      }
    }

    return 0;
  }

  /**
   * 获取领域分数
   * @private
   */
  async _getDomainScore(profile, feature) {
    if (!profile.domains) return 0;

    // 精确匹配
    if (profile.domains[feature]) {
      return profile.domains[feature];
    }

    // 模糊匹配
    for (const [domain, score] of Object.entries(profile.domains)) {
      if (domain.includes(feature) || feature.includes(domain)) {
        return score * 0.8;
      }
    }

    return 0;
  }

  /**
   * 从角色推断技能分数
   * @private
   */
  async _inferSkillScore(agent, requirements) {
    const roleName = agent.roleName || '';
    let score = 0;

    // 基于角色名称的基础评分
    const roleSkillMap = {
      '程序': { '编程': 60, '开发': 60, 'JavaScript': 50, 'Python': 50 },
      '开发': { '编程': 60, '开发': 60, 'JavaScript': 50, 'Python': 50 },
      '设计': { '设计': 60, 'UI': 55, 'UX': 55 },
      '测试': { '测试': 60, '质量保证': 55 },
      '产品': { '产品': 60, '需求分析': 55 },
      '运维': { '运维': 60, '部署': 55, 'Linux': 50 }
    };

    for (const [keyword, skills] of Object.entries(roleSkillMap)) {
      if (roleName.includes(keyword)) {
        for (const reqSkill of requirements.requiredSkills) {
          if (skills[reqSkill]) {
            score += skills[reqSkill] / requirements.requiredSkills.length;
          }
        }
        break;
      }
    }

    return Math.min(score, 40);
  }

  /**
   * 从记忆推断经验分数
   * @private
   */
  async _inferExperienceScore(agent, requirements) {
    if (!this.runtime.memorySystem) return 0;

    try {
      const experiences = await this.runtime.memorySystem.query(agent.id, {
        days: 30,
        includeContent: false
      });

      if (!experiences) return 0;

      // 统计相关经验
      let relevantCount = 0;
      for (const exp of experiences) {
        if (exp.tags && exp.tags.some(tag => requirements.requiredSkills.includes(tag))) {
          relevantCount++;
        }
      }

      return Math.min(relevantCount * 3, 25);
    } catch (error) {
      return 0;
    }
  }

  /**
   * 推断性能分数
   * @private
   */
  async _inferPerformanceScore(agent) {
    if (!this.runtime.memorySystem) return 10; // 默认分数

    try {
      const experiences = await this.runtime.memorySystem.query(agent.id, {
        days: 30,
        includeContent: false
      });

      if (!experiences || experiences.length === 0) return 10;

      const successCount = experiences.filter(e => e.type === 'success').length;
      const totalCount = experiences.length;
      const successRate = successCount / totalCount;

      return successRate * 15;
    } catch (error) {
      return 10;
    }
  }

  /**
   * 提取任务特征
   * @private
   */
  async _extractTaskFeatures(taskDescription) {
    const features = [];
    const keywords = {
      '前端开发': ['前端', '界面', 'UI', 'React', 'Vue', 'Angular', '网页'],
      '后端开发': ['后端', 'API', '服务端', 'Node.js', 'Python', 'Java', '接口'],
      '数据库': ['数据库', 'SQL', 'MongoDB', 'MySQL', 'Redis', '查询', '存储'],
      '性能优化': ['性能', '优化', '速度', '效率', '缓存', '压缩'],
      '测试': ['测试', '质量', 'bug', '调试', '单元测试', '集成测试'],
      '设计': ['设计', 'UI', 'UX', '原型', '界面设计', '交互'],
      '文档': ['文档', '说明', '手册', '注释', 'Readme'],
      '部署': ['部署', '发布', '上线', 'CI/CD', 'Docker']
    };

    const desc = taskDescription.toLowerCase();
    for (const [feature, words] of Object.entries(keywords)) {
      if (words.some(word => desc.includes(word.toLowerCase()))) {
        features.push(feature);
      }
    }

    return features;
  }

  /**
   * 获取可用智能体
   * @private
   */
  async _getAvailableAgents() {
    const agents = [];

    for (const [agentId, agentMeta] of this.runtime._agentMetaById) {
      // 跳过系统智能体
      if (agentId === 'root' || agentId === 'user') continue;

      // 只考虑 root 的直接子智能体
      if (agentMeta.parentAgentId !== 'root') continue;

      // 检查智能体是否活跃
      const agent = this.runtime._agents.get(agentId);
      if (!agent) continue;

      const orgMeta = this.runtime.org.getAgent(agentId);
      if (orgMeta && orgMeta.status === 'terminated') continue;

      agents.push(agent);
    }

    return agents;
  }

  /**
   * 获取智能体档案
   * @private
   */
  async _getAgentProfile(agentId) {
    // 优先从记忆系统读取
    if (this.runtime.memorySystem) {
      try {
        const profileData = await this.runtime.memorySystem.getProfile(agentId);
        if (profileData && profileData.skills) {
          return this._parseCapabilityProfile(profileData, agentId);
        }
      } catch (error) {
        // 继续使用降级方案
      }
    }

    // 降级：从运行时信息推断
    return await this._inferCapabilityProfile(agentId);
  }

  /**
   * 解析能力档案
   * @private
   */
  async _parseCapabilityProfile(profileData, agentId) {
    const profile = {
      skills: {},
      domains: {},
      successCases: [],
      metrics: {}
    };

    // 解析技能部分
    if (profileData.skills) {
      const skillRegex = /###\s+([^\n]+)\s*\n[^*]*\*?熟练度\*?:\s*(\d+)/gi;
      let match;
      while ((match = skillRegex.exec(profileData.skills)) !== null) {
        const [, skill, level] = match;
        profile.skills[skill.trim()] = parseInt(level);
      }

      // 解析工具表
      const toolRegex = /\|\s*([^|]+)\s*\|\s*([^|]+)\s*\|\s*([^|]+)\s*\|/g;
      const lines = profileData.skills.split('\n');
      for (const line of lines) {
        if (line.includes('|')) {
          const parts = line.split('|').map(p => p.trim());
          if (parts.length >= 4 && parts[0] === '') {
            const toolName = parts[1];
            const proficiency = parts[2];
            if (proficiency && proficiency !== '熟练度') {
              const level = this._proficiencyToNumber(proficiency);
              if (level > 0) {
                profile.skills[toolName] = level;
              }
            }
          }
        }
      }
    }

    // 解析专业领域
    if (profileData.skills) {
      const domainRegex = /-?\s*\*\*([^*]+)\*\*:\s*(?:专家|高级|中级|初级)?\s*\(?:(\d+)分\)?/g;
      let match;
      while ((match = domainRegex.exec(profileData.skills)) !== null) {
        const [, domain, score] = match;
        if (score) {
          profile.domains[domain.trim()] = parseInt(score);
        }
      }
    }

    // 从经历中提取成功案例
    if (this.runtime.memorySystem) {
      try {
        const experiences = await this.runtime.memorySystem.query(agentId, {
          type: 'success',
          days: 30,
          minImportance: 60,
          includeContent: false
        });

        if (experiences) {
          profile.successCases = experiences.map(exp => ({
            taskId: exp.id,
            difficulty: this._estimateDifficultyFromImportance(exp.importance),
            date: exp.date
          }));
        }
      } catch (error) {
        // 忽略错误
      }
    }

    // 从经历中计算性能指标
    if (this.runtime.memorySystem) {
      try {
        const allExperiences = await this.runtime.memorySystem.query(agentId, {
          days: 30,
          includeContent: false
        });

        if (allExperiences && allExperiences.length > 0) {
          const successCount = allExperiences.filter(e => e.type === 'success').length;
          profile.metrics.successRate = successCount / allExperiences.length;
          profile.metrics.taskCount = allExperiences.length;
        }
      } catch (error) {
        // 忽略错误
      }
    }

    return profile;
  }

  /**
   * 将熟练度转换为数字
   * @private
   */
  _proficiencyToNumber(proficiency) {
    const map = {
      '专家': 95,
      '高级': 80,
      '中级': 60,
      '初级': 40,
      '入门': 20
    };
    return map[proficiency] || 0;
  }

  /**
   * 从重要性推断难度
   * @private
   */
  _estimateDifficultyFromImportance(importance) {
    if (importance >= 80) return 5;
    if (importance >= 60) return 4;
    if (importance >= 40) return 3;
    if (importance >= 20) return 2;
    return 1;
  }

  /**
   * 推断能力档案（降级方案）
   * @private
   */
  async _inferCapabilityProfile(agentId) {
    const agent = this.runtime._agents.get(agentId);
    if (!agent) return null;

    const profile = {
      skills: {},
      domains: {},
      successCases: [],
      metrics: {}
    };

    // 从角色名称推断基础能力
    const roleName = agent.roleName || '';
    if (roleName.includes('程序') || roleName.includes('开发')) {
      profile.skills['编程'] = 60;
      profile.skills['问题分析'] = 50;
      profile.domains['开发'] = 60;
    } else if (roleName.includes('设计')) {
      profile.skills['设计'] = 60;
      profile.domains['设计'] = 60;
    } else if (roleName.includes('测试')) {
      profile.skills['测试'] = 60;
      profile.domains['质量保证'] = 60;
    }

    return profile;
  }

  /**
   * 序列化智能体信息
   * @private
   */
  _serializeAgent(agent) {
    const meta = this.runtime._agentMetaById.get(agent.id);
    return {
      id: agent.id,
      agentName: meta?.agentName || agent.agentName,
      roleName: agent.roleName,
      roleId: agent.roleId,
      queueDepth: this.runtime.bus.getQueueDepth(agent.id)
    };
  }

  /**
   * 总结档案信息
   * @private
   */
  _summarizeProfile(profile) {
    if (!profile) return null;

    return {
      topSkills: Object.entries(profile.skills || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([skill, level]) => ({ skill, level })),
      topDomains: Object.entries(profile.domains || {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([domain, score]) => ({ domain, score })),
      successRate: profile.metrics?.successRate || 0,
      taskCount: profile.metrics?.taskCount || 0
    };
  }

  /**
   * 生成选择理由
   * @private
   */
  _generateReasoning(matchedAgent) {
    if (!matchedAgent) return '没有找到匹配的智能体';

    const { score } = matchedAgent;
    const reasons = [];

    if (score.skillMatch > 30) {
      reasons.push(`技能匹配度高 (${score.skillMatch.toFixed(0)}分)`);
    }

    if (score.experienceMatch > 15) {
      reasons.push(`有相关经验 (${score.experienceMatch.toFixed(0)}分)`);
    }

    if (score.workloadScore > 15) {
      reasons.push(`当前负载低 (${score.workloadScore.toFixed(0)}分)`);
    }

    if (score.performanceScore > 12) {
      reasons.push(`历史表现好 (${score.performanceScore.toFixed(0)}分)`);
    }

    return reasons.length > 0
      ? reasons.join(', ')
      : `综合评分 ${score.total.toFixed(0)}分`;
  }

  /**
   * 生成分数说明
   * @private
   */
  _generateScoreReasoning(score) {
    return `总分${score.total.toFixed(0)}分 (技能:${score.skillMatch.toFixed(0)}, 经验:${score.experienceMatch.toFixed(0)}, 负载:${score.workloadScore.toFixed(0)}, 表现:${score.performanceScore.toFixed(0)})`;
  }

  /**
   * 记录匹配结果
   * @param {string} agentId - 智能体ID
   * @param {object} outcome - 结果
   */
  recordMatchOutcome(agentId, outcome) {
    if (!this.matchHistory.has(agentId)) {
      this.matchHistory.set(agentId, { matches: [], wins: 0 });
    }

    const history = this.matchHistory.get(agentId);
    history.matches.push({
      timestamp: Date.now(),
      outcome
    });

    if (outcome.success) {
      history.wins++;
    }
  }

  /**
   * 获取匹配统计
   * @param {string} agentId - 智能体ID
   */
  getMatchStats(agentId) {
    const history = this.matchHistory.get(agentId);
    if (!history) {
      return null;
    }

    const recentMatches = history.matches.slice(-10); // 最近10次
    const recentWins = recentMatches.filter(m => m.outcome.success).length;

    return {
      totalMatches: history.matches.length,
      totalWins: history.wins,
      recentMatches: recentMatches.length,
      recentWins,
      winRate: history.wins / history.matches.length,
      recentWinRate: recentWins / recentMatches.length
    };
  }
}

export default AgentMatchingService;
