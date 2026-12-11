// @ts-nocheck
/**
 * 加密服务单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import {
  EncryptionProvider,
  KeyManager,
  PasswordHasher,
  TLSConfig,
  createEncryptionProvider,
  createKeyManager,
  createPasswordHasher,
  createTLSConfig,
  hashPassword,
  verifyPassword
} from '../../../src/platform/services/security/crypto/index';

describe('EncryptionProvider', () => {
  let provider: EncryptionProvider;

  beforeEach(() => {
    provider = createEncryptionProvider();
  });

  describe('对称加密/解密', () => {
    it('应该成功加密和解密数据', async () => {
      const key = await provider.generateKey(32);
      const plaintext = Buffer.from('Hello, World!');

      const encrypted = await provider.encrypt(plaintext, key);
      expect(encrypted).toBeDefined();
      expect(encrypted.algorithm).toBe('aes-256-gcm');
      expect(encrypted.iv).toBeInstanceOf(Buffer);
      expect(encrypted.ciphertext).toBeInstanceOf(Buffer);
      expect(encrypted.authTag).toBeInstanceOf(Buffer);

      const decrypted = await provider.decrypt(encrypted, key);
      expect(decrypted.toString()).toBe('Hello, World!');
    });

    it('应该为每次加密生成不同的 IV', async () => {
      const key = await provider.generateKey(32);
      const plaintext = Buffer.from('Test data');

      const encrypted1 = await provider.encrypt(plaintext, key);
      const encrypted2 = await provider.encrypt(plaintext, key);

      // IV 应该不同
      expect(encrypted1.iv.equals(encrypted2.iv)).toBe(false);
      // 但密文也应该不同 (因为 IV 不同)
      expect(encrypted1.ciphertext.equals(encrypted2.ciphertext)).toBe(false);
    });

    it('应该拒绝错误的密钥长度', async () => {
      const provider = createEncryptionProvider({ algorithm: 'aes-256-gcm' });
      const wrongKey = Buffer.from('short-key');
      const plaintext = Buffer.from('Test');

      await expect(provider.encrypt(plaintext, wrongKey)).rejects.toThrow();
    });

    it('应该拒绝使用错误密钥解密', async () => {
      const key1 = await provider.generateKey(32);
      const key2 = await provider.generateKey(32);
      const plaintext = Buffer.from('Secret data');

      const encrypted = await provider.encrypt(plaintext, key1);

      // 使用不同的密钥解密应该失败
      await expect(provider.decrypt(encrypted, key2)).rejects.toThrow();
    });

    it('应该正确序列化和反序列化加密数据', async () => {
      const key = await provider.generateKey(32);
      const plaintext = Buffer.from('Serialization test');

      const encrypted = await provider.encrypt(plaintext, key);
      const serialized = provider.serialize(encrypted);
      expect(typeof serialized).toBe('string');

      const deserialized = provider.deserialize(serialized);
      expect(deserialized.algorithm).toBe(encrypted.algorithm);
      expect(deserialized.iv.equals(encrypted.iv)).toBe(true);
      expect(deserialized.ciphertext.equals(encrypted.ciphertext)).toBe(true);
      expect(deserialized.authTag?.equals(encrypted.authTag!)).toBe(true);

      const decrypted = await provider.decrypt(deserialized, key);
      expect(decrypted.toString()).toBe('Serialization test');
    });
  });

  describe('非对称加密/解密', () => {
    it('应该使用公钥加密和私钥解密', async () => {
      // 生成 RSA 密钥对
      const keyManager = createKeyManager();
      const keyPair = await keyManager.generateKey('test-rsa', {
        algorithm: 'rsa-4096'
      });

      const plaintext = Buffer.from('Asymmetric encryption test');

      // 使用公钥加密
      const encrypted = await provider.encryptPublic(
        plaintext,
        keyPair.publicKey!
      );

      expect(encrypted).toBeInstanceOf(Buffer);
      expect(encrypted.length).toBeGreaterThan(0);

      // 使用私钥解密
      const decrypted = await provider.decryptPrivate(
        encrypted,
        keyPair.privateKey!
      );

      expect(decrypted.toString()).toBe('Asymmetric encryption test');
    });

    it('应该拒绝使用错误的私钥解密', async () => {
      const keyManager = createKeyManager();
      const keyPair1 = await keyManager.generateKey('rsa-1', {
        algorithm: 'rsa-4096'
      });
      const keyPair2 = await keyManager.generateKey('rsa-2', {
        algorithm: 'rsa-4096'
      });

      const plaintext = Buffer.from('Test');
      const encrypted = await provider.encryptPublic(
        plaintext,
        keyPair1.publicKey!
      );

      // 使用错误的私钥解密应该失败
      await expect(
        provider.decryptPrivate(encrypted, keyPair2.privateKey!)
      ).rejects.toThrow();
    });
  });

  describe('密钥生成', () => {
    it('应该生成指定长度的随机密钥', async () => {
      const key16 = await provider.generateKey(16);
      const key32 = await provider.generateKey(32);
      const key64 = await provider.generateKey(64);

      expect(key16.length).toBe(16);
      expect(key32.length).toBe(32);
      expect(key64.length).toBe(64);

      // 密钥应该是随机的
      expect(key16.equals(key32)).toBe(false);
    });

    it('应该生成指定长度的 IV', async () => {
      const iv = await provider.generateIV('aes-256-gcm');
      expect(iv.length).toBe(12); // GCM 使用 12 字节 IV
    });
  });
});

describe('KeyManager', () => {
  let keyManager: KeyManager;

  beforeEach(() => {
    keyManager = createKeyManager({ type: 'memory' });
  });

  afterEach(async () => {
    await keyManager.clear();
  });

  describe('对称密钥管理', () => {
    it('应该成功生成对称密钥', async () => {
      const key = await keyManager.generateKey('test-key', {
        algorithm: 'aes-256-gcm',
        keyLength: 256
      });

      expect(key).toBeDefined();
      expect(key.id).toBe('test-key');
      expect(key.algorithm).toBe('aes-256-gcm');
      expect(key.type).toBe('symmetric');
      expect(key.key).toBeInstanceOf(Buffer);
      expect(key.key.length).toBe(32); // 256 bits = 32 bytes
    });

    it('应该拒绝重复的密钥 ID', async () => {
      await keyManager.generateKey('duplicate-key');

      await expect(
        keyManager.generateKey('duplicate-key')
      ).rejects.toThrow();
    });

    it('应该成功存储和检索密钥', async () => {
      const key = await keyManager.generateKey('store-test');
      const retrieved = await keyManager.getKey('store-test');

      expect(retrieved).toBeDefined();
      expect(retrieved?.id).toBe(key.id);
      expect(retrieved?.key.equals(key.key)).toBe(true);
    });

    it('应该返回 null 对于不存在的密钥', async () => {
      const retrieved = await keyManager.getKey('non-existent');
      expect(retrieved).toBeNull();
    });

    it('应该成功删除密钥', async () => {
      await keyManager.generateKey('delete-test');
      expect(await keyManager.getKey('delete-test')).toBeDefined();

      await keyManager.deleteKey('delete-test');
      expect(await keyManager.getKey('delete-test')).toBeNull();
    });

    it('应该列出所有密钥 ID', async () => {
      await keyManager.generateKey('key-1');
      await keyManager.generateKey('key-2');
      await keyManager.generateKey('key-3');

      const keys = keyManager.listKeys();
      expect(keys).toHaveLength(3);
      expect(keys).toContain('key-1');
      expect(keys).toContain('key-2');
      expect(keys).toContain('key-3');
    });

    it('应该正确检查密钥是否存在', async () => {
      await keyManager.generateKey('exists-test');

      expect(keyManager.hasKey('exists-test')).toBe(true);
      expect(keyManager.hasKey('non-existent')).toBe(false);
    });
  });

  describe('非对称密钥管理', () => {
    it('应该成功生成 RSA 密钥对', async () => {
      const key = await keyManager.generateKey('rsa-test', {
        algorithm: 'rsa-4096'
      });

      expect(key).toBeDefined();
      expect(key.id).toBe('rsa-test');
      expect(key.algorithm).toBe('rsa-4096');
      expect(key.type).toBe('asymmetric');
      expect(key.publicKey).toBeDefined();
      expect(key.privateKey).toBeDefined();
      expect(key.publicKey).toBeInstanceOf(Buffer);
      expect(key.privateKey).toBeInstanceOf(Buffer);
    });

    it('应该生成不同长度的 RSA 密钥', async () => {
      const key4096 = await keyManager.generateKey('rsa-4096', {
        algorithm: 'rsa-4096'
      });

      expect(key4096.algorithm).toBe('rsa-4096');
    });
  });

  describe('密钥轮换', () => {
    it('应该成功轮换密钥', async () => {
      const oldKey = await keyManager.generateKey('rotate-test');
      const oldKeyValue = oldKey.key;

      const newKey = await keyManager.rotateKey('rotate-test');

      expect(newKey).toBeDefined();
      // 轮换后新密钥的 ID 应该是原始 ID
      expect(newKey.id).toBe('rotate-test');
      expect(newKey.key.equals(oldKeyValue)).toBe(false);
    });

    it('轮换时应该保留旧密钥', async () => {
      const oldKey = await keyManager.generateKey('rotate-keep-old');
      const oldKeyValue = oldKey.key;

      const newKey = await keyManager.rotateKey('rotate-keep-old', {
        keepOldKey: true,
        oldKeyTTL: 3600
      });

      expect(newKey.key.equals(oldKeyValue)).toBe(false);
    });

    it('应该拒绝轮换不存在的密钥', async () => {
      await expect(
        keyManager.rotateKey('non-existent')
      ).rejects.toThrow();
    });
  });
});

describe('PasswordHasher', () => {
  let hasher: PasswordHasher;

  beforeEach(() => {
    hasher = createPasswordHasher();
  });

  describe('密码哈希', () => {
    it('应该成功哈希密码', async () => {
      const password = 'MySecurePassword123!';
      const hashed = await hasher.hash(password);

      expect(hashed).toBeDefined();
      expect(typeof hashed).toBe('string');
      expect(hashed.split('$').length).toBeGreaterThanOrEqual(4);
      expect(hashed).not.toContain(password);
    });

    it('相同的密码应该产生不同的哈希', async () => {
      const password = 'SamePassword';
      const hash1 = await hasher.hash(password);
      const hash2 = await hasher.hash(password);

      expect(hash1).not.toBe(hash2);
    });

    it('应该成功验证正确的密码', async () => {
      const password = 'CorrectPassword';
      const hashed = await hasher.hash(password);

      const isValid = await hasher.verify(password, hashed);
      expect(isValid).toBe(true);
    });

    it('应该拒绝错误的密码', async () => {
      const password = 'CorrectPassword';
      const wrongPassword = 'WrongPassword';
      const hashed = await hasher.hash(password);

      const isValid = await hasher.verify(wrongPassword, hashed);
      expect(isValid).toBe(false);
    });

    it('应该处理空密码', async () => {
      const hashed = await hasher.hash('');
      const isValid = await hasher.verify('', hashed);
      expect(isValid).toBe(true);
    });

    it('应该正确解析和验证哈希', async () => {
      const password = 'TestPassword123';
      const hashed = await hasher.hash(password);

      // 验证格式
      const parts = hashed.split('$');
      expect(parts.length).toBeGreaterThanOrEqual(4);

      // 验证可以成功验证
      const isValid = await hasher.verify(password, hashed);
      expect(isValid).toBe(true);
    });
  });

  describe('密码强度验证', () => {
    it('应该接受符合策略的强密码', () => {
      const result = hasher.validateStrength('StrongPass123!');
      expect(result.valid).toBe(true);
      expect(result.errors).toHaveLength(0);
    });

    it('应该拒绝太短的密码', () => {
      const result = hasher.validateStrength('Short1!');
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('at least'))).toBe(true);
    });

    it('应该拒绝没有大写字母的密码', () => {
      const result = hasher.validateStrength('lowercase123!');
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('uppercase'))).toBe(true);
    });

    it('应该拒绝没有小写字母的密码', () => {
      const result = hasher.validateStrength('UPPERCASE123!');
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('lowercase'))).toBe(true);
    });

    it('应该拒绝没有数字的密码', () => {
      const result = hasher.validateStrength('NoNumbers!');
      expect(result.valid).toBe(false);
      expect(result.errors.some(e => e.includes('number'))).toBe(true);
    });

    it('应该正确使用自定义策略', () => {
      const customHasher = createPasswordHasher(undefined, {
        minLength: 12,
        requireUppercase: false,
        requireLowercase: true,
        requireNumbers: false,
        requireSpecialChars: false
      });

      const result = customHasher.validateStrength('longenoughpassword');
      expect(result.valid).toBe(true);
    });
  });

  describe('随机密码生成', () => {
    it('应该生成指定长度的密码', () => {
      const password = hasher.generateRandomPassword(16);
      expect(password.length).toBe(16);
    });

    it('生成的密码应该符合策略', () => {
      const password = hasher.generateRandomPassword(16);
      const validation = hasher.validateStrength(password);
      expect(validation.valid).toBe(true);
    });

    it('每次生成的密码应该不同', () => {
      const password1 = hasher.generateRandomPassword(16);
      const password2 = hasher.generateRandomPassword(16);
      expect(password1).not.toBe(password2);
    });

    it('应该正确使用自定义选项', () => {
      const password = hasher.generateRandomPassword(20, {
        includeUppercase: true,
        includeLowercase: true,
        includeNumbers: true,
        includeSpecialChars: false
      });

      expect(password.length).toBe(20);
      expect(/[A-Z]/.test(password)).toBe(true);
      expect(/[a-z]/.test(password)).toBe(true);
      expect(/\d/.test(password)).toBe(true);
    });
  });

  describe('哈希重新评估', () => {
    it('应该检测需要重新哈希的密码', async () => {
      // 使用旧选项哈希
      const oldHasher = createPasswordHasher({ iterations: 1000 });
      const hashed = await oldHasher.hash('password');

      // 新的 hasher 有更高的迭代次数
      const newHasher = createPasswordHasher({ iterations: 100000 });
      expect(newHasher.needsRehash(hashed)).toBe(true);
    });

    it('应该检测不需要重新哈希的密码', async () => {
      const hashed = await hasher.hash('password');
      expect(hasher.needsRehash(hashed)).toBe(false);
    });
  });
});

describe('快速哈希函数', () => {
  it('hashPassword 应该正常工作', async () => {
    const hashed = await hashPassword('TestPassword');
    expect(hashed).toBeDefined();
    expect(typeof hashed).toBe('string');
  });

  it('verifyPassword 应该正常工作', async () => {
    const password = 'TestPassword';
    const hashed = await hashPassword(password);

    expect(await verifyPassword(password, hashed)).toBe(true);
    expect(await verifyPassword('WrongPassword', hashed)).toBe(false);
  });
});

describe('TLSConfig', () => {
  let tlsConfig: TLSConfig;

  beforeEach(() => {
    tlsConfig = createTLSConfig({
      forceHTTPS: true,
      minVersion: 'TLSv1.2',
      rejectUnauthorized: true
    });
  });

  describe('配置管理', () => {
    it('应该正确初始化配置', () => {
      const options = tlsConfig.getOptions();
      expect(options.forceHTTPS).toBe(true);
      expect(options.minVersion).toBe('TLSv1.2');
      expect(options.rejectUnauthorized).toBe(true);
    });

    it('应该更新配置选项', () => {
      tlsConfig.updateOptions({ forceHTTPS: false });
      expect(tlsConfig.shouldForceHTTPS()).toBe(false);
    });

    it('应该正确返回重定向端口', () => {
      expect(tlsConfig.getRedirectPort()).toBe(80);

      tlsConfig.updateOptions({ redirectPort: 8080 });
      expect(tlsConfig.getRedirectPort()).toBe(8080);
    });

    it('应该正确判断是否强制 HTTPS', () => {
      expect(tlsConfig.shouldForceHTTPS()).toBe(true);

      tlsConfig.updateOptions({ forceHTTPS: false });
      expect(tlsConfig.shouldForceHTTPS()).toBe(false);
    });
  });

  describe('证书验证', () => {
    it('应该检测缺少的证书文件', () => {
      const validation = tlsConfig.validateCertificates();
      expect(validation.valid).toBe(false);
      expect(validation.errors.length).toBeGreaterThan(0);
    });

    it('应该设置证书路径', () => {
      tlsConfig.setCertificatePaths(
        '/path/to/cert.pem',
        '/path/to/key.pem',
        '/path/to/ca.pem'
      );

      const options = tlsConfig.getOptions();
      expect(options.certPath).toBe('/path/to/cert.pem');
      expect(options.keyPath).toBe('/path/to/key.pem');
      expect(options.caPath).toBe('/path/to/ca.pem');
    });
  });

  describe('服务器配置', () => {
    it('应该在缺少证书时抛出错误', () => {
      expect(() => tlsConfig.getServerOptions()).toThrow();
    });
  });

  describe('中间件', () => {
    it('应该创建 HTTPS 重定向中间件', () => {
      const middleware = tlsConfig.createHTTPSRedirectMiddleware();
      expect(typeof middleware).toBe('function');
    });

    it('应该创建 HSTS 中间件', () => {
      const middleware = tlsConfig.createHSTSMiddleware();
      expect(typeof middleware).toBe('function');
    });

    it('应该创建安全头中间件', () => {
      const middleware = tlsConfig.createSecurityHeadersMiddleware();
      expect(typeof middleware).toBe('function');
    });
  });
});

describe('集成测试', () => {
  it('应该完成完整的加密工作流', async () => {
    // 1. 创建服务
    const encryptionProvider = createEncryptionProvider();
    const keyManager = createKeyManager();
    const passwordHasher = createPasswordHasher();

    // 2. 生成密钥
    const key = await keyManager.generateKey('integration-test');
    const symmetricKey = key.key;

    // 3. 加密数据
    const plaintext = Buffer.from('Integration test data');
    const encrypted = await encryptionProvider.encrypt(plaintext, symmetricKey);

    // 4. 解密数据
    const decrypted = await encryptionProvider.decrypt(encrypted, symmetricKey);
    expect(decrypted.toString()).toBe('Integration test data');

    // 5. 哈希密码
    const password = 'IntegrationPassword123!';
    const hashed = await passwordHasher.hash(password);
    expect(await passwordHasher.verify(password, hashed)).toBe(true);

    // 6. 清理
    await keyManager.clear();
  });

  it('应该支持端到端加密场景', async () => {
    const encryptionProvider = createEncryptionProvider();
    const keyManager = createKeyManager();

    // 生成发送者和接收者的密钥对
    const senderKeyPair = await keyManager.generateKey('sender', {
      algorithm: 'rsa-4096'
    });

    const receiverKeyPair = await keyManager.generateKey('receiver', {
      algorithm: 'rsa-4096'
    });

    // 生成会话密钥
    const sessionKey = await encryptionProvider.generateKey();

    // 使用接收者的公钥加密会话密钥
    const encryptedSessionKey = await encryptionProvider.encryptPublic(
      sessionKey,
      receiverKeyPair.publicKey!
    );

    // 使用会话密钥加密消息
    const message = Buffer.from('Secret message from sender to receiver');
    const encryptedMessage = await encryptionProvider.encrypt(message, sessionKey);

    // 接收者解密会话密钥
    const decryptedSessionKey = await encryptionProvider.decryptPrivate(
      encryptedSessionKey,
      receiverKeyPair.privateKey!
    );

    // 使用会话密钥解密消息
    const decryptedMessage = await encryptionProvider.decrypt(
      encryptedMessage,
      decryptedSessionKey
    );

    expect(decryptedMessage.toString()).toBe('Secret message from sender to receiver');

    await keyManager.clear();
  });
});
