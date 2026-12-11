/**
 * 测试 MiniMaxi API - 长对话场景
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

async function testLongConversation() {
  console.log('\n=== 测试: 86条消息的长对话 ===');

  // 构建86条消息
  const messages = [
    {
      role: 'system',
      content: '你是一个智能助手，可以帮助用户完成各种任务。'
    }
  ];

  // 添加42轮对话（用户+助手 = 84条消息）
  for (let i = 0; i < 42; i++) {
    messages.push({
      role: 'user',
      content: `这是第 ${i + 1} 个问题`
    });
    messages.push({
      role: 'assistant',
      content: `这是第 ${i + 1} 个回答`
    });
  }

  // 最后添加1条用户消息（总共86条）
  messages.push({
    role: 'user',
    content: '请总结一下我们刚才的对话'
  });

  console.log(`消息总数: ${messages.length}`);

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
    console.log('回复:', response.choices[0].message.content?.substring(0, 100) + '...');
    console.log('Token 使用:', response.usage);
    return true;
  } catch (error) {
    console.error('❌ 测试失败:', error.message);
    console.error('错误详情:', JSON.stringify(error.error || error, null, 2));
    return false;
  }
}

async function testLongConversationWithTools() {
  console.log('\n=== 测试: 长对话 + 工具调用 ===');

  const messages = [
    {
      role: 'system',
      content: '你是一个智能助手，可以使用工具来帮助用户。'
    }
  ];

  // 添加一些历史消息
  for (let i = 0; i < 40; i++) {
    messages.push({
      role: 'user',
      content: `问题 ${i + 1}`
    });
    messages.push({
      role: 'assistant',
      content: `回答 ${i + 1}`
    });
  }

  messages.push({
    role: 'user',
    content: '今天北京的天气怎么样？'
  });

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

  console.log(`消息总数: ${messages.length}`);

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

async function main() {
  console.log('==========================================');
  console.log('MiniMaxi API 长对话测试');
  console.log('==========================================');

  const results = [];

  results.push(await testLongConversation());
  results.push(await testLongConversationWithTools());

  console.log('\n==========================================');
  console.log('测试结果汇总:');
  console.log('==========================================');
  console.log('长对话:', results[0] ? '✅ 通过' : '❌ 失败');
  console.log('长对话+工具:', results[1] ? '✅ 通过' : '❌ 失败');
}

main().catch(err => {
  console.error('测试程序异常:', err);
  process.exit(1);
});
