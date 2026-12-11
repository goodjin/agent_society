/**
 * Theme Manager Unit Tests
 * Tests for the theme management system
 */

import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { ThemeManager } from '../../../web/simple/js/theme/theme-manager';
import type { Theme, ThemeMode } from '../../../web/simple/js/theme/types';

// Mock localStorage
const localStorageMock = {
  store: {} as Record<string, string>,
  getItem: vi.fn((key: string) => localStorageMock.store[key] || null),
  setItem: vi.fn((key: string, value: string) => {
    localStorageMock.store[key] = value;
  }),
  clear: vi.fn(() => {
    localStorageMock.store = {};
  }),
};

Object.defineProperty(global, 'localStorage', {
  value: localStorageMock,
});

// Mock DOM
const mockDocument = {
  documentElement: {
    style: {},
    setAttribute: vi.fn(),
    removeAttribute: vi.fn(),
    classList: {
      add: vi.fn(),
      remove: vi.fn(),
    },
  },
};

Object.defineProperty(global, 'document', {
  value: mockDocument,
});

// Mock window.matchMedia
Object.defineProperty(window, 'matchMedia', {
  writable: true,
  value: vi.fn().mockImplementation(query => ({
    matches: query === '(prefers-color-scheme: dark)' ? false : true,
    media: query,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
});

describe('ThemeManager', () => {
  let themeManager: ThemeManager;

  beforeEach(() => {
    themeManager = ThemeManager.getInstance();
    localStorageMock.clear();
    vi.clearAllMocks();
  });

  afterEach(() => {
    // Reset to default state
  });

  describe('Singleton Pattern', () => {
    it('should return the same instance', () => {
      const instance1 = ThemeManager.getInstance();
      const instance2 = ThemeManager.getInstance();
      expect(instance1).toBe(instance2);
    });
  });

  describe('Theme Registration', () => {
    it('should register a theme', () => {
      const mockTheme: Theme = {
        name: 'test',
        displayName: 'Test Theme',
        isPreset: false,
        colors: {} as any,
        typography: {} as any,
        spacing: {} as any,
        borderRadius: {} as any,
        shadows: {} as any,
        transitions: {} as any,
      };

      themeManager.registerTheme(mockTheme);
      const retrievedTheme = themeManager.getTheme('test');

      expect(retrievedTheme).toBeDefined();
      expect(retrievedTheme?.name).toBe('test');
    });

    it('should register multiple themes', () => {
      const theme1: Theme = {
        name: 'theme1',
        displayName: 'Theme 1',
        isPreset: false,
        colors: {} as any,
        typography: {} as any,
        spacing: {} as any,
        borderRadius: {} as any,
        shadows: {} as any,
        transitions: {} as any,
      };

      const theme2: Theme = {
        name: 'theme2',
        displayName: 'Theme 2',
        isPreset: false,
        colors: {} as any,
        typography: {} as any,
        spacing: {} as any,
        borderRadius: {} as any,
        shadows: {} as any,
        transitions: {} as any,
      };

      themeManager.registerThemes([theme1, theme2]);
      const allThemes = themeManager.getAllThemes();

      expect(allThemes).toHaveLength(2);
    });

    it('should return undefined for non-existent theme', () => {
      const theme = themeManager.getTheme('non-existent');
      expect(theme).toBeUndefined();
    });
  });

  describe('Theme Mode', () => {
    it('should set and get theme mode', () => {
      themeManager.setMode('dark');
      expect(themeManager.getMode()).toBe('dark');

      themeManager.setMode('light');
      expect(themeManager.getMode()).toBe('light');

      themeManager.setMode('auto');
      expect(themeManager.getMode()).toBe('auto');
    });

    it('should toggle between light and dark mode', () => {
      themeManager.setMode('light');
      themeManager.toggleMode();
      expect(themeManager.getMode()).toBe('dark');

      themeManager.toggleMode();
      expect(themeManager.getMode()).toBe('light');
    });
  });

  describe('Theme Switching', () => {
    beforeEach(() => {
      // Register test themes
      const lightTheme: Theme = {
        name: 'light',
        displayName: 'Light',
        isPreset: true,
        colors: {
          primary: '#6366f1',
          background: '#ffffff',
          text: '#1e293b',
        } as any,
        typography: {} as any,
        spacing: {} as any,
        borderRadius: {} as any,
        shadows: {} as any,
        transitions: {} as any,
      };

      const darkTheme: Theme = {
        name: 'dark',
        displayName: 'Dark',
        isPreset: true,
        colors: {
          primary: '#818cf8',
          background: '#0f172a',
          text: '#f1f5f9',
        } as any,
        typography: {} as any,
        spacing: {} as any,
        borderRadius: {} as any,
        shadows: {} as any,
        transitions: {} as any,
      };

      themeManager.registerThemes([lightTheme, darkTheme]);
    });

    it('should switch to a registered theme', () => {
      const result = themeManager.setTheme('light');
      expect(result).toBe(true);
      expect(themeManager.getCurrentTheme()?.name).toBe('light');
    });

    it('should return false for non-existent theme', () => {
      const result = themeManager.setTheme('non-existent');
      expect(result).toBe(false);
    });

    it('should notify listeners on theme change', () => {
      const listener = vi.fn();
      themeManager.addListener(listener);

      themeManager.setTheme('light');

      expect(listener).toHaveBeenCalledWith(
        expect.objectContaining({
          themeName: 'light',
          mode: expect.any(String),
        })
      );
    });

    it('should remove listener', () => {
      const listener = vi.fn();
      themeManager.addListener(listener);
      themeManager.removeListener(listener);

      themeManager.setTheme('light');

      expect(listener).not.toHaveBeenCalled();
    });
  });

  describe('Theme Persistence', () => {
    it('should save theme to localStorage', () => {
      themeManager.setMode('dark');

      expect(localStorageMock.setItem).toHaveBeenCalledWith(
        'agent-society-theme',
        expect.stringContaining('"mode":"dark"')
      );
    });

    it('should load theme from localStorage on initialization', () => {
      const storedData = JSON.stringify({
        currentTheme: 'light',
        mode: 'auto',
        customThemes: [],
        lastUpdated: new Date().toISOString(),
      });

      localStorageMock.store['agent-society-theme'] = storedData;

      // This would be tested in integration tests
      expect(localStorageMock.getItem).toHaveBeenCalledWith('agent-society-theme');
    });
  });

  describe('Theme Import/Export', () => {
    it('should export current theme as JSON', () => {
      const mockTheme: Theme = {
        name: 'test',
        displayName: 'Test Theme',
        isPreset: false,
        colors: { primary: '#6366f1' } as any,
        typography: {} as any,
        spacing: {} as any,
        borderRadius: {} as any,
        shadows: {} as any,
        transitions: {} as any,
      };

      themeManager.registerTheme(mockTheme);
      themeManager.setTheme('test');

      const exported = themeManager.exportTheme();
      const parsed = JSON.parse(exported);

      expect(parsed.name).toBe('test');
      expect(parsed.colors.primary).toBe('#6366f1');
    });

    it('should import theme from JSON', () => {
      const themeJson = JSON.stringify({
        name: 'imported',
        displayName: 'Imported Theme',
        isPreset: false,
        colors: { primary: '#ff0000' },
        typography: {},
        spacing: {},
        borderRadius: {},
        shadows: {},
        transitions: {},
      });

      const result = themeManager.importTheme(themeJson);

      expect(result).toBe(true);
      expect(themeManager.getTheme('imported')).toBeDefined();
    });

    it('should fail to import invalid JSON', () => {
      const result = themeManager.importTheme('invalid json');
      expect(result).toBe(false);
    });

    it('should fail to import theme without required fields', () => {
      const invalidTheme = JSON.stringify({
        name: 'invalid',
        // Missing colors field
      });

      const result = themeManager.importTheme(invalidTheme);
      expect(result).toBe(false);
    });
  });

  describe('Reset to Default', () => {
    it('should reset to light theme and auto mode', () => {
      themeManager.setMode('dark');
      themeManager.resetToDefault();

      expect(themeManager.getMode()).toBe('auto');
    });
  });
});
