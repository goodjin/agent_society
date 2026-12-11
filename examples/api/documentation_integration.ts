/**
 * API Documentation Integration Example
 *
 * This example demonstrates how to integrate the API documentation
 * system into your AI Society application.
 */

import { HTTPServer } from '../src/platform/services/http/http_server.js';
import { addDocumentationRoutesToServer } from '../src/platform/services/http/add_documentation_routes.js';

/**
 * Example 1: Basic integration with existing HTTP server
 */
async function basicIntegration() {
  console.log('=== Example 1: Basic Integration ===\n');

  // Create the HTTP server
  const server = new HTTPServer({
    port: 3000,
    logger: console
  });

  // Add documentation routes
  addDocumentationRoutesToServer(server);

  // Start the server
  await server.start();

  // Documentation will be available at:
  // - http://localhost:3000/docs/api (Swagger UI)
  // - http://localhost:3000/docs/api/openapi.json (OpenAPI spec)
  // - http://localhost:3000/docs/api/reference (API reference)
}

/**
 * Example 2: Programmatic documentation generation
 */
import { createAISocietyDocumentGenerator } from '../src/platform/services/http/swagger.js';
import { writeFile } from 'node:fs/promises';

async function generateDocumentationProgrammatically() {
  console.log('=== Example 2: Programmatic Generation ===\n');

  // Create a custom document generator
  const generator = createAISocietyDocumentGenerator({
    title: 'My Custom API',
    version: '2.0.0',
    description: 'Custom API documentation',
    serverUrl: 'https://api.example.com',
    contact: {
      name: 'API Support',
      email: 'support@example.com'
    },
    license: {
      name: 'Apache 2.0',
      url: 'https://opensource.org/licenses/Apache-2.0'
    }
  });

  // Generate OpenAPI spec
  const spec = generator.generateOpenAPISpec();

  // Export to file
  await writeFile('custom-api-spec.json', JSON.stringify(spec, null, 2));
  console.log('✅ Generated custom-api-spec.json');

  // Export YAML
  const yaml = generator.exportYAML();
  await writeFile('custom-api-spec.yaml', yaml);
  console.log('✅ Generated custom-api-spec.yaml');
}

/**
 * Example 3: Adding custom routes to documentation
 */
async function customRoutesDocumentation() {
  console.log('=== Example 3: Custom Routes ===\n');

  const generator = createAISocietyDocumentGenerator();

  // Register custom route
  generator.registerRoute({
    method: 'GET',
    path: '/api/custom/endpoint',
    summary: 'Custom endpoint',
    description: 'A custom API endpoint',
    tags: ['custom'],
    responses: {
      '200': {
        description: 'Success',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                message: { type: 'string' },
                timestamp: { type: 'string', format: 'date-time' }
              }
            }
          }
        }
      }
    }
  });

  // Generate spec with custom route
  const spec = generator.generateOpenAPISpec();
  console.log('✅ Generated spec with custom route');
  console.log('Custom endpoint:', spec.paths['/api/custom/endpoint']);
}

/**
 * Example 4: Validating OpenAPI specification
 */
async function validateOpenAPISpec() {
  console.log('=== Example 4: Validation ===\n');

  const generator = createAISocietyDocumentGenerator();
  const spec = generator.generateOpenAPISpec();

  // Basic validation checks
  const errors: string[] = [];

  // Check required fields
  if (!spec.openapi) errors.push('Missing: openapi version');
  if (!spec.info?.title) errors.push('Missing: info.title');
  if (!spec.info?.version) errors.push('Missing: info.version');
  if (Object.keys(spec.paths || {}).length === 0) errors.push('Missing: paths');

  // Check each path
  for (const [path, pathItem] of Object.entries(spec.paths)) {
    if (!path.startsWith('/')) {
      errors.push(`Invalid path: ${path} (must start with /)`);
    }

    for (const [method, operation] of Object.entries(pathItem as any)) {
      if (typeof operation === 'object' && operation !== null) {
        if (!operation.responses) {
          errors.push(`Missing responses: ${method.toUpperCase()} ${path}`);
        }
      }
    }
  }

  if (errors.length === 0) {
    console.log('✅ OpenAPI spec is valid!');
  } else {
    console.log('❌ Validation errors:');
    errors.forEach(err => console.log(`  - ${err}`));
  }
}

/**
 * Example 5: Using the OpenAPI spec for client generation
 */
async function generateClientCode() {
  console.log('=== Example 5: Client Code Generation ===\n');

  const generator = createAISocietyDocumentGenerator();
  const spec = generator.generateOpenAPISpec();

  // Example: Generate TypeScript interfaces from schemas
  console.log('TypeScript Interfaces:\n');

  for (const [name, schema] of Object.entries(spec.components.schemas)) {
    console.log(`export interface ${name} {`);

    if (typeof schema === 'object' && schema.properties) {
      for (const [propName, propSchema] of Object.entries(schema.properties)) {
        const prop = propSchema as any;
        const optional = !schema.required?.includes(propName) ? '?' : '';
        console.log(`  ${propName}${optional}: ${mapTypeToTypeScript(prop.type)};`);
      }
    }

    console.log('}\n');
  }

  function mapTypeToTypeScript(openapiType: string): string {
    const typeMap: Record<string, string> = {
      'string': 'string',
      'number': 'number',
      'integer': 'number',
      'boolean': 'boolean',
      'array': 'any[]',
      'object': 'any'
    };
    return typeMap[openapiType] || 'any';
  }
}

/**
 * Example 6: Creating middleware to validate requests against OpenAPI spec
 */
async function requestValidationMiddleware() {
  console.log('=== Example 6: Request Validation ===\n');

  const generator = createAISocietyDocumentGenerator();
  const spec = generator.generateOpenAPISpec();

  // Example validation function
  function validateRequest(method: string, path: string, body: any) {
    const pathItem = spec.paths[path];
    if (!pathItem) {
      return { valid: false, error: 'Path not found' };
    }

    const operation = (pathItem as any)[method.toLowerCase()];
    if (!operation) {
      return { valid: false, error: 'Method not allowed' };
    }

    // Check request body if present
    if (operation.requestBody && body) {
      const schema = operation.requestBody.content?.['application/json']?.schema;
      if (schema) {
        // Validate against schema (simplified)
        const required = schema.required || [];
        for (const field of required) {
          if (!body[field]) {
            return { valid: false, error: `Missing required field: ${field}` };
          }
        }
      }
    }

    return { valid: true };
  }

  // Test validation
  console.log('Testing request validation:');

  const validRequest = {
    to: 'agent-123',
    message: 'Hello, agent!'
  };

  const invalidRequest = {
    to: 'agent-123'
    // Missing required 'message' field
  };

  console.log('Valid request:', validateRequest('POST', '/api/send', validRequest));
  console.log('Invalid request:', validateRequest('POST', '/api/send', invalidRequest));
}

/**
 * Run all examples
 */
async function main() {
  try {
    console.log('API Documentation Integration Examples\n');
    console.log('========================================\n');

    await generateDocumentationProgrammatically();
    console.log();

    await customRoutesDocumentation();
    console.log();

    await validateOpenAPISpec();
    console.log();

    await generateClientCode();
    console.log();

    await requestValidationMiddleware();
    console.log();

    console.log('========================================');
    console.log('\n✅ All examples completed successfully!');
    console.log('\nNote: Example 1 (Basic Integration) requires a running server.');
    console.log('To start the server with documentation:');
    console.log('  1. Run: npm run generate:docs');
    console.log('  2. Run: npm run dev');
    console.log('  3. Open: http://localhost:3000/docs/api\n');

  } catch (error) {
    console.error('Error running examples:', error);
    process.exit(1);
  }
}

// Run if executed directly
if (import.meta.url === `file://${process.argv[1]}`) {
  main();
}

export {
  basicIntegration,
  generateDocumentationProgrammatically,
  customRoutesDocumentation,
  validateOpenAPISpec,
  generateClientCode,
  requestValidationMiddleware
};
