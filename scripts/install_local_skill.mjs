import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const scriptPath = fileURLToPath(import.meta.url);
const skillDir = path.resolve(path.dirname(scriptPath), "..");
const codexSkillsDir = process.env.CODEX_SKILLS_DIR || path.join(os.homedir(), ".codex", "skills");
const targetDir = path.join(codexSkillsDir, "cticloud-ops");

function copyDir(source, target) {
  fs.mkdirSync(target, { recursive: true });
  for (const entry of fs.readdirSync(source, { withFileTypes: true })) {
    if (entry.name === ".git" || entry.name === "node_modules") {
      continue;
    }
    const from = path.join(source, entry.name);
    const to = path.join(target, entry.name);
    if (entry.isDirectory()) {
      copyDir(from, to);
    } else {
      fs.copyFileSync(from, to);
    }
  }
}

fs.mkdirSync(codexSkillsDir, { recursive: true });
copyDir(skillDir, targetDir);

const installToolScript = path.join(targetDir, "scripts", "install_openclaw_tool.mjs");
const child = spawnSync(process.execPath, [installToolScript], {
  stdio: "inherit",
  env: process.env,
});

if (child.status !== 0) {
  process.exit(child.status ?? 1);
}

console.log(
  JSON.stringify(
    {
      installedSkillDir: targetDir,
      nextSteps: [
        "Edit ~/.openclaw/cticloud.json with your own CTICloud credentials.",
        "Run npm run check:config or node scripts/check_config.mjs.",
      ],
    },
    null,
    2,
  ),
);
