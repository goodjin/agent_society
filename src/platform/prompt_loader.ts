// @ts-nocheck
import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createNoopModuleLogger } from './utils/logger/logger.js';

const PROMPT_TEMPLATE_TYPES = new Set(['system', 'role', 'task', 'tool']);

function nowIso() {
  return new Date().toISOString();
}

/**
 * 从系统提示词目录加载预置提示词与拼接模板，并完成最终提示词拼接。
 */
export class PromptLoader {
  /**
   * @param {{
   *   promptsDir:string,
   *   logger?: {
   *     debug:(m:string,d?:any)=>Promise<void>,
   *     info:(m:string,d?:any)=>Promise<void>,
   *     warn:(m:string,d?:any)=>Promise<void>,
   *     error:(m:string,d?:any)=>Promise<void>
   *   }
   * }} options
   */
  constructor(options) {
    this.promptsDir = path.resolve(options.promptsDir);
    this._cache = new Map();
    this.log = options.logger ?? createNoopModuleLogger();
  }

  _assertInsidePromptsDir(filePath) {
    const resolved = path.resolve(filePath);
    const relative = path.relative(this.promptsDir, resolved);
    if (relative.startsWith('..') || path.isAbsolute(relative)) {
      throw new Error('提示词路径不能超出 promptsDir');
    }
    return resolved;
  }

  _normalizeTemplateType(type) {
    const normalized = String(type ?? '').trim();
    if (!PROMPT_TEMPLATE_TYPES.has(normalized)) {
      throw new Error(`不支持的提示词模板类型: ${normalized || '(empty)'}`);
    }
    return normalized;
  }

  _normalizeTemplateName(name) {
    const normalized = String(name ?? '').trim();
    if (!normalized) {
      throw new Error('提示词模板名称不能为空');
    }
    if (normalized.includes('/') || normalized.includes('\\') || normalized.includes('..')) {
      throw new Error('提示词模板名称不能包含路径片段');
    }
    return normalized.endsWith('.txt') ? normalized.slice(0, -4) : normalized;
  }

  _normalizeTemplateRef(ref) {
    if (typeof ref === 'string') {
      const parts = ref.split('/');
      if (parts.length === 2) {
        return {
          type: this._normalizeTemplateType(parts[0]),
          name: this._normalizeTemplateName(parts[1]),
        };
      }
      return {
        type: 'system',
        name: this._normalizeTemplateName(ref),
      };
    }
    return {
      type: this._normalizeTemplateType(ref?.type),
      name: this._normalizeTemplateName(ref?.name ?? ref?.id),
    };
  }

  _templateContentPath(ref) {
    const template = this._normalizeTemplateRef(ref);
    return this._assertInsidePromptsDir(
      path.join(this.promptsDir, template.type, `${template.name}.txt`)
    );
  }

  _templateMetaPath(ref) {
    const template = this._normalizeTemplateRef(ref);
    return this._assertInsidePromptsDir(
      path.join(this.promptsDir, template.type, `${template.name}.meta.json`)
    );
  }

  _extractVariables(content) {
    const names = new Set();
    for (const match of String(content ?? '').matchAll(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/gu)) {
      names.add(match[1]);
    }
    return Array.from(names).sort();
  }

  async _readTemplateMetadata(metaPath, fallback) {
    let text;
    try {
      text = await readFile(metaPath, 'utf8');
    } catch (err) {
      if (err?.code === 'ENOENT') {
        return fallback;
      }
      throw err;
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error(`提示词模板元数据损坏: ${path.relative(this.promptsDir, metaPath)}`);
    }
  }

  async _loadExistingTemplateForSave(ref) {
    try {
      return await this.loadPromptTemplate(ref);
    } catch (err) {
      if (err?.code === 'ENOENT') {
        return null;
      }
      throw err;
    }
  }

  /**
   * 读取提示词文件（带简单缓存）。
   * @param {string} fileName 文件名
   * @returns {Promise<string>} 文本内容
   */
  async loadSystemPromptFile(fileName) {
    const filePath = this._assertInsidePromptsDir(path.join(this.promptsDir, fileName));
    if (this._cache.has(filePath)) {
      void this.log.debug('命中提示词缓存', { fileName });
      return this._cache.get(filePath);
    }
    const text = await readFile(filePath, 'utf8');
    this._cache.set(filePath, text);
    void this.log.info('加载提示词文件', { fileName });
    return text;
  }

  /**
   * 清理单个提示词文件或全部提示词缓存。动态加载入口默认不使用缓存。
   * @param {string} [fileName]
   */
  clearCache(fileName) {
    if (!fileName) {
      this._cache.clear();
      return;
    }
    const filePath = this._assertInsidePromptsDir(path.join(this.promptsDir, fileName));
    this._cache.delete(filePath);
  }

  /**
   * 创建或更新一个按类型分类的提示词模板。
   * @param {{name:string, type:'system'|'role'|'task'|'tool', content:string, version?:string}} template
   * @returns {Promise<object>}
   */
  async savePromptTemplate(template) {
    const normalized = this._normalizeTemplateRef(template);
    const content = String(template?.content ?? '');
    const contentPath = this._templateContentPath(normalized);
    const metaPath = this._templateMetaPath(normalized);
    const previous = await this._loadExistingTemplateForSave(normalized);
    const createdAt = previous?.createdAt ?? nowIso();
    const version =
      template?.version ?? (previous?.version ? this._nextPatchVersion(previous.version) : '1.0.0');
    const updatedAt = nowIso();
    const metadata = {
      id: `${normalized.type}/${normalized.name}`,
      name: normalized.name,
      type: normalized.type,
      variables: this._extractVariables(content),
      version,
      createdAt,
      updatedAt,
    };

    await mkdir(path.dirname(contentPath), { recursive: true });
    await writeFile(contentPath, content, 'utf8');
    await writeFile(metaPath, `${JSON.stringify(metadata, null, 2)}\n`, 'utf8');
    void this.log.info('保存提示词模板', { id: metadata.id, version: metadata.version });
    return { ...metadata, content };
  }

  _nextPatchVersion(version) {
    const parts = String(version)
      .split('.')
      .map((part) => Number.parseInt(part, 10));
    if (parts.length !== 3 || parts.some((part) => Number.isNaN(part))) {
      return '1.0.0';
    }
    return `${parts[0]}.${parts[1]}.${parts[2] + 1}`;
  }

  /**
   * 动态读取一个模板。该入口默认绕过缓存，用于运行时加载最新文件内容。
   * @param {string|{name:string,type:string}} ref
   * @returns {Promise<object>}
   */
  async loadPromptTemplate(ref) {
    const normalized = this._normalizeTemplateRef(ref);
    const contentPath = this._templateContentPath(normalized);
    const metaPath = this._templateMetaPath(normalized);
    const content = await readFile(contentPath, 'utf8');
    const currentVariables = this._extractVariables(content);
    const meta = await this._readTemplateMetadata(metaPath, {
      id: `${normalized.type}/${normalized.name}`,
      name: normalized.name,
      type: normalized.type,
      variables: currentVariables,
      version: 'unversioned',
      createdAt: null,
      updatedAt: null,
    });
    return {
      ...meta,
      variables: currentVariables,
      content,
    };
  }

  /**
   * 列出按类型目录保存的提示词模板。
   * @param {{type?:'system'|'role'|'task'|'tool'}} [options]
   * @returns {Promise<object[]>}
   */
  async listPromptTemplates(options = {}) {
    const types = options.type
      ? [this._normalizeTemplateType(options.type)]
      : Array.from(PROMPT_TEMPLATE_TYPES);
    const templates = [];
    for (const type of types) {
      const dir = this._assertInsidePromptsDir(path.join(this.promptsDir, type));
      const entries = await readdir(dir).catch(() => []);
      for (const entry of entries) {
        if (!entry.endsWith('.txt')) {
          continue;
        }
        const name = entry.slice(0, -4);
        const template = await this.loadPromptTemplate({ type, name });
        templates.push(template);
      }
    }
    return templates.sort((a, b) => a.id.localeCompare(b.id));
  }

  /**
   * 按模板引用动态读取并替换变量。
   * @param {string|{name:string,type:string}} ref
   * @param {Record<string, string|number|boolean|null|undefined>} variables
   * @returns {Promise<string>}
   */
  async renderPromptTemplate(ref, variables = {}) {
    const template = await this.loadPromptTemplate(ref);
    return this.renderTemplateContent(template.content, variables);
  }

  /**
   * 对任意提示词内容执行 {{variable}} 变量替换。
   * @param {string} content
   * @param {Record<string, string|number|boolean|null|undefined>} variables
   * @returns {string}
   */
  renderTemplateContent(content, variables = {}) {
    return String(content ?? '').replace(/\{\{\s*([A-Za-z0-9_.-]+)\s*\}\}/gu, (match, name) => {
      if (!Object.prototype.hasOwnProperty.call(variables, name)) {
        return match;
      }
      return String(variables[name] ?? '');
    });
  }

  /**
   * 使用拼接模板将系统预置提示词、角色提示词与任务内容装配为最终提示词。
   * @param {{base:string, composeTemplate:string, rolePrompt:string, taskText:string, workspace?:string}} parts
   * @returns {string} 最终提示词
   */
  compose(parts) {
    const { base, composeTemplate, rolePrompt, taskText, workspace } = parts;
    return this.renderTemplateContent(composeTemplate, {
      BASE: base ?? '',
      ROLE: rolePrompt ?? '',
      TASK: taskText ?? '',
      WORKSPACE: workspace ?? '',
    });
  }
}
