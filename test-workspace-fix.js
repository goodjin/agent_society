#!/usr/bin/env node

/**
 * 测试脚本：验证工作空间查找修复
 */

import { WorkspaceManager } from './src/platform/services/workspace/workspace_manager.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const STATE_FILE = join('agent-society-data', 'state', 'org.json');

function testWorkspaceLookup() {
  try {
    // 读取 org.json
    const orgData = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));

    // 创建 WorkspaceManager
    const workspaceManager = new WorkspaceManager({
      dataDir: 'agent-society-data',
      logger: console
    });

    // 测试智能体 4b144e38-571b-4f3b-bdb5-871b4fda2eaa
    const testAgentId = '4b144e38-571b-4f3b-bdb5-871b4fda2eaa';

    // 查找智能体信息
    const agentMeta = Object.entries(orgData.agents).find(([id, meta]) => id === testAgentId);

    if (!agentMeta) {
      console.log('❌ 智能体不存在:', testAgentId);
      return;
    }

    const [id, meta] = agentMeta;
    const taskId = meta.taskId;

    console.log('=== 测试智能体工作空间查找 ===\n');
    console.log('智能体 ID:', id);
    console.log('Task ID:', taskId);
    console.log('状态:', meta.status);
    console.log();

    // 测试 hasWorkspace
    const hasWorkspace = workspaceManager.hasWorkspace(taskId);
    console.log('hasWorkspace(taskId):', hasWorkspace);

    // 测试 getWorkspacePath
    const workspacePath = workspaceManager.getWorkspacePath(taskId);
    console.log('getWorkspacePath(taskId):', workspacePath);
    console.log();

    // 测试模拟 findWorkspaceIdForAgent 逻辑
    let currentAgentId = testAgentId;
    let foundWorkspaceId = null;

    while (currentAgentId && currentAgentId !== "root" && currentAgentId !== "user") {
      const currentMeta = orgData.agents[currentAgentId];
      if (!currentMeta) break;

      const currentTaskId = currentMeta.taskId;
      if (currentTaskId && workspaceManager.hasWorkspace(currentTaskId)) {
        foundWorkspaceId = currentTaskId;
        break;
      }

      currentAgentId = currentMeta.parentAgentId;
    }

    console.log('=== 查找结果 ===');
    if (foundWorkspaceId) {
      console.log('✅ 找到工作空间 ID:', foundWorkspaceId);
      console.log('工作空间路径:', workspaceManager.getWorkspacePath(foundWorkspaceId));
    } else {
      console.log('❌ 未找到工作空间');
    }

    console.log();
    console.log('=== 修复验证 ===');
    if (hasWorkspace && workspacePath) {
      console.log('✅ 修复成功：hasWorkspace() 和 getWorkspacePath() 都正常工作');
    } else {
      console.log('❌ 修复失败：方法仍有问题');
    }

  } catch (error) {
    console.error('测试失败:', error.message);
    process.exit(1);
  }
}

testWorkspaceLookup();
