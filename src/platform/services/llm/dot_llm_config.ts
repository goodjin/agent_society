// @ts-nocheck
import os from "node:os";
import path from "node:path";

/**
 * Return the directory used for external LLM service config files.
 */
export function getDotLlmDir() {
  return path.join(os.homedir(), ".llm");
}
