/**
 * i18n 管理器单元测试
 * Internationalization Manager Unit Tests
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

// 模拟 i18n 管理器（在实际使用中应该导入真实的模块）
class MockI18nManager {
  private currentLanguage: string = 'zh-CN';
  private resourcesCache: Map<string, any> = new Map();
  private listeners: Array<(lang: string) => void> = [];

  private mockResources = {
    'zh-CN': {
      common: {
        loading: '加载中...',
        error: '错误',
        success: '成功'
      },
      test: {
        hello: '你好',
        welcome: '欢迎 {{name}}',
        items: '{{count}} 项'
      }
    },
    'en-US': {
      common: {
        loading: 'Loading...',
        error: 'Error',
        success: 'Success'
      },
      test: {
        hello: 'Hello',
        welcome: 'Welcome {{name}}',
        items: '{{count}} items'
      }
    }
  };

  async init(options?: any) {
    this.currentLanguage = options?.defaultLanguage || 'zh-CN';
    await this.loadLanguageResources(this.currentLanguage);
  }

  private async loadLanguageResources(langCode: string) {
    if (!this.resourcesCache.has(langCode)) {
      this.resourcesCache.set(langCode, this.mockResources[langCode] || {});
    }
  }

  t(key: string, params: Record<string, any> = {}): string {
    const resources = this.resourcesCache.get(this.currentLanguage) || {};
    const keys = key.split('.');
    let translation: any = resources;

    for (const k of keys) {
      if (translation && typeof translation === 'object' && k in translation) {
        translation = translation[k];
      } else {
        return key;
      }
    }

    if (typeof translation !== 'string') {
      return key;
    }

    // 替换参数
    if (params && Object.keys(params).length > 0) {
      return translation.replace(/\{\{(\w+)\}\}/g, (match, paramKey) => {
        return params[paramKey] !== undefined ? params[paramKey] : match;
      });
    }

    return translation;
  }

  async changeLanguage(langCode: string) {
    await this.loadLanguageResources(langCode);
    this.currentLanguage = langCode;
    this.notifyListeners(langCode);
  }

  getLanguage(): string {
    return this.currentLanguage;
  }

  getSupportedLanguages() {
    return [
      { code: 'zh-CN', name: '简体中文', flag: '🇨🇳' },
      { code: 'en-US', name: 'English', flag: '🇺🇸' }
    ];
  }

  addChangeListener(callback: (lang: string) => void) {
    this.listeners.push(callback);
  }

  removeChangeListener(callback: (lang: string) => void) {
    const index = this.listeners.indexOf(callback);
    if (index > -1) {
      this.listeners.splice(index, 1);
    }
  }

  private notifyListeners(langCode: string) {
    this.listeners.forEach(callback => {
      try {
        callback(langCode);
      } catch (error) {
        console.error('监听器执行错误:', error);
      }
    });
  }

  formatDate(date: Date, options: Intl.DateTimeFormatOptions = {}): string {
    const defaultOptions = {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    };
    return new Intl.DateTimeFormat(this.currentLanguage, { ...defaultOptions, ...options }).format(date);
  }

  formatNumber(num: number, options: Intl.NumberFormatOptions = {}): string {
    return new Intl.NumberFormat(this.currentLanguage, options).format(num);
  }

  formatCurrency(amount: number, currency: string = 'USD'): string {
    return new Intl.NumberFormat(this.currentLanguage, {
      style: 'currency',
      currency: currency
    }).format(amount);
  }

  isRTL(): boolean {
    const supportedLanguages = this.getSupportedLanguages();
    const langInfo = supportedLanguages.find(lang => lang.code === this.currentLanguage);
    return langInfo && 'rtl' in langInfo;
  }
}

describe('I18nManager', () => {
  let i18n: MockI18nManager;

  beforeEach(async () => {
    i18n = new MockI18nManager();
    await i18n.init();
  });

  afterEach(() => {
    i18n = null as any;
  });

  describe('初始化', () => {
    it('应该成功初始化', async () => {
      expect(i18n).toBeDefined();
      expect(i18n.getLanguage()).toBe('zh-CN');
    });

    it('应该支持自定义默认语言', async () => {
      const customI18n = new MockI18nManager();
      await customI18n.init({ defaultLanguage: 'en-US' });
      expect(customI18n.getLanguage()).toBe('en-US');
    });
  });

  describe('翻译功能', () => {
    it('应该正确翻译简单的键', () => {
      expect(i18n.t('common.loading')).toBe('加载中...');
      expect(i18n.t('common.error')).toBe('错误');
      expect(i18n.t('common.success')).toBe('成功');
    });

    it('应该支持参数替换', () => {
      expect(i18n.t('test.welcome', { name: 'World' })).toBe('欢迎 World');
      expect(i18n.t('test.items', { count: 5 })).toBe('5 项');
    });

    it('对于不存在的键应该返回键本身', () => {
      expect(i18n.t('nonexistent.key')).toBe('nonexistent.key');
    });

    it('应该支持嵌套命名空间', () => {
      expect(i18n.t('test.hello')).toBe('你好');
    });
  });

  describe('语言切换', () => {
    it('应该成功切换语言', async () => {
      await i18n.changeLanguage('en-US');
      expect(i18n.getLanguage()).toBe('en-US');
      expect(i18n.t('common.loading')).toBe('Loading...');
    });

    it('切换后应该更新翻译', async () => {
      expect(i18n.t('test.hello')).toBe('你好');
      await i18n.changeLanguage('en-US');
      expect(i18n.t('test.hello')).toBe('Hello');
    });
  });

  describe('监听器', () => {
    it('应该支持添加监听器', async () => {
      let called = false;
      const callback = (lang: string) => {
        called = true;
        expect(lang).toBe('en-US');
      };

      i18n.addChangeListener(callback);
      await i18n.changeLanguage('en-US');

      expect(called).toBe(true);
    });

    it('应该支持移除监听器', async () => {
      let callCount = 0;
      const callback = () => {
        callCount++;
      };

      i18n.addChangeListener(callback);
      i18n.removeChangeListener(callback);
      await i18n.changeLanguage('en-US');

      expect(callCount).toBe(0);
    });

    it('应该支持多个监听器', async () => {
      let callCount = 0;
      const callback1 = () => { callCount++; };
      const callback2 = () => { callCount++; };

      i18n.addChangeListener(callback1);
      i18n.addChangeListener(callback2);
      await i18n.changeLanguage('en-US');

      expect(callCount).toBe(2);
    });
  });

  describe('日期格式化', () => {
    it('应该正确格式化日期（中文）', () => {
      const date = new Date('2024-01-15');
      const formatted = i18n.formatDate(date);
      expect(formatted).toContain('2024');
      expect(formatted).toContain('1');
      expect(formatted).toContain('15');
    });

    it('应该支持自定义格式化选项', () => {
      const date = new Date('2024-01-15');
      const formatted = i18n.formatDate(date, { year: '2-digit' });
      expect(formatted).toContain('24');
    });
  });

  describe('数字格式化', () => {
    it('应该正确格式化数字（中文）', () => {
      expect(i18n.formatNumber(1234.56)).toBe('1,234.56');
    });

    it('应该支持自定义格式化选项', () => {
      const formatted = i18n.formatNumber(1234.56, { maximumFractionDigits: 0 });
      expect(formatted).toBe('1,235');
    });
  });

  describe('货币格式化', () => {
    it('应该正确格式化美元', () => {
      const formatted = i18n.formatCurrency(1234.56, 'USD');
      expect(formatted).toContain('$');
      expect(formatted).toContain('1,234.56');
    });

    it('应该正确格式化人民币', async () => {
      await i18n.changeLanguage('zh-CN');
      const formatted = i18n.formatCurrency(1234.56, 'CNY');
      expect(formatted).toContain('¥');
      expect(formatted).toContain('1,234.56');
    });
  });

  describe('RTL 检测', () => {
    it('中文应该不是 RTL', () => {
      expect(i18n.isRTL()).toBe(false);
    });

    it('英文应该不是 RTL', async () => {
      await i18n.changeLanguage('en-US');
      expect(i18n.isRTL()).toBe(false);
    });
  });

  describe('支持的语言', () => {
    it('应该返回支持的语言列表', () => {
      const languages = i18n.getSupportedLanguages();
      expect(Array.isArray(languages)).toBe(true);
      expect(languages.length).toBeGreaterThan(0);
      expect(languages[0]).toHaveProperty('code');
      expect(languages[0]).toHaveProperty('name');
      expect(languages[0]).toHaveProperty('flag');
    });
  });

  describe('错误处理', () => {
    it('应该优雅处理翻译键缺失', () => {
      expect(i18n.t('missing.key')).toBe('missing.key');
    });

    it('应该优雅处理参数缺失', () => {
      const result = i18n.t('test.welcome', {});
      expect(result).toContain('{{name}}');
    });

    it('应该优雅处理监听器错误', async () => {
      let errorCaught = false;
      const errorCallback = () => {
        errorCaught = true;
        throw new Error('Test error');
      };

      i18n.addChangeListener(errorCallback);

      // 不应该抛出错误，语言应该成功切换
      await i18n.changeLanguage('en-US');
      expect(i18n.getLanguage()).toBe('en-US');
      expect(errorCaught).toBe(true);
    });
  });

  describe('边界情况', () => {
    it('应该处理空字符串键', () => {
      expect(i18n.t('')).toBe('');
    });

    it('应该处理 undefined 参数', () => {
      expect(i18n.t('test.hello', undefined as any)).toBe('你好');
    });

    it('应该处理 null 参数', () => {
      expect(i18n.t('test.hello', null as any)).toBe('你好');
    });

    it('应该处理特殊字符', () => {
      // test.hello 不带参数，所以参数会被忽略
      expect(i18n.t('test.hello', { name: '<script>' })).toBe('你好');
      // 测试带参数的翻译
      expect(i18n.t('test.welcome', { name: '<script>' })).toBe('欢迎 <script>');
    });
  });

  describe('性能', () => {
    it('应该快速完成简单翻译', () => {
      const start = performance.now();
      for (let i = 0; i < 1000; i++) {
        i18n.t('common.loading');
      }
      const end = performance.now();
      expect(end - start).toBeLessThan(100); // 1000次翻译应该在100ms内完成
    });

    it('应该快速完成带参数的翻译', () => {
      const start = performance.now();
      for (let i = 0; i < 1000; i++) {
        i18n.t('test.welcome', { name: 'Test' });
      }
      const end = performance.now();
      expect(end - start).toBeLessThan(200); // 1000次翻译应该在200ms内完成
    });
  });
});
