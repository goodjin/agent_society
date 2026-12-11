#!/usr/bin/env node
/* global fetch */

/**
 * 多模态服务配置验证工具
 *
 * 用途：
 * - 验证 ~/.agent-society/multimodal_services.json 配置是否正确
 * - 检查哪些服务已启用且有 API Key
 * - 测试每个服务的 API Key 是否有效
 * - 显示智能体可以看到哪些工具
 */

import { MultimodalServiceRegistry } from '../src/platform/services/multimodal/multimodal_service_registry.js';
import { createNoopModuleLogger } from '../src/platform/utils/logger/logger.js';

// 创建日志记录器
const log = createNoopModuleLogger();

/**
 * 测试 BigModel API Key 是否有效
 * @param {string} apiKey
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
async function testBigModelApiKey(apiKey) {
  try {
    const response = await fetch('https://open.bigmodel.cn/api/paas/v4/models', {
      method: 'GET',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
    });

    if (response.ok) {
      return { valid: true };
    } else {
      const errorData = await response.json().catch(() => ({}));
      return {
        valid: false,
        error: `HTTP ${response.status}: ${errorData.error?.message || response.statusText}`,
      };
    }
  } catch (error) {
    return {
      valid: false,
      error: error.message,
    };
  }
}

/**
 * 测试 MiniMaxi API Key 是否有效
 * @param {string} apiKey
 * @param {string} groupId
 * @returns {Promise<{valid: boolean, error?: string}>}
 */
async function testMiniMaxiApiKey(apiKey, groupId) {
  try {
    const headers = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    };
    if (groupId) {
      headers['GroupId'] = groupId;
    }
    const response = await fetch('https://api.minimaxi.com/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: 'MiniMax-M2',
        messages: [{ role: 'user', content: 'ping' }],
        max_tokens: 1,
      }),
    });

    if (response.ok) {
      return { valid: true };
    }
    if (response.status === 401 || response.status === 403) {
      const errText = await response.text().catch(() => '');
      return { valid: false, error: `HTTP ${response.status}: ${errText.slice(0, 200)}` };
    }
    // 其他 4xx/5xx：密钥通常已到达服务端，视为可连通（避免误杀限流/余额等）
    if (response.status >= 400) {
      return { valid: true };
    }
    return { valid: true };
  } catch (error) {
    return {
      valid: false,
      error: error.message,
    };
  }
}

/**
 * 主函数
 */
async function main() {
  console.log('\n========================================');
  console.log('多模态服务配置验证工具');
  console.log('========================================\n');

  // 1. 初始化服务注册表
  const registry = new MultimodalServiceRegistry({
    configDir: 'config',
    logger: log,
  });

  const loadResult = await registry.load();
  if (!loadResult.ok) {
    console.error('❌ 加载服务配置失败:', loadResult.error);
    process.exit(1);
  }

  console.log('✅ 服务配置加载成功\n');

  // 2. 获取所有服务
  const allServices = registry.getAllServices();
  console.log(`📋 已配置 ${allServices.length} 个服务:\n`);

  // 3. 分类显示服务
  const bigmodelServices = allServices.filter((s) => s.provider === 'bigmodel');
  const minimaxiServices = allServices.filter((s) => s.provider === 'minimaxi');

  // BigModel 服务
  if (bigmodelServices.length > 0) {
    console.log('🟦 BigModel (智谱AI) 服务:');
    for (const service of bigmodelServices) {
      const hasKey = service.apiKey && service.apiKey.length > 0;
      const weight = service.weight || 0;
      const available = weight > 0 && hasKey;

      console.log(`  ${available ? '✅' : '⚠️'}  ${service.name || service.id}`);
      console.log(`     ID: ${service.id}`);
      console.log(`     模型: ${service.model}`);
      console.log(`     能力: ${service.capabilities.join(', ')}`);
      console.log(`     权重: ${weight} ${weight === 0 ? '(禁用)' : ''}`);
      console.log(`     API Key: ${hasKey ? '已配置' : '未配置'}`);
      console.log(`     状态: ${available ? '可用' : '不可用'}\n`);
    }
  }

  // MiniMaxi 服务
  if (minimaxiServices.length > 0) {
    console.log('🟪 MiniMaxi 服务:');
    for (const service of minimaxiServices) {
      const hasKey = service.apiKey && service.apiKey.length > 0;
      const hasGroupId = service.groupId && service.groupId.length > 0;
      const weight = service.weight || 0;
      const available = weight > 0 && hasKey;

      console.log(`  ${available ? '✅' : '⚠️'}  ${service.name || service.id}`);
      console.log(`     ID: ${service.id}`);
      console.log(`     模型: ${service.model}`);
      console.log(`     能力: ${service.capabilities.join(', ')}`);
      console.log(`     权重: ${weight} ${weight === 0 ? '(禁用)' : ''}`);
      console.log(`     API Key: ${hasKey ? '已配置' : '未配置'}`);
      console.log(
        `     Group ID: ${hasGroupId ? '已配置（可选）' : '未配置（新平台一般仅需 API Key）'}`
      );
      console.log(`     状态: ${available ? '可用' : '不可用'}\n`);
    }
  }

  // 4. 按能力类型统计
  console.log('📊 能力类型统计:');
  const stats = registry.getStats();
  for (const [capability, info] of Object.entries(stats.byCapability)) {
    const available = info.available > 0;
    console.log(
      `  ${available ? '✅' : '❌'}  ${capability}: ${info.available}/${info.total} 可用`
    );
  }
  console.log('');

  // 5. 显示智能体可用的工具
  console.log('🤖 智能体可使用的多模态工具:');
  const capabilityToolMap = {
    text_to_image: 'generate_image (文生图)',
    image_to_image: 'image_to_image (图生图)',
    image_understanding: 'understand_image (图片解读)',
    text_to_video: 'generate_video (文生视频)',
    image_to_video: 'image_to_video (图生视频)',
    video_understanding: 'understand_video (视频解读)',
  };

  let availableToolsCount = 0;
  for (const [capability, toolName] of Object.entries(capabilityToolMap)) {
    const hasService = registry.hasAvailableService(capability);
    if (hasService) {
      const services = registry.getAvailableServicesByCapability(capability);
      console.log(`  ✅ ${toolName}`);
      console.log(`     可用服务: ${services.map((s) => s.id).join(', ')}`);
      availableToolsCount++;
    } else {
      console.log(`  ❌ ${toolName} - 无可用服务`);
    }
  }
  console.log('');

  // 6. 总结
  console.log('========================================');
  console.log('📈 配置总结:');
  console.log(`  总服务数: ${stats.total}`);
  console.log(`  有 API Key: ${stats.withKey}`);
  console.log(`  实际可用: ${stats.available}`);
  console.log(`  可用工具: ${availableToolsCount}/6`);

  if (stats.available === 0) {
    console.log('\n⚠️  警告: 没有可用的多模态服务!');
    console.log('   请检查 ~/.agent-society/multimodal_services.json 配置:\n');
    console.log('   1. 确保 weight 字段大于 0（0 表示禁用）');
    console.log('   2. 确保 apiKey 已正确填写');
    console.log('   3. MiniMaxi 新平台通常只需 API Key（与 LLM 相同）；groupId 为可选');
  } else if (stats.available < stats.total) {
    console.log('\n💡 提示: 部分服务不可用（可能 weight=0 或未配置 API Key）');
  } else {
    console.log('\n🎉 所有服务配置正常!');
  }

  console.log('========================================\n');

  // 7. 可选：测试 API Key 有效性
  const shouldTestKeys = process.argv.includes('--test-keys');
  if (shouldTestKeys && stats.withKey > 0) {
    console.log('🔑 测试 API Key 有效性...\n');

    for (const service of allServices) {
      if (!service.apiKey || service.apiKey.length === 0) {
        continue;
      }

      process.stdout.write(`  测试 ${service.id}... `);
      let testResult;

      if (service.provider === 'bigmodel') {
        testResult = await testBigModelApiKey(service.apiKey);
      } else if (service.provider === 'minimaxi') {
        testResult = await testMiniMaxiApiKey(service.apiKey, service.groupId);
      }

      if (testResult.valid) {
        console.log('✅ 有效');
      } else {
        console.log(`❌ 无效: ${testResult.error}`);
      }
    }
    console.log('');
  }

  process.exit(stats.available > 0 ? 0 : 1);
}

main().catch((error) => {
  console.error('❌ 执行失败:', error);
  process.exit(1);
});
