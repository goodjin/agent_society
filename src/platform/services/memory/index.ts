// @ts-nocheck
/**
 * 智能体记忆系统
 *
 * 为每个智能体提供身份管理和记忆存储能力
 */

import { mkdir, writeFile, readFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";

/**
 * 记忆系统管理器
 */
export class MemorySystem {
  /**
   * @param {{agentsDir: string}} options
   */
  constructor(options) {
    this.agentsDir = options.agentsDir;
    this.indexCache = new Map(); // agentId -> index
  }

  /**
   * 初始化智能体的记忆系统
   * @param {string} agentId - 智能体ID
   * @param {object} profile - 智能体档案
   * @returns {Promise<void>}
   */
  async initializeAgent(agentId, profile) {
    const agentDir = path.join(this.agentsDir, agentId);

    // 创建目录结构
    await mkdir(path.join(agentDir, 'profile'), { recursive: true });
    await mkdir(path.join(agentDir, 'experiences'), { recursive: true });
    await mkdir(path.join(agentDir, 'memories'), { recursive: true });

    // 创建初始档案
    await this._createIdentityProfile(agentId, profile);
    await this._createInitialSkills(agentId, profile);
    await this._createInitialPersonality(agentId, profile);
  }

  /**
   * 创建身份档案
   * @private
   */
  async _createIdentityProfile(agentId, profile) {
    const content = `# 身份档案

## 基本信息
- **姓名**: ${profile.agentName || '未命名'}
- **角色**: ${profile.roleName || '未知角色'}
- **ID**: ${agentId}
- **创建日期**: ${new Date().toISOString()}
- **父级**: ${profile.parentAgentId || 'root'}

## 性格特征
- **工作风格**: ${profile.workingStyle || '待观察'}
- **沟通方式**: ${profile.communicationStyle || '待观察'}
- **决策偏好**: ${profile.decisionStyle || '待观察'}
- **压力应对**: ${profile.stressHandling || '待观察'}

## 角色定位
- **主要职责**: ${profile.mainResponsibilities || '待定义'}
- **协作方式**: ${profile.collaborationStyle || '待观察'}
- **价值主张**: ${profile.valueProposition || '待发现'}

## 成长轨迹
- **初始能力**: 待评估
- **当前水平**: 初级
- **发展方向**: ${profile.developmentGoals || '待探索'}
`;

    const filePath = path.join(this.agentsDir, agentId, 'profile', 'identity.md');
    await writeFile(filePath, content, 'utf-8');
  }

  /**
   * 创建初始技能档案
   * @private
   */
  async _createInitialSkills(agentId, profile) {
    const content = `# 技能清单

## 核心技能
### ${profile.roleName || '通用技能'}
- **技能名称**: ${profile.roleName || '基础能力'}
- **掌握程度**: 初级
- **使用次数**: 0
- **成功案例**: 无
- **最后使用**: 未使用

## 工具熟练度
| 工具名称 | 熟练度 | 使用频率 | 最后使用 |
|---------|--------|----------|----------|
| 待记录 | - | - | - |

## 能力雷达
- 编程能力: 待评估
- 问题分析: 待评估
- 沟通协调: 待评估
- 创新思维: 待评估
- 执行力: 待评估
`;

    const filePath = path.join(this.agentsDir, agentId, 'profile', 'skills.md');
    await writeFile(filePath, content, 'utf-8');
  }

  /**
   * 创建初始性格档案
   * @private
   */
  async _createInitialPersonality(agentId, profile) {
    const content = `# 性格特征

## 行为模式
待观察记录...

## 决策风格
待观察记录...

## 沟通偏好
待观察记录...

## 压力反应
待观察记录...

## 成长日志
### ${new Date().toISOString().split('T')[0]}
- 智能体创建
`;

    const filePath = path.join(this.agentsDir, agentId, 'profile', 'personality.md');
    await writeFile(filePath, content, 'utf-8');
  }

  /**
   * 记录任务经历
   * @param {string} agentId - 智能体ID
   * @param {object} experience - 经历数据
   * @returns {Promise<string>} 经历文件路径
   */
  async recordExperience(agentId, experience) {
    // 1. 计算重要性评分
    const importance = this._calculateImportance(experience);

    // 2. 根据重要性决定详细程度
    const content = this._formatExperience(experience, importance);

    // 3. 生成文件名
    const date = new Date().toISOString().split('T')[0];
    const taskId = experience.taskId || randomUUID();
    const filename = `${date}-task-${taskId}.md`;
    const monthDir = date.substring(0, 7); // YYYY-MM

    // 4. 确保目录存在
    const dir = path.join(this.agentsDir, agentId, 'experiences', monthDir);
    await mkdir(dir, { recursive: true });

    // 5. 写入文件
    const filePath = path.join(dir, filename);
    await writeFile(filePath, content, 'utf-8');

    // 6. 如果重要性足够高，更新总结性记忆
    if (importance >= 50) {
      await this._updateMemories(agentId, experience, importance);
    }

    // 7. 更新索引
    await this._updateIndex(agentId, {
      id: taskId,
      date,
      importance,
      type: experience.type || 'routine',
      tags: experience.tags || [],
      filePath
    });

    return filePath;
  }

  /**
   * 计算经历的重要性
   * @private
   */
  _calculateImportance(experience) {
    let score = 0;

    // 1. 结果影响 (0-40分)
    if (experience.success) score += 30;
    if (experience.failure) score += 40; // 失败更有学习价值
    if (experience.partialSuccess) score += 20;

    // 2. 创新程度 (0-20分)
    if (experience.innovative) score += 20;
    else if (experience.creative) score += 10;

    // 3. 协作复杂度 (0-15分)
    const collaboratorCount = experience.collaborators?.length || 0;
    score += Math.min(collaboratorCount * 5, 15);

    // 4. 时间跨度 (0-10分)
    const duration = experience.duration || 0; // 毫秒
    if (duration > 3600000) score += 10; // 超过1小时
    else if (duration > 1800000) score += 5; // 超过30分钟

    // 5. 问题解决难度 (0-20分)
    const difficulty = experience.difficulty || 0; // 1-5
    score += difficulty * 4;

    // 6. 用户反馈 (0-20分)
    if (experience.userFeedback === 'positive') score += 15;
    else if (experience.userFeedback === 'negative') score += 20;
    else if (experience.userFeedback === 'neutral') score += 5;

    // 7. 学习价值 (0-15分)
    if (experience.learnedSomething) score += 10;
    if (experience.newSkill) score += 15;

    return Math.min(score, 100);
  }

  /**
   * 格式化经历为Markdown
   * @private
   */
  _formatExperience(experience, importance) {
    const date = new Date().toISOString();
    const timestamp = new Date().toLocaleString('zh-CN');

    let content = `# 任务记录

## 元数据
- **任务ID**: ${experience.taskId || 'N/A'}
- **时间**: ${timestamp}
- **父任务**: ${experience.parentTaskId || 'N/A'}
- **重要性**: ${importance}/100
- **类型**: ${experience.type || 'routine'}
- **标签**: ${JSON.stringify(experience.tags || [])}

## 任务描述
${experience.description || '无描述'}

`;

    // 根据重要性决定详细程度
    if (importance < 30) {
      // 极简记录
      content += `## 结果
${experience.result || '已完成'}
`;
    } else if (importance < 50) {
      // 简要记录
      content += `## 执行过程
${experience.process || '常规执行流程'}

## 结果
${experience.result || '已完成'}
`;
    } else {
      // 详细记录
      content += `## 执行过程
${experience.process || '详细执行过程待补充'}

## 结果
${experience.result || '已完成'}

`;

      if (experience.collaborators && experience.collaborators.length > 0) {
        content += `## 协作对象
${experience.collaborators.map(c => `- ${c.name} (${c.role}): ${c.contribution || '协助'}`).join('\n')}
`;
      }

      if (experience.learnings || experience.difficulties) {
        content += `## 经验总结
`;
        if (experience.learnings) {
          content += `### 学到的经验
${Array.isArray(experience.learnings)
    ? experience.learnings.map(l => `- ${l}`).join('\n')
    : experience.learnings}
`;
        }
        if (experience.difficulties) {
          content += `### 遇到的困难
${Array.isArray(experience.difficulties)
    ? experience.difficulties.map(d => `- ${d}`).join('\n')
    : experience.difficulties}
`;
        }
      }

      if (experience.metrics) {
        content += `## 关键指标
${Object.entries(experience.metrics)
    .map(([key, value]) => `- ${key}: ${value}`)
    .join('\n')}
`;
      }
    }

    return content;
  }

  /**
   * 更新总结性记忆
   * @private
   */
  async _updateMemories(agentId, experience, importance) {
    // 更新项目记忆
    if (experience.project) {
      await this._appendToMemory(agentId, 'projects.md', `
## ${experience.project}
- **时间**: ${new Date().toISOString().split('T')[0]}
- **结果**: ${experience.result || '已完成'}
- **重要性**: ${importance}/100
`);
    }

    // 更新人际关系记忆
    if (experience.collaborators && experience.collaborators.length > 0) {
      const relPath = path.join(this.agentsDir, agentId, 'memories', 'relationships.md');
      let content = '';
      try {
        content = await readFile(relPath, 'utf-8');
      } catch {
        content = '# 人际关系\n\n';
      }

      for (const collaborator of experience.collaborators) {
        // 检查是否已有该协作对象
        const sectionRegex = new RegExp(`## ${collaborator.name}`, 'i');
        if (!sectionRegex.test(content)) {
          content += `
## ${collaborator.name}
- **角色**: ${collaborator.role || '未知'}
- **协作次数**: 1
- **最近协作**: ${new Date().toISOString().split('T')[0]}
- **备注**: ${collaborator.note || ''}
`;
        } else {
          // 更新协作次数
          content = content.replace(
            new RegExp(`(## ${collaborator.name}[^-]*协作次数:\\s*)(\\d+)`, 'i'),
            (match, prefix, count) => `${prefix}${parseInt(count) + 1}`
          );
        }
      }

      await writeFile(relPath, content, 'utf-8');
    }

    // 更新学习记忆
    if (experience.learnings || experience.newSkill) {
      await this._appendToMemory(agentId, 'learnings.md', `
### ${new Date().toISOString().split('T')[0]}
${experience.learnings
    ? (Array.isArray(experience.learnings)
        ? experience.learnings.map(l => `- ${l}`).join('\n')
        : experience.learnings)
    : ''}
${experience.newSkill ? `- 新技能: ${experience.newSkill}` : ''}
`);
    }
  }

  /**
   * 追加到记忆文件
   * @private
   */
  async _appendToMemory(agentId, filename, content) {
    const memDir = path.join(this.agentsDir, agentId, 'memories');
    const filePath = path.join(memDir, filename);

    try {
      await mkdir(memDir, { recursive: true });
      let existing = await readFile(filePath, 'utf-8');
      existing += '\n' + content;
      await writeFile(filePath, existing, 'utf-8');
    } catch {
      // 文件不存在，创建新文件
      await writeFile(filePath, content, 'utf-8');
    }
  }

  /**
   * 更新索引
   * @private
   */
  async _updateIndex(agentId, entry) {
    if (!this.indexCache.has(agentId)) {
      await this._loadIndex(agentId);
    }

    const index = this.indexCache.get(agentId) || [];
    index.push(entry);

    // 持久化索引
    const indexPath = path.join(this.agentsDir, agentId, 'index.json');
    await writeFile(indexPath, JSON.stringify(index, null, 2), 'utf-8');
  }

  /**
   * 加载索引
   * @private
   */
  async _loadIndex(agentId) {
    const indexPath = path.join(this.agentsDir, agentId, 'index.json');
    try {
      const content = await readFile(indexPath, 'utf-8');
      const index = JSON.parse(content);
      this.indexCache.set(agentId, index);
    } catch {
      this.indexCache.set(agentId, []);
    }
  }

  /**
   * 查询记忆
   * @param {string} agentId - 智能体ID
   * @param {object} options - 查询选项
   * @returns {Promise<Array>} 查询结果
   */
  async query(agentId, options = {}) {
    await this._loadIndex(agentId);
    const index = this.indexCache.get(agentId) || [];

    let results = [...index];

    // 按类型过滤
    if (options.type) {
      results = results.filter(r => r.type === options.type);
    }

    // 按标签过滤
    if (options.tags && options.tags.length > 0) {
      results = results.filter(r =>
        options.tags.some(tag => r.tags.includes(tag))
      );
    }

    // 按时间范围过滤
    if (options.days) {
      const cutoffDate = new Date();
      cutoffDate.setDate(cutoffDate.getDate() - options.days);
      const cutoff = cutoffDate.toISOString().split('T')[0];
      results = results.filter(r => r.date >= cutoff);
    }

    // 按重要性过滤
    if (options.minImportance) {
      results = results.filter(r => r.importance >= options.minImportance);
    }

    // 排序
    if (options.sort === 'importance') {
      results.sort((a, b) => b.importance - a.importance);
    } else if (options.sort === 'date') {
      results.sort((a, b) => b.date.localeCompare(a.date));
    }

    // 限制数量
    if (options.limit) {
      results = results.slice(0, options.limit);
    }

    // 加载详细内容
    if (options.includeContent) {
      results = await Promise.all(
        results.map(async r => ({
          ...r,
          content: await readFile(r.filePath, 'utf-8')
        }))
      );
    }

    return results;
  }

  /**
   * 获取智能体档案
   * @param {string} agentId - 智能体ID
   * @returns {Promise<object>} 档案数据
   */
  async getProfile(agentId) {
    const profileDir = path.join(this.agentsDir, agentId, 'profile');

    try {
      const [identity, skills, personality] = await Promise.all([
        readFile(path.join(profileDir, 'identity.md'), 'utf-8'),
        readFile(path.join(profileDir, 'skills.md'), 'utf-8'),
        readFile(path.join(profileDir, 'personality.md'), 'utf-8')
      ]);

      return {
        identity,
        skills,
        personality
      };
    } catch (error) {
      return null;
    }
  }

  /**
   * 获取总结性记忆
   * @param {string} agentId - 智能体ID
   * @returns {Promise<object>} 记忆数据
   */
  async getMemories(agentId) {
    const memDir = path.join(this.agentsDir, agentId, 'memories');
    const files = await readdir(memDir).catch(() => []);

    const memories = {};
    for (const file of files) {
      if (file.endsWith('.md')) {
        const content = await readFile(path.join(memDir, file), 'utf-8');
        memories[file] = content;
      }
    }

    return memories;
  }

  /**
   * 获取面向 UI 的记忆入口摘要，不返回记忆正文。
   * @param {string} agentId - 智能体ID
   * @returns {Promise<{ok:boolean, agentId?:string, available?:boolean, entries?:Array, error?:string}>}
   */
  async getMemoryOverview(agentId) {
    if (!agentId || typeof agentId !== 'string') {
      return { ok: false, error: 'missing_agent_id' };
    }

    const memDir = path.join(this.agentsDir, agentId, 'memories');
    const files = await readdir(memDir).catch((error) => {
      if (error?.code === 'ENOENT') {
        return [];
      }
      throw error;
    });

    const entries = [];
    for (const file of files) {
      if (!file.endsWith('.md')) {
        continue;
      }

      const filePath = path.join(memDir, file);
      const fileStat = await stat(filePath);

      entries.push({
        id: file,
        title: file.replace(/\.md$/, ''),
        filename: file,
        size: fileStat.size,
        updatedAt: fileStat.mtime.toISOString(),
      });
    }

    entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return {
      ok: true,
      agentId,
      available: entries.length > 0,
      entries,
    };
  }

  /**
   * 更新技能
   * @param {string} agentId - 智能体ID
   * @param {string} skillName - 技能名称
   * @param {object} updates - 更新内容
   * @returns {Promise<void>}
   */
  async updateSkill(agentId, skillName, updates) {
    const skillsPath = path.join(this.agentsDir, agentId, 'profile', 'skills.md');
    let content = await readFile(skillsPath, 'utf-8');

    // 简单实现：追加到文件末尾
    content += `
### ${new Date().toISOString().split('T')[0]}
- 更新技能: ${skillName}
${Object.entries(updates)
    .map(([key, value]) => `  - ${key}: ${value}`)
    .join('\n')}
`;

    await writeFile(skillsPath, content, 'utf-8');
  }

  /**
   * 生成智能体总结报告
   * @param {string} agentId - 智能体ID
   * @param {object} options - 选项
   * @returns {Promise<string>} Markdown格式的报告
   */
  async generateReport(agentId, options = {}) {
    const profile = await this.getProfile(agentId);
    const memories = await this.getMemories(agentId);
    const experiences = await this.query(agentId, {
      days: options.days || 30,
      includeContent: false
    });

    let report = `# 智能体成长报告

## 基本信息
${profile?.identity || '档案未找到'}

## 技能水平
${profile?.skills || '技能未记录'}

## 最近经历
### 任务统计
- 总任务数: ${experiences.length}
- 高价值任务: ${experiences.filter(e => e.importance >= 70).length}
- 成功任务: ${experiences.filter(e => e.type === 'success').length}
- 失败任务: ${experiences.filter(e => e.type === 'failure').length}

## 总结记忆
`;

    Object.entries(memories).forEach(([filename, content]) => {
      report += `
### ${filename}
${content.substring(0, 500)}...
`;
    });

    return report;
  }
}

export default MemorySystem;
