#!/usr/bin/env node

/**
 * 彻底清理系统：只保留 user/root 角色，删除所有历史
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STATE_DIR = join('agent-society-data', 'state');
const ORG_FILE = join(STATE_DIR, 'org.json');

async function cleanSystem() {
  console.log('=== 彻底清理系统 ===\n');

  // 1. 读取组织状态
  const org = JSON.parse(readFileSync(ORG_FILE, 'utf-8'));

  console.log(`【清理前状态】`);
  console.log(`  角色数量: ${org.roles.length}`);
  console.log(`  智能体数量: ${Object.keys(org.agents).length}`);
  console.log(`  任务数量: ${(org.rootTaskAgents || []).length}`);
  console.log();

  // 2. 只保留 user 角色
  const userRole = org.roles.find(r => r.name === 'user');

  if (!userRole) {
    console.error('❌ 找不到 user 角色！');
    return;
  }

  // 直接重建 roles 数组，只保留 user
  org.roles = org.roles.filter(r => r.name === 'user');
  org.rolesById = {};
  for (const role of org.roles) {
    org.rolesById[role.id] = role;
  }

  // 3. 删除所有智能体（除了 user）
  const cleanedAgents = {};
  for (const [id, agent] of Object.entries(org.agents)) {
    if (agent.roleId === userRole.id) {
      cleanedAgents[id] = agent;
    }
  }

  const deletedAgentCount = Object.keys(org.agents).length - Object.keys(cleanedAgents).length;
  org.agents = cleanedAgents;

  // 4. 清空所有任务
  org.rootTaskAgents = [];
  org.rootTaskRoles = {};
  org.agentTaskBriefs = {};

  // 5. 清空工件
  org.artifacts = [];

  // 6. 重置计数器
  org.nextAgentId = 2; // 0=user, 1=下一个
  org.nextRoleId = 2;

  console.log(`【清理操作】`);
  console.log(`  ✅ 删除智能体: ${deletedAgentCount} 个`);
  console.log(`  ✅ 删除角色: ${org.roles.length - 1} 个（只保留 user）`);
  console.log(`  ✅ 清空任务: ${(org.rootTaskAgents || []).length} 个`);
  console.log(`  ✅ 清空工件: ${org.artifacts.length} 个`);
  console.log();

  // 7. 保存
  writeFileSync(ORG_FILE, JSON.stringify(org, null, 2));

  console.log(`【清理后状态】`);
  console.log(`  角色数量: ${org.roles.length}`);
  console.log(`  智能体数量: ${Object.keys(org.agents).length}`);
  console.log(`  任务数量: 0`);
  console.log();
  console.log(`✅ 系统已清理干净！`);
}

cleanSystem().catch(console.error);
