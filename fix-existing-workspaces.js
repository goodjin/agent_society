#!/usr/bin/env node

/**
 * 为现有智能体分配工作空间
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const STATE_DIR = join('agent-society-data', 'state');
const ORG_FILE = join(STATE_DIR, 'org.json');
const WORKSPACES_FILE = join(STATE_DIR, 'workspaces.json');
const WORKSPACES_DIR = join('agent-society-data', 'workspaces');

async function fixWorkspaces() {
  console.log('=== 修复现有智能体的工作空间 ===\n');

  // 1. 读取组织状态
  const org = JSON.parse(readFileSync(ORG_FILE, 'utf-8'));
  const rootTaskAgents = org.rootTaskAgents || [];

  // 2. 读取现有工作空间映射
  const workspacesState = JSON.parse(readFileSync(WORKSPACES_FILE, 'utf-8'));
  const workspaces = workspacesState.workspaces || {};

  console.log(`【当前状态】`);
  console.log(`  已分配工作空间: ${Object.keys(workspaces).length}`);
  console.log(`  需要修复的智能体: ${rootTaskAgents.length}`);
  console.log();

  const dataDir = 'agent-society-data';
  let fixedCount = 0;

  // 3. 为每个 root 任务智能体分配工作空间
  for (const [taskId, agentInfo] of rootTaskAgents) {
    const agentId = agentInfo.id;
    const workspaceId = agentId;
    const workspacePath = path.resolve(dataDir, 'workspaces', workspaceId);

    console.log(`处理智能体: ${agentId.substring(0, 8)}... (${agentInfo.roleName})`);

    if (workspaces[workspaceId]) {
      console.log(`  ✅ 已有工作空间，跳过`);
      console.log();
      continue;
    }

    // 创建工作空间目录
    await mkdir(workspacePath, { recursive: true });

    // 添加到映射（使用正确的结构）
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

  // 4. 为 root 分配工作空间
  const rootWorkspaceId = 'root';
  const rootWorkspacePath = path.resolve(dataDir, 'workspaces', rootWorkspaceId);

  if (!workspaces[rootWorkspaceId]) {
    await mkdir(rootWorkspacePath, { recursive: true });

    workspaces[rootWorkspaceId] = {
      workspacePath: rootWorkspacePath,
      createdAt: new Date().toISOString(),
      lazyCreated: false
    };

    console.log(`✅ root 工作空间已分配`);
    console.log(`   路径: ${rootWorkspacePath}`);
    console.log();
    fixedCount++;
  } else {
    console.log(`✅ root 工作空间已存在`);
    console.log();
  }

  // 5. 保存工作空间映射
  workspacesState.workspaces = workspaces;
  workspacesState.updatedAt = new Date().toISOString();

  writeFileSync(WORKSPACES_FILE, JSON.stringify(workspacesState, null, 2));

  console.log(`【完成】`);
  console.log(`  修复的智能体数量: ${fixedCount}`);
  console.log(`  总工作空间数量: ${Object.keys(workspaces).length}`);
}

fixWorkspaces().catch(console.error);
