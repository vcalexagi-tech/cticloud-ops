import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const OPENCLAW_HOME = process.env.OPENCLAW_HOME || path.join(os.homedir(), ".openclaw");
const CONFIG_PATH = path.join(OPENCLAW_HOME, "cticloud.json");
const MCPORTER_PATH = path.join(OPENCLAW_HOME, "workspace", "config", "mcporter.json");
const SERVER_PATH = path.join(OPENCLAW_HOME, "workspace", "tools", "cticloud-mcp", "server.mjs");

const PLACEHOLDER_PATTERNS = [
  "YOUR_ENTERPRISE_ID",
  "YOUR_CTICLOUD_TOKEN",
  "YOUR_IVR_ID",
  "YOUR_PREVIEW_CNO_OPTIONAL",
];

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf8"));
}

const result = {
  openclawHome: OPENCLAW_HOME,
  configPath: CONFIG_PATH,
  mcporterPath: MCPORTER_PATH,
  serverPath: SERVER_PATH,
  ready: false,
  issues: [],
};

if (!fs.existsSync(CONFIG_PATH)) {
  result.issues.push("Missing ~/.openclaw/cticloud.json");
} else {
  const config = readJson(CONFIG_PATH);
  const serialized = JSON.stringify(config);
  for (const placeholder of PLACEHOLDER_PATTERNS) {
    if (serialized.includes(placeholder)) {
      result.issues.push(`Config still contains placeholder: ${placeholder}`);
    }
  }
  if (!config.baseUrl) {
    result.issues.push('Missing "baseUrl"');
  }
  if (!config.enterpriseId) {
    result.issues.push('Missing "enterpriseId"');
  }
  if (!config.sign?.token) {
    result.issues.push('Missing "sign.token"');
  }
}

if (!fs.existsSync(SERVER_PATH)) {
  result.issues.push("Missing CTICloud MCP server file");
}

if (!fs.existsSync(MCPORTER_PATH)) {
  result.issues.push("Missing mcporter.json");
} else {
  const mcporter = readJson(MCPORTER_PATH);
  if (!mcporter?.mcpServers?.["cticloud-local-tool"]?.command) {
    result.issues.push("mcporter.json has no cticloud-local-tool entry");
  }
}

result.ready = result.issues.length === 0;

console.log(JSON.stringify(result, null, 2));
process.exit(result.ready ? 0 : 1);
