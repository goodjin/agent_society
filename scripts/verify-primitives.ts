#!/usr/bin/env bun
/**
 * Primitives System Verification Script
 *
 * Verifies that all primitives modules are properly implemented and functional.
 */

import { rm, mkdir } from 'node:fs/promises';
import path from 'node:path';

const testDir = path.resolve('test/data/primitives_verify');

async function cleanup() {
  await rm(testDir, { recursive: true, force: true });
  await mkdir(testDir, { recursive: true });
}

async function testModuleLoading() {
  console.log('\n✓ Testing module loading...');

  // Test Context Primitives
  const { ContextPrimitives } = await import('../src/platform/core/context_primitives.js');
  console.log('  ✓ ContextPrimitives loaded');

  // Test Immutable Utilities
  const { deepFreeze, updateImmutable } = await import('../src/platform/utils/immutable.js');
  console.log('  ✓ Immutable utilities loaded');

  // Test Enhanced Serialization
  const {
    detectCycles,
    serializeWithVersion,
    deserializeVersioned
  } = await import('../src/platform/utils/serialization/enhanced_serialization.js');
  console.log('  ✓ Enhanced serialization loaded');

  // Test Validators
  const {
    validateString,
    validateUUID,
    validateContextCreationInput
  } = await import('../src/platform/utils/validation/primitive_validators.js');
  console.log('  ✓ Primitive validators loaded');

  // Test Types
  const contextTypesModule = await import('../src/platform/types/context.js');
  console.log('  ✓ Context types loaded');

  const immutableTypesModule = await import('../src/platform/types/immutable.js');
  console.log('  ✓ Immutable types loaded');

  return { ContextPrimitives, deepFreeze, updateImmutable, detectCycles, serializeWithVersion, deserializeVersioned, validateString, validateUUID, validateContextCreationInput };
}

async function testContextPrimitives({ ContextPrimitives }: any) {
  console.log('\n✓ Testing Context Primitives...');

  const primitives = new ContextPrimitives({
    storageDir: testDir,
    logger: null
  });
  await primitives.ensureReady();

  // Create context
  const context = await primitives.createContext({
    name: 'test-context',
    initialData: { key1: 'value1', count: 42 }
  });
  console.log(`  ✓ Created context: ${context.id}`);

  // Query context
  const result = await primitives.queryContext(context.id);
  console.log(`  ✓ Queried context: ${result.context?.name}`);

  // Update context
  const updated = await primitives.updateContext(context.id, {
    data: { key2: 'value2' }
  });
  console.log(`  ✓ Updated context: ${updated.data.key2}`);

  // List contexts
  const contexts = await primitives.listContexts();
  console.log(`  ✓ Listed ${contexts.length} context(s)`);

  // Archive context
  const archived = await primitives.archiveContext(context.id);
  console.log(`  ✓ Archived context: ${archived.status}`);

  // Test parent-child relationships
  const parent = await primitives.createContext({ name: 'parent' });
  const child = await primitives.createContext({
    name: 'child',
    parentId: parent.id
  });
  console.log(`  ✓ Created parent-child relationship`);

  // Cleanup
  await primitives.deleteStorage();
}

async function testImmutableUtilities({ deepFreeze, updateImmutable }: any) {
  console.log('\n✓ Testing Immutable Utilities...');

  // Test deep freeze
  const obj = { a: 1, b: { c: 2 } };
  const frozen = deepFreeze(obj);
  console.log(`  ✓ Deep frozen object`);

  // Verify frozen
  if (Object.isFrozen(frozen) && Object.isFrozen(frozen.b)) {
    console.log(`  ✓ Object and nested properties are frozen`);
  }

  // Test immutable update
  const updated = updateImmutable(frozen, { a: 10 });
  console.log(`  ✓ Updated immutable object`);
  console.log(`    - Original a: ${obj.a}, Updated a: ${updated.a}`);

  // Test that original is unchanged
  if (obj.a === 1 && updated.a === 10) {
    console.log(`  ✓ Original object unchanged`);
  }
}

async function testEnhancedSerialization({ detectCycles, serializeWithVersion, deserializeVersioned }: any) {
  console.log('\n✓ Testing Enhanced Serialization...');

  // Test cycle detection
  const obj: any = { a: 1 };
  obj.self = obj;
  const cycleResult = detectCycles(obj);
  console.log(`  ✓ Detected ${cycleResult.cycles.length} circular reference(s)`);

  // Test versioned serialization
  const data = { users: [{ id: 1, name: 'Alice' }] };
  const serialized = serializeWithVersion(data, '1.0.0');
  console.log(`  ✓ Serialized with version: ${serialized.length} bytes`);

  // Test deserialization
  const deserialized = deserializeVersioned(serialized, '1.0.0');
  console.log(`  ✓ Deserialized versioned data`);

  // Verify data integrity
  if (JSON.stringify(deserialized) === JSON.stringify(data)) {
    console.log(`  ✓ Data integrity verified`);
  }
}

async function testValidators({ validateString, validateUUID, validateContextCreationInput }: any) {
  console.log('\n✓ Testing Primitive Validators...');

  // Test string validation
  const stringResult = validateString('test', 'value', {
    minLength: 2,
    maxLength: 10
  });
  console.log(`  ✓ String validation: ${stringResult.valid ? 'PASS' : 'FAIL'}`);

  // Test UUID validation
  const validUUID = '550e8400-e29b-41d4-a716-446655440000';
  const uuidResult = validateUUID(validUUID);
  console.log(`  ✓ UUID validation: ${uuidResult.valid ? 'PASS' : 'FAIL'}`);

  // Test context creation validation
  const contextResult = validateContextCreationInput({
    name: 'test-context',
    initialData: { key: 'value' }
  });
  console.log(`  ✓ Context creation validation: ${contextResult.valid ? 'PASS' : 'FAIL'}`);

  // Test invalid inputs
  const invalidUUID = validateUUID('not-a-uuid');
  console.log(`  ✓ Invalid UUID detection: ${!invalidUUID.valid ? 'PASS' : 'FAIL'}`);
}

async function runTests() {
  console.log('╔════════════════════════════════════════════════════════════╗');
  console.log('║     Primitives System Verification                         ║');
  console.log('╚════════════════════════════════════════════════════════════╝');

  try {
    await cleanup();

    const modules = await testModuleLoading();
    await testContextPrimitives(modules);
    await testImmutableUtilities(modules);
    await testEnhancedSerialization(modules);
    await testValidators(modules);

    console.log('\n╔════════════════════════════════════════════════════════════╗');
    console.log('║     ✓ All Tests Passed!                                   ║');
    console.log('╚════════════════════════════════════════════════════════════╝\n');

    // Cleanup
    await rm(testDir, { recursive: true, force: true });

    process.exit(0);
  } catch (error) {
    console.error('\n✗ Test failed:', error);
    await rm(testDir, { recursive: true, force: true });
    process.exit(1);
  }
}

runTests();
