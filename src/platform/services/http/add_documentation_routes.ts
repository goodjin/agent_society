/**
 * Add Documentation Routes to HTTP Server
 *
 * This module extends the HTTPServer class to support API documentation
 */

import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { createAISocietyDocumentGenerator } from './swagger.js';

/**
 * Extend HTTPServer with documentation routes
 */
export function addDocumentationRoutesToServer(server: any) {
  // Store reference to original handler
  const originalHandleRequest = server._handleRequest.bind(server);

  // Create enhanced request handler
  server._handleRequest = async function(req: any, res: any) {
    const url = new URL(req.url ?? '/', `http://localhost:${server.port}`);
    const method = req.method?.toUpperCase() ?? 'GET';
    const pathname = url.pathname;

    // Handle documentation routes
    if (pathname.startsWith('/docs/')) {
      // Set CORS headers
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
      res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

      if (method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      if (method === 'GET') {
        await handleDocumentationRoute(pathname, req, res, server);
        return;
      }
    }

    // Handle /api-docs and /swagger as aliases
    if ((pathname === '/api-docs' || pathname === '/swagger' || pathname === '/docs') && method === 'GET') {
      // Redirect to /docs/api
      res.writeHead(302, { Location: '/docs/api' });
      res.end();
      return;
    }

    // Default to original handler
    return originalHandleRequest(req, res);
  };

  // Log documentation availability on start
  const originalStart = server.start.bind(server);
  server.start = async function() {
    const result = await originalStart();
    if (result) {
      console.log('\n📚 API Documentation:');
      console.log(`   Swagger UI:    http://localhost:${server.port}/docs/api`);
      console.log(`   OpenAPI JSON:  http://localhost:${server.port}/docs/api/openapi.json`);
      console.log(`   OpenAPI YAML:  http://localhost:${server.port}/docs/api/openapi.yaml`);
      console.log(`   API Reference: http://localhost:${server.port}/docs/api/reference\n`);
    }
    return result;
  };
}

/**
 * Handle documentation-specific routes
 */
async function handleDocumentationRoute(pathname: string, req: any, res: any, server: any) {
  try {
    switch (pathname) {
      case '/docs/api':
      case '/docs/api/':
        await serveSwaggerUI(req, res);
        break;

      case '/docs/api/openapi.json':
        await serveOpenAPISpec(req, res, server);
        break;

      case '/docs/api/openapi.yaml':
        await serveOpenAPISpecYAML(req, res, server);
        break;

      case '/docs/api/reference':
        await serveMarkdownFile('REFERENCE.md', res);
        break;

      case '/docs/api/examples':
        await serveMarkdownFile('examples.md', res);
        break;

      case '/docs/api/README':
        await serveMarkdownFile('README.md', res);
        break;

      default:
        res.writeHead(404, { 'Content-Type': 'text/plain' });
        res.end('Documentation not found');
    }
  } catch (error: any) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      error: 'Documentation error',
      message: error.message
    }));
  }
}

/**
 * Serve Swagger UI HTML
 */
async function serveSwaggerUI(req: any, res: any) {
  try {
    const htmlPath = join(process.cwd(), 'docs', 'api', 'index.html');
    const html = await readFile(htmlPath, 'utf-8');
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8'
    });
    res.end(html);
  } catch (error) {
    res.writeHead(200, {
      'Content-Type': 'text/html; charset=utf-8'
    });
    res.end(generateFallbackSwaggerUI());
  }
}

/**
 * Serve OpenAPI JSON specification
 */
async function serveOpenAPISpec(req: any, res: any, server: any) {
  try {
    const generator = createAISocietyDocumentGenerator({
      serverUrl: `http://${req.headers.host || `localhost:${server.port}`}`
    });

    const spec = generator.generateOpenAPISpec();
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(JSON.stringify(spec, null, 2));
  } catch (error: any) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      error: 'Failed to generate specification',
      message: error.message
    }));
  }
}

/**
 * Serve OpenAPI YAML specification
 */
async function serveOpenAPISpecYAML(req: any, res: any, server: any) {
  try {
    const generator = createAISocietyDocumentGenerator({
      serverUrl: `http://${req.headers.host || `localhost:${server.port}`}`
    });

    res.writeHead(200, {
      'Content-Type': 'text/yaml; charset=utf-8',
      'Access-Control-Allow-Origin': '*'
    });
    res.end(generator.exportYAML());
  } catch (error: any) {
    res.writeHead(500, { 'Content-Type': 'text/plain' });
    res.end('Failed to generate specification');
  }
}

/**
 * Serve markdown documentation files
 */
async function serveMarkdownFile(filename: string, res: any) {
  try {
    const filePath = join(process.cwd(), 'docs', 'api', filename);
    const content = await readFile(filePath, 'utf-8');
    res.writeHead(200, {
      'Content-Type': 'text/markdown; charset=utf-8'
    });
    res.end(content);
  } catch (error) {
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    res.end(`Documentation file not found: ${filename}\n\nPlease run: npm run generate:docs`);
  }
}

/**
 * Generate fallback Swagger UI when files are not available
 */
function generateFallbackSwaggerUI(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>AI Society API - Documentation Not Generated</title>
  <style>
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      max-width: 800px;
      margin: 50px auto;
      padding: 20px;
      background: #f5f5f5;
    }
    .warning {
      background: #fff3cd;
      border: 1px solid #ffc107;
      border-radius: 4px;
      padding: 20px;
      margin-bottom: 20px;
    }
    .warning h1 {
      color: #856404;
      margin-top: 0;
    }
    .code {
      background: #282c34;
      color: #abb2bf;
      padding: 15px;
      border-radius: 4px;
      overflow-x: auto;
    }
    .btn {
      display: inline-block;
      background: #007bff;
      color: white;
      padding: 10px 20px;
      text-decoration: none;
      border-radius: 4px;
      margin-top: 10px;
    }
    .btn:hover {
      background: #0056b3;
    }
  </style>
</head>
<body>
  <div class="warning">
    <h1>📚 API Documentation Not Generated</h1>
    <p>The documentation files have not been generated yet. Please run the following command:</p>
    <div class="code">npm run generate:docs</div>
    <p>Or:</p>
    <div class="code">bun run scripts/generate_docs.ts</div>
    <p style="margin-top: 20px;">
      <strong>After generating the documentation:</strong>
    </p>
    <ul>
      <li>Refresh this page to view the interactive Swagger UI</li>
      <li>Access the OpenAPI specification at <a href="/docs/api/openapi.json" style="color: #007bff;">/docs/api/openapi.json</a></li>
      <li>View code examples at <a href="/docs/api/examples" style="color: #007bff;">/docs/api/examples</a></li>
    </ul>
  </div>

  <div style="background: white; padding: 20px; border-radius: 4px;">
    <h2>Quick Start</h2>
    <p>The AI Society API provides endpoints for managing agents, tasks, artifacts, and more.</p>

    <h3>Key Endpoints:</h3>
    <ul>
      <li><strong>GET /api/tasks</strong> - List all tasks</li>
      <li><strong>GET /api/agents</strong> - List all agents</li>
      <li><strong>POST /api/submit</strong> - Submit a new task</li>
      <li><strong>GET /api/artifacts</strong> - List artifacts</li>
      <li><strong>GET /api/workspaces</strong> - List workspaces</li>
    </ul>

    <h3>Example Request:</h3>
    <div class="code">
curl -X GET http://localhost:6000/api/tasks
    </div>

    <a href="/" class="btn">Return to Home</a>
  </div>
</body>
</html>`;
}
