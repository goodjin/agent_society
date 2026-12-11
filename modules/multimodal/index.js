/**
 * 多模态工具模块
 *
 * 提供图像生成、图像理解、视频生成、视频理解等能力
 *
 * 支持的服务商：
 * - BigModel (智谱AI)
 * - MiniMaxi
 */

// 模块元信息
export const name = "multimodal";
export const version = "2.0.0";
export const description = "多模态工具模块，提供图像、视频生成和理解能力";
export const toolGroupId = "multimodal";
export const toolGroupDescription = "多模态工具组 - 用于图像生成、图像理解、视频生成、视频理解";

import * as imageTools from './image_tools.js';
import * as videoTools from './video_tools.js';
import * as ttsTools from './tts_tools.js';

/**
 * 模块初始化
 * @param {object} runtime - Runtime 实例
 * @param {object} config - 模块配置
 * @returns {Promise<void>}
 */
export async function init(runtime, config) {
  // 不需要重新初始化 multimodalServiceRegistry
  // Runtime 已经在 init() 方法中正确初始化了该实例
  // 直接使用 runtime.multimodalServiceRegistry 即可
  // Runtime 会负责打印服务统计信息
}

/**
 * 获取工具定义
 * @returns {Array} OpenAI tools schema 格式的工具定义数组
 */
export function getToolDefinitions() {
  return [
    ...imageTools.getToolDefinitions(),
    ...videoTools.getToolDefinitions(),
    ...ttsTools.getToolDefinitions()
  ];
}

/**
 * 检查工具是否可用（根据服务配置）
 * @param {object} runtime - Runtime 实例
 * @param {string} toolName - 工具名称
 * @returns {boolean}
 */
export function isToolAvailable(runtime, toolName) {
  const multimodalRegistry = runtime.multimodalServiceRegistry;

  console.log('[multimodal/isToolAvailable] 检查工具可用性', {
    toolName,
    hasRegistry: !!multimodalRegistry,
    isLoaded: multimodalRegistry?._loaded
  });

  if (!multimodalRegistry || !multimodalRegistry._loaded) {
    console.log('[multimodal/isToolAvailable] 服务注册表未初始化');
    return false;
  }

  // 根据工具名检查对应能力是否有可用服务
  const capabilityMap = {
    'generate_image': 'text_to_image',
    'image_to_image': 'image_to_image',
    'understand_image': 'image_understanding',
    'generate_video': 'text_to_video',
    'image_to_video': 'image_to_video',
    'understand_video': 'video_understanding',
    'text_to_speech': 'text_to_speech'
  };

  const capability = capabilityMap[toolName];
  if (!capability) {
    console.log('[multimodal/isToolAvailable] 未知工具', { toolName });
    return false;
  }

  const hasAvailable = multimodalRegistry.hasAvailableService(capability);
  const stats = multimodalRegistry.getStats();
  const capabilityStats = stats.byCapability[capability];

  console.log('[multimodal/isToolAvailable] 服务可用性检查结果', {
    toolName,
    capability,
    hasAvailable,
    capabilityStats,
    allStats: stats.byCapability
  });

  return hasAvailable;
}

/**
 * 检查是否有指定的工具
 * @param {string} toolName - 工具名称
 * @returns {boolean}
 */
export function hasToolName(toolName) {
  const allTools = [
    ...imageTools.getToolDefinitions(),
    ...videoTools.getToolDefinitions(),
    ...ttsTools.getToolDefinitions()
  ];

  return allTools.some(tool => tool.function?.name === toolName);
}

/**
 * 执行工具调用
 * @param {object} ctx - 智能体上下文
 * @param {string} toolName - 工具名称
 * @param {object} args - 工具参数
 * @param {object} runtime - Runtime 实例
 * @returns {Promise<any>} 执行结果
 */
export async function executeToolCall(ctx, toolName, args, runtime) {
  // 调试信息
  console.log('[multimodal/index] executeToolCall 被调用', {
    toolName,
    argsKeys: Object.keys(args ?? {}),
    runtimeType: typeof runtime,
    runtimeExists: !!runtime,
    runtimeHasRegistry: !!(runtime?.multimodalServiceRegistry)
  });

  try {
    // 图像相关工具
    if (['generate_image', 'image_to_image', 'understand_image'].includes(toolName)) {
      return await imageTools.executeToolCall(toolName, args, runtime);
    }

    // 视频相关工具
    if (['generate_video', 'image_to_video', 'understand_video'].includes(toolName)) {
      return await videoTools.executeToolCall(toolName, args, runtime);
    }

    // 语音合成工具
    if (toolName === 'text_to_speech') {
      return await ttsTools.executeToolCall(toolName, args, runtime);
    }

    return {
      error: 'unknown_tool',
      toolName,
      message: `未知的工具: ${toolName}`
    };
  } catch (error) {
    return {
      error: 'tool_execution_failed',
      toolName,
      message: error.message
    };
  }
}

/**
 * 模块清理
 * @returns {Promise<void>}
 */
export async function cleanup() {
  // 清理资源
}

/**
 * 模块关闭
 * @returns {Promise<void>}
 */
export async function shutdown() {
  // 关闭资源
}
