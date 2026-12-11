import { CommandExecutor } from "./src/platform/services/workspace/command_executor.js";

const executor = new CommandExecutor();
const workspacePath = "./agent-society-data/workspaces/test-nonexistent";

console.log("Testing run_command with non-existent workspace...");
const result = await executor.execute(workspacePath, "pwd", { timeoutMs: 5000 });
console.log("Result:", JSON.stringify(result, null, 2));
