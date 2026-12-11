import OpenAI from "openai";

const services = [
  {
    id: "coding-model",
    name: "GLM-4.7 编程模型",
    baseURL: "https://open.bigmodel.cn/api/coding/paas/v4/",
    model: "glm-4.7",
    apiKey: "1de4bd6fab0548a0889921c3b7512c53.8T9l6mm82nh13jKV"
  },
  {
    id: "coding-model-2",
    name: "MiniMaxi 对话模型",
    baseURL: "https://api.minimaxi.com/v1",
    model: "MiniMax-M2.1",
    apiKey: "sk-cp-IWtbZD25LoAVovhqH-QvHRMvTzQ0tRk9ZWRPy_32P38F9MCZ_x23K-hqiYrmpfD22wrdNWnnebh__u31fP6G_F1hgxpXrc_qNxJGBvVjdhqnzQ8YbuPj7qA",
    groupId: "1999459129545986565"
  }
];

async function testService(service) {
  console.log(`\n========================================`);
  console.log(`测试服务: ${service.name} (${service.id})`);
  console.log(`URL: ${service.baseURL}`);
  console.log(`Model: ${service.model}`);
  console.log(`========================================`);

  const config = {
    apiKey: service.apiKey,
    baseURL: service.baseURL
  };

  // MiniMaxi 需要额外的 default headers
  const defaultHeaders = {};
  if (service.groupId) {
    defaultHeaders["GroupId"] = service.groupId;
  }

  if (Object.keys(defaultHeaders).length > 0) {
    config.defaultHeaders = defaultHeaders;
  }

  const client = new OpenAI(config);

  try {
    console.log(`\n发送测试请求...`);
    console.log(`API Key: ${service.apiKey.substring(0, 20)}...`);
    if (service.groupId) {
      console.log(`Group ID: ${service.groupId}`);
    }

    const startTime = Date.now();
    const response = await client.chat.completions.create({
      model: service.model,
      messages: [
        {
          role: "user",
          content: "你好，请用一句话介绍你自己。"
        }
      ],
      max_tokens: 100,
      temperature: 0.7
    });
    const endTime = Date.now();

    console.log(`\n响应时间: ${endTime - startTime}ms`);
    console.log(`\n✅ 成功!`);
    console.log(`回复: ${response.choices[0].message.content}`);
    console.log(`Usage:`, response.usage);

    return {
      success: true,
      service: service.id,
      responseTime: endTime - startTime,
      usage: response.usage
    };
  } catch (error) {
    console.error(`\n❌ 失败!`);
    console.error(`错误类型: ${error.name}`);
    console.error(`错误消息: ${error.message}`);
    if (error.status) {
      console.error(`HTTP 状态: ${error.status}`);
    }
    if (error.code) {
      console.error(`错误代码: ${error.code}`);
    }
    if (error.error) {
      console.error(`错误详情:`, JSON.stringify(error.error, null, 2));
    }

    return {
      success: false,
      service: service.id,
      error: error.message,
      status: error.status,
      code: error.code
    };
  }
}

async function main() {
  console.log("开始测试 LLM 服务配置...\n");

  const results = [];
  for (const service of services) {
    const result = await testService(service);
    results.push(result);

    // 等待1秒避免速率限制
    await new Promise(resolve => setTimeout(resolve, 1000));
  }

  console.log(`\n\n========================================`);
  console.log(`测试结果汇总`);
  console.log(`========================================`);
  for (const result of results) {
    if (result.success) {
      console.log(`✅ ${result.service}: 成功 (${result.responseTime}ms)`);
      if (result.usage) {
        console.log(`   Tokens: ${result.usage.total_tokens} (prompt: ${result.usage.prompt_tokens}, completion: ${result.usage.completion_tokens})`);
      }
    } else {
      console.log(`❌ ${result.service}: 失败`);
      console.log(`   错误: ${result.error}`);
      if (result.status) {
        console.log(`   状态: ${result.status}`);
      }
      if (result.code) {
        console.log(`   代码: ${result.code}`);
      }
    }
  }

  const successCount = results.filter(r => r.success).length;
  console.log(`\n总计: ${successCount}/${results.length} 个服务可用`);
}

main().catch(console.error);
