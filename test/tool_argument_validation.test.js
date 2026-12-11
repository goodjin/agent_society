#!/usr/bin/env node

/**
 * 工具调用参数验证测试
 *
 * 测试场景：
 * 1. 有效的 JSON 参数 - 应该通过验证
 * 2. 无效的 JSON 参数（如 payload:,...）- 应该被拒绝
 */

const testCases = [
  {
    name: "有效的 JSON 参数",
    arguments: '{"to":"user","payload":{"text":"Hello"}}',
    shouldPass: true
  },
  {
    name: "无效的 JSON 参数 - payload 缺少值",
    arguments: '{"to":"user","payload":,...}',
    shouldPass: false
  },
  {
    name: "无效的 JSON 参数 - 缺少引号",
    arguments: '{to:user,payload:{text:Hello}}',
    shouldPass: false
  },
  {
    name: "无效的 JSON 参数 - 尾随逗号",
    arguments: '{"to":"user","payload":{"text":"Hello",}}',
    shouldPass: false
  },
  {
    name: "空参数",
    arguments: '{}',
    shouldPass: true
  }
];

console.log("工具调用参数验证测试\n");
console.log("=".repeat(60));

let passedTests = 0;
let failedTests = 0;

for (const testCase of testCases) {
  console.log(`\n测试: ${testCase.name}`);
  console.log(`参数: ${testCase.arguments.substring(0, 100)}${testCase.arguments.length > 100 ? "..." : ""}`);

  try {
    // 尝试解析 JSON
    JSON.parse(testCase.arguments);

    if (testCase.shouldPass) {
      console.log("✓ 通过 - 参数验证成功（符合预期）");
      passedTests++;
    } else {
      console.log("✗ 失败 - 参数验证失败但应该通过（不符合预期）");
      failedTests++;
    }
  } catch (error) {
    if (!testCase.shouldPass) {
      console.log(`✓ 通过 - 参数验证失败（符合预期）`);
      console.log(`  错误: ${error.message}`);
      passedTests++;
    } else {
      console.log(`✗ 失败 - 参数验证成功但应该失败（不符合预期）`);
      console.log(`  错误: ${error.message}`);
      failedTests++;
    }
  }
}

console.log("\n" + "=".repeat(60));
console.log(`\n测试结果: ${passedTests} 通过, ${failedTests} 失败`);
console.log(`总计: ${testCases.length} 个测试`);

if (failedTests === 0) {
  console.log("\n✓ 所有测试通过！");
  process.exit(0);
} else {
  console.log("\n✗ 部分测试失败！");
  process.exit(1);
}
