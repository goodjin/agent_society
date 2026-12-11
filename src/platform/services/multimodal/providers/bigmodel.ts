// @ts-nocheck
/**
 * BigModel (智谱AI) 多模态服务提供者
 *
 * 支持功能：
 * - 文生图：CogView-4, GLM-Image
 * - 图生图：GLM-Image
 * - 文生视频：CogVideoX-3
 * - 图生视频：CogVideoX-3
 * - 图片解读：GLM-4V-Plus, GLM-4V-Flash
 */

/**
 * 调用 BigModel API 的通用方法
 * @param {string} url - API 地址
 * @param {object} body - 请求体
 * @param {string} apiKey - API 密钥
 * @returns {Promise<object>}
 */
async function callBigModelAPI(url, body, apiKey) {
  const response = await fetch(url, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${apiKey}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify(body)
  });

  if (!response.ok) {
    const errorText = await response.text();
    throw new Error(`BigModel API 请求失败: ${response.status} ${response.statusText} - ${errorText}`);
  }

  return await response.json();
}

/**
 * 文生图 (Text-to-Image)
 * @param {object} params
 * @param {string} params.prompt - 提示词
 * @param {string} params.size - 图片尺寸（可选）
 * @param {string} params.model - 模型名称
 * @param {string} params.apiKey - API 密钥
 * @returns {Promise<{imageUrl: string, base64?: string}>}
 */
export async function bigmodelTextToImage(params) {
  const { prompt, size = "1024x1024", model, apiKey } = params;

  const requestBody = {
    model: model || "cogview-4",
    prompt: prompt,
    size: size
  };

  const response = await callBigModelAPI(
    "https://open.bigmodel.cn/api/paas/v4/images/generations",
    requestBody,
    apiKey
  );

  // BigModel 返回格式: { data: [{ url: "..." }] }
  if (response.data && response.data.length > 0) {
    return {
      imageUrl: response.data[0].url,
      success: true
    };
  }

  throw new Error("BigModel 文生图返回数据格式错误");
}

/**
 * 图生图 (Image-to-Image)
 * @param {object} params
 * @param {string} params.prompt - 提示词
 * @param {string} params.image - 输入图片 URL 或 base64
 * @param {string} params.model - 模型名称
 * @param {string} params.apiKey - API 密钥
 * @returns {Promise<{imageUrl: string}>}
 */
export async function bigmodelImageToImage(params) {
  const { prompt, image, model, apiKey } = params;

  const requestBody = {
    model: model || "glm-image",
    prompt: prompt,
    image: image,
    response_format: "url"
  };

  const response = await callBigModelAPI(
    "https://open.bigmodel.cn/api/paas/v4/images/edits",
    requestBody,
    apiKey
  );

  if (response.data && response.data.length > 0) {
    return {
      imageUrl: response.data[0].url,
      success: true
    };
  }

  throw new Error("BigModel 图生图返回数据格式错误");
}

/**
 * 文生视频 (Text-to-Video)
 * @param {object} params
 * @param {string} params.prompt - 提示词
 * @param {number} params.duration - 视频时长（秒）
 * @param {string} params.model - 模型名称
 * @param {string} params.apiKey - API 密钥
 * @returns {Promise<{videoUrl: string}>}
 */
export async function bigmodelTextToVideo(params) {
  const { prompt, duration = 5, model, apiKey } = params;

  const requestBody = {
    model: model || "cogvideox-3",
    prompt: prompt,
    duration: duration
  };

  const response = await callBigModelAPI(
    "https://open.bigmodel.cn/api/paas/v4/videos/generations",
    requestBody,
    apiKey
  );

  if (response.data && response.data.length > 0) {
    return {
      videoUrl: response.data[0].url,
      success: true
    };
  }

  throw new Error("BigModel 文生视频返回数据格式错误");
}

/**
 * 图生视频 (Image-to-Video)
 * @param {object} params
 * @param {string} params.image - 输入图片 URL 或 base64
 * @param {string} params.prompt - 提示词（可选）
 * @param {number} params.duration - 视频时长（秒）
 * @param {string} params.model - 模型名称
 * @param {string} params.apiKey - API 密钥
 * @returns {Promise<{videoUrl: string}>}
 */
export async function bigmodelImageToVideo(params) {
  const { image, prompt = "", duration = 5, model, apiKey } = params;

  const requestBody = {
    model: model || "cogvideox-3",
    image: image,
    prompt: prompt,
    duration: duration
  };

  const response = await callBigModelAPI(
    "https://open.bigmodel.cn/api/paas/v4/videos/generations",
    requestBody,
    apiKey
  );

  if (response.data && response.data.length > 0) {
    return {
      videoUrl: response.data[0].url,
      success: true
    };
  }

  throw new Error("BigModel 图生视频返回数据格式错误");
}

/**
 * 图片解读 (Image Understanding)
 * @param {object} params
 * @param {string} params.image - 图片 URL 或 base64
 * @param {string} params.question - 问题（可选）
 * @param {string} params.model - 模型名称
 * @param {string} params.apiKey - API 密钥
 * @returns {Promise<{description: string, response: object}>}
 */
export async function bigmodelImageUnderstanding(params) {
  const { image, question = "请描述这张图片的内容", model, apiKey } = params;

  const requestBody = {
    model: model || "glm-4v-flash",
    messages: [
      {
        role: "user",
        content: [
          {
            type: "image_url",
            image_url: {
              url: image
            }
          },
          {
            type: "text",
            text: question
          }
        ]
      }
    ]
  };

  const response = await callBigModelAPI(
    "https://open.bigmodel.cn/api/paas/v4/chat/completions",
    requestBody,
    apiKey
  );

  if (response.choices && response.choices.length > 0) {
    return {
      description: response.choices[0].message.content,
      response: response,
      success: true
    };
  }

  throw new Error("BigModel 图片解读返回数据格式错误");
}
