/**
 * Custom Assertions
 *
 * Provides extended assertion functions for testing.
 */

import { expect } from 'bun:test';

/**
 * Custom assertion class
 */
export class CustomAssertions {
  /**
   * Assert that a value is defined (not null or undefined)
   */
  static toBeDefined<T>(value: T | null | undefined): asserts value is T {
    expect(value).toBeDefined();
  }

  /**
   * Assert that a value is null or undefined
   */
  static toBeNil(value: unknown): void {
    expect(value ?? null).toBeNull();
  }

  /**
   * Assert that a value is a valid date
   */
  static toBeValidDate(value: unknown): void {
    expect(value).toBeInstanceOf(Date);
    expect(Number.isNaN((value as Date).getTime())).toBe(false);
  }

  /**
   * Assert that a date is within a range
   */
  static toBeDateInRange(
    value: Date,
    range: { start: Date; end: Date }
  ): void {
    const timestamp = value.getTime();
    expect(timestamp).toBeGreaterThanOrEqual(range.start.getTime());
    expect(timestamp).toBeLessThanOrEqual(range.end.getTime());
  }

  /**
   * Assert that a value is an empty array
   */
  static toBeEmptyArray(value: unknown): void {
    expect(Array.isArray(value)).toBe(true);
    expect((value as unknown[]).length).toBe(0);
  }

  /**
   * Assert that an array has a specific length
   */
  static toHaveLength(value: unknown, length: number): void {
    expect(Array.isArray(value) || typeof value === 'string').toBe(true);
    expect((value as unknown[] | string).length).toBe(length);
  }

  /**
   * Assert that an array contains an item
   */
  static toContainItem<T>(array: T[], item: T): void {
    expect(array).toContain(item);
  }

  /**
   * Assert that an array contains an item matching a predicate
   */
  static toContainItemMatching<T>(
    array: T[],
    predicate: (item: T) => boolean
  ): void {
    const found = array.some(predicate);
    expect(found).toBe(true);
  }

  /**
   * Assert that an object has a specific property
   */
  static toHaveProperty(obj: unknown, property: string): void {
    expect(obj).toBeDefined();
    expect(typeof obj === 'object' && obj !== null).toBe(true);
    expect(Object.prototype.hasOwnProperty.call(obj, property)).toBe(true);
  }

  /**
   * Assert that an object has specific properties
   */
  static toHaveProperties(obj: unknown, properties: string[]): void {
    for (const property of properties) {
      this.toHaveProperty(obj, property);
    }
  }

  /**
   * Assert that an object matches a partial shape
   */
  static toMatchPartialShape<T>(
    obj: T,
    shape: Partial<T>
  ): void {
    expect(obj).toBeDefined();
    expect(typeof obj === 'object' && obj !== null).toBe(true);

    for (const [key, value] of Object.entries(shape)) {
      expect((obj as Record<string, unknown>)[key]).toEqual(value);
    }
  }

  /**
   * Assert that a promise resolves within a timeout
   */
  static async toResolveWithin<T>(
    promise: Promise<T>,
    timeoutMs: number
  ): Promise<T> {
    const startTime = Date.now();
    const result = await promise;
    const duration = Date.now() - startTime;

    expect(duration).toBeLessThanOrEqual(timeoutMs);
    return result;
  }

  /**
   * Assert that a function completes within a timeout
   */
  static async toCompleteWithin<T>(
    fn: () => T | Promise<T>,
    timeoutMs: number
  ): Promise<T> {
    const startTime = Date.now();
    const result = await fn();
    const duration = Date.now() - startTime;

    expect(duration).toBeLessThanOrEqual(timeoutMs);
    return result;
  }

  /**
   * Assert that a string matches a pattern
   */
  static toMatchPattern(value: string, pattern: RegExp | string): void {
    if (pattern instanceof RegExp) {
      expect(pattern.test(value)).toBe(true);
    } else {
      expect(value).toContain(pattern);
    }
  }

  /**
   * Assert that a string is a valid UUID
   */
  static toBeValidUUID(value: string): void {
    const uuidRegex =
      /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
    expect(uuidRegex.test(value)).toBe(true);
  }

  /**
   * Assert that a number is within a range
   */
  static toBeInRange(
    value: number,
    range: { min: number; max: number }
  ): void {
    expect(value).toBeGreaterThanOrEqual(range.min);
    expect(value).toBeLessThanOrEqual(range.max);
  }

  /**
   * Assert that a number is approximately equal to another
   */
  static toBeApproximately(
    actual: number,
    expected: number,
    precision: number = 2
  ): void {
    const multiplier = Math.pow(10, precision);
    const roundedActual = Math.round(actual * multiplier) / multiplier;
    const roundedExpected = Math.round(expected * multiplier) / multiplier;

    expect(roundedActual).toEqual(roundedExpected);
  }

  /**
   * Assert that a function throws a specific error
   */
  static toThrowWithError(
    fn: () => unknown,
    errorMatcher: string | RegExp | Error
  ): void {
    try {
      fn();
      throw new Error('Expected function to throw');
    } catch (error) {
      if (error instanceof Error) {
        if (typeof errorMatcher === 'string') {
          expect(error.message).toContain(errorMatcher);
        } else if (errorMatcher instanceof RegExp) {
          expect(errorMatcher.test(error.message)).toBe(true);
        } else if (errorMatcher instanceof Error) {
          expect(error.message).toBe(errorMatcher.message);
        }
      } else {
        throw new Error('Expected Error to be thrown');
      }
    }
  }

  /**
   * Assert that an async function throws a specific error
   */
  static async toThrowWithErrorAsync(
    fn: () => Promise<unknown>,
    errorMatcher: string | RegExp | Error
  ): Promise<void> {
    try {
      await fn();
      throw new Error('Expected async function to throw');
    } catch (error) {
      if (error instanceof Error) {
        if (typeof errorMatcher === 'string') {
          expect(error.message).toContain(errorMatcher);
        } else if (errorMatcher instanceof RegExp) {
          expect(errorMatcher.test(error.message)).toBe(true);
        } else if (errorMatcher instanceof Error) {
          expect(error.message).toBe(errorMatcher.message);
        }
      } else {
        throw new Error('Expected Error to be thrown');
      }
    }
  }

  /**
   * Assert that a value is a valid URL
   */
  static toBeValidURL(value: string): void {
    try {
      new URL(value);
    } catch {
      throw new Error(`Expected "${value}" to be a valid URL`);
    }
  }

  /**
   * Assert that a value is a valid email
   */
  static toBeValidEmail(value: string): void {
    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    expect(emailRegex.test(value)).toBe(true);
  }

  /**
   * Assert that two objects are deep equal
   */
  static toDeepEqual<T>(actual: T, expected: T): void {
    expect(actual).toEqual(expected);
  }

  /**
   * Assert that an array is sorted
   */
  static toBeSorted<T>(
    array: T[],
    compareFn?: (a: T, b: T) => number
  ): void {
    const sorted = [...array].sort(compareFn);
    expect(array).toEqual(sorted);
  }

  /**
   * Assert that a value is one of the expected values
   */
  static toBeOneOf<T>(value: T, expected: T[]): void {
    expect(expected).toContain(value);
  }

  /**
   * Assert that a string is a valid JSON
   */
  static toBeValidJSON(value: string): void {
    try {
      JSON.parse(value);
    } catch {
      throw new Error(`Expected "${value}" to be valid JSON`);
    }
  }

  /**
   * Assert that a file exists
   */
  static async toFileExists(filePath: string): Promise<void> {
    const { existsSync } = await import('fs');
    expect(existsSync(filePath)).toBe(true);
  }

  /**
   * Assert that a file does not exist
   */
  static async toFileNotExists(filePath: string): Promise<void> {
    const { existsSync } = await import('fs');
    expect(existsSync(filePath)).toBe(false);
  }
}

/**
 * Extend Bun's expect with custom assertions
 */
export const expectExtended = {
  ...expect,

  /**
   * Assert that a value is defined
   */
  toBeDefined: <T>(value: T | null | undefined) => {
    CustomAssertions.toBeDefined(value);
  },

  /**
   * Assert that a value is null or undefined
   */
  toBeNil: (value: unknown) => {
    CustomAssertions.toBeNil(value);
  },

  /**
   * Assert that a value is a valid date
   */
  toBeValidDate: (value: unknown) => {
    CustomAssertions.toBeValidDate(value);
  },

  /**
   * Assert that a date is within a range
   */
  toBeDateInRange: (value: Date, range: { start: Date; end: Date }) => {
    CustomAssertions.toBeDateInRange(value, range);
  },

  /**
   * Assert that an array is empty
   */
  toBeEmptyArray: (value: unknown) => {
    CustomAssertions.toBeEmptyArray(value);
  },

  /**
   * Assert that an array has a specific length
   */
  toHaveLength: (value: unknown, length: number) => {
    CustomAssertions.toHaveLength(value, length);
  },

  /**
   * Assert that an array contains an item
   */
  toContainItem: <T>(array: T[], item: T) => {
    CustomAssertions.toContainItem(array, item);
  },

  /**
   * Assert that an object has a specific property
   */
  toHaveProperty: (obj: unknown, property: string) => {
    CustomAssertions.toHaveProperty(obj, property);
  },

  /**
   * Assert that an object has specific properties
   */
  toHaveProperties: (obj: unknown, properties: string[]) => {
    CustomAssertions.toHaveProperties(obj, properties);
  },

  /**
   * Assert that an object matches a partial shape
   */
  toMatchPartialShape: <T>(obj: T, shape: Partial<T>) => {
    CustomAssertions.toMatchPartialShape(obj, shape);
  },

  /**
   * Assert that a string matches a pattern
   */
  toMatchPattern: (value: string, pattern: RegExp | string) => {
    CustomAssertions.toMatchPattern(value, pattern);
  },

  /**
   * Assert that a string is a valid UUID
   */
  toBeValidUUID: (value: string) => {
    CustomAssertions.toBeValidUUID(value);
  },

  /**
   * Assert that a number is within a range
   */
  toBeInRange: (value: number, range: { min: number; max: number }) => {
    CustomAssertions.toBeInRange(value, range);
  },

  /**
   * Assert that a number is approximately equal
   */
  toBeApproximately: (actual: number, expected: number, precision?: number) => {
    CustomAssertions.toBeApproximately(actual, expected, precision);
  },

  /**
   * Assert that a value is a valid URL
   */
  toBeValidURL: (value: string) => {
    CustomAssertions.toBeValidURL(value);
  },

  /**
   * Assert that a value is a valid email
   */
  toBeValidEmail: (value: string) => {
    CustomAssertions.toBeValidEmail(value);
  },

  /**
   * Assert that an array is sorted
   */
  toBeSorted: <T>(array: T[], compareFn?: (a: T, b: T) => number) => {
    CustomAssertions.toBeSorted(array, compareFn);
  },

  /**
   * Assert that a value is one of the expected values
   */
  toBeOneOf: <T>(value: T, expected: T[]) => {
    CustomAssertions.toBeOneOf(value, expected);
  },

  /**
   * Assert that a string is valid JSON
   */
  toBeValidJSON: (value: string) => {
    CustomAssertions.toBeValidJSON(value);
  },

  /**
   * Assert that a file exists
   */
  toFileExists: (filePath: string) => {
    return CustomAssertions.toFileExists(filePath);
  },

  /**
   * Assert that a file does not exist
   */
  toFileNotExists: (filePath: string) => {
    return CustomAssertions.toFileNotExists(filePath);
  },
};
