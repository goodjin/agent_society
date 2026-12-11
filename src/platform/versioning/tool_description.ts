// @ts-nocheck
/**
 * 工具描述规范化模块
 *
 * 【职责】
 * - 定义标准化的工具描述 Schema
 * - 提供描述验证功能
 * - 支持从代码生成描述
 * - 管理描述模板
 *
 * 【设计原则】
 * - 描述格式统一规范
 * - 支持多语言描述
 * - 提供灵活的验证规则
 * - 支持自动文档生成
 */

import { ToolVersion, stringifyVersion } from './tool_versioning.js';

/**
 * 参数约束类型
 */
export type ParameterConstraint =
  | 'min'
  | 'max'
  | 'minLength'
  | 'maxLength'
  | 'pattern'
  | 'enum';

/**
 * 参数约束
 */
export interface ParameterConstraintValue {
  /** 约束类型 */
  type: ParameterConstraint;
  /** 约束值 */
  value: any;
  /** 约束描述 */
  description?: string;
}

/**
 * 工具参数定义
 */
export interface ToolParameter {
  /** 参数名称 */
  name: string;
  /** 参数类型 */
  type: 'string' | 'number' | 'boolean' | 'object' | 'array' | 'any';
  /** 是否必需 */
  required: boolean;
  /** 参数描述 */
  description: string;
  /** 默认值 */
  defaultValue?: any;
  /** 参数约束 */
  constraints?: ParameterConstraintValue[];
  /** 示例值 */
  example?: any;
}

/**
 * 工具示例
 */
export interface ToolExample {
  /** 示例标题 */
  title: string;
  /** 示例描述 */
  description?: string;
  /** 示例代码 */
  code: string;
  /** 示例输入 */
  input?: Record<string, any>;
  /** 示例输出 */
  output?: any;
  /** 示例版本 */
  version?: string;
}

/**
 * 工具变更日志条目
 */
export interface ChangelogEntry {
  /** 版本 */
  version: string;
  /** 变更日期 */
  date: string;
  /** 变更类型 */
  type: 'added' | 'changed' | 'deprecated' | 'removed' | 'fixed' | 'security';
  /** 变更描述 */
  description: string;
  /** 影响说明 */
  impact?: string;
}

/**
 * 标准化工具描述
 */
export interface StandardizedToolDescription {
  // ===== 基本信息 =====
  /** 工具名称 */
  name: string;
  /** 工具版本 */
  version: string;
  /** 工具分类 */
  category: string;
  /** 是否已废弃 */
  deprecated?: boolean;
  /** 废弃后替代版本 */
  deprecatedBy?: string;
  /** 废弃日期 */
  deprecatedAt?: string;

  // ===== 描述信息 =====
  /** 简短描述 (1-2句话) */
  description: string;
  /** 详细描述 */
  detailedDescription?: string;
  /** 使用场景 */
  usage?: string;
  /** 与其他工具的区别 */
  vs?: string;

  // ===== 参数信息 =====
  /** 参数列表 */
  parameters: ToolParameter[];
  /** 返回值类型 */
  returnType: string;
  /** 返回值描述 */
  returnDescription?: string;

  // ===== 示例 =====
  /** 使用示例 */
  examples: ToolExample[];

  // ===== 元数据 =====
  /** 标签 */
  tags: string[];
  /** 作者 */
  author?: string;
  /** 创建时间 */
  createdAt: string;
  /** 更新时间 */
  updatedAt: string;
  /** 变更日志 */
  changelog?: ChangelogEntry[];

  // ===== 兼容性 =====
  /** 最低兼容版本 */
  minCompatibleVersion?: string;
  /** 最高兼容版本 */
  maxCompatibleVersion?: string;
  /** 迁移指南 */
  migrationGuide?: string;

  // ===== 权限和安全 =====
  /** 权限级别 */
  permission?: 'public' | 'private' | 'restricted';
  /** 是否危险操作 */
  dangerous?: boolean;
  /** 风险提示 */
  riskWarning?: string;

  // ===== 最佳实践 =====
  /** 最佳实践 */
  bestPractices?: string[];
  /** 常见错误 */
  commonMistakes?: string[];
  /** 性能注意事项 */
  performanceNotes?: string[];
}

/**
 * 描述验证结果
 */
export interface ValidationResult {
  /** 是否有效 */
  valid: boolean;
  /** 错误列表 */
  errors: ValidationError[];
  /** 警告列表 */
  warnings: ValidationWarning[];
}

/**
 * 验证错误
 */
export interface ValidationError {
  /** 错误路径 (JSON pointer) */
  path: string;
  /** 错误消息 */
  message: string;
  /** 错误代码 */
  code: string;
}

/**
 * 验证警告
 */
export interface ValidationWarning {
  /** 警告路径 */
  path: string;
  /** 警告消息 */
  message: string;
  /** 警告代码 */
  code: string;
}

/**
 * 描述模板变量
 */
export interface TemplateVariables {
  /** 工具名称 */
  name: string;
  /** 版本 */
  version: string;
  /** 描述 */
  description: string;
  /** 参数列表 */
  parameters: ToolParameter[];
  /** 返回值类型 */
  returnType: string;
  /** 示例列表 */
  examples: ToolExample[];
  /** 自定义变量 */
  [key: string]: any;
}

/**
 * 描述模板
 */
export interface DescriptionTemplate {
  /** 模板名称 */
  name: string;
  /** 模板内容 */
  content: string;
  /** 模板描述 */
  description?: string;
}

/**
 * 工具描述验证器
 */
export class ToolDescriptionValidator {
  /**
   * 验证工具描述
   *
   * @param desc - 工具描述
   * @returns 验证结果
   */
  validate(desc: StandardizedToolDescription): ValidationResult {
    const errors: ValidationError[] = [];
    const warnings: ValidationWarning[] = [];

    // 验证基本信息
    this.validateBasicInfo(desc, errors, warnings);

    // 验证参数
    this.validateParameters(desc, errors, warnings);

    // 验证示例
    this.validateExamples(desc, errors, warnings);

    // 验证元数据
    this.validateMetadata(desc, errors, warnings);

    return {
      valid: errors.length === 0,
      errors,
      warnings
    };
  }

  /**
   * 验证基本信息
   */
  private validateBasicInfo(
    desc: StandardizedToolDescription,
    errors: ValidationError[],
    warnings: ValidationWarning[]
  ): void {
    if (!desc.name) {
      errors.push({
        path: '/name',
        message: '工具名称不能为空',
        code: 'NAME_REQUIRED'
      });
    }

    if (!desc.version) {
      errors.push({
        path: '/version',
        message: '版本号不能为空',
        code: 'VERSION_REQUIRED'
      });
    } else {
      try {
        // 验证版本格式
        const versionRegex = /^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?(\+[a-zA-Z0-9.-]+)?$/;
        if (!versionRegex.test(desc.version)) {
          errors.push({
            path: '/version',
            message: `版本号格式无效: ${desc.version}`,
            code: 'INVALID_VERSION_FORMAT'
          });
        }
      } catch {
        // 忽略版本解析错误，只检查格式
      }
    }

    if (!desc.description) {
      errors.push({
        path: '/description',
        message: '工具描述不能为空',
        code: 'DESCRIPTION_REQUIRED'
      });
    } else if (desc.description.length > 200) {
      warnings.push({
        path: '/description',
        message: '简短描述建议不超过200字',
        code: 'DESCRIPTION_TOO_LONG'
      });
    }
  }

  /**
   * 验证参数
   */
  private validateParameters(
    desc: StandardizedToolDescription,
    errors: ValidationError[],
    warnings: ValidationWarning[]
  ): void {
    if (!Array.isArray(desc.parameters)) {
      errors.push({
        path: '/parameters',
        message: '参数必须是数组',
        code: 'INVALID_PARAMETERS_TYPE'
      });
      return;
    }

    const paramNames = new Set<string>();

    for (let i = 0; i < desc.parameters.length; i++) {
      const param = desc.parameters[i];
      const path = `/parameters/${i}`;

      if (!param.name) {
        errors.push({
          path: `${path}/name`,
          message: '参数名称不能为空',
          code: 'PARAM_NAME_REQUIRED'
        });
        continue;
      }

      // 检查参数名重复
      if (paramNames.has(param.name)) {
        errors.push({
          path: `${path}/name`,
          message: `参数名重复: ${param.name}`,
          code: 'DUPLICATE_PARAM_NAME'
        });
      }
      paramNames.add(param.name);

      // 验证参数类型
      const validTypes = ['string', 'number', 'boolean', 'object', 'array', 'any'];
      if (!validTypes.includes(param.type)) {
        errors.push({
          path: `${path}/type`,
          message: `无效的参数类型: ${param.type}`,
          code: 'INVALID_PARAM_TYPE'
        });
      }

      // 验证必需参数有默认值警告
      if (param.required && param.defaultValue !== undefined) {
        warnings.push({
          path: `${path}/defaultValue`,
          message: '必需参数通常不需要默认值',
          code: 'REQUIRED_PARAM_WITH_DEFAULT'
        });
      }

      // 验证约束
      if (param.constraints) {
        this.validateParameterConstraints(param, path, errors, warnings);
      }
    }
  }

  /**
   * 验证参数约束
   */
  private validateParameterConstraints(
    param: ToolParameter,
    paramPath: string,
    errors: ValidationError[],
    warnings: ValidationWarning[]
  ): void {
    for (const constraint of param.constraints || []) {
      const constraintPath = `${paramPath}/constraints/${constraint.type}`;

      switch (constraint.type) {
        case 'min':
        case 'max':
          if (typeof constraint.value !== 'number') {
            errors.push({
              path: constraintPath,
              message: `${constraint.type} 约束值必须是数字`,
              code: 'INVALID_CONSTRAINT_VALUE'
            });
          }
          break;

        case 'minLength':
        case 'maxLength':
          if (typeof constraint.value !== 'number' || constraint.value < 0) {
            errors.push({
              path: constraintPath,
              message: `${constraint.type} 约束值必须是非负数`,
              code: 'INVALID_CONSTRAINT_VALUE'
            });
          }
          break;

        case 'pattern':
          if (typeof constraint.value !== 'string') {
            errors.push({
              path: constraintPath,
              message: 'pattern 约束值必须是字符串',
              code: 'INVALID_CONSTRAINT_VALUE'
            });
          }
          break;

        case 'enum':
          if (!Array.isArray(constraint.value)) {
            errors.push({
              path: constraintPath,
              message: 'enum 约束值必须是数组',
              code: 'INVALID_CONSTRAINT_VALUE'
            });
          }
          break;
      }
    }
  }

  /**
   * 验证示例
   */
  private validateExamples(
    desc: StandardizedToolDescription,
    errors: ValidationError[],
    warnings: ValidationWarning[]
  ): void {
    if (!Array.isArray(desc.examples)) {
      errors.push({
        path: '/examples',
        message: '示例必须是数组',
        code: 'INVALID_EXAMPLES_TYPE'
      });
      return;
    }

    if (desc.examples.length === 0) {
      warnings.push({
        path: '/examples',
        message: '建议提供至少一个使用示例',
        code: 'NO_EXAMPLES'
      });
    }

    for (let i = 0; i < desc.examples.length; i++) {
      const example = desc.examples[i];
      const path = `/examples/${i}`;

      if (!example.code) {
        errors.push({
          path: `${path}/code`,
          message: '示例代码不能为空',
          code: 'EXAMPLE_CODE_REQUIRED'
        });
      }
    }
  }

  /**
   * 验证元数据
   */
  private validateMetadata(
    desc: StandardizedToolDescription,
    errors: ValidationError[],
    warnings: ValidationWarning[]
  ): void {
    if (!desc.createdAt) {
      warnings.push({
        path: '/createdAt',
        message: '缺少创建时间',
        code: 'NO_CREATED_AT'
      });
    }

    if (!desc.tags || desc.tags.length === 0) {
      warnings.push({
        path: '/tags',
        message: '建议添加标签以便分类和搜索',
        code: 'NO_TAGS'
      });
    }

    if (desc.deprecated && !desc.deprecatedBy) {
      warnings.push({
        path: '/deprecatedBy',
        message: '废弃工具建议指定替代版本',
        code: 'DEPRECATED_NO_ALTERNATIVE'
      });
    }
  }
}

/**
 * 工具描述生成器
 */
export class ToolDescriptionGenerator {
  private templates: Map<string, DescriptionTemplate> = new Map();

  constructor() {
    this.registerDefaultTemplates();
  }

  /**
   * 注册描述模板
   */
  registerTemplate(template: DescriptionTemplate): void {
    this.templates.set(template.name, template);
  }

  /**
   * 生成 Markdown 格式的工具描述文档
   *
   * @param desc - 工具描述
   * @returns Markdown 文档
   */
  generateMarkdown(desc: StandardizedToolDescription): string {
    const lines: string[] = [];

    // 标题
    lines.push(`# ${desc.name} (v${desc.version})`);
    lines.push('');

    // 废弃标记
    if (desc.deprecated) {
      lines.push('> **⚠️ 已废弃**');
      if (desc.deprecatedBy) {
        lines.push(`> 请使用版本 ${desc.deprecatedBy}`);
      }
      if (desc.deprecatedAt) {
        lines.push(`> 废弃日期: ${desc.deprecatedAt}`);
      }
      lines.push('');
    }

    // 描述
    lines.push('## 描述');
    lines.push(desc.description);
    lines.push('');

    if (desc.detailedDescription) {
      lines.push(desc.detailedDescription);
      lines.push('');
    }

    // 使用场景
    if (desc.usage) {
      lines.push('## 使用场景');
      lines.push(desc.usage);
      lines.push('');
    }

    // 与其他工具的区别
    if (desc.vs) {
      lines.push('## 与其他工具的区别');
      lines.push(desc.vs);
      lines.push('');
    }

    // 参数
    if (desc.parameters.length > 0) {
      lines.push('## 参数');
      lines.push('');

      for (const param of desc.parameters) {
        const required = param.required ? '**必需**' : '可选';
        lines.push(`### ${param.name}`);
        lines.push(`- **类型**: \`${param.type}\``);
        lines.push(`- **必需**: ${required}`);

        if (param.description) {
          lines.push(`- **描述**: ${param.description}`);
        }

        if (param.defaultValue !== undefined) {
          lines.push(`- **默认值**: \`${JSON.stringify(param.defaultValue)}\``);
        }

        if (param.constraints && param.constraints.length > 0) {
          lines.push('- **约束**:');
          for (const constraint of param.constraints) {
            lines.push(`  - ${constraint.type}: ${constraint.value}`);
            if (constraint.description) {
              lines.push(`    - ${constraint.description}`);
            }
          }
        }

        if (param.example !== undefined) {
          lines.push(`- **示例**: \`${JSON.stringify(param.example)}\``);
        }

        lines.push('');
      }
    }

    // 返回值
    lines.push('## 返回值');
    lines.push(`**类型**: \`${desc.returnType}\``);
    if (desc.returnDescription) {
      lines.push('');
      lines.push(desc.returnDescription);
    }
    lines.push('');

    // 示例
    if (desc.examples.length > 0) {
      lines.push('## 示例');
      lines.push('');

      for (const example of desc.examples) {
        if (example.title) {
          lines.push(`### ${example.title}`);
        }
        if (example.description) {
          lines.push(example.description);
        }
        lines.push('');
        lines.push('```typescript');
        lines.push(example.code);
        lines.push('```');
        lines.push('');
      }
    }

    // 最佳实践
    if (desc.bestPractices && desc.bestPractices.length > 0) {
      lines.push('## 最佳实践');
      for (const practice of desc.bestPractices) {
        lines.push(`- ${practice}`);
      }
      lines.push('');
    }

    // 常见错误
    if (desc.commonMistakes && desc.commonMistakes.length > 0) {
      lines.push('## 常见错误');
      for (const mistake of desc.commonMistakes) {
        lines.push(`- ${mistake}`);
      }
      lines.push('');
    }

    // 变更日志
    if (desc.changelog && desc.changelog.length > 0) {
      lines.push('## 变更日志');
      lines.push('');

      for (const entry of desc.changelog) {
        const emoji = this.getChangelogEmoji(entry.type);
        lines.push(`### ${stringifyVersion(parseVersion(entry.version))} (${entry.date})`);
        lines.push(`${emoji} **${entry.type}**: ${entry.description}`);
        if (entry.impact) {
          lines.push(`> ${entry.impact}`);
        }
        lines.push('');
      }
    }

    // 标签
    if (desc.tags && desc.tags.length > 0) {
      lines.push('## 标签');
      lines.push(desc.tags.map(tag => `\`${tag}\``).join(' '));
      lines.push('');
    }

    return lines.join('\n');
  }

  /**
   * 获取变更日志类型的表情符号
   */
  private getChangelogEmoji(type: ChangelogEntry['type']): string {
    const emojis: Record<ChangelogEntry['type'], string> = {
      added: '✨',
      changed: '🔄',
      deprecated: '⚠️',
      removed: '🗑️',
      fixed: '🐛',
      security: '🔒'
    };
    return emojis[type] || '📝';
  }

  /**
   * 从 JSON Schema 生成工具描述
   *
   * @param name - 工具名称
   * @param schema - JSON Schema
   * @param version - 版本号
   * @returns 工具描述
   */
  generateFromJSONSchema(
    name: string,
    schema: any,
    version: string = '1.0.0'
  ): StandardizedToolDescription {
    const parameters: ToolParameter[] = [];

    if (schema.properties) {
      for (const [paramName, paramSchema] of Object.entries(schema.properties)) {
        const param = paramSchema as any;
        parameters.push({
          name: paramName,
          type: param.type || 'any',
          required: schema.required?.includes(paramName) || false,
          description: param.description || '',
          defaultValue: param.default
        });
      }
    }

    return {
      name,
      version,
      category: 'generated',
      description: schema.description || 'Auto-generated tool description',
      parameters,
      returnType: 'any',
      examples: [],
      tags: ['generated'],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString()
    };
  }

  /**
   * 注册默认模板
   */
  private registerDefaultTemplates(): void {
    // Markdown 模板
    this.registerTemplate({
      name: 'markdown',
      description: '标准 Markdown 格式工具文档',
      content: `# {{name}} (v{{version}})

{{description}}

## 参数

{{#each parameters}}
### {{name}}
- **类型**: \`{{type}}\`
- **必需**: {{#if required}}是{{else}}否{{/if}}
- **描述**: {{description}}

{{/each}}

## 返回值

**类型**: \`{{returnType}}\`

## 示例

{{#each examples}}
### {{title}}

\`\`\`typescript
{{code}}
\`\`\`

{{/each}}`
    });
  }
}

/**
 * 解析版本字符串 (辅助函数)
 */
function parseVersion(versionString: string): any {
  // 简化实现，实际应使用 tool_versioning.ts 中的 parseVersion
  const parts = versionString.split('-')[0].split('+')[0].split('.');
  return {
    major: parseInt(parts[0] || '0', 10),
    minor: parseInt(parts[1] || '0', 10),
    patch: parseInt(parts[2] || '0', 10)
  };
}
