/**
 * Test Data Generators
 *
 * Provides utilities to generate test data using property-based testing principles.
 */

import fc from 'fast-check';
import { TestHelpers } from './test_helpers.js';

/**
 * Generator for strings
 */
export class StringGenerator {
  /**
   * Generate a random string
   */
  static anyString(): fc.Arbitrary<string> {
    return fc.string();
  }

  /**
   * Generate a non-empty string
   */
  static nonEmptyString(): fc.Arbitrary<string> {
    return fc.nonEmptyString();
  }

  /**
   * Generate a string of a specific length
   */
  static stringOfLength(min: number, max: number): fc.Arbitrary<string> {
    return fc.string({ minLength: min, maxLength: max });
  }

  /**
   * Generate a string matching a pattern
   */
  static stringMatching(pattern: RegExp): fc.Arbitrary<string> {
    return fc.match(pattern);
  }

  /**
   * Generate a UUID string
   */
  static uuid(): fc.Arbitrary<string> {
    return fc.uuid();
  }

  /**
   * Generate a valid email string
   */
  static email(): fc.Arbitrary<string> {
    return fc.email();
  }

  /**
   * Generate a URL string
   */
  static url(): fc.Arbitrary<string> {
    return fc.webUrl();
  }

  /**
   * Generate a domain string
   */
  static domain(): fc.Arbitrary<string> {
    return fc.domain();
  }

  /**
   * Generate a hex string
   */
  static hexString(): fc.Arbitrary<string> {
    return fc.hexaString();
  }

  /**
   * Generate a base64 string
   */
  static base64String(): fc.Arbitrary<string> {
    return fc.base64String();
  }

  /**
   * Generate a JSON string
   */
  static jsonString(): fc.Arbitrary<string> {
    return fc.json();
  }

  /**
   * Generate a full name string
   */
  static fullName(): fc.Arbitrary<string> {
    return fc.fullName();
  }

  /**
   * Generate a date string (ISO format)
   */
  static dateString(): fc.Arbitrary<string> {
    return fc.dateString();
  }
}

/**
 * Generator for numbers
 */
export class NumberGenerator {
  /**
   * Generate any integer
   */
  static anyInt(): fc.Arbitrary<number> {
    return fc.integer();
  }

  /**
   * Generate a positive integer
   */
  static positiveInt(): fc.Arbitrary<number> {
    return fc.integer({ min: 1 });
  }

  /**
   * Generate a negative integer
   */
  static negativeInt(): fc.Arbitrary<number> {
    return fc.integer({ max: -1 });
  }

  /**
   * Generate an integer in a range
   */
  static intInRange(min: number, max: number): fc.Arbitrary<number> {
    return fc.integer({ min, max });
  }

  /**
   * Generate any float
   */
  static anyFloat(): fc.Arbitrary<number> {
    return fc.float();
  }

  /**
   * Generate a positive float
   */
  static positiveFloat(): fc.Arbitrary<number> {
    return fc.float({ min: 0.01, max: Number.MAX_VALUE });
  }

  /**
   * Generate a float in a range
   */
  static floatInRange(min: number, max: number): fc.Arbitrary<number> {
    return fc.float({ min, max });
  }

  /**
   * Generate a float with a specified precision
   */
  static floatWithPrecision(precision: number): fc.Arbitrary<number> {
    return fc.float({ precision });
  }
}

/**
 * Generator for booleans
 */
export class BooleanGenerator {
  /**
   * Generate a boolean
   */
  static anyBoolean(): fc.Arbitrary<boolean> {
    return fc.boolean();
  }
}

/**
 * Generator for arrays
 */
export class ArrayGenerator {
  /**
   * Generate an array of any values
   */
  static anyArray<T>(itemArb: fc.Arbitrary<T>): fc.Arbitrary<T[]> {
    return fc.array(itemArb);
  }

  /**
   * Generate a non-empty array
   */
  static nonEmptyArray<T>(itemArb: fc.Arbitrary<T>): fc.Arbitrary<T[]> {
    return fc.nonEmptyArray(itemArb);
  }

  /**
   * Generate an array of a specific length
   */
  static arrayOfLength<T>(
    itemArb: fc.Arbitrary<T>,
    minLength: number,
    maxLength: number
  ): fc.Arbitrary<T[]> {
    return fc.array(itemArb, { minLength, maxLength });
  }

  /**
   * Generate an array with unique items
   */
  static uniqueArray<T>(
    itemArb: fc.Arbitrary<T>,
    maxLength: number = 10
  ): fc.Arbitrary<T[]> {
    return fc.uniqueArray(itemArb, { maxLength });
  }

  /**
   * Generate a tuple
   */
  static tuple<T extends unknown[]>(
    ...arbs: { [K in keyof T]: fc.Arbitrary<T[K]> }
  ): fc.Arbitrary<T> {
    return fc.tuple(...arbs);
  }
}

/**
 * Generator for objects
 */
export class ObjectGenerator {
  /**
   * Generate any object
   */
  static anyObject(): fc.Arbitrary<Record<string, unknown>> {
    return fc.object();
  }

  /**
   * Generate an object with specific keys
   */
  static withObject<T>(
    recordArb: fc.Arbitrary<Record<string, T>>
  ): fc.Arbitrary<Record<string, T>> {
    return recordArb;
  }

  /**
   * Generate a dictionary
   */
  static dictionary<T>(
    keyArb: fc.Arbitrary<string>,
    valueArb: fc.Arbitrary<T>
  ): fc.Arbitrary<Record<string, T>> {
    return fc.dictionary(keyArb, valueArb);
  }

  /**
   * Generate an object with any keys
   */
  static anyJsonObject(): fc.Arbitrary<unknown> {
    return fc.anything();
  }
}

/**
 * Generator for dates
 */
export class DateGenerator {
  /**
   * Generate any date
   */
  static anyDate(): fc.Arbitrary<Date> {
    return fc.date();
  }

  /**
   * Generate a date in a range
   */
  static dateInRange(min: Date, max: Date): fc.Arbitrary<Date> {
    return fc.date({ min, max });
  }

  /**
   * Generate a future date
   */
  static futureDate(): fc.Arbitrary<Date> {
    const now = new Date();
    return fc.date({ min: now });
  }

  /**
   * Generate a past date
   */
  static pastDate(): fc.Arbitrary<Date> {
    const now = new Date();
    return fc.date({ max: now });
  }

  /**
   * Generate a date string
   */
  static dateString(): fc.Arbitrary<string> {
    return fc.dateString();
  }
}

/**
 * Generator for constants
 */
export class ConstantGenerator {
  /**
   * Generate a constant value
   */
  static constant<T>(value: T): fc.Arbitrary<T> {
    return fc.constant(value);
  }

  /**
   * Generate one of the provided values
   */
  static oneOf<T>(...values: T[]): fc.Arbitrary<T> {
    return fc.constantFrom(...values);
  }
}

/**
 * Generator for combinations
 */
export class CombinationGenerator {
  /**
   * Combine multiple generators
   */
  static combine<T extends unknown[]>(
    ...arbs: { [K in keyof T]: fc.Arbitrary<T[K]> }
  ): fc.Arbitrary<T> {
    return fc.tuple(...arbs);
  }

  /**
   * Combine generators into a record
   */
  static combineAsRecord<T extends Record<string, unknown>>(
    recordArb: fc.Arbitrary<T>
  ): fc.Arbitrary<T> {
    return recordArb;
  }

  /**
   * Choose one of multiple generators
   */
  static oneOf<T>(...arbs: fc.Arbitrary<T>[]): fc.Arbitrary<T> {
    return fc.oneof(...arbs);
  }

  /**
   * Choose a generator with frequency
   */
  static frequency<T>(
    ...pairs: [number, fc.Arbitrary<T>][]
  ): fc.Arbitrary<T> {
    return fc.frequency(...pairs);
  }
}

/**
 * Generator for domain-specific data
 */
export class DomainGenerator {
  /**
   * Generate an agent ID
   */
  static agentId(): fc.Arbitrary<string> {
    return StringGenerator.uuid();
  }

  /**
   * Generate an agent name
   */
  static agentName(): fc.Arbitrary<string> {
    return fc.tuple(
      fc.constantFrom('Agent', 'Bot', 'Assistant', 'Helper'),
      StringGenerator.stringOfLength(1, 10)
    ).map(([prefix, suffix]) => `${prefix}-${suffix}`);
  }

  /**
   * Generate an agent role
   */
  static agentRole(): fc.Arbitrary<string> {
    return fc.constantFrom(
      'assistant',
      'coordinator',
      'monitor',
      'specialist',
      'manager'
    );
  }

  /**
   * Generate an agent status
   */
  static agentStatus(): fc.Arbitrary<string> {
    return fc.constantFrom('running', 'paused', 'stopped', 'error');
  }

  /**
   * Generate a message ID
   */
  static messageId(): fc.Arbitrary<string> {
    return StringGenerator.uuid();
  }

  /**
   * Generate a message content
   */
  static messageContent(): fc.Arbitrary<string> {
    return StringGenerator.nonEmptyString();
  }

  /**
   * Generate a workspace ID
   */
  static workspaceId(): fc.Arbitrary<string> {
    return StringGenerator.uuid();
  }

  /**
   * Generate a workspace name
   */
  static workspaceName(): fc.Arbitrary<string> {
    return StringGenerator.stringOfLength(1, 50);
  }

  /**
   * Generate an event type
   */
  static eventType(): fc.Arbitrary<string> {
    return fc.constantFrom(
      'agent.created',
      'agent.updated',
      'agent.deleted',
      'message.sent',
      'message.received',
      'workspace.created',
      'workspace.updated',
      'workspace.deleted'
    );
  }

  /**
   * Generate an artifact type
   */
  static artifactType(): fc.Arbitrary<string> {
    return fc.constantFrom('text', 'image', 'audio', 'video', 'document', 'code');
  }

  /**
   * Generate an LLM provider
   */
  static llmProvider(): fc.Arbitrary<string> {
    return fc.constantFrom('openai', 'anthropic', 'google', 'azure', 'custom');
  }

  /**
   * Generate an LLM model
   */
  static llmModel(): fc.Arbitrary<string> {
    return fc.constantFrom(
      'gpt-4',
      'gpt-4-turbo',
      'gpt-3.5-turbo',
      'claude-3-opus',
      'claude-3-sonnet',
      'gemini-pro'
    );
  }
}

/**
 * Generator for edge cases and special values
 */
export class EdgeCaseGenerator {
  /**
   * Generate potentially problematic values
   */
  static problematicValue(): fc.Arbitrary<unknown> {
    return fc.oneof(
      fc.constant(null),
      fc.constant(undefined),
      fc.constant(0),
      fc.constant(-0),
      fc.constant(Number.NaN),
      fc.constant(Number.POSITIVE_INFINITY),
      fc.constant(Number.NEGATIVE_INFINITY),
      fc.constant(''),
      fc.constant(false),
      fc.constant(true)
    );
  }

  /**
   * Generate unicode strings
   */
  static unicodeString(): fc.Arbitrary<string> {
    return fc.fullUnicodeString();
  }

  /**
   * Generate large integers
   */
  static largeInt(): fc.Arbitrary<number> {
    return fc.maxSafeInteger();
  }

  /**
   * Generate large floats
   */
  static largeFloat(): fc.Arbitrary<number> {
    return fc.float({ min: Number.MAX_VALUE / 2, max: Number.MAX_VALUE });
  }
}

/**
 * Property-based testing helper
 */
export class PropertyTestHelper {
  /**
   * Run a property test
   */
  static async test<T>(
    arbitrary: fc.Arbitrary<T>,
    predicate: (value: T) => boolean | Promise<boolean>,
    options?: fc.Parameters<unknown>
  ): Promise<void> {
    await fc.assert(
      fc.asyncProperty(arbitrary, predicate),
      options
    );
  }

  /**
   * Run a property test with a seed (for reproducibility)
   */
  static async testWithSeed<T>(
    arbitrary: fc.Arbitrary<T>,
    predicate: (value: T) => boolean | Promise<boolean>,
    seed: number
  ): Promise<void> {
    await fc.assert(
      fc.asyncProperty(arbitrary, predicate),
      { seed }
    );
  }

  /**
   * Run a property test and collect statistics
   */
  static async testWithStats<T>(
    arbitrary: fc.Arbitrary<T>,
    predicate: (value: T) => boolean | Promise<boolean>,
    classifier: (value: T) => string
  ): Promise<void> {
    await fc.assert(
      fc.asyncProperty(arbitrary, predicate),
      {
        endOnFailure: true,
        reporter: (run) => {
          if (run.failed) {
            console.error('Property test failed:', run.counterexample);
          }
        },
      }
    );

    // Collect statistics
    const sample = fc.sample(arbitrary, { numRuns: 1000 });
    const stats: Record<string, number> = {};

    for (const value of sample) {
      const classification = classifier(value);
      stats[classification] = (stats[classification] || 0) + 1;
    }

    console.log('Property test statistics:');
    for (const [classification, count] of Object.entries(stats)) {
      console.log(`  ${classification}: ${count} (${(count / 1000 * 100).toFixed(2)}%)`);
    }
  }
}

/**
 * Quick generator for common test data
 */
export const TestDataGenerator = {
  string: StringGenerator,
  number: NumberGenerator,
  boolean: BooleanGenerator,
  array: ArrayGenerator,
  object: ObjectGenerator,
  date: DateGenerator,
  constant: ConstantGenerator,
  combination: CombinationGenerator,
  domain: DomainGenerator,
  edgeCase: EdgeCaseGenerator,
  property: PropertyTestHelper,
};
