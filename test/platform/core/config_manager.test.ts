/**
 * ConfigManager 单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { ConfigManager, createConfigManager, ConfigPaths, ConfigChangeEvent } from '../../src/platform/core/config_manager';
import { writeFile, unlink } from 'fs/promises';
import { join } from 'path';

// 测试目录
const TEST_DIR = join(process.cwd(), 'test-data', 'config-test');

// 创建测试配置
async function setupTestConfig(): Promise<ConfigPaths> {
  const appConfig = {
    server: {
      port: 3000,
      host: 'localhost'
    },
    database: {
      url: 'mongodb://localhost:27017',
      name: 'test-db'
    },
    features: {
      enableAuth: true,
      enableCache: false
    }
  };

  const llmServices = {
    services: [
      {
        id: 'openai',
        name: 'OpenAI',
        baseURL: 'https://api.openai.com/v1',
        model: 'gpt-4'
      }
    ]
  };

  const agents = {
    roles: [
      {
        id: 'developer',
        name: 'Developer'
      }
    ]
  };

  const appConfigPath = join(TEST_DIR, 'app.json');
  const llmConfigPath = join(TEST_DIR, 'llmservices.json');
  const agentsConfigPath = join(TEST_DIR, 'agents.json');

  await writeFile(appConfigPath, JSON.stringify(appConfig, null, 2));
  await writeFile(llmConfigPath, JSON.stringify(llmServices, null, 2));
  await writeFile(agentsConfigPath, JSON.stringify(agents, null, 2));

  return {
    appConfig: appConfigPath,
    llmServices: llmConfigPath,
    agents: agentsConfigPath
  };
}

// 清理测试配置
async function cleanupTestConfig() {
  const files = ['app.json', 'llmservices.json', 'agents.json'];
  for (const file of files) {
    try {
      await unlink(join(TEST_DIR, file));
    } catch (error) {
      // 忽略错误
    }
  }
}

describe('ConfigManager', () => {
  let manager: ConfigManager;
  let configPaths: ConfigPaths;

  beforeEach(async () => {
    manager = new ConfigManager();
    configPaths = await setupTestConfig();
  });

  afterEach(async () => {
    manager.clear();
    await cleanupTestConfig();
  });

  describe('配置加载', () => {
    it('应该能够加载配置文件', async () => {
      await manager.load(configPaths);

      expect(manager.isLoaded()).toBe(true);
    });

    it('应该能够加载所有配置文件', async () => {
      await manager.load(configPaths);

      const allConfig = manager.getAll();
      expect(allConfig.server).toBeDefined();
      expect(allConfig.services).toBeDefined();
      expect(allConfig.roles).toBeDefined();
    });

    it('应该能够正确解析嵌套配置', async () => {
      await manager.load(configPaths);

      const port = manager.get('server.port');
      expect(port).toBe(3000);

      const host = manager.get('server.host');
      expect(host).toBe('localhost');
    });

    it('加载不存在的文件应该不报错', async () => {
      await expect(
        manager.load({
          appConfig: '/nonexistent/path/app.json'
        })
      ).resolves.not.toThrow();
    });

    it('应该能够获取所有配置', async () => {
      await manager.load(configPaths);

      const allConfig = manager.getAll();
      expect(allConfig).toBeDefined();
      expect(typeof allConfig).toBe('object');
    });
  });

  describe('配置获取', () => {
    beforeEach(async () => {
      await manager.load(configPaths);
    });

    it('应该能够获取简单的配置值', () => {
      const port = manager.get('server.port');
      expect(port).toBe(3000);
    });

    it('应该能够获取嵌套的配置值', () => {
      const dbUrl = manager.get('database.url');
      expect(dbUrl).toBe('mongodb://localhost:27017');
    });

    it('应该能够返回默认值', () => {
      const value = manager.get('nonexistent.key', 'default-value');
      expect(value).toBe('default-value');
    });

    it('不存在的键应该返回 undefined', () => {
      const value = manager.get('nonexistent.key');
      expect(value).toBeUndefined();
    });

    it('应该能够获取布尔值', () => {
      const enableAuth = manager.get('features.enableAuth');
      expect(enableAuth).toBe(true);

      const enableCache = manager.get('features.enableCache');
      expect(enableCache).toBe(false);
    });

    it('应该能够获取对象', () => {
      const server = manager.get('server');
      expect(server).toEqual({
        port: 3000,
        host: 'localhost'
      });
    });

    it('应该能够获取数组', () => {
      const services = manager.get('services');
      expect(Array.isArray(services)).toBe(true);
      expect(services).toHaveLength(1);
      expect(services[0].id).toBe('openai');
    });
  });

  describe('配置设置', () => {
    beforeEach(async () => {
      await manager.load(configPaths);
    });

    it('应该能够设置新的配置值', () => {
      manager.set('newKey', 'newValue');
      const value = manager.get('newKey');
      expect(value).toBe('newValue');
    });

    it('应该能够修改已存在的配置值', () => {
      manager.set('server.port', 4000);
      const port = manager.get('server.port');
      expect(port).toBe(4000);
    });

    it('应该能够设置嵌套配置值', () => {
      manager.set('server.newField', 'test');
      const value = manager.get('server.newField');
      expect(value).toBe('test');
    });

    it('应该能够设置深层嵌套的配置值', () => {
      manager.set('deep.nested.key', 'value');
      const value = manager.get('deep.nested.key');
      expect(value).toBe('value');
    });

    it('应该能够设置对象', () => {
      const newObj = { a: 1, b: 2 };
      manager.set('newObject', newObj);
      const value = manager.get('newObject');
      expect(value).toEqual(newObj);
    });

    it('应该能够设置数组', () => {
      const newArr = [1, 2, 3];
      manager.set('newArray', newArr);
      const value = manager.get('newArray');
      expect(value).toEqual(newArr);
    });
  });

  describe('配置监听', () => {
    beforeEach(async () => {
      await manager.load(configPaths);
    });

    it('应该能够监听配置变化', () => {
      let changeEvent: ConfigChangeEvent | null = null;

      manager.watch('server.port', (event) => {
        changeEvent = event;
      });

      manager.set('server.port', 4000);

      expect(changeEvent).not.toBeNull();
      expect(changeEvent!.key).toBe('server.port');
      expect(changeEvent!.oldValue).toBe(3000);
      expect(changeEvent!.newValue).toBe(4000);
    });

    it('应该能够取消监听', () => {
      let callCount = 0;

      const unwatch = manager.watch('server.port', () => {
        callCount++;
      });

      manager.set('server.port', 4000);
      expect(callCount).toBe(1);

      unwatch();
      manager.set('server.port', 5000);
      expect(callCount).toBe(1);
    });

    it('应该能够监听所有配置变化', () => {
      const events: ConfigChangeEvent[] = [];

      manager.watchAll((event) => {
        events.push(event);
      });

      manager.set('server.port', 4000);
      manager.set('server.host', '127.0.0.1');
      manager.set('newKey', 'newValue');

      expect(events).toHaveLength(3);
      expect(events[0].key).toBe('server.port');
      expect(events[1].key).toBe('server.host');
      expect(events[2].key).toBe('newKey');
    });

    it('应该能够取消监听所有配置', () => {
      let callCount = 0;

      const unwatch = manager.watchAll(() => {
        callCount++;
      });

      manager.set('server.port', 4000);
      expect(callCount).toBe(1);

      unwatch();
      manager.set('server.port', 5000);
      expect(callCount).toBe(1);
    });

    it('应该能够监听多个键', () => {
      let portEvent: ConfigChangeEvent | null = null;
      let hostEvent: ConfigChangeEvent | null = null;

      manager.watch('server.port', (event) => {
        portEvent = event;
      });

      manager.watch('server.host', (event) => {
        hostEvent = event;
      });

      manager.set('server.port', 4000);
      manager.set('server.host', '127.0.0.1');

      expect(portEvent).not.toBeNull();
      expect(hostEvent).not.toBeNull();
    });
  });

  describe('配置重新加载', () => {
    beforeEach(async () => {
      await manager.load(configPaths);
    });

    it('应该能够重新加载配置', async () => {
      await manager.reload();
      expect(manager.isLoaded()).toBe(true);
    });

    it('重新加载后配置应该更新', async () => {
      // 修改配置文件
      const appConfigPath = configPaths.appConfig!;
      const newConfig = {
        server: {
          port: 9999,
          host: 'example.com'
        }
      };
      await writeFile(appConfigPath, JSON.stringify(newConfig, null, 2));

      await manager.reload();

      const port = manager.get('server.port');
      expect(port).toBe(9999);
    });

    it('重新加载应该触发变更事件', async () => {
      let changeEvent: ConfigChangeEvent | null = null;

      manager.watch('server.port', (event) => {
        changeEvent = event;
      });

      // 修改配置文件
      const appConfigPath = configPaths.appConfig!;
      const newConfig = {
        server: {
          port: 9999,
          host: 'localhost'
        }
      };
      await writeFile(appConfigPath, JSON.stringify(newConfig, null, 2));

      await manager.reload();

      expect(changeEvent).not.toBeNull();
      expect(changeEvent!.key).toBe('server.port');
      expect(changeEvent!.oldValue).toBe(3000);
      expect(changeEvent!.newValue).toBe(9999);
    });

    it('在未加载时重新加载应该抛出错误', async () => {
      const newManager = new ConfigManager();
      await expect(newManager.reload()).rejects.toThrow('has not been loaded yet');
    });
  });

  describe('配置缓存', () => {
    beforeEach(async () => {
      await manager.load(configPaths);
    });

    it('应该能够缓存配置值', () => {
      const stats = manager.getCacheStats();
      expect(stats.size).toBe(0);

      // 第一次访问
      manager.get('server.port');
      const stats1 = manager.getCacheStats();
      expect(stats1.size).toBe(1);

      // 第二次访问应该命中缓存
      manager.get('server.port');
      const stats2 = manager.getCacheStats();
      expect(stats2.size).toBe(1);
    });

    it('设置配置应该清除缓存', () => {
      manager.get('server.port');
      manager.get('server.host');

      let stats = manager.getCacheStats();
      expect(stats.size).toBeGreaterThanOrEqual(2);

      manager.set('server.port', 4000);
      stats = manager.getCacheStats();
      // 相关缓存应该被清除
      expect(stats.keys.includes('server.port')).toBe(false);
    });

    it('应该能够清除所有缓存', () => {
      manager.get('server.port');
      manager.get('server.host');
      manager.get('database.url');

      let stats = manager.getCacheStats();
      expect(stats.size).toBeGreaterThan(0);

      manager.clearCache();
      stats = manager.getCacheStats();
      expect(stats.size).toBe(0);
    });

    it('应该能够禁用缓存', async () => {
      const noCacheManager = new ConfigManager({ enableCache: false });
      await noCacheManager.load(configPaths);

      noCacheManager.get('server.port');
      const stats = noCacheManager.getCacheStats();
      expect(stats.size).toBe(0);

      noCacheManager.clear();
    });

    it('重新加载应该清除缓存', async () => {
      manager.get('server.port');
      manager.get('server.host');

      let stats = manager.getCacheStats();
      expect(stats.size).toBeGreaterThan(0);

      await manager.reload();
      stats = manager.getCacheStats();
      expect(stats.size).toBe(0);
    });
  });

  describe('配置验证', () => {
    beforeEach(async () => {
      await manager.load(configPaths);
    });

    it('应该能够添加验证规则', () => {
      manager.addValidationRule({
        key: 'test.key',
        required: true,
        type: 'string'
      });

      // 验证应该通过
      manager.set('test.key', 'valid-value');
      expect(manager.get('test.key')).toBe('valid-value');
    });

    it('应该能够验证必填字段', () => {
      manager.addValidationRule({
        key: 'required.key',
        required: true
      });

      expect(() => {
        manager.set('required.key', null);
      }).toThrow('is required');

      expect(() => {
        manager.set('required.key', undefined);
      }).toThrow('is required');
    });

    it('应该能够验证字段类型', () => {
      manager.addValidationRule({
        key: 'typed.key',
        type: 'number'
      });

      expect(() => {
        manager.set('typed.key', 'not-a-number');
      }).toThrow('must be of type');

      manager.set('typed.key', 123);
      expect(manager.get('typed.key')).toBe(123);
    });

    it('应该能够使用自定义验证器', () => {
      manager.addValidationRule({
        key: 'email.key',
        validator: (value) => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
      });

      expect(() => {
        manager.set('email.key', 'invalid-email');
      }).toThrow('failed validation');

      manager.set('email.key', 'valid@example.com');
      expect(manager.get('email.key')).toBe('valid@example.com');
    });

    it('应该能够提供默认值', () => {
      manager.addValidationRule({
        key: 'default.key',
        defaultValue: 'default-value'
      });

      const value = manager.get('default.key');
      expect(value).toBe('default-value');
    });

    it('应该能够移除验证规则', () => {
      manager.addValidationRule({
        key: 'removable.key',
        required: true
      });

      // 先添加规则
      expect(() => {
        manager.set('removable.key', null);
      }).toThrow();

      // 移除规则
      manager.removeValidationRule('removable.key');

      // 现在应该可以设置 null
      manager.set('removable.key', null);
      expect(manager.get('removable.key')).toBeNull();
    });

    it('应该能够禁用验证', async () => {
      const noValidationManager = new ConfigManager({ enableValidation: false });
      await noValidationManager.load(configPaths);

      noValidationManager.addValidationRule({
        key: 'test.key',
        required: true
      });

      // 验证被禁用，不应该抛出错误
      expect(() => {
        noValidationManager.set('test.key', null);
      }).not.toThrow();

      noValidationManager.clear();
    });
  });

  describe('工具方法', () => {
    it('应该能够检查是否已加载', async () => {
      expect(manager.isLoaded()).toBe(false);

      await manager.load(configPaths);
      expect(manager.isLoaded()).toBe(true);
    });

    it('应该能够清除所有配置', async () => {
      await manager.load(configPaths);

      expect(manager.getAll()).toBeDefined();
      expect(manager.isLoaded()).toBe(true);

      manager.clear();

      expect(manager.getAll()).toEqual({});
      expect(manager.isLoaded()).toBe(false);
    });

    it('应该能够获取缓存统计', async () => {
      await manager.load(configPaths);

      const stats1 = manager.getCacheStats();
      expect(stats1.size).toBe(0);

      manager.get('server.port');
      manager.get('server.host');

      const stats2 = manager.getCacheStats();
      expect(stats2.size).toBeGreaterThan(0);
      expect(stats2.keys).toContain('server.port');
      expect(stats2.keys).toContain('server.host');
    });
  });

  describe('工厂函数', () => {
    it('createConfigManager 应该能够创建并加载配置', async () => {
      const manager = await createConfigManager(configPaths);

      expect(manager.isLoaded()).toBe(true);
      expect(manager.get('server.port')).toBe(3000);

      manager.clear();
    });

    it('createConfigManager 应该支持选项参数', async () => {
      const manager = await createConfigManager(configPaths, {
        enableCache: false,
        enableValidation: false
      });

      expect(manager.isLoaded()).toBe(true);
      const stats = manager.getCacheStats();
      expect(stats.size).toBe(0);

      manager.clear();
    });
  });

  describe('边界情况', () => {
    beforeEach(async () => {
      await manager.load(configPaths);
    });

    it('应该能够处理空路径', () => {
      const value = manager.get('');
      expect(value).toEqual(manager.getAll());
    });

    it('应该能够处理深层嵌套路径', () => {
      manager.set('a.b.c.d.e.f', 'deep-value');
      const value = manager.get('a.b.c.d.e.f');
      expect(value).toBe('deep-value');
    });

    it('应该能够处理中间路径不存在的情况', () => {
      const value = manager.get('nonexistent.deep.path', 'default');
      expect(value).toBe('default');
    });

    it('设置中间路径应该自动创建对象', () => {
      manager.set('new.nested.key', 'value');

      expect(manager.get('new')).toBeDefined();
      expect(manager.get('new.nested')).toBeDefined();
      expect(manager.get('new.nested.key')).toBe('value');
    });

    it('应该能够处理特殊字符的键', () => {
      manager.set('key-with-dash', 'value1');
      manager.set('key_with_underscore', 'value2');

      expect(manager.get('key-with-dash')).toBe('value1');
      expect(manager.get('key_with_underscore')).toBe('value2');
    });
  });

  describe('变更事件', () => {
    beforeEach(async () => {
      await manager.load(configPaths);
    });

    it('变更事件应该包含时间戳', () => {
      let timestamp: number | null = null;

      manager.watch('server.port', (event) => {
        timestamp = event.timestamp;
      });

      manager.set('server.port', 4000);

      expect(timestamp).not.toBeNull();
      expect(timestamp).toBeGreaterThan(0);
    });

    it('设置相同值不应该触发事件', () => {
      let callCount = 0;

      manager.watch('server.port', () => {
        callCount++;
      });

      manager.set('server.port', 3000); // 相同的值
      manager.set('server.port', 4000); // 不同的值

      expect(callCount).toBe(1);
    });

    it('事件应该包含新旧值', () => {
      let event: ConfigChangeEvent | null = null;

      manager.watch('server.port', (e) => {
        event = e;
      });

      manager.set('server.port', 4000);

      expect(event!.oldValue).toBe(3000);
      expect(event!.newValue).toBe(4000);
    });
  });
});
