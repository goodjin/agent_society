/**
 * ToolFinder 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  ToolFinder,
  createToolFinder,
  ToolFunction,
  SearchQuery
} from '../../../src/platform/core/tools/tool_finder';
import { ToolRegistrar, createToolRegistrar } from '../../../src/platform/core/tools/tool_registrar';
import {
  ToolGroups,
  createToolGroups
} from '../../../src/platform/core/tools/tool_groups';

describe('ToolFinder', () => {
  let registrar: ToolRegistrar;
  let toolGroups: ToolGroups;
  let finder: ToolFinder;

  beforeEach(() => {
    registrar = createToolRegistrar();
    toolGroups = createToolGroups();
    finder = createToolFinder(registrar, toolGroups);

    // 注册一些测试工具
    registrar.register('tool1', (args) => args, {
      tags: ['tagA', 'tagB'],
      version: '1.0.0'
    });
    registrar.register('tool2', (args) => args, {
      tags: ['tagB', 'tagC'],
      version: '2.0.0'
    });
    registrar.register('tool3', (args) => args, {
      tags: ['tagA', 'tagC'],
      version: '1.5.0'
    });
  });

  afterEach(() => {
    finder.dispose();
    toolGroups.dispose();
    registrar.dispose();
  });

  describe('按名称查找工具', () => {
    it('应该能够按名称查找工具', () => {
      const tool = finder.findByName('tool1');
      expect(tool).toBeDefined();
      expect(typeof tool).toBe('function');
    });

    it('查找不存在的工具应该返回 undefined', () => {
      const tool = finder.findByName('nonexistent');
      expect(tool).toBeUndefined();
    });

    it('空名称应该返回 undefined', () => {
      const tool = finder.findByName('');
      expect(tool).toBeUndefined();
    });

    it('null 名称应该返回 undefined', () => {
      const tool = finder.findByName(null as any);
      expect(tool).toBeUndefined();
    });
  });

  describe('按标签查找工具', () => {
    it('应该能够按标签查找工具', () => {
      const tools = finder.findByTag('tagA');
      expect(tools).toHaveLength(2);
      expect(tools.length).toBeGreaterThan(0);
    });

    it('查找不存在的标签应该返回空数组', () => {
      const tools = finder.findByTag('nonexistent');
      expect(tools).toEqual([]);
    });

    it('空标签应该返回空数组', () => {
      const tools = finder.findByTag('');
      expect(tools).toEqual([]);
    });

    it('应该能够找到所有带特定标签的工具', () => {
      const toolsWithTagB = finder.findByTag('tagB');
      expect(toolsWithTagB.length).toBeGreaterThan(0);
    });
  });

  describe('按工具组查找工具', () => {
    beforeEach(() => {
      // 创建测试工具组
      toolGroups.register({
        id: 'group1',
        name: 'Group 1',
        tools: ['tool1', 'tool2'],
        tags: ['utility']
      });
      toolGroups.register({
        id: 'group2',
        name: 'Group 2',
        tools: ['tool3'],
        tags: ['network']
      });
    });

    it('应该能够按工具组查找工具', () => {
      const tools = finder.findByToolGroup('group1');
      expect(tools).toHaveLength(2);
    });

    it('查找不存在的工具组应该返回空数组', () => {
      const tools = finder.findByToolGroup('nonexistent');
      expect(tools).toEqual([]);
    });

    it('空工具组ID应该返回空数组', () => {
      const tools = finder.findByToolGroup('');
      expect(tools).toEqual([]);
    });

    it('不设置工具组时应该返回空数组', () => {
      const finderWithoutGroups = createToolFinder(registrar);
      const tools = finderWithoutGroups.findByToolGroup('group1');
      expect(tools).toEqual([]);
      finderWithoutGroups.dispose();
    });

    it('工具组中不存在的工具应该被过滤', () => {
      toolGroups.register({
        id: 'group3',
        name: 'Group 3',
        tools: ['tool1', 'nonexistent']
      });

      const tools = finder.findByToolGroup('group3');
      expect(tools).toHaveLength(1);
    });
  });

  describe('复合条件查询', () => {
    it('应该能够按名称搜索', () => {
      const query: SearchQuery = { name: 'tool' };
      const tools = finder.search(query);

      expect(tools.length).toBeGreaterThan(0);
      expect(tools.length).toBe(3); // tool1, tool2, tool3
    });

    it('应该能够按标签搜索', () => {
      const query: SearchQuery = { tags: ['tagA'] };
      const tools = finder.search(query);

      expect(tools).toHaveLength(2);
    });

    it('应该能够按多个标签搜索（AND 逻辑）', () => {
      const query: SearchQuery = { tags: ['tagA', 'tagB'] };
      const tools = finder.search(query);

      expect(tools).toHaveLength(1);
      expect(tools.length).toBeGreaterThan(0);
    });

    it('应该能够按工具组搜索', () => {
      toolGroups.register({
        id: 'group1',
        name: 'Group 1',
        tools: ['tool1', 'tool2']
      });

      const query: SearchQuery = { toolGroup: 'group1' };
      const tools = finder.search(query);

      expect(tools).toHaveLength(2);
    });

    it('应该能够按版本搜索', () => {
      const query: SearchQuery = { version: '1.0.0' };
      const tools = finder.search(query);

      expect(tools).toHaveLength(1);
    });

    it('应该能够组合多个条件', () => {
      registrar.register('tool4', (args) => args, {
        tags: ['tagA', 'tagB'],
        version: '3.0.0'
      });

      toolGroups.register({
        id: 'group1',
        name: 'Group 1',
        tools: ['tool1', 'tool2', 'tool4']
      });

      const query: SearchQuery = {
        name: 'tool',
        tags: ['tagA'],
        toolGroup: 'group1',
        version: '3.0.0'
      };
      const tools = finder.search(query);

      expect(tools).toHaveLength(1);
    });

    it('空查询应该返回所有工具', () => {
      const query: SearchQuery = {};
      const tools = finder.search(query);

      expect(tools.length).toBe(3);
    });

    it('null 查询应该返回空数组', () => {
      const tools = finder.search(null as any);
      expect(tools).toEqual([]);
    });
  });

  describe('过滤工具列表', () => {
    let allTools: ToolFunction[];

    beforeEach(() => {
      allTools = finder.getAll();
    });

    it('应该能够过滤工具列表', () => {
      const filtered = finder.filter(allTools, (tool) => {
        const metadata = registrar.getMetadata('tool1');
        return tool === registrar.get('tool1') && metadata?.tags?.includes('tagA');
      });

      expect(filtered.length).toBeGreaterThanOrEqual(0);
    });

    it('应该能够使用自定义谓词过滤', () => {
      const filtered = finder.filter(allTools, (tool) => {
        // 过滤掉 tool2
        return tool !== registrar.get('tool2');
      });

      expect(filtered.length).toBeLessThan(allTools.length);
    });

    it('非数组输入应该抛出错误', () => {
      expect(() => {
        finder.filter('not an array' as any, () => true);
      }).toThrow('must be an array');
    });

    it('非函数谓词应该抛出错误', () => {
      expect(() => {
        finder.filter(allTools, 'not a function' as any);
      }).toThrow('must be a function');
    });

    it('空数组应该返回空数组', () => {
      const filtered = finder.filter([], () => true);
      expect(filtered).toEqual([]);
    });

    it('应该能够返回所有符合条件的工具', () => {
      const filtered = finder.filter(allTools, () => true);
      expect(filtered).toEqual(allTools);
    });

    it('应该能够返回空结果', () => {
      const filtered = finder.filter(allTools, () => false);
      expect(filtered).toEqual([]);
    });
  });

  describe('排序工具列表', () => {
    let allTools: ToolFunction[];

    beforeEach(() => {
      allTools = finder.getAll();
    });

    it('应该能够排序工具列表', () => {
      const sorted = finder.sort(allTools, (a, b) => {
        return 1; // 简单排序，只是测试功能
      });

      expect(sorted.length).toBe(allTools.length);
    });

    it('应该能够按名称排序', () => {
      const toolNames = registrar.list();
      const sorted = finder.sort(allTools, (a, b) => {
        const nameA = toolNames.find(name => registrar.get(name) === a);
        const nameB = toolNames.find(name => registrar.get(name) === b);
        return nameA!.localeCompare(nameB!);
      });

      expect(sorted.length).toBe(allTools.length);
    });

    it('非数组输入应该抛出错误', () => {
      expect(() => {
        finder.sort('not an array' as any, (a, b) => 1);
      }).toThrow('must be an array');
    });

    it('非函数比较器应该抛出错误', () => {
      expect(() => {
        finder.sort(allTools, 'not a function' as any);
      }).toThrow('must be a function');
    });

    it('空数组应该返回空数组', () => {
      const sorted = finder.sort([], (a, b) => 1);
      expect(sorted).toEqual([]);
    });

    it('应该返回新数组不修改原数组', () => {
      const originalLength = allTools.length;
      const sorted = finder.sort(allTools, (a, b) => 1);
      
      expect(allTools.length).toBe(originalLength);
      expect(sorted).not.toBe(allTools);
    });
  });

  describe('获取所有工具', () => {
    it('应该能够获取所有工具', () => {
      const allTools = finder.getAll();
      expect(allTools.length).toBe(3);
      expect(allTools.every(tool => typeof tool === 'function')).toBe(true);
    });

    it('空注册器应该返回空数组', () => {
      const emptyRegistrar = createToolRegistrar();
      const emptyFinder = createToolFinder(emptyRegistrar);

      const allTools = emptyFinder.getAll();

      expect(allTools).toEqual([]);

      emptyFinder.dispose();
      emptyRegistrar.dispose();
    });
  });

  describe('检查工具是否存在', () => {
    it('应该能够检查工具是否存在', () => {
      expect(finder.exists('tool1')).toBe(true);
      expect(finder.exists('tool2')).toBe(true);
      expect(finder.exists('tool3')).toBe(true);
    });

    it('不存在的工具应该返回 false', () => {
      expect(finder.exists('nonexistent')).toBe(false);
    });

    it('空名称应该返回 false', () => {
      expect(finder.exists('')).toBe(false);
    });

    it('null 名称应该返回 false', () => {
      expect(finder.exists(null as any)).toBe(false);
    });
  });

  describe('获取工具数量', () => {
    it('应该能够获取工具数量', () => {
      const count = finder.count();
      expect(count).toBe(3);
    });

    it('数量应该与 getAll 一致', () => {
      const count = finder.count();
      const allTools = finder.getAll();
      expect(count).toBe(allTools.length);
    });

    it('空注册器应该返回 0', () => {
      const emptyRegistrar = createToolRegistrar();
      const emptyFinder = createToolFinder(emptyRegistrar);

      const count = emptyFinder.count();

      expect(count).toBe(0);

      emptyFinder.dispose();
      emptyRegistrar.dispose();
    });
  });

  describe('设置工具组', () => {
    it('应该能够设置工具组', () => {
      const newGroups = createToolGroups();
      newGroups.register({
        id: 'newGroup',
        name: 'New Group',
        tools: ['tool1']
      });

      finder.setToolGroups(newGroups);

      const tools = finder.findByToolGroup('newGroup');
      expect(tools.length).toBeGreaterThan(0);

      newGroups.dispose();
    });

    it('设置 null 应该禁用工具组', () => {
      finder.setToolGroups(null as any);

      const tools = finder.findByToolGroup('group1');
      expect(tools).toEqual([]);
    });

    it('设置新工具组应该替换旧的', () => {
      const newGroups = createToolGroups();
      newGroups.register({
        id: 'newGroup',
        name: 'New Group',
        tools: ['tool3']
      });

      finder.setToolGroups(newGroups);

      const tools = finder.findByToolGroup('newGroup');
      expect(tools).toHaveLength(1);

      const oldGroupTools = finder.findByToolGroup('group1');
      expect(oldGroupTools).toHaveLength(0);

      newGroups.dispose();
    });
  });

  describe('获取统计信息', () => {
    beforeEach(() => {
      toolGroups.register({
        id: 'group1',
        name: 'Group 1',
        tools: ['tool1', 'tool2']
      });
    });

    it('应该能够获取统计信息', () => {
      const stats = finder.getStats();

      expect(stats.totalTools).toBe(3);
      expect(stats.totalGroups).toBe(1);
      expect(stats.toolGroupsEnabled).toBe(true);
    });

    it('未设置工具组时 totalGroups 应该为 0', () => {
      const finderWithoutGroups = createToolFinder(registrar);
      const stats = finderWithoutGroups.getStats();

      expect(stats.totalTools).toBe(3);
      expect(stats.totalGroups).toBe(0);
      expect(stats.toolGroupsEnabled).toBe(false);

      finderWithoutGroups.dispose();
    });

    it('统计信息应该准确反映当前状态', () => {
      const stats1 = finder.getStats();
      
      registrar.register('tool4', (args) => args);

      const stats2 = finder.getStats();

      expect(stats2.totalTools).toBe(stats1.totalTools + 1);
    });
  });

  describe('生命周期管理', () => {
    it('应该能够销毁工具查找器', () => {
      expect(finder.isDisposed()).toBe(false);

      finder.dispose();

      expect(finder.isDisposed()).toBe(true);
    });

    it('销毁后的操作应该抛出错误', () => {
      finder.dispose();

      expect(() => {
        finder.findByName('tool1');
      }).toThrow('has been disposed');

      expect(() => {
        finder.findByTag('tagA');
      }).toThrow('has been disposed');

      expect(() => {
        finder.findByToolGroup('group1');
      }).toThrow('has been disposed');

      expect(() => {
        finder.search({});
      }).toThrow('has been disposed');

      expect(() => {
        finder.filter([], () => true);
      }).toThrow('has been disposed');

      expect(() => {
        finder.sort([], () => 1);
      }).toThrow('has been disposed');

      expect(() => {
        finder.getAll();
      }).toThrow('has been disposed');

      expect(() => {
        finder.exists('tool1');
      }).toThrow('has been disposed');

      expect(() => {
        finder.count();
      }).toThrow('has been disposed');

      expect(() => {
        finder.getStats();
      }).toThrow('has been disposed');
    });

    it('重复销毁不应该抛出错误', () => {
      finder.dispose();
      expect(() => {
        finder.dispose();
      }).not.toThrow();
    });

    it('销毁后应该能够重新创建', () => {
      finder.dispose();

      const newFinder = createToolFinder(registrar);
      expect(newFinder.isDisposed()).toBe(false);

      expect(() => {
        newFinder.findByName('tool1');
      }).not.toThrow();

      newFinder.dispose();
    });
  });

  describe('工厂函数', () => {
    it('createToolFinder 应该创建实例', () => {
      const finder = createToolFinder(registrar);

      expect(finder).toBeInstanceOf(ToolFinder);
      expect(finder.isDisposed()).toBe(false);

      finder.dispose();
    });

    it('createToolFinder 应该支持可选的 toolGroups', () => {
      const finder = createToolFinder(registrar, toolGroups);

      expect(finder).toBeInstanceOf(ToolFinder);
      expect(finder.isDisposed()).toBe(false);

      finder.dispose();
    });
  });

  describe('边界情况', () => {
    it('应该能够处理大量工具', () => {
      const bulkRegistrar = createToolRegistrar();
      const bulkFinder = createToolFinder(bulkRegistrar);

      for (let i = 0; i < 100; i++) {
        bulkRegistrar.register(`tool${i}`, (args) => args, {
          tags: [`tag${i % 10}`]
        });
      }

      const allTools = bulkFinder.getAll();
      expect(allTools.length).toBe(100);

      bulkFinder.dispose();
      bulkRegistrar.dispose();
    });

    it('应该能够处理大量标签', () => {
      const manyTags = Array.from({ length: 50 }, (_, i) => `tag${i}`);
      registrar.register('toolWithManyTags', (args) => args, {
        tags: manyTags
      });

      const tools = finder.findByTag('tag10');
      expect(tools.length).toBeGreaterThan(0);
    });

    it('应该能够处理复杂的搜索查询', () => {
      toolGroups.register({
        id: 'complexGroup',
        name: 'Complex Group',
        tools: ['tool1', 'tool2']
      });

      const query: SearchQuery = {
        name: 'tool',
        tags: ['tagA'],
        toolGroup: 'complexGroup'
      };

      const tools = finder.search(query);
      expect(tools.length).toBeGreaterThan(0);
    });

    it('搜索应该处理部分名称匹配', () => {
      const query: SearchQuery = { name: 'ool' };
      const tools = finder.search(query);

      expect(tools.length).toBe(3);
    });

    it('搜索空标签数组应该匹配所有工具', () => {
      const query: SearchQuery = { tags: [] };
      const tools = finder.search(query);

      expect(tools.length).toBe(3);
    });

    it('过滤应该处理空数组', () => {
      const filtered = finder.filter([], () => true);
      expect(filtered).toEqual([]);
    });

    it('排序应该处理空数组', () => {
      const sorted = finder.sort([], (a, b) => 1);
      expect(sorted).toEqual([]);
    });

    it('按标签查找应该返回工具函数数组', () => {
      const tools = finder.findByTag('tagA');
      expect(Array.isArray(tools)).toBe(true);
      expect(tools.every(tool => typeof tool === 'function')).toBe(true);
    });

    it('按工具组查找应该返回工具函数数组', () => {
      toolGroups.register({
        id: 'testGroup',
        name: 'Test Group',
        tools: ['tool1']
      });

      const tools = finder.findByToolGroup('testGroup');
      expect(Array.isArray(tools)).toBe(true);
      expect(tools.every(tool => typeof tool === 'function')).toBe(true);
    });

    it('search 方法应该返回工具函数数组', () => {
      const query: SearchQuery = { name: 'tool' };
      const tools = finder.search(query);

      expect(Array.isArray(tools)).toBe(true);
      expect(tools.every(tool => typeof tool === 'function')).toBe(true);
    });

    it('getAll 应该返回工具函数数组', () => {
      const allTools = finder.getAll();

      expect(Array.isArray(allTools)).toBe(true);
      expect(allTools.every(tool => typeof tool === 'function')).toBe(true);
    });

    it('count 应该返回数字', () => {
      const count = finder.count();

      expect(typeof count).toBe('number');
      expect(count).toBeGreaterThanOrEqual(0);
    });
  });
});
