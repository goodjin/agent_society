#!/usr/bin/env node

/**
 * 验证任务合并结果
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { WorkspaceManager } from './src/platform/services/workspace/workspace_manager.js';

const STATE_FILE = join('agent-society-data', 'state', 'org.json');

async function verifyMerge() {
  const org = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
  const roles = org.roles;

  console.log('=== 验证合并结果 ===\n');

  const taskAgents = ['119', '120', '121', '122', '123'];

  console.log('【组织结构】\n');
  taskAgents.forEach(id => {
    const meta = org.agents[id];
    const role = roles.find(r => r.id === meta.roleId);
    const parentName = meta.parentAgentId === 'root' ? 'root' :
      (org.agents[meta.parentAgentId]?.agentName || roles.find(r => r.id === org.agents[meta.parentAgentId]?.roleId)?.name || 'Unknown');

    console.log(`${id}: ${role?.name || 'Unknown'}`);
    console.log(`  父智能体: ${parentName}`);
    console.log();
  });

  // 测试工作空间继承
  const wm = new WorkspaceManager({ dataDir: 'agent-society-data', logger: console });

  // 加载持久化的工作空间映射
  await wm.load();

  console.log('【工作空间测试】\n');

  // 模拟 findWorkspaceIdForAgent 逻辑
  function findWorkspaceIdForAgent(agentId) {
    let currentId = agentId;

    while (currentId && currentId !== 'root' && currentId !== 'user') {
      if (wm.hasWorkspace(currentId)) {
        return currentId;
      }

      const meta = org.agents[currentId];
      if (!meta || !meta.parentAgentId) {
        break;
      }
      currentId = meta.parentAgentId;
    }

    return null;
  }

  taskAgents.forEach(id => {
    const workspaceId = findWorkspaceIdForAgent(id);
    const meta = org.agents[id];
    const role = roles.find(r => r.id === meta.roleId);

    console.log(`${id}: ${role?.name || 'Unknown'}`);
    console.log(`  工作空间: ${workspaceId || '(未找到)'}`);
    if (workspaceId) {
      const path = wm.getWorkspacePath(workspaceId);
      console.log(`  路径: ${path}`);
    }
    console.log();
  });

  console.log('✅ 验证完成');
}

verifyMerge();
