#!/usr/bin/env node

/**
 * 测试 LLM 服务 API Key 是否有效
 */

import { LlmServiceRegistry } from '../src/platform/services/llm/llm_service_registry.js';
import { createNoopModuleLogger } from '../src/platform/utils/logger/logger.js';

const log = createNoopModuleLogger();

/**
 * 测试 BigModel API Key
 */
async function testBigModelAPI(baseURL, apiKey, model) {
  try {
    const response = await fetch(`${baseURL}chat/completions`, {
      method: 'POST',
      headers: {
        'Authorization': `Bearer ${apiKey}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        model: model,
        messages: [{ role: 'user', content: '你好' }],
        max_tokens: 10
      })
    });

    const data = await response.json();

    if (response.ok) {
      return { valid: true, model: data.model || model };
    } else {
      return {
        valid: false,
        error: `HTTP ${response.status}: ${data.error?.message || data.error || response.statusText}`
      };
    }
  } catch (error) {
    return { valid: false, error: error.message };
  }
}

/**
 * 测试 MiniMaxi API Key
 */
async function testMiniMaxiAPI(baseURL, apiKey, groupId, model) {
  try {
    const headers = {
      'Authorization': `Bearer ${apiKey}`,
      'Content-Type': 'application/json'
    };

    // 如果有 groupId，添加到请求中
    const body = {
      model: model,
      messages: [{ role: 'user', content: '你好' }],
      tokens_to_generate: 10
    };

    if (groupId) {
      headers['GroupId'] = groupId;
    }

    const response = await fetch(`${baseURL}chat/completions`, {
      method: 'POST',
      headers: headers,
      body: JSON.stringify(body)
    });

    const data = await response.json();

    if (response.ok || response.status === 400) {
      // 400 说明请求到达服务器了，key 是有效的
      return { valid: true, model };
    } else {
      return {
        valid: false,
        error: `HTTP ${response.status}: ${data.error?.message || data.error || response.statusText}`
      };
    }
  } catch (error) {
    return { valid: false, error: error.message };
  }
}

/**
 * 主函数
 */
async function main() {
  console.log('\n========================================');
  console.log('LLM API Key 有效性测试');
  console.log('========================================\n');

  // 1. 加载服务配置
  const registry = new LlmServiceRegistry({
    configDir: 'config',
    logger: log
  });

  const result = await registry.load();
  if (!result.loaded) {
    console.error('❌ 加载服务配置失败:', result.errors.join(', '));
    process.exit(1);
  }

  // 2. 获取有 API Key 的服务
  const services = Array.from(registry._services.values())
    .filter(s => s.apiKey && s.apiKey.length > 0 && s.weight > 0);

  if (services.length === 0) {
    console.log('⚠️  没有配置 API Key 的服务');
    process.exit(0);
  }

  console.log(`📋 测试 ${services.length} 个服务的 API Key:\n`);

  // 3. 测试每个服务
  for (const service of services) {
    process.stdout.write(`  测试 ${service.name || service.id} (${service.model})... `);

    let testResult;

    if (service.baseURL.includes('bigmodel')) {
      testResult = await testBigModelAPI(service.baseURL, service.apiKey, service.model);
    } else if (service.baseURL.includes('minimax')) {
      testResult = await testMiniMaxiAPI(
        service.baseURL,
        service.apiKey,
        service.groupId,
        service.model
      );
    } else {
      testResult = { valid: false, error: '未知的服务商' };
    }

    if (testResult.valid) {
      console.log('✅ 有效');
    } else {
      console.log(`❌ 无效: ${testResult.error}`);
    }
  }

  console.log('\n========================================\n');
  process.exit(0);
}

main().catch(error => {
  console.error('❌ 执行失败:', error);
  process.exit(1);
});
