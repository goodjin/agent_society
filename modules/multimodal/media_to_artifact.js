/* global fetch, AbortController, setTimeout, clearTimeout, Buffer, URL */
/**
 * 将远程/内联媒体拉取为二进制并写入工件库
 */

import {
  minimaxiQueryVideoGeneration,
  minimaxiRetrieveFile,
} from '../../src/platform/services/multimodal/providers/minimaxi.js';

const IMAGE_MAX_BYTES = 40 * 1024 * 1024;
const VIDEO_MAX_BYTES = 250 * 1024 * 1024;
const FETCH_TIMEOUT_MS = 120000;
const VIDEO_FETCH_TIMEOUT_MS = 300000;

/**
 * @param {string} url
 * @param {{ maxBytes?: number, timeoutMs?: number }} [opts]
 * @returns {Promise<{ buffer: Buffer, contentType: string | null }>}
 */
export async function fetchUrlBinary(url, opts = {}) {
  const maxBytes = opts.maxBytes ?? VIDEO_MAX_BYTES;
  const timeoutMs = opts.timeoutMs ?? FETCH_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, { signal: controller.signal, redirect: 'follow' });
    if (!res.ok) {
      throw new Error(`下载失败 HTTP ${res.status}`);
    }
    const cl = res.headers.get('content-length');
    if (cl && Number(cl) > maxBytes) {
      throw new Error('远程文件超过大小限制');
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) {
      throw new Error('远程文件超过大小限制');
    }
    return { buffer: buf, contentType: res.headers.get('content-type') };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * @param {string} dataUrl
 * @returns {{ buffer: Buffer, format: string } | null}
 */
export function bufferFromImageDataUrl(dataUrl) {
  if (typeof dataUrl !== 'string' || !dataUrl.startsWith('data:')) {
    return null;
  }
  const m = dataUrl.match(/^data:([^;,]+)(;base64)?,([\s\S]*)$/i);
  if (!m) {
    return null;
  }
  const mime = (m[1] || '').toLowerCase();
  const isB64 = !!m[2];
  const payload = m[3] ?? '';
  if (!isB64) {
    try {
      return {
        buffer: Buffer.from(decodeURIComponent(payload), 'utf8'),
        format: imageFormatFromMime(mime),
      };
    } catch {
      return null;
    }
  }
  return {
    buffer: Buffer.from(payload, 'base64'),
    format: imageFormatFromMime(mime),
  };
}

function imageFormatFromMime(mime) {
  if (mime.includes('jpeg') || mime.includes('jpg')) return 'jpg';
  if (mime.includes('png')) return 'png';
  if (mime.includes('webp')) return 'webp';
  if (mime.includes('gif')) return 'gif';
  return 'png';
}

/**
 * @param {string} url
 * @param {string | null} contentType
 * @returns {"jpg"|"png"|"webp"|"gif"}
 */
export function inferImageFormat(url, contentType) {
  const ct = (contentType || '').toLowerCase();
  if (ct.includes('jpeg') || ct.includes('jpg')) return 'jpg';
  if (ct.includes('png')) return 'png';
  if (ct.includes('webp')) return 'webp';
  if (ct.includes('gif')) return 'gif';
  try {
    const u = new URL(url);
    const p = u.pathname.toLowerCase();
    if (p.endsWith('.jpg') || p.endsWith('.jpeg') || p.includes('.jpeg') || p.includes('.jpg')) {
      return 'jpg';
    }
    if (p.endsWith('.png') || p.includes('.png')) return 'png';
    if (p.endsWith('.webp')) return 'webp';
    if (p.endsWith('.gif')) return 'gif';
  } catch {
    /* ignore */
  }
  return 'png';
}

/**
 * @param {object} runtime
 * @param {string} imageUrl
 * @param {{ namePrefix?: string, meta?: object }} [opts]
 * @returns {Promise<{ artifactId: string, format: string }>}
 */
export async function saveGeneratedImageArtifact(runtime, imageUrl, opts = {}) {
  const namePrefix = opts.namePrefix || 'generated';
  const meta = opts.meta || {};
  const parsed = bufferFromImageDataUrl(imageUrl);
  let buffer;
  let format;
  if (parsed) {
    buffer = parsed.buffer;
    format = parsed.format;
  } else {
    const { buffer: b, contentType } = await fetchUrlBinary(imageUrl, {
      maxBytes: IMAGE_MAX_BYTES,
      timeoutMs: FETCH_TIMEOUT_MS,
    });
    buffer = b;
    format = inferImageFormat(imageUrl, contentType);
  }
  const artifactId = await runtime.artifacts.saveImage(buffer, {
    name: `${namePrefix}-${Date.now()}.${format}`,
    format,
    meta: {
      ...meta,
      ...(imageUrl.startsWith('data:') ? { inlineDataUrl: true } : { url: imageUrl }),
    },
  });
  return { artifactId, format };
}

/**
 * @param {object} runtime
 * @param {string} videoUrl
 * @param {{ namePrefix?: string, meta?: object }} [opts]
 * @returns {Promise<{ artifactId: string, mime: string }>}
 */
export async function saveGeneratedVideoArtifact(runtime, videoUrl, opts = {}) {
  const namePrefix = opts.namePrefix || 'video';
  const meta = opts.meta || {};
  const { buffer, contentType } = await fetchUrlBinary(videoUrl, {
    maxBytes: VIDEO_MAX_BYTES,
    timeoutMs: VIDEO_FETCH_TIMEOUT_MS,
  });
  const ct = (contentType || '').toLowerCase();
  const type = ct.includes('webm') ? 'video/webm' : 'video/mp4';
  const ext = type === 'video/webm' ? '.webm' : '.mp4';
  const artifactId = await runtime.artifacts.putArtifact({
    type,
    content: buffer,
    name: `${namePrefix}-${Date.now()}${ext}`,
    meta: { ...meta, url: videoUrl },
  });
  return { artifactId, mime: type };
}

/**
 * MiniMax 文生视频：轮询任务完成后拉取 download_url 并下载
 * @param {object} service — multimodal 服务项（apiKey, groupId, baseURL）
 * @param {string} taskId
 * @param {{ maxWaitMs?: number, pollMs?: number }} [opts]
 */
export async function minimaxiWaitAndDownloadVideo(service, taskId, opts = {}) {
  const maxWaitMs = opts.maxWaitMs ?? 10 * 60 * 1000;
  const pollMs = opts.pollMs ?? 8000;
  const { apiKey, groupId, baseURL } = service;
  const deadline = Date.now() + maxWaitMs;

  while (Date.now() < deadline) {
    const q = await minimaxiQueryVideoGeneration({ taskId, apiKey, groupId, baseURL });
    const st = String(q.status ?? q.data?.status ?? q.task_status ?? q.data?.task_status ?? '');
    if (st.toLowerCase() === 'fail') {
      throw new Error(q.base_resp?.status_msg || q.data?.base_resp?.status_msg || q.message || '视频任务失败');
    }
    if (st.toLowerCase() === 'success') {
      const fileId = q.file_id ?? q.data?.file_id ?? q.file?.file_id ?? q.data?.file?.file_id;
      if (fileId == null || fileId === '') {
        throw new Error('任务成功但未返回 file_id');
      }
      const r = await minimaxiRetrieveFile({ fileId, apiKey, groupId, baseURL });
      let downloadUrl = r.file?.download_url ?? r.data?.file?.download_url ?? r.download_url ?? r.data?.download_url;
      if (!downloadUrl) {
        throw new Error('未返回 download_url');
      }
      if (!/^https?:\/\//i.test(downloadUrl)) {
        downloadUrl = `https://${downloadUrl}`;
      }
      const fetched = await fetchUrlBinary(downloadUrl, {
        maxBytes: VIDEO_MAX_BYTES,
        timeoutMs: VIDEO_FETCH_TIMEOUT_MS,
      });
      return {
        buffer: fetched.buffer,
        contentType: fetched.contentType,
        downloadUrl,
        fileId: String(fileId),
      };
    }
    await new Promise((res) => setTimeout(res, pollMs));
  }
  throw new Error(`视频生成超时（已等待 ${Math.round(maxWaitMs / 1000)}s）`);
}
