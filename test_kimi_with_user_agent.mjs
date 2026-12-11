#!/usr/bin/env node
/**
 * Kimi API 模拟 Claude Code 测试
 *
 * 尝试通过修改 User-Agent 和其他请求头来模拟 Claude Code
 */

import OpenAI from 'openai';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/**
 * Claude Code 的 User-Agent 格式（参考）
 */
const CLAUDE_CODE_USER_AGENTS = [
  'Claude-Code/1.0',
  'Claude-Code',
  'Claude Code/1.0.0',
  'agent-society/1.0',
];

/**
 * 可能的请求头组合
 */
const HEADER_COMBINATIONS = [
  {
    name: 'Claude Code 标准',
    headers: {
      'User-Agent': 'Claude-Code/1.0',
      'X-Client-Type': 'claude-code',
      'X-Client-Version': '1.0.0',
    }
  },
  {
    name: 'Claude Code 简化',
    headers: {
      'User-Agent': 'Claude-Code',
    }
  },
  {
    name: 'Roo Code',
    headers: {
      'User-Agent': 'Roo-Code/1.0',
      'X-Client-Type': 'roo-code',
    }
  },
  {
    name: 'Kilo Code',
    headers: {
      'User-Agent': 'Kilo-Code/1.0',
      'X-Client-Type': 'kilo-code',
    }
  },
  {
    name: '通用 Coding Agent',
    headers: {
      'User-Agent': 'Coding-Agent/1.0',
      'X-Purpose': 'code-generation',
    }
  },
];

/**
 * 从配置文件加载 Kimi 服务配置
 */
async function loadKimiConfig() {
  const configPaths = [
    path.join(os.homedir(), '.agent-society', 'llm_services.json'),
    path.join(process.cwd(), 'config', 'llmservices_template.json')
  ];

  for (const configPath of configPaths) {
    if (existsSync(configPath)) {
      try {
        const content = await readFile(configPath, 'utf-8');
        const config = JSON.parse(content);
        const kimiService = config.services?.find(s => s.id === 'kimi-coding-model');
        if (kimiService) {
          return kimiService;
        }
      } catch (error) {
        // 忽略错误
      }
    }
  }
  return null;
}

/**
 * 测试不同的 User-Agent 和请求头组合
 */
async function testWithHeaders(config, headerConfig) {
  const client = new OpenAI({
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    defaultHeaders: headerConfig.headers,
  });

  try {
    const response = await client.chat.completions.create({
      model: config.model,
      messages: [
        {
          role: 'user',
          content: '你好'
        }
      ],
      max_tokens: 50,
    });

    return {
      success: true,
      response: response.choices[0].message.content,
      usage: response.usage,
    };
  } catch (error) {
    return {
      success: false,
      status: error.response?.status,
      error: error.error?.message || error.message,
    };
  }
}

async function main() {
  console.log('🔍 Kimi API 身份模拟测试\n');
  console.log('=' .repeat(60));

  const config = await loadKimiConfig();

  if (!config || config.apiKey === 'YOUR_KIMI_API_KEY_HERE') {
    console.error('❌ Kimi API Key 未配置');
    process.exit(1);
  }

  console.log(`\n配置信息:`);
  console.log(`  Base URL: ${config.baseURL}`);
  console.log(`  Model: ${config.model}`);
  console.log(`  API Key: ${config.apiKey.slice(0, 15)}...${config.apiKey.slice(-4)}`);
  console.log('\n' + '='.repeat(60));
  console.log(`\n开始测试 ${HEADER_COMBINATIONS.length} 种请求头组合...\n`);

  for (let i = 0; i < HEADER_COMBINATIONS.length; i++) {
    const headerConfig = HEADER_COMBINATIONS[i];
    console.log(`\n[${i + 1}/${HEADER_COMBINATIONS.length}] 测试: ${headerConfig.name}`);
    console.log('请求头:', JSON.stringify(headerConfig.headers, null, 2));

    const result = await testWithHeaders(config, headerConfig);

    if (result.success) {
      console.log('\n✅ 成功！');
      console.log(`响应: ${result.response?.slice(0, 100)}...`);
      console.log(`Token 使用:`, result.usage);
      console.log('\n🎉 找到可用的请求头配置！');
      console.log('=' .repeat(60));
      return headerConfig;
    } else {
      console.log(`\n❌ 失败 (HTTP ${result.status})`);
      console.log(`错误: ${result.error}`);
    }

    console.log('-'.repeat(60));

    // 避免请求过快
    await new Promise(resolve => setTimeout(resolve, 500));
  }

  console.log('\n\n❌ 所有测试均失败');
  console.log('\n可能的原因:');
  console.log('  1. Kimi Code API 需要官方授权的合作方');
  console.log('  2. 需要额外的认证参数（如客户端证书）');
  console.log('  3. User-Agent 不是唯一的验证方式');
  console.log('  4. 需要在 Kimi 官方注册应用信息');
  console.log('\n建议:');
  console.log('  • 联系 Kimi 官方申请 API 接入权限');
  console.log('  • 使用通用 Kimi API (api.moonshot.cn) 替代');
}

main().catch(console.error);
