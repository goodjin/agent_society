// @ts-nocheck
/**
 * 持久化优化功能扩展
 *
 * 为 ConversationManager 提供智能截断和压缩存储功能。
 *
 * 使用方法：
 * ```javascript
 * import { applyPersistOptimization } from './persist_optimization.js';
 * import { ConversationManager } from './conversation_manager.js';
 *
 * const manager = new ConversationManager({
 *   persistConfig: {
 *     maxMessages: 200,
 *     keepSystemPrompt: true,
 *     keepSummaries: true,
 *     compress: false,
 *     compressLevel: 6
 *   }
 * });
 *
 * // 应用持久化优化
 * applyPersistOptimization(manager);
 * ```
 */

import { gzip, gunzip } from 'node:zlib';
import { readFile, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';

/**
 * 应用持久化优化到 ConversationManager 实例
 * @param {ConversationManager} manager - ConversationManager 实例
 */
export function applyPersistOptimization(manager) {
  // 添加持久化配置
  if (!manager.persistConfig) {
    manager.persistConfig = {
      maxMessages: 200,
      keepSystemPrompt: true,
      keepSummaries: true,
      compress: false,
      compressLevel: 6
    };
  }

  // 添加持久化指标
  manager._persistMetrics = {
    totalSaved: 0,
    totalTruncated: 0,
    lastSaveTime: null,
    lastSaveSize: 0
  };

  // 保存原始的 _doSaveConversation 方法
  const originalSave = manager._doSaveConversation.bind(manager);

  // 重写 _doSaveConversation 方法
  manager._doSaveConversation = async function(agentId) {
    try {
      const mkdir = (await import('node:fs/promises')).mkdir;
      await mkdir(manager._conversationsDir, { recursive: true });

      const conv = manager.conversations.get(agentId);
      if (!conv) {
        if (manager._logger) {
          void manager._logger.debug?.("会话不存在，跳过保存", { agentId });
        }
        return { ok: true };
      }

      // 应用持久化优化：智能截断
      const { messages: messagesToSave, truncated } = truncateForPersistence.call(manager, conv);

      const filePath = path.join(manager._conversationsDir, `${agentId}.json`);
      const data = {
        agentId,
        messages: messagesToSave,
        tokenUsage: manager._tokenUsage.get(agentId) ?? null,
        updatedAt: new Date().toISOString(),
        truncated
      };

      // 根据配置选择压缩或普通保存
      if (manager.persistConfig.compress) {
        await saveCompressed.call(manager, filePath, data);
      } else {
        await writeFile(filePath, JSON.stringify(data, null, 2), "utf8");
      }

      // 更新持久化指标
      manager._persistMetrics.totalSaved += messagesToSave.length;
      manager._persistMetrics.totalTruncated += truncated;
      manager._persistMetrics.lastSaveTime = Date.now();
      manager._persistMetrics.lastSaveSize = Buffer.byteLength(JSON.stringify(data), 'utf8');

      if (manager._logger) {
        void manager._logger.info?.("对话历史已持久化", {
          agentId,
          messageCount: conv.length,
          savedCount: messagesToSave.length,
          truncated,
          fileSize: `${(manager._persistMetrics.lastSaveSize / 1024).toFixed(2)} KB`,
          compressed: manager.persistConfig.compress,
          filePath
        });
      }

      return { ok: true };
    } catch (err) {
      if (manager._logger) {
        void manager._logger.error?.("持久化对话历史失败", { agentId, error: err.message });
      }
      return { ok: false, error: err.message };
    }
  };

  // 保存原始的 loadAllConversations 方法
  const originalLoad = manager.loadAllConversations.bind(manager);

  // 重写 loadAllConversations 方法以支持压缩文件
  manager.loadAllConversations = async function() {
    if (!manager._conversationsDir) {
      return { loaded: 0, errors: ["conversationsDir not set"] };
    }

    const errors = [];
    let loaded = 0;

    try {
      const { mkdir, readdir } = await import('node:fs/promises');
      await mkdir(manager._conversationsDir, { recursive: true });
      const files = await readdir(manager._conversationsDir);

      if (manager._logger) {
        void manager._logger.debug?.("开始加载对话历史", {
          conversationsDir: manager._conversationsDir,
          fileCount: files.length
        });
      }

      for (const file of files) {
        // 跳过压缩文件（.json.gz）
        if (file.endsWith(".json.gz")) continue;
        if (!file.endsWith(".json")) continue;

        const agentId = file.slice(0, -5);
        const filePath = path.join(manager._conversationsDir, file);

        try {
          // 尝试读取压缩文件
          let raw;
          const gzipPath = filePath + '.gz';
          if (existsSync(gzipPath)) {
            raw = await readCompressed.call(manager, gzipPath);
          } else {
            raw = await readFile(filePath, "utf8");
          }
          const data = JSON.parse(raw);

          if (Array.isArray(data.messages)) {
            manager.conversations.set(agentId, data.messages);

            if (data.tokenUsage) {
              manager._tokenUsage.set(agentId, data.tokenUsage);
            }

            loaded++;

            if (manager._logger) {
              void manager._logger.debug?.("已加载智能体会话", {
                agentId,
                messageCount: data.messages.length,
                hasTokenUsage: !!data.tokenUsage,
                compressed: existsSync(gzipPath)
              });
            }
          } else {
            errors.push(`${agentId}: invalid format`);
          }
        } catch (err) {
          errors.push(`${agentId}: ${err.message}`);
        }
      }
    } catch (err) {
      errors.push(`readdir: ${err.message}`);
    }

    if (manager._logger) {
      void manager._logger.info?.("加载对话历史完成", { loaded, errors: errors.length });
    }

    return { loaded, errors };
  };

  // 添加获取持久化指标的方法
  manager.getPersistMetrics = function() {
    return { ...this._persistMetrics };
  };

  // 添加重置持久化指标的方法
  manager.resetPersistMetrics = function() {
    this._persistMetrics = {
      totalSaved: 0,
      totalTruncated: 0,
      lastSaveTime: null,
      lastSaveSize: 0
    };
  };
}

/**
 * 智能截断消息用于持久化
 * @param {Array} messages - 原始消息数组
 * @returns {{messages: Array, truncated: number}} 截断后的消息数组和截断数量
 * @private
 */
function truncateForPersistence(messages) {
  const maxMessages = this.persistConfig.maxMessages;
  if (maxMessages === 0 || messages.length <= maxMessages) {
    return { messages, truncated: 0 };
  }

  const result = [];
  const config = this.persistConfig;

  // 1. 保留系统提示词
  if (config.keepSystemPrompt && messages[0]?.role === 'system') {
    result.push(messages[0]);
  }

  // 2. 从后向前遍历，保留最近的消息和摘要
  let summaryCount = 0;

  for (let i = messages.length - 1; i >= (config.keepSystemPrompt && messages[0]?.role === 'system' ? 1 : 0); i--) {
    const msg = messages[i];

    // 优先保留摘要消息
    if (config.keepSummaries && msg.isCompressed) {
      result.unshift(msg);
      summaryCount++;
      continue;
    }

    // 检查是否达到限制
    if (result.length >= maxMessages) {
      break;
    }

    // 保留最近的消息
    result.unshift(msg);
  }

  const truncated = messages.length - result.length;

  if (this._logger && truncated > 0) {
    void this._logger.info?.("持久化消息已截断", {
      originalCount: messages.length,
      savedCount: result.length,
      truncated,
      keepSystemPrompt: config.keepSystemPrompt,
      keepSummaries: config.keepSummaries,
      summaryCount
    });
  }

  return { messages: result, truncated };
}

/**
 * 保存压缩的会话文件
 * @param {string} filePath - 文件路径
 * @param {object} data - 要保存的数据
 * @returns {Promise<void>}
 * @private
 */
async function saveCompressed(filePath, data) {
  const json = JSON.stringify(data);
  const buffer = Buffer.from(json, 'utf8');

  return new Promise((resolve, reject) => {
    gzip(buffer, { level: this.persistConfig.compressLevel }, (err, compressed) => {
      if (err) {
        reject(err);
      } else {
        writeFile(filePath + '.gz', compressed)
          .then(() => resolve())
          .catch(reject);
      }
    });
  });
}

/**
 * 读取压缩的会话文件
 * @param {string} filePath - 压缩文件路径
 * @returns {Promise<string>} 解压后的 JSON 字符串
 * @private
 */
async function readCompressed(filePath) {
  const compressed = await readFile(filePath);
  return new Promise((resolve, reject) => {
    gunzip(compressed, (err, decompressed) => {
      if (err) {
        reject(err);
      } else {
        resolve(decompressed.toString('utf8'));
      }
    });
  });
}
