/**
 * Primitive Validators Unit Tests
 */

import { describe, it, expect } from 'bun:test';
import {
  validateString,
  validateNumber,
  validateObject,
  validateArray,
  validateUUID,
  validateTimestamp,
  validateContextCreationInput,
  validateContextUpdateInput,
  formatValidationErrors,
  assertValid,
  ValidationError
} from '../../../src/platform/utils/validation/primitive_validators.js';

describe('Primitive Validators', () => {
  describe('validateString', () => {
    it('should validate valid strings', () => {
      const result = validateString('test');
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject non-strings', () => {
      const result = validateString(42);
      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should validate minLength', () => {
      const result = validateString('ab', 'value', { minLength: 3 });
      expect(result.valid).toBe(false);
    });

    it('should validate maxLength', () => {
      const result = validateString('abcdef', 'value', { maxLength: 5 });
      expect(result.valid).toBe(false);
    });

    it('should validate pattern', () => {
      const result = validateString('abc', 'value', {
        pattern: /^[0-9]+$/
      });
      expect(result.valid).toBe(false);
    });

    it('should validate allowedValues', () => {
      const result = validateString('invalid', 'value', {
        allowedValues: ['valid', 'also-valid']
      });
      expect(result.valid).toBe(false);
    });

    it('should validate notEmpty', () => {
      const result = validateString('   ', 'value', { notEmpty: true });
      expect(result.valid).toBe(false);
    });
  });

  describe('validateNumber', () => {
    it('should validate valid numbers', () => {
      const result = validateNumber(42);
      expect(result.valid).toBe(true);
    });

    it('should reject non-numbers', () => {
      const result = validateNumber('42');
      expect(result.valid).toBe(false);
    });

    it('should reject NaN', () => {
      const result = validateNumber(NaN);
      expect(result.valid).toBe(false);
    });

    it('should validate integer', () => {
      const result = validateNumber(3.14, 'value', { integer: true });
      expect(result.valid).toBe(false);
    });

    it('should validate positive', () => {
      const result = validateNumber(-1, 'value', { positive: true });
      expect(result.valid).toBe(false);
    });

    it('should validate min', () => {
      const result = validateNumber(5, 'value', { min: 10 });
      expect(result.valid).toBe(false);
    });

    it('should validate max', () => {
      const result = validateNumber(15, 'value', { max: 10 });
      expect(result.valid).toBe(false);
    });
  });

  describe('validateObject', () => {
    it('should validate valid objects', () => {
      const result = validateObject({ a: 1 });
      expect(result.valid).toBe(true);
    });

    it('should reject non-objects', () => {
      const result = validateObject(null);
      expect(result.valid).toBe(false);

      const result2 = validateObject([1, 2, 3]);
      expect(result2.valid).toBe(false);
    });

    it('should validate required fields', () => {
      const result = validateObject({ a: 1 }, 'value', {
        required: ['a', 'b']
      });
      expect(result.valid).toBe(false);
    });

    it('should reject extra fields when allowExtra is false', () => {
      const result = validateObject({ a: 1, b: 2, c: 3 }, 'value', {
        required: ['a', 'b'],
        allowExtra: false
      });
      expect(result.valid).toBe(false);
    });
  });

  describe('validateArray', () => {
    it('should validate valid arrays', () => {
      const result = validateArray([1, 2, 3]);
      expect(result.valid).toBe(true);
    });

    it('should reject non-arrays', () => {
      const result = validateArray({ 0: 1, 1: 2 });
      expect(result.valid).toBe(false);
    });

    it('should validate minLength', () => {
      const result = validateArray([1], 'value', { minLength: 2 });
      expect(result.valid).toBe(false);
    });

    it('should validate maxLength', () => {
      const result = validateArray([1, 2, 3], 'value', { maxLength: 2 });
      expect(result.valid).toBe(false);
    });

    it('should validate item type', () => {
      const result = validateArray([1, 'two', 3], 'value', {
        itemType: 'number'
      });
      expect(result.valid).toBe(false);
    });

    it('should validate string items', () => {
      const result = validateArray(['a', 'b'], 'value', {
        itemType: 'string'
      });
      expect(result.valid).toBe(true);
    });

    it('should validate boolean items', () => {
      const result = validateArray([true, false], 'value', {
        itemType: 'boolean'
      });
      expect(result.valid).toBe(true);
    });
  });

  describe('validateUUID', () => {
    it('should validate valid UUIDs', () => {
      const result = validateUUID('550e8400-e29b-41d4-a716-446655440000');
      expect(result.valid).toBe(true);
    });

    it('should reject invalid UUIDs', () => {
      const result = validateUUID('not-a-uuid');
      expect(result.valid).toBe(false);
    });

    it('should reject malformed UUIDs', () => {
      const result = validateUUID('550e8400-e29b-41d4-a716');
      expect(result.valid).toBe(false);
    });
  });

  describe('validateTimestamp', () => {
    it('should validate valid timestamps', () => {
      const result = validateTimestamp('2024-01-15T10:30:00.000Z');
      expect(result.valid).toBe(true);
    });

    it('should reject invalid timestamps', () => {
      const result = validateTimestamp('not-a-timestamp');
      expect(result.valid).toBe(false);
    });

    it('should reject non-strings', () => {
      const result = validateTimestamp(12345);
      expect(result.valid).toBe(false);
    });
  });

  describe('validateContextCreationInput', () => {
    it('should validate valid input', () => {
      const result = validateContextCreationInput({
        name: 'test-context',
        initialData: { key: 'value' }
      });
      expect(result.valid).toBe(true);
    });

    it('should require name field', () => {
      const result = validateContextCreationInput({});
      expect(result.valid).toBe(false);
    });

    it('should validate name length', () => {
      const result = validateContextCreationInput({
        name: 'a'.repeat(300)
      });
      expect(result.valid).toBe(false);
    });

    it('should validate parentId as UUID', () => {
      const result = validateContextCreationInput({
        name: 'test',
        parentId: 'invalid-uuid'
      });
      expect(result.valid).toBe(false);
    });

    it('should validate initialData as object', () => {
      const result = validateContextCreationInput({
        name: 'test',
        initialData: 'not-an-object'
      });
      expect(result.valid).toBe(false);
    });
  });

  describe('validateContextUpdateInput', () => {
    it('should validate valid update', () => {
      const result = validateContextUpdateInput({
        data: { key: 'value' }
      });
      expect(result.valid).toBe(true);
    });

    it('should require at least one field', () => {
      const result = validateContextUpdateInput({});
      expect(result.valid).toBe(false);
    });

    it('should validate status values', () => {
      const result = validateContextUpdateInput({
        status: 'invalid-status'
      });
      expect(result.valid).toBe(false);
    });

    it('should validate data as object', () => {
      const result = validateContextUpdateInput({
        data: 'not-an-object'
      });
      expect(result.valid).toBe(false);
    });
  });

  describe('formatValidationErrors', () => {
    it('should return message for valid result', () => {
      const result = { valid: true, errors: [] };
      const message = formatValidationErrors(result);
      expect(message).toBe('Validation passed');
    });

    it('should format errors', () => {
      const result = {
        valid: false,
        errors: [
          new ValidationError('Error 1', 'field1', 'value1'),
          new ValidationError('Error 2', 'field2', 42)
        ]
      };
      const message = formatValidationErrors(result);
      expect(message).toContain('[field1]');
      expect(message).toContain('[field2]');
      expect(message).toContain('Error 1');
      expect(message).toContain('Error 2');
    });
  });

  describe('assertValid', () => {
    it('should not throw for valid result', () => {
      const result = { valid: true, errors: [] };
      expect(() => assertValid(result)).not.toThrow();
    });

    it('should throw for invalid result', () => {
      const result = {
        valid: false,
        errors: [new ValidationError('Error message')]
      };
      expect(() => assertValid(result)).toThrow();
    });

    it('should use custom message when provided', () => {
      const result = {
        valid: false,
        errors: [new ValidationError('Error message')]
      };
      expect(() => assertValid(result, 'Custom error')).toThrow('Custom error');
    });
  });

  describe('ValidationError', () => {
    it('should create error with message', () => {
      const error = new ValidationError('Test error');
      expect(error.message).toBe('Test error');
      expect(error.name).toBe('ValidationError');
    });

    it('should include field and value', () => {
      const error = new ValidationError('Test error', 'field', 42);
      expect(error.field).toBe('field');
      expect(error.value).toBe(42);
    });
  });
});
