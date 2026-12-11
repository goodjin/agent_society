#!/usr/bin/env node

/**
 * 自动修复所有缺失的工作空间
 * 为所有 root 的子智能体分配工作空间
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const STATE_DIR = 'agent-society-data';
const WORKSPACES_FILE = path.join(STATE_DIR, 'state', 'workspaces.json');
const ORG_FILE = path.join(STATE_DIR, 'state', 'org.json');

async function autoFixWorkspaces() {
  console.log('=== 自动修复工作空间 ===\n');

  // 1. 读取组织状态
  const org = JSON.parse(readFileSync(ORG_FILE, 'utf-8'));
  const rootTaskAgents = org.rootTaskAgents || [];

  // 2. 读取现有工作空间
  const workspacesData = JSON.parse(readFileSync(WORKSPACES_FILE, 'utf-8'));
  const workspaces = workspacesData.workspaces || {};

  console.log(`【当前状态】`);
  console.log(`  Root 任务智能体: ${rootTaskAgents.length}`);
  console.log(`  已分配工作空间: ${Object.keys(workspaces).length}`);
  console.log();

  let fixedCount = 0;

  // 3. 为每个 root 任务智能体分配工作空间
  for (const [taskId, agentInfo] of rootTaskAgents) {
    const agentId = agentInfo.id;
    const workspaceId = agentId;
    const dataDir = 'agent-society-data';
    const workspacePath = path.resolve(dataDir, 'workspaces', workspaceId);

    console.log(`处理智能体: ${agentId.substring(0, 8)}... (${agentInfo.roleName})`);

    if (workspaces[workspaceId]) {
      console.log(`  ✅ 已有工作空间，跳过`);
      console.log();
      continue;
    }

    // 创建工作空间目录
    await mkdir(workspacePath, { recursive: true });

    // 添加到映射
    workspaces[workspaceId] = {
      workspacePath: workspacePath,
      createdAt: new Date().toISOString(),
      lazyCreated: false
    };

    console.log(`  ✅ 已分配工作空间`);
    console.log(`     路径: ${workspacePath}`);
    console.log();
    fixedCount++;
  }

  // 4. 确保 root 有工作空间
  if (!workspaces['root']) {
    const rootWorkspacePath = path.resolve('agent-society-data', 'workspaces', 'root');
    await mkdir(rootWorkspacePath, { recursive: true });

    workspaces['root'] = {
      workspacePath: rootWorkspacePath,
      createdAt: new Date().toISOString(),
      lazyCreated: false
    };

    console.log(`✅ root 工作空间已分配`);
    console.log(`   路径: ${rootWorkspacePath}`);
    console.log();
    fixedCount++;
  }

  // 5. 保存工作空间映射
  workspacesData.workspaces = workspaces;
  workspacesData.updatedAt = new Date().toISOString();

  writeFileSync(WORKSPACES_FILE, JSON.stringify(workspacesData, null, 2));

  console.log(`【完成】`);
  console.log(`  修复的智能体数量: ${fixedCount}`);
  console.log(`  总工作空间数量: ${Object.keys(workspaces).length}`);

  if (fixedCount > 0) {
    console.log(`\n⚠️  注意：系统可能需要重启才能使用新的工作空间`);
  }
}

autoFixWorkspaces().catch(console.error);
