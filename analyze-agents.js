#!/usr/bin/env node

/**
 * 智能体关系梳理工具
 * 分析所有智能体的：ID、姓名、任务ID、继承链、工作空间状态
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const STATE_FILE = join('agent-society-data', 'state', 'org.json');

function analyzeAgents() {
  const org = JSON.parse(readFileSync(STATE_FILE, 'utf-8'));
  const agents = org.agents;
  const roles = org.roles;

  console.log('=== 智能体关系梳理报告 ===\n');

  // 构建智能体详细信息
  const agentDetails = [];

  Object.entries(agents).forEach(([id, meta]) => {
    const role = roles.find(r => r.id === meta.roleId);

    // 查找父智能体信息
    const parentMeta = meta.parentAgentId ? agents[meta.parentAgentId] : null;
    const parentRole = parentMeta ? roles.find(r => r.id === parentMeta.roleId) : null;

    // 查找子智能体
    const children = Object.entries(agents)
      .filter(([childId, childMeta]) => childMeta.parentAgentId === id)
      .map(([childId, childMeta]) => {
        const childRole = roles.find(r => r.id === childMeta.roleId);
        return {
          id: childId,
          name: childMeta.agentName || childRole?.name || 'Unknown',
          roleId: childMeta.roleId
        };
      });

    agentDetails.push({
      id,
      roleId: meta.roleId,
      roleName: role?.name || 'Unknown',
      agentName: meta.agentName || role?.name || 'Unknown',
      parentAgentId: meta.parentAgentId,
      parentName: parentRole?.name || (parentMeta?.agentName || 'None'),
      taskId: meta.taskId || null,
      status: meta.status,
      hasChildren: children.length > 0,
      childCount: children.length,
      children
    });
  });

  // 按 taskId 分组
  const byTaskId = {};
  const withoutTaskId = [];

  agentDetails.forEach(agent => {
    if (agent.taskId) {
      if (!byTaskId[agent.taskId]) {
        byTaskId[agent.taskId] = [];
      }
      byTaskId[agent.taskId].push(agent);
    } else {
      withoutTaskId.push(agent);
    }
  });

  // 统计信息
  console.log('【总体统计】');
  console.log(`总智能体数: ${agentDetails.length}`);
  console.log(`有 taskId 的: ${Object.keys(byTaskId).length} 个任务，${agentDetails.filter(a => a.taskId).length} 个智能体`);
  console.log(`无 taskId 的: ${withoutTaskId.length} 个智能体`);
  console.log();

  // 按 taskId 分组显示
  console.log('【按任务分组】');
  console.log();

  Object.entries(byTaskId).forEach(([taskId, taskAgents]) => {
    console.log(`━━━ 任务 ID: ${taskId.substring(0, 8)}... ━━━`);
    console.log(`  智能体数量: ${taskAgents.length}`);

    // 找出 root 的直接子智能体
    const rootChildren = taskAgents.filter(a => a.parentAgentId === 'root');
    console.log(`  Root 直接子智能体: ${rootChildren.length} 个`);

    if (rootChildren.length > 0) {
      console.log('\n  【Root 的直接子智能体】');
      rootChildren.forEach(agent => {
        const hasChildren = agent.childCount > 0;
        console.log(`    • ${agent.agentName}`);
        console.log(`      ID: ${agent.id.substring(0, 8)}...`);
        console.log(`      角色: ${agent.roleName}`);
        console.log(`      子智能体数: ${agent.childCount}`);
        if (hasChildren) {
          console.log(`      子智能体列表:`);
          agent.children.forEach(child => {
            console.log(`        - ${child.name} (${child.id.substring(0, 8)}...)`);
          });
        }
        console.log();
      });
    }

    // 找出非 root 的智能体
    const nonRootAgents = taskAgents.filter(a => a.parentAgentId !== 'root');
    if (nonRootAgents.length > 0) {
      console.log('  【其他智能体】');
      nonRootAgents.forEach(agent => {
        const parentName = agent.parentName;
        console.log(`    • ${agent.agentName} (父: ${parentName})`);
        console.log(`      ID: ${agent.id.substring(0, 8)}...`);
        console.log(`      角色: ${agent.roleName}`);
        console.log();
      });
    }
  });

  // 显示无 taskId 的智能体
  if (withoutTaskId.length > 0) {
    console.log('\n━━━ 【无 taskId 的智能体】 ━━━');
    console.log(`数量: ${withoutTaskId.length}\n`);

    // 找出 root 的直接子智能体
    const rootChildren = withoutTaskId.filter(a => a.parentAgentId === 'root');
    if (rootChildren.length > 0) {
      console.log('【Root 的直接子智能体】');
      rootChildren.forEach(agent => {
        console.log(`  • ${agent.agentName}`);
        console.log(`    ID: ${agent.id}`);
        console.log(`    角色: ${agent.roleName}`);
        console.log(`    子智能体数: ${agent.childCount}`);
        console.log();
      });
    }

    // 非 root 的智能体
    const nonRootAgents = withoutTaskId.filter(a => a.parentAgentId !== 'root');
    if (nonRootAgents.length > 0) {
      console.log('【其他智能体】');
      nonRootAgents.forEach(agent => {
        console.log(`  • ${agent.agentName}`);
        console.log(`    ID: ${agent.id}`);
        console.log(`    父智能体: ${agent.parentName}`);
        console.log(`    角色: ${agent.roleName}`);
        console.log();
      });
    }
  }

  // 分析问题
  console.log('\n━━━ 【问题分析】 ━━━\n');

  const problems = [];

  // 问题1: 有 taskId 但不是 root 直接子智能体
  const withTaskIdNotRootChild = agentDetails.filter(a =>
    a.taskId && a.parentAgentId !== 'root'
  );
  if (withTaskIdNotRootChild.length > 0) {
    problems.push({
      type: 'taskId 遗留问题',
      count: withTaskIdNotRootChild.length,
      description: '这些智能体有 taskId 但不是 root 的直接子智能体（原始设计不需要 taskId）',
      agents: withTaskIdNotRootChild.slice(0, 5)
    });
  }

  // 问题2: root 直接子智能体无 taskId（原始设计正常）
  const rootChildrenWithoutTaskId = agentDetails.filter(a =>
    a.parentAgentId === 'root' && !a.taskId
  );

  // 问题3: 一个任务有多个 root 子智能体（违反"单需求单子智能体"）
  Object.entries(byTaskId).forEach(([taskId, taskAgents]) => {
    const rootChildren = taskAgents.filter(a => a.parentAgentId === 'root');
    if (rootChildren.length > 1) {
      problems.push({
        type: '违反单需求单子智能体',
        taskId,
        count: rootChildren.length,
        description: `任务 ${taskId.substring(0, 8)}... 有 ${rootChildren.length} 个 root 子智能体（应该只有 1 个）`,
        agents: rootChildren.map(a => ({ name: a.agentName, id: a.id }))
      });
    }
  });

  if (problems.length > 0) {
    problems.forEach((problem, index) => {
      console.log(`${index + 1}. ${problem.type}`);
      if (problem.taskId) {
        console.log(`   任务ID: ${problem.taskId.substring(0, 8)}...`);
      }
      console.log(`   数量: ${problem.count}`);
      console.log(`   说明: ${problem.description}`);
      if (problem.agents && problem.agents.length > 0) {
        console.log(`   示例:`);
        problem.agents.forEach(agent => {
          if (agent.name) {
            console.log(`     - ${agent.name} (${agent.id.substring(0, 8)}...)`);
          } else {
            console.log(`     - ${agent.agentName} (${agent.id.substring(0, 8)}...)`);
          }
        });
        if (problem.count > 5) {
          console.log(`     ... 还有 ${problem.count - 5} 个`);
        }
      }
      console.log();
    });
  } else {
    console.log('✅ 未发现明显问题');
    console.log();
  }

  // 工作空间分配建议
  console.log('\n━━━ 【工作空间分配建议】 ━━━\n');

  console.log('【原始设计原则】');
  console.log('1. Root 的每个直接子智能体应该分配独立工作空间');
  console.log('2. 工作空间 ID = 智能体 ID (agentId)');
  console.log('3. 子智能体继承父智能体的工作空间');
  console.log('4. taskId 字段可以保留，但不用于工作空间查找');
  console.log();

  console.log('【需要分配工作空间的智能体】');
  const rootChildren = agentDetails.filter(a => a.parentAgentId === 'root');
  console.log(`共 ${rootChildren.length} 个 root 直接子智能体需要工作空间`);
  console.log();

  rootChildren.forEach(agent => {
    const workspacePath = join('agent-society-data', 'workspaces', agent.id);
    console.log(`• ${agent.agentName}`);
    console.log(`  Agent ID: ${agent.id}`);
    console.log(`  工作空间路径: workspaces/${agent.id}/`);
    if (agent.taskId) {
      console.log(`  当前 taskId: ${agent.taskId.substring(0, 8)}... (可以保留，但不再使用)`);
    }
    console.log();
  });

  console.log('━━━ 完整智能体树状图 ━━━\n');
  printAgentTree(agentDetails, roles, 'root', 0);

  console.log('\n=== 报告结束 ===');
}

function printAgentTree(agentDetails, roles, agentId, depth) {
  const agent = agentDetails.find(a => a.id === agentId);
  if (!agent) return;

  const indent = '  '.repeat(depth);
  const prefix = depth === 0 ? '' : '├─ ';

  console.log(`${indent}${prefix}${agent.agentName} (${agent.id.substring(0, 8)}...)`);

  if (depth === 0) {
    // root 不显示太多信息
    return;
  }

  // 显示子智能体
  const children = agentDetails
    .filter(a => a.parentAgentId === agentId)
    .sort((a, b) => a.id.localeCompare(b.id));

  children.forEach(child => {
    printAgentTree(agentDetails, roles, child.id, depth + 1);
  });
}

analyzeAgents();
