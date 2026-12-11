// @ts-nocheck
/**
 * 消息格式化器
 *
 * 负责将消息格式化为智能体可理解的结构化文本。
 * 包含来源标识行、消息内容、回复提示。
 * 支持多模态消息（图片附件）。
 *
 * Requirements: 10.1, 10.2, 10.3, 10.4, 10.5, 6.1, 6.2
 */

import { globalOptimizer } from '../serialization/serialization_optimizer.js';

/**
 * 格式化消息以呈现给智能体
 * @param {Object} message - 原始消息
 * @param {string} message.from - 发送者ID
 * @param {any} message.payload - 消息内容
 * @param {Object} [senderInfo] - 发送者信息
 * @param {string} [senderInfo.role] - 发送者角色名称
 * @returns {string} 格式化后的消息文本
 */
export function formatMessageForAgent(message, senderInfo) {
  const from = message?.from ?? 'unknown';
  const payload = message?.payload;
  const senderRole = senderInfo?.role ?? 'unknown';

  // 生成来源标识行（Requirements 10.3, 10.4）
  let header;
  if (from === 'user') {
    // 用户消息的特殊格式（Requirements 10.4）
    header = '【来自用户的消息】';
  } else {
    // 普通智能体消息格式（Requirements 10.3）
    header = `【来自 ${senderRole}（${from}）的消息】`;
  }

  // 使用优化的 payload 格式化器
  const content = globalOptimizer.messages.formatPayload(payload);
  let attachmentInfo = '';

  if (payload && typeof payload === 'object') {
    // 处理附件信息
    if (Array.isArray(payload.attachments) && payload.attachments.length > 0) {
      const attachmentDescriptions = payload.attachments.map((att, idx) => {
        const typeLabels = {
          image: '图片',
          video: '视频',
          audio: '音频',
          file: '文件',
          document: '文件'
        };
        const typeLabel = typeLabels[att.type] || '文件';
        const ref = att.artifactRef ? ` (${att.artifactRef})` : '';
        return `  ${idx + 1}. [${typeLabel}] ${att.filename}${ref} `;
      });
      attachmentInfo = `\n\n【附件列表】\n${attachmentDescriptions.join('\n')}`;
    }
  }

  // 生成回复提示（Requirements 10.5）
  // 用户消息不需要回复提示
  const replyHint = from !== 'user'
    ? `\n如需回复，请使用 send_message(to='${from}', ...)`
    : '';

  // 组合最终格式（Requirements 10.1, 10.2）
  return `${header}\n${content}${attachmentInfo}${replyHint}`;
}

/**
 * 将消息转换为 OpenAI Vision API 格式的多模态内容
 * 用于 LLM 调用时包含图片
 * 
 * @param {string} textContent - 文本内容
 * @param {Array<{type: string, artifactRef: string, filename: string}>} attachments - 附件列表
 * @param {function} getImageBase64 - 获取图片 base64 数据的函数 (artifactRef) => Promise<{data: string, mimeType: string}>
 * @returns {Promise<string|Array>} 纯文本或多模态内容数组
 */
export async function formatMultimodalContent(textContent, attachments, getImageBase64) {
  // 如果没有附件或没有图片附件，返回纯文本
  if (!attachments || !Array.isArray(attachments) || attachments.length === 0) {
    return textContent;
  }
  
  const imageAttachments = attachments.filter(att => att.type === 'image');
  if (imageAttachments.length === 0) {
    return textContent;
  }
  
  // 构建多模态内容数组
  const content = [];
  
  // 添加文本部分
  if (textContent) {
    content.push({
      type: 'text',
      text: textContent
    });
  }
  
  // 添加图片部分
  for (const att of imageAttachments) {
    try {
      const imageData = await getImageBase64(att.artifactRef);
      if (imageData && imageData.data) {
        content.push({
          type: 'image_url',
          image_url: {
            url: `data:${imageData.mimeType || 'image/jpeg'};base64,${imageData.data}`
          }
        });
      }
    } catch (err) {
      // 图片加载失败，添加错误提示
      content.push({
        type: 'text',
        text: `[图片加载失败: ${att.filename}]`
      });
    }
  }
  
  // 如果只有一个文本元素，返回纯文本
  if (content.length === 1 && content[0].type === 'text') {
    return content[0].text;
  }
  
  return content;
}

/**
 * 检查消息是否包含图片附件
 * @param {Object} message - 消息对象
 * @returns {boolean}
 */
export function hasImageAttachments(message) {
  const payload = message?.payload;
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  
  const attachments = payload.attachments;
  if (!Array.isArray(attachments)) {
    return false;
  }
  
  return attachments.some(att => att.type === 'image');
}

/**
 * 获取消息中的图片附件
 * @param {Object} message - 消息对象
 * @returns {Array<{type: string, artifactRef: string, filename: string}>}
 */
export function getImageAttachments(message) {
  const payload = message?.payload;
  if (!payload || typeof payload !== 'object') {
    return [];
  }
  
  const attachments = payload.attachments;
  if (!Array.isArray(attachments)) {
    return [];
  }
  
  return attachments.filter(att => att.type === 'image');
}

/**
 * 检查消息是否包含非图片附件（文件）
 * @param {Object} message - 消息对象
 * @returns {boolean}
 */
export function hasFileAttachments(message) {
  const payload = message?.payload;
  if (!payload || typeof payload !== 'object') {
    return false;
  }
  
  const attachments = payload.attachments;
  if (!Array.isArray(attachments)) {
    return false;
  }
  
  return attachments.some(att => att.type !== 'image');
}

/**
 * 获取消息中的非图片附件（文件）
 * @param {Object} message - 消息对象
 * @returns {Array<{type: string, artifactRef: string, filename: string}>}
 */
export function getFileAttachments(message) {
  const payload = message?.payload;
  if (!payload || typeof payload !== 'object') {
    return [];
  }
  
  const attachments = payload.attachments;
  if (!Array.isArray(attachments)) {
    return [];
  }
  
  return attachments.filter(att => att.type !== 'image');
}

/**
 * 支持的文本文件扩展名列表
 * 这些文件类型的内容会被读取并发送给 LLM
 */
const TEXT_FILE_EXTENSIONS = new Set([
  // 代码文件
  '.js', '.ts', '.jsx', '.tsx', '.mjs', '.cjs',
  '.py', '.pyw',
  '.java', '.kt', '.kts',
  '.c', '.cpp', '.cc', '.cxx', '.h', '.hpp', '.hxx',
  '.cs', '.fs', '.fsx',
  '.go',
  '.rs',
  '.rb', '.erb',
  '.php',
  '.swift',
  '.scala', '.sc',
  '.r', '.R',
  '.lua',
  '.pl', '.pm',
  '.sh', '.bash', '.zsh', '.fish',
  '.ps1', '.psm1', '.psd1',
  '.bat', '.cmd',
  // 标记语言和配置文件
  '.html', '.htm', '.xhtml',
  '.xml', '.xsl', '.xslt',
  '.css', '.scss', '.sass', '.less',
  '.json', '.jsonc', '.json5',
  '.yaml', '.yml',
  '.toml',
  '.ini', '.cfg', '.conf',
  '.env',
  '.properties',
  // 文档文件
  '.md', '.markdown',
  '.txt', '.text',
  '.rst',
  '.adoc', '.asciidoc',
  '.tex', '.latex',
  '.csv', '.tsv',
  // 其他
  '.sql',
  '.graphql', '.gql',
  '.proto',
  '.dockerfile',
  '.gitignore', '.gitattributes',
  '.editorconfig',
  '.eslintrc', '.prettierrc',
  '.npmrc', '.yarnrc',
  'makefile', '.mk',
  '.vue', '.svelte',
]);

/**
 * 检查文件是否为文本文件（可以读取内容发送给 LLM）
 * @param {string} filename - 文件名
 * @returns {boolean}
 */
export function isTextFile(filename) {
  if (!filename) return false;
  const lowerName = filename.toLowerCase();
  
  // 检查特殊文件名（无扩展名）
  const specialNames = ['makefile', 'dockerfile', 'readme', 'license', 'changelog'];
  if (specialNames.some(name => lowerName === name || lowerName.endsWith('/' + name))) {
    return true;
  }
  
  // 检查扩展名
  const lastDot = lowerName.lastIndexOf('.');
  if (lastDot === -1) return false;
  
  const ext = lowerName.slice(lastDot);
  return TEXT_FILE_EXTENSIONS.has(ext);
}

/**
 * 格式化文件附件内容，将文件内容添加到消息中
 * 
 * @param {string} textContent - 原始文本内容
 * @param {Array<{type: string, artifactRef: string, filename: string}>} attachments - 附件列表
 * @param {function} getFileContent - 获取文件内容的函数 (artifactRef) => Promise<{content: string, metadata: object}|null>
 * @returns {Promise<string>} 包含文件内容的文本
 */
export async function formatFileAttachmentContent(textContent, attachments, getFileContent) {
  if (!attachments || !Array.isArray(attachments) || attachments.length === 0) {
    return textContent;
  }
  
  const fileAttachments = attachments.filter(att => att.type !== 'image');
  if (fileAttachments.length === 0) {
    return textContent;
  }
  
  const fileContents = [];
  
  for (const att of fileAttachments) {
    const filename = att.filename || 'unknown';
    
    // 检查是否为文本文件
    if (!isTextFile(filename)) {
      fileContents.push(`\n\n【附件: ${filename}(${att.artifactRef})】\n[二进制文件，需要建立专门读取该类型文件的智能体帮助解读]`);
      continue;
    }
    
    try {
      const fileData = await getFileContent(att.artifactRef);
      if (fileData && fileData.content) {
        // 限制文件内容长度，避免超出上下文限制
        const maxLength = 50000; // 约 50KB 文本
        let content = fileData.content;
        let truncated = false;
        
        if (content.length > maxLength) {
          content = content.slice(0, maxLength);
          truncated = true;
        }
        
        fileContents.push(`\n\n【附件: ${filename}】\n\`\`\`\n${content}${truncated ? '\n... [内容已截断]' : ''}\n\`\`\``);
      } else {
        fileContents.push(`\n\n【附件: ${filename}】\n[文件读取失败]`);
      }
    } catch (err) {
      fileContents.push(`\n\n【附件: ${filename}】\n[文件读取错误: ${err?.message || '未知错误'}]`);
    }
  }
  
  return textContent + fileContents.join('');
}

