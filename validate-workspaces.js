#!/usr/bin/env node

/**
 * 验证工作空间配置的正确性
 * 确保 root 的所有直接子智能体都有工作空间
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

function validateWorkspaces() {
  console.log('=== 验证工作空间配置 ===\n');

  const org = JSON.parse(readFileSync('agent-society-data/state/org.json', 'utf-8'));
  const workspaces = JSON.parse(readFileSync('agent-society-data/state/workspaces.json', 'utf-8'));

  const rootTaskAgents = org.rootTaskAgents || [];
  const workspaceIds = new Set(Object.keys(workspaces.workspaces || {}));

  console.log(`【配置检查】\n`);
  console.log(`  Root 任务智能体数量: ${rootTaskAgents.length}`);
  console.log(`  已分配工作空间数量: ${workspaceIds.size}`);
  console.log();

  const errors = [];
  const warnings = [];

  // 1. 检查每个 root 任务智能体是否有工作空间
  console.log(`【Root 直接子智能体工作空间检查】\n`);

  for (const [taskId, agentInfo] of rootTaskAgents) {
    const agentId = agentInfo.id;
    const hasWorkspace = workspaceIds.has(agentId);

    console.log(`${agentId.substring(0, 8)}... (${agentInfo.roleName})`);
    console.log(`  工作空间: ${hasWorkspace ? '✅ 已分配' : '❌ 未分配'}`);

    if (!hasWorkspace) {
      errors.push({
        type: 'missing_workspace',
        agentId: agentId,
        roleName: agentInfo.roleName,
        message: 'root 的直接子智能体缺少工作空间'
      });
    }
    console.log();
  }

  // 2. 检查是否有智能体应该有工作空间但没有
  console.log(`【其他智能体检查】\n`);

  for (const [agentId, agent] of Object.entries(org.agents)) {
    if (agentId === '0' || agentId === '1') continue; // 跳过 user 和 root

    const isRootChild = agent.parentAgentId === 'root';
    const hasWorkspace = workspaceIds.has(agentId);

    if (isRootChild && !hasWorkspace) {
      warnings.push({
        type: 'root_child_without_workspace',
        agentId: agentId,
        agentName: agent.agentName,
        message: 'root 的子智能体但未在 rootTaskAgents 中'
      });
    }

    if (!isRootChild && hasWorkspace) {
      warnings.push({
        type: 'non_root_child_with_workspace',
        agentId: agentId,
        agentName: agent.agentName,
        parentAgentId: agent.parentAgentId,
        message: '非 root 直接子智能体但有工作空间（可能违反设计）'
      });
    }
  }

  // 3. 总结
  console.log(`【总结】\n`);

  if (errors.length === 0 && warnings.length === 0) {
    console.log(`✅ 工作空间配置正确！`);
  } else {
    if (errors.length > 0) {
      console.log(`❌ 发现 ${errors.length} 个错误：`);
      errors.forEach((err, i) => {
        console.log(`  ${i + 1}. ${err.message}`);
        console.log(`     智能体: ${err.agentId?.substring(0, 8)}... (${err.roleName || err.agentName})`);
      });
    }

    if (warnings.length > 0) {
      console.log(`\n⚠️  发现 ${warnings.length} 个警告：`);
      warnings.forEach((warn, i) => {
        console.log(`  ${i + 1}. ${warn.message}`);
        console.log(`     智能体: ${warn.agentId?.substring(0, 8)}... (${warn.agentName})`);
      });
    }

    console.log(`\n建议：运行 node auto-fix-workspaces.js 修复缺失的工作空间`);
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings
  };
}

const result = validateWorkspaces();
process.exit(result.valid ? 0 : 1);
