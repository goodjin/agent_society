/**
 * Plugin Documentation Generator
 * Generates documentation for plugins including API docs, usage examples, and changelogs
 */

import { createNoopModuleLogger } from '../../utils/logger/logger.js';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { PluginPackage } from './plugin_package.js';

/**
 * Documentation section
 */
export interface DocumentationSection {
  title: string;
  content: string;
  order: number;
}

/**
 * API documentation
 */
export interface ApiDocumentation {
  name: string;
  description: string;
  parameters: Array<{
    name: string;
    type: string;
    description: string;
    required: boolean;
    default?: any;
  }>;
  returns: {
    type: string;
    description: string;
  };
  example?: string;
}

/**
 * Usage example
 */
export interface UsageExample {
  title: string;
  description: string;
  code: string;
  language: string;
}

/**
 * Generated documentation
 */
export interface GeneratedDocumentation {
  plugin: {
    name: string;
    version: string;
    description: string;
    author?: string;
    license?: string;
  };
  sections: DocumentationSection[];
  apiDocs: ApiDocumentation[];
  examples: UsageExample[];
  changelog?: string;
}

/**
 * Documentation generator options
 */
export interface DocumentationGeneratorOptions {
  includeApiDocs?: boolean;
  includeExamples?: boolean;
  includeChangelog?: boolean;
  format?: 'markdown' | 'html' | 'json';
}

/**
 * Plugin Documentation Generator
 * Generates comprehensive documentation for plugins
 */
export class PluginDocumentationGenerator {
  private log: ReturnType<typeof createNoopModuleLogger>;

  constructor(options?: { logger?: any }) {
    this.log = options?.logger ?? createNoopModuleLogger();
  }

  /**
   * Generate documentation for a plugin
   */
  async generate(
    pkg: PluginPackage,
    pluginPath: string,
    options: DocumentationGeneratorOptions = {}
  ): Promise<{ ok: boolean; documentation?: GeneratedDocumentation; error?: string }> {
    try {
      const docs: GeneratedDocumentation = {
        plugin: {
          name: pkg.name,
          version: pkg.version,
          description: pkg.description,
          author: pkg.author,
          license: pkg.license
        },
        sections: [],
        apiDocs: [],
        examples: []
      };

      // Generate overview section
      docs.sections.push(this.generateOverview(pkg));

      // Generate installation section
      docs.sections.push(this.generateInstallation(pkg));

      // Generate configuration section
      docs.sections.push(this.generateConfiguration(pkg));

      // Generate API documentation
      if (options.includeApiDocs !== false) {
        const apiDocs = await this.generateApiDocumentation(pkg, pluginPath);
        docs.apiDocs = apiDocs;
      }

      // Generate usage examples
      if (options.includeExamples !== false) {
        const examples = await this.generateUsageExamples(pkg, pluginPath);
        docs.examples = examples;
      }

      // Include changelog
      if (options.includeChangelog !== false) {
        const changelog = await this.loadChangelog(pkg, pluginPath);
        if (changelog) {
          docs.changelog = changelog;
        }
      }

      void this.log.info('Documentation generated', {
        plugin: pkg.name,
        sections: docs.sections.length,
        apiDocs: docs.apiDocs.length,
        examples: docs.examples.length
      });

      return { ok: true, documentation: docs };
    } catch (err) {
      const errorMessage = err instanceof Error ? err.message : String(err);
      void this.log.error('Failed to generate documentation', {
        plugin: pkg.name,
        error: errorMessage
      });
      return { ok: false, error: errorMessage };
    }
  }

  /**
   * Generate documentation as markdown
   */
  async generateMarkdown(
    pkg: PluginPackage,
    pluginPath: string,
    options: DocumentationGeneratorOptions = {}
  ): Promise<{ ok: boolean; markdown?: string; error?: string }> {
    const result = await this.generate(pkg, pluginPath, options);

    if (!result.ok) {
      return result;
    }

    const docs = result.documentation!;
    let markdown = '';

    // Title
    markdown += `# ${docs.plugin.name}\n\n`;
    markdown += `> Version ${docs.plugin.version}\n\n`;

    // Description
    markdown += `${docs.plugin.description}\n\n`;

    // Metadata
    if (docs.plugin.author || docs.plugin.license) {
      markdown += '**Metadata:**\n\n';
      if (docs.plugin.author) {
        markdown += `- **Author:** ${docs.plugin.author}\n`;
      }
      if (docs.plugin.license) {
        markdown += `- **License:** ${docs.plugin.license}\n`;
      }
      markdown += '\n';
    }

    // Sections
    for (const section of docs.sections.sort((a, b) => a.order - b.order)) {
      markdown += `## ${section.title}\n\n`;
      markdown += `${section.content}\n\n`;
    }

    // API Documentation
    if (docs.apiDocs.length > 0) {
      markdown += `## API Reference\n\n`;
      for (const api of docs.apiDocs) {
        markdown += `### ${api.name}\n\n`;
        markdown += `${api.description}\n\n`;

        if (api.parameters.length > 0) {
          markdown += '**Parameters:**\n\n';
          markdown += '| Name | Type | Required | Description |\n';
          markdown += '|------|------|----------|-------------|\n';
          for (const param of api.parameters) {
            markdown += `| ${param.name} | \`${param.type}\` | ${param.required ? 'Yes' : 'No'} | ${param.description} |\n`;
          }
          markdown += '\n';
        }

        markdown += '**Returns:**\n\n';
        markdown += `- **Type:** \`${api.returns.type}\`\n`;
        markdown += `- **Description:** ${api.returns.description}\n\n`;

        if (api.example) {
          markdown += '**Example:**\n\n';
          markdown += '```javascript\n';
          markdown += api.example;
          markdown += '\n```\n\n';
        }
      }
    }

    // Usage Examples
    if (docs.examples.length > 0) {
      markdown += `## Usage Examples\n\n`;
      for (const example of docs.examples) {
        markdown += `### ${example.title}\n\n`;
        markdown += `${example.description}\n\n`;
        markdown += '```' + example.language + '\n';
        markdown += example.code;
        markdown += '\n```\n\n';
      }
    }

    // Changelog
    if (docs.changelog) {
      markdown += `## Changelog\n\n`;
      markdown += docs.changelog;
      markdown += '\n';
    }

    return { ok: true, markdown };
  }

  /**
   * Generate overview section
   */
  private generateOverview(pkg: PluginPackage): DocumentationSection {
    let content = '';

    content += `**${pkg.plugin.displayName}** is a plugin for the AI Society platform.\n\n`;
    content += `**Category:** ${pkg.plugin.category}\n\n`;

    if (pkg.plugin.keywords.length > 0) {
      content += `**Keywords:** ${pkg.plugin.keywords.join(', ')}\n\n`;
    }

    if (pkg.homepage) {
      content += `**Homepage:** ${pkg.homepage}\n\n`;
    }

    if (pkg.repository) {
      content += `**Repository:** ${pkg.repository.url}\n\n`;
    }

    if (pkg.bugs?.url) {
      content += `**Bug Tracker:** ${pkg.bugs.url}\n\n`;
    }

    return {
      title: 'Overview',
      content,
      order: 1
    };
  }

  /**
   * Generate installation section
   */
  private generateInstallation(pkg: PluginPackage): DocumentationSection {
    let content = '';

    content += 'Install the plugin using the plugin marketplace:\n\n';
    content += '```bash\n';
    content += `plugin-market install ${pkg.name}\n`;
    content += '```\n\n';

    if (Object.keys(pkg.dependencies).length > 0) {
      content += '**Dependencies:**\n\n';
      for (const [dep, version] of Object.entries(pkg.dependencies)) {
        content += `- ${dep}@${version}\n`;
      }
      content += '\n';
    }

    return {
      title: 'Installation',
      content,
      order: 2
    };
  }

  /**
   * Generate configuration section
   */
  private generateConfiguration(pkg: PluginPackage): DocumentationSection {
    let content = '';

    content += '**Permissions:**\n\n';
    if (pkg.plugin.permissions.length > 0) {
      for (const perm of pkg.plugin.permissions) {
        content += `- ${perm}\n`;
      }
    } else {
      content += 'No special permissions required.\n';
    }
    content += '\n';

    if (pkg.plugin.minPlatformVersion) {
      content += '**Minimum Platform Version:** ' + pkg.plugin.minPlatformVersion + '\n\n';
    }

    return {
      title: 'Configuration',
      content,
      order: 3
    };
  }

  /**
   * Generate API documentation
   */
  private async generateApiDocumentation(
    pkg: PluginPackage,
    pluginPath: string
  ): Promise<ApiDocumentation[]> {
    const apiDocs: ApiDocumentation[] = [];

    try {
      // Try to extract API documentation from TypeScript definitions
      const typesPath = path.join(pluginPath, pkg.types || 'index.d.ts');

      if (existsSync(typesPath)) {
        const content = await readFile(typesPath, 'utf-8');
        // Parse TypeScript definitions
        // In a real implementation, this would use a proper TypeScript parser
      }

      // Try to extract from JavaScript file with JSDoc comments
      const mainPath = path.join(pluginPath, pkg.main);

      if (existsSync(mainPath)) {
        const content = await readFile(mainPath, 'utf-8');
        // Parse JSDoc comments
        // In a real implementation, this would use a proper JSDoc parser
      }

      // For now, return basic API docs based on manifest
      apiDocs.push({
        name: 'init',
        description: 'Initialize the plugin',
        parameters: [
          {
            name: 'runtime',
            type: 'Runtime',
            description: 'The runtime instance',
            required: true
          },
          {
            name: 'config',
            type: 'object',
            description: 'Plugin configuration',
            required: false
          }
        ],
        returns: {
          type: 'Promise<void>',
          description: 'Resolves when initialization is complete'
        },
        example: `await plugin.init(runtime, config);`
      });

      apiDocs.push({
        name: 'getToolDefinitions',
        description: 'Get tool definitions provided by the plugin',
        parameters: [],
        returns: {
          type: 'ToolDefinition[]',
          description: 'Array of tool definitions'
        },
        example: 'const tools = plugin.getToolDefinitions();'
      });

      apiDocs.push({
        name: 'executeToolCall',
        description: 'Execute a tool call',
        parameters: [
          {
            name: 'ctx',
            type: 'Context',
            description: 'Call context',
            required: true
          },
          {
            name: 'toolName',
            type: 'string',
            description: 'Name of the tool to execute',
            required: true
          },
          {
            name: 'args',
            type: 'object',
            description: 'Tool arguments',
            required: true
          }
        ],
        returns: {
          type: 'Promise<any>',
          description: 'Result of the tool execution'
        },
        example: 'const result = await plugin.executeToolCall(ctx, "myTool", { arg1: "value" });'
      });

      apiDocs.push({
        name: 'shutdown',
        description: 'Shutdown the plugin and cleanup resources',
        parameters: [],
        returns: {
          type: 'Promise<void>',
          description: 'Resolves when shutdown is complete'
        },
        example: 'await plugin.shutdown();'
      });

      return apiDocs;
    } catch (err) {
      void this.log.warn('Failed to generate API documentation', {
        plugin: pkg.name,
        error: err instanceof Error ? err.message : String(err)
      });
      return apiDocs;
    }
  }

  /**
   * Generate usage examples
   */
  private async generateUsageExamples(
    pkg: PluginPackage,
    pluginPath: string
  ): Promise<UsageExample[]> {
    const examples: UsageExample[] = [];

    try {
      // Try to load examples from examples directory
      const examplesDir = path.join(pluginPath, 'examples');

      if (existsSync(examplesDir)) {
        // In a real implementation, this would read example files
        // For now, we'll generate basic examples
      }

      // Generate basic usage example
      examples.push({
        title: 'Basic Usage',
        description: `Basic example of using ${pkg.plugin.displayName}`,
        code: `// Load the plugin
const plugin = await loadPlugin('${pkg.name}');

// Initialize
await plugin.init(runtime);

// Use the plugin
const result = await plugin.executeToolCall(ctx, 'example-tool', {
  parameter: 'value'
});

console.log(result);`,
        language: 'javascript'
      });

      // Generate configuration example
      examples.push({
        title: 'Configuration',
        description: 'Configure the plugin with custom options',
        code: `const config = {
  // Plugin-specific configuration
  option1: 'value1',
  option2: true
};

await plugin.init(runtime, config);`,
        language: 'javascript'
      });

      return examples;
    } catch (err) {
      void this.log.warn('Failed to generate usage examples', {
        plugin: pkg.name,
        error: err instanceof Error ? err.message : String(err)
      });
      return examples;
    }
  }

  /**
   * Load changelog from plugin
   */
  private async loadChangelog(pkg: PluginPackage, pluginPath: string): Promise<string | null> {
    try {
      const changelogPath = pkg.changelog ? path.join(pluginPath, pkg.changelog) : path.join(pluginPath, 'CHANGELOG.md');

      if (existsSync(changelogPath)) {
        const content = await readFile(changelogPath, 'utf-8');
        return content;
      }

      return null;
    } catch {
      return null;
    }
  }

  /**
   * Generate README for a plugin
   */
  async generateReadme(pkg: PluginPackage, pluginPath: string): Promise<{ ok: boolean; readme?: string; error?: string }> {
    const result = await this.generateMarkdown(pkg, pluginPath, {
      includeApiDocs: true,
      includeExamples: true,
      includeChangelog: true
    });

    if (!result.ok) {
      return result;
    }

    // Add badges at the top
    const badges = [
      `![Version](https://img.shields.io/badge/version-${encodeURIComponent(pkg.version)}-blue)`,
      `![License](https://img.shields.io/badge/license-${encodeURIComponent(pkg.license || 'MIT')}-green)`
    ];

    let readme = badges.join(' ') + '\n\n';
    readme += result.markdown!;

    return { ok: true, readme };
  }
}
