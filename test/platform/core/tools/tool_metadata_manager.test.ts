/**
 * ToolMetadataManager 单元测试
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import {
  ToolMetadataManager,
  ToolMetadata,
  ParameterDefinition,
  ValidationResult,
  MetadataStats,
  createMetadataManager
} from '../../../src/platform/core/tools/tool_metadata_manager';
import { ConfigManager } from '../../../src/platform/core/config/config_manager';
import { writeFileSync, unlinkSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';

describe('ToolMetadataManager', () => {
  let manager: ToolMetadataManager;
  let testMetadataPath: string;

  beforeEach(() => {
    manager = new ToolMetadataManager();
    testMetadataPath = join(process.cwd(), 'test-metadata.json');
  });

  afterEach(() => {
    // 清理测试文件
    if (existsSync(testMetadataPath)) {
      unlinkSync(testMetadataPath);
    }
    manager.invalidate();
  });

  describe('构造函数', () => {
    it('应该创建不带 ConfigManager 的实例', () => {
      const m = new ToolMetadataManager();
      expect(m).toBeInstanceOf(ToolMetadataManager);
    });

    it('应该创建带 ConfigManager 的实例', () => {
      const configManager = new ConfigManager();
      const m = new ToolMetadataManager(configManager);
      expect(m).toBeInstanceOf(ToolMetadataManager);
    });
  });

  describe('load - 从文件加载元数据', () => {
    it('应该成功加载数组格式的元数据', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'test_tool_1',
          description: 'Test tool 1',
          parameters: {
            param1: { type: 'string', description: 'Parameter 1' }
          }
        },
        {
          name: 'test_tool_2',
          description: 'Test tool 2',
          parameters: {
            param2: { type: 'number', description: 'Parameter 2' }
          }
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      expect(manager.get('test_tool_1')).toEqual(metadata[0]);
      expect(manager.get('test_tool_2')).toEqual(metadata[1]);
    });

    it('应该成功加载对象格式的元数据', async () => {
      const metadata: Record<string, ToolMetadata> = {
        test_tool_1: {
          name: 'test_tool_1',
          description: 'Test tool 1',
          parameters: {
            param1: { type: 'string', description: 'Parameter 1' }
          }
        }
      };

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      expect(manager.get('test_tool_1')).toEqual(metadata.test_tool_1);
    });

    it('应该在文件不存在时抛出错误', async () => {
      await expect(manager.load('nonexistent.json')).rejects.toThrow();
    });

    it('应该在 JSON 格式无效时抛出错误', async () => {
      writeFileSync(testMetadataPath, '{ invalid json }', 'utf-8');

      await expect(manager.load(testMetadataPath)).rejects.toThrow('Invalid JSON');
    });

    it('应该在元数据缺少 name 字段时抛出错误', async () => {
      const metadata = [
        {
          description: 'Test tool',
          parameters: {}
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await expect(manager.load(testMetadataPath)).rejects.toThrow('name is required');
    });

    it('应该在元数据验证失败时抛出错误', async () => {
      const metadata = [
        {
          name: 'test_tool',
          description: 'Test tool',
          parameters: 'invalid'
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await expect(manager.load(testMetadataPath)).rejects.toThrow('parameters is required');
    });

    it('应该支持带可选字段的元数据', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'test_tool',
          description: 'Test tool',
          parameters: {},
          tags: ['tag1', 'tag2'],
          toolGroup: 'group1',
          version: '1.0.0'
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      const result = manager.get('test_tool');
      expect(result?.tags).toEqual(['tag1', 'tag2']);
      expect(result?.toolGroup).toBe('group1');
      expect(result?.version).toBe('1.0.0');
    });

    it('应该覆盖已存在的元数据', async () => {
      const metadata1: ToolMetadata[] = [
        {
          name: 'test_tool',
          description: 'Test tool v1',
          parameters: {}
        }
      ];

      const metadata2: ToolMetadata[] = [
        {
          name: 'test_tool',
          description: 'Test tool v2',
          parameters: {}
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata1), 'utf-8');
      await manager.load(testMetadataPath);

      writeFileSync(testMetadataPath, JSON.stringify(metadata2), 'utf-8');
      await manager.load(testMetadataPath);

      expect(manager.get('test_tool')?.description).toBe('Test tool v2');
    });
  });

  describe('get - 获取工具元数据', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该返回存在的工具元数据', () => {
      const metadata = manager.get('tool1');
      expect(metadata).toBeDefined();
      expect(metadata?.name).toBe('tool1');
    });

    it('应该返回 undefined 对于不存在的工具', () => {
      const metadata = manager.get('nonexistent');
      expect(metadata).toBeUndefined();
    });
  });

  describe('getAll - 获取所有元数据', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        },
        {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该返回所有元数据', () => {
      const all = manager.getAll();
      expect(Object.keys(all)).toEqual(['tool1', 'tool2']);
      expect(all.tool1.name).toBe('tool1');
      expect(all.tool2.name).toBe('tool2');
    });
  });

  describe('validate - 元数据验证', () => {
    it('应该验证有效的元数据', () => {
      const metadata: ToolMetadata = {
        name: 'test_tool',
        description: 'Test tool',
        parameters: {
          param1: { type: 'string', description: 'Param 1' }
        }
      };

      const result = manager.validate(metadata);
      expect(result.valid).toBe(true);
      expect(result.errors).toBeUndefined();
    });

    it('应该在缺少 name 时验证失败', () => {
      const metadata = {
        description: 'Test tool',
        parameters: {}
      };

      const result = manager.validate(metadata);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('name is required and must be a string');
    });

    it('应该在缺少 description 时验证失败', () => {
      const metadata = {
        name: 'test_tool',
        parameters: {}
      };

      const result = manager.validate(metadata);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('description is required and must be a string');
    });

    it('应该在缺少 parameters 时验证失败', () => {
      const metadata = {
        name: 'test_tool',
        description: 'Test tool'
      };

      const result = manager.validate(metadata);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain('parameters is required and must be an object');
    });

    it('应该在参数缺少 type 时验证失败', () => {
      const metadata: ToolMetadata = {
        name: 'test_tool',
        description: 'Test tool',
        parameters: {
          param1: { description: 'Param 1' } as any
        }
      };

      const result = manager.validate(metadata);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain("parameter 'param1': type is required and must be a string");
    });

    it('应该在参数缺少 description 时验证失败', () => {
      const metadata: ToolMetadata = {
        name: 'test_tool',
        description: 'Test tool',
        parameters: {
          param1: { type: 'string' } as any
        }
      };

      const result = manager.validate(metadata);
      expect(result.valid).toBe(false);
      expect(result.errors).toContain("parameter 'param1': description is required and must be a string");
    });
  });

  describe('invalidate - 清除缓存', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        },
        {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该清除指定工具的缓存', () => {
      expect(manager.has('tool1')).toBe(true);
      manager.invalidate('tool1');
      expect(manager.has('tool1')).toBe(false);
      expect(manager.has('tool2')).toBe(true);
    });

    it('应该清除所有缓存', () => {
      expect(manager.has('tool1')).toBe(true);
      expect(manager.has('tool2')).toBe(true);
      manager.invalidate();
      expect(manager.has('tool1')).toBe(false);
      expect(manager.has('tool2')).toBe(false);
    });

    it('清除不存在工具应该不抛出错误', () => {
      expect(() => manager.invalidate('nonexistent')).not.toThrow();
    });
  });

  describe('getStats - 获取统计信息', () => {
    it('应该返回初始统计信息', () => {
      const stats = manager.getStats();
      expect(stats.total).toBe(0);
      expect(stats.cached).toBe(0);
      expect(stats.invalid).toBe(0);
    });

    it('应该返回正确的统计信息', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        },
        {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);

      const stats = manager.getStats();
      expect(stats.total).toBe(2);
      expect(stats.cached).toBe(2);
      expect(stats.invalid).toBe(0);
    });
  });

  describe('setMetadataMap - 批量设置元数据', () => {
    it('应该批量设置元数据', () => {
      const metadataMap: Record<string, ToolMetadata> = {
        tool1: {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        },
        tool2: {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {}
        }
      };

      manager.setMetadataMap(metadataMap);

      expect(manager.get('tool1')).toEqual(metadataMap.tool1);
      expect(manager.get('tool2')).toEqual(metadataMap.tool2);
    });

    it('应该覆盖已存在的元数据', () => {
      manager.setMetadataMap({
        tool1: {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        }
      });

      manager.setMetadataMap({
        tool1: {
          name: 'tool1',
          description: 'Updated Tool 1',
          parameters: {}
        }
      });

      expect(manager.get('tool1')?.description).toBe('Updated Tool 1');
    });
  });

  describe('has - 检查工具是否存在', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该返回 true 对于存在的工具', () => {
      expect(manager.has('tool1')).toBe(true);
    });

    it('应该返回 false 对于不存在的工具', () => {
      expect(manager.has('nonexistent')).toBe(false);
    });
  });

  describe('listNames - 列出所有工具名称', () => {
    it('应该返回空数组对于空管理器', () => {
      const names = manager.listNames();
      expect(names).toEqual([]);
    });

    it('应该返回所有工具名称', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        },
        {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {}
        },
        {
          name: 'tool3',
          description: 'Tool 3',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);

      const names = manager.listNames();
      expect(names).toContain('tool1');
      expect(names).toContain('tool2');
      expect(names).toContain('tool3');
    });
  });

  describe('filterByTags - 按标签过滤工具', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {},
          tags: ['tag1', 'tag2']
        },
        {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {},
          tags: ['tag1', 'tag3']
        },
        {
          name: 'tool3',
          description: 'Tool 3',
          parameters: {},
          tags: ['tag2', 'tag3']
        },
        {
          name: 'tool4',
          description: 'Tool 4',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该按单个标签过滤', () => {
      const result = manager.filterByTags(['tag1']);
      expect(result.length).toBe(2);
      expect(result.map(t => t.name)).toEqual(['tool1', 'tool2']);
    });

    it('应该按多个标签过滤（AND 关系）', () => {
      const result = manager.filterByTags(['tag1', 'tag2']);
      expect(result.length).toBe(1);
      expect(result[0].name).toBe('tool1');
    });

    it('应该返回空数组对于无匹配', () => {
      const result = manager.filterByTags(['tag1', 'tag2', 'tag3', 'tag4']);
      expect(result.length).toBe(0);
    });

    it('应该忽略没有标签的工具', () => {
      const result = manager.filterByTags(['tag4']);
      expect(result.length).toBe(0);
    });
  });

  describe('filterByToolGroup - 按工具组过滤工具', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {},
          toolGroup: 'group1'
        },
        {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {},
          toolGroup: 'group1'
        },
        {
          name: 'tool3',
          description: 'Tool 3',
          parameters: {},
          toolGroup: 'group2'
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该按工具组过滤', () => {
      const result = manager.filterByToolGroup('group1');
      expect(result.length).toBe(2);
      expect(result.map(t => t.name)).toEqual(['tool1', 'tool2']);
    });

    it('应该返回空数组对于不存在的工具组', () => {
      const result = manager.filterByToolGroup('group3');
      expect(result.length).toBe(0);
    });
  });

  describe('getParameters - 获取工具的参数定义', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {
            param1: { type: 'string', description: 'Param 1' },
            param2: { type: 'number', description: 'Param 2' }
          }
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该返回工具的参数定义', () => {
      const params = manager.getParameters('tool1');
      expect(params).toBeDefined();
      expect(params?.param1).toEqual({ type: 'string', description: 'Param 1' });
      expect(params?.param2).toEqual({ type: 'number', description: 'Param 2' });
    });

    it('应该返回 undefined 对于不存在的工具', () => {
      const params = manager.getParameters('nonexistent');
      expect(params).toBeUndefined();
    });
  });

  describe('hasTag - 检查工具是否有指定标签', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {},
          tags: ['tag1', 'tag2']
        },
        {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该返回 true 如果工具有指定标签', () => {
      expect(manager.hasTag('tool1', 'tag1')).toBe(true);
      expect(manager.hasTag('tool1', 'tag2')).toBe(true);
    });

    it('应该返回 false 如果工具没有指定标签', () => {
      expect(manager.hasTag('tool1', 'tag3')).toBe(false);
    });

    it('应该返回 false 如果工具没有标签', () => {
      expect(manager.hasTag('tool2', 'tag1')).toBe(false);
    });

    it('应该返回 false 对于不存在的工具', () => {
      expect(manager.hasTag('nonexistent', 'tag1')).toBe(false);
    });
  });

  describe('getVersion - 获取工具版本', () => {
    beforeEach(async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {},
          version: '1.0.0'
        },
        {
          name: 'tool2',
          description: 'Tool 2',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);
    });

    it('应该返回工具版本', () => {
      const version = manager.getVersion('tool1');
      expect(version).toBe('1.0.0');
    });

    it('应该返回 undefined 对于没有版本的工具', () => {
      const version = manager.getVersion('tool2');
      expect(version).toBeUndefined();
    });

    it('应该返回 undefined 对于不存在的工具', () => {
      const version = manager.getVersion('nonexistent');
      expect(version).toBeUndefined();
    });
  });

  describe('createMetadataManager - 工厂函数', () => {
    it('应该创建不带 ConfigManager 的实例', () => {
      const m = createMetadataManager();
      expect(m).toBeInstanceOf(ToolMetadataManager);
    });

    it('应该创建带 ConfigManager 的实例', () => {
      const configManager = new ConfigManager();
      const m = createMetadataManager(configManager);
      expect(m).toBeInstanceOf(ToolMetadataManager);
    });
  });

  describe('边界情况', () => {
    it('应该处理空文件', async () => {
      writeFileSync(testMetadataPath, '[]', 'utf-8');

      await manager.load(testMetadataPath);

      expect(manager.getStats().total).toBe(0);
    });

    it('应该处理空对象文件', async () => {
      writeFileSync(testMetadataPath, '{}', 'utf-8');

      await manager.load(testMetadataPath);

      expect(manager.getStats().total).toBe(0);
    });

    it('应该处理大型元数据集', async () => {
      const metadata: ToolMetadata[] = [];
      for (let i = 0; i < 1000; i++) {
        metadata.push({
          name: `tool${i}`,
          description: `Tool ${i}`,
          parameters: {}
        });
      }

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      const stats = manager.getStats();
      expect(stats.total).toBe(1000);
    });

    it('应该处理重复的工具名称', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'duplicate_tool',
          description: 'Version 1',
          parameters: {}
        },
        {
          name: 'duplicate_tool',
          description: 'Version 2',
          parameters: {}
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      // 应该保留最后一个
      expect(manager.get('duplicate_tool')?.description).toBe('Version 2');
      expect(manager.getStats().total).toBe(1);
    });

    it('应该处理参数中包含特殊字符', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool_with_special_chars',
          description: 'Tool with special chars: <>&"\'',
          parameters: {
            'param-with-dash': { type: 'string', description: 'Param with dash' },
            'param_with_underscore': { type: 'string', description: 'Param with underscore' }
          }
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      const result = manager.get('tool_with_special_chars');
      expect(result?.description).toContain('<>&"\'');
      expect(result?.parameters['param-with-dash']).toBeDefined();
    });

    it('应该处理标签数组为空的情况', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {},
          tags: []
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      const result = manager.get('tool1');
      expect(result?.tags).toEqual([]);
    });

    it('应该处理参数枚举为空数组', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {
            param1: { type: 'string', description: 'Param 1', enum: [] }
          }
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      const result = manager.get('tool1');
      expect(result?.parameters.param1.enum).toEqual([]);
    });

    it('应该处理中文标签和描述', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: '中文工具',
          description: '这是一个中文描述',
          parameters: {},
          tags: ['标签1', '标签2']
        }
      ];

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');

      await manager.load(testMetadataPath);

      const result = manager.get('中文工具');
      expect(result?.description).toBe('这是一个中文描述');
      expect(result?.tags).toEqual(['标签1', '标签2']);
    });
  });

  describe('性能测试', () => {
    it('应该快速获取单个元数据', async () => {
      const metadata: ToolMetadata[] = [
        {
          name: 'tool1',
          description: 'Tool 1',
          parameters: {}
        }
      ];
      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);

      const start = Date.now();
      for (let i = 0; i < 10000; i++) {
        manager.get('tool1');
      }
      const elapsed = Date.now() - start;

      expect(elapsed).toBeLessThan(100); // 10,000次查询应在100ms内完成
    });

    it('应该快速过滤大量工具', async () => {
      const metadata: ToolMetadata[] = [];
      for (let i = 0; i < 1000; i++) {
        metadata.push({
          name: `tool${i}`,
          description: `Tool ${i}`,
          parameters: {},
          tags: ['tag1', 'tag2']
        });
      }

      writeFileSync(testMetadataPath, JSON.stringify(metadata), 'utf-8');
      await manager.load(testMetadataPath);

      const start = Date.now();
      const result = manager.filterByTags(['tag1']);
      const elapsed = Date.now() - start;

      expect(result.length).toBe(1000);
      expect(elapsed).toBeLessThan(50); // 过滤应在50ms内完成
    });
  });
});
