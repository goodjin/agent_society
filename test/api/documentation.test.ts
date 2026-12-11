/**
 * API Documentation Tests
 *
 * Tests for the API documentation generation and endpoints
 */

import { describe, it, expect, beforeAll } from 'bun:test';
import { createAISocietyDocumentGenerator, AISocietyRoutes } from '../../src/platform/services/http/swagger.js';

describe('API Documentation Generator', () => {
  let generator: any;

  beforeAll(() => {
    generator = createAISocietyDocumentGenerator({
      title: 'AI Society API Test',
      version: '1.0.0-test',
      serverUrl: 'http://localhost:3000'
    });
  });

  describe('DocumentGenerator', () => {
    it('should create a generator instance', () => {
      expect(generator).toBeDefined();
      expect(generator.generateOpenAPISpec).toBeDefined();
    });

    it('should generate OpenAPI specification', () => {
      const spec = generator.generateOpenAPISpec();

      expect(spec).toBeDefined();
      expect(spec.openapi).toBe('3.0.0');
      expect(spec.info).toBeDefined();
      expect(spec.paths).toBeDefined();
      expect(spec.components).toBeDefined();
    });

    it('should have correct API metadata', () => {
      const spec = generator.generateOpenAPISpec();

      expect(spec.info.title).toBe('AI Society API Test');
      expect(spec.info.version).toBe('1.0.0-test');
      expect(spec.servers).toBeArray();
      expect(spec.servers[0].url).toBe('http://localhost:3000');
    });

    it('should export JSON format', () => {
      const json = generator.exportJSON();

      expect(json).toBeDefined();
      expect(typeof json).toBe('string');

      const parsed = JSON.parse(json);
      expect(parsed.openapi).toBe('3.0.0');
    });

    it('should export YAML format', () => {
      const yaml = generator.exportYAML();

      expect(yaml).toBeDefined();
      expect(typeof yaml).toBe('string');
      expect(yaml).toContain('openapi:');
      expect(yaml).toContain('info:');
    });

    it('should include common schemas', () => {
      const spec = generator.generateOpenAPISpec();

      expect(spec.components.schemas).toBeDefined();
      expect(spec.components.schemas.Agent).toBeDefined();
      expect(spec.components.schemas.Task).toBeDefined();
      expect(spec.components.schemas.Message).toBeDefined();
      expect(spec.components.schemas.Artifact).toBeDefined();
      expect(spec.components.schemas.Workspace).toBeDefined();
      expect(spec.components.schemas.Role).toBeDefined();
      expect(spec.components.schemas.LLMService).toBeDefined();
      expect(spec.components.schemas.ToolGroup).toBeDefined();
    });

    it('should include common responses', () => {
      const spec = generator.generateOpenAPISpec();

      expect(spec.components.responses).toBeDefined();
      expect(spec.components.responses.BadRequest).toBeDefined();
      expect(spec.components.responses.Unauthorized).toBeDefined();
      expect(spec.components.responses.NotFound).toBeDefined();
      expect(spec.components.responses.InternalError).toBeDefined();
    });

    it('should include tags', () => {
      const spec = generator.generateOpenAPISpec();

      expect(spec.tags).toBeDefined();
      expect(spec.tags.length).toBeGreaterThan(0);

      const tagNames = spec.tags.map((t: any) => t.name);
      expect(tagNames).toContain('agents');
      expect(tagNames).toContain('tasks');
      expect(tagNames).toContain('messages');
    });
  });

  describe('API Routes', () => {
    it('should have defined routes', () => {
      expect(AISocietyRoutes).toBeDefined();
      expect(AISocietyRoutes.length).toBeGreaterThan(0);
    });

    it('should have all required route properties', () => {
      AISocietyRoutes.forEach((route: any) => {
        expect(route.method).toBeDefined();
        expect(route.path).toBeDefined();
        expect(route.summary).toBeDefined();
        expect(route.description).toBeDefined();
        expect(route.tags).toBeDefined();
        expect(route.responses).toBeDefined();
      });
    });

    it('should have valid HTTP methods', () => {
      const validMethods = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS', 'HEAD'];

      AISocietyRoutes.forEach((route: any) => {
        expect(validMethods).toContain(route.method);
      });
    });

    it('should have paths starting with /', () => {
      AISocietyRoutes.forEach((route: any) => {
        expect(route.path.startsWith('/')).toBe(true);
      });
    });

    it('should have at least one response per route', () => {
      AISocietyRoutes.forEach((route: any) => {
        expect(Object.keys(route.responses).length).toBeGreaterThan(0);
      });
    });
  });

  describe('Agent Endpoints', () => {
    const agentRoutes = AISocietyRoutes.filter((r: any) => r.tags.includes('agents'));

    it('should have GET /api/agents', () => {
      const route = agentRoutes.find((r: any) => r.path === '/api/agents' && r.method === 'GET');
      expect(route).toBeDefined();
    });

    it('should have GET /api/agent-messages/{agentId}', () => {
      const route = agentRoutes.find((r: any) => r.path === '/api/agent-messages/{agentId}' && r.method === 'GET');
      expect(route).toBeDefined();
    });

    it('should have POST /api/agent/{agentId}/custom-name', () => {
      const route = agentRoutes.find((r: any) => r.path === '/api/agent/{agentId}/custom-name' && r.method === 'POST');
      expect(route).toBeDefined();
    });
  });

  describe('Task Endpoints', () => {
    const taskRoutes = AISocietyRoutes.filter((r: any) => r.tags.includes('tasks'));

    it('should have GET /api/tasks', () => {
      const route = taskRoutes.find((r: any) => r.path === '/api/tasks' && r.method === 'GET');
      expect(route).toBeDefined();
    });

    it('should have POST /api/submit', () => {
      const route = taskRoutes.find((r: any) => r.path === '/api/submit' && r.method === 'POST');
      expect(route).toBeDefined();
    });

    it('should have POST /api/tasks/{taskId}/cancel', () => {
      const route = taskRoutes.find((r: any) => r.path === '/api/tasks/{taskId}/cancel' && r.method === 'POST');
      expect(route).toBeDefined();
    });
  });

  describe('Artifact Endpoints', () => {
    const artifactRoutes = AISocietyRoutes.filter((r: any) => r.tags.includes('artifacts'));

    it('should have GET /api/artifacts', () => {
      const route = artifactRoutes.find((r: any) => r.path === '/api/artifacts' && r.method === 'GET');
      expect(route).toBeDefined();
    });

    it('should have GET /api/artifacts/{artifactId}', () => {
      const route = artifactRoutes.find((r: any) => r.path === '/api/artifacts/{artifactId}' && r.method === 'GET');
      expect(route).toBeDefined();
    });
  });

  describe('Schema Definitions', () => {
    it('Agent schema should have required fields', () => {
      const spec = generator.generateOpenAPISpec();
      const agentSchema = spec.components.schemas.Agent;

      expect(agentSchema.properties.id).toBeDefined();
      expect(agentSchema.properties.agentName).toBeDefined();
      expect(agentSchema.properties.roleId).toBeDefined();
      expect(agentSchema.properties.status).toBeDefined();
    });

    it('Task schema should have required fields', () => {
      const spec = generator.generateOpenAPISpec();
      const taskSchema = spec.components.schemas.Task;

      expect(taskSchema.properties.id).toBeDefined();
      expect(taskSchema.properties.name).toBeDefined();
      expect(taskSchema.properties.status).toBeDefined();
      expect(taskSchema.properties.agentId).toBeDefined();
    });

    it('Message schema should have required fields', () => {
      const spec = generator.generateOpenAPISpec();
      const messageSchema = spec.components.schemas.Message;

      expect(messageSchema.properties.id).toBeDefined();
      expect(messageSchema.properties.from).toBeDefined();
      expect(messageSchema.properties.to).toBeDefined();
      expect(messageSchema.properties.content).toBeDefined();
      expect(messageSchema.properties.createdAt).toBeDefined();
    });

    it('Artifact schema should have required fields', () => {
      const spec = generator.generateOpenAPISpec();
      const artifactSchema = spec.components.schemas.Artifact;

      expect(artifactSchema.properties.id).toBeDefined();
      expect(artifactSchema.properties.type).toBeDefined();
      expect(artifactSchema.properties.filename).toBeDefined();
      expect(artifactSchema.properties.taskId).toBeDefined();
      expect(artifactSchema.properties.agentId).toBeDefined();
    });
  });

  describe('OpenAPI Compliance', () => {
    it('should follow OpenAPI 3.0 specification', () => {
      const spec = generator.generateOpenAPISpec();

      // Required fields
      expect(spec.openapi).toMatch(/^3\.\d+\.\d+$/);
      expect(spec.info).toBeDefined();
      expect(spec.info.title).toBeDefined();
      expect(spec.info.version).toBeDefined();
      expect(spec.paths).toBeDefined();
    });

    it('should have valid path items', () => {
      const spec = generator.generateOpenAPISpec();

      for (const [path, pathItem] of Object.entries(spec.paths)) {
        expect(path).toMatch(/^\/.+/);

        for (const [method, operation] of Object.entries(pathItem as any)) {
          if (typeof operation === 'object' && operation !== null) {
            expect(operation.responses).toBeDefined();
            expect(operation.summary).toBeDefined();
          }
        }
      }
    });

    it('should have valid response objects', () => {
      const spec = generator.generateOpenAPISpec();

      for (const pathItem of Object.values(spec.paths)) {
        for (const operation of Object.values(pathItem as any)) {
          if (typeof operation === 'object' && operation !== null && operation.responses) {
            for (const [statusCode, response] of Object.entries(operation.responses)) {
              expect(statusCode).toMatch(/^\d{3}$/);

              // Response can be either an object with description or a $ref
              if (typeof response === 'object' && response !== null && !response.$ref) {
                // Only check description if it's not a reference
                expect(response.description).toBeDefined();
              }
            }
          }
        }
      }
    });
  });
});
