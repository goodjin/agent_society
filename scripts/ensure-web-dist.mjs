#!/usr/bin/env node
import fs from "node:fs";
import { execSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const indexHtml = path.join(root, "web", "modern", "dist", "index.html");

if (!fs.existsSync(indexHtml)) {
  console.log("[agent-society] web/modern/dist 不存在，正在构建前端（npm run build:web）…");
  execSync("npm run build:web", { cwd: root, stdio: "inherit" });
}
