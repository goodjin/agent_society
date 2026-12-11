#!/usr/bin/env bun
/**
 * 工作空间系统演示
 * 展示工作空间系统的主要功能
 */

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync, existsSync } from 'node:fs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const tempDir = path.join(__dirname, 'temp-workspace-demo');

console.log(`
╔═══════════════════════════════════════════════════════════╗
║          工作空间系统功能演示                                  ║
╚═══════════════════════════════════════════════════════════╝
`);

// 清理之前的演示
if (existsSync(tempDir)) {
  rmSync(tempDir, { recursive: true, force: true });
}

async function demo() {
  try {
    // 加载模块
    const { WorkspaceManager } = await import('./src/platform/services/workspace/workspace_manager.ts');
    const { SandboxController } = await import('./src/platform/services/workspace/sandbox_controller.ts');
    const { CommandExecutor } = await import('./src/platform/services/workspace/command_executor.ts');
    const { FileOperations } = await import('./src/platform/services/workspace/file_operations.ts');

    console.log('✓ 所有模块加载成功\n');

    // 创建工作空间管理器
    const manager = new WorkspaceManager({
      dataDir: tempDir,
      basePath: path.join(tempDir, '.workspaces'),
      logger: console
    });

    // 创建沙箱控制器
    const sandbox = new SandboxController({ logger: console });

    // 创建命令执行器
    const executor = new CommandExecutor({
      logger: console,
      defaultTimeoutMs: 5000,
      workspaceManager: manager,
      sandbox: sandbox
    });

    // 创建文件操作器
    const fileOps = new FileOperations(manager, sandbox);

    // 创建工作空间
    console.log('═══ 功能 1: 创建工作空间 ═══');
    const workspaceId = 'demo-workspace';
    const workspacePath = path.join(tempDir, 'workspaces', workspaceId);

    await manager.bindWorkspace(workspaceId, workspacePath);
    sandbox.registerWorkspace(workspaceId, {
      id: workspaceId,
      path: workspacePath,
      permissions: {
        allowNetwork: false,
        allowFileSystem: true,
        allowedPaths: [],
        allowedCommands: ['ls', 'echo', 'cat', 'pwd', 'mkdir'],
        deniedCommands: ['rm -rf /'],
        maxFileSize: 10 * 1024 * 1024,
        maxExecutionTime: 5000,
        maxMemoryUsage: 100 * 1024 * 1024
      }
    });

    console.log(`  工作空间 ID: ${workspaceId}`);
    console.log(`  工作空间路径: ${workspacePath}`);
    console.log('  ✓ 工作空间创建成功\n');

    // 文件操作演示
    console.log('═══ 功能 2: 文件操作 ═══');
    await fileOps.writeFile(workspaceId, 'demo.txt', 'Hello from workspace!');
    await fileOps.writeFile(workspaceId, 'data.json', JSON.stringify({ message: 'Demo data', count: 42 }));
    await fileOps.createDirectory(workspaceId, 'subdir');

    const files = await fileOps.listFiles(workspaceId, '.');
    console.log(`  创建了 ${files.files.length} 个文件/目录:`);
    files.files.forEach(f => {
      console.log(`    - ${f.name} (${f.type})`);
    });
    console.log('  ✓ 文件操作成功\n');

    // 命令执行演示
    console.log('═══ 功能 3: 安全命令执行 ═══');
    const echoResult = await executor.execInWorkspace(workspaceId, 'echo "Hello from command execution!"');
    console.log(`  命令: echo "Hello from command execution!"`);
    console.log(`  输出: ${echoResult.stdout.trim()}`);
    console.log('  ✓ 命令执行成功\n');

    // 安全防护演示
    console.log('═══ 功能 4: 安全防护 ═══');
    console.log('  测试 1: 路径遍历防护');
    try {
      await fileOps.readFile(workspaceId, '../../../etc/passwd');
      console.log('    ✗ 路径遍历攻击未被阻止！');
    } catch (e) {
      console.log('    ✓ 路径遍历攻击被成功阻止');
    }

    console.log('\n  测试 2: 危险命令拦截');
    const dangerousResult = await executor.execInWorkspace(workspaceId, 'rm -rf /');
    if (dangerousResult.exitCode !== 0) {
      console.log('    ✓ 危险命令 "rm -rf /" 被成功阻止');
      console.log(`    拒绝原因: ${dangerousResult.stderr.substring(0, 50)}...`);
    } else {
      console.log('    ✗ 危险命令未被阻止！');
    }

    console.log('\n  测试 3: 命令字符过滤');
    const tests = [
      { cmd: 'ls && echo test', desc: '命令链接' },
      { cmd: 'ls | cat', desc: '管道' },
      { cmd: 'ls; echo test', desc: '命令分隔' },
      { cmd: 'echo $(whoami)', desc: '命令替换' }
    ];

    let allBlocked = true;
    for (const test of tests) {
      const isBlocked = !executor.validateCommand(test.cmd);
      console.log(`    ${isBlocked ? '✓' : '✗'} ${test.desc} (${test.cmd}): ${isBlocked ? '已阻止' : '未阻止'}`);
      if (!isBlocked) allBlocked = false;
    }
    console.log(`  ${allBlocked ? '✓' : '✗'} 安全防护机制${allBlocked ? '工作正常' : '存在问题'}\n`);

    // 工作空间信息演示
    console.log('═══ 功能 5: 工作空间统计 ═══');
    const info = await manager.getWorkspaceInfo(workspaceId);
    console.log(`  文件数量: ${info.fileCount}`);
    console.log(`  目录数量: ${info.dirCount}`);
    console.log(`  总大小: ${info.totalSize} 字节`);
    console.log(`  最后修改: ${new Date(info.lastModified).toLocaleString()}`);
    console.log('  ✓ 统计信息获取成功\n');

    // 归档和恢复演示
    console.log('═══ 功能 6: 工作空间归档和恢复 ═══');
    await manager.archive(workspaceId);
    console.log('  ✓ 工作空间已归档');
    console.log(`    归档位置: ${path.join(tempDir, '.workspaces', '.archived')}`);

    await manager.restore(workspaceId);
    console.log('  ✓ 工作空间已恢复');
    console.log(`    恢复位置: ${workspacePath}`);
    console.log();

    // 清理演示
    console.log('═══ 功能 7: 工作空间清理 ═══');
    await manager.clearWorkspace(workspaceId);
    const clearedFiles = await manager.listFiles(workspaceId, '.');
    console.log(`  ✓ 工作空间已清空 (${clearedFiles.files.length} 个文件)`);

    await manager.deleteWorkspace(workspaceId);
    console.log(`  ✓ 工作空间已删除`);
    console.log();

    // 总结
    console.log('═══ 功能演示完成 ═══');
    console.log('  工作空间系统提供了以下核心功能：');
    console.log('    1. 工作空间创建和管理');
    console.log('    2. 文件读写和目录操作');
    console.log('    3. 安全的命令执行');
    console.log('    4. 多层安全防护机制');
    console.log('    5. 工作空间统计信息');
    console.log('    6. 工作空间归档和恢复');
    console.log('    7. 工作空间清理和删除');
    console.log();
    console.log('  所有功能演示成功！ ✓');

  } catch (error) {
    console.error('演示失败:', error);
    process.exit(1);
  } finally {
    // 清理
    if (existsSync(tempDir)) {
      rmSync(tempDir, { recursive: true, force: true });
    }
  }
}

demo().catch(console.error);
