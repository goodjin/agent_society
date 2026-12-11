#!/usr/bin/env node

/**
 * 智能体工具权限检查脚本
 *
 * 【功能】
 * - 查看智能体所属角色
 * - 查看角色的工具组配置
 * - 检查智能体是否能使用特定工具
 *
 * 【使用方法】
 * node scripts/check-agent-tools.js [智能体名称或ID]
 */

import fs from 'node:fs';
import path from 'node:path';

const orgJsonPath = path.join(process.cwd(), 'agent-society-data/state/org.json');

// 颜色输出
const colors = {
  reset: '\x1b[0m',
  red: '\x1b[31m',
  green: '\x1b[32m',
  yellow: '\x1b[33m',
  blue: '\x1b[34m',
  cyan: '\x1b[36m'
};

function log(color, ...args) {
  console.log(color, ...args, colors.reset);
}

/**
 * 加载组织数据
 */
function loadOrgData() {
  try {
    const content = fs.readFileSync(orgJsonPath, 'utf-8');
    return JSON.parse(content);
  } catch (err) {
    log(colors.red, `❌ 无法加载组织数据: ${err.message}`);
    process.exit(1);
  }
}

/**
 * 获取角色的工具组
 */
function getRoleToolGroups(roleId, orgData) {
  const role = orgData.roles.find(r => r.id === roleId);
  if (!role) {
    return null;
  }
  return role.toolGroups;
}

/**
 * 检查工具是否可用
 */
function canUseTool(agentId, toolName, orgData) {
  const agent = orgData.agents.find(a => a.id === agentId || a.name === agentId);
  if (!agent) {
    return { found: false, error: '智能体不存在' };
  }

  const role = orgData.roles.find(r => r.id === agent.roleId);
  if (!role) {
    return { found: false, error: '角色不存在' };
  }

  const toolGroups = role.toolGroups;
  const isRoot = agentId === 'root';

  // Root 只能使用 org_management
  if (isRoot) {
    const orgManagementTools = ['find_role_by_name', 'create_role', 'spawn_agent_with_task', 'terminate_agent', 'send_message'];
    return {
      found: true,
      agentName: agent.name || agent.id,
      roleName: role.name,
      canUse: orgManagementTools.includes(toolName),
      reason: 'root 角色只能使用 org_management 工具组',
      toolGroups: ['org_management']
    };
  }

  // 模块工具（multimodal, chrome）对所有非 root 角色可用
  const moduleTools = [
    'generate_image', 'image_to_image', 'text_to_speech', 'generate_video',
    'chrome_launch', 'chrome_click', 'chrome_navigate', // ... chrome 工具
  ];

  if (moduleTools.includes(toolName)) {
    return {
      found: true,
      agentName: agent.name || agent.id,
      roleName: role.name,
      canUse: true,
      reason: '模块工具对所有非 root 角色可用',
      toolGroups: toolGroups || '所有工具组'
    };
  }

  // 检查是否在指定的 toolGroups 中
  if (toolGroups) {
    // TODO: 需要根据工具所属的工具组判断
    return {
      found: true,
      agentName: agent.name || agent.id,
      roleName: role.name,
      canUse: true, // 简化处理
      toolGroups: toolGroups
    };
  }

  // 未指定 toolGroups，可以使用所有工具
  return {
    found: true,
    agentName: agent.name || agent.id,
    roleName: role.name,
    canUse: true,
    reason: '角色未限制工具组',
    toolGroups: '所有工具组'
  };
}

/**
 * 显示智能体信息
 */
function showAgentInfo(agentId, orgData) {
  const agent = orgData.agents.find(a => a.id === agentId || a.name === agentId);
  if (!agent) {
    log(colors.red, `❌ 未找到智能体: ${agentId}`);
    log(colors.cyan, `\n可用的智能体：`);
    orgData.agents.slice(0, 10).forEach(a => {
      const role = orgData.roles.find(r => r.id === a.roleId);
      console.log(`  - ${a.name || a.id} (角色: ${role?.name || '未知'})`);
    });
    if (orgData.agents.length > 10) {
      console.log(`  ... 还有 ${orgData.agents.length - 10} 个智能体`);
    }
    return;
  }

  const role = orgData.roles.find(r => r.id === agent.roleId);

  log(colors.blue, `\n📋 智能体信息：`);
  console.log(`  ID: ${agent.id}`);
  console.log(`  名称: ${agent.name || '（未设置）'}`);
  console.log(`  状态: ${agent.status}`);
  console.log(`  上级: ${agent.parentAgentId}`);

  log(colors.blue, `\n👔 角色信息：`);
  console.log(`  ID: ${role.id}`);
  console.log(`  名称: ${role.name}`);
  console.log(`  工具组限制: ${role.toolGroups ? role.toolGroups.join(', ') : colors.green + '无限制（可以使用所有工具）' + colors.reset}`);

  log(colors.blue, `\n🔧 可用工具：`);

  if (agent.id === 'root') {
    log(colors.yellow, `  Root 角色只能使用 org_management 工具组`);
    console.log(`  - find_role_by_name`);
    console.log(`  - create_role`);
    console.log(`  - spawn_agent_with_task`);
    console.log(`  - terminate_agent`);
    console.log(`  - send_message`);
  } else if (role.toolGroups) {
    log(colors.yellow, `  受工具组限制：${role.toolGroups.join(', ')}`);
    log(colors.cyan, `  模块工具（multimodal, chrome）仍然可用`);
  } else {
    log(colors.green, `  无限制 - 可以使用所有工具和模块`);
    log(colors.cyan, `  包括：`);
    console.log(`  - 所有内置工具`);
    console.log(`  - multimodal 模块（图像、视频、语音生成）`);
    console.log(`  - chrome 模块（浏览器操作）`);
  }
}

/**
 * 主函数
 */
function main() {
  const targetAgentId = process.argv[2];

  if (!targetAgentId) {
    log(colors.cyan, '智能体工具权限检查工具\n');
    console.log('使用方法:');
    console.log('  node scripts/check-agent-tools.js <智能体ID或名称>\n');
    console.log('示例:');
    console.log('  node scripts/check-agent-tools.js root');
    console.log('  node scripts/check-agent-tools.js 设计师\n');

    // 列出所有智能体
    const orgData = loadOrgData();
    log(colors.blue, `\n当前活跃的智能体：`);
    const activeAgents = orgData.agents.filter(a => a.status === 'active');
    activeAgents.slice(0, 10).forEach(agent => {
      const role = orgData.roles.find(r => r.id === agent.roleId);
      console.log(`  - ${agent.name || agent.id} (角色: ${role?.name || '未知'})`);
    });
    if (activeAgents.length > 10) {
      console.log(`  ... 还有 ${activeAgents.length - 10} 个智能体`);
    }
    return;
  }

  const orgData = loadOrgData();
  showAgentInfo(targetAgentId, orgData);

  // 如果指定了工具名称，检查是否可用
  const toolName = process.argv[3];
  if (toolName) {
    const result = canUseTool(targetAgentId, toolName, orgData);
    if (result.found) {
      log(colors.blue, `\n🔍 工具检查：${toolName}`);
      console.log(`  可用: ${result.canUse ? colors.green + '✅ 是' : colors.red + '❌ 否'}`);
      console.log(`  原因: ${result.reason || result.toolGroups}`);
    } else {
      log(colors.red, `\n❌ ${result.error}`);
    }
  }
}

main();
