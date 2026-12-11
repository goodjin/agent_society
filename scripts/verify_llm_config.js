#!/usr/bin/env node

/**
 * LLM 服务配置验证工具
 *
 * 用途：
 * - 验证 ~/.agent-society/llm_services.json 配置是否正确
 * - 检查哪些服务已启用（weight > 0）
 * - 显示智能体可以看到哪些模型
 */

import { LlmServiceRegistry } from '../src/platform/services/llm/llm_service_registry.js';
import { createNoopModuleLogger } from '../src/platform/utils/logger/logger.js';

// 创建日志记录器
const log = createNoopModuleLogger();

/**
 * 主函数
 */
async function main() {
  console.log('\n========================================');
  console.log('LLM 服务配置验证工具');
  console.log('========================================\n');

  // 1. 初始化服务注册表
  const registry = new LlmServiceRegistry({
    configDir: 'config',
    logger: log
  });

  const result = await registry.load();
  if (!result.loaded) {
    console.error('❌ 加载服务配置失败:', result.errors.join(', '));
    process.exit(1);
  }

  console.log('✅ 服务配置加载成功\n');

  // 2. 获取所有服务
  const allServices = Array.from(registry._services.values());
  console.log(`📋 已配置 ${allServices.length} 个服务:\n`);

  // 3. 显示每个服务
  for (const service of allServices) {
    const weight = service.weight ?? 100;
    const hasKey = service.apiKey && service.apiKey.length > 0;
    const available = weight > 0;

    console.log(`${available ? '✅' : '⚠️'}  ${service.name || service.id}`);
    console.log(`     ID: ${service.id}`);
    console.log(`     模型: ${service.model}`);
    console.log(`     能力标签: ${service.capabilityTags.join(', ')}`);
    console.log(`     权重: ${weight} ${weight === 0 ? '(禁用)' : ''}`);
    console.log(`     API Key: ${hasKey ? '已配置' : '未配置'}`);
    console.log(`     状态: ${available ? '可用' : '不可用'}`);
    console.log(`     描述: ${service.description}\n`);
  }

  // 4. 获取可用服务
  const availableServices = registry.getServices();
  console.log(`📊 可用服务统计:`);
  console.log(`  总服务数: ${allServices.length}`);
  console.log(`  可用服务: ${availableServices.length}`);
  console.log(`  禁用服务: ${allServices.length - availableServices.length}\n`);

  // 5. 按能力标签分组
  const byTag = {};
  for (const service of availableServices) {
    for (const tag of service.capabilityTags) {
      if (!byTag[tag]) {
        byTag[tag] = [];
      }
      byTag[tag].push(service.id);
    }
  }

  console.log('🏷️  按能力标签分类:');
  for (const [tag, serviceIds] of Object.entries(byTag)) {
    console.log(`  ${tag}: ${serviceIds.length} 个服务 (${serviceIds.join(', ')})`);
  }
  console.log('');

  // 6. 总结
  console.log('========================================');
  console.log('📈 配置总结:');

  if (availableServices.length === 0) {
    console.log('\n⚠️  警告: 没有可用的 LLM 服务!');
    console.log('   请检查 ~/.agent-society/llm_services.json 配置:\n');
    console.log('   1. 确保 weight 字段大于 0（0 表示禁用）');
    console.log('   2. 确保 apiKey 已正确填写（如果需要）');
    console.log('   3. 确保 baseURL 和 model 配置正确');
  } else if (availableServices.length < allServices.length) {
    console.log(`\n💡 提示: ${allServices.length - availableServices.length} 个服务被禁用（weight=0）`);
    console.log(`🎉 可用 ${availableServices.length} 个服务`);
  } else {
    console.log(`\n🎉 所有 ${availableServices.length} 个服务配置正常!`);
  }

  console.log('========================================\n');

  process.exit(availableServices.length > 0 ? 0 : 1);
}

main().catch(error => {
  console.error('❌ 执行失败:', error);
  process.exit(1);
});
