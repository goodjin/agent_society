#!/usr/bin/env node

/**
 * 检查工作空间分配状态
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WorkspaceManager } from './src/platform/services/workspace/workspace_manager.js';

const STATE_DIR = join('agent-society-data', 'state');
const ORG_FILE = join(STATE_DIR, 'org.json');
const WORKSPACES_FILE = join(STATE_DIR, 'workspaces.json');

async function checkWorkspaceStatus() {
  console.log('=== 工作空间状态检查 ===\n');

  // 1. 读取组织状态
  const org = JSON.parse(readFileSync(ORG_FILE, 'utf-8'));
  const rootTaskAgents = org.rootTaskAgents || [];

  console.log(`【组织概况】`);
  console.log(`  Root 任务智能体数量: ${rootTaskAgents.length}`);
  console.log();

  // 2. 检查工作空间映射
  const wm = new WorkspaceManager({ dataDir: 'agent-society-data', logger: console });
  await wm.load();

  const workspacesState = JSON.parse(readFileSync(WORKSPACES_FILE, 'utf-8'));
  const workspaceCount = Object.keys(workspacesState.workspaces || {}).length;

  console.log(`【工作空间映射】`);
  console.log(`  已分配工作空间数量: ${workspaceCount}`);
  console.log();

  // 3. 检查每个 root 任务智能体
  console.log(`【Root 任务智能体详情】\n`);

  const issues = [];

  for (const [taskId, agentInfo] of rootTaskAgents) {
    const agentId = agentInfo.id;
    const roleName = agentInfo.roleName;

    console.log(`任务: ${taskId.substring(0, 8)}...`);
    console.log(`  负责人: ${agentId.substring(0, 8)}... (${roleName})`);
    console.log(`  应有工作空间: ${agentId}`);

    // 检查是否分配了工作空间
    const hasWorkspace = wm.hasWorkspace(agentId);
    const workspacePath = wm.getWorkspacePath(agentId);

    if (hasWorkspace) {
      console.log(`  工作空间状态: ✅ 已分配`);
      console.log(`  路径: ${workspacePath}`);
    } else {
      console.log(`  工作空间状态: ❌ 未分配`);
      issues.push({
        taskId,
        agentId,
        roleName,
        issue: 'workspace_not_assigned'
      });
    }
    console.log();
  }

  // 4. 检查 root 智能体
  console.log(`【Root 智能体工作空间】`);
  const rootHasWorkspace = wm.hasWorkspace('root');
  if (rootHasWorkspace) {
    const rootPath = wm.getWorkspacePath('root');
    console.log(`  ✅ root 有工作空间`);
    console.log(`  路径: ${rootPath}`);
  } else {
    console.log(`  ❌ root 没有工作空间`);
  }
  console.log();

  // 5. 总结
  console.log(`【总结】`);
  if (issues.length === 0 && rootHasWorkspace) {
    console.log(`  ✅ 所有必要的工作空间都已分配`);
  } else {
    console.log(`  ⚠️  发现问题:`);
    if (issues.length > 0) {
      console.log(`     - ${issues.length} 个 root 任务智能体缺少工作空间`);
    }
    if (!rootHasWorkspace) {
      console.log(`     - root 智能体缺少工作空间`);
    }
  }

  return {
    totalRootAgents: rootTaskAgents.length,
    workspaceCount,
    issues,
    rootHasWorkspace
  };
}

const result = checkWorkspaceStatus();
console.log(result);
