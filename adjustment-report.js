#!/usr/bin/env node

/**
 * 智能体关系调整建议报告
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const STATE_FILE = join('agent-society-data', 'state', 'org.json');

function generateReport() {
  const org = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
  const roles = org.roles;

  console.log('=== 需要调整的智能体关系 ===\n');

  // 找出所有 root 直接子智能体
  const rootChildren = Object.entries(org.agents)
    .filter(([id, meta]) => meta.parentAgentId === 'root')
    .map(([id, meta]) => ({
      id,
      roleId: meta.roleId,
      roleName: roles.find(r => r.id === meta.roleId)?.name || 'Unknown',
      agentName: meta.agentName,
      taskId: meta.taskId,
      hasTaskId: !!meta.taskId
    }));

  console.log('【Root 直接子智能体列表】（共 ' + rootChildren.length + ' 个）\n');

  // 按 taskId 分组
  const byTaskId = {};
  const withoutTaskId = [];

  rootChildren.forEach(agent => {
    if (agent.taskId) {
      if (!byTaskId[agent.taskId]) {
        byTaskId[agent.taskId] = [];
      }
      byTaskId[agent.taskId].push(agent);
    } else {
      withoutTaskId.push(agent);
    }
  });

  // 显示有 taskId 的
  console.log('【有 taskId 的智能体】（这些 taskId 已不再使用）\n');
  Object.entries(byTaskId).forEach(([taskId, agents]) => {
    if (agents.length === 1) {
      const agent = agents[0];
      console.log('任务: ' + taskId.substring(0, 8) + '...');
      console.log('  智能体: ' + (agent.agentName || agent.roleName));
      console.log('  Agent ID: ' + agent.id);
      console.log('  说明: 这个 taskId 可以清除，不再使用');
      console.log();
    } else {
      console.log('任务: ' + taskId.substring(0, 8) + '...');
      console.log('  ⚠️  问题: 有 ' + agents.length + ' 个 root 子智能体（违反单需求单子智能体）');
      console.log('  智能体列表:');
      agents.forEach(agent => {
        console.log('    - ' + (agent.agentName || agent.roleName) + ' (ID: ' + agent.id + ')');
      });
      console.log('  建议: 这些智能体应该属于同一个团队，但只有一个是"负责人"');
      console.log('  解决: 终止其他智能体，或者由负责人创建它们作为子智能体');
      console.log();
    }
  });

  // 显示没有 taskId 的
  if (withoutTaskId.length > 0) {
    console.log('【无 taskId 的智能体】\n');
    withoutTaskId.forEach(agent => {
      console.log('智能体: ' + (agent.agentName || agent.roleName));
      console.log('  Agent ID: ' + agent.id);
      console.log('  说明: 正常，原始设计不需要 taskId');
      console.log();
    });
  }

  console.log('【工作空间分配方案】\n');
  rootChildren.forEach(agent => {
    console.log('• ' + (agent.agentName || agent.roleName));
    console.log('  Agent ID: ' + agent.id);
    console.log('  工作空间: agent-society-data/workspaces/' + agent.id + '/');
    console.log();
  });
}

generateReport();
