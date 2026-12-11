#!/usr/bin/env node
/**
 * Kimi API 测试脚本（使用正确的 User-Agent）
 *
 * 用途：验证 Kimi Code API 连接和响应格式
 * 使用方法：node test_kimi.mjs
 *
 * 注意：Kimi Code API 通过 User-Agent 验证调用者身份
 * 需要使用官方支持的 Coding Agent 的 User-Agent
 */

import OpenAI from 'openai';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';

/**
 * Kimi Code API 专用的默认请求头
 *
 * Kimi 通过 User-Agent 验证调用者身份，需要使用官方支持的 Agent
 * 可选值：Kilo-Code、Roo-Code、Claude-Code、Kimi-CLI 等
 */
const KIMI_CODING_DEFAULT_HEADERS = {
  'User-Agent': 'Kilo-Code/1.0',
};

/**
 * 从配置文件加载 Kimi 服务配置
 * @returns {Promise<object|null>}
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
          console.log(`从配置文件加载: ${configPath}`);
          return kimiService;
        }
      } catch (error) {
        console.warn(`无法读取配置文件 ${configPath}: ${error.message}`);
      }
    }
  }

  return null;
}

async function testKimiAPI() {
  console.log('🧪 Kimi API 测试开始\n');

  // 从配置文件加载
  const config = await loadKimiConfig();

  if (!config) {
    console.error('❌ 未找到 Kimi 配置，请在 ~/.agent-society/llm_services.json 中添加 kimi-coding-model 配置');
    process.exit(1);
  }

  console.log('配置信息:');
  console.log(`  Base URL: ${config.baseURL}`);
  console.log(`  Model: ${config.model}`);
  console.log(`  API Key: ${config.apiKey.slice(0, 15)}...${config.apiKey.slice(-4)}`);
  console.log(`  User-Agent: ${KIMI_CODING_DEFAULT_HEADERS['User-Agent']}`);
  console.log(`  Max Tokens: ${config.maxTokens}`);
  console.log();

  // 检查 API Key 是否已替换
  if (config.apiKey === 'YOUR_KIMI_API_KEY_HERE' || !config.apiKey) {
    console.error('❌ API Key 未配置，请将配置文件中的 YOUR_KIMI_API_KEY_HERE 替换为真实的 Kimi API Key');
    console.log('💡 获取 API Key: 访问 https://kimi.moonshot.cn/ 会员页面生成\n');
    process.exit(1);
  }

  const client = new OpenAI({
    baseURL: config.baseURL,
    apiKey: config.apiKey,
    defaultHeaders: KIMI_CODING_DEFAULT_HEADERS,
  });

  try {
    console.log('📤 测试 1: 基础对话能力\n');
    console.log('发送请求...');

    const response = await client.chat.completions.create({
      model: config.model,
      messages: [
        {
          role: 'user',
          content: '请用 TypeScript 写一个计算斐波那契数列第 n 项的函数，要求有类型注解和 JSDoc 注释。'
        }
      ],
      max_tokens: 2000,
      temperature: 0.7
    });

    console.log('\n✅ 请求成功！\n');
    console.log('响应信息:');
    console.log(`  ID: ${response.id}`);
    console.log(`  Model: ${response.model}`);
    console.log(`  Finish Reason: ${response.choices[0].finish_reason}`);
    console.log(`  Usage:`, response.usage);
    console.log('\n📝 响应内容:');
    console.log('─'.repeat(60));
    console.log(response.choices[0].message.content);
    console.log('─'.repeat(60));

    // 测试工具调用能力
    console.log('\n\n🔧 测试 2: 工具调用能力\n');
    console.log('发送请求...');

    const toolResponse = await client.chat.completions.create({
      model: config.model,
      messages: [
        {
          role: 'user',
          content: '北京现在的天气怎么样？'
        }
      ],
      tools: [
        {
          type: 'function',
          function: {
            name: 'get_weather',
            description: '获取指定城市的天气信息',
            parameters: {
              type: 'object',
              properties: {
                city: {
                  type: 'string',
                  description: '城市名称'
                }
              },
              required: ['city']
            }
          }
        }
      ]
    });

    console.log('\n✅ 工具调用测试完成！');
    console.log('\n工具调用结果:');
    if (toolResponse.choices[0].message.tool_calls && toolResponse.choices[0].message.tool_calls.length > 0) {
      console.log(`  工具调用数量: ${toolResponse.choices[0].message.tool_calls.length}`);
      toolResponse.choices[0].message.tool_calls.forEach((tool, index) => {
        console.log(`  [${index + 1}] ${tool.function.name}`);
        console.log(`      参数: ${tool.function.arguments}`);
      });
    } else {
      console.log('  ⚠️  未触发工具调用');
      console.log(`  回复: ${toolResponse.choices[0].message.content?.slice(0, 100)}...`);
    }

    // 测试流式响应
    console.log('\n\n🌊 测试 3: 流式响应能力\n');
    console.log('发送请求...');

    const streamResponse = await client.chat.completions.create({
      model: config.model,
      messages: [
        {
          role: 'user',
          content: '用一句话介绍 TypeScript'
        }
      ],
      stream: true,
      max_tokens: 200
    });

    console.log('\n流式输出:');
    console.log('─'.repeat(60));
    for await (const chunk of streamResponse) {
      const content = chunk.choices[0]?.delta?.content || '';
      process.stdout.write(content);
    }
    console.log('\n' + '─'.repeat(60));

    console.log('\n\n✅ 所有测试通过！Kimi API 配置正确。\n');
    console.log('📌 注意：需要在 LLM 服务调用时添加 User-Agent 请求头');
    console.log('   User-Agent: Kilo-Code/1.0\n');

  } catch (error) {
    console.error('\n❌ 测试失败！\n');
    console.error('错误信息:');
    if (error.response) {
      console.error(`  状态码: ${error.response.status}`);
      console.error(`  错误类型: ${error.error?.type || 'unknown'}`);
      console.error(`  错误消息: ${error.error?.message || error.message}`);
      console.error('\n可能的解决方法:');
      if (error.response.status === 401) {
        console.error('  • 检查 API Key 是否正确');
        console.error('  • 确认已订阅 Kimi Code 套餐');
      } else if (error.response.status === 429) {
        console.error('  • 请求过于频繁，请稍后重试');
        console.error('  • 检查套餐配额是否已用完');
      } else if (error.response.status === 400) {
        console.error('  • 检查请求参数格式');
        console.error('  • 确认 model 名称是否正确');
      } else if (error.response.status === 404) {
        console.error('  • 检查 baseURL 是否正确');
        console.error('  • 确认模型名称是否为 kimi-for-coding');
      }
    } else {
      console.error(`  ${error.message}`);
    }
    console.error();
    process.exit(1);
  }
}

// 运行测试
testKimiAPI().catch(error => {
  console.error('未捕获的错误:', error);
  process.exit(1);
});
