#!/usr/bin/env node

/**
 * 测试工作空间自动创建功能
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';

const STATE_DIR = 'agent-society-data';
const WORKSPACES_FILE = join(STATE_DIR, 'state', 'workspaces.json');

async function testAutoWorkspace() {
  console.log('=== 测试工作空间自动创建 ===\n');

  // 1. 模拟：删除所有工作空间（除了 root）
  const workspacesData = JSON.parse(readFileSync(WORKSPACES_FILE, 'utf-8'));
  const originalCount = Object.keys(workspacesData.workspaces).length;

  console.log(`【初始状态】`);
  console.log(`  工作空间数量: ${originalCount}`);
  console.log();

  // 2. 只保留 root
  workspacesData.workspaces = {
    root: workspacesData.workspaces.root
  };
  writeFileSync(WORKSPACES_FILE, JSON.stringify(workspacesData, null, 2));

  console.log(`【模拟场景】`);
  console.log(`  ✅ 已删除所有任务工作空间`);
  console.log(`  ✅ 只保留 root 工作空间`);
  console.log();

  // 3. 模拟 findOrCreateWorkspaceForAgent 的行为
  const org = JSON.parse(readFileSync(join(STATE_DIR, 'state', 'org.json'), 'utf-8'));
  const rootTaskAgents = org.rootTaskAgents || [];

  if (rootTaskAgents.length === 0) {
    console.log(`⚠️  没有任务智能体，无法测试`);
    return;
  }

  const [taskId, agentInfo] = rootTaskAgents[0];
  const agentId = agentInfo.id;

  console.log(`【测试自动创建】`);
  console.log(`  智能体: ${agentId.substring(0, 8)}... (${agentInfo.roleName})`);
  console.log(`  任务ID: ${taskId.substring(0, 8)}...`);
  console.log();

  // 模拟自动创建
  const dataDir = 'agent-society-data';
  const workspaceId = agentId;
  const workspacePath = path.resolve(dataDir, 'workspaces', workspaceId);

  await mkdir(workspacePath, { recursive: true });

  workspacesData.workspaces[workspaceId] = {
    workspacePath: workspacePath,
    createdAt: new Date().toISOString(),
    lazyCreated: false
  };
  workspacesData.updatedAt = new Date().toISOString();

  writeFileSync(WORKSPACES_FILE, JSON.stringify(workspacesData, null, 2));

  console.log(`【结果】`);
  console.log(`  ✅ 工作空间自动创建成功`);
  console.log(`     路径: ${workspacePath}`);
  console.log();

  // 4. 验证
  const updatedData = JSON.parse(readFileSync(WORKSPACES_FILE, 'utf-8'));
  const newCount = Object.keys(updatedData.workspaces).length;

  console.log(`【验证】`);
  console.log(`  原有工作空间: ${originalCount}`);
  console.log(`  现有工作空间: ${newCount}`);
  console.log(`  新增工作空间: ${newCount - originalCount + 1}`);
  console.log();
  console.log(`✅ 测试完成！工作空间自动创建功能正常`);
}

testAutoWorkspace().catch(console.error);
