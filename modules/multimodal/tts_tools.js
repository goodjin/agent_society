/**
 * 语音合成工具 (Text to Speech)
 *
 * 支持:
 * - 文字转语音 (TTS)
 * - 多语言支持
 * - 多种音色选择
 */

import { createNoopModuleLogger } from '../../src/platform/utils/logger/logger.js';
import { globalConcurrencyController } from '../../src/platform/services/multimodal/concurrency_controller.js';
import { minimaxiTextToSpeech } from '../../src/platform/services/multimodal/providers/minimaxi.js';

const log = createNoopModuleLogger();

/**
 * 获取工具定义
 */
export function getToolDefinitions() {
  return [
    {
      type: 'function',
      function: {
        name: 'text_to_speech',
        description: '将文本转换为语音音频。支持中文、英文等多种语言,可以生成自然流畅的语音。适用于有声书制作、语音播报、配音等场景。',
        parameters: {
          type: 'object',
          properties: {
            text: {
              type: 'string',
              description: '要转换为语音的文本内容。支持中文、英文及混合文本,建议长度在 5000 字以内以获得最佳效果。'
            },
            modelId: {
              type: 'string',
              description: '指定使用的模型 ID。当前支持: "minimax-tts"(MiniMax 语音合成)。不指定则使用默认模型。'
            },
            voice: {
              type: 'string',
              description: '音色选择。可选值: "female_gentle"(温柔女声)、"female_sweet"(甜美女声)、"male_magnetic"(磁性男声)、"male_calm"(沉稳男声)。默认为 "female_gentle"。'
            },
            speed: {
              type: 'number',
              description: '语速,0.5-2.0 之间,1.0 为正常语速,值越大语速越快',
              minimum: 0.5,
              maximum: 2.0
            },
            outputFormat: {
              type: 'string',
              enum: ['mp3', 'wav', 'pcm'],
              description: '输出音频格式,默认为 mp3'
            }
          },
          required: ['text']
        }
      }
    }
  ];
}

/**
 * 执行工具调用
 */
export async function executeToolCall(toolName, args, runtime) {
  try {
    if (toolName === 'text_to_speech') {
      return await _executeTextToSpeech(args, runtime);
    }

    return { error: 'unknown_tool', toolName };
  } catch (error) {
    log?.error?.('语音合成工具执行失败', { toolName, error: error.message });
    return {
      error: 'tool_execution_failed',
      toolName,
      message: error.message
    };
  }
}

/**
 * 文字转语音实现
 */
async function _executeTextToSpeech(args, runtime) {
  const { text, modelId, voice = 'female_gentle', speed = 1.0, outputFormat = 'mp3' } = args;

  // 验证文本长度
  if (text.length > 10000) {
    return {
      error: 'text_too_long',
      message: '文本过长,建议分段处理,单次建议不超过 5000 字'
    };
  }

  const registry = runtime.multimodalServiceRegistry;
  if (!registry) {
    return {
      error: 'multimodal_service_not_available',
      message: '多模态服务未初始化,请检查配置'
    };
  }

  const services = registry.getAvailableServicesByCapability('text_to_speech');

  if (services.length === 0) {
    return {
      error: 'no_available_model',
      message: '没有可用的语音合成模型,请检查 ~/.agent-society/multimodal_services.json'
    };
  }

  // 选择模型
  let selectedService = null;
  if (modelId) {
    selectedService = services.find(s => s.id === modelId);
    if (!selectedService) {
      return {
        error: 'model_not_found',
        message: `指定的模型 ${modelId} 未找到或未启用`
      };
    }
  } else {
    selectedService = services[0];
  }

  log?.info?.('使用语音合成模型', { modelId: selectedService.id, model: selectedService.model });

  // 使用并发控制器执行任务
  try {
    const result = await globalConcurrencyController.execute(selectedService.id, async () => {
      return await _callTTSAPI(selectedService, {
        text,
        voice,
        speed,
        outputFormat
      }, runtime);
    });

    return {
      success: true,
      modelId: selectedService.id,
      modelName: selectedService.name,
      audioUrl: result.audioUrl,
      audioRef: result.audioRef,
      duration: result.duration,
      parameters: { text: text.substring(0, 100) + '...', voice, speed }
    };
  } catch (error) {
    return {
      error: 'api_call_failed',
      message: `语音合成失败: ${error.message}`,
      details: error.message
    };
  }
}

/**
 * 调用 TTS API
 */
async function _callTTSAPI(service, params, runtime) {
  const { baseURL, model, apiKey, groupId } = service;

  // MiniMax TTS
  if (baseURL.includes('minimaxi.com') || baseURL.includes('minimax.io')) {
    return await _callMiniMaxTTS({ baseURL, model, apiKey, groupId }, params, runtime);
  }

  throw new Error(`不支持的语音合成服务: ${baseURL}`);
}

/**
 * MiniMax TTS API
 */
async function _callMiniMaxTTS(service, params, runtime) {
  const { text, voice, speed, outputFormat } = params;

  // 音色映射
  const voiceMap = {
    'female_gentle': 'female-shaonv',
    'female_sweet': 'female-tianmei',
    'male_magnetic': 'male-qn-qingse',
    'male_calm': 'male-qn-jingying'
  };

  const mappedVoice = voiceMap[voice] || voiceMap.female_gentle;
  const data = await minimaxiTextToSpeech({
    text,
    voiceId: mappedVoice,
    speed,
    outputFormat,
    model: service.model,
    apiKey: service.apiKey,
    groupId: service.groupId,
    baseURL: service.baseURL
  });

  // MiniMax 返回音频的 base64 或 URL
  const audioBase64 = data?.audioBase64;
  const audioHex = data?.audioHex;
  const audioUrl = data?.audioUrl;

  if (audioBase64 || audioHex) {
    // 保存为工件
    const buffer = audioBase64
      ? Buffer.from(audioBase64, 'base64')
      : Buffer.from(audioHex, 'hex');
    const artifactId = await runtime.artifacts.putArtifact({
      type: `audio/${outputFormat}`,
      content: buffer,
      name: `speech_${Date.now()}.${outputFormat}`,
      meta: {
        filename: `speech_${Date.now()}.${outputFormat}`,
        mimeType: `audio/${outputFormat}`
      }
    });

    return {
      audioUrl: `artifact:${artifactId}`,
      audioRef: `artifact:${artifactId}`,
      duration: data.duration || null
    };
  } else if (audioUrl) {
    // 下载并保存
    try {
      const audioResponse = await fetch(audioUrl);
      const buffer = await audioResponse.arrayBuffer();

      const artifactId = await runtime.artifacts.putArtifact({
        type: `audio/${outputFormat}`,
        content: Buffer.from(buffer),
        name: `speech_${Date.now()}.${outputFormat}`,
        meta: {
          filename: `speech_${Date.now()}.${outputFormat}`,
          mimeType: `audio/${outputFormat}`
        }
      });

      return {
        audioUrl: `artifact:${artifactId}`,
        audioRef: `artifact:${artifactId}`,
        duration: data.duration || null
      };
    } catch (error) {
      log?.warn?.('保存音频工件失败,返回 URL', { error: error.message });
      return { audioUrl, audioRef: audioUrl, duration: data.duration || null };
    }
  } else {
    throw new Error('API 返回数据中没有音频内容');
  }
}
