#!/usr/bin/env node

/**
 * 将所有角色的工具组限制改为无限制
 *
 * 【效果】
 * 执行后，所有角色都可以使用所有工具（包括 multimodal、chrome 等模块工具）
 *
 * 【使用方法】
 * node scripts/update-all-roles-unlimited.js
 */

import fs from 'node:fs';
import path from 'node:path';

const orgPath = path.join(process.cwd(), 'agent-society-data/state/org.json');

// 检查文件是否存在
if (!fs.existsSync(orgPath)) {
  console.error('❌ 组织数据文件不存在:', orgPath);
  console.log('请先启动服务以创建数据文件');
  process.exit(1);
}

// 读取数据
console.log('📖 读取组织数据...');
const data = JSON.parse(fs.readFileSync(orgPath, 'utf-8'));

// 备份原文件
const backupPath = orgPath + '.backup.' + Date.now();
fs.copyFileSync(orgPath, backupPath);
console.log('💾 已备份原文件到:', backupPath);

// 更新角色
let updated = 0;
let alreadyUnlimited = 0;

data.roles.forEach(role => {
  if (role.toolGroups === null || role.toolGroups === undefined) {
    alreadyUnlimited++;
  } else {
    console.log(`\n📝 更新角色: ${role.name}`);
    console.log(`   ID: ${role.id}`);
    console.log(`   原 toolGroups: ${JSON.stringify(role.toolGroups)}`);
    role.toolGroups = null;  // 改为 null = 无限制
    console.log(`   新 toolGroups: null (无限制)`);
    updated++;
  }
});

// 保存更新后的数据
fs.writeFileSync(orgPath, JSON.stringify(data, null, 2));

console.log(`\n✅ 更新完成！`);
console.log(`   - 已更新: ${updated} 个角色`);
console.log(`   - 已是无限制: ${alreadyUnlimited} 个角色`);
console.log(`   - 总计: ${data.roles.length} 个角色`);

console.log(`\n📋 效果说明:`);
console.log(`   - 所有角色现在都可以使用所有工具`);
console.log(`   - 包括: multimodal (图像、视频、语音)、chrome (浏览器) 等所有模块`);
console.log(`   - 重启服务后生效`);
