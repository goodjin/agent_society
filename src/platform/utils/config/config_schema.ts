/**
 * Configuration Schema Definition and Validation
 *
 * This module provides schema definitions and validation utilities for configuration management.
 * It supports type checking, constraint validation, and custom validators.
 *
 * @module config_schema
 */

/**
 * Represents a validation error with details about the invalid field
 */
export interface ValidationError {
  /** Path to the invalid field (e.g., "llm.apiKey") */
  path: string;
  /** Error message describing what went wrong */
  message: string;
  /** The invalid value that caused the error */
  value?: any;
  /** Expected type or constraint */
  expected?: string;
}

/**
 * Result of a configuration validation operation
 */
export interface ValidationResult {
  /** Whether the configuration is valid */
  valid: boolean;
  /** List of validation errors (empty if valid) */
  errors: ValidationError[];
}

/**
 * Base type for all schema definitions
 */
export type SchemaType =
  | 'string'
  | 'number'
  | 'boolean'
  | 'object'
  | 'array'
  | 'enum'
  | 'any';

/**
 * Base interface for all schema nodes
 */
export interface SchemaNode {
  /** Schema type */
  type: SchemaType;
  /** Whether this field is required (for object properties) */
  required?: boolean;
  /** Default value if not provided */
  default?: any;
  /** Human-readable description */
  description?: string;
}

/**
 * Schema for string values with optional constraints
 */
export interface StringSchema extends SchemaNode {
  type: 'string';
  /** Minimum length */
  minLength?: number;
  /** Maximum length */
  maxLength?: number;
  /** Regular expression pattern to match */
  pattern?: RegExp;
  /** Valid enum values (if type is enum) */
  enum?: string[];
  /** Custom validator function */
  validator?: (value: string) => boolean | string;
}

/**
 * Schema for numeric values with optional constraints
 */
export interface NumberSchema extends SchemaNode {
  type: 'number';
  /** Minimum value (inclusive) */
  min?: number;
  /** Maximum value (inclusive) */
  max?: number;
  /** Must be an integer */
  integer?: boolean;
  /** Valid enum values */
  enum?: number[];
  /** Custom validator function */
  validator?: (value: number) => boolean | string;
}

/**
 * Schema for boolean values
 */
export interface BooleanSchema extends SchemaNode {
  type: 'boolean';
}

/**
 * Schema for object values with nested properties
 */
export interface ObjectSchema extends SchemaNode {
  type: 'object';
  /** Property schemas */
  properties: Record<string, Schema>;
  /** Whether to allow additional properties not in schema */
  additionalProperties?: boolean | Schema;
  /** Minimum number of properties */
  minProperties?: number;
  /** Maximum number of properties */
  maxProperties?: number;
}

/**
 * Schema for array values with item constraints
 */
export interface ArraySchema extends SchemaNode {
  type: 'array';
  /** Schema for array items */
  items?: Schema;
  /** Minimum array length */
  minItems?: number;
  /** Maximum array length */
  maxItems?: number;
  /** Whether all items must be unique */
  uniqueItems?: boolean;
}

/**
 * Union type for all schema definitions
 */
export type Schema =
  | StringSchema
  | NumberSchema
  | BooleanSchema
  | ObjectSchema
  | ArraySchema;

/**
 * Configuration schema definition for the entire application
 */
export interface ConfigSchemaDefinition {
  /** Root schema object */
  schema: ObjectSchema;
  /** Schema version for migration support */
  version: string;
}

/**
 * LLM Service Configuration Schema
 */
export const llmServiceSchema: ObjectSchema = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      required: true,
      minLength: 1,
      maxLength: 100,
      pattern: /^[a-zA-Z0-9_-]+$/,
      description: 'Unique service identifier'
    },
    name: {
      type: 'string',
      required: true,
      minLength: 1,
      maxLength: 200,
      description: 'Human-readable service name'
    },
    baseURL: {
      type: 'string',
      required: true,
      pattern: /^https?:\/\/.+/,
      description: 'API base URL'
    },
    model: {
      type: 'string',
      required: true,
      minLength: 1,
      description: 'Model identifier'
    },
    apiKey: {
      type: 'string',
      required: true,
      minLength: 1,
      description: 'API authentication key'
    },
    maxConcurrentRequests: {
      type: 'number',
      required: false,
      min: 1,
      max: 100,
      integer: true,
      default: 3,
      description: 'Maximum concurrent API requests'
    },
    maxTokens: {
      type: 'number',
      required: false,
      min: 1,
      integer: true,
      description: 'Maximum tokens per request'
    },
    capabilities: {
      type: 'object',
      required: false,
      properties: {
        input: {
          type: 'array',
          required: false,
          items: { type: 'string' },
          default: ['text']
        },
        output: {
          type: 'array',
          required: false,
          items: { type: 'string' },
          default: ['text']
        }
      },
      description: 'Service capabilities'
    },
    capabilityTags: {
      type: 'array',
      required: false,
      items: { type: 'string' },
      description: 'Capability tags for service matching'
    },
    description: {
      type: 'string',
      required: false,
      maxLength: 1000,
      description: 'Service description'
    }
  }
};

/**
 * LLM Configuration Schema
 */
export const llmConfigSchema: ObjectSchema = {
  type: 'object',
  properties: {
    baseURL: {
      type: 'string',
      required: true,
      pattern: /^https?:\/\/.+/,
      description: 'LLM API base URL'
    },
    model: {
      type: 'string',
      required: true,
      minLength: 1,
      description: 'Model identifier'
    },
    apiKey: {
      type: 'string',
      required: true,
      minLength: 1,
      description: 'API authentication key'
    },
    maxConcurrentRequests: {
      type: 'number',
      required: false,
      min: 1,
      max: 100,
      integer: true,
      default: 3,
      description: 'Maximum concurrent requests'
    },
    maxTokens: {
      type: 'number',
      required: false,
      min: 1,
      integer: true,
      description: 'Maximum tokens per request'
    },
    capabilities: {
      type: 'object',
      required: false,
      properties: {
        input: {
          type: 'array',
          required: false,
          items: { type: 'string' },
          default: ['text']
        },
        output: {
          type: 'array',
          required: false,
          items: { type: 'string' },
          default: ['text']
        }
      }
    }
  }
};

/**
 * Data Directory Configuration Schema
 */
export const dataDirSchema: ObjectSchema = {
  type: 'object',
  properties: {
    id: {
      type: 'string',
      required: true,
      minLength: 1,
      maxLength: 100,
      pattern: /^[a-zA-Z0-9_-]+$/,
      description: 'Data directory identifier'
    },
    path: {
      type: 'string',
      required: true,
      minLength: 1,
      description: 'Directory path (relative or absolute)'
    },
    name: {
      type: 'string',
      required: false,
      maxLength: 200,
      description: 'Human-readable name'
    },
    description: {
      type: 'string',
      required: false,
      maxLength: 1000,
      description: 'Directory description'
    }
  }
};

/**
 * Application Configuration Schema
 */
export const appConfigSchema: ObjectSchema = {
  type: 'object',
  properties: {
    promptsDir: {
      type: 'string',
      required: true,
      minLength: 1,
      description: 'Prompts directory path'
    },
    artifactsDir: {
      type: 'string',
      required: true,
      minLength: 1,
      description: 'Artifacts directory path'
    },
    runtimeDir: {
      type: 'string',
      required: true,
      minLength: 1,
      description: 'Runtime state directory path'
    },
    maxSteps: {
      type: 'number',
      required: false,
      min: 1,
      max: 10000,
      integer: true,
      default: 200,
      description: 'Maximum execution steps'
    },
    maxToolRounds: {
      type: 'number',
      required: false,
      min: 1,
      max: 100000,
      integer: true,
      default: 20000,
      description: 'Maximum tool rounds'
    },
    httpPort: {
      type: 'number',
      required: false,
      min: 1,
      max: 65535,
      integer: true,
      default: 3000,
      description: 'HTTP server port'
    },
    enableHttp: {
      type: 'boolean',
      required: false,
      default: false,
      description: 'Enable HTTP server'
    },
    llm: {
      type: 'object',
      required: false,
      properties: llmConfigSchema.properties
    },
    loggingConfigPath: {
      type: 'string',
      required: false,
      description: 'Path to logging configuration'
    },
    dataDir: {
      type: 'string',
      required: false,
      description: 'Default data directory path'
    },
    dataDirs: {
      type: 'array',
      required: false,
      items: dataDirSchema,
      description: 'Multiple data directories'
    },
    modules: {
      type: 'object',
      required: false,
      properties: {},
      additionalProperties: true,
      description: 'Module configurations'
    },
    contextLimit: {
      type: 'number',
      required: false,
      min: 0,
      integer: true,
      description: 'Context token limit'
    },
    concurrency: {
      type: 'object',
      required: false,
      properties: {
        maxActiveChildrenPerAgent: {
          type: 'number',
          required: false,
          min: 1,
          max: 100,
          integer: true,
          description: 'Maximum number of child agents of one parent processing at the same time'
        }
      },
      description: 'Sub-agent concurrency limits'
    }
  }
};

/**
 * Complete Application Configuration Schema
 */
export const configSchemaDefinition: ConfigSchemaDefinition = {
  version: '1.0.0',
  schema: appConfigSchema
};

/**
 * Configuration Validator Class
 *
 * Validates configuration objects against schema definitions
 */
export class ConfigValidator {
  private schema: ObjectSchema;

  constructor(schema: ObjectSchema) {
    this.schema = schema;
  }

  /**
   * Validate a configuration object against the schema
   */
  validate(config: any, path: string = ''): ValidationResult {
    const errors: ValidationError[] = [];

    this.validateValue(config, this.schema, path, errors);

    return {
      valid: errors.length === 0,
      errors
    };
  }

  /**
   * Validate a single value against a schema
   */
  private validateValue(
    value: any,
    schema: Schema,
    path: string,
    errors: ValidationError[]
  ): void {
    // Handle undefined/null with required check
    if (value === undefined || value === null) {
      if (schema.required) {
        errors.push({
          path,
          message: 'Required field is missing',
          value,
          expected: schema.type
        });
      }
      return;
    }

    // Type-specific validation
    switch (schema.type) {
      case 'string':
        this.validateString(value, schema as StringSchema, path, errors);
        break;
      case 'number':
        this.validateNumber(value, schema as NumberSchema, path, errors);
        break;
      case 'boolean':
        this.validateBoolean(value, schema as BooleanSchema, path, errors);
        break;
      case 'object':
        this.validateObject(value, schema as ObjectSchema, path, errors);
        break;
      case 'array':
        this.validateArray(value, schema as ArraySchema, path, errors);
        break;
    }
  }

  /**
   * Validate string values
   */
  private validateString(
    value: any,
    schema: StringSchema,
    path: string,
    errors: ValidationError[]
  ): void {
    if (typeof value !== 'string') {
      errors.push({
        path,
        message: `Expected string, got ${typeof value}`,
        value,
        expected: 'string'
      });
      return;
    }

    const str = value as string;

    // Min length
    if (schema.minLength !== undefined && str.length < schema.minLength) {
      errors.push({
        path,
        message: `String length ${str.length} is less than minimum ${schema.minLength}`,
        value: str,
        expected: `length >= ${schema.minLength}`
      });
    }

    // Max length
    if (schema.maxLength !== undefined && str.length > schema.maxLength) {
      errors.push({
        path,
        message: `String length ${str.length} exceeds maximum ${schema.maxLength}`,
        value: str,
        expected: `length <= ${schema.maxLength}`
      });
    }

    // Pattern
    if (schema.pattern && !schema.pattern.test(str)) {
      errors.push({
        path,
        message: `String does not match required pattern`,
        value: str,
        expected: `pattern: ${schema.pattern.source}`
      });
    }

    // Enum
    if (schema.enum && !schema.enum.includes(str)) {
      errors.push({
        path,
        message: `Value "${str}" is not in allowed enum values`,
        value: str,
        expected: `one of: ${schema.enum.join(', ')}`
      });
    }

    // Custom validator
    if (schema.validator) {
      const result = schema.validator(str);
      if (result !== true) {
        errors.push({
          path,
          message: typeof result === 'string' ? result : 'Custom validation failed',
          value: str
        });
      }
    }
  }

  /**
   * Validate numeric values
   */
  private validateNumber(
    value: any,
    schema: NumberSchema,
    path: string,
    errors: ValidationError[]
  ): void {
    if (typeof value !== 'number' || isNaN(value)) {
      errors.push({
        path,
        message: `Expected number, got ${typeof value}`,
        value,
        expected: 'number'
      });
      return;
    }

    const num = value as number;

    // Integer check
    if (schema.integer && !Number.isInteger(num)) {
      errors.push({
        path,
        message: `Value must be an integer`,
        value: num,
        expected: 'integer'
      });
    }

    // Min value
    if (schema.min !== undefined && num < schema.min) {
      errors.push({
        path,
        message: `Value ${num} is less than minimum ${schema.min}`,
        value: num,
        expected: `>= ${schema.min}`
      });
    }

    // Max value
    if (schema.max !== undefined && num > schema.max) {
      errors.push({
        path,
        message: `Value ${num} exceeds maximum ${schema.max}`,
        value: num,
        expected: `<= ${schema.max}`
      });
    }

    // Enum
    if (schema.enum && !schema.enum.includes(num)) {
      errors.push({
        path,
        message: `Value ${num} is not in allowed enum values`,
        value: num,
        expected: `one of: ${schema.enum.join(', ')}`
      });
    }

    // Custom validator
    if (schema.validator) {
      const result = schema.validator(num);
      if (result !== true) {
        errors.push({
          path,
          message: typeof result === 'string' ? result : 'Custom validation failed',
          value: num
        });
      }
    }
  }

  /**
   * Validate boolean values
   */
  private validateBoolean(
    value: any,
    schema: BooleanSchema,
    path: string,
    errors: ValidationError[]
  ): void {
    if (typeof value !== 'boolean') {
      errors.push({
        path,
        message: `Expected boolean, got ${typeof value}`,
        value,
        expected: 'boolean'
      });
    }
  }

  /**
   * Validate object values
   */
  private validateObject(
    value: any,
    schema: ObjectSchema,
    path: string,
    errors: ValidationError[]
  ): void {
    if (typeof value !== 'object' || Array.isArray(value) || value === null) {
      errors.push({
        path,
        message: `Expected object, got ${typeof value}`,
        value,
        expected: 'object'
      });
      return;
    }

    const obj = value as Record<string, any>;
    const properties = schema.properties || {};

    // Check min properties
    if (schema.minProperties !== undefined && Object.keys(obj).length < schema.minProperties) {
      errors.push({
        path,
        message: `Object has ${Object.keys(obj).length} properties, minimum is ${schema.minProperties}`,
        value: obj,
        expected: `>= ${schema.minProperties} properties`
      });
    }

    // Check max properties
    if (schema.maxProperties !== undefined && Object.keys(obj).length > schema.maxProperties) {
      errors.push({
        path,
        message: `Object has ${Object.keys(obj).length} properties, maximum is ${schema.maxProperties}`,
        value: obj,
        expected: `<= ${schema.maxProperties} properties`
      });
    }

    // Validate each property
    for (const [propName, propSchema] of Object.entries(properties)) {
      const propPath = path ? `${path}.${propName}` : propName;
      this.validateValue(obj[propName], propSchema as Schema, propPath, errors);
    }

    // Check for additional properties
    if (schema.additionalProperties === false) {
      for (const propName of Object.keys(obj)) {
        if (!properties[propName]) {
          errors.push({
            path: path ? `${path}.${propName}` : propName,
            message: `Additional property "${propName}" is not allowed`,
            value: obj[propName]
          });
        }
      }
    }
  }

  /**
   * Validate array values
   */
  private validateArray(
    value: any,
    schema: ArraySchema,
    path: string,
    errors: ValidationError[]
  ): void {
    if (!Array.isArray(value)) {
      errors.push({
        path,
        message: `Expected array, got ${typeof value}`,
        value,
        expected: 'array'
      });
      return;
    }

    const arr = value as any[];

    // Min items
    if (schema.minItems !== undefined && arr.length < schema.minItems) {
      errors.push({
        path,
        message: `Array has ${arr.length} items, minimum is ${schema.minItems}`,
        value: arr,
        expected: `>= ${schema.minItems} items`
      });
    }

    // Max items
    if (schema.maxItems !== undefined && arr.length > schema.maxItems) {
      errors.push({
        path,
        message: `Array has ${arr.length} items, maximum is ${schema.maxItems}`,
        value: arr,
        expected: `<= ${schema.maxItems} items`
      });
    }

    // Unique items
    if (schema.uniqueItems) {
      const unique = new Set(arr.map(item => JSON.stringify(item)));
      if (unique.size !== arr.length) {
        errors.push({
          path,
          message: 'Array contains duplicate items',
          value: arr,
          expected: 'unique items'
        });
      }
    }

    // Validate each item
    if (schema.items) {
      arr.forEach((item, index) => {
        const itemPath = `${path}[${index}]`;
        this.validateValue(item, schema.items!, itemPath, errors);
      });
    }
  }
}

/**
 * Create a validator for the main application configuration
 */
export function createAppConfigValidator(): ConfigValidator {
  return new ConfigValidator(appConfigSchema);
}

/**
 * Create a validator for LLM service configuration
 */
export function createLlmServiceValidator(): ConfigValidator {
  return new ConfigValidator(llmServiceSchema);
}

/**
 * Create a validator for LLM configuration
 */
export function createLlmConfigValidator(): ConfigValidator {
  return new ConfigValidator(llmConfigSchema);
}
