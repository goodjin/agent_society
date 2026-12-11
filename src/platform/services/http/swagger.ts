/**
 * Swagger/OpenAPI Documentation Generator
 *
 * Provides automated API documentation generation with OpenAPI 3.0 specification
 * and interactive Swagger UI integration.
 */

import { randomUUID } from 'node:crypto';

/**
 * OpenAPI 3.0 Specification Interface
 */
export interface OpenAPISpec {
  openapi: '3.0.0';
  info: {
    title: string;
    version: string;
    description: string;
    contact?: {
      name?: string;
      email?: string;
      url?: string;
    };
    license?: {
      name: string;
      url?: string;
    };
  };
  servers: Array<{
    url: string;
    description: string;
  }>;
  paths: Record<string, PathItem>;
  components: {
    schemas: Record<string, Schema>;
    responses: Record<string, Response>;
    parameters?: Record<string, Parameter>;
    examples?: Record<string, Example>;
  };
  tags?: Array<{
    name: string;
    description: string;
  }>;
}

/**
 * Path Item Object
 */
export interface PathItem {
  summary?: string;
  description?: string;
  get?: Operation;
  post?: Operation;
  put?: Operation;
  delete?: Operation;
  patch?: Operation;
  options?: Operation;
  head?: Operation;
}

/**
 * Operation Object
 */
export interface Operation {
  tags?: string[];
  summary: string;
  description?: string;
  operationId?: string;
  parameters?: Parameter[];
  requestBody?: RequestBody;
  responses: Record<string, Response>;
  security?: SecurityRequirement[];
  deprecated?: boolean;
}

/**
 * Parameter Object
 */
export interface Parameter {
  name: string;
  in: 'query' | 'header' | 'path' | 'cookie';
  description?: string;
  required?: boolean;
  deprecated?: boolean;
  allowEmptyValue?: boolean;
  schema: Schema;
  example?: any;
}

/**
 * Request Body Object
 */
export interface RequestBody {
  description?: string;
  required?: boolean;
  content: Record<string, MediaType>;
}

/**
 * Response Object
 */
export interface Response {
  description?: string;
  headers?: Record<string, Parameter>;
  content?: Record<string, MediaType>;
  $ref?: string;
}

/**
 * Media Type Object
 */
export interface MediaType {
  schema?: Schema;
  example?: any;
  examples?: Record<string, Example>;
}

/**
 * Schema Object
 */
export interface Schema {
  type?: 'string' | 'number' | 'integer' | 'boolean' | 'array' | 'object';
  format?: string;
  description?: string;
  enum?: any[];
  properties?: Record<string, Schema>;
  required?: string[];
  items?: Schema;
  additionalProperties?: boolean | Schema;
  allOf?: Schema[];
  oneOf?: Schema[];
  anyOf?: Schema[];
  example?: any;
  default?: any;
  nullable?: boolean;
  $ref?: string;
}

/**
 * Example Object
 */
export interface Example {
  summary?: string;
  description?: string;
  value: any;
}

/**
 * Security Requirement
 */
export interface SecurityRequirement {
  [name: string]: string[];
}

/**
 * Route Definition
 */
export interface Route {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE' | 'PATCH';
  path: string;
  summary: string;
  description: string;
  tags: string[];
  parameters?: Parameter[];
  requestBody?: RequestBody;
  responses: Record<string, Response>;
  deprecated?: boolean;
}

/**
 * API Documentation Options
 */
export interface SwaggerOptions {
  title?: string;
  version?: string;
  description?: string;
  serverUrl?: string;
  contact?: {
    name?: string;
    email?: string;
    url?: string;
  };
  license?: {
    name: string;
    url?: string;
  };
}

/**
 * Main Documentation Generator Class
 */
export class DocumentGenerator {
  private options: Required<SwaggerOptions>;
  private routes: Route[] = [];

  constructor(options: SwaggerOptions = {}) {
    this.options = {
      title: options.title || 'AI Society API',
      version: options.version || '1.0.0',
      description: options.description || 'AI Society Multi-Agent System API Documentation',
      serverUrl: options.serverUrl || 'http://localhost:6000',
      contact: options.contact || {
        name: 'AI Society Team',
        url: 'https://github.com/your-org/agent-society'
      },
      license: options.license || {
        name: 'MIT',
        url: 'https://opensource.org/licenses/MIT'
      }
    };
  }

  /**
   * Register a route for documentation
   */
  registerRoute(route: Route): void {
    this.routes.push(route);
  }

  /**
   * Register multiple routes
   */
  registerRoutes(routes: Route[]): void {
    this.routes.push(...routes);
  }

  /**
   * Generate OpenAPI specification
   */
  generateOpenAPISpec(): OpenAPISpec {
    const spec: OpenAPISpec = {
      openapi: '3.0.0',
      info: {
        title: this.options.title,
        version: this.options.version,
        description: this.options.description,
        contact: this.options.contact,
        license: this.options.license
      },
      servers: [
        {
          url: this.options.serverUrl,
          description: 'Development Server'
        }
      ],
      paths: {},
      components: {
        schemas: this.generateCommonSchemas(),
        responses: this.generateCommonResponses()
      },
      tags: this.generateTags()
    };

    // Process all routes
    for (const route of this.routes) {
      const pathItem = spec.paths[route.path] || {};

      const operation: Operation = {
        tags: route.tags,
        summary: route.summary,
        description: route.description,
        operationId: `${route.method.toLowerCase()}${route.path.replace(/[\/\-{}]/g, '')}`,
        parameters: route.parameters || [],
        responses: route.responses,
        deprecated: route.deprecated || false
      };

      if (route.requestBody) {
        operation.requestBody = route.requestBody;
      }

      // Add operation to path item
      (pathItem as any)[route.method.toLowerCase()] = operation;
      spec.paths[route.path] = pathItem;
    }

    return spec;
  }

  /**
   * Generate common schema definitions
   */
  private generateCommonSchemas(): Record<string, Schema> {
    return {
      Error: {
        type: 'object',
        properties: {
          error: { type: 'string', description: 'Error message' },
          detail: { type: 'string', description: 'Detailed error information' }
        },
        required: ['error']
      },
      Agent: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Agent unique identifier' },
          agentName: { type: 'string', description: 'Agent name' },
          customName: { type: 'string', description: 'Custom name for the agent' },
          roleId: { type: 'string', description: 'Role identifier' },
          roleName: { type: 'string', description: 'Role name' },
          status: { type: 'string', enum: ['active', 'terminated', 'unknown'], description: 'Agent status' },
          parentId: { type: 'string', description: 'Parent agent ID' },
          createdAt: { type: 'string', format: 'date-time', description: 'Creation timestamp' }
        },
        required: ['id', 'agentName', 'roleId', 'roleName', 'status']
      },
      Role: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Role identifier' },
          name: { type: 'string', description: 'Role name' },
          description: { type: 'string', description: 'Role description' },
          agentCount: { type: 'integer', description: 'Number of agents with this role' },
          toolGroups: {
            type: 'array',
            items: { type: 'string' },
            description: 'Tool groups assigned to this role'
          }
        },
        required: ['id', 'name', 'agentCount']
      },
      Task: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Task unique identifier' },
          name: { type: 'string', description: 'Task name' },
          description: { type: 'string', description: 'Task description' },
          objective: { type: 'string', description: 'Task objective' },
          status: {
            type: 'string',
            enum: ['active', 'completed', 'terminated'],
            description: 'Task status'
          },
          createdAt: { type: 'string', format: 'date-time', description: 'Creation timestamp' },
          completedAt: { type: 'string', format: 'date-time', description: 'Completion timestamp' },
          agentId: { type: 'string', description: 'Agent ID handling the task' },
          agentName: { type: 'string', description: 'Agent name' },
          roleId: { type: 'string', description: 'Role ID' },
          roleName: { type: 'string', description: 'Role name' },
          artifactsCount: { type: 'integer', description: 'Number of artifacts' },
          messageCount: { type: 'integer', description: 'Number of messages' }
        },
        required: ['id', 'name', 'status', 'agentId', 'roleId']
      },
      Message: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Message unique identifier' },
          from: { type: 'string', description: 'Sender ID' },
          to: { type: 'string', description: 'Recipient ID' },
          taskId: { type: 'string', description: 'Associated task ID' },
          type: { type: 'string', description: 'Message type' },
          content: { type: 'string', description: 'Message content' },
          createdAt: { type: 'string', format: 'date-time', description: 'Creation timestamp' }
        },
        required: ['id', 'from', 'to', 'content', 'createdAt']
      },
      Artifact: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Artifact unique identifier' },
          type: { type: 'string', description: 'Artifact type' },
          filename: { type: 'string', description: 'Artifact filename' },
          mimeType: { type: 'string', description: 'MIME type' },
          size: { type: 'integer', description: 'File size in bytes' },
          taskId: { type: 'string', description: 'Associated task ID' },
          agentId: { type: 'string', description: 'Creator agent ID' },
          createdAt: { type: 'string', format: 'date-time', description: 'Creation timestamp' },
          content: { type: 'string', description: 'Artifact content (for text-based artifacts)' }
        },
        required: ['id', 'type', 'filename', 'taskId', 'agentId']
      },
      Workspace: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Workspace unique identifier' },
          taskId: { type: 'string', description: 'Associated task ID' },
          path: { type: 'string', description: 'Workspace path' },
          createdAt: { type: 'string', format: 'date-time', description: 'Creation timestamp' }
        },
        required: ['id', 'taskId', 'path']
      },
      LLMService: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Service unique identifier' },
          name: { type: 'string', description: 'Service name' },
          provider: { type: 'string', description: 'Provider name' },
          baseUrl: { type: 'string', description: 'Base URL' },
      apiKey: { type: 'string', description: 'API key' },
          models: {
            type: 'array',
            items: { type: 'string' },
            description: 'Available models'
          },
          status: {
            type: 'string',
            enum: ['connected', 'disconnected', 'error'],
            description: 'Service status'
          }
        },
        required: ['id', 'name', 'provider', 'baseUrl', 'models', 'status']
      },
      ToolGroup: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Tool group identifier' },
          name: { type: 'string', description: 'Tool group name' },
          description: { type: 'string', description: 'Tool group description' },
          tools: {
            type: 'array',
            items: { type: 'string' },
            description: 'Tool names in this group'
          }
        },
        required: ['id', 'name', 'tools']
      },
      OrgTreeNode: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Agent ID' },
          name: { type: 'string', description: 'Agent name' },
          roleId: { type: 'string', description: 'Role ID' },
          roleName: { type: 'string', description: 'Role name' },
          children: {
            type: 'array',
            description: 'Child agents',
            items: { $ref: '#/components/schemas/OrgTreeNode' }
          }
        },
        required: ['id', 'name', 'roleId', 'roleName']
      }
    };
  }

  /**
   * Generate common response definitions
   */
  private generateCommonResponses(): Record<string, Response> {
    return {
      BadRequest: {
        description: 'Bad request - invalid parameters',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' }
          }
        }
      },
      Unauthorized: {
        description: 'Unauthorized - authentication required',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' }
          }
        }
      },
      NotFound: {
        description: 'Resource not found',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' }
          }
        }
      },
      InternalError: {
        description: 'Internal server error',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Error' }
          }
        }
      }
    };
  }

  /**
   * Generate tags based on route categories
   */
  private generateTags(): Array<{ name: string; description: string }> {
    const tagSet = new Set<string>();
    for (const route of this.routes) {
      for (const tag of route.tags) {
        tagSet.add(tag);
      }
    }

    const tagDescriptions: Record<string, string> = {
      'agents': 'Agent management operations',
      'tasks': 'Task management operations',
      'messages': 'Message handling operations',
      'artifacts': 'Artifact management operations',
      'workspaces': 'Workspace management operations',
      'roles': 'Role management operations',
      'organizations': 'Organization structure operations',
      'config': 'Configuration management operations',
      'llm': 'LLM service operations',
      'tools': 'Tool and tool-group operations',
      'modules': 'Module management operations',
      'recovery': 'System recovery operations',
      'events': 'Event and monitoring operations',
      'files': 'File upload and download operations'
    };

    return Array.from(tagSet).map(tag => ({
      name: tag,
      description: tagDescriptions[tag] || `${tag} operations`
    }));
  }

  /**
   * Export OpenAPI spec as JSON string
   */
  exportJSON(): string {
    return JSON.stringify(this.generateOpenAPISpec(), null, 2);
  }

  /**
   * Export OpenAPI spec as YAML string
   */
  exportYAML(): string {
    // Simple YAML export (for production, use a proper YAML library)
    const spec = this.generateOpenAPISpec();
    return this.objectToYAML(spec);
  }

  /**
   * Convert object to YAML (simplified implementation)
   */
  private objectToYAML(obj: any, indent = 0): string {
    const spaces = '  '.repeat(indent);
    let yaml = '';

    if (Array.isArray(obj)) {
      for (const item of obj) {
        yaml += `${spaces}- ${this.objectToYAML(item, 0).trim()}\n`;
      }
    } else if (typeof obj === 'object' && obj !== null) {
      for (const [key, value] of Object.entries(obj)) {
        if (typeof value === 'object' && value !== null && !Array.isArray(value)) {
          yaml += `${spaces}${key}:\n${this.objectToYAML(value, indent + 1)}`;
        } else if (Array.isArray(value)) {
          yaml += `${spaces}${key}:\n${this.objectToYAML(value, indent + 1)}`;
        } else {
          yaml += `${spaces}${key}: ${JSON.stringify(value)}\n`;
        }
      }
    } else {
      yaml += `${obj}\n`;
    }

    return yaml;
  }
}

/**
 * Pre-defined route definitions for AI Society API
 */
export const AISocietyRoutes: Route[] = [
  // === AGENTS ===
  {
    method: 'GET',
    path: '/api/agents',
    summary: 'List all agents',
    description: 'Retrieves a list of all agents in the system with their details including persistent data.',
    tags: ['agents'],
    responses: {
      '200': {
        description: 'List of agents',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                agents: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Agent' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/agent-messages/{agentId}',
    summary: 'Get agent messages',
    description: 'Retrieves all messages for a specific agent.',
    tags: ['agents', 'messages'],
    parameters: [
      {
        name: 'agentId',
        in: 'path',
        description: 'Agent ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Agent messages',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                agentId: { type: 'string' },
                messages: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Message' }
                }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/agent/{agentId}/system-prompt',
    summary: 'Get agent system prompt',
    description: 'Retrieves the complete system prompt for a specific agent.',
    tags: ['agents'],
    parameters: [
      {
        name: 'agentId',
        in: 'path',
        description: 'Agent ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Agent system prompt',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                agentId: { type: 'string' },
                systemPrompt: { type: 'string', description: 'Complete system prompt' }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/agent/{agentId}/custom-name',
    summary: 'Set agent custom name',
    description: 'Sets a custom name for an agent.',
    tags: ['agents'],
    parameters: [
      {
        name: 'agentId',
        in: 'path',
        description: 'Agent ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    requestBody: {
      description: 'Custom name to set',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              customName: { type: 'string', description: 'Custom name (empty string to clear)' }
            },
            required: ['customName']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'Custom name set successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                agentId: { type: 'string' },
                customName: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/agent/{agentId}/abort',
    summary: 'Abort agent LLM call',
    description: 'Interrupts an ongoing LLM call for an agent.',
    tags: ['agents'],
    parameters: [
      {
        name: 'agentId',
        in: 'path',
        description: 'Agent ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Agent aborted successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/agent-custom-names',
    summary: 'Get all custom names',
    description: 'Retrieves all custom agent names.',
    tags: ['agents'],
    responses: {
      '200': {
        description: 'Custom names mapping',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              additionalProperties: { type: 'string' }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === TASKS ===
  {
    method: 'GET',
    path: '/api/tasks',
    summary: 'List all tasks',
    description: 'Retrieves a list of all tasks with their status and details.',
    tags: ['tasks'],
    responses: {
      '200': {
        description: 'List of tasks',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                tasks: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Task' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/tasks/{taskId}',
    summary: 'Get task details',
    description: 'Retrieves detailed information about a specific task.',
    tags: ['tasks'],
    parameters: [
      {
        name: 'taskId',
        in: 'path',
        description: 'Task ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Task details',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Task' }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/tasks/{taskId}/resend',
    summary: 'Resend task',
    description: 'Resends a task to the agent with optional additional prompt.',
    tags: ['tasks'],
    parameters: [
      {
        name: 'taskId',
        in: 'path',
        description: 'Task ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    requestBody: {
      description: 'Additional prompt for the task',
      required: false,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              additionalPrompt: {
                type: 'string',
                description: 'Additional requirements or context for the task'
              }
            }
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'Task resent successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                messageId: { type: 'string' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/tasks/{taskId}/cancel',
    summary: 'Cancel task',
    description: 'Cancels a running task.',
    tags: ['tasks'],
    parameters: [
      {
        name: 'taskId',
        in: 'path',
        description: 'Task ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Task cancelled successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === MESSAGES ===
  {
    method: 'GET',
    path: '/api/messages/{taskId}',
    summary: 'Get task messages',
    description: 'Retrieves all messages for a specific task.',
    tags: ['messages'],
    parameters: [
      {
        name: 'taskId',
        in: 'path',
        description: 'Task ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Task messages',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                taskId: { type: 'string' },
                messages: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Message' }
                }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === ROLES ===
  {
    method: 'GET',
    path: '/api/roles',
    summary: 'List all roles',
    description: 'Retrieves all roles with agent counts and tool groups.',
    tags: ['roles'],
    responses: {
      '200': {
        description: 'List of roles',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                roles: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Role' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/role/{roleId}/prompt',
    summary: 'Update role prompt',
    description: 'Updates the system prompt for a specific role.',
    tags: ['roles'],
    parameters: [
      {
        name: 'roleId',
        in: 'path',
        description: 'Role ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    requestBody: {
      description: 'New role prompt',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              prompt: { type: 'string', description: 'New role system prompt' }
            },
            required: ['prompt']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'Role prompt updated successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                roleId: { type: 'string' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/role/{roleId}/llm-service',
    summary: 'Update role LLM service',
    description: 'Updates the LLM service assigned to a specific role.',
    tags: ['roles', 'llm'],
    parameters: [
      {
        name: 'roleId',
        in: 'path',
        description: 'Role ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    requestBody: {
      description: 'LLM service assignment',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              serviceId: { type: 'string', description: 'LLM service ID' }
            },
            required: ['serviceId']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'LLM service updated successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                roleId: { type: 'string' },
                serviceId: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === ARTIFACTS ===
  {
    method: 'GET',
    path: '/api/artifacts',
    summary: 'List artifacts',
    description: 'Retrieves a list of all artifacts with optional filtering.',
    tags: ['artifacts'],
    parameters: [
      {
        name: 'taskId',
        in: 'query',
        description: 'Filter by task ID',
        schema: { type: 'string' }
      },
      {
        name: 'agentId',
        in: 'query',
        description: 'Filter by agent ID',
        schema: { type: 'string' }
      },
      {
        name: 'type',
        in: 'query',
        description: 'Filter by artifact type',
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'List of artifacts',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                artifacts: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Artifact' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/artifacts/{artifactId}',
    summary: 'Get artifact',
    description: 'Retrieves a specific artifact by ID.',
    tags: ['artifacts'],
    parameters: [
      {
        name: 'artifactId',
        in: 'path',
        description: 'Artifact ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Artifact details',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Artifact' }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/artifacts/{artifactId}/metadata',
    summary: 'Get artifact metadata',
    description: 'Retrieves metadata for a specific artifact.',
    tags: ['artifacts'],
    parameters: [
      {
        name: 'artifactId',
        in: 'path',
        description: 'Artifact ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Artifact metadata',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                id: { type: 'string' },
                type: { type: 'string' },
                filename: { type: 'string' },
                mimeType: { type: 'string' },
                size: { type: 'integer' },
                taskId: { type: 'string' },
                agentId: { type: 'string' },
                createdAt: { type: 'string', format: 'date-time' }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === WORKSPACES ===
  {
    method: 'GET',
    path: '/api/workspaces',
    summary: 'List workspaces',
    description: 'Retrieves a list of all workspaces.',
    tags: ['workspaces'],
    responses: {
      '200': {
        description: 'List of workspaces',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                workspaces: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Workspace' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/workspaces/{workspaceId}',
    summary: 'Get workspace files',
    description: 'Retrieves the file list for a specific workspace.',
    tags: ['workspaces'],
    parameters: [
      {
        name: 'workspaceId',
        in: 'path',
        description: 'Workspace ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Workspace file list',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                workspaceId: { type: 'string' },
                files: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      name: { type: 'string' },
                      path: { type: 'string' },
                      type: { type: 'string', enum: ['file', 'directory'] },
                      size: { type: 'integer' }
                    }
                  }
                }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/workspaces/{workspaceId}/file',
    summary: 'Get workspace file content',
    description: 'Retrieves the content of a specific file in a workspace.',
    tags: ['workspaces'],
    parameters: [
      {
        name: 'workspaceId',
        in: 'path',
        description: 'Workspace ID',
        required: true,
        schema: { type: 'string' }
      },
      {
        name: 'path',
        in: 'query',
        description: 'File path within the workspace',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'File content',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                path: { type: 'string' },
                content: { type: 'string' },
                encoding: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/workspaces/{workspaceId}/meta',
    summary: 'Get workspace metadata',
    description: 'Retrieves metadata for a specific workspace.',
    tags: ['workspaces'],
    parameters: [
      {
        name: 'workspaceId',
        in: 'path',
        description: 'Workspace ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Workspace metadata',
        content: {
          'application/json': {
            schema: { $ref: '#/components/schemas/Workspace' }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === ORGANIZATION ===
  {
    method: 'GET',
    path: '/api/org/tree',
    summary: 'Get organization tree',
    description: 'Retrieves the hierarchical tree structure of the organization.',
    tags: ['organizations'],
    responses: {
      '200': {
        description: 'Organization tree',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                tree: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/OrgTreeNode' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/org/role-tree',
    summary: 'Get role hierarchy',
    description: 'Retrieves the role hierarchy and relationships.',
    tags: ['organizations', 'roles'],
    responses: {
      '200': {
        description: 'Role hierarchy tree',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                tree: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      roleId: { type: 'string' },
                      roleName: { type: 'string' },
                      agentCount: { type: 'integer' },
                      children: {
                        type: 'array',
                        items: { type: 'object' }
                      }
                    }
                  }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === CONFIGURATION ===
  {
    method: 'GET',
    path: '/api/config/status',
    summary: 'Get configuration status',
    description: 'Retrieves the current configuration status of the system.',
    tags: ['config'],
    responses: {
      '200': {
        description: 'Configuration status',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                configured: { type: 'boolean' },
                llmConfigured: { type: 'boolean' },
                llmStatus: { type: 'string' },
                dataDirsConfigured: { type: 'boolean' }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/config/llm',
    summary: 'Get LLM configuration',
    description: 'Retrieves the current LLM configuration.',
    tags: ['config', 'llm'],
    responses: {
      '200': {
        description: 'LLM configuration',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                baseUrl: { type: 'string' },
                apiKey: { type: 'string' },
                model: { type: 'string' }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/config/llm',
    summary: 'Save LLM configuration',
    description: 'Saves the LLM configuration.',
    tags: ['config', 'llm'],
    requestBody: {
      description: 'LLM configuration',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              baseUrl: { type: 'string' },
              apiKey: { type: 'string' },
              model: { type: 'string' }
            },
            required: ['baseUrl', 'apiKey', 'model']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'Configuration saved successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/config/llm-services',
    summary: 'Get LLM services',
    description: 'Retrieves the list of configured LLM services.',
    tags: ['config', 'llm'],
    responses: {
      '200': {
        description: 'List of LLM services',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                services: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/LLMService' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/config/llm-services',
    summary: 'Add LLM service',
    description: 'Adds a new LLM service configuration.',
    tags: ['config', 'llm'],
    requestBody: {
      description: 'LLM service configuration',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              provider: { type: 'string' },
              baseUrl: { type: 'string' },
              apiKey: { type: 'string' },
              models: {
                type: 'array',
                items: { type: 'string' }
              }
            },
            required: ['name', 'provider', 'baseUrl', 'apiKey', 'models']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'LLM service added successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                serviceId: { type: 'string' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/config/llm-services/{serviceId}',
    summary: 'Update LLM service',
    description: 'Updates an existing LLM service configuration.',
    tags: ['config', 'llm'],
    parameters: [
      {
        name: 'serviceId',
        in: 'path',
        description: 'Service ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    requestBody: {
      description: 'Updated LLM service configuration',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              name: { type: 'string' },
              provider: { type: 'string' },
              baseUrl: { type: 'string' },
              apiKey: { type: 'string' },
              models: {
                type: 'array',
                items: { type: 'string' }
              }
            }
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'LLM service updated successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'DELETE',
    path: '/api/config/llm-services/{serviceId}',
    summary: 'Delete LLM service',
    description: 'Deletes an LLM service configuration.',
    tags: ['config', 'llm'],
    parameters: [
      {
        name: 'serviceId',
        in: 'path',
        description: 'Service ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'LLM service deleted successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === TOOLS ===
  {
    method: 'GET',
    path: '/api/tool-groups',
    summary: 'Get tool groups',
    description: 'Retrieves all available tool groups.',
    tags: ['tools'],
    responses: {
      '200': {
        description: 'List of tool groups',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                toolGroups: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/ToolGroup' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/role/{roleId}/tool-groups',
    summary: 'Update role tool groups',
    description: 'Updates the tool groups assigned to a specific role.',
    tags: ['tools', 'roles'],
    parameters: [
      {
        name: 'roleId',
        in: 'path',
        description: 'Role ID',
        required: true,
        schema: { type: 'string' }
      }
    ],
    requestBody: {
      description: 'Tool groups to assign',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              toolGroups: {
                type: 'array',
                items: { type: 'string' },
                description: 'List of tool group IDs'
              }
            },
            required: ['toolGroups']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'Tool groups updated successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                roleId: { type: 'string' },
                toolGroups: {
                  type: 'array',
                  items: { type: 'string' }
                }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === MODULES ===
  {
    method: 'GET',
    path: '/api/modules',
    summary: 'Get all modules',
    description: 'Retrieves all loaded modules in the system.',
    tags: ['modules'],
    responses: {
      '200': {
        description: 'List of modules',
        content: {
          'application/json': {
            schema: {
              type: 'array',
              items: {
                type: 'object',
                properties: {
                  name: { type: 'string' },
                  version: { type: 'string' },
                  description: { type: 'string' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/modules/{moduleName}',
    summary: 'Get module details',
    description: 'Retrieves details for a specific module.',
    tags: ['modules'],
    parameters: [
      {
        name: 'moduleName',
        in: 'path',
        description: 'Module name',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Module details',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                name: { type: 'string' },
                version: { type: 'string' },
                description: { type: 'string' },
                exports: { type: 'object' }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/modules/{moduleName}/web-component',
    summary: 'Get module web component',
    description: 'Retrieves the web component definition for a module.',
    tags: ['modules'],
    parameters: [
      {
        name: 'moduleName',
        in: 'path',
        description: 'Module name',
        required: true,
        schema: { type: 'string' }
      }
    ],
    responses: {
      '200': {
        description: 'Web component definition',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                componentName: { type: 'string' },
                template: { type: 'string' },
                script: { type: 'string' },
                styles: { type: 'string' }
              }
            }
          }
        }
      },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === EVENTS ===
  {
    method: 'GET',
    path: '/api/events',
    summary: 'Get recent events',
    description: 'Retrieves recent error and retry events for monitoring.',
    tags: ['events'],
    responses: {
      '200': {
        description: 'Recent events',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                errors: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      timestamp: { type: 'string', format: 'date-time' },
                      type: { type: 'string' },
                      message: { type: 'string' },
                      details: { type: 'object' }
                    }
                  }
                },
                retries: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      timestamp: { type: 'string', format: 'date-time' },
                      operation: { type: 'string' },
                      attempt: { type: 'integer' },
                      maxAttempts: { type: 'integer' }
                    }
                  }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/sse',
    summary: 'SSE event stream',
    description: 'Server-Sent Events endpoint for real-time event streaming.',
    tags: ['events'],
    responses: {
      '200': {
        description: 'SSE stream established',
        content: {
          'text/event-stream': {
            schema: {
              type: 'string',
              description: 'Event stream in SSE format'
            }
          }
        }
      }
    }
  },

  // === RECOVERY ===
  {
    method: 'GET',
    path: '/api/recovery/status',
    summary: 'Get recovery status',
    description: 'Retrieves the system recovery status.',
    tags: ['recovery'],
    responses: {
      '200': {
        description: 'Recovery status',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                recovering: { type: 'boolean' },
                recoveredAgents: { type: 'integer' },
                totalAgents: { type: 'integer' },
                progress: { type: 'number' }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'GET',
    path: '/api/recovery/messages',
    summary: 'Get recovery messages',
    description: 'Retrieves messages that were recovered after restart.',
    tags: ['recovery'],
    responses: {
      '200': {
        description: 'Recovered messages',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                messages: {
                  type: 'array',
                  items: { $ref: '#/components/schemas/Message' }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === SUBMIT & SEND ===
  {
    method: 'POST',
    path: '/api/submit',
    summary: 'Submit task',
    description: 'Submits a new task to the root agent.',
    tags: ['tasks'],
    requestBody: {
      description: 'Task submission',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              prompt: { type: 'string', description: 'Task description/prompt' },
              taskId: { type: 'string', description: 'Optional custom task ID' }
            },
            required: ['prompt']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'Task submitted successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                taskId: { type: 'string' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },
  {
    method: 'POST',
    path: '/api/send',
    summary: 'Send message',
    description: 'Sends a message to a specific agent.',
    tags: ['messages'],
    requestBody: {
      description: 'Message to send',
      required: true,
      content: {
        'application/json': {
          schema: {
            type: 'object',
            properties: {
              to: { type: 'string', description: 'Recipient agent ID' },
              message: { type: 'string', description: 'Message content' },
              taskId: { type: 'string', description: 'Optional task ID' }
            },
            required: ['to', 'message']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'Message sent successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                messageId: { type: 'string' },
                message: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '404': { $ref: '#/components/responses/NotFound' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === FILE UPLOAD ===
  {
    method: 'POST',
    path: '/api/upload',
    summary: 'Upload file',
    description: 'Uploads a file to the server.',
    tags: ['files'],
    requestBody: {
      description: 'File to upload',
      required: true,
      content: {
        'multipart/form-data': {
          schema: {
            type: 'object',
            properties: {
              file: {
                type: 'string',
                format: 'binary'
              }
            },
            required: ['file']
          }
        }
      }
    },
    responses: {
      '200': {
        description: 'File uploaded successfully',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                success: { type: 'boolean' },
                filename: { type: 'string' },
                path: { type: 'string' }
              }
            }
          }
        }
      },
      '400': { $ref: '#/components/responses/BadRequest' },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  },

  // === DATA DIRS ===
  {
    method: 'GET',
    path: '/api/config/datadirs',
    summary: 'Get data directories',
    description: 'Retrieves the list of configured data directories.',
    tags: ['config'],
    responses: {
      '200': {
        description: 'List of data directories',
        content: {
          'application/json': {
            schema: {
              type: 'object',
              properties: {
                dataDirs: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      id: { type: 'string' },
                      name: { type: 'string' },
                      description: { type: 'string' },
                      path: { type: 'string' }
                    }
                  }
                }
              }
            }
          }
        }
      },
      '500': { $ref: '#/components/responses/InternalError' }
    }
  }
];

/**
 * Create a configured document generator for AI Society
 */
export function createAISocietyDocumentGenerator(options?: SwaggerOptions): DocumentGenerator {
  const generator = new DocumentGenerator(options);
  generator.registerRoutes(AISocietyRoutes);
  return generator;
}
