#!/usr/bin/env node

/**
 * ConversationManager 用户通知机制示例
 *
 * 演示如何使用通知功能来监控边界情况
 */

import { ConversationManager } from '../src/platform/services/conversation/conversation_manager.js';

// 创建一个简单的日志记录器
const logger = {
  debug: console.log,
  info: console.info,
  warn: console.warn,
  error: console.error
};

// 示例 1: 基本配置 - 使用日志通知
function example1_basicConfig() {
  console.log('\n=== 示例 1: 基本配置（日志通知）===\n');

  const manager = new ConversationManager({
    logger,
    conversationsDir: './runtime/conversations',

    // 启用用户通知
    userNotification: {
      enabled: true,
      throttleMs: 60000,  // 1 分钟限流
      methods: ['log']     // 只使用日志通知
    }
  });

  // 模拟上下文超限
  console.log('模拟上下文超限...');
  manager.updateTokenUsage('agent-1', {
    promptTokens: 130000,
    completionTokens: 5000,
    totalTokens: 135000
  });

  // 触发上下文检查（会发送通知）
  manager.getContextStatus('agent-1');
}

// 示例 2: 使用回调通知
function example2_callbackNotification() {
  console.log('\n=== 示例 2: 使用回调通知 ===\n');

  const manager = new ConversationManager({
    logger,
    conversationsDir: './runtime/conversations',

    userNotification: {
      enabled: true,
      throttleMs: 60000,
      methods: ['log', 'callback'],
      callback: (agentId, type, message, data) => {
        console.log('📢 回调通知收到:');
        console.log(`  智能体: ${agentId}`);
        console.log(`  类型: ${type}`);
        console.log(`  消息: ${message}`);
        console.log(`  数据:`, data);

        // 这里可以添加自定义逻辑，例如：
        // - 发送到 WebSocket 客户端
        // - 发送到消息队列
        // - 发送邮件/短信告警
        // - 写入专门的告警日志
      }
    }
  });

  // 模拟压缩失败
  console.log('模拟压缩失败通知...');
  manager._metrics.compression.failedCount = 3;
  manager.notifyUser('agent-2', 'compressionFailed', {
    count: 3,
    error: 'LLM service unavailable'
  });
}

// 示例 3: 自定义通知模板
function example3_customTemplates() {
  console.log('\n=== 示例 3: 自定义通知模板 ===\n');

  const manager = new ConversationManager({
    logger,
    conversationsDir: './runtime/conversations',

    userNotification: {
      enabled: true,
      throttleMs: 60000,
      methods: ['log']
    },

    // 自定义通知模板
    notificationTemplates: {
      contextExceeded: '🚨 严重警告：智能体 {{AGENT_ID}} 上下文已满！\n' +
                       '使用率: {{USAGE_PERCENT}}%\n' +
                       '已用: {{USED_TOKENS}} / {{MAX_TOKENS}} tokens\n' +
                       '请立即处理！',

      contextCritical: '⚠️  警告：智能体 {{AGENT_ID}} 上下文使用率 {{USAGE_PERCENT}}%\n' +
                      '建议: 压缩历史消息',

      compressionFailed: '❌ 压缩失败 {{COUNT}} 次\n错误: {{ERROR}}',
    }
  });

  // 使用自定义模板
  console.log('触发自定义模板通知...');
  manager.notifyUser('agent-3', 'contextCritical', {
    agentId: 'agent-3',
    usagePercent: '92.5',
    usedTokens: 118400,
    maxTokens: 128000
  });
}

// 示例 4: 通知去重和限流
function example4_throttling() {
  console.log('\n=== 示例 4: 通知去重和限流 ===\n');

  const manager = new ConversationManager({
    logger,
    conversationsDir: './runtime/conversations',

    userNotification: {
      enabled: true,
      throttleMs: 10000,  // 10 秒限流（仅用于演示）
      methods: ['log', 'callback'],
      callback: (agentId, type, message) => {
        console.log(`✅ 通知已发送: [${agentId}] ${type}`);
      }
    }
  });

  console.log('第一次通知 - 应该发送');
  let result = manager.notifyUser('agent-4', 'contextCritical', { usagePercent: 85 });
  console.log(`结果: sent=${result.sent}, reason=${result.reason || 'none'}\n`);

  console.log('第二次通知（立即） - 应该被限流');
  result = manager.notifyUser('agent-4', 'contextCritical', { usagePercent: 87 });
  console.log(`结果: sent=${result.sent}, reason=${result.reason}, count=${result.count}\n`);

  console.log('等待 11 秒...');
  setTimeout(() => {
    console.log('\n第三次通知（11 秒后） - 应该发送');
    result = manager.notifyUser('agent-4', 'contextCritical', { usagePercent: 90 });
    console.log(`结果: sent=${result.sent}, reason=${result.reason || 'none'}\n`);

    console.log('通知历史:');
    const history = manager.getNotificationHistory('agent-4');
    console.log(JSON.stringify(history, null, 2));
  }, 11000);
}

// 示例 5: 查询和管理通知历史
function example5_notificationHistory() {
  console.log('\n=== 示例 5: 查询和管理通知历史 ===\n');

  const manager = new ConversationManager({
    logger,
    conversationsDir: './runtime/conversations',

    userNotification: {
      enabled: true,
      throttleMs: 1000,  // 1 秒限流
      methods: ['log']
    }
  });

  // 生成多个通知
  manager.notifyUser('agent-5', 'contextCritical', { usagePercent: 85 });
  manager.notifyUser('agent-6', 'compressionFailed', { count: 2 });
  manager.notifyUser('agent-5', 'systemPromptMissing', {});
  manager.notifyUser('agent-7', 'persistError', { count: 3 });

  console.log('所有通知历史:');
  const allHistory = manager.getNotificationHistory();
  console.log(JSON.stringify(allHistory, null, 2));

  console.log('\nagent-5 的通知历史:');
  const agent5History = manager.getNotificationHistory('agent-5');
  console.log(JSON.stringify(agent5History, null, 2));

  console.log('\n清除 agent-5 的通知历史...');
  manager.clearNotificationHistory('agent-5');

  console.log('清除后的所有通知历史:');
  console.log(JSON.stringify(manager.getNotificationHistory(), null, 2));
}

// 示例 6: 运行时动态配置
function example6_runtimeConfig() {
  console.log('\n=== 示例 6: 运行时动态配置 ===\n');

  const manager = new ConversationManager({
    logger,
    conversationsDir: './runtime/conversations',

    userNotification: {
      enabled: false,  // 初始禁用
      methods: ['log']
    }
  });

  console.log('初始状态: 通知已禁用');
  let result = manager.notifyUser('agent-8', 'contextCritical', { usagePercent: 85 });
  console.log(`发送结果: sent=${result.sent}, reason=${result.reason}\n`);

  console.log('启用通知...');
  manager.setUserNotificationConfig({ enabled: true });

  result = manager.notifyUser('agent-8', 'contextCritical', { usagePercent: 85 });
  console.log(`发送结果: sent=${result.sent}\n`);

  console.log('修改模板...');
  manager.setNotificationTemplates({
    contextCritical: '⚡ 自定义模板: {{USAGE_PERCENT}}% 使用率'
  });

  result = manager.notifyUser('agent-8', 'contextCritical', { usagePercent: 90 });
  console.log('应使用新模板发送通知\n');
}

// 示例 7: 完整的集成示例
function example7_fullIntegration() {
  console.log('\n=== 示例 7: 完整集成示例 ===\n');

  // 模拟 WebSocket 服务器
  const mockWebSocketServer = {
    sendToUser: (notification) => {
      console.log('📡 发送到 WebSocket 客户端:');
      console.log(JSON.stringify(notification, null, 2));
    }
  };

  const manager = new ConversationManager({
    logger,
    conversationsDir: './runtime/conversations',

    userNotification: {
      enabled: true,
      throttleMs: 60000,
      methods: ['log', 'callback'],
      callback: (agentId, type, message, data) => {
        // 发送到前端
        mockWebSocketServer.sendToUser({
          type: 'agent_notification',
          agentId,
          notificationType: type,
          message,
          data,
          timestamp: new Date().toISOString()
        });

        // 可以根据类型进行不同的处理
        switch (type) {
          case 'contextExceeded':
            console.log('🚨 需要立即处理！');
            break;
          case 'contextCritical':
            console.log('⚠️  建议处理');
            break;
          case 'compressionFailed':
            console.log('🔧 需要人工介入');
            break;
          default:
            console.log('ℹ️  信息提示');
        }
      }
    },

    notificationTemplates: {
      contextExceeded: '🚨 严重警告：上下文已满！使用率 {{USAGE_PERCENT}}%',
      contextCritical: '⚠️  警告：上下文使用率 {{USAGE_PERCENT}}%',
      compressionFailed: '❌ 压缩失败 {{COUNT}} 次: {{ERROR}}',
      systemPromptMissing: '🔧 系统提示词丢失，已自动修复',
      persistError: '💾 持久化失败 {{COUNT}} 次: {{ERROR}}'
    }
  });

  // 模拟各种边界情况
  console.log('模拟上下文超限...');
  manager.updateTokenUsage('agent-9', {
    promptTokens: 130000,
    completionTokens: 5000,
    totalTokens: 135000
  });
  manager.getContextStatus('agent-9');

  console.log('\n等待 2 秒...\n');
  setTimeout(() => {
    console.log('模拟压缩失败...');
    manager._metrics.compression.failedCount = 3;
    manager.notifyUser('agent-9', 'compressionFailed', {
      count: 3,
      error: 'LLM API rate limit exceeded'
    });

    console.log('\n通知历史:');
    const history = manager.getNotificationHistory('agent-9');
    console.log(JSON.stringify(history, null, 2));
  }, 2000);
}

// 主函数
async function main() {
  console.log('📚 ConversationManager 用户通知机制示例\n');
  console.log('=' .repeat(60));

  try {
    // 运行各个示例
    example1_basicConfig();

    await sleep(1000);
    example2_callbackNotification();

    await sleep(1000);
    example3_customTemplates();

    await sleep(1000);
    example4_throttling();

    await sleep(1000);
    example5_notificationHistory();

    await sleep(1000);
    example6_runtimeConfig();

    await sleep(1000);
    example7_fullIntegration();

  } catch (error) {
    console.error('错误:', error);
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

// 运行示例
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export {
  example1_basicConfig,
  example2_callbackNotification,
  example3_customTemplates,
  example4_throttling,
  example5_notificationHistory,
  example6_runtimeConfig,
  example7_fullIntegration
};
