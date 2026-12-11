/**
 * Configuration Manager Unit Tests
 *
 * Comprehensive tests for the configuration management system including
 * schema validation, configuration sources, merging, dynamic updates, and security.
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { unlinkSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'fs';
import { join } from 'path';
import { ConfigManager, createConfigManager } from '../../../dist/platform/utils/config/config_manager';
import {
  ConfigValidator,
  appConfigSchema,
  llmServiceSchema,
  createAppConfigValidator
} from '../../../dist/platform/utils/config/config_schema';
import {
  FileConfigSource,
  EnvironmentConfigSource,
  CommandLineConfigSource,
  ConfigSourceFactory
} from '../../../dist/platform/utils/config/config_sources';
import { ConfigMerger, ConflictResolution } from '../../../dist/platform/utils/config/config_merger';
import { DynamicConfigManager } from '../../../dist/platform/utils/config/dynamic_config';
import {
  ConfigSecurityManager,
  AccessOperation,
  createSecurityManager
} from '../../../dist/platform/utils/config/config_security';

// Test directory setup
const TEST_DIR = join(process.cwd(), 'test', 'data', 'config-test');
const APP_JSON_PATH = join(TEST_DIR, 'app.json');
const APP_LOCAL_JSON_PATH = join(TEST_DIR, 'app.local.json');

/**
 * Setup test environment
 */
function setupTestEnvironment() {
  // Create test directory
  if (!existsSync(TEST_DIR)) {
    mkdirSync(TEST_DIR, { recursive: true });
  }

  // Create test configuration files
  const appConfig = {
    promptsDir: './prompts',
    artifactsDir: './artifacts',
    runtimeDir: './runtime',
    maxSteps: 200,
    maxToolRounds: 20000,
    httpPort: 3000,
    enableHttp: false,
    llm: {
      baseURL: 'https://api.example.com',
      model: 'test-model',
      apiKey: 'test-api-key',
      maxConcurrentRequests: 3
    },
    dataDir: './data',
    dataDirs: [
      {
        id: 'default',
        path: './data',
        name: 'Default Data Directory'
      }
    ],
    modules: {},
    contextLimit: null
  };

  writeFileSync(APP_JSON_PATH, JSON.stringify(appConfig, null, 2));
}

/**
 * Cleanup test environment
 */
function cleanupTestEnvironment() {
  try {
    if (existsSync(APP_JSON_PATH)) unlinkSync(APP_JSON_PATH);
    if (existsSync(APP_LOCAL_JSON_PATH)) unlinkSync(APP_LOCAL_JSON_PATH);
  } catch (error) {
    // Ignore cleanup errors
  }
}

describe('Configuration Schema Validation', () => {
  let validator: ConfigValidator;

  beforeEach(() => {
    validator = createAppConfigValidator();
  });

  describe('String Validation', () => {
    it('should validate valid strings', () => {
      const schema = {
        type: 'string' as const,
        required: true,
        minLength: 1,
        maxLength: 100
      };

      const stringValidator = new ConfigValidator(schema);
      const result = stringValidator.validate('test-value');

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject strings that are too short', () => {
      const schema = {
        type: 'string' as const,
        required: true,
        minLength: 5
      };

      const stringValidator = new ConfigValidator(schema);
      const result = stringValidator.validate('abc');

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
      expect(result.errors[0].message).toContain('less than minimum');
    });

    it('should reject strings that are too long', () => {
      const schema = {
        type: 'string' as const,
        required: true,
        maxLength: 10
      };

      const stringValidator = new ConfigValidator(schema);
      const result = stringValidator.validate('this-is-a-very-long-string');

      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('exceeds maximum');
    });

    it('should validate pattern matching', () => {
      const schema = {
        type: 'string' as const,
        required: true,
        pattern: /^[a-zA-Z0-9_-]+$/
      };

      const stringValidator = new ConfigValidator(schema);

      const validResult = stringValidator.validate('valid_id-123');
      expect(validResult.valid).toBe(true);

      const invalidResult = stringValidator.validate('invalid id!');
      expect(invalidResult.valid).toBe(false);
      expect(invalidResult.errors[0].message).toContain('pattern');
    });
  });

  describe('Number Validation', () => {
    it('should validate valid numbers', () => {
      const schema = {
        type: 'number' as const,
        required: true,
        min: 1,
        max: 100,
        integer: true
      };

      const numberValidator = new ConfigValidator(schema);
      const result = numberValidator.validate(50);

      expect(result.valid).toBe(true);
    });

    it('should reject numbers outside range', () => {
      const schema = {
        type: 'number' as const,
        required: true,
        min: 1,
        max: 100
      };

      const numberValidator = new ConfigValidator(schema);
      const result = numberValidator.validate(150);

      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('exceeds maximum');
    });

    it('should reject non-integer values when integer required', () => {
      const schema = {
        type: 'number' as const,
        required: true,
        integer: true
      };

      const numberValidator = new ConfigValidator(schema);
      const result = numberValidator.validate(3.14);

      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('integer');
    });
  });

  describe('Object Validation', () => {
    it('should validate valid objects', () => {
      const schema = appConfigSchema;
      const testConfig = {
        promptsDir: './prompts',
        artifactsDir: './artifacts',
        runtimeDir: './runtime',
        maxSteps: 200,
        httpPort: 3000,
        enableHttp: false
      };

      const result = validator.validate(testConfig);

      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('should reject missing required fields', () => {
      const testConfig = {
        promptsDir: './prompts'
        // Missing required fields
      };

      const result = validator.validate(testConfig);

      expect(result.valid).toBe(false);
      expect(result.errors.length).toBeGreaterThan(0);
    });

    it('should validate nested objects', () => {
      const schema = {
        type: 'object' as const,
        properties: {
          llm: {
            type: 'object' as const,
            properties: {
              baseURL: { type: 'string' as const, required: true },
              model: { type: 'string' as const, required: true }
            }
          }
        }
      };

      const objValidator = new ConfigValidator(schema);
      const testConfig = {
        llm: {
          baseURL: 'https://api.example.com',
          model: 'test-model'
        }
      };

      const result = objValidator.validate(testConfig);

      expect(result.valid).toBe(true);
    });
  });

  describe('Array Validation', () => {
    it('should validate valid arrays', () => {
      const schema = {
        type: 'array' as const,
        items: { type: 'string' as const },
        minItems: 1,
        maxItems: 10
      };

      const arrayValidator = new ConfigValidator(schema);
      const result = arrayValidator.validate(['item1', 'item2', 'item3']);

      expect(result.valid).toBe(true);
    });

    it('should reject arrays that are too short', () => {
      const schema = {
        type: 'array' as const,
        minItems: 3
      };

      const arrayValidator = new ConfigValidator(schema);
      const result = arrayValidator.validate(['one', 'two']);

      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('minimum');
    });

    it('should enforce unique items', () => {
      const schema = {
        type: 'array' as const,
        uniqueItems: true
      };

      const arrayValidator = new ConfigValidator(schema);
      const result = arrayValidator.validate(['a', 'b', 'a']);

      expect(result.valid).toBe(false);
      expect(result.errors[0].message).toContain('duplicate');
    });
  });

  describe('LLM Service Validation', () => {
    it('should validate valid LLM service configuration', () => {
      const llmValidator = new ConfigValidator(llmServiceSchema);
      const service = {
        id: 'test-service',
        name: 'Test Service',
        baseURL: 'https://api.example.com',
        model: 'test-model',
        apiKey: 'test-api-key',
        maxConcurrentRequests: 5
      };

      const result = llmValidator.validate(service);

      expect(result.valid).toBe(true);
    });

    it('should reject invalid service ID format', () => {
      const llmValidator = new ConfigValidator(llmServiceSchema);
      const service = {
        id: 'invalid id!',
        name: 'Test Service',
        baseURL: 'https://api.example.com',
        model: 'test-model',
        apiKey: 'test-api-key'
      };

      const result = llmValidator.validate(service);

      expect(result.valid).toBe(false);
    });

    it('should reject invalid URLs', () => {
      const llmValidator = new ConfigValidator(llmServiceSchema);
      const service = {
        id: 'test-service',
        name: 'Test Service',
        baseURL: 'not-a-url',
        model: 'test-model',
        apiKey: 'test-api-key'
      };

      const result = llmValidator.validate(service);

      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.path.includes('baseURL'))).toBe(true);
    });
  });
});

describe('Configuration Sources', () => {
  beforeEach(() => {
    setupTestEnvironment();
  });

  afterEach(() => {
    cleanupTestEnvironment();
  });

  describe('FileConfigSource', () => {
    it('should load configuration from file', async () => {
      const source = new FileConfigSource(APP_JSON_PATH);
      const config = await source.load();

      expect(config).toBeDefined();
      expect(config.promptsDir).toBe('./prompts');
      expect(config.llm).toBeDefined();
    });

    it('should return default values when file does not exist', async () => {
      const source = new FileConfigSource('/nonexistent/file.json');
      const config = await source.load();

      expect(config).toEqual({});
    });

    it('should throw error for required missing files', async () => {
      const source = new FileConfigSource('/nonexistent/file.json', { required: true });

      await expect(source.load()).rejects.toThrow();
    });

    it('should get nested values', async () => {
      const source = new FileConfigSource(APP_JSON_PATH);
      await source.load();

      const baseURL = source.get('llm.baseURL');
      expect(baseURL).toBe('https://api.example.com');

      const model = source.get('llm.model');
      expect(model).toBe('test-model');
    });

    it('should check if keys exist', async () => {
      const source = new FileConfigSource(APP_JSON_PATH);
      await source.load();

      expect(source.has('llm')).toBe(true);
      expect(source.has('llm.baseURL')).toBe(true);
      expect(source.has('nonexistent')).toBe(false);
    });
  });

  describe('EnvironmentConfigSource', () => {
    beforeEach(() => {
      process.env.APP_TEST_VALUE = 'test-value';
      process.env.APP_LLM_BASEURL = 'https://env.example.com';
      process.env.APP_MAX_STEPS = '300';
    });

    afterEach(() => {
      delete process.env.APP_TEST_VALUE;
      delete process.env.APP_LLM_BASEURL;
      delete process.env.APP_MAX_STEPS;
    });

    it('should load environment variables', async () => {
      const source = new EnvironmentConfigSource({ prefix: 'APP_' });
      const config = await source.load();

      expect(config['test.value']).toBe('test-value');
      expect(config['llm.baseurl']).toBe('https://env.example.com');
    });

    it('should parse numeric values', async () => {
      const source = new EnvironmentConfigSource({ prefix: 'APP_' });
      const maxSteps = source.get('max.steps');

      expect(maxSteps).toBe(300);
    });

    it('should parse boolean values', async () => {
      process.env.APP_ENABLE_HTTP = 'true';
      const source = new EnvironmentConfigSource({ prefix: 'APP_' });
      const enableHttp = source.get('enable.http');

      expect(enableHttp).toBe(true);
      delete process.env.APP_ENABLE_HTTP;
    });
  });

  describe('CommandLineConfigSource', () => {
    it('should parse --key=value format', () => {
      const args = ['--maxSteps=500', '--enableHttp=true'];
      const source = new CommandLineConfigSource(args);

      expect(source.get('maxSteps')).toBe(500);
      expect(source.get('enableHttp')).toBe(true);
    });

    it('should parse --key value format', () => {
      const args = ['--model', 'gpt-4', '--maxSteps', '1000'];
      const source = new CommandLineConfigSource(args);

      expect(source.get('model')).toBe('gpt-4');
      expect(source.get('maxSteps')).toBe(1000);
    });

    it('should parse short options', () => {
      const args = ['-p', '3000', '-m', 'test'];
      const source = new CommandLineConfigSource(args);

      expect(source.get('p')).toBe(3000);
      expect(source.get('m')).toBe('test');
    });
  });

  describe('ConfigSourceFactory', () => {
    it('should create file source', () => {
      const source = ConfigSourceFactory.file(APP_JSON_PATH);
      expect(source).toBeInstanceOf(FileConfigSource);
    });

    it('should create environment source', () => {
      const source = ConfigSourceFactory.environment();
      expect(source).toBeInstanceOf(EnvironmentConfigSource);
    });

    it('should create command-line source', () => {
      const source = ConfigSourceFactory.commandLine();
      expect(source).toBeInstanceOf(CommandLineConfigSource);
    });
  });
});

describe('Configuration Merger', () => {
  it('should merge multiple sources by priority', async () => {
    const merger = new ConfigMerger();

    const source1 = ConfigSourceFactory.defaults({ port: 3000, debug: false });
    const source2 = ConfigSourceFactory.runtime({ port: 4000 });

    merger.addSource(source1);
    merger.addSource(source2);

    const result = await merger.merge();

    expect(result.config.port).toBe(4000); // Higher priority wins
    expect(result.config.debug).toBe(false); // From lower priority
  });

  it('should handle merge conflicts with different strategies', async () => {
    const merger = new ConfigMerger({
      conflictResolution: ConflictResolution.LOWER_PRIORITY
    });

    const source1 = ConfigSourceFactory.defaults({ port: 3000 });
    const source2 = ConfigSourceFactory.runtime({ port: 4000 });

    merger.addSource(source1);
    merger.addSource(source2);

    const result = await merger.merge();

    expect(result.config.port).toBe(3000); // Lower priority wins
  });

  it('should deep merge objects', async () => {
    const merger = new ConfigMerger({ deepMerge: true });

    const source1 = ConfigSourceFactory.defaults({
      llm: { baseURL: 'https://api1.com', model: 'model1' }
    });
    const source2 = ConfigSourceFactory.runtime({
      llm: { model: 'model2' }
    });

    merger.addSource(source1);
    merger.addSource(source2);

    const result = await merger.merge();

    expect(result.config.llm.baseURL).toBe('https://api1.com');
    expect(result.config.llm.model).toBe('model2');
  });

  it('should track conflicts', async () => {
    const merger = new ConfigMerger();

    const source1 = ConfigSourceFactory.defaults({ port: 3000 });
    const source2 = ConfigSourceFactory.runtime({ port: 4000 });

    merger.addSource(source1);
    merger.addSource(source2);

    const result = await merger.merge();

    expect(result.conflicts.length).toBeGreaterThan(0);
  });
});

describe('Dynamic Configuration', () => {
  let dynamic: DynamicConfigManager;

  beforeEach(() => {
    dynamic = new DynamicConfigManager();
  });

  afterEach(async () => {
    await dynamic.dispose();
  });

  it('should set and get runtime values', async () => {
    await dynamic.set('test.key', 'test-value');
    const value = await dynamic.get('test.key');

    expect(value).toBe('test-value');
  });

  it('should emit change events', async () => {
    let emittedEvent: any = null;

    dynamic.onAnyChange((event) => {
      emittedEvent = event;
    });

    await dynamic.set('test.key', 'test-value');

    expect(emittedEvent).toBeDefined();
    expect(emittedEvent.key).toBe('test.key');
    expect(emittedEvent.newValue).toBe('test-value');
  });

  it('should track change history', async () => {
    await dynamic.set('key1', 'value1');
    await dynamic.set('key2', 'value2');

    const history = dynamic.getHistory();

    expect(history.length).toBe(2);
  });

  it('should subscribe to specific key changes', async () => {
    let callCount = 0;

    dynamic.onChange('specific.key', () => {
      callCount++;
    });

    await dynamic.set('specific.key', 'value1');
    await dynamic.set('other.key', 'value2');
    await dynamic.set('specific.key', 'value3');

    expect(callCount).toBe(2); // Only specific.key changes
  });

  it('should delete runtime values', async () => {
    await dynamic.set('test.key', 'test-value');
    expect(await dynamic.get('test.key')).toBe('test-value');

    await dynamic.delete('test.key');
    expect(await dynamic.get('test.key')).toBeUndefined();
  });
});

describe('Configuration Security', () => {
  let security: ConfigSecurityManager;

  beforeEach(() => {
    security = new ConfigSecurityManager({ password: 'test-password' });
  });

  describe('Sensitive Field Detection', () => {
    it('should detect sensitive fields by pattern', () => {
      expect(security.isSensitiveField('password')).toBe(true);
      expect(security.isSensitiveField('apiKey')).toBe(true);
      expect(security.isSensitiveField('secret_token')).toBe(true);
      expect(security.isSensitiveField('normalField')).toBe(false);
    });

    it('should mask sensitive values', () => {
      const masked = security.maskValue('my-very-secret-api-key-1234');
      expect(masked).toContain('****');
      expect(masked).not.toBe('my-very-secret-api-key-1234');
    });

    it('should sanitize configuration objects', () => {
      const config = {
        username: 'user123',
        password: 'secret123',
        apiKey: 'key-456',
        normalField: 'public'
      };

      const sanitized = security.sanitizeConfig(config);

      expect(sanitized.username).toBe('user123');
      expect(sanitized.normalField).toBe('public');
      expect(sanitized.password).toContain('****');
      expect(sanitized.apiKey).toContain('****');
    });
  });

  describe('Access Control', () => {
    beforeEach(() => {
      security.addAccessRule({
        id: 'admin-only',
        keyPattern: /password/i,
        operations: [AccessOperation.READ, AccessOperation.WRITE],
        allowedRoles: ['admin']
      });

      security.addAccessRule({
        id: 'public-read',
        keyPattern: /public/i,
        operations: [AccessOperation.READ],
        allowedRoles: []
      });
    });

    it('should allow access for authorized users', () => {
      const result = security.checkAccess('password', AccessOperation.READ, 'admin-user');
      expect(result.allowed).toBe(true);
    });

    it('should deny access for unauthorized users', () => {
      const result = security.checkAccess('password', AccessOperation.READ, 'regular-user');
      expect(result.allowed).toBe(false);
      expect(result.reason).toBeDefined();
    });

    it('should allow public reads', () => {
      const result = security.checkAccess('publicField', AccessOperation.READ, 'anyone');
      expect(result.allowed).toBe(true);
    });
  });

  describe('Audit Logging', () => {
    beforeEach(() => {
      security.setAuditLogging(true);
    });

    it('should log audit entries', () => {
      security.logAudit({
        operation: AccessOperation.READ,
        principal: 'user1',
        key: 'test.key',
        allowed: true
      });

      const log = security.getAuditLog();
      expect(log.length).toBe(1);
      expect(log[0].principal).toBe('user1');
      expect(log[0].operation).toBe(AccessOperation.READ);
    });

    it('should filter audit log by principal', () => {
      security.logAudit({
        operation: AccessOperation.READ,
        principal: 'user1',
        key: 'key1',
        allowed: true
      });

      security.logAudit({
        operation: AccessOperation.WRITE,
        principal: 'user2',
        key: 'key2',
        allowed: true
      });

      const user1Log = security.getAuditLog({ principal: 'user1' });
      expect(user1Log.length).toBe(1);
      expect(user1Log[0].principal).toBe('user1');
    });

    it('should filter audit log by operation', () => {
      security.logAudit({
        operation: AccessOperation.READ,
        principal: 'user1',
        key: 'key1',
        allowed: true
      });

      security.logAudit({
        operation: AccessOperation.WRITE,
        principal: 'user1',
        key: 'key2',
        allowed: true
      });

      const readLog = security.getAuditLog({ operation: AccessOperation.READ });
      expect(readLog.length).toBe(1);
      expect(readLog[0].operation).toBe(AccessOperation.READ);
    });
  });

  describe('Encryption', () => {
    it('should encrypt and decrypt values', async () => {
      const originalValue = 'sensitive-secret-value';

      const encrypted = await security.encrypt(originalValue);
      const decrypted = await security.decrypt(encrypted);

      expect(decrypted).toBe(originalValue);
      expect(encrypted.data).not.toBe(originalValue);
    });

    it('should produce different encrypted values for same input', async () => {
      const value = 'test-value';

      const encrypted1 = await security.encrypt(value);
      const encrypted2 = await security.encrypt(value);

      // Different IV/salt should produce different ciphertext
      expect(encrypted1.data).not.toBe(encrypted2.data);

      // But both should decrypt to the same value
      expect(await security.decrypt(encrypted1)).toBe(value);
      expect(await security.decrypt(encrypted2)).toBe(value);
    });
  });
});

describe('ConfigManager Integration', () => {
  let manager: ConfigManager;

  beforeEach(async () => {
    setupTestEnvironment();
    manager = await createConfigManager({
      configDir: TEST_DIR,
      enableValidation: true,
      useDefaultAccessRules: false, // Disable default restrictive rules
      securityConfig: {
        enableAudit: true,
        password: 'test-password'
      }
    });
  });

  afterEach(async () => {
    await manager.dispose();
    cleanupTestEnvironment();
  });

  it('should load configuration from all sources', async () => {
    const loaded = await manager.load();

    expect(loaded.config).toBeDefined();
    expect(loaded.config.llm).toBeDefined();
    expect(loaded.validation).toBeDefined();
  });

  it('should get configuration values', async () => {
    const maxSteps = await manager.get('maxSteps');
    expect(maxSteps).toBe(200);
  });

  it('should set runtime configuration values', async () => {
    await manager.set('runtimeKey', 'runtime-value');
    const value = await manager.get('runtimeKey');

    expect(value).toBe('runtime-value');
  });

  it('should sanitize configuration for display', async () => {
    const sanitized = await manager.getSanitizedConfig();

    expect(sanitized).toBeDefined();
    // API keys should be masked
    if (sanitized.llm?.apiKey) {
      expect(sanitized.llm.apiKey).toContain('****');
    }
  });

  it('should track audit log', async () => {
    await manager.set('test.key', 'test-value', 'test-user');

    const auditLog = manager.getAuditLog({ principal: 'test-user' });
    expect(auditLog.length).toBeGreaterThan(0);
  });

  it('should provide cache statistics', async () => {
    await manager.load();
    const stats = manager.getCacheStats();

    expect(stats.size).toBeGreaterThan(0);
    expect(stats.timestamp).toBeDefined();
    expect(stats.sources).toBeDefined();
  });
});
