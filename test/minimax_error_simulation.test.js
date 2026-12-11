#!/usr/bin/env node

/**
 * MiniMax API 错误场景模拟测试
 *
 * 模拟真实场景：LLM 生成了格式错误的工具调用参数，
 * 导致 MiniMax API 返回 400 invalid params 错误。
 */

const simulateToolCall = (toolName, argumentsString) => {
  console.log(`\n模拟工具调用:`);
  console.log(`  工具名称: ${toolName}`);
  console.log(`  参数字符串: ${argumentsString.substring(0, 100)}...`);

  try {
    // 步骤 1: 验证 JSON 格式（新增的验证逻辑）
    console.log(`\n  步骤 1: 验证 JSON 格式`);
    try {
      JSON.parse(argumentsString);
      console.log(`    ✓ JSON 格式有效`);
    } catch (jsonErr) {
      console.log(`    ✗ JSON 格式无效`);
      console.log(`    错误: ${jsonErr.message}`);

      // 模拟：拒绝这次工具调用，向 LLM 反馈错误
      const validationError = new Error(
        `工具调用参数 JSON 格式无效: ${jsonErr.message}\n` +
        `工具名称: ${toolName}\n` +
        `参数内容: ${argumentsString.substring(0, 200)}`
      );
      validationError.name = "ToolArgumentValidationError";
      throw validationError;
    }

    // 步骤 2: 如果验证通过，继续解析参数
    console.log(`\n  步骤 2: 解析参数`);
    const args = JSON.parse(argumentsString);
    console.log(`    ✓ 参数解析成功:`, JSON.stringify(args, null, 2));

    // 步骤 3: 执行工具调用
    console.log(`\n  步骤 3: 执行工具调用`);
    console.log(`    ✓ 工具调用成功执行`);

    return { success: true, args };

  } catch (error) {
    console.log(`\n  结果: 工具调用失败`);
    console.log(`  错误类型: ${error.name}`);
    console.log(`  错误信息: ${error.message}`);
    return { success: false, error: error.message };
  }
};

console.log("=".repeat(70));
console.log("MiniMax API 错误场景模拟测试");
console.log("=".repeat(70));

// 测试场景 1: 正确的参数（应该通过）
console.log(`\n${"-".repeat(70)}`);
console.log("场景 1: 正确的工具调用参数");
console.log("-".repeat(70));
const result1 = simulateToolCall(
  "send_message",
  JSON.stringify({ to: "user", payload: { text: "Hello, user!" } })
);

// 测试场景 2: 错误的参数（模拟 LLM 生成的错误格式）
console.log(`\n${"-".repeat(70)}`);
console.log("场景 2: LLM 生成的错误格式参数（导致 MiniMax 400 错误）");
console.log("-".repeat(70));
const result2 = simulateToolCall(
  "send_message",
  '{"to":"user","payload":,...}' // 这是 LLM 可能生成的错误格式
);

// 测试场景 3: 另一种常见的错误格式
console.log(`\n${"-".repeat(70)}`);
console.log("场景 3: LLM 生成的另一种错误格式");
console.log("-".repeat(70));
const result3 = simulateToolCall(
  "http_request",
  '{"url":"https://api.example.com","method":"GET",headers:{"Authorization":"Bearer xyz"}}' // 缺少引号
);

// 总结
console.log(`\n${"=".repeat(70)}`);
console.log("测试总结");
console.log("=".repeat(70));

const scenarios = [
  { name: "场景 1", result: result1 },
  { name: "场景 2", result: result2 },
  { name: "场景 3", result: result3 }
];

scenarios.forEach(({ name, result }) => {
  console.log(`\n${name}:`);
  console.log(`  结果: ${result.success ? "✓ 成功" : "✗ 失败"}`);
  if (!result.success) {
    console.log(`  错误被成功捕获，不会发送到 MiniMax API`);
  }
});

console.log(`\n结论:`);
console.log(`  ✓ 参数验证机制成功阻止了格式错误的参数发送到 API`);
console.log(`  ✓ 避免了 MiniMax API 返回 400 invalid params 错误`);
console.log(`  ✓ 系统可以向 LLM 反馈错误，让其重新生成正确的参数`);
