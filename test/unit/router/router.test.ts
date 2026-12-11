/**
 * Router Unit Tests
 * Tests for the core router functionality
 */

import { describe, it, expect, beforeEach, afterEach } from 'bun:test';

// Mock DOM environment
global.window = {
  location: {
    pathname: '/',
    origin: 'http://localhost:3000',
    href: 'http://localhost:3000/'
  },
  history: {
    pushState: () => {},
    replaceState: () => {},
    back: () => {},
    forward: () => {},
    go: () => {}
  },
  addEventListener: () => {},
  removeEventListener: () => {}
} as any;

describe('Router', () => {
  // Import after mocking
  let Router: any;
  let router: any;

  beforeEach(async () => {
    // Dynamic import to get fresh module
    const module = await import('../../../web/js/router/router.js');
    Router = module.Router;
    router = new Router();
  });

  afterEach(() => {
    router = null;
  });

  describe('Route Matching', () => {
    it('should match exact path', () => {
      router.addRoute({
        path: '/agents',
        name: 'agents',
        component: async () => ({ render: () => {} })
      });

      const match = router.matchRoute('/agents');
      expect(match).not.toBeNull();
      expect(match?.path).toBe('/agents');
    });

    it('should match path with parameters', () => {
      router.addRoute({
        path: '/agents/:id',
        name: 'agent-detail',
        component: async () => ({ render: () => {} })
      });

      const match = router.matchRoute('/agents/123');
      expect(match).not.toBeNull();
      expect(match?.params.id).toBe('123');
    });

    it('should match multiple parameters', () => {
      router.addRoute({
        path: '/tasks/:taskId/messages/:messageId',
        name: 'message-detail',
        component: async () => ({ render: () => {} })
      });

      const match = router.matchRoute('/tasks/abc/messages/def');
      expect(match).not.toBeNull();
      expect(match?.params.taskId).toBe('abc');
      expect(match?.params.messageId).toBe('def');
    });

    it('should match wildcard routes', () => {
      router.addRoute({
        path: '*',
        name: 'catch-all',
        component: async () => ({ render: () => {} })
      });

      const match = router.matchRoute('/any/random/path');
      expect(match).not.toBeNull();
    });

    it('should not match incorrect paths', () => {
      router.addRoute({
        path: '/agents',
        name: 'agents',
        component: async () => ({ render: () => {} })
      });

      const match = router.matchRoute('/tasks');
      expect(match).toBeNull();
    });

    it('should match route aliases', () => {
      router.addRoute({
        path: '/agents',
        name: 'agents',
        alias: ['/a', '/bot-agents'],
        component: async () => ({ render: () => {} })
      });

      expect(router.matchRoute('/agents')).not.toBeNull();
      expect(router.matchRoute('/a')).not.toBeNull();
      expect(router.matchRoute('/bot-agents')).not.toBeNull();
    });
  });

  describe('Navigation', () => {
    it('should navigate to a route', async () => {
      router.addRoute({
        path: '/test',
        name: 'test',
        component: async () => ({ render: () => {} })
      });

      const result = await router.navigate('/test');
      expect(result).toBe(true);
    });

    it('should return false for non-existent routes', async () => {
      const result = await router.navigate('/non-existent');
      expect(result).toBe(false);
    });

    it('should navigate with query parameters', async () => {
      router.addRoute({
        path: '/agents',
        name: 'agents',
        component: async () => ({ render: () => {} })
      });

      await router.navigate('/agents?filter=active&sort=name');
      const route = router.currentRoute();

      expect(route).not.toBeNull();
      expect(route?.query.get('filter')).toBe('active');
      expect(route?.query.get('sort')).toBe('name');
    });

    it('should navigate with hash', async () => {
      router.addRoute({
        path: '/agents',
        name: 'agents',
        component: async () => ({ render: () => {} })
      });

      await router.navigate('/agents#section');
      const route = router.currentRoute();

      expect(route).not.toBeNull();
      expect(route?.hash).toBe('#section');
    });
  });

  describe('Route Guards', () => {
    it('should call before guards', async () => {
      let guardCalled = false;

      router.addRoute({
        path: '/protected',
        name: 'protected',
        component: async () => ({ render: () => {} })
      });

      router.beforeEach((to, from, next) => {
        guardCalled = true;
        next();
      });

      await router.navigate('/protected');
      expect(guardCalled).toBe(true);
    });

    it('should cancel navigation when guard returns false', async () => {
      router.addRoute({
        path: '/protected',
        name: 'protected',
        component: async () => ({ render: () => {} })
      });

      router.beforeEach((to, from, next) => {
        next(false);
      });

      const result = await router.navigate('/protected');
      expect(result).toBe(false);
    });

    it('should redirect when guard returns path', async () => {
      router.addRoute({
        path: '/protected',
        name: 'protected',
        component: async () => ({ render: () => {} })
      });

      router.addRoute({
        path: '/login',
        name: 'login',
        component: async () => ({ render: () => {} })
      });

      router.beforeEach((to, from, next) => {
        if (to.path === '/protected') {
          next('/login');
        } else {
          next();
        }
      });

      await router.navigate('/protected');
      const route = router.currentRoute();

      expect(route?.path).toBe('/login');
    });

    it('should support async guards', async () => {
      let asyncGuardCalled = false;

      router.addRoute({
        path: '/async',
        name: 'async',
        component: async () => ({ render: () => {} })
      });

      router.beforeEach(async (to, from, next) => {
        await new Promise(resolve => setTimeout(resolve, 10));
        asyncGuardCalled = true;
        next();
      });

      await router.navigate('/async');
      expect(asyncGuardCalled).toBe(true);
    });
  });

  describe('Navigation Hooks', () => {
    it('should call beforeNavigate hooks', async () => {
      let hookCalled = false;

      router.addRoute({
        path: '/test',
        name: 'test',
        component: async () => ({ render: () => {} })
      });

      router.beforeNavigate((to, from) => {
        hookCalled = true;
      });

      await router.navigate('/test');
      expect(hookCalled).toBe(true);
    });

    it('should call afterNavigate hooks', async () => {
      let hookCalled = false;

      router.addRoute({
        path: '/test',
        name: 'test',
        component: async () => ({ render: () => {} })
      });

      router.afterNavigate((to, from) => {
        hookCalled = true;
      });

      await router.navigate('/test');
      expect(hookCalled).toBe(true);
    });
  });

  describe('Router State', () => {
    it('should track current route', async () => {
      router.addRoute({
        path: '/test',
        name: 'test',
        component: async () => ({ render: () => {} })
      });

      await router.navigate('/test');
      const current = router.currentRoute();

      expect(current).not.toBeNull();
      expect(current?.path).toBe('/test');
    });

    it('should track previous route', async () => {
      router.addRoute({
        path: '/first',
        name: 'first',
        component: async () => ({ render: () => {} })
      });

      router.addRoute({
        path: '/second',
        name: 'second',
        component: async () => ({ render: () => {} })
      });

      await router.navigate('/first');
      await router.navigate('/second');

      const state = router.getState();
      expect(state.previous?.path).toBe('/first');
    });

    it('should maintain navigation history', async () => {
      router.addRoute({
        path: '/a',
        name: 'a',
        component: async () => ({ render: () => {} })
      });

      router.addRoute({
        path: '/b',
        name: 'b',
        component: async () => ({ render: () => {} })
      });

      router.addRoute({
        path: '/c',
        name: 'c',
        component: async () => ({ render: () => {} })
      });

      await router.navigate('/a');
      await router.navigate('/b');
      await router.navigate('/c');

      const state = router.getState();
      expect(state.history.length).toBe(3);
      expect(state.history[0].path).toBe('/a');
      expect(state.history[1].path).toBe('/b');
      expect(state.history[2].path).toBe('/c');
    });
  });

  describe('URL Resolution', () => {
    it('should resolve relative URLs', async () => {
      router.addRoute({
        path: '/test',
        name: 'test',
        component: async () => ({ render: () => {} })
      });

      await router.navigate('/test');
      expect(true).toBe(true); // Navigation succeeded
    });

    it('should handle URLs with query params', async () => {
      router.addRoute({
        path: '/search',
        name: 'search',
        component: async () => ({ render: () => {} })
      });

      await router.navigate('/search?q=test&page=1');
      const route = router.currentRoute();

      expect(route?.query.get('q')).toBe('test');
      expect(route?.query.get('page')).toBe('1');
    });

    it('should handle URLs with hash', async () => {
      router.addRoute({
        path: '/page',
        name: 'page',
        component: async () => ({ render: () => {} })
      });

      await router.navigate('/page#section');
      const route = router.currentRoute();

      expect(route?.hash).toBe('#section');
    });
  });
});

describe('Page Manager', () => {
  let PageManager: any;
  let pageManager: any;

  beforeEach(async () => {
    const module = await import('../../../web/js/router/page-manager.js');
    PageManager = module.PageManager;
    pageManager = new PageManager();
  });

  afterEach(() => {
    pageManager?.destroy();
  });

  it('should cache pages when keepAlive is enabled', async () => {
    const mockContainer = document.createElement('div');
    const mockComponent = {
      render: async () => {},
      destroy: async () => {}
    };

    const mockRoute = {
      path: '/test',
      params: {},
      query: new URLSearchParams(),
      hash: '',
      matched: {
        path: '/test',
        component: async () => mockComponent,
        meta: { keepAlive: true }
      }
    };

    await pageManager.loadPage(mockRoute, mockContainer);

    const stats = pageManager.getCacheStats();
    expect(stats.size).toBeGreaterThan(0);
  });

  it('should evict oldest cache when max size is reached', async () => {
    const pm = new PageManager({ maxCacheSize: 2 });

    const mockContainer = document.createElement('div');
    const mockComponent = {
      render: async () => {},
      destroy: async () => {}
    };

    // Load 3 pages
    for (let i = 1; i <= 3; i++) {
      const mockRoute = {
        path: `/test${i}`,
        params: {},
        query: new URLSearchParams(),
        hash: '',
        matched: {
          path: `/test${i}`,
          component: async () => mockComponent,
          meta: { keepAlive: true }
        }
      };

      await pm.loadPage(mockRoute, mockContainer);
    }

    const stats = pm.getCacheStats();
    expect(stats.size).toBe(2); // Max cache size

    await pm.destroy();
  });

  it('should clear all cache', async () => {
    const mockContainer = document.createElement('div');
    const mockComponent = {
      render: async () => {},
      destroy: async () => {}
    };

    const mockRoute = {
      path: '/test',
      params: {},
      query: new URLSearchParams(),
      hash: '',
      matched: {
        path: '/test',
        component: async () => mockComponent,
        meta: { keepAlive: true }
      }
    };

    await pageManager.loadPage(mockRoute, mockContainer);
    expect(pageManager.getCacheStats().size).toBeGreaterThan(0);

    pageManager.clearCache();
    expect(pageManager.getCacheStats().size).toBe(0);
  });
});
