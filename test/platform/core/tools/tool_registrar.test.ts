/**
 * ToolRegistrar 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import {
  ToolRegistrar,
  createToolRegistrar,
  ToolFunction,
  ToolOptions,
  ToolMetadata
} from '../../../src/platform/core/tools/tool_registrar';

describe('ToolRegistrar', () => {
  let registrar: ToolRegistrar;

  beforeEach(() => {
    registrar = new ToolRegistrar();
  });

  afterEach(() => {
    registrar.dispose();
  });

  describe('工具注册', () => {
    it('应该能够注册工具函数', () => {
      const tool: ToolFunction = (args) => args;
      registrar.register('testTool', tool);

      expect(registrar.exists('testTool')).toBe(true);
    });

    it('应该能够获取注册的工具', () => {
      const tool: ToolFunction = (args) => args;
      registrar.register('testTool', tool);

      const retrieved = registrar.get('testTool');
      expect(retrieved).toBe(tool);
    });

    it('应该能够获取工具元数据', () => {
      const tool: ToolFunction = (args) => args;
      const options: ToolOptions = {
        description: 'Test tool',
        tags: ['test', 'utility'],
        version: '1.0.0'
      };

      registrar.register('testTool', tool, options);

      const metadata = registrar.getMetadata('testTool');
      expect(metadata).toBeDefined();
      expect(metadata!.name).toBe('testTool');
      expect(metadata!.description).toBe('Test tool');
      expect(metadata!.tags).toEqual(['test', 'utility']);
      expect(metadata!.version).toBe('1.0.0');
      expect(typeof metadata!.registeredAt).toBe('number');
    });

    it('应该能够列出所有工具', () => {
      registrar.register('tool1', () => {});
      registrar.register('tool2', () => {});
      registrar.register('tool3', () => {});

      const list = registrar.list();
      expect(list).toHaveLength(3);
      expect(list).toContain('tool1');
      expect(list).toContain('tool2');
      expect(list).toContain('tool3');
    });

    it('注册已存在的工具应该抛出错误', () => {
      const tool: ToolFunction = () => {};
      registrar.register('testTool', tool);

      expect(() => {
        registrar.register('testTool', tool);
      }).toThrow('already registered');
    });

    it('空工具名称应该抛出错误', () => {
      expect(() => {
        registrar.register('', () => {});
      }).toThrow('non-empty string');
    });

    it('无效的工具函数应该抛出错误', () => {
      expect(() => {
        registrar.register('testTool', 'not a function' as any);
      }).toThrow('must be a function');
    });

    it('应该存储工具参数', () => {
      const tool: ToolFunction = () => {};
      const options: ToolOptions = {
        parameters: {
          type: 'object',
          properties: {
            input: { type: 'string' }
          }
        }
      };

      registrar.register('testTool', tool, options);

      const metadata = registrar.getMetadata('testTool');
      expect(metadata!.parameters).toBeDefined();
      expect(metadata!.parameters).toEqual(options.parameters);
    });

    it('应该存储工具标签', () => {
      const tool: ToolFunction = () => {};
      const options: ToolOptions = {
        tags: ['tag1', 'tag2', 'tag3']
      };

      registrar.register('testTool', tool, options);

      const metadata = registrar.getMetadata('testTool');
      expect(metadata!.tags).toEqual(['tag1', 'tag2', 'tag3']);
    });

    it('默认版本应该为 1.0.0', () => {
      registrar.register('testTool', () => {});

      const version = registrar.getVersion('testTool');
      expect(version).toBe('1.0.0');
    });

    it('应该使用指定的版本', () => {
      registrar.register('testTool', () => {}, { version: '2.1.0' });

      const version = registrar.getVersion('testTool');
      expect(version).toBe('2.1.0');
    });
  });

  describe('工具注销', () => {
    it('应该能够注销工具', () => {
      registrar.register('testTool', () => {});

      const result = registrar.unregister('testTool');

      expect(result).toBe(true);
      expect(registrar.exists('testTool')).toBe(false);
    });

    it('注销不存在的工具应该返回 false', () => {
      const result = registrar.unregister('nonexistent');
      expect(result).toBe(false);
    });

    it('应该能够重新注册已注销的工具', () => {
      registrar.register('testTool', () => {});
      registrar.unregister('testTool');

      expect(() => {
        registrar.register('testTool', () => {});
      }).not.toThrow();

      expect(registrar.exists('testTool')).toBe(true);
    });

    it('注销有依赖的工具应该抛出错误', () => {
      registrar.register('tool1', () => {});
      registrar.register('tool2', () => {}, { dependencies: ['tool1'] });

      expect(() => {
        registrar.unregister('tool1');
      }).toThrow(/depend on it/);
    });

    it('应该能够注销没有依赖者的工具', () => {
      registrar.register('tool1', () => {});
      registrar.register('tool2', () => {}, { dependencies: ['tool1'] });

      const result = registrar.unregister('tool2');

      expect(result).toBe(true);
      expect(registrar.exists('tool2')).toBe(false);
      expect(registrar.exists('tool1')).toBe(true);
    });
  });

  describe('工具查询', () => {
    beforeEach(() => {
      registrar.register('tool1', () => {}, { tags: ['tagA', 'tagB'] });
      registrar.register('tool2', () => {}, { tags: ['tagB', 'tagC'] });
      registrar.register('tool3', () => {}, { tags: ['tagC'] });
    });

    it('应该能够按标签查找工具', () => {
      const toolsWithTagA = registrar.findByTag('tagA');
      expect(toolsWithTagA).toEqual(['tool1']);

      const toolsWithTagB = registrar.findByTag('tagB');
      expect(toolsWithTagB).toHaveLength(2);
      expect(toolsWithTagB).toContain('tool1');
      expect(toolsWithTagB).toContain('tool2');

      const toolsWithTagC = registrar.findByTag('tagC');
      expect(toolsWithTagC).toHaveLength(2);
      expect(toolsWithTagC).toContain('tool2');
      expect(toolsWithTagC).toContain('tool3');
    });

    it('查找不存在的标签应该返回空数组', () => {
      const tools = registrar.findByTag('nonexistent');
      expect(tools).toEqual([]);
    });

    it('应该能够获取工具的依赖关系', () => {
      registrar.register('tool4', () => {}, { dependencies: ['tool1', 'tool2'] });

      const deps = registrar.getDependencies('tool4');
      expect(deps).toEqual(['tool1', 'tool2']);
    });

    it('没有依赖的工具应该返回空数组', () => {
      const deps = registrar.getDependencies('tool1');
      expect(deps).toEqual([]);
    });

    it('应该能够获取工具的依赖者', () => {
      const dependents = registrar.getDependents('tool1');
      expect(dependents).toContain('tool4');
    });

    it('没有依赖者的工具应该返回空数组', () => {
      const dependents = registrar.getDependents('tool3');
      expect(dependents).toEqual([]);
    });
  });

  describe('版本管理', () => {
    it('应该能够更新工具', () => {
      let callCount = 0;
      const tool1: ToolFunction = () => { callCount++; return 1; };
      const tool2: ToolFunction = () => { callCount++; return 2; };

      registrar.register('testTool', tool1);

      const result = registrar.update('testTool', tool2);

      expect(result).toBe(true);
      const retrieved = registrar.get('testTool');
      expect(retrieved).toBe(tool2);
    });

    it('更新应该保留原始元数据', () => {
      registrar.register('testTool', () => {}, {
        description: 'Original description',
        tags: ['tag1'],
        version: '1.0.0'
      });

      registrar.update('testTool', () => {});

      const metadata = registrar.getMetadata('testTool');
      expect(metadata!.description).toBe('Original description');
      expect(metadata!.tags).toEqual(['tag1']);
      expect(metadata!.version).toBe('1.0.0');
    });

    it('更新应该设置 updatedAt 时间戳', () => {
      registrar.register('testTool', () => {});
      const metadata1 = registrar.getMetadata('testTool')!;
      expect(metadata1.updatedAt).toBeUndefined();

      // 等待一小段时间确保时间戳不同
      const startTime = Date.now();
      while (Date.now() - startTime < 10) {}

      registrar.update('testTool', () => {});
      const metadata2 = registrar.getMetadata('testTool')!;
      expect(metadata2.updatedAt).toBeDefined();
      expect(metadata2.updatedAt).toBeGreaterThan(metadata1.registeredAt);
    });

    it('更新应该支持指定新版本', () => {
      registrar.register('testTool', () => {}, { version: '1.0.0' });

      registrar.update('testTool', () => {}, { version: '2.0.0' });

      const version = registrar.getVersion('testTool');
      expect(version).toBe('2.0.0');
    });

    it('更新不存在的工具应该抛出错误', () => {
      expect(() => {
        registrar.update('nonexistent', () => {});
      }).toThrow('is not registered');
    });

    it('应该能够获取工具的所有版本', () => {
      registrar.register('testTool', () => {}, { version: '1.0.0' });
      registrar.update('testTool', () => {}, { version: '2.0.0' });
      registrar.update('testTool', () => {}, { version: '3.0.0' });

      const versions = registrar.getVersions('testTool');
      expect(versions).toHaveLength(3);
      expect(versions).toContain('1.0.0');
      expect(versions).toContain('2.0.0');
      expect(versions).toContain('3.0.0');
    });

    it('应该能够按版本获取工具', () => {
      const tool1: ToolFunction = () => 'v1';
      const tool2: ToolFunction = () => 'v2';

      registrar.register('testTool', tool1, { version: '1.0.0' });
      registrar.update('testTool', tool2, { version: '2.0.0' });

      const toolV1 = registrar.getByVersion('testTool', '1.0.0');
      const toolV2 = registrar.getByVersion('testTool', '2.0.0');

      expect(toolV1).toBe(tool1);
      expect(toolV2).toBe(tool2);
    });

    it('获取不存在的版本应该返回 undefined', () => {
      registrar.register('testTool', () => {}, { version: '1.0.0' });

      const tool = registrar.getByVersion('testTool', '99.0.0');
      expect(tool).toBeUndefined();
    });
  });

  describe('依赖管理', () => {
    it('应该能够注册带依赖的工具', () => {
      registrar.register('tool1', () => {});
      registrar.register('tool2', () => {}, { dependencies: ['tool1'] });

      const deps = registrar.getDependencies('tool2');
      expect(deps).toEqual(['tool1']);
    });

    it('依赖不存在的工具应该抛出错误', () => {
      expect(() => {
        registrar.register('tool1', () => {}, { dependencies: ['nonexistent']);
      }).toThrow('is not registered');
    });

    it('应该能够检测循环依赖', () => {
      registrar.register('tool1', () => {}, { dependencies: ['tool2'] });
      registrar.register('tool2', () => {}, { dependencies: ['tool3'] });
      registrar.register('tool3', () => {}, { dependencies: ['tool1'] });

      const hasCircular = registrar.hasCircularDependency('tool1', ['tool2']);

      expect(hasCircular).toBe(true);
    });

    it('不应该将正常的依赖关系误判为循环', () => {
      registrar.register('tool1', () => {});
      registrar.register('tool2', () => {}, { dependencies: ['tool1'] });
      registrar.register('tool3', () => {}, { dependencies: ['tool2'] });

      const hasCircular = registrar.hasCircularDependency('tool3', ['tool2', 'tool1']);

      expect(hasCircular).toBe(false);
    });

    it('自依赖应该被检测为循环', () => {
      const hasCircular = registrar.hasCircularDependency('tool1', ['tool1']);
      expect(hasCircular).toBe(true);
    });
  });

  describe('统计信息', () => {
    beforeEach(() => {
      registrar.register('tool1', () => {});
      registrar.register('tool2', () => {}, { version: '2.0.0' });
      registrar.register('tool3', () => {}, { dependencies: ['tool1'] });
      registrar.register('tool4', () => {}, { version: '1.5.0', dependencies: ['tool2'] });
    });

    it('应该能够获取统计信息', () => {
      const stats = registrar.getStats();

      expect(stats.totalTools).toBe(4);
      expect(stats.toolsWithVersions).toBe(2);
      expect(stats.toolsWithDependencies).toBe(2);
      expect(stats.totalVersions).toBeGreaterThanOrEqual(2);
    });

    it('统计信息应该准确反映工具数量', () => {
      registrar.register('tool5', () => {});

      const stats = registrar.getStats();
      expect(stats.totalTools).toBe(5);
    });
  });

  describe('工具操作', () => {
    it('应该能够清空所有工具', () => {
      registrar.register('tool1', () => {});
      registrar.register('tool2', () => {});
      registrar.register('tool3', () => {});

      expect(registrar.list()).toHaveLength(3);

      registrar.clear();

      expect(registrar.list()).toHaveLength(0);
      expect(registrar.exists('tool1')).toBe(false);
      expect(registrar.exists('tool2')).toBe(false);
      expect(registrar.exists('tool3')).toBe(false);
    });

    it('清空后应该能够重新注册工具', () => {
      registrar.register('tool1', () => {});
      registrar.clear();

      expect(() => {
        registrar.register('tool1', () => {});
      }).not.toThrow();
    });
  });

  describe('生命周期管理', () => {
    it('应该能够销毁工具注册器', () => {
      registrar.register('tool1', () => {});
      registrar.register('tool2', () => {});

      registrar.dispose();

      expect(registrar.isDisposed()).toBe(true);
    });

    it('销毁后应该能够重新创建', () => {
      registrar.register('tool1', () => {});
      registrar.dispose();

      const newRegistrar = new ToolRegistrar();
      expect(newRegistrar.isDisposed()).toBe(false);

      expect(() => {
        newRegistrar.register('tool2', () => {});
      }).not.toThrow();

      newRegistrar.dispose();
    });

    it('销毁后的操作应该抛出错误', () => {
      registrar.dispose();

      expect(() => {
        registrar.register('tool1', () => {});
      }).toThrow('has been disposed');

      expect(() => {
        registrar.get('tool1');
      }).toThrow('has been disposed');

      expect(() => {
        registrar.exists('tool1');
      }).toThrow('has been disposed');

      expect(() => {
        registrar.unregister('tool1');
      }).toThrow('has been disposed');
    });

    it('重复销毁不应该抛出错误', () => {
      registrar.dispose();
      expect(() => {
        registrar.dispose();
      }).not.toThrow();
    });
  });

  describe('工厂函数', () => {
    it('createToolRegistrar 应该创建实例', () => {
      const registrar = createToolRegistrar();

      expect(registrar).toBeInstanceOf(ToolRegistrar);
      expect(registrar.isDisposed()).toBe(false);

      registrar.dispose();
    });
  });

  describe('边界情况', () => {
    it('应该能够处理大量工具', () => {
      for (let i = 0; i < 1000; i++) {
        registrar.register(`tool${i}`, () => {});
      }

      const list = registrar.list();
      expect(list).toHaveLength(1000);
    });

    it('应该能够处理大量标签', () => {
      const tags = Array.from({ length: 100 }, (_, i) => `tag${i}`);
      registrar.register('tool1', () => {}, { tags });

      const metadata = registrar.getMetadata('tool1');
      expect(metadata!.tags).toHaveLength(100);
    });

    it('应该能够处理复杂的依赖关系', () => {
      // 工具链: tool1 -> tool2 -> tool3 -> tool4
      for (let i = 1; i <= 4; i++) {
        registrar.register(`tool${i}`, () => {});
      }
      registrar.register('tool5', () => {}, { dependencies: ['tool1', 'tool2'] });
      registrar.register('tool6', () => {}, { dependencies: ['tool3', 'tool4'] });

      const deps5 = registrar.getDependencies('tool5');
      const deps6 = registrar.getDependencies('tool6');

      expect(deps5).toEqual(['tool1', 'tool2']);
      expect(deps6).toEqual(['tool3', 'tool4']);
    });

    it('应该能够处理特殊字符的工具名称', () => {
      const specialNames = [
        'tool-with-dash',
        'tool_with_underscore',
        'tool.with.dot',
        'tool@with@special',
        'tool:with:colon',
        'tool/with/slash'
      ];

      for (const name of specialNames) {
        expect(() => {
          registrar.register(name, () => {});
        }).not.toThrow();
      }

      for (const name of specialNames) {
        expect(registrar.exists(name)).toBe(true);
      }
    });

    it('空选项应该使用默认值', () => {
      registrar.register('testTool', () => {}, {});

      const metadata = registrar.getMetadata('testTool');
      expect(metadata!.version).toBe('1.0.0');
      expect(metadata!.tags).toEqual([]);
      expect(metadata!.dependencies).toEqual([]);
    });

    it('获取不存在工具的元数据应该返回 undefined', () => {
      const metadata = registrar.getMetadata('nonexistent');
      expect(metadata).toBeUndefined();
    });

    it('获取不存在工具的版本应该返回 undefined', () => {
      const version = registrar.getVersion('nonexistent');
      expect(version).toBeUndefined();
    });

    it('获取不存在工具的依赖应该返回空数组', () => {
      const deps = registrar.getDependencies('nonexistent');
      expect(deps).toEqual([]);
    });

    it('获取不存在工具的依赖者应该返回空数组', () => {
      const dependents = registrar.getDependents('nonexistent');
      expect(dependents).toEqual([]);
    });

    it('按标签查找不存在的标签应该返回空数组', () => {
      const tools = registrar.findByTag('nonexistent');
      expect(tools).toEqual([]);
    });
  });

  describe('工具执行', () => {
    it('应该能够执行注册的工具', () => {
      const tool: ToolFunction = (args: any) => {
        return args.result * 2;
      };

      registrar.register('double', tool);

      const retrieved = registrar.get('double');
      const result = retrieved!({ result: 5 });

      expect(result).toBe(10);
    });

    it('应该能够执行带依赖的工具', () => {
      const add: ToolFunction = (args: any) => args.a + args.b;
      const multiply: ToolFunction = (args: any) => args.a * args.b;

      registrar.register('add', add);
      registrar.register('multiply', multiply);

      const addTool = registrar.get('add');
      const multiplyTool = registrar.get('multiply');

      expect(addTool!({ a: 3, b: 4 })).toBe(7);
      expect(multiplyTool!({ a: 3, b: 4 })).toBe(12);
    });

    it('应该能够执行返回 Promise 的工具', async () => {
      const asyncTool: ToolFunction = (args: any) => {
        return new Promise(resolve => {
          setTimeout(() => resolve(args.result), 10);
        });
      };

      registrar.register('asyncTool', asyncTool);

      const retrieved = registrar.get('asyncTool');
      const result = await retrieved!({ result: 'done' });

      expect(result).toBe('done');
    });

    it('应该能够执行返回对象的工具', () => {
      const tool: ToolFunction = () => {
        return {
          status: 'success',
          data: { message: 'Hello' }
        };
      };

      registrar.register('objectTool', tool);

      const retrieved = registrar.get('objectTool');
      const result = retrieved!();

      expect(result.status).toBe('success');
      expect(result.data.message).toBe('Hello');
    });
  });
});
