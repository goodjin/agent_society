/**
 * Test HTTP Server
 *
 * Provides a test HTTP server for integration testing.
 */

import { Serve } from 'bun';
import { randomUUID } from 'crypto';

/**
 * Route handler type
 */
export type RouteHandler = (
  req: Request
) => Response | Promise<Response>;

/**
 * Route configuration
 */
export interface Route {
  method: string;
  path: string;
  handler: RouteHandler;
}

/**
 * Test server configuration
 */
export interface TestServerConfig {
  port?: number;
  host?: string;
  routes?: Route[];
  middleware?: Array<
    (req: Request, next: () => Promise<Response>) => Response | Promise<Response>
  >;
}

/**
 * Test HTTP server
 */
export class TestServer {
  private server: Serve | null = null;
  private config: Required<TestServerConfig>;
  private routes: Map<string, Route> = new Map();

  constructor(config: TestServerConfig = {}) {
    this.config = {
      port: config.port ?? 3001,
      host: config.host ?? 'localhost',
      routes: config.routes ?? [],
      middleware: config.middleware ?? [],
    };

    // Register initial routes
    for (const route of this.config.routes) {
      this.registerRoute(route);
    }
  }

  /**
   * Register a route
   */
  registerRoute(route: Route): void {
    const key = `${route.method}:${route.path}`;
    this.routes.set(key, route);
  }

  /**
   * Register a GET route
   */
  get(path: string, handler: RouteHandler): void {
    this.registerRoute({ method: 'GET', path, handler });
  }

  /**
   * Register a POST route
   */
  post(path: string, handler: RouteHandler): void {
    this.registerRoute({ method: 'POST', path, handler });
  }

  /**
   * Register a PUT route
   */
  put(path: string, handler: RouteHandler): void {
    this.registerRoute({ method: 'PUT', path, handler });
  }

  /**
   * Register a DELETE route
   */
  delete(path: string, handler: RouteHandler): void {
    this.registerRoute({ method: 'DELETE', path, handler });
  }

  /**
   * Register a PATCH route
   */
  patch(path: string, handler: RouteHandler): void {
    this.registerRoute({ method: 'PATCH', path, handler });
  }

  /**
   * Clear all routes
   */
  clearRoutes(): void {
    this.routes.clear();
  }

  /**
   * Get the server URL
   */
  getURL(): string {
    return `http://${this.config.host}:${this.config.port}`;
  }

  /**
   * Start the server
   */
  async start(): Promise<void> {
    if (this.server) {
      throw new Error('Server is already running');
    }

    this.server = Bun.serve({
      port: this.config.port,
      hostname: this.config.host,
      fetch: this.handleRequest.bind(this),
    });
  }

  /**
   * Stop the server
   */
  async stop(): Promise<void> {
    if (this.server) {
      this.server.stop();
      this.server = null;
    }
  }

  /**
   * Handle an incoming request
   */
  private async handleRequest(req: Request): Promise<Response> {
    const url = new URL(req.url);
    const method = req.method;
    const path = url.pathname;

    // Find matching route
    const routeKey = `${method}:${path}`;
    const route = this.routes.get(routeKey);

    if (!route) {
      return new Response('Not Found', { status: 404 });
    }

    // Apply middleware
    let handler: RouteHandler = route.handler;

    for (const mw of this.config.middleware) {
      const next = async () => handler(req);
      handler = async (r) => mw(r, next);
    }

    // Execute handler
    try {
      return await handler(req);
    } catch (error) {
      return new Response(
        JSON.stringify({
          error: error instanceof Error ? error.message : 'Unknown error',
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      );
    }
  }

  /**
   * Check if the server is running
   */
  isRunning(): boolean {
    return this.server !== null;
  }
}

/**
 * Test server builder
 */
export class TestServerBuilder {
  private config: TestServerConfig = {};

  withPort(port: number): this {
    this.config.port = port;
    return this;
  }

  withHost(host: string): this {
    this.config.host = host;
    return this;
  }

  withRoute(route: Route): this {
    if (!this.config.routes) {
      this.config.routes = [];
    }
    this.config.routes.push(route);
    return this;
  }

  withRoutes(routes: Route[]): this {
    if (!this.config.routes) {
      this.config.routes = [];
    }
    this.config.routes.push(...routes);
    return this;
  }

  withMiddleware(
    middleware: (req: Request, next: () => Promise<Response>) => Response | Promise<Response>
  ): this {
    if (!this.config.middleware) {
      this.config.middleware = [];
    }
    this.config.middleware.push(middleware);
    return this;
  }

  build(): TestServer {
    return new TestServer(this.config);
  }
}

/**
 * Helper function to create a test server
 */
export function createTestServer(config?: TestServerConfig): TestServer {
  return new TestServer(config);
}

/**
 * Helper function to run a test with a server
 */
export async function withTestServer<T>(
  config: TestServerConfig,
  fn: (server: TestServer) => T | Promise<T>
): Promise<T> {
  const server = new TestServer(config);

  try {
    await server.start();
    return await fn(server);
  } finally {
    await server.stop();
  }
}

/**
 * Common middleware
 */
export const TestMiddleware = {
  /**
   * CORS middleware
   */
  cors: (
    req: Request,
    next: () => Promise<Response>
  ): Response | Promise<Response> => {
    return next().then((response) => {
      response.headers.set('Access-Control-Allow-Origin', '*');
      response.headers.set('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, PATCH');
      response.headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
      return response;
    });
  },

  /**
   * Logging middleware
   */
  logging: (
    req: Request,
    next: () => Promise<Response>
  ): Response | Promise<Response> => {
    console.log(`[${req.method}] ${req.url}`);
    return next();
  },

  /**
   * JSON middleware
   */
  json: (
    req: Request,
    next: () => Promise<Response>
  ): Response | Promise<Response> => {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      req.headers.set('Content-Type', 'application/json');
    }
    return next();
  },

  /**
   * Authentication middleware
   */
  auth: (
    token: string
  ) => {
    return (
      req: Request,
      next: () => Promise<Response>
    ): Response | Promise<Response> => {
      const authHeader = req.headers.get('Authorization');

      if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return new Response('Unauthorized', { status: 401 });
      }

      const receivedToken = authHeader.slice(7);

      if (receivedToken !== token) {
        return new Response('Forbidden', { status: 403 });
      }

      return next();
    };
  },
};

/**
 * Common responses
 */
export const TestResponses = {
  /**
   * JSON response
   */
  json: (data: unknown, status: number = 200): Response => {
    return new Response(JSON.stringify(data), {
      status,
      headers: { 'Content-Type': 'application/json' },
    });
  },

  /**
   * Text response
   */
  text: (text: string, status: number = 200): Response => {
    return new Response(text, {
      status,
      headers: { 'Content-Type': 'text/plain' },
    });
  },

  /**
   * HTML response
   */
  html: (html: string, status: number = 200): Response => {
    return new Response(html, {
      status,
      headers: { 'Content-Type': 'text/html' },
    });
  },

  /**
   * Empty response
   */
  empty: (status: number = 204): Response => {
    return new Response(null, { status });
  },

  /**
   * Error response
   */
  error: (message: string, status: number = 500): Response => {
    return TestResponses.json({ error: message }, status);
  },
};
