# 加密服务 (Encryption Service)

完整的数据加密解决方案，提供对称加密、非对称加密、密钥管理、密码哈希和 TLS 配置功能。

## 功能特性

### 1. 对称加密 (AES-256-GCM)
- 认证加密模式
- 自动生成 IV
- 支持附加认证数据 (AAD)
- 时间安全的比较

### 2. 非对称加密 (RSA-4096)
- 公钥加密
- 私钥解密
- 密钥对生成
- PKCS#1 OAEP 填充

### 3. 密钥管理
- 密钥生成 (对称/非对称)
- 密钥存储 (内存/文件)
- 密钥轮换
- 密钥过期管理
- 密钥缓存

### 4. 密码哈希
- scrypt 算法 (内存硬)
- 自动盐值生成
- 密码强度验证
- 随机密码生成

### 5. TLS 配置
- HTTPS 强制
- TLS 1.2/1.3 支持
- 安全头中间件
- HSTS 支持

## 快速开始

### 对称加密

```typescript
import { createEncryptionProvider } from './crypto/index';

// 创建加密提供者
const provider = createEncryptionProvider();

// 生成密钥 (32 字节用于 AES-256)
const key = await provider.generateKey(32);

// 加密数据
const plaintext = Buffer.from('Hello, World!');
const encrypted = await provider.encrypt(plaintext, key);

// 解密数据
const decrypted = await provider.decrypt(encrypted, key);
console.log(decrypted.toString()); // 'Hello, World!'
```

### 非对称加密

```typescript
import { createKeyManager, createEncryptionProvider } from './crypto/index';

const keyManager = createKeyManager();
const provider = createEncryptionProvider();

// 生成 RSA 密钥对
const keyPair = await keyManager.generateKey('my-key', {
  algorithm: 'rsa-4096'
});

// 使用公钥加密
const message = Buffer.from('Secret message');
const encrypted = await provider.encryptPublic(message, keyPair.publicKey);

// 使用私钥解密
const decrypted = await provider.decryptPrivate(encrypted, keyPair.privateKey);
console.log(decrypted.toString()); // 'Secret message'
```

### 密钥管理

```typescript
import { createKeyManager } from './crypto/index';

const keyManager = createKeyManager();

// 生成密钥
const key = await keyManager.generateKey('my-app-key', {
  algorithm: 'aes-256-gcm',
  expiresIn: 31536000 // 1 年后过期
});

// 获取密钥
const retrievedKey = await keyManager.getKey('my-app-key');

// 轮换密钥
const newKey = await keyManager.rotateKey('my-app-key', {
  keepOldKey: true,
  oldKeyTTL: 86400 // 保留旧密钥 24 小时
});

// 列出所有密钥
const keyIds = keyManager.listKeys();

// 删除密钥
await keyManager.deleteKey('my-app-key');
```

### 密码哈希

```typescript
import {
  createPasswordHasher,
  hashPassword,
  verifyPassword
} from './crypto/index';

// 快速哈希
const hashed = await hashPassword('MySecurePassword123!');
const isValid = await verifyPassword('MySecurePassword123!', hashed);

// 使用自定义配置
const hasher = createPasswordHasher(
  { algorithm: 'scrypt', iterations: 100000 },
  {
    minLength: 12,
    requireUppercase: true,
    requireNumbers: true,
    requireSpecialChars: true
  }
);

const hashed = await hasher.hash('SecurePass123!');
const validation = hasher.validateStrength('SecurePass123!');

// 生成随机密码
const randomPassword = hasher.generateRandomPassword(20);
```

### TLS 配置

```typescript
import { createTLSConfig, getRecommendedTLSConfig } from './crypto/index';

// 获取推荐配置
const recommended = getRecommendedTLSConfig();

// 创建 TLS 配置
const tlsConfig = createTLSConfig({
  forceHTTPS: true,
  minVersion: 'TLSv1.2',
  certPath: '/path/to/cert.pem',
  keyPath: '/path/to/key.pem'
});

// 验证证书
const validation = tlsConfig.validateCertificates();

// 获取服务器选项
const serverOptions = tlsConfig.getServerOptions();

// 创建中间件
const redirectMiddleware = tlsConfig.createHTTPSRedirectMiddleware();
const hstsMiddleware = tlsConfig.createHSTSMiddleware();
const securityHeadersMiddleware = tlsConfig.createSecurityHeadersMiddleware();
```

## API 参考

### EncryptionProvider

| 方法 | 描述 |
|------|------|
| `encrypt(data, key, options?)` | 对称加密 |
| `decrypt(encrypted, key)` | 对称解密 |
| `encryptPublic(data, publicKey)` | 公钥加密 |
| `decryptPrivate(data, privateKey)` | 私钥解密 |
| `generateKey(length?)` | 生成随机密钥 |
| `generateIV(algorithm?)` | 生成随机 IV |
| `serialize(encrypted)` | 序列化加密数据 |
| `deserialize(data)` | 反序列化加密数据 |

### KeyManager

| 方法 | 描述 |
|------|------|
| `generateKey(keyId, options?)` | 生成密钥 |
| `storeKey(keyId, key)` | 存储密钥 |
| `getKey(keyId)` | 获取密钥 |
| `rotateKey(keyId, options?)` | 轮换密钥 |
| `deleteKey(keyId)` | 删除密钥 |
| `listKeys()` | 列出所有密钥 ID |
| `hasKey(keyId)` | 检查密钥是否存在 |
| `clear()` | 清除所有密钥 |

### PasswordHasher

| 方法 | 描述 |
|------|------|
| `hash(password, options?)` | 哈希密码 |
| `verify(password, hashed)` | 验证密码 |
| `validateStrength(password)` | 验证密码强度 |
| `generateRandomPassword(length?, options?)` | 生成随机密码 |
| `needsRehash(hashed)` | 检查是否需要重新哈希 |

### TLSConfig

| 方法 | 描述 |
|------|------|
| `getServerOptions()` | 获取 HTTPS 服务器选项 |
| `validateCertificates()` | 验证证书配置 |
| `setCertificatePaths(cert, key, ca?)` | 设置证书路径 |
| `createHTTPSRedirectMiddleware()` | 创建 HTTPS 重定向中间件 |
| `createHSTSMiddleware(maxAge?, includeSubDomains?)` | 创建 HSTS 中间件 |
| `createSecurityHeadersMiddleware()` | 创建安全头中间件 |

## 安全最佳实践

### 1. 密钥管理
- **永远不要**在代码中硬编码密钥
- 使用环境变量或密钥管理服务
- 定期轮换密钥
- 使用不同的密钥用于不同的目的

### 2. 密码存储
- 始终使用哈希而不是加密存储密码
- 使用足够的迭代次数 (建议 100,000+)
- 强制执行强密码策略

### 3. 传输安全
- 始终使用 HTTPS
- 启用 HSTS
- 使用最新的 TLS 版本 (1.2+)

### 4. 加密选项
- 优先使用 AES-256-GCM (认证加密)
- 使用 RSA-4096 用于非对称加密
- 每次加密使用新的 IV

## 性能考虑

### 对称加密
- AES-256-GCM 非常快，适合大量数据
- 异步操作避免阻塞事件循环

### 非对称加密
- RSA 操作较慢，仅用于加密小数据 (如密钥)
- 使用混合加密：RSA 加密对称密钥，对称密钥加密数据

### 密码哈希
- scrypt 的内存成本参数影响性能
- 在认证场景中，适当增加计算时间以抵抗暴力破解

## 测试

运行单元测试：

```bash
bun test test/unit/security/crypto.test.ts
```

## 依赖

无外部依赖 - 使用 Node.js 内置的 `crypto` 模块。

## 许可证

MIT
