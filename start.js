#!/usr/bin/env node
/* global console, process */
/**
 * Agent Society 服务器启动脚本
 *
 * 用法:
 *   bun start.js [数据目录] [选项]
 *   node start.js [数据目录] [选项]
 *
 * 选项:
 *   --port, -p <端口>  HTTP 服务器端口 (覆盖配置文件)
 *   --no-browser       不自动打开浏览器
 *
 * 示例:
 *   bun start.js                           # 使用默认配置
 *   bun start.js ./my-data                 # 自定义数据目录
 *   bun start.js --port 3001               # 自定义端口
 *   bun start.js ./my-data -p 3001 --no-browser
 */

import { exec } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

/**
 * 解析命令行参数
 * @param {string[]} args - process.argv.slice(2)
 * @returns {{dataDir: string, port: number|null, openBrowser: boolean}}
 */
export function parseArgs(args) {
  let dataDir = null; // 改为 null，让配置文件的设置生效
  let port = null;
  let openBrowser = true;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if (arg === '--port' || arg === '-p') {
      const portStr = args[++i];
      const parsed = parseInt(portStr, 10);
      if (!isNaN(parsed) && parsed >= 1 && parsed <= 65535) {
        port = parsed;
      }
    } else if (arg === '--no-browser') {
      openBrowser = false;
    } else if (!arg.startsWith('-')) {
      dataDir = arg;
    }
  }

  return { dataDir, port, openBrowser };
}

/**
 * 获取打开浏览器的命令
 * @param {string} platform - process.platform
 * @returns {string} 打开浏览器的命令
 */
export function getBrowserCommand(platform) {
  switch (platform) {
    case 'darwin':
      return 'open';
    case 'win32':
      return 'start';
    default:
      return 'xdg-open';
  }
}

/**
 * 打开浏览器
 * @param {string} url - 要打开的 URL
 * @returns {Promise<void>}
 */
export async function openBrowserUrl(url) {
  const cmd = getBrowserCommand(process.platform);

  return new Promise((resolve) => {
    // Windows 的 start 命令需要特殊处理
    const fullCmd = process.platform === 'win32' ? `${cmd} "" "${url}"` : `${cmd} "${url}"`;

    exec(fullCmd, (error) => {
      if (error) {
        console.warn(`无法自动打开浏览器: ${error.message}`);
        console.log(`请手动打开: ${url}`);
      }
      resolve();
    });
  });
}

/**
 * 主启动函数
 */
async function main() {
  // Node.js 无法直接加载 src 下的 TypeScript。运行入口统一使用构建产物，
  // 并延迟导入，确保参数解析等纯函数可以在未构建时被测试代码导入。
  const [{ AgentSociety }, { Config }] = await Promise.all([
    import('./dist/platform/core/agent_society.js'),
    import('./dist/platform/utils/config/config.js'),
  ]);

  const args = process.argv.slice(2);
  const { dataDir, port: cliPort, openBrowser } = parseArgs(args);

  // 解析绝对路径（只在 dataDir 不为 null 时）
  const absoluteDataDir = dataDir !== null ? path.resolve(dataDir) : null;

  // 1. 创建 Config 服务实例
  const configService = new Config('config');

  // 2. 加载配置文件
  const config = await configService.loadApp({ dataDir: absoluteDataDir });

  // 3. 命令行参数覆盖配置文件
  const port = cliPort ?? config.httpPort;

  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║           Agent Society Server                             ║');
  console.log('╚════════════════════════════════════════════════════════════╝');
  console.log();
  console.log(`数据目录: ${absoluteDataDir || config.runtimeDir}`);
  console.log(`HTTP 端口: ${port}`);
  console.log();

  // 确保数据目录存在（如果指定了 dataDir）
  if (absoluteDataDir && !existsSync(absoluteDataDir)) {
    console.log(`创建数据目录: ${absoluteDataDir}`);
    await mkdir(absoluteDataDir, { recursive: true });
  }

  try {
    // 4. 创建 AgentSociety，传递 Config 服务实例和已加载的配置
    const society = new AgentSociety({
      configService, // 传递 Config 服务实例（单例）
      config, // 传递已加载的配置对象
      dataDir: absoluteDataDir, // 可能是 null
      enableHttp: true,
      httpPort: port,
    });

    await society.init();

    // 优雅关停：Ctrl+C / SIGTERM 时先走系统的关闭流程，
    // 把后端会话（dsh/codex/claude 等子进程连接）释放掉再退出，
    // 避免对端把会话留在“仍在进行”的残留状态，下次启动接不上。
    let shuttingDown = false;
    const shutdownGracefully = async (signal) => {
      if (shuttingDown) {
        return;
      }
      shuttingDown = true;
      console.log(`\n收到 ${signal}，正在优雅关停…`);
      const forceTimer = setTimeout(() => process.exit(0), 30000);
      try {
        await society.shutdown();
      } catch (shutdownError) {
        console.error(`关停过程中出错: ${shutdownError?.message ?? String(shutdownError)}`);
      } finally {
        clearTimeout(forceTimer);
        process.exit(0);
      }
    };
    process.on('SIGINT', () => void shutdownGracefully('SIGINT'));
    process.on('SIGTERM', () => void shutdownGracefully('SIGTERM'));

    const serverUrl = `http://localhost:${port}/web/`;
    console.log(`服务器已启动: ${serverUrl}`);
    console.log();
    console.log('按 Ctrl+C 停止服务器');
    console.log();

    // 自动打开浏览器
    if (openBrowser) {
      console.log('正在打开浏览器...');
      await openBrowserUrl(serverUrl);
    }
  } catch (error) {
    const message = error?.message ?? String(error);

    // 检查是否是端口占用错误
    if (
      message.includes('EADDRINUSE') ||
      message.includes('address already in use') ||
      message.includes('HTTP服务器启动失败')
    ) {
      console.error(`错误: 端口 ${port} 已被占用或HTTP服务器启动失败`);
      console.error(`请尝试使用其他端口: node start.js --port <其他端口>`);
      console.error(`详细错误: ${message}`);
      process.exit(1);
    }

    console.error(`启动失败: ${message}`);
    if (error?.stack) {
      console.error(`堆栈跟踪:\n${error.stack}`);
    }
    process.exit(1);
  }
}

// 仅在直接执行时启动；测试或其他模块导入本文件时不产生副作用。
const isDirectExecution = process.argv[1]
  ? import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
  : false;

if (isDirectExecution) {
  main().catch((err) => {
    console.error('启动错误:', err);
    process.exit(1);
  });
}
