// Type declarations for tool_executor_new.ts
// This file provides type safety while allowing the original JavaScript-style code

export interface ToolExecutorOptions {
  logger?: any;
  runtime: any;
}

export class ToolExecutor {
  constructor(options: ToolExecutorOptions);
  
  getToolDefinitions(): any[];
  registerTool(name: string, handler: Function): void;
  executeTool(ctx: any, toolName: string, args: any): Promise<any>;
}
