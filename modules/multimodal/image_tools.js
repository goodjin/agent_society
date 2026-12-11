/**
 * 图像生成和理解工具
 *
 * 支持:
 * - 文生图 (Text to Image)
 * - 图生图 (Image to Image)
 * - 图片解读 (Image Understanding)
 */

import {
  bigmodelTextToImage,
  bigmodelImageToImage,
  bigmodelImageUnderstanding,
} from '../../src/platform/services/multimodal/providers/bigmodel.js';
import {
  minimaxiTextToImage,
  minimaxiImageToImage,
  minimaxiImageUnderstanding,
} from '../../src/platform/services/multimodal/providers/minimaxi.js';
import { createNoopModuleLogger } from '../../src/platform/utils/logger/logger.js';
import { globalConcurrencyController } from '../../src/platform/services/multimodal/concurrency_controller.js';
import { saveGeneratedImageArtifact } from './media_to_artifact.js';

const log = createNoopModuleLogger();

/**
 * 获取工具定义
 */
export function getToolDefinitions() {
  return [
    {
      type: 'function',
      function: {
        name: 'generate_image',
        description:
          '使用文生图模型生成图片。支持多种风格,包括写实、动漫、油画等。可以生成风景、人物、建筑、抽象艺术等各种类型的图像。',
        parameters: {
          type: 'object',
          properties: {
            prompt: {
              type: 'string',
              description:
                '图像描述文本,详细描述你想要生成的图像内容、风格、构图等。建议使用中文描述以获得更好效果。例如:"一只可爱的橘猫坐在窗台上,阳光透过窗户洒在它身上,温馨的家庭氛围,写实风格"',
            },
            serviceId: {
              type: 'string',
              description:
                '指定使用的服务 ID（可选）。如果不指定,自动选择第一个可用服务。可用服务包括 bigmodel-cogview-4、bigmodel-glm-image、minimaxi-txt2img-v1 等',
            },
            size: {
              type: 'string',
              description: '图片尺寸,如 "1024x1024"、"1536x1024"、"1024x1536"。默认为 "1024x1024"',
            },
            style: {
              type: 'string',
              description:
                '图片风格提示,例如:写实、动漫、油画、水彩、素描等(可选,可以包含在 prompt 中)',
            },
          },
          required: ['prompt'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'image_to_image',
        description:
          '使用图生图模型基于参考图片生成新图像。可用于风格转换、图像编辑、色彩调整等。需要先提供参考图片的 URL 或 base64。',
        parameters: {
          type: 'object',
          properties: {
            image: {
              type: 'string',
              description: '输入图片的 URL 或 base64 编码',
            },
            prompt: {
              type: 'string',
              description:
                '描述如何修改或重新生成图像,例如:"转换为动漫风格"、"将背景改为海滩"、"调整色调为暖色调"',
            },
            serviceId: {
              type: 'string',
              description: '指定使用的服务 ID（可选）。如果不指定,自动选择第一个可用服务。',
            },
            strength: {
              type: 'number',
              description: '修改强度,0.0-1.0 之间。值越大修改越明显,默认 0.7',
              minimum: 0,
              maximum: 1,
            },
          },
          required: ['image', 'prompt'],
        },
      },
    },
    {
      type: 'function',
      function: {
        name: 'understand_image',
        description:
          '使用视觉理解模型解读图片内容。支持图片描述、视觉问答、OCR 文字识别、物体检测等。',
        parameters: {
          type: 'object',
          properties: {
            image: {
              type: 'string',
              description: '要解读的图片 URL 或 base64 编码',
            },
            question: {
              type: 'string',
              description:
                '针对图片的问题（可选）。如果不提供,默认返回图片的整体描述。例如:"图片中有几个人？"、"这是什么颜色的车？"、"图片中的文字内容是什么？"',
            },
            serviceId: {
              type: 'string',
              description: '指定使用的服务 ID（可选）。如果不指定,自动选择第一个可用服务。',
            },
          },
          required: ['image'],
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

    if (toolName === 'generate_image') {
      return await _executeGenerateImage(args, runtime, multimodalRegistry);
    } else if (toolName === 'image_to_image') {
      return await _executeImageToImage(args, runtime, multimodalRegistry);
    } else if (toolName === 'understand_image') {
      return await _executeUnderstandImage(args, runtime, multimodalRegistry);
    }

    return { error: 'unknown_tool', toolName };
  } catch (error) {
    log?.error?.('图像工具执行失败', { toolName, error: error.message });
    return {
      error: 'tool_execution_failed',
      toolName,
      message: error.message,
    };
  }
}

/**
 * 执行文生图
 */
async function _executeGenerateImage(args, runtime, registry) {
  const { prompt, serviceId, size = '1024x1024' } = args;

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
    service = registry.selectServiceByWeight('text_to_image');
    if (!service) {
      return {
        error: 'no_available_service',
        message: '没有可用的文生图服务,请检查 API Key 配置和权重设置',
      };
    }
  }

  void log?.info?.('执行文生图', { service: service.id, prompt: prompt.substring(0, 50) });

  // 使用并发控制器执行任务
  const result = await globalConcurrencyController.execute(service.id, async () => {
    // 根据提供商调用对应方法
    if (service.provider === 'bigmodel') {
      return await bigmodelTextToImage({
        prompt,
        size,
        model: service.model,
        apiKey: service.apiKey,
      });
    } else if (service.provider === 'minimaxi') {
      return await minimaxiTextToImage({
        prompt,
        size,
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

  if (result.success && result.imageUrl) {
    const { artifactId } = await saveGeneratedImageArtifact(runtime, result.imageUrl, {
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
      imageUrl: result.imageUrl,
      service: service.id,
      message: '已下载并保存为本地工件',
    };
  }

  return result;
}

/**
 * 执行图生图
 */
async function _executeImageToImage(args, runtime, registry) {
  const { image, prompt, serviceId } = args;

  // 选择服务
  let service;
  if (serviceId) {
    service = registry.getService(serviceId);
  } else {
    service = registry.selectServiceByWeight('image_to_image');
  }

  if (!service) {
    return {
      error: 'no_available_service',
      message: '没有可用的图生图服务,请检查 API Key 配置和权重设置',
    };
  }

  void log?.info?.('执行图生图', { service: service.id, prompt: prompt.substring(0, 50) });

  // 使用并发控制器执行任务
  const result = await globalConcurrencyController.execute(service.id, async () => {
    // 根据提供商调用对应方法
    if (service.provider === 'bigmodel') {
      return await bigmodelImageToImage({
        image,
        prompt,
        model: service.model,
        apiKey: service.apiKey,
      });
    } else if (service.provider === 'minimaxi') {
      return await minimaxiImageToImage({
        image,
        prompt,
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

  if (result.success && result.imageUrl) {
    const { artifactId } = await saveGeneratedImageArtifact(runtime, result.imageUrl, {
      namePrefix: 'img2img',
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
      imageUrl: result.imageUrl,
      service: service.id,
      message: '已下载并保存为本地工件',
    };
  }

  return result;
}

/**
 * 执行图片解读
 */
async function _executeUnderstandImage(args, runtime, registry) {
  const { image, question = '请描述这张图片的内容', serviceId } = args;

  // 选择服务
  let service;
  if (serviceId) {
    service = registry.getService(serviceId);
  } else {
    service = registry.selectServiceByWeight('image_understanding');
  }

  if (!service) {
    return {
      error: 'no_available_service',
      message: '没有可用的图片解读服务,请检查 API Key 配置和权重设置',
    };
  }

  void log?.info?.('执行图片解读', { service: service.id, question });

  // 使用并发控制器执行任务
  const result = await globalConcurrencyController.execute(service.id, async () => {
    // 根据提供商调用对应方法
    if (service.provider === 'bigmodel') {
      return await bigmodelImageUnderstanding({
        image,
        question,
        model: service.model,
        apiKey: service.apiKey,
      });
    } else if (service.provider === 'minimaxi') {
      return await minimaxiImageUnderstanding({
        image,
        question,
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

  return result;
}
