import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const args = new Set(process.argv.slice(2));
const force = args.has("--force");
const scriptPath = fileURLToPath(import.meta.url);
const skillDir = path.resolve(path.dirname(scriptPath), "..");
const openclawHome = process.env.OPENCLAW_HOME || path.join(os.homedir(), ".openclaw");

const sourceServer = path.join(skillDir, "assets", "server.mjs");
const sourceParser = path.join(skillDir, "assets", "parse_cticloud_task_file.py");
const sourceExampleConfig = path.join(skillDir, "assets", "cticloud.example.json");

const targetServerDir = path.join(openclawHome, "workspace", "tools", "cticloud-mcp");
const targetServer = path.join(targetServerDir, "server.mjs");
const targetParser = path.join(targetServerDir, "parse_cticloud_task_file.py");
const targetMcporterDir = path.join(openclawHome, "workspace", "config");
const targetMcporter = path.join(targetMcporterDir, "mcporter.json");
const targetConfig = path.join(openclawHome, "cticloud.json");
const targetExampleConfig = path.join(openclawHome, "cticloud.example.json");

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true });
}

function copyIfNeeded(from, to, { overwrite = false } = {}) {
  if (!overwrite && fs.existsSync(to)) {
    return false;
  }
  fs.copyFileSync(from, to);
  return true;
}

ensureDir(targetServerDir);
ensureDir(targetMcporterDir);

const serverCopied = copyIfNeeded(sourceServer, targetServer, { overwrite: force });
copyIfNeeded(sourceParser, targetParser, { overwrite: true });
copyIfNeeded(sourceExampleConfig, targetExampleConfig, { overwrite: true });

if (!fs.existsSync(targetConfig)) {
  fs.copyFileSync(sourceExampleConfig, targetConfig);
}

let mcporter = { mcpServers: {}, imports: [] };
if (fs.existsSync(targetMcporter)) {
  mcporter = JSON.parse(fs.readFileSync(targetMcporter, "utf8"));
}
mcporter.mcpServers = mcporter.mcpServers || {};
mcporter.imports = mcporter.imports || [];
mcporter.mcpServers["cticloud-local-tool"] = {
  command: `/usr/bin/env node ${targetServer}`,
};
fs.writeFileSync(targetMcporter, `${JSON.stringify(mcporter, null, 2)}\n`);

const summary = {
  openclawHome,
  serverCopied,
  targetServer,
  targetParser,
  targetMcporter,
  targetConfig,
  nextSteps: [
    `Edit ${targetConfig} and replace all YOUR_* placeholders with your own CTICloud values.`,
    `Run: node ${path.join(skillDir, "scripts", "check_config.mjs")}`,
    "Restart OpenClaw gateway if it is already running.",
  ],
};

console.log(JSON.stringify(summary, null, 2));
