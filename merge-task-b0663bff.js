#!/usr/bin/env node

/**
 * 合并任务：将 b0663bff 相关的 5 个智能体重新组织
 * - 保留组织者（ID: 119）作为负责人
 * - 其他 4 个智能体改为组织者的子智能体
 * - 为组织者分配工作空间
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const STATE_FILE = join('agent-society-data', 'state', 'org.json');

function mergeTask() {
  console.log('=== 合并任务 b0663bff ===\n');

  // 读取当前状态
  const org = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));

  // 找出任务 b0663bff 的 5 个智能体
  const taskAgents = ['119', '120', '121', '122', '123'];
  const agentInfo = {};

  taskAgents.forEach(id => {
    const meta = org.agents[id];
    if (meta) {
      agentInfo[id] = {
        id,
        roleId: meta.roleId,
        parentAgentId: meta.parentAgentId,
        agentName: meta.agentName
      };
    }
  });

  console.log('【原始组织结构】');
  taskAgents.forEach(id => {
    const info = agentInfo[id];
    if (info) {
      console.log(`${id}: ${info.agentName || 'Unknown'} (父: ${info.parentAgentId})`);
    }
  });
  console.log();

  // 修改 parentAgentId
  console.log('【调整组织结构】');
  console.log('保留: 组织者 (119) 作为负责人');
  console.log('其他智能体改为组织者的子智能体:\n');

  const updates = [];
  taskAgents.forEach(id => {
    if (id === '119') {
      console.log(`✓ ${id}: 组织者 (保持为 root 子智能体)`);
    } else {
      const oldParent = org.agents[id].parentAgentId;
      org.agents[id].parentAgentId = '119';
      updates.push({ id, oldParent, newParent: '119' });
      const info = agentInfo[id];
      console.log(`✓ ${id}: ${info.agentName || 'Unknown'} (父: ${oldParent} → 119)`);
    }
  });
  console.log();

  // 分配工作空间给组织者
  const workspaceId = '119';
  const workspacePath = join(process.cwd(), 'agent-society-data', 'workspaces', workspaceId);

  console.log('【工作空间分配】');
  console.log(`负责人: 组织者 (ID: 119)`);
  console.log(`工作空间 ID: ${workspaceId}`);
  console.log(`工作空间路径: ${workspacePath}`);
  console.log();

  // 保存修改
  writeFileSync(STATE_FILE, JSON.stringify(org, null, 2), 'utf-8');
  console.log('✅ org.json 已更新\n');

  // 生成工作空间分配脚本
  console.log('【下一步】');
  console.log(`请运行以下命令为组织者分配工作空间：\n`);
  console.log(`node -e "
  const { WorkspaceManager } = require('./src/platform/services/workspace/workspace_manager.js');
  const wm = new WorkspaceManager({ dataDir: 'agent-society-data', logger: console });
  wm.assignWorkspace('119', '${workspacePath}').then(() => {
    console.log('✅ 工作空间分配成功');
    process.exit(0);
  }).catch(err => {
    console.error('❌ 分配失败:', err.message);
    process.exit(1);
  });
"\n`);
}

mergeTask();
