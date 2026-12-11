// @ts-nocheck
/**
 * MiniMax 多模态服务提供者。
 *
 * 默认使用中国区 Token Plan / Open Platform API:
 *   https://api.minimaxi.com/v1
 *
 * 服务配置可通过 baseURL 覆盖，例如国际区:
 *   https://api.minimax.io/v1
 */

const DEFAULT_BASE_URL = "https://api.minimaxi.com/v1";

function normalizeBaseURL(baseURL) {
  return String(baseURL || DEFAULT_BASE_URL).replace(/\/+$/, "");
}

function buildURL(baseURL, path) {
  const normalizedPath = String(path || "").startsWith("/") ? path : `/${path}`;
  return `${normalizeBaseURL(baseURL)}${normalizedPath}`;
}

function buildHeaders(apiKey, groupId) {
  const headers = {
    Authorization: `Bearer ${apiKey}`,
    "Content-Type": "application/json"
  };
  if (groupId) {
    headers.GroupId = groupId;
  }
  return headers;
}

function withGroupId(body, groupId) {
  if (!groupId) return body;
  return {
    ...body,
    group_id: groupId
  };
}

async function callMiniMaxJSON(method, path, params = {}) {
  const { baseURL, apiKey, groupId, body, query } = params;
  const url = new URL(buildURL(baseURL, path));
  if (query && typeof query === "object") {
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined && value !== null && value !== "") {
        url.searchParams.set(key, String(value));
      }
    }
  }

  const options = {
    method,
    headers: buildHeaders(apiKey, groupId)
  };
  if (body !== undefined) {
    options.body = JSON.stringify(withGroupId(body, groupId));
  }

  const response = await fetch(url, options);
  const responseText = await response.text();
  let data = null;
  if (responseText) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = { raw: responseText };
    }
  }

  if (!response.ok) {
    throw new Error(`MiniMax API 请求失败: ${response.status} ${response.statusText} - ${responseText}`);
  }

  return data || {};
}

function extractFirstUrl(response) {
  const candidates = [
    response?.image_url,
    response?.video_url,
    response?.audio_url,
    response?.data?.image_url,
    response?.data?.video_url,
    response?.data?.audio_url,
    response?.file?.download_url,
    response?.data?.file?.download_url,
    response?.download_url
  ];

  for (const candidate of candidates) {
    if (typeof candidate === "string" && candidate.length > 0) {
      return candidate;
    }
  }

  const imageUrls = response?.data?.image_urls || response?.image_urls;
  if (Array.isArray(imageUrls) && typeof imageUrls[0] === "string") {
    return imageUrls[0];
  }

  const videoUrls = response?.data?.video_urls || response?.video_urls;
  if (Array.isArray(videoUrls) && typeof videoUrls[0] === "string") {
    return videoUrls[0];
  }

  const choices = response?.choices;
  if (Array.isArray(choices) && choices.length > 0) {
    const content = choices[0]?.message?.content;
    if (typeof content === "string") {
      const match = content.match(/https?:\/\/[^\s"'<>]+/);
      if (match) return match[0];
    }
  }

  return null;
}

function extractTaskId(response) {
  return response?.task_id || response?.data?.task_id || response?.id || null;
}

function extractFileId(response) {
  return response?.file_id || response?.data?.file_id || response?.file?.file_id || response?.data?.file?.file_id || null;
}

function extractStatus(response) {
  return response?.status || response?.data?.status || response?.task_status || response?.data?.task_status || null;
}

function extractBaseRespMessage(response) {
  return response?.base_resp?.status_msg || response?.data?.base_resp?.status_msg || response?.message || null;
}

function normalizeImageSource(image) {
  if (typeof image === "string") return image;
  if (image?.url) return image.url;
  if (image?.image_url?.url) return image.image_url.url;
  return image;
}

/**
 * 文生图。
 */
export async function minimaxiTextToImage(params) {
  const { prompt, size = "1024x1024", model, apiKey, groupId, baseURL, n = 1 } = params;
  const body = {
    model: model || "image-01",
    prompt,
    n,
    response_format: "url"
  };
  if (size) {
    body.size = size;
  }

  const response = await callMiniMaxJSON("POST", "/image_generation", {
    baseURL,
    apiKey,
    groupId,
    body
  });

  const imageUrl = extractFirstUrl(response);
  if (imageUrl) {
    return { imageUrl, response, success: true };
  }
  throw new Error("MiniMax 文生图返回数据格式错误");
}

/**
 * 图生图。MiniMax image_generation 使用 subject_reference 传参考图。
 */
export async function minimaxiImageToImage(params) {
  const { prompt, image, model, apiKey, groupId, baseURL, n = 1 } = params;
  const imageUrl = normalizeImageSource(image);
  const body = {
    model: model || "image-01",
    prompt,
    n,
    response_format: "url",
    subject_reference: [
      {
        type: "image_url",
        image_url: imageUrl
      }
    ]
  };

  const response = await callMiniMaxJSON("POST", "/image_generation", {
    baseURL,
    apiKey,
    groupId,
    body
  });

  const outputUrl = extractFirstUrl(response);
  if (outputUrl) {
    return { imageUrl: outputUrl, response, success: true };
  }
  throw new Error("MiniMax 图生图返回数据格式错误");
}

/**
 * 文生视频。
 */
export async function minimaxiTextToVideo(params) {
  const { prompt, duration, model, apiKey, groupId, baseURL } = params;
  const body = {
    model: model || "MiniMax-Hailuo-2.3",
    prompt
  };
  if (duration) {
    body.duration = duration;
  }

  const response = await callMiniMaxJSON("POST", "/video_generation", {
    baseURL,
    apiKey,
    groupId,
    body
  });

  const taskId = extractTaskId(response);
  if (taskId) {
    return {
      taskId,
      status: extractStatus(response) || "processing",
      message: extractBaseRespMessage(response) || "视频正在生成中，请稍后查询",
      response
    };
  }

  const videoUrl = extractFirstUrl(response);
  if (videoUrl) {
    return { videoUrl, response, success: true };
  }

  throw new Error("MiniMax 文生视频返回数据格式错误");
}

/**
 * 图生视频。MiniMax video_generation 使用 first_frame_image 传首帧图。
 */
export async function minimaxiImageToVideo(params) {
  const { image, prompt = "", duration, model, apiKey, groupId, baseURL } = params;
  const body = {
    model: model || "MiniMax-Hailuo-2.3",
    prompt,
    first_frame_image: normalizeImageSource(image)
  };
  if (duration) {
    body.duration = duration;
  }

  const response = await callMiniMaxJSON("POST", "/video_generation", {
    baseURL,
    apiKey,
    groupId,
    body
  });

  const taskId = extractTaskId(response);
  if (taskId) {
    return {
      taskId,
      status: extractStatus(response) || "processing",
      message: extractBaseRespMessage(response) || "视频正在生成中，请稍后查询",
      response
    };
  }

  const videoUrl = extractFirstUrl(response);
  if (videoUrl) {
    return { videoUrl, response, success: true };
  }

  throw new Error("MiniMax 图生视频返回数据格式错误");
}

/**
 * 查询视频生成任务。
 */
export async function minimaxiQueryVideoGeneration(params) {
  const { taskId, apiKey, groupId, baseURL } = params;
  return await callMiniMaxJSON("GET", "/query/video_generation", {
    baseURL,
    apiKey,
    groupId,
    query: { task_id: taskId }
  });
}

/**
 * 根据 file_id 获取下载 URL。
 */
export async function minimaxiRetrieveFile(params) {
  const { fileId, apiKey, groupId, baseURL } = params;
  return await callMiniMaxJSON("GET", "/files/retrieve", {
    baseURL,
    apiKey,
    groupId,
    query: { file_id: fileId }
  });
}

/**
 * 图片解读。走 OpenAI-compatible chat/completions。
 */
export async function minimaxiImageUnderstanding(params) {
  const { image, question = "请描述这张图片的内容", model, apiKey, groupId, baseURL } = params;
  const body = {
    model: model || "MiniMax-M3",
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: question },
          {
            type: "image_url",
            image_url: { url: normalizeImageSource(image) }
          }
        ]
      }
    ]
  };

  const response = await callMiniMaxJSON("POST", "/chat/completions", {
    baseURL,
    apiKey,
    groupId,
    body
  });

  const content = response?.choices?.[0]?.message?.content;
  if (content) {
    return { description: content, response, success: true };
  }
  throw new Error("MiniMax 图片解读返回数据格式错误");
}

/**
 * 视频解读。走 OpenAI-compatible chat/completions，支持 http(s) URL 或 mm_file://。
 */
export async function minimaxiVideoUnderstanding(params) {
  const { video, question = "请描述这个视频的内容", model, apiKey, groupId, baseURL } = params;
  const body = {
    model: model || "MiniMax-M3",
    messages: [
      {
        role: "user",
        content: [
          { type: "text", text: question },
          {
            type: "video_url",
            video_url: { url: video }
          }
        ]
      }
    ]
  };

  const response = await callMiniMaxJSON("POST", "/chat/completions", {
    baseURL,
    apiKey,
    groupId,
    body
  });

  const content = response?.choices?.[0]?.message?.content;
  if (content) {
    return { description: content, response, success: true };
  }
  throw new Error("MiniMax 视频解读返回数据格式错误");
}

/**
 * 同步 TTS。MiniMax t2a_v2 常见返回为 data.audio(hex)。
 */
export async function minimaxiTextToSpeech(params) {
  const {
    text,
    model,
    apiKey,
    groupId,
    baseURL,
    voiceId,
    speed = 1,
    outputFormat = "mp3"
  } = params;

  const body = {
    model: model || "speech-2.8-turbo",
    text,
    stream: false,
    voice_setting: {
      voice_id: voiceId || "female-shaonv",
      speed
    },
    audio_setting: {
      sample_rate: 32000,
      bitrate: 128000,
      format: outputFormat,
      channel: 1
    }
  };

  const response = await callMiniMaxJSON("POST", "/t2a_v2", {
    baseURL,
    apiKey,
    groupId,
    body
  });

  const audioHex = response?.data?.audio || response?.audio;
  const audioBase64 = response?.data?.audio_base64 || response?.audio_base64;
  const audioUrl = extractFirstUrl(response);

  if (audioHex || audioBase64 || audioUrl) {
    return {
      success: true,
      audioHex,
      audioBase64,
      audioUrl,
      duration: response?.extra_info?.audio_length || response?.data?.duration || response?.duration || null,
      response
    };
  }

  throw new Error("MiniMax TTS 返回数据格式错误");
}
