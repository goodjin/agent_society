/**
 * Token 估算优化使用示例
 *
 * 这个示例展示了如何使用 ConversationManager 的 token 估算优化功能。
 * 优化后，系统会优先使用消息中持久化的准确 token 统计信息，
 * 只在缺失时才进行估算，从而提高性能和准确性。
 */

import { ConversationManager } from "../src/platform/services/conversation/conversation_manager.js";

// 创建 ConversationManager 实例
const manager = new ConversationManager({
  maxContextMessages: 50,
  contextLimit: {
    maxTokens: 128000,
    warningThreshold: 0.7,
    criticalThreshold: 0.9,
    hardLimitThreshold: 0.95
  },

  // 配置 token 估算优化
  loadConfig: {
    maxMessages: 100,
    tokenThreshold: 0.5,
    keepSystemPrompt: true,
    safetyMargin: 0.9,

    // === 新增配置项 ===

    // 优先使用持久化的 token 统计（默认: true）
    // 如果设置为 true，当消息有 promptTokens 字段时，直接使用该值，
    // 避免重复估算，提高性能和准确性
    preferPersistedTokens: true,

    // 是否输出估算统计信息（默认: false）
    // 如果设置为 true，会在日志中输出统计信息，包括：
    // - 有持久化统计的消息数量
    // - 需要估算的消息数量
    // - 持久化比例
    logEstimationStats: true
  }
});

// 设置日志记录器
manager.setLogger({
  info: console.log,
  warn: console.warn,
  debug: console.log,
  error: console.error
});

// === 示例 1: 消息的数据结构 ===

// 消息在通过 LLM 处理后，会自动添加 promptTokens 字段
const messageWithTokens = {
  role: 'user',
  content: '请帮我分析这个问题',
  promptTokens: 15,  // LLM 返回的准确 token 数量
  timestamp: new Date().toISOString()
};

// === 示例 2: 工作流程 ===

async function exampleWorkflow() {
  // 1. 模拟加载历史消息
  const historicalMessages = [
    {
      role: 'system',
      content: '你是一个有用的AI助手。',
      promptTokens: 12  // 有持久化统计
    },
    {
      role: 'user',
      content: '你好',
      promptTokens: 3   // 有持久化统计
    },
    {
      role: 'assistant',
      content: '你好！有什么我可以帮助你的吗？',
      // 没有 promptTokens，会进行估算
    },
    {
      role: 'user',
      content: '请介绍一下你的功能。',
      promptTokens: 10  // 有持久化统计
    }
  ];

  // 2. 使用 _smartTruncateMessages 智能加载
  // 系统会自动：
  // - 优先使用 promptTokens 字段（如果存在）
  // - 对缺失的字段进行估算
  // - 记录统计信息（如果启用了 logEstimationStats）
  const loadedMessages = manager._smartTruncateMessages(historicalMessages, 100);

  console.log('加载消息数:', loadedMessages.length);
  console.log('原始消息数:', historicalMessages.length);

  // 3. 统计信息会在日志中输出：
  // tokenStats: {
  //   totalProcessed: 4,
  //   withPersistedTokens: 3,
  //   estimated: 1,
  //   persistedRatio: '75.0%'
  // }
}

// === 示例 3: 性能对比 ===

function performanceComparison() {
  // 创建测试数据
  const messages = [];
  for (let i = 0; i < 1000; i++) {
    messages.push({
      role: 'user',
      content: `这是一条测试消息 ${i}`,
      promptTokens: 20  // 模拟有持久化统计
    });
  }

  // 使用持久化统计（优化后）
  const managerOptimized = new ConversationManager({
    loadConfig: { preferPersistedTokens: true }
  });

  const start1 = performance.now();
  messages.forEach(msg => managerOptimized._getMessageTokens(msg));
  const time1 = performance.now() - start1;

  console.log(`优化后（使用持久化统计）: ${time1.toFixed(2)}ms`);

  // 强制估算（未优化）
  const managerUnoptimized = new ConversationManager({
    loadConfig: { preferPersistedTokens: false }
  });

  const start2 = performance.now();
  messages.forEach(msg => {
    const tempMsg = { ...msg };
    delete tempMsg.promptTokens;
    managerUnoptimized._getMessageTokens(tempMsg);
  });
  const time2 = performance.now() - start2;

  console.log(`未优化（强制估算）: ${time2.toFixed(2)}ms`);
  console.log(`性能提升: ${((time2 - time1) / time2 * 100).toFixed(1)}%`);
}

// === 示例 4: 调试模式 ===

// 如果需要调试或监控 token 估算情况，可以启用日志统计
const debugManager = new ConversationManager({
  loadConfig: {
    preferPersistedTokens: true,
    logEstimationStats: true  // 启用详细统计日志
  }
});

// 运行示例
console.log('=== 示例 1: 智能加载工作流程 ===');
exampleWorkflow().then(() => {
  console.log('\n=== 示例 2: 性能对比 ===');
  performanceComparison();
});
