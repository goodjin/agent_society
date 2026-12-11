/**
 * 测试 MiniMaxi API 调用 - 模拟系统真实场景
 */

import OpenAI from 'openai';

const CONFIG = {
  baseURL: 'https://api.minimaxi.com/v1',
  model: 'MiniMax-M2.1',
  apiKey: 'sk-cp-IWtbZD25LoAVovhqH-QvHRMvTzQ0tRk9ZWRPy_32P38F9MCZ_x23K-hqiYrmpfD22wrdNWnnebh__u31fP6G_F1hgxpXrc_qNxJGBvVjdhqnzQ8YbuPj7qA',
  groupId: '1999459129545986565',
  maxTokens: 8192
};

const client = new OpenAI({
  baseURL: CONFIG.baseURL,
  apiKey: CONFIG.apiKey
});

async function testSystemScenario() {
  console.log('\n=== 测试: 模拟系统真实调用 ===');

  // 模拟系统中的长对话
  const messages = [
    {
      role: 'system',
      content: '你是一个智能助手，可以帮助用户完成各种任务。'
    },
    {
      role: 'user',
      content: '帮我分析一下这个错误：Error: 400 invalid params, invalid chat setting (2013)'
    }
  ];

  try {
    const response = await client.chat.completions.create({
      model: CONFIG.model,
      messages: messages,
      temperature: 0.2,
      max_tokens: CONFIG.maxTokens,
      extra_body: {
        group_id: CONFIG.groupId
      }
    });

    console.log('✅ 测试成功！');
    console.log('回复:', response.choices[0].message.content);
    console.log('Token 使用:', response.usage);
    return true;
  } catch (error) {
    console.error('❌ 测试失败:', error.message);
    console.error('错误详情:', JSON.stringify(error.error || error, null, 2));
    return false;
  }
}

async function testWithTools() {
  console.log('\n=== 测试: 带工具调用的长对话 ===');

  const messages = [
    {
      role: 'system',
      content: '你是一个智能助手，可以使用工具来帮助用户。'
    },
    {
      role: 'user',
      content: '今天北京的天气怎么样？'
    }
  ];

  const tools = [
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
  ];

  try {
    const response = await client.chat.completions.create({
      model: CONFIG.model,
      messages: messages,
      tools: tools,
      tool_choice: 'auto',
      temperature: 0.2,
      max_tokens: CONFIG.maxTokens,
      extra_body: {
        group_id: CONFIG.groupId
      }
    });

    console.log('✅ 测试成功！');
    console.log('工具调用:', response.choices[0].message.tool_calls);
    return true;
  } catch (error) {
    console.error('❌ 测试失败:', error.message);
    console.error('错误详情:', JSON.stringify(error.error || error, null, 2));
    return false;
  }
}

async function testWithoutMaxTokens() {
  console.log('\n=== 测试: 不指定 max_tokens ===');

  const messages = [
    {
      role: 'user',
      content: '你好'
    }
  ];

  try {
    const response = await client.chat.completions.create({
      model: CONFIG.model,
      messages: messages,
      temperature: 0.2,
      extra_body: {
        group_id: CONFIG.groupId
      }
    });

    console.log('✅ 测试成功！');
    console.log('回复:', response.choices[0].message.content);
    return true;
  } catch (error) {
    console.error('❌ 测试失败:', error.message);
    console.error('错误详情:', JSON.stringify(error.error || error, null, 2));
    return false;
  }
}

async function main() {
  console.log('==========================================');
  console.log('MiniMaxi API 真实场景测试');
  console.log('==========================================');

  const results = [];

  results.push(await testWithoutMaxTokens());
  results.push(await testSystemScenario());
  results.push(await testWithTools());

  console.log('\n==========================================');
  console.log('测试结果汇总:');
  console.log('==========================================');
  console.log('无 max_tokens:', results[0] ? '✅ 通过' : '❌ 失败');
  console.log('系统场景:', results[1] ? '✅ 通过' : '❌ 失败');
  console.log('工具调用:', results[2] ? '✅ 通过' : '❌ 失败');

  const passedCount = results.filter(r => r).length;
  console.log('\n总计:', passedCount, '/ 3 测试通过');
}

main().catch(err => {
  console.error('测试程序异常:', err);
  process.exit(1);
});
