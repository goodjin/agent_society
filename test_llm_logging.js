/**
 * 测试脚本：验证 LLM 日志优化
 *
 * 此脚本用于测试 LLM 客户端的日志输出是否完整详细
 */

import { LlmClient } from './src/platform/services/llm/llm_client.ts';

// 创建简单的日志记录器
const testLogger = {
  async debug(message, data) {
    console.log(`[DEBUG] ${message}`);
    console.log(JSON.stringify(data, null, 2));
  },
  async info(message, data) {
    console.log(`[INFO] ${message}`);
    console.log(JSON.stringify(data, null, 2));
  },
  async warn(message, data) {
    console.log(`[WARN] ${message}`);
    console.log(JSON.stringify(data, null, 2));
  },
  async error(message, data) {
    console.log(`[ERROR] ${message}`);
    console.log(JSON.stringify(data, null, 2));
  },
  async logLlmMetrics(metrics, meta) {
    console.log(`[METRICS] LLM 调用指标`);
    console.log(JSON.stringify({ metrics, meta }, null, 2));
  }
};

// 测试配置
const testConfig = {
  baseURL: 'http://localhost:1234/v1', // LMStudio 默认地址
  model: 'test-model',
  apiKey: 'test-key',
  serviceId: 'test-service',
  name: '测试服务',
  logger: testLogger,
  maxRetries: 2
};

// 测试用例
async function runTests() {
  console.log('=== 开始 LLM 日志测试 ===\n');

  const client = new LlmClient(testConfig);

  // 测试 1: 基本聊天请求
  console.log('\n--- 测试 1: 基本聊天请求 ---');
  try {
    await client.chat({
      messages: [
        { role: 'system', content: 'You are a helpful assistant.' },
        { role: 'user', content: 'Hello, how are you?' }
      ],
      temperature: 0.7,
      meta: { agentId: 'test-agent-1', taskId: 'task-123' }
    });
  } catch (error) {
    console.log('预期错误（测试环境）:', error.message);
  }

  // 测试 2: 带工具的请求
  console.log('\n--- 测试 2: 带工具的请求 ---');
  try {
    await client.chat({
      messages: [
        { role: 'user', content: 'What is the weather in Beijing?' }
      ],
      tools: [
        {
          type: 'function',
          function: {
            name: 'get_weather',
            description: 'Get weather information',
            parameters: {
              type: 'object',
              properties: {
                location: { type: 'string' }
              }
            }
          }
        }
      ],
      meta: { agentId: 'test-agent-2' }
    });
  } catch (error) {
    console.log('预期错误（测试环境）:', error.message);
  }

  // 测试 3: 长消息历史
  console.log('\n--- 测试 3: 长消息历史 ---');
  const longMessages = [];
  for (let i = 0; i < 25; i++) {
    longMessages.push({ role: 'user', content: `Message ${i}` });
    longMessages.push({ role: 'assistant', content: `Response ${i}` });
  }
  try {
    await client.chat({
      messages: longMessages,
      meta: { agentId: 'test-agent-3' }
    });
  } catch (error) {
    console.log('预期错误（测试环境）:', error.message);
  }

  console.log('\n=== 测试完成 ===');
}

// 运行测试
runTests().catch(console.error);
