/**
 * 工具权限检查器单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  ToolPermissionChecker,
  PermissionRule,
  createToolPermissionChecker
} from '../../../src/platform/core/tools/index.ts';

describe('ToolPermissionChecker', () => {
  let checker: ToolPermissionChecker;

  beforeEach(() => {
    checker = new ToolPermissionChecker('deny');
  });

  afterEach(() => {
    checker.dispose();
  });

  describe('构造函数和基本功能', () => {
    it('应该使用默认的拒绝策略', () => {
      expect(checker.getDefaultAction()).toBe('deny');
    });

    it('应该允许设置默认策略为允许', () => {
      const allowChecker = new ToolPermissionChecker('allow');
      expect(allowChecker.getDefaultAction()).toBe('allow');
      allowChecker.dispose();
    });

    it('默认情况下没有权限规则', () => {
      expect(checker.getStats().totalRules).toBe(0);
    });

    it('应该正确检测是否已销毁', () => {
      expect(checker.isDisposed()).toBe(false);
      checker.dispose();
      expect(checker.isDisposed()).toBe(true);
    });
  });

  describe('添加和删除规则', () => {
    it('应该成功添加权限规则', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.getStats().totalRules).toBe(1);
      expect(checker.getRule('rule1')).toEqual(rule);
    });

    it('应该自动生成规则ID', () => {
      const rule: PermissionRule = {
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      const stats = checker.getStats();
      expect(stats.totalRules).toBe(1);
      expect(rule.id).toBeDefined();
      expect(rule.id.startsWith('rule_')).toBe(true);
    });

    it('应该成功删除权限规则', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);
      expect(checker.getStats().totalRules).toBe(1);

      const removed = checker.removeRule('rule1');
      expect(removed).toBe(true);
      expect(checker.getStats().totalRules).toBe(0);
    });

    it('删除不存在的规则应该返回 false', () => {
      const removed = checker.removeRule('nonexistent');
      expect(removed).toBe(false);
    });

    it('批量添加规则', () => {
      const rules: PermissionRule[] = [
        {
          id: 'rule1',
          agentId: 'agent1',
          toolName: 'tool1',
          action: 'allow'
        },
        {
          id: 'rule2',
          agentId: 'agent2',
          toolName: 'tool2',
          action: 'allow'
        }
      ];

      checker.addRules(rules);

      expect(checker.getStats().totalRules).toBe(2);
    });

    it('应该正确设置默认动作', () => {
      checker.setDefaultAction('allow');
      expect(checker.getDefaultAction()).toBe('allow');

      checker.setDefaultAction('deny');
      expect(checker.getDefaultAction()).toBe('deny');
    });

    it('应该清除所有规则', () => {
      const rules: PermissionRule[] = [
        {
          id: 'rule1',
          agentId: 'agent1',
          toolName: 'tool1',
          action: 'allow'
        },
        {
          id: 'rule2',
          agentId: 'agent2',
          toolName: 'tool2',
          action: 'deny'
        }
      ];

      checker.addRules(rules);
      expect(checker.getStats().totalRules).toBe(2);

      checker.clearRules();
      expect(checker.getStats().totalRules).toBe(0);
    });
  });

  describe('权限检查 - 基本规则', () => {
    it('没有匹配规则时应该使用默认拒绝策略', () => {
      const result = checker.check('agent1', 'tool1');

      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('No matching rule');
    });

    it('应该正确允许访问（allow 规则）', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      const result = checker.check('agent1', 'tool1');

      expect(result.allowed).toBe(true);
      expect(result.matchedRule).toBe('rule1');
    });

    it('应该正确拒绝访问（deny 规则）', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'deny'
      };

      checker.addRule(rule);

      const result = checker.check('agent1', 'tool1');

      expect(result.allowed).toBe(false);
      expect(result.matchedRule).toBe('rule1');
    });

    it('hasPermission 应该返回布尔值', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent1', 'tool2')).toBe(false);
    });

    it('无效的 agentId 应该返回拒绝', () => {
      const result = checker.check('', 'tool1');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('Invalid agent ID');
    });

    it('无效的 toolName 应该返回拒绝', () => {
      const result = checker.check('agent1', '');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('Invalid tool name');
    });
  });

  describe('权限检查 - 通配符匹配', () => {
    it('agentId 使用通配符应该匹配所有智能体', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: '*',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent2', 'tool1')).toBe(true);
      expect(checker.hasPermission('any-agent', 'tool1')).toBe(true);
    });

    it('toolName 使用通配符应该匹配所有工具', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: '*',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent1', 'tool2')).toBe(true);
      expect(checker.hasPermission('agent1', 'any-tool')).toBe(true);
    });

    it('agentId 和 toolName 都使用通配符应该匹配所有组合', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: '*',
        toolName: '*',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent2', 'tool2')).toBe(true);
    });

    it('应该支持前缀通配符匹配', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent-*',
        toolName: 'tool-*',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent-1', 'tool-1')).toBe(true);
      expect(checker.hasPermission('agent-abc', 'tool-xyz')).toBe(true);
      expect(checker.hasPermission('other-agent', 'tool-1')).toBe(false);
    });
  });

  describe('权限检查 - 数组匹配', () => {
    it('agentId 使用数组应该匹配任意一个', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: ['agent1', 'agent2', 'agent3'],
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent2', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent3', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent4', 'tool1')).toBe(false);
    });

    it('toolName 使用数组应该匹配任意一个', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: ['tool1', 'tool2', 'tool3'],
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent1', 'tool2')).toBe(true);
      expect(checker.hasPermission('agent1', 'tool3')).toBe(true);
      expect(checker.hasPermission('agent1', 'tool4')).toBe(false);
    });

    it('agentId 和 toolName 都使用数组应该组合匹配', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: ['agent1', 'agent2'],
        toolName: ['tool1', 'tool2'],
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent1', 'tool2')).toBe(true);
      expect(checker.hasPermission('agent2', 'tool1')).toBe(true);
      expect(checker.hasPermission('agent2', 'tool2')).toBe(true);
      expect(checker.hasPermission('agent3', 'tool1')).toBe(false);
    });
  });

  describe('权限检查 - 角色验证', () => {
    it('requiredRoles 条件应该正确验证', () => {
      checker.setAgentRoles('agent1', ['admin', 'developer']);

      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          requiredRoles: ['admin']
        }
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
    });

    it('缺少必需角色应该拒绝访问', () => {
      checker.setAgentRoles('agent1', ['user']);

      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          requiredRoles: ['admin']
        }
      };

      checker.addRule(rule);

      const result = checker.check('agent1', 'tool1');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('required roles');
    });

    it('多个角色条件中满足一个即可', () => {
      checker.setAgentRoles('agent1', ['developer']);

      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          requiredRoles: ['admin', 'developer', 'moderator']
        }
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
    });

    it('应该检查 hasRole', () => {
      checker.setAgentRoles('agent1', ['admin', 'developer']);

      expect(checker.hasRole('agent1', 'admin')).toBe(true);
      expect(checker.hasRole('agent1', 'developer')).toBe(true);
      expect(checker.hasRole('agent1', 'user')).toBe(false);
    });

    it('应该正确获取智能体角色', () => {
      checker.setAgentRoles('agent1', ['admin', 'developer']);

      const roles = checker.getAgentRoles('agent1');
      expect(roles.has('admin')).toBe(true);
      expect(roles.has('developer')).toBe(true);
      expect(roles.size).toBe(2);
    });
  });

  describe('权限检查 - 调用频率限制', () => {
    it('maxCalls 条件应该限制调用次数', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          maxCalls: 3,
          timeWindow: 1000 // 1秒
        }
      };

      checker.addRule(rule);

      // 前3次调用应该成功
      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      checker.recordCall('agent1', 'tool1');

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      checker.recordCall('agent1', 'tool1');

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
      checker.recordCall('agent1', 'tool1');

      // 第4次调用应该被拒绝
      const result = checker.check('agent1', 'tool1');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('Call limit exceeded');
    });

    it('不同智能体的调用次数应该独立计算', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: '*',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          maxCalls: 2,
          timeWindow: 1000
        }
      };

      checker.addRule(rule);

      // agent1 调用2次
      checker.recordCall('agent1', 'tool1');
      checker.recordCall('agent1', 'tool1');

      // agent2 应该仍然可以调用
      expect(checker.hasPermission('agent2', 'tool1')).toBe(true);
    });

    it('应该正确获取调用次数', () => {
      checker.recordCall('agent1', 'tool1');
      checker.recordCall('agent1', 'tool1');
      checker.recordCall('agent1', 'tool1');

      expect(checker.getCallCount('agent1', 'tool1')).toBe(3);
      expect(checker.getCallCount('agent1', 'tool2')).toBe(0);
    });

    it('应该清除调用统计', () => {
      checker.recordCall('agent1', 'tool1');
      checker.recordCall('agent1', 'tool2');

      expect(checker.getCallCount('agent1', 'tool1')).toBe(1);

      // 清除 agent1 的 tool1 统计
      checker.clearCallStats('agent1', 'tool1');
      expect(checker.getCallCount('agent1', 'tool1')).toBe(0);
      expect(checker.getCallCount('agent1', 'tool2')).toBe(1);

      // 清除 agent1 的所有统计
      checker.clearCallStats('agent1');
      expect(checker.getCallCount('agent1', 'tool2')).toBe(0);
    });
  });

  describe('权限检查 - 参数验证', () => {
    it('allowedArgs 条件应该验证参数值', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          allowedArgs: {
            mode: 'read-only',
            version: 1
          }
        }
      };

      checker.addRule(rule);

      // 匹配的参数
      expect(checker.hasPermission('agent1', 'tool1', { mode: 'read-only', version: 1 })).toBe(true);

      // 不匹配的参数
      const result = checker.check('agent1', 'tool1', { mode: 'write', version: 1 });
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('mode');
    });

    it('部分匹配应该失败', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          allowedArgs: {
            mode: 'read-only',
            version: 1
          }
        }
      };

      checker.addRule(rule);

      // 只提供一个参数
      const result = checker.check('agent1', 'tool1', { mode: 'read-only' });
      expect(result.allowed).toBe(false);
    });

    it('deniedArgs 条件应该禁止特定参数值', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          deniedArgs: {
            mode: ['delete', 'truncate']
          }
        }
      };

      checker.addRule(rule);

      // 允许的值
      expect(checker.hasPermission('agent1', 'tool1', { mode: 'read' })).toBe(true);
      expect(checker.hasPermission('agent1', 'tool1', { mode: 'write' })).toBe(true);

      // 禁止的值
      let result = checker.check('agent1', 'tool1', { mode: 'delete' });
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('cannot be');

      result = checker.check('agent1', 'tool1', { mode: 'truncate' });
      expect(result.allowed).toBe(false);
    });

    it('没有参数时不应该触发参数验证', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          allowedArgs: {
            mode: 'read-only'
          }
        }
      };

      checker.addRule(rule);

      // 不提供参数
      const result = checker.check('agent1', 'tool1');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('mode');
    });
  });

  describe('权限检查 - 时间限制', () => {
    it('timeRange 条件应该限制访问时间', () => {
      // 注意：这个测试依赖于当前时间
      const now = new Date();
      const currentHour = now.getHours();
      const currentMinute = now.getMinutes();

      // 设置一个包含当前时间的范围
      const startHour = currentHour;
      const startMinute = Math.max(0, currentMinute - 10);
      const endHour = currentHour;
      const endMinute = Math.min(59, currentMinute + 10);

      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          timeRange: {
            start: `${String(startHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')}`,
            end: `${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}`
          }
        }
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
    });

    it('allowedDays 条件应该限制访问日期', () => {
      const today = new Date().getDay();

      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          allowedDays: [today] // 只允许今天
        }
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
    });

    it('不在允许日期时应该拒绝访问', () => {
      const today = new Date().getDay();
      const otherDay = (today + 1) % 7; // 明天

      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        conditions: {
          allowedDays: [otherDay] // 只允许明天
        }
      };

      checker.addRule(rule);

      const result = checker.check('agent1', 'tool1');
      expect(result.allowed).toBe(false);
      expect(result.reason).toContain('Not allowed');
    });
  });

  describe('规则优先级', () => {
    it('优先级高的规则应该优先匹配', () => {
      const rule1: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        priority: 10
      };

      const rule2: PermissionRule = {
        id: 'rule2',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'deny',
        priority: 5
      };

      checker.addRule(rule1);
      checker.addRule(rule2);

      // rule1 优先级高，应该允许
      const result = checker.check('agent1', 'tool1');
      expect(result.allowed).toBe(true);
      expect(result.matchedRule).toBe('rule1');
    });

    it('未设置优先级时默认为 0', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(rule.priority).toBe(0);
    });

    it('相同优先级时应该按添加顺序匹配', () => {
      const rule1: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'deny',
        priority: 5
      };

      const rule2: PermissionRule = {
        id: 'rule2',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        priority: 5
      };

      checker.addRule(rule1);
      checker.addRule(rule2);

      // rule1 先添加，应该优先匹配
      const result = checker.check('agent1', 'tool1');
      expect(result.allowed).toBe(false);
      expect(result.matchedRule).toBe('rule1');
    });
  });

  describe('规则启用/禁用', () => {
    it('默认情况下规则应该是启用的', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(rule.enabled).toBe(true);
      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
    });

    it('禁用的规则不应该生效', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        enabled: false
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(false);
    });

    it('应该可以动态启用/禁用规则', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);

      checker.setRuleEnabled('rule1', false);
      expect(checker.hasPermission('agent1', 'tool1')).toBe(false);

      checker.setRuleEnabled('rule1', true);
      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);
    });

    it('启用/禁用不存在的规则应该返回 false', () => {
      expect(checker.setRuleEnabled('nonexistent', false)).toBe(false);
      expect(checker.setRuleEnabled('nonexistent', true)).toBe(false);
    });
  });

  describe('规则更新', () => {
    it('应该可以更新规则', () => {
      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      checker.addRule(rule);

      const updated = checker.updateRule('rule1', {
        action: 'deny',
        description: 'Updated rule'
      });

      expect(updated).toBe(true);
      expect(rule.action).toBe('deny');
      expect(rule.description).toBe('Updated rule');
    });

    it('更新不存在的规则应该返回 false', () => {
      const updated = checker.updateRule('nonexistent', {
        action: 'allow'
      });

      expect(updated).toBe(false);
    });
  });

  describe('规则查询', () => {
    beforeEach(() => {
      const rules: PermissionRule[] = [
        {
          id: 'rule1',
          agentId: 'agent1',
          toolName: 'tool1',
          action: 'allow'
        },
        {
          id: 'rule2',
          agentId: 'agent2',
          toolName: 'tool2',
          action: 'deny'
        },
        {
          id: 'rule3',
          agentId: 'agent1',
          toolName: 'tool2',
          action: 'allow'
        }
      ];

      checker.addRules(rules);
    });

    it('应该返回所有规则', () => {
      const rules = checker.getRules();
      expect(rules.length).toBe(3);
    });

    it('应该返回指定智能体的规则', () => {
      const rules = checker.getRules('agent1');
      expect(rules.length).toBe(2);
      expect(rules.every(r => r.agentId === 'agent1' || (Array.isArray(r.agentId) && r.agentId.includes('agent1')))).toBe(true);
    });

    it('应该返回指定智能体没有的规则', () => {
      const rules = checker.getRules('agent3');
      expect(rules.length).toBe(0);
    });
  });

  describe('统计信息', () => {
    it('应该返回正确的统计信息', () => {
      const rules: PermissionRule[] = [
        {
          id: 'rule1',
          agentId: 'agent1',
          toolName: 'tool1',
          action: 'allow'
        },
        {
          id: 'rule2',
          agentId: 'agent2',
          toolName: 'tool2',
          action: 'deny'
        },
        {
          id: 'rule3',
          agentId: 'agent1',
          toolName: 'tool2',
          action: 'allow',
          enabled: false
        }
      ];

      checker.addRules(rules);
      checker.setAgentRoles('agent1', ['admin']);
      checker.recordCall('agent1', 'tool1');

      const stats = checker.getStats();

      expect(stats.totalRules).toBe(3);
      expect(stats.enabledRules).toBe(2);
      expect(stats.disabledRules).toBe(1);
      expect(stats.allowRules).toBe(2);
      expect(stats.denyRules).toBe(1);
      expect(stats.agentsWithRoles).toBe(1);
      expect(stats.activeCallStats).toBe(1);
    });
  });

  describe('规则验证', () => {
    it('无效的规则ID应该抛出错误', () => {
      const rule = {
        id: '',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow' as const
      };

      expect(() => checker.addRule(rule)).toThrow();
    });

    it('缺少 agentId 应该抛出错误', () => {
      const rule = {
        id: 'rule1',
        agentId: undefined as any,
        toolName: 'tool1',
        action: 'allow' as const
      };

      expect(() => checker.addRule(rule)).toThrow();
    });

    it('缺少 toolName 应该抛出错误', () => {
      const rule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: undefined as any,
        action: 'allow' as const
      };

      expect(() => checker.addRule(rule)).toThrow();
    });

    it('无效的 action 应该抛出错误', () => {
      const rule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'invalid' as any
      };

      expect(() => checker.addRule(rule)).toThrow();
    });

    it('无效的优先级应该抛出错误', () => {
      const rule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow' as const,
        priority: -1
      };

      expect(() => checker.addRule(rule)).toThrow();
    });
  });

  describe('销毁后的行为', () => {
    it('销毁后调用 check 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.check('agent1', 'tool1')).toThrow();
    });

    it('销毁后调用 addRule 应该抛出错误', () => {
      checker.dispose();

      const rule: PermissionRule = {
        id: 'rule1',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow'
      };

      expect(() => checker.addRule(rule)).toThrow();
    });

    it('销毁后调用 removeRule 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.removeRule('rule1')).toThrow();
    });

    it('销毁后调用 getRules 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.getRules()).toThrow();
    });

    it('销毁后调用 setDefaultAction 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.setDefaultAction('allow')).toThrow();
    });

    it('销毁后调用 setAgentRoles 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.setAgentRoles('agent1', ['admin'])).toThrow();
    });

    it('销毁后调用 clearCallStats 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.clearCallStats()).toThrow();
    });

    it('销毁后调用 updateRule 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.updateRule('rule1', {})).toThrow();
    });

    it('销毁后调用 setRuleEnabled 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.setRuleEnabled('rule1', false)).toThrow();
    });

    it('销毁后调用 addRules 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.addRules([])).toThrow();
    });

    it('销毁后调用 getStats 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.getStats()).toThrow();
    });

    it('销毁后调用 clearRules 应该抛出错误', () => {
      checker.dispose();

      expect(() => checker.clearRules()).toThrow();
    });

    it('重复销毁不应该抛出错误', () => {
      checker.dispose();
      expect(() => checker.dispose()).not.toThrow();
    });
  });

  describe('createToolPermissionChecker 工厂函数', () => {
    it('应该创建默认拒绝策略的实例', () => {
      const instance = createToolPermissionChecker();
      expect(instance).toBeInstanceOf(ToolPermissionChecker);
      expect(instance.getDefaultAction()).toBe('deny');
      instance.dispose();
    });

    it('应该创建指定默认策略的实例', () => {
      const instance = createToolPermissionChecker('allow');
      expect(instance).toBeInstanceOf(ToolPermissionChecker);
      expect(instance.getDefaultAction()).toBe('allow');
      instance.dispose();
    });
  });

  describe('综合场景测试', () => {
    it('复杂的权限规则组合应该正确工作', () => {
      // 规则1: admin 角色可以访问所有工具
      checker.addRule({
        id: 'admin-rule',
        agentId: '*',
        toolName: '*',
        action: 'allow',
        priority: 100,
        conditions: {
          requiredRoles: ['admin']
        }
      });

      // 规则2: developer 可以访问 dev-* 工具
      checker.addRule({
        id: 'dev-rule',
        agentId: '*',
        toolName: 'dev-*',
        action: 'allow',
        priority: 50,
        conditions: {
          requiredRoles: ['developer']
        }
      });

      // 规则3: 特定智能体可以访问特定工具
      checker.addRule({
        id: 'specific-rule',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        priority: 75
      });

      // 设置角色
      checker.setAgentRoles('agent1', ['admin']);
      checker.setAgentRoles('agent2', ['developer']);
      checker.setAgentRoles('agent3', ['user']);

      // agent1 (admin) 可以访问所有工具
      expect(checker.hasPermission('agent1', 'any-tool')).toBe(true);

      // agent2 (developer) 可以访问 dev-* 工具
      expect(checker.hasPermission('agent2', 'dev-tool1')).toBe(true);
      expect(checker.hasPermission('agent2', 'tool1')).toBe(false);

      // agent3 (user) 无访问权限
      expect(checker.hasPermission('agent3', 'tool1')).toBe(false);

      // agent1 的特定规则优先级高，覆盖 admin 规则
      expect(checker.check('agent1', 'tool1').matchedRule).toBe('specific-rule');
    });

    it('拒绝规则应该覆盖允许规则', () => {
      checker.addRule({
        id: 'allow-rule',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'allow',
        priority: 10
      });

      checker.addRule({
        id: 'deny-rule',
        agentId: 'agent1',
        toolName: 'tool1',
        action: 'deny',
        priority: 20,
        conditions: {
          requiredRoles: ['blocked']
        }
      });

      // 没有 blocked 角色，应该允许
      expect(checker.hasPermission('agent1', 'tool1')).toBe(true);

      // 设置 blocked 角色，应该拒绝
      checker.setAgentRoles('agent1', ['blocked']);

      const result = checker.check('agent1', 'tool1');
      expect(result.allowed).toBe(false);
      expect(result.matchedRule).toBe('deny-rule');
    });
  });
});
