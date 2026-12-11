/**
 * Swagger Documentation Integration
 *
 * Integrates Swagger/OpenAPI documentation into the HTTP server
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { createAISocietyDocumentGenerator } from './swagger.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

/**
 * Serve Swagger UI HTML page
 */
export async function serveSwaggerUI(req, res) {
  try {
    const htmlPath = join(process.cwd(), 'docs', 'api', 'index.html');
    const html = await readFile(htmlPath, 'utf-8');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8'
    });
    res.end(html);
  } catch (error) {
    res.writeHead(404, { 'Content-Type': 'text/html' });
    res.end('<h1>Documentation not found</h1><p>Please run: npm run generate:docs</p>');
  }
}

/**
 * Serve OpenAPI JSON specification
 */
export async function serveOpenAPISpec(req, res) {
  try {
    const generator = createAISocietyDocumentGenerator({
      serverUrl: `http://${req.headers.host || 'localhost:6000'}`
    });

    const spec = generator.generateOpenAPISpec();
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify(spec, null, 2));
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ error: 'Failed to generate specification' }));
  }
}

/**
 * Serve OpenAPI YAML specification
 */
export async function serveOpenAPISpecYAML(req, res) {
  try {
    const generator = createAISocietyDocumentGenerator({
      serverUrl: `http://${req.headers.host || 'localhost:6000'}`
    });

    res.writeHead(200, {
      'Content-Type': 'text/yaml',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(generator.exportYAML());
  } catch (error) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('Failed to generate specification');
  }
}

/**
 * Register documentation routes with HTTP server
 * This function can be called during server initialization
 */
export function registerDocumentationRoutes(server: any) {
  // Store the original _handleRequest method
  const originalHandleRequest = server._handleRequest.bind(server);

  // Override _handleRequest to include documentation routes
  server._handleRequest = async function(req, res) {
    const url = new URL(req.url ?? '/', `http://localhost:${server.port}`);
    const method = req.method?.toUpperCase() ?? 'GET';
    const pathname = url.pathname;

    // Set CORS headers for documentation endpoints
    if (pathname.startsWith('/docs/')) {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }
    }

    // Serve Swagger UI
    if (method === 'GET' && pathname === '/docs/api' || pathname === '/docs/api/') {
      await serveSwaggerUI(req, res);
      return;
    }

    // Serve OpenAPI JSON
    if (method === 'GET' && pathname === '/docs/api/openapi.json') {
      await serveOpenAPISpec(req, res);
      return;
    }

    // Serve OpenAPI YAML
    if (method === 'GET' && pathname === '/docs/api/openapi.yaml') {
      await serveOpenAPISpecYAML(req, res);
      return;
    }

    // Serve API reference
    if (method === 'GET' && pathname === '/docs/api/reference') {
      try {
        const refPath = join(process.cwd(), 'docs', 'api', 'REFERENCE.md');
        const content = await readFile(refPath, 'utf-8');
        res.writeHead(200, {
          'Content-Type': 'text/markdown; charset=utf-8'
        });
        res.end(content);
      } catch (error) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Documentation not found. Please run: npm run generate:docs');
      }
      return;
    }

    // Serve code examples
    if (method === 'GET' && pathname === '/docs/api/examples') {
      try {
        const exPath = join(process.cwd(), 'docs', 'api', 'examples.md');
        const content = await readFile(exPath, 'utf-8');
        res.writeHead(200, {
          'Content-Type': 'text/markdown; charset=utf-8'
        });
        res.end(content);
      } catch (error) {
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Documentation not found. Please run: npm run generate:docs');
      }
      return;
    }

    // Default to original handler for all other routes
    return originalHandleRequest(req, res);
  };
}

/**
 * Add documentation info to the server startup log
 */
export function logDocumentationInfo(port: number) {
  console.log('\n📚 API Documentation Available:');
  console.log(`   Interactive Swagger UI: http://localhost:${port}/docs/api`);
  console.log(`   OpenAPI JSON Spec:      http://localhost:${port}/docs/api/openapi.json`);
  console.log(`   OpenAPI YAML Spec:      http://localhost:${port}/docs/api/openapi.yaml`);
  console.log(`   API Reference:          http://localhost:${port}/docs/api/reference`);
  console.log(`   Code Examples:          http://localhost:${port}/docs/api/examples\n`);
}
