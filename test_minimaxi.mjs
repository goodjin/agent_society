#!/usr/bin/env bun
/**
 * MiniMaxi API 测试脚本
 * 测试 minimaxi-coding-model 的请求是否正确
 */

import OpenAI from "openai";

// 从配置文件读取的 MiniMaxi 配置
const MINIMAXI_CONFIG = {
  id: "minimaxi-coding-model",
  name: "MiniMaxi 对话模型",
  baseURL: "https://api.minimaxi.com/v1",
  model: "MiniMax-M2.1",
  apiKey: "sk-cp-IWtbZD25LoAVovhqH-QvHRMvTzQ0tRk9ZWRPy_32P38F9MCZ_x23K-hqiYrmpfD22wrdNWnnebh__u31fP6G_F1hgxpXrc_qNxJGBvVjdhqnzQ8YbuPj7qA",
  groupId: "1999459129545986565",
  maxTokens: 8192
};

/**
 * 创建简单的日志记录器
 */
function createLogger() {
  return {
    debug: async (msg, data) => console.log(`[DEBUG] ${msg}`, data ?? ""),
    info: async (msg, data) => console.log(`[INFO] ${msg}`, data ?? ""),
    warn: async (msg, data) => console.warn(`[WARN] ${msg}`, data ?? ""),
    error: async (msg, data) => console.error(`[ERROR] ${msg}`, data ?? "")
  };
}

/**
 * 测试 MiniMaxi API 请求
 */
async function testMiniMaxi() {
  const logger = createLogger();

  logger.info("开始测试 MiniMaxi API", {
    model: MINIMAXI_CONFIG.model,
    baseURL: MINIMAXI_CONFIG.baseURL,
    groupId: MINIMAXI_CONFIG.groupId
  });

  // 创建 OpenAI 客户端
  const client = new OpenAI({
    apiKey: MINIMAXI_CONFIG.apiKey,
    baseURL: MINIMAXI_CONFIG.baseURL
  });

  // 构建请求 payload（模拟系统中的请求）
  const payload = {
    model: MINIMAXI_CONFIG.model,
    messages: [
      {
        role: "system",
        content: "你是一个编程助手，请简洁地回答问题。"
      },
      {
        role: "user",
        content: "用 JavaScript 写一个计算斐波那契数列第 n 项的函数。"
      }
    ],
    temperature: 0.2,
    max_tokens: MINIMAXI_CONFIG.maxTokens,
    // MiniMaxi API 需要的额外参数
    extra_body: {
      "group_id": MINIMAXI_CONFIG.groupId
    }
  };

  logger.info("发送请求", {
    model: payload.model,
    messages_count: payload.messages.length,
    temperature: payload.temperature,
    max_tokens: payload.max_tokens,
    hasGroupId: !!payload.extra_body?.group_id
  });

  try {
    const startTime = Date.now();
    const response = await client.chat.completions.create(payload);
    const latencyMs = Date.now() - startTime;

    logger.info("请求成功", {
      latency: `${latencyMs}ms`,
      model: response.model,
      id: response.id,
      usage: response.usage,
      finish_reason: response.choices?.[0]?.finish_reason
    });

    const message = response.choices?.[0]?.message;
    if (message) {
      console.log("\n=== AI 回复 ===");
      console.log(message.content);
      console.log("==================\n");
    }

    logger.info("测试完成", {
      success: true,
      has_content: !!message?.content
    });

    return {
      success: true,
      latencyMs,
      usage: response.usage,
      content: message?.content
    };

  } catch (error) {
    const latencyMs = Date.now() - startTime;
    const errorText = error?.message || String(error);

    logger.error("请求失败", {
      latency: `${latencyMs}ms`,
      error_name: error?.name,
      error_message: errorText.substring(0, 200),
      error_status: error?.status,
      error_code: error?.code,
      error_type: error?.type
    });

    // 详细错误分析
    console.log("\n=== 错误详情 ===");
    console.log(`错误类型: ${error?.name || "Unknown"}`);
    console.log(`错误消息: ${errorText}`);
    console.log(`状态码: ${error?.status || "N/A"}`);
    console.log(`错误代码: ${error?.code || "N/A"}`);

    // 检查是否是常见错误
    if (errorText.includes("2013")) {
      console.log("分析: MiniMaxi API 错误 2013 - 可能是参数配置问题");
    } else if (errorText.includes("unauthorized") || errorText.includes("401")) {
      console.log("分析: 认证失败 - 请检查 API Key");
    } else if (errorText.includes("404")) {
      console.log("分析: 资源不存在 - 请检查模型名称或 API 地址");
    } else if (errorText.includes("rate limit") || errorText.includes("429")) {
      console.log("分析: 速率限制 - 请求过于频繁");
    }
    console.log("================\n");

    return {
      success: false,
      error: errorText,
      status: error?.status,
      code: error?.code
    };
  }
}

// 运行测试
console.log("╔════════════════════════════════════════════════════════════╗");
console.log("║           MiniMaxi API 测试脚本                            ║");
console.log("╚════════════════════════════════════════════════════════════╝");
console.log("");

await testMiniMaxi();
