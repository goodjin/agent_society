/**
 * Primitive parameter validators
 *
 * Provides runtime type checking and validation for primitive operations.
 * Ensures type safety and provides clear error messages.
 *
 * @module utils/validation/primitive_validators
 */

/**
 * Validation error class
 */
export class ValidationError extends Error {
  constructor(
    message: string,
    public readonly field?: string,
    public readonly value?: unknown
  ) {
    super(message);
    this.name = 'ValidationError';
  }
}

/**
 * Validation result
 */
export interface ValidationResult {
  valid: boolean;
  errors: ValidationError[];
}

/**
 * String validation options
 */
export interface StringValidationOptions {
  minLength?: number;
  maxLength?: number;
  pattern?: RegExp;
  allowedValues?: string[];
  notEmpty?: boolean;
}

/**
 * Number validation options
 */
export interface NumberValidationOptions {
  min?: number;
  max?: number;
  integer?: boolean;
  positive?: boolean;
}

/**
 * Object validation options
 */
export interface ObjectValidationOptions {
  required?: string[];
  allowExtra?: boolean;
}

/**
 * Validate a string value
 */
export function validateString(
  value: unknown,
  fieldName: string = 'value',
  options: StringValidationOptions = {}
): ValidationResult {
  const errors: ValidationError[] = [];

  // Type check
  if (typeof value !== 'string') {
    errors.push(
      new ValidationError(
        `${fieldName} must be a string`,
        fieldName,
        value
      )
    );
    return { valid: false, errors };
  }

  const str = value as string;

  // Not empty check
  if (options.notEmpty && str.trim().length === 0) {
    errors.push(
      new ValidationError(
        `${fieldName} cannot be empty`,
        fieldName,
        value
      )
    );
  }

  // Min length
  if (options.minLength !== undefined && str.length < options.minLength) {
    errors.push(
      new ValidationError(
        `${fieldName} must be at least ${options.minLength} characters`,
        fieldName,
        value
      )
    );
  }

  // Max length
  if (options.maxLength !== undefined && str.length > options.maxLength) {
    errors.push(
      new ValidationError(
        `${fieldName} must be at most ${options.maxLength} characters`,
        fieldName,
        value
      )
    );
  }

  // Pattern match
  if (options.pattern && !options.pattern.test(str)) {
    errors.push(
      new ValidationError(
        `${fieldName} does not match required pattern`,
        fieldName,
        value
      )
    );
  }

  // Allowed values
  if (
    options.allowedValues &&
    !options.allowedValues.includes(str)
  ) {
    errors.push(
      new ValidationError(
        `${fieldName} must be one of: ${options.allowedValues.join(', ')}`,
        fieldName,
        value
      )
    );
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate a number value
 */
export function validateNumber(
  value: unknown,
  fieldName: string = 'value',
  options: NumberValidationOptions = {}
): ValidationResult {
  const errors: ValidationError[] = [];

  // Type check
  if (typeof value !== 'number' || isNaN(value)) {
    errors.push(
      new ValidationError(
        `${fieldName} must be a valid number`,
        fieldName,
        value
      )
    );
    return { valid: false, errors };
  }

  const num = value as number;

  // Integer check
  if (options.integer && !Number.isInteger(num)) {
    errors.push(
      new ValidationError(
        `${fieldName} must be an integer`,
        fieldName,
        value
      )
    );
  }

  // Positive check
  if (options.positive && num <= 0) {
    errors.push(
      new ValidationError(
        `${fieldName} must be positive`,
        fieldName,
        value
      )
    );
  }

  // Min value
  if (options.min !== undefined && num < options.min) {
    errors.push(
      new ValidationError(
        `${fieldName} must be at least ${options.min}`,
        fieldName,
        value
      )
    );
  }

  // Max value
  if (options.max !== undefined && num > options.max) {
    errors.push(
      new ValidationError(
        `${fieldName} must be at most ${options.max}`,
        fieldName,
        value
      )
    );
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate an object value
 */
export function validateObject(
  value: unknown,
  fieldName: string = 'value',
  options: ObjectValidationOptions = {}
): ValidationResult {
  const errors: ValidationError[] = [];

  // Type check
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    errors.push(
      new ValidationError(
        `${fieldName} must be an object`,
        fieldName,
        value
      )
    );
    return { valid: false, errors };
  }

  const obj = value as Record<string, unknown>;

  // Required fields
  if (options.required) {
    for (const field of options.required) {
      if (!(field in obj) || obj[field] === undefined) {
        errors.push(
          new ValidationError(
            `${fieldName} is missing required field: ${field}`,
            `${fieldName}.${field}`,
            undefined
          )
        );
      }
    }
  }

  // Check for extra fields
  if (options.allowExtra === false && options.required) {
    const extraKeys = Object.keys(obj).filter(
      key => !options.required!.includes(key)
    );

    if (extraKeys.length > 0) {
      errors.push(
        new ValidationError(
          `${fieldName} contains extra fields: ${extraKeys.join(', ')}`,
          fieldName,
          extraKeys
        )
      );
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate an array value
 */
export function validateArray(
  value: unknown,
  fieldName: string = 'value',
  options: {
    minLength?: number;
    maxLength?: number;
    itemType?: string;
  } = {}
): ValidationResult {
  const errors: ValidationError[] = [];

  // Type check
  if (!Array.isArray(value)) {
    errors.push(
      new ValidationError(
        `${fieldName} must be an array`,
        fieldName,
        value
      )
    );
    return { valid: false, errors };
  }

  const arr = value as unknown[];

  // Min length
  if (options.minLength !== undefined && arr.length < options.minLength) {
    errors.push(
      new ValidationError(
        `${fieldName} must have at least ${options.minLength} items`,
        fieldName,
        value
      )
    );
  }

  // Max length
  if (options.maxLength !== undefined && arr.length > options.maxLength) {
    errors.push(
      new ValidationError(
        `${fieldName} must have at most ${options.maxLength} items`,
        fieldName,
        value
      )
    );
  }

  // Item type check
  if (options.itemType) {
    for (let i = 0; i < arr.length; i++) {
      const item = arr[i];
      let valid = true;

      switch (options.itemType) {
        case 'string':
          valid = typeof item === 'string';
          break;
        case 'number':
          valid = typeof item === 'number' && !isNaN(item);
          break;
        case 'boolean':
          valid = typeof item === 'boolean';
          break;
        case 'object':
          valid = typeof item === 'object' && item !== null && !Array.isArray(item);
          break;
      }

      if (!valid) {
        errors.push(
          new ValidationError(
            `${fieldName}[${i}] must be of type ${options.itemType}`,
            `${fieldName}[${i}]`,
            item
          )
        );
      }
    }
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate a UUID string
 */
export function validateUUID(
  value: unknown,
  fieldName: string = 'value'
): ValidationResult {
  const uuidRegex =
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  const result = validateString(value, fieldName, {
    pattern: uuidRegex
  });

  if (!result.valid && result.errors.length > 0) {
    result.errors[0].message = `${fieldName} must be a valid UUID`;
  }

  return result;
}

/**
 * Validate a timestamp string
 */
export function validateTimestamp(
  value: unknown,
  fieldName: string = 'value'
): ValidationResult {
  const errors: ValidationError[] = [];

  const stringResult = validateString(value, fieldName);
  if (!stringResult.valid) {
    return stringResult;
  }

  const timestamp = value as string;
  const date = new Date(timestamp);

  if (isNaN(date.getTime())) {
    errors.push(
      new ValidationError(
        `${fieldName} must be a valid ISO 8601 timestamp`,
        fieldName,
        value
      )
    );
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate context creation input
 */
export function validateContextCreationInput(
  input: unknown
): ValidationResult {
  const errors: ValidationError[] = [];

  const objResult = validateObject(input, 'input', {
    required: ['name']
  });

  if (!objResult.valid) {
    return objResult;
  }

  const obj = input as Record<string, unknown>;

  // Validate name
  const nameResult = validateString(obj.name, 'name', {
    minLength: 1,
    maxLength: 255
  });
  errors.push(...nameResult.errors);

  // Validate initialData if present
  if (obj.initialData !== undefined) {
    const dataResult = validateObject(obj.initialData, 'initialData');
    errors.push(...dataResult.errors);
  }

  // Validate parentId if present
  if (obj.parentId !== undefined && obj.parentId !== null) {
    const parentIdResult = validateUUID(obj.parentId, 'parentId');
    errors.push(...parentIdResult.errors);
  }

  // Validate metadata if present
  if (obj.metadata !== undefined) {
    const metadataResult = validateObject(obj.metadata, 'metadata');
    errors.push(...metadataResult.errors);
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Validate context update input
 */
export function validateContextUpdateInput(
  input: unknown
): ValidationResult {
  const errors: ValidationError[] = [];

  const objResult = validateObject(input, 'input');
  if (!objResult.valid) {
    return objResult;
  }

  const obj = input as Record<string, unknown>;

  // Validate data if present
  if (obj.data !== undefined) {
    const dataResult = validateObject(obj.data, 'data');
    errors.push(...dataResult.errors);
  }

  // Validate status if present
  if (obj.status !== undefined) {
    const statusResult = validateString(obj.status, 'status', {
      allowedValues: ['active', 'archived', 'deleted']
    });
    errors.push(...statusResult.errors);
  }

  // Validate metadata if present
  if (obj.metadata !== undefined) {
    const metadataResult = validateObject(obj.metadata, 'metadata');
    errors.push(...metadataResult.errors);
  }

  // At least one field should be present
  if (
    obj.data === undefined &&
    obj.status === undefined &&
    obj.metadata === undefined
  ) {
    errors.push(
      new ValidationError(
        'Update input must contain at least one field: data, status, or metadata',
        'input',
        input
      )
    );
  }

  return { valid: errors.length === 0, errors };
}

/**
 * Format validation errors into a readable message
 */
export function formatValidationErrors(result: ValidationResult): string {
  if (result.valid) {
    return 'Validation passed';
  }

  return result.errors
    .map(err => {
      let msg = err.message;
      if (err.field) {
        msg = `[${err.field}] ${msg}`;
      }
      if (err.value !== undefined) {
        msg += ` (got: ${JSON.stringify(err.value)})`;
      }
      return msg;
    })
    .join('; ');
}

/**
 * Assert validation result, throw if invalid
 */
export function assertValid(
  result: ValidationResult,
  message?: string
): void {
  if (!result.valid) {
    throw new Error(
      message || formatValidationErrors(result)
    );
  }
}
