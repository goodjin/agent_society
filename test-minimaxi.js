/**
 * 测试 MiniMaxi API 调用
 * 验证：
 * 1. 基础对话是否能成功
 * 2. 工具调用（Function Call）是否支持
 */

import OpenAI from 'openai';

const CONFIG = {
  baseURL: 'https://api.minimaxi.com/v1',
  model: 'MiniMax-M2.1',
  apiKey: 'sk-cp-IWtbZD25LoAVovhqH-QvHRMvTzQ0tRk9ZWRPy_32P38F9MCZ_x23K-hqiYrmpfD22wrdNWnnebh__u31fP6G_F1hgxpXrc_qNxJGBvVjdhqnzQ8YbuPj7qA',
  groupId: '1999459129545986565'
};

// 创建 OpenAI 客户端
const client = new OpenAI({
  baseURL: CONFIG.baseURL,
  apiKey: CONFIG.apiKey
});

async function testBasicChat() {
  console.log('\n=== 测试 1: 基础对话 ===');

  try {
    const response = await client.chat.completions.create({
      model: CONFIG.model,
      messages: [
        {
          role: 'system',
          name: '助手',
          content: '你是一个有用的AI助手。'
        },
        {
          role: 'user',
          content: '你好！请简单介绍一下你自己。'
        }
      ],
      temperature: 0.7,
      extra_body: {
        group_id: CONFIG.groupId
      }
    });

    console.log('✅ 基础对话成功！');
    console.log('模型:', response.model);
    console.log('回复:', response.choices[0].message.content);
    console.log('Token 使用:', response.usage);
    return true;
  } catch (error) {
    console.error('❌ 基础对话失败:', error.message);
    if (error.stack) console.error('Stack:', error.stack);
    return false;
  }
}

async function testToolCall() {
  console.log('\n=== 测试 2: 工具调用 ===');

  try {
    const response = await client.chat.completions.create({
      model: CONFIG.model,
      messages: [
        {
          role: 'system',
          content: '你是一个天气助手，可以查询天气信息。'
        },
        {
          role: 'user',
          content: '查询北京今天的天气'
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
                },
                unit: {
                  type: 'string',
                  description: '温度单位',
                  enum: ['celsius', 'fahrenheit'],
                  default: 'celsius'
                }
              },
              required: ['city']
            }
          }
        }
      ],
      temperature: 0.7,
      extra_body: {
        group_id: CONFIG.groupId
      }
    });

    console.log('✅ 工具调用成功！');
    console.log('模型:', response.model);
    console.log('回复:', response.choices[0].message.content);
    console.log('工具调用:', response.choices[0].message.tool_calls);
    console.log('Token 使用:', response.usage);
    return true;
  } catch (error) {
    console.error('❌ 工具调用失败:', error.message);
    if (error.stack) console.error('Stack:', error.stack);
    return false;
  }
}

async function testStreamChat() {
  console.log('\n=== 测试 3: 流式对话 ===');

  try {
    const stream = await client.chat.completions.create({
      model: CONFIG.model,
      messages: [
        {
          role: 'user',
          content: '用一句话介绍 JavaScript'
        }
      ],
      stream: true,
      extra_body: {
        group_id: CONFIG.groupId
      }
    });

    console.log('✅ 流式对话开始！');
    let fullContent = '';

    for await (const chunk of stream) {
      const content = chunk.choices[0]?.message?.content || '';
      if (content) {
        process.stdout.write(content);
        fullContent += content;
      }
    }

    console.log('\n✅ 流式对话完成！');
    return true;
  } catch (error) {
    console.error('\n❌ 流式对话失败:', error.message);
    if (error.stack) console.error('Stack:', error.stack);
    return false;
  }
}

async function main() {
  console.log('==========================================');
  console.log('MiniMaxi API 测试');
  console.log('==========================================');
  console.log('配置信息:');
  console.log('- baseURL:', CONFIG.baseURL);
  console.log('- model:', CONFIG.model);
  console.log('- groupId:', CONFIG.groupId);
  console.log('- apiKey:', CONFIG.apiKey.substring(0, 20) + '...');

  const results = [];

  // 测试 1: 基础对话
  results.push(await testBasicChat());

  // 测试 2: 工具调用
  results.push(await testToolCall());

  // 测试 3: 流式对话
  results.push(await testStreamChat());

  console.log('\n==========================================');
  console.log('测试结果汇总:');
  console.log('==========================================');
  console.log('基础对话:', results[0] ? '✅ 通过' : '❌ 失败');
  console.log('工具调用:', results[1] ? '✅ 通过' : '❌ 失败');
  console.log('流式对话:', results[2] ? '✅ 通过' : '❌ 失败');

  const passedCount = results.filter(r => r).length;
  console.log('\n总计:', passedCount, '/ 3 测试通过');

  if (passedCount === 3) {
    console.log('\n🎉 所有测试通过！MiniMaxi API 集成成功！');
  } else {
    console.log('\n⚠️  部分测试失败，请检查配置或联系 MiniMaxi 技术支持。');
    process.exit(1);
  }
}

main().catch(err => {
  console.error('测试程序异常:', err);
  process.exit(1);
});
