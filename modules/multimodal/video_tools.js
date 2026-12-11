/**
 * 视频生成和理解工具
 *
 * 支持:
 * - 文生视频 (Text to Video)
 * - 图生视频 (Image to Video)
 * - 视频解读 (Video Understanding)
 */

import {
  bigmodelTextToVideo,
  bigmodelImageToVideo,
} from '../../src/platform/services/multimodal/providers/bigmodel.js';
import {
  minimaxiTextToVideo,
  minimaxiImageToVideo,
  minimaxiVideoUnderstanding,
} from '../../src/platform/services/multimodal/providers/minimaxi.js';
import { createNoopModuleLogger } from '../../src/platform/utils/logger/logger.js';
import { globalConcurrencyController } from '../../src/platform/services/multimodal/concurrency_controller.js';
import { saveGeneratedVideoArtifact, minimaxiWaitAndDownloadVideo } from './media_to_artifact.js';

const log = createNoopModuleLogger();

/**
 * 获取工具定义
 */
export function getToolDefinitions() {
  return [
    {
      type: 'function',
      function: {
        name: 'generate_video',
        description: '使用文生视频模型生成视频。支持多种场景和风格的视频生成。',
        parameters: {
          type: 'object',
          properties: {
            prompt: {
              type: 'string',
              description:
                '视频描述文本,详细描述你想要生成的视频内容、场景、动作等。建议使用中文描述。例如:"一只柯基犬在草地上奔跑,阳光明媚,慢动作"',
            },
            serviceId: {
              type: 'string',
              description:
                '指定使用的服务 ID（可选）。如果不指定,自动选择第一个可用服务。可用服务包括 bigmodel-cogvideox-3、minimaxi-txt2vid-v1 等',
            },
            duration: {
              type: 'number',
              description: '视频时长（秒）,默认 5 秒。不同模型支持不同的时长范围',
              minimum: 1,
              maximum: 10,
            },
          },
          required: ['prompt'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'image_to_video',
        description: '使用图生视频模型基于图片生成视频。可以让静态图片动起来。',
        parameters: {
          type: 'object',
          properties: {
            image: {
              type: 'string',
              description: '输入图片的 URL 或 base64 编码',
            },
            prompt: {
              type: 'string',
              description: '描述如何让图片动起来,例如:"让云朵飘动"、"让水波荡漾"、"让人物挥手"',
            },
            serviceId: {
              type: 'string',
              description: '指定使用的服务 ID（可选）。如果不指定,自动选择第一个可用服务。',
            },
            duration: {
              type: 'number',
              description: '视频时长（秒）,默认 5 秒',
              minimum: 1,
              maximum: 10,
            },
          },
          required: ['image'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'understand_video',
        description: '使用视频理解模型解读视频内容。支持视频描述、场景识别、动作识别等。',
        parameters: {
          type: 'object',
          properties: {
            video: {
              type: 'string',
              description: '要解读的视频 URL',
            },
            question: {
              type: 'string',
              description:
                '针对视频的问题（可选）。如果不提供,默认返回视频的整体描述。例如:"视频中有几个人？"、"他们在做什么？"、"视频的场景是什么？"',
            },
            serviceId: {
              type: 'string',
              description:
                '指定使用的服务 ID（可选）。如果不指定,自动选择第一个可用服务。目前仅 MiniMaxi 支持视频解读。',
            },
          },
          required: ['video'],
        },
      },
    },
  ];
}

/**
 * 执行工具调用
 */
export async function executeToolCall(toolName, args, runtime) {
  try {
    // 获取多模态服务注册表
    const multimodalRegistry = runtime.multimodalServiceRegistry;

    if (!multimodalRegistry) {
      return {
        error: 'multimodal_service_not_available',
        message: '多模态服务未初始化,请检查配置',
      };
    }

    if (toolName === 'generate_video') {
      return await _executeGenerateVideo(args, runtime, multimodalRegistry);
    } else if (toolName === 'image_to_video') {
      return await _executeImageToVideo(args, runtime, multimodalRegistry);
    } else if (toolName === 'understand_video') {
      return await _executeUnderstandVideo(args, runtime, multimodalRegistry);
    }

    return { error: 'unknown_tool', toolName };
  } catch (error) {
    log?.error?.('视频工具执行失败', { toolName, error: error.message });
    return {
      error: 'tool_execution_failed',
      toolName,
      message: error.message,
    };
  }
}

/**
 * 执行文生视频
 */
async function _executeGenerateVideo(args, runtime, registry) {
  const { prompt, serviceId, duration = 5 } = args;

  // 选择服务
  let service;
  if (serviceId) {
    service = registry.getService(serviceId);
    if (!service) {
      return {
        error: 'service_not_found',
        message: `指定的服务 ${serviceId} 不存在或未配置`,
      };
    }
  } else {
    service = registry.selectServiceByWeight('text_to_video');
    if (!service) {
      return {
        error: 'no_available_service',
        message: '没有可用的文生视频服务,请检查 API Key 配置和权重设置',
      };
    }
  }

  void log?.info?.('执行文生视频', { service: service.id, prompt: prompt.substring(0, 50) });

  // 使用并发控制器执行任务
  const result = await globalConcurrencyController.execute(service.id, async () => {
    // 根据提供商调用对应方法
    if (service.provider === 'bigmodel') {
      return await bigmodelTextToVideo({
        prompt,
        duration,
        model: service.model,
        apiKey: service.apiKey,
      });
    } else if (service.provider === 'minimaxi') {
      return await minimaxiTextToVideo({
        prompt,
        duration,
        model: service.model,
        apiKey: service.apiKey,
        groupId: service.groupId,
        baseURL: service.baseURL,
      });
    } else {
      return {
        error: 'unsupported_provider',
        message: `不支持的提供商: ${service.provider}`,
      };
    }
  });

  // MiniMax 异步：轮询完成后下载为工件
  if (result.taskId && service.provider === 'minimaxi') {
    void log?.info?.('文生视频：等待任务完成并下载', { taskId: result.taskId });
    try {
      const got = await minimaxiWaitAndDownloadVideo(service, result.taskId);
      const ct = (got.contentType || '').toLowerCase();
      const type = ct.includes('webm') ? 'video/webm' : 'video/mp4';
      const ext = type === 'video/webm' ? '.webm' : '.mp4';
      const artifactId = await runtime.artifacts.putArtifact({
        type,
        content: got.buffer,
        name: `generated-${Date.now()}${ext}`,
        meta: {
          service: service.id,
          provider: service.provider,
          prompt,
          taskId: result.taskId,
          fileId: got.fileId,
          url: got.downloadUrl,
        },
      });
      return {
        success: true,
        artifactId,
        artifactRef: `artifact:${artifactId}`,
        taskId: result.taskId,
        videoUrl: got.downloadUrl,
        service: service.id,
        message: '视频已生成并下载为本地工件',
      };
    } catch (e) {
      void log?.error?.('文生视频下载失败', { taskId: result.taskId, error: e.message });
      return {
        success: false,
        error: 'video_artifact_failed',
        message: e.message,
        taskId: result.taskId,
        service: service.id,
      };
    }
  }

  if (result.taskId) {
    return {
      success: true,
      taskId: result.taskId,
      status: result.status,
      message: result.message,
      service: service.id,
    };
  }

  if (result.success && result.videoUrl) {
    const { artifactId } = await saveGeneratedVideoArtifact(runtime, result.videoUrl, {
      namePrefix: 'generated',
      meta: {
        service: service.id,
        provider: service.provider,
        prompt,
      },
    });
    return {
      success: true,
      artifactId,
      artifactRef: `artifact:${artifactId}`,
      videoUrl: result.videoUrl,
      service: service.id,
      message: '已下载并保存为本地工件',
    };
  }

  return result;
}

/**
 * 执行图生视频
 */
async function _executeImageToVideo(args, runtime, registry) {
  const { image, prompt = '', serviceId, duration = 5 } = args;

  // 选择服务
  let service;
  if (serviceId) {
    service = registry.getService(serviceId);
  } else {
    service = registry.selectServiceByWeight('image_to_video');
  }

  if (!service) {
    return {
      error: 'no_available_service',
      message:
        '没有可用的图生视频服务,请检查 API Key 配置和权重设置。',
    };
  }

  void log?.info?.('执行图生视频', { service: service.id, prompt: prompt.substring(0, 50) });

  // 使用并发控制器执行任务
  const result = await globalConcurrencyController.execute(service.id, async () => {
    if (service.provider === 'bigmodel') {
      return await bigmodelImageToVideo({
        image,
        prompt,
        duration,
        model: service.model,
        apiKey: service.apiKey,
      });
    }
    if (service.provider === 'minimaxi') {
      return await minimaxiImageToVideo({
        image,
        prompt,
        duration,
        model: service.model,
        apiKey: service.apiKey,
        groupId: service.groupId,
        baseURL: service.baseURL,
      });
    }
    return {
      error: 'unsupported_provider',
      message: `不支持的提供商: ${service.provider}`,
    };
  });

  if (result.taskId && service.provider === 'minimaxi') {
    void log?.info?.('图生视频：等待任务完成并下载', { taskId: result.taskId });
    try {
      const got = await minimaxiWaitAndDownloadVideo(service, result.taskId);
      const ct = (got.contentType || '').toLowerCase();
      const type = ct.includes('webm') ? 'video/webm' : 'video/mp4';
      const ext = type === 'video/webm' ? '.webm' : '.mp4';
      const artifactId = await runtime.artifacts.putArtifact({
        type,
        content: got.buffer,
        name: `img2vid-${Date.now()}${ext}`,
        meta: {
          service: service.id,
          provider: service.provider,
          prompt,
          taskId: result.taskId,
          fileId: got.fileId,
          url: got.downloadUrl,
        },
      });
      return {
        success: true,
        artifactId,
        artifactRef: `artifact:${artifactId}`,
        taskId: result.taskId,
        videoUrl: got.downloadUrl,
        service: service.id,
        message: '视频已生成并下载为本地工件',
      };
    } catch (e) {
      void log?.error?.('图生视频下载失败', { taskId: result.taskId, error: e.message });
      return {
        success: false,
        error: 'video_artifact_failed',
        message: e.message,
        taskId: result.taskId,
        service: service.id,
      };
    }
  }

  if (result.success && result.videoUrl) {
    const { artifactId } = await saveGeneratedVideoArtifact(runtime, result.videoUrl, {
      namePrefix: 'img2vid',
      meta: {
        service: service.id,
        provider: service.provider,
        prompt,
      },
    });
    return {
      success: true,
      artifactId,
      artifactRef: `artifact:${artifactId}`,
      videoUrl: result.videoUrl,
      service: service.id,
      message: '已下载并保存为本地工件',
    };
  }

  return result;
}

/**
 * 执行视频解读
 */
async function _executeUnderstandVideo(args, runtime, registry) {
  const { video, question = '请描述这个视频的内容', serviceId } = args;

  // 选择服务（目前只有 MiniMaxi 支持视频解读）
  let service;
  if (serviceId) {
    service = registry.getService(serviceId);
  } else {
    service = registry.selectServiceByWeight('video_understanding');
  }

  if (!service) {
    return {
      error: 'no_available_service',
      message: '没有可用的视频解读服务,请检查 API Key 配置和权重设置。目前仅 MiniMaxi 支持此功能。',
    };
  }

  if (service.provider !== 'minimaxi') {
    return {
      error: 'unsupported_provider',
      message: '视频解读功能目前仅支持 MiniMaxi',
    };
  }

  void log?.info?.('执行视频解读', { service: service.id, question });

  // 使用并发控制器执行任务
  const result = await globalConcurrencyController.execute(service.id, async () => {
    return await minimaxiVideoUnderstanding({
      video,
      question,
      model: service.model,
      apiKey: service.apiKey,
      groupId: service.groupId,
      baseURL: service.baseURL,
    });
  });

  return result;
}
