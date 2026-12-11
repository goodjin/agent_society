// @ts-nocheck
/**
 * JWT 认证单元测试
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';
import { JWTAuth } from '@/platform/services/security/auth/jwt_auth';
import type { JWTConfig, AuthUser } from '@/platform/services/security/auth/types';

describe('JWTAuth', () => {
  let jwtAuth: JWTAuth;
  let config: JWTConfig;
  let testUser: AuthUser;

  beforeEach(() => {
    config = {
      secret: 'test-secret-key-at-least-32-characters-long',
      algorithm: 'HS256',
      accessTokenExpiration: 3600,
      refreshTokenExpiration: 604800,
      issuer: 'ai-society',
      audience: 'ai-society-api'
    };

    jwtAuth = new JWTAuth(config);

    testUser = {
      id: 'user-123',
      username: 'testuser',
      email: 'test@example.com',
      roles: ['user'],
      permissions: ['read', 'write']
    };
  });

  afterEach(() => {
    jwtAuth.destroy();
  });

  describe('generateToken', () => {
    it('should generate a valid token', () => {
      const token = jwtAuth.generateToken(testUser);

      expect(token).toBeDefined();
      expect(token.accessToken).toBeString();
      expect(token.refreshToken).toBeString();
      expect(token.tokenType).toBe('Bearer');
      expect(token.expiresIn).toBe(3600);
      expect(token.issuedAt).toBeNumber();
    });

    it('should generate different tokens for each call', () => {
      const token1 = jwtAuth.generateToken(testUser);
      const token2 = jwtAuth.generateToken(testUser);

      expect(token1.accessToken).not.toBe(token2.accessToken);
      expect(token1.refreshToken).not.toBe(token2.refreshToken);
    });

    it('should include custom claims in token', () => {
      const customClaims = { deviceId: 'device-123', location: 'US' };
      const token = jwtAuth.generateToken(testUser, customClaims);

      const payload = jwtAuth.parseJWT(token.accessToken);
      expect(payload?.data).toMatchObject(customClaims);
      expect(payload?.data?.username).toBe(testUser.username);
      expect(payload?.data?.email).toBe(testUser.email);
    });
  });

  describe('verifyJWT', () => {
    it('should verify a valid token', () => {
      const token = jwtAuth.generateToken(testUser);
      const result = jwtAuth.verifyJWT(token.accessToken);

      expect(result.valid).toBeTrue();
      expect(result.payload).toBeDefined();
      expect(result.payload?.sub).toBe(testUser.id);
      expect(result.payload?.iss).toBe(config.issuer);
      expect(result.payload?.aud).toBe(config.audience);
    });

    it('should reject an invalid token', () => {
      const invalidToken = 'invalid.token.here';
      const result = jwtAuth.verifyJWT(invalidToken);

      expect(result.valid).toBeFalse();
      expect(result.error).toBeDefined();
    });

    it('should reject a tampered token', () => {
      const token = jwtAuth.generateToken(testUser);
      const tamperedToken = token.accessToken + 'tampered';

      const result = jwtAuth.verifyJWT(tamperedToken);
      expect(result.valid).toBeFalse();
    });

    it('should reject a token with wrong signature', () => {
      const otherJwtAuth = new JWTAuth({
        ...config,
        secret: 'different-secret-key-for-signing'
      });

      const token = jwtAuth.generateToken(testUser);
      const result = otherJwtAuth.verifyJWT(token.accessToken);

      expect(result.valid).toBeFalse();
      otherJwtAuth.destroy();
    });

    it('should reject an expired token', async () => {
      const shortLivedConfig = { ...config, accessTokenExpiration: -1 };
      const shortLivedJwt = new JWTAuth(shortLivedConfig);

      const token = shortLivedJwt.generateToken(testUser);
      // Wait a bit to ensure expiration
      await new Promise(resolve => setTimeout(resolve, 100));

      const result = shortLivedJwt.verifyJWT(token.accessToken);
      expect(result.valid).toBeFalse();
      expect(result.error).toContain('expired');

      shortLivedJwt.destroy();
    });
  });

  describe('parseJWT', () => {
    it('should parse a valid JWT', () => {
      const token = jwtAuth.generateToken(testUser);
      const payload = jwtAuth.parseJWT(token.accessToken);

      expect(payload).toBeDefined();
      expect(payload?.sub).toBe(testUser.id);
      expect(payload?.data?.username).toBe(testUser.username);
      expect(payload?.data?.email).toBe(testUser.email);
      expect(payload?.roles).toEqual(testUser.roles);
      expect(payload?.scope).toEqual(testUser.permissions);
    });

    it('should return null for invalid JWT', () => {
      const payload = jwtAuth.parseJWT('invalid.token');
      expect(payload).toBeNull();
    });
  });

  describe('decodeToken', () => {
    it('should decode token without verification', () => {
      const token = jwtAuth.generateToken(testUser);
      const payload = jwtAuth.decodeToken(token.accessToken);

      expect(payload).toBeDefined();
      expect(payload?.sub).toBe(testUser.id);
    });

    it('should decode tampered token', () => {
      const token = jwtAuth.generateToken(testUser);
      const parts = token.accessToken.split('.');
      const tamperedToken = `${parts[0]}.${parts[1]}.tampered`;

      const payload = jwtAuth.decodeToken(tamperedToken);
      expect(payload).toBeDefined();
    });
  });

  describe('refreshToken', () => {
    it('should generate a new token', () => {
      const token = jwtAuth.generateToken(testUser);
      const result = jwtAuth.refreshToken(token.refreshToken, testUser);

      expect(result.success).toBeTrue();
      expect(result.token).toBeDefined();
      expect(result.token?.accessToken).not.toBe(token.accessToken);
      expect(result.token?.refreshToken).not.toBe(token.refreshToken);
    });
  });

  describe('revokeToken', () => {
    it('should revoke a valid token', () => {
      const token = jwtAuth.generateToken(testUser);
      const result = jwtAuth.revokeToken(token.accessToken);

      expect(result.success).toBeTrue();

      // Token should now be invalid
      const verifyResult = jwtAuth.verifyJWT(token.accessToken);
      expect(verifyResult.valid).toBeFalse();
      expect(verifyResult.error).toContain('revoked');
    });

    it('should fail to revoke invalid token', () => {
      const result = jwtAuth.revokeToken('invalid.token');

      expect(result.success).toBeFalse();
      expect(result.error).toBeDefined();
    });
  });

  describe('getTokenTimeRemaining', () => {
    it('should return remaining time for valid token', () => {
      const token = jwtAuth.generateToken(testUser);
      const remaining = jwtAuth.getTokenTimeRemaining(token.accessToken);

      expect(remaining).toBeNumber();
      expect(remaining).toBeGreaterThan(0);
      expect(remaining).toBeLessThanOrEqual(config.accessTokenExpiration);
    });

    it('should return null for invalid token', () => {
      const remaining = jwtAuth.getTokenTimeRemaining('invalid.token');
      expect(remaining).toBeNull();
    });
  });

  describe('isTokenExpiringSoon', () => {
    it('should detect tokens expiring soon', () => {
      const shortLivedConfig = { ...config, accessTokenExpiration: 200 };
      const shortLivedJwt = new JWTAuth(shortLivedConfig);

      const token = shortLivedJwt.generateToken(testUser);
      const isExpiringSoon = shortLivedJwt.isTokenExpiringSoon(token.accessToken, 300);

      expect(isExpiringSoon).toBeTrue();
      shortLivedJwt.destroy();
    });

    it('should return false for tokens not expiring soon', () => {
      const token = jwtAuth.generateToken(testUser);
      const isExpiringSoon = jwtAuth.isTokenExpiringSoon(token.accessToken, 300);

      expect(isExpiringSoon).toBeFalse();
    });
  });
});

/**
 * TOTP 认证单元测试
 */

import { TOTPAuth, MFAAuthManager, BackupCodesGenerator } from '@/platform/services/security/auth/otp_auth';

describe('TOTPAuth', () => {
  let totpAuth: TOTPAuth;

  beforeEach(() => {
    totpAuth = new TOTPAuth({
      digits: 6,
      period: 30,
      window: 1,
      algorithm: 'sha1'
    });
  });

  describe('generateSecret', () => {
    it('should generate a random secret', () => {
      const secret = totpAuth.generateSecret();

      expect(secret).toBeString();
      expect(secret.length).toBeGreaterThan(0);
    });

    it('should generate different secrets', () => {
      const secret1 = totpAuth.generateSecret();
      const secret2 = totpAuth.generateSecret();

      expect(secret1).not.toBe(secret2);
    });
  });

  describe('generateTOTP', () => {
    it('should generate a 6-digit code', () => {
      const secret = 'JBSWY3DPEHPK3PXP';
      const code = totpAuth.generateTOTP(secret);

      expect(code).toBeString();
      expect(code.length).toBe(6);
      expect(/^\d+$/.test(code)).toBeTrue();
    });

    it('should generate same code for same time window', () => {
      const secret = 'JBSWY3DPEHPK3PXP';
      const timestamp = Date.now();

      const code1 = totpAuth.generateTOTP(secret, timestamp);
      const code2 = totpAuth.generateTOTP(secret, timestamp);

      expect(code1).toBe(code2);
    });
  });

  describe('verifyTOTP', () => {
    it('should verify a valid TOTP code', () => {
      const secret = 'JBSWY3DPEHPK3PXP';
      const code = totpAuth.generateTOTP(secret);

      const isValid = totpAuth.verifyTOTP(secret, code);
      expect(isValid).toBeTrue();
    });

    it('should reject an invalid TOTP code', () => {
      const secret = 'JBSWY3DPEHPK3PXP';
      const invalidCode = '000000';

      const isValid = totpAuth.verifyTOTP(secret, invalidCode);
      expect(isValid).toBeFalse();
    });

    it('should verify code within time window', () => {
      const secret = 'JBSWY3DPEHPK3PXP';
      const timestamp = Date.now();
      const code = totpAuth.generateTOTP(secret, timestamp);

      // Verify at slightly different time (within window)
      const isValid = totpAuth.verifyTOTP(secret, code, timestamp + 15000);
      expect(isValid).toBeTrue();
    });
  });

  describe('generateQRCodeURI', () => {
    it('should generate valid otpauth URI', () => {
      const secret = 'JBSWY3DPEHPK3PXP';
      const uri = totpAuth.generateQRCodeURI(secret, 'user@example.com', 'TestService');

      expect(uri).toMatch(/^otpauth:\/\/totp\//);
      expect(uri).toContain('TestService:user%40example.com'); // Account part is URL encoded
      expect(uri).toContain(`secret=${secret}`);
      expect(uri).toContain('issuer=TestService');
    });
  });

  describe('getTimeRemaining', () => {
    it('should return time remaining in current period', () => {
      const remaining = totpAuth.getTimeRemaining();

      expect(remaining).toBeNumber();
      expect(remaining).toBeGreaterThan(0);
      expect(remaining).toBeLessThanOrEqual(30);
    });
  });
});

describe('BackupCodesGenerator', () => {
  let generator: BackupCodesGenerator;

  beforeEach(() => {
    generator = new BackupCodesGenerator();
  });

  describe('generateBackupCodes', () => {
    it('should generate default 10 codes', () => {
      const codes = generator.generateBackupCodes();

      expect(codes).toHaveLength(10);
      codes.forEach(code => {
        expect(code).toMatch(/^[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}$/);
      });
    });

    it('should generate custom number of codes', () => {
      const codes = generator.generateBackupCodes(5);

      expect(codes).toHaveLength(5);
    });

    it('should generate unique codes', () => {
      const codes = generator.generateBackupCodes(10);
      const uniqueCodes = new Set(codes);

      expect(uniqueCodes.size).toBe(10);
    });
  });

  describe('validateBackupCodeFormat', () => {
    it('should validate correct format', () => {
      expect(generator.validateBackupCodeFormat('1234-5678-9ABC-DEF0')).toBeTrue();
    });

    it('should reject incorrect format', () => {
      expect(generator.validateBackupCodeFormat('invalid')).toBeFalse();
      expect(generator.validateBackupCodeFormat('1234-5678-9ABC')).toBeFalse();
    });
  });

  describe('normalizeBackupCode', () => {
    it('should normalize codes with dashes', () => {
      const normalized = generator.normalizeBackupCode('1234-5678-9ABC-DEF0');
      expect(normalized).toBe('123456789ABCDEF0');
    });

    it('should convert to uppercase', () => {
      const normalized = generator.normalizeBackupCode('1234-5678-9abc-def0');
      expect(normalized).toBe('123456789ABCDEF0');
    });
  });
});

describe('MFAAuthManager', () => {
  let mfaManager: MFAAuthManager;

  beforeEach(() => {
    mfaManager = new MFAAuthManager();
  });

  describe('enableUserTOTP', () => {
    it('should enable TOTP for user', () => {
      const result = mfaManager.enableUserTOTP('user-123');

      expect(result.secret).toBeString();
      expect(result.qrCodeURI).toMatch(/^otpauth:\/\/totp\//);
    });
  });

  describe('generateUserBackupCodes', () => {
    it('should generate backup codes for user', () => {
      const codes = mfaManager.generateUserBackupCodes('user-123', 5);

      expect(codes).toHaveLength(5);
    });

    it('should store backup codes for user', () => {
      mfaManager.generateUserBackupCodes('user-123', 5);

      expect(mfaManager.isUserMFAEnabled('user-123')).toBeTrue();
    });
  });

  describe('verifyBackupCode', () => {
    it('should verify valid backup code', () => {
      const codes = mfaManager.generateUserBackupCodes('user-123', 1);
      const code = codes[0];

      expect(mfaManager.verifyBackupCode('user-123', code)).toBeTrue();
    });

    it('should reject invalid backup code', () => {
      mfaManager.generateUserBackupCodes('user-123', 1);

      expect(mfaManager.verifyBackupCode('user-123', '0000-0000-0000-0000')).toBeFalse();
    });

    it('should not allow reuse of backup code', () => {
      const codes = mfaManager.generateUserBackupCodes('user-123', 1);
      const code = codes[0];

      expect(mfaManager.verifyBackupCode('user-123', code)).toBeTrue();
      expect(mfaManager.verifyBackupCode('user-123', code)).toBeFalse();
    });
  });

  describe('getRemainingBackupCodes', () => {
    it('should return remaining codes count', () => {
      mfaManager.generateUserBackupCodes('user-123', 10);
      mfaManager.verifyBackupCode('user-123', 'invalid'); // invalid attempt

      expect(mfaManager.getRemainingBackupCodes('user-123')).toBe(10);
    });

    it('should decrease after using code', () => {
      const codes = mfaManager.generateUserBackupCodes('user-123', 5);
      mfaManager.verifyBackupCode('user-123', codes[0]);

      expect(mfaManager.getRemainingBackupCodes('user-123')).toBe(4);
    });
  });

  describe('disableUserMFA', () => {
    it('should disable MFA for user', () => {
      mfaManager.generateUserBackupCodes('user-123', 5);
      mfaManager.disableUserMFA('user-123');

      expect(mfaManager.isUserMFAEnabled('user-123')).toBeFalse();
    });
  });
});

/**
 * 会话管理单元测试
 */

import { SessionManager, MemorySessionStore } from '@/platform/services/security/auth/session_manager';

describe('SessionManager', () => {
  let sessionManager: SessionManager;
  let testUser: AuthUser;

  beforeEach(() => {
    const config = {
      expiration: 3600,
      refreshThreshold: 300,
      maxConcurrentSessions: 5,
      persistent: true,
      storage: 'memory' as const
    };

    sessionManager = new SessionManager(config, new MemorySessionStore());

    testUser = {
      id: 'user-123',
      username: 'testuser',
      email: 'test@example.com',
      roles: ['user'],
      permissions: ['read', 'write']
    };
  });

  afterEach(() => {
    sessionManager.destroy();
  });

  describe('createSession', () => {
    it('should create a valid session', async () => {
      const session = await sessionManager.createSession(
        testUser,
        '127.0.0.1',
        'Mozilla/5.0'
      );

      expect(session).toBeDefined();
      expect(session.id).toBeString();
      expect(session.userId).toBe(testUser.id);
      expect(session.createdAt).toBeNumber();
      expect(session.expiresAt).toBeNumber();
      expect(session.ipAddress).toBe('127.0.0.1');
      expect(session.userAgent).toBe('Mozilla/5.0');
      expect(session.data?.fingerprint).toBeDefined();
    });

    it('should store custom data', async () => {
      const customData = { deviceId: 'device-123' };
      const session = await sessionManager.createSession(testUser, undefined, undefined, customData);

      expect(session.data?.deviceId).toBe('device-123');
    });

    it('should enforce max concurrent sessions', async () => {
      const config = {
        expiration: 3600,
        refreshThreshold: 300,
        maxConcurrentSessions: 2,
        persistent: true,
        storage: 'memory' as const
      };

      const limitedSessionManager = new SessionManager(config, new MemorySessionStore());

      // Create max sessions
      await limitedSessionManager.createSession(testUser);
      await limitedSessionManager.createSession(testUser);

      // Create one more, should remove oldest
      const session3 = await limitedSessionManager.createSession(testUser);
      const allSessions = await limitedSessionManager.getUserSessions(testUser.id);

      expect(allSessions.length).toBeLessThanOrEqual(2);

      limitedSessionManager.destroy();
    });
  });

  describe('getSession', () => {
    it('should retrieve existing session', async () => {
      const created = await sessionManager.createSession(testUser);
      const retrieved = await sessionManager.getSession(created.id);

      expect(retrieved).toBeDefined();
      expect(retrieved?.id).toBe(created.id);
    });

    it('should return null for non-existent session', async () => {
      const session = await sessionManager.getSession('non-existent');
      expect(session).toBeNull();
    });

    it('should return null for expired session', async () => {
      const shortLivedConfig = {
        expiration: 0,
        refreshThreshold: 300,
        maxConcurrentSessions: 5,
        persistent: true,
        storage: 'memory' as const
      };

      const shortLivedManager = new SessionManager(shortLivedConfig, new MemorySessionStore());
      const session = await shortLivedManager.createSession(testUser);

      // Wait for expiration
      await new Promise(resolve => setTimeout(resolve, 10));

      const retrieved = await shortLivedManager.getSession(session.id);
      expect(retrieved).toBeNull();

      shortLivedManager.destroy();
    });
  });

  describe('validateSession', () => {
    it('should validate valid session', async () => {
      const session = await sessionManager.createSession(testUser, '127.0.0.1', 'Mozilla/5.0');

      const result = await sessionManager.validateSession(
        session.id,
        '127.0.0.1',
        'Mozilla/5.0'
      );

      expect(result.valid).toBeTrue();
      expect(result.session).toBeDefined();
    });

    it('should reject session with different fingerprint', async () => {
      const session = await sessionManager.createSession(testUser, '127.0.0.1', 'Mozilla/5.0');

      const result = await sessionManager.validateSession(
        session.id,
        '192.168.1.1', // Different IP
        'Mozilla/5.0'
      );

      expect(result.valid).toBeFalse();
      expect(result.error).toContain('fingerprint');
    });
  });

  describe('deleteSession', () => {
    it('should delete existing session', async () => {
      const session = await sessionManager.createSession(testUser);
      await sessionManager.deleteSession(session.id);

      const retrieved = await sessionManager.getSession(session.id);
      expect(retrieved).toBeNull();
    });
  });

  describe('deleteUserSessions', () => {
    it('should delete all user sessions', async () => {
      await sessionManager.createSession(testUser);
      await sessionManager.createSession(testUser);
      await sessionManager.createSession(testUser);

      await sessionManager.deleteUserSessions(testUser.id);

      const sessions = await sessionManager.getUserSessions(testUser.id);
      expect(sessions).toHaveLength(0);
    });
  });

  describe('refreshSession', () => {
    it('should extend session expiration', async () => {
      const session = await sessionManager.createSession(testUser);
      const originalExpiresAt = session.expiresAt;

      // Wait a bit
      await new Promise(resolve => setTimeout(resolve, 10));

      const refreshed = await sessionManager.refreshSession(session.id);

      expect(refreshed).toBeDefined();
      expect(refreshed?.expiresAt).toBeGreaterThan(originalExpiresAt);
    });
  });

  describe('serializeSession', () => {
    it('should serialize session to string', async () => {
      const session = await sessionManager.createSession(testUser);
      const serialized = sessionManager.serializeSession(session);

      expect(serialized).toBeString();
      expect(serialized).toContain(session.id);
    });

    it('should parse serialized session', async () => {
      const session = await sessionManager.createSession(testUser);
      const serialized = sessionManager.serializeSession(session);
      const parsedId = sessionManager.parseSessionCookie(serialized);

      expect(parsedId).toBe(session.id);
    });

    it('should return null for invalid serialized session', () => {
      const parsed = sessionManager.parseSessionCookie('invalid');
      expect(parsed).toBeNull();
    });
  });
});

/**
 * OAuth 认证单元测试
 */

import { OAuthClient } from '@/platform/services/security/auth/oauth';

describe('OAuthClient', () => {
  let oauthClient: OAuthClient;
  const oauthConfig = {
    providers: {
      google: {
        clientId: 'google-client-id',
        clientSecret: 'google-client-secret',
        authorizationURL: 'https://accounts.google.com/o/oauth2/v2/auth',
        tokenURL: 'https://oauth2.googleapis.com/token',
        userInfoURL: 'https://www.googleapis.com/oauth2/v2/userinfo',
        scope: ['openid', 'profile', 'email']
      }
    },
    callbackURL: '/auth/oauth/callback',
    redirectURL: 'http://localhost:3000'
  };

  beforeEach(() => {
    oauthClient = new OAuthClient(oauthConfig);
  });

  afterEach(() => {
    oauthClient.clearStates();
  });

  describe('generateAuthorizationURL', () => {
    it('should generate authorization URL', () => {
      const { url, state } = oauthClient.generateAuthorizationURL('google');

      expect(url).toMatch(/^https:\/\/accounts\.google\.com\//);
      expect(state).toBeString();
      expect(url).toContain('client_id=google-client-id');
      expect(url).toContain(`state=${state}`);
    });

    it('should include custom scope', () => {
      const { url } = oauthClient.generateAuthorizationURL(
        'google',
        undefined,
        ['custom-scope']
      );

      expect(url).toContain('scope=custom-scope');
    });
  });

  describe('verifyState', () => {
    it('should verify valid state', () => {
      const { state } = oauthClient.generateAuthorizationURL('google');
      const stateData = oauthClient.verifyState(state);

      expect(stateData).toBeDefined();
      expect(stateData?.provider).toBe('google');
    });

    it('should return null for invalid state', () => {
      const stateData = oauthClient.verifyState('invalid-state');
      expect(stateData).toBeNull();
    });

    it('should consume state after verification', () => {
      const { state } = oauthClient.generateAuthorizationURL('google');
      oauthClient.verifyState(state);

      const stateData = oauthClient.verifyState(state);
      expect(stateData).toBeNull();
    });
  });

  describe('mapOAuthUserToAuthUser', () => {
    it('should map OAuth user to auth user', () => {
      const oauthUser = {
        id: 'google-123',
        email: 'user@gmail.com',
        name: 'Test User',
        verified: true
      };

      const authUser = oauthClient.mapOAuthUserToAuthUser('google', oauthUser);

      expect(authUser.id).toBe('google:google-123');
      expect(authUser.username).toBe('Test User');
      expect(authUser.email).toBe('user@gmail.com');
      expect(authUser.roles).toEqual(['user']);
      expect(authUser.permissions).toEqual(['read']);
    });

    it('should store provider info in attributes', () => {
      const oauthUser = { id: '123' };
      const authUser = oauthClient.mapOAuthUserToAuthUser('google', oauthUser);

      expect(authUser.attributes?.provider).toBe('google');
      expect(authUser.attributes?.providerId).toBe('123');
    });
  });
});
