// @ts-nocheck
/**
 * 工具描述规范化单元测试
 */

import { describe, it, expect, beforeEach } from 'bun:test';
import {
  ToolDescriptionValidator,
  ToolDescriptionGenerator,
  StandardizedToolDescription,
  ToolParameter,
  ToolExample
} from '../../src/platform/versioning/tool_description';
import { parseVersion } from '../../src/platform/versioning/tool_versioning';

describe('ToolDescriptionValidator', () => {
  let validator: ToolDescriptionValidator;

  beforeEach(() => {
    validator = new ToolDescriptionValidator();
  });

  describe('validate', () => {
    const validDescription: StandardizedToolDescription = {
      name: 'test_tool',
      version: '1.0.0',
      category: 'test',
      description: 'A test tool',
      parameters: [
        {
          name: 'param1',
          type: 'string',
          required: true,
          description: 'First parameter'
        }
      ],
      returnType: 'string',
      examples: [
        {
          title: 'Example 1',
          code: 'test_tool({ param1: "value" })'
        }
      ],
      tags: ['test', 'example'],
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z'
    };

    it('should validate valid description', () => {
      const result = validator.validate(validDescription);
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject description without name', () => {
      const desc = { ...validDescription, name: '' };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'NAME_REQUIRED')).toBe(true);
    });

    it('should reject description without version', () => {
      const desc = { ...validDescription, version: '' };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'VERSION_REQUIRED')).toBe(true);
    });

    it('should reject invalid version format', () => {
      const desc = { ...validDescription, version: 'invalid' };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'INVALID_VERSION_FORMAT')).toBe(true);
    });

    it('should reject description without description', () => {
      const desc = { ...validDescription, description: '' };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'DESCRIPTION_REQUIRED')).toBe(true);
    });

    it('should warn about long description', () => {
      const longDesc = 'A'.repeat(201);
      const desc = { ...validDescription, description: longDesc };
      const result = validator.validate(desc);

      expect(result.warnings.some(w => w.code === 'DESCRIPTION_TOO_LONG')).toBe(true);
    });

    it('should reject non-array parameters', () => {
      const desc = { ...validDescription, parameters: 'invalid' as any };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'INVALID_PARAMETERS_TYPE')).toBe(true);
    });

    it('should reject parameter without name', () => {
      const params: ToolParameter[] = [{ name: '', type: 'string', required: true, description: '' }];
      const desc = { ...validDescription, parameters: params };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'PARAM_NAME_REQUIRED')).toBe(true);
    });

    it('should detect duplicate parameter names', () => {
      const params: ToolParameter[] = [
        { name: 'param1', type: 'string', required: true, description: '' },
        { name: 'param1', type: 'number', required: false, description: '' }
      ];
      const desc = { ...validDescription, parameters: params };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'DUPLICATE_PARAM_NAME')).toBe(true);
    });

    it('should reject invalid parameter type', () => {
      const params: ToolParameter[] = [
        { name: 'param1', type: 'invalid' as any, required: true, description: '' }
      ];
      const desc = { ...validDescription, parameters: params };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'INVALID_PARAM_TYPE')).toBe(true);
    });

    it('should warn about required parameter with default value', () => {
      const params: ToolParameter[] = [
        { name: 'param1', type: 'string', required: true, description: '', defaultValue: 'default' }
      ];
      const desc = { ...validDescription, parameters: params };
      const result = validator.validate(desc);

      expect(result.warnings.some(w => w.code === 'REQUIRED_PARAM_WITH_DEFAULT')).toBe(true);
    });

    it('should reject non-array examples', () => {
      const desc = { ...validDescription, examples: 'invalid' as any };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'INVALID_EXAMPLES_TYPE')).toBe(true);
    });

    it('should warn about missing examples', () => {
      const desc = { ...validDescription, examples: [] };
      const result = validator.validate(desc);

      expect(result.warnings.some(w => w.code === 'NO_EXAMPLES')).toBe(true);
    });

    it('should reject example without code', () => {
      const examples: ToolExample[] = [{ title: 'Example 1', code: '' }];
      const desc = { ...validDescription, examples };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'EXAMPLE_CODE_REQUIRED')).toBe(true);
    });

    it('should warn about missing created_at', () => {
      const desc = { ...validDescription, createdAt: '' };
      const result = validator.validate(desc);

      expect(result.warnings.some(w => w.code === 'NO_CREATED_AT')).toBe(true);
    });

    it('should warn about missing tags', () => {
      const desc = { ...validDescription, tags: [] };
      const result = validator.validate(desc);

      expect(result.warnings.some(w => w.code === 'NO_TAGS')).toBe(true);
    });

    it('should warn about deprecated tool without alternative', () => {
      const desc = { ...validDescription, deprecated: true };
      const result = validator.validate(desc);

      expect(result.warnings.some(w => w.code === 'DEPRECATED_NO_ALTERNATIVE')).toBe(true);
    });

    it('should validate parameter constraints', () => {
      const params: ToolParameter[] = [
        {
          name: 'param1',
          type: 'number',
          required: true,
          description: '',
          constraints: [
            { type: 'min', value: 'invalid' as any }
          ]
        }
      ];
      const desc = { ...validDescription, parameters: params };
      const result = validator.validate(desc);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.code === 'INVALID_CONSTRAINT_VALUE')).toBe(true);
    });
  });
});

describe('ToolDescriptionGenerator', () => {
  let generator: ToolDescriptionGenerator;

  beforeEach(() => {
    generator = new ToolDescriptionGenerator();
  });

  describe('generateMarkdown', () => {
    const description: StandardizedToolDescription = {
      name: 'test_tool',
      version: '1.0.0',
      category: 'test',
      description: 'A test tool for testing',
      detailedDescription: 'This is a more detailed description',
      usage: 'Use this tool for testing purposes',
      parameters: [
        {
          name: 'param1',
          type: 'string',
          required: true,
          description: 'First parameter',
          example: 'example value'
        },
        {
          name: 'param2',
          type: 'number',
          required: false,
          description: 'Second parameter',
          defaultValue: 42,
          constraints: [
            { type: 'min', value: 0, description: 'Must be non-negative' },
            { type: 'max', value: 100 }
          ]
        }
      ],
      returnType: 'string',
      returnDescription: 'Returns a string result',
      examples: [
        {
          title: 'Basic Example',
          description: 'A basic usage example',
          code: 'test_tool({ param1: "value" })',
          input: { param1: 'value' },
          output: 'result'
        }
      ],
      tags: ['test', 'example'],
      author: 'Test Author',
      createdAt: '2024-01-01T00:00:00Z',
      updatedAt: '2024-01-01T00:00:00Z',
      bestPractices: ['Always use param1', 'Check return value'],
      commonMistakes: ['Forgetting param1', 'Using wrong type'],
      changelog: [
        {
          version: '1.0.0',
          date: '2024-01-01',
          type: 'added',
          description: 'Initial release'
        },
        {
          version: '0.9.0',
          date: '2023-12-01',
          type: 'changed',
          description: 'Breaking change',
          impact: 'Update your code'
        }
      ]
    };

    it('should generate markdown document', () => {
      const markdown = generator.generateMarkdown(description);

      expect(markdown).toContain('# test_tool (v1.0.0)');
      expect(markdown).toContain('## 描述');
      expect(markdown).toContain('A test tool for testing');
      expect(markdown).toContain('This is a more detailed description');
      expect(markdown).toContain('## 使用场景');
      expect(markdown).toContain('## 参数');
      expect(markdown).toContain('### param1');
      expect(markdown).toContain('### param2');
      expect(markdown).toContain('## 返回值');
      expect(markdown).toContain('## 示例');
      expect(markdown).toContain('## 最佳实践');
      expect(markdown).toContain('## 常见错误');
      expect(markdown).toContain('## 变更日志');
    });

    it('should include deprecation warning', () => {
      const desc = {
        ...description,
        deprecated: true,
        deprecatedBy: '2.0.0',
        deprecatedAt: '2024-01-01T00:00:00Z'
      };
      const markdown = generator.generateMarkdown(desc);

      expect(markdown).toContain('⚠️');
      expect(markdown).toContain('已废弃');
      expect(markdown).toContain('2.0.0');
    });

    it('should render parameters correctly', () => {
      const markdown = generator.generateMarkdown(description);

      expect(markdown).toContain('**必需**');
      expect(markdown).toContain('可选');
      expect(markdown).toContain('`string`');
      expect(markdown).toContain('`number`');
      expect(markdown).toContain('`42`');
      expect(markdown).toContain('`"example value"`');
      expect(markdown).toContain('min: 0');
      expect(markdown).toContain('Must be non-negative');
    });

    it('should render examples correctly', () => {
      const markdown = generator.generateMarkdown(description);

      expect(markdown).toContain('### Basic Example');
      expect(markdown).toContain('A basic usage example');
      expect(markdown).toContain('```typescript');
      expect(markdown).toContain('test_tool({ param1: "value" })');
    });

    it('should render changelog correctly', () => {
      const markdown = generator.generateMarkdown(description);

      expect(markdown).toContain('### 1.0.0 (2024-01-01)');
      expect(markdown).toContain('### 0.9.0 (2023-12-01)');
      expect(markdown).toContain('✨');
      expect(markdown).toContain('🔄');
      expect(markdown).toContain('> Update your code');
    });
  });

  describe('generateFromJSONSchema', () => {
    it('should generate description from JSON schema', () => {
      const schema = {
        type: 'object',
        description: 'A generated tool',
        properties: {
          param1: {
            type: 'string',
            description: 'First parameter',
            default: 'default'
          },
          param2: {
            type: 'number'
          }
        },
        required: ['param1']
      };

      const desc = generator.generateFromJSONSchema('generated_tool', schema, '1.0.0');

      expect(desc.name).toBe('generated_tool');
      expect(desc.version).toBe('1.0.0');
      expect(desc.description).toBe('A generated tool');
      expect(desc.parameters).toHaveLength(2);
      expect(desc.parameters[0].name).toBe('param1');
      expect(desc.parameters[0].required).toBe(true);
      expect(desc.parameters[0].defaultValue).toBe('default');
      expect(desc.parameters[1].name).toBe('param2');
      expect(desc.parameters[1].required).toBe(false);
    });
  });
});
