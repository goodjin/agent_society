import { describe, it, expect, beforeEach, afterEach, jest } from '@jest/globals';
import fs from 'node:fs';
import path from 'node:path';
import { ToolDescriptionLoader } from '../../src/platform/utils/tool_description_loader.ts';

describe('ToolDescriptionLoader - 自动重新加载', () => {
  const testDir = path.join(process.cwd(), 'test/.tmp/tool_loader');
  const configPath = path.join(testDir, 'tool_descriptions.json');
  const localConfigPath = path.join(testDir, 'tool_descriptions.local.json');

  let loader;
  let consoleSpy;

  beforeEach(() => {
    // 创建测试目录
    if (!fs.existsSync(testDir)) {
      fs.mkdirSync(testDir, { recursive: true });
    }

    // 创建测试配置文件
    fs.writeFileSync(configPath, JSON.stringify({
      version: "1.0",
      tools: {
        test_tool: {
          description: "初始描述"
        }
      }
    }));

    // 监听日志
    consoleSpy = jest.spyOn(console, 'log').mockImplementation(() => {});
  });

  afterEach(() => {
    // 停止加载器
    if (loader) {
      loader.stopAutoReload();
    }

    // 清理测试目录
    if (fs.existsSync(testDir)) {
      fs.rmSync(testDir, { recursive: true, force: true });
    }

    // 恢复日志
    if (consoleSpy) {
      consoleSpy.mockRestore();
    }
  });

  describe('startAutoReload', () => {
    it('应该立即加载配置并启动定时器', () => {
      const mockLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
      };

      loader = new ToolDescriptionLoader({
        configDir: testDir,
        logger: mockLogger,
        autoReloadInterval: 1000  // 1秒用于测试
      });

      const result = loader.startAutoReload();

      expect(result.ok).toBe(true);
      expect(loader.loaded).toBe(true);
      expect(loader.descriptions.tools.test_tool.description).toBe("初始描述");
      expect(loader.reloadTimer).not.toBeNull();
      expect(mockLogger.info).toHaveBeenCalledWith(
        "工具描述自动重新加载已启动",
        { interval: "1秒" }
      );
    });

    it('应该检测到配置文件变化并重新加载', async () => {
      const mockLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
      };

      loader = new ToolDescriptionLoader({
        configDir: testDir,
        logger: mockLogger,
        autoReloadInterval: 500  // 500ms用于快速测试
      });

      loader.startAutoReload();

      // 等待初始加载
      await new Promise(resolve => setTimeout(resolve, 100));

      // 修改配置文件
      fs.writeFileSync(configPath, JSON.stringify({
        version: "1.0",
        tools: {
          test_tool: {
            description: "更新后的描述"
          }
        }
      }));

      // 等待重新加载（500ms + 缓冲时间）
      await new Promise(resolve => setTimeout(resolve, 700));

      // 验证配置已更新
      expect(loader.descriptions.tools.test_tool.description).toBe("更新后的描述");
      expect(mockLogger.info).toHaveBeenCalledWith(
        "检测到工具描述配置文件变化，正在重新加载...",
        { baseModified: true, localModified: false }
      );
    });

    it('不应该重复启动定时器', () => {
      const mockLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
      };

      loader = new ToolDescriptionLoader({
        configDir: testDir,
        logger: mockLogger,
        autoReloadInterval: 1000
      });

      const result1 = loader.startAutoReload();
      const result2 = loader.startAutoReload();

      expect(result1.ok).toBe(true);
      expect(result2.ok).toBe(true);
      expect(mockLogger.info).toHaveBeenCalledTimes(1); // 只启动一次
    });
  });

  describe('stopAutoReload', () => {
    it('应该停止定时器', () => {
      const mockLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
      };

      loader = new ToolDescriptionLoader({
        configDir: testDir,
        logger: mockLogger,
        autoReloadInterval: 1000
      });

      loader.startAutoReload();
      const timerId = loader.reloadTimer;
      expect(timerId).not.toBeNull();

      loader.stopAutoReload();

      expect(loader.reloadTimer).toBeNull();
      expect(mockLogger.info).toHaveBeenCalledWith(
        "工具描述自动重新加载已停止"
      );
    });

    it('多次停止应该安全', () => {
      const mockLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
      };

      loader = new ToolDescriptionLoader({
        configDir: testDir,
        logger: mockLogger
      });

      loader.startAutoReload();
      loader.stopAutoReload();
      loader.stopAutoReload();  // 第二次停止
      loader.stopAutoReload();  // 第三次停止

      expect(loader.reloadTimer).toBeNull();
    });
  });

  describe('isFileModified', () => {
    it('应该检测到新文件', () => {
      loader = new ToolDescriptionLoader({
        configDir: testDir,
        logger: { info: () => {}, warn: () => {}, error: () => {} }
      });

      const result = loader.isFileModified(configPath);
      expect(result).toBe(true);  // 第一次读取，缓存为空，认为被修改
    });

    it('应该检测到文件修改', async () => {
      loader = new ToolDescriptionLoader({
        configDir: testDir,
        logger: { info: () => {}, warn: () => {}, error: () => {} }
      });

      // 第一次读取
      loader.isFileModified(configPath);

      // 等待一段时间确保文件系统时间戳变化
      await new Promise(resolve => setTimeout(resolve, 1100));

      // 修改文件
      fs.writeFileSync(configPath, JSON.stringify({
        version: "1.0",
        tools: { modified: true }
      }));

      const result = loader.isFileModified(configPath);
      expect(result).toBe(true);
    });
  });

  describe('reloadIfNeeded', () => {
    it('文件未修改时不应该重新加载', () => {
      const mockLogger = {
        info: jest.fn(),
        warn: jest.fn(),
        error: jest.fn()
      };

      loader = new ToolDescriptionLoader({
        configDir: testDir,
        logger: mockLogger
      });

      loader.load();

      const initialDescription = loader.descriptions.tools.test_tool.description;

      loader.reloadIfNeeded();

      expect(loader.descriptions.tools.test_tool.description).toBe(initialDescription);
      expect(mockLogger.info).not.toHaveBeenCalledWith(
        "检测到工具描述配置文件变化，正在重新加载..."
      );
    });
  });
});
