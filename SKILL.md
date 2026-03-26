---
name: cticloud-ops
description: "Zenava AI CTI Skills for CTICloud outbound calling, predictive task management, transcripts, reports, and reusable OpenClaw/Codex setup."
---

# Zenava AI CTI Skills

Zenava AI CTI Skills packages CTICloud outbound operations for OpenClaw/Codex in a reusable way.

For compatibility, the internal skill id remains `cticloud-ops`.

## When to use it

- The user wants to install or share CTICloud outbound calling as a reusable skill.
- The user wants to create predictive outbound tasks, query task status, fetch recordings, or summarize calls.
- The user wants a setup that works only after filling their own CTICloud credentials from the official platform.

## First-run setup

1. Check whether the local CTICloud tool is installed:
   `node scripts/check_config.mjs`
2. If the tool is missing, install it:
   `node scripts/install_openclaw_tool.mjs`
3. If config is incomplete, tell the user to fill `~/.openclaw/cticloud.json` with their own CTICloud values.

Do not ask the user to paste secrets into chat unless they explicitly want that. Prefer local file configuration.

## Required local config

The user must obtain these from CTICloud and fill them locally:

- `baseUrl`
- `enterpriseId`
- `sign.token`
- Usually `defaults.ivrId`
- Optional `defaults.previewCno`

If config still contains placeholders like `YOUR_ENTERPRISE_ID`, stop and explain what must be filled.

For field details and official docs, read [references/setup.md](references/setup.md).

## Command mapping

Use `mcporter call cticloud-local-tool ...` for actual execution.

- Predictive outbound task:
  `mcporter call cticloud-local-tool cticloud_launch_predictive_task --name "<task>" --phones '["13800138000"]'`
- Latest call summary:
  `mcporter call cticloud-local-tool cticloud_summarize_predictive_call --phone 13800138000`
- Daily report:
  `mcporter call cticloud-local-tool cticloud_predictive_daily_report`
- Task list:
  `mcporter call cticloud-local-tool cticloud_list_tasks`
- Task detail:
  `mcporter call cticloud-local-tool cticloud_get_task_info --taskId 1637237`

## Response style

- For calling actions, clearly say this triggers a real CTICloud action.
- For summaries and reports, return the important numbers first, then short context.
- If official report data is empty but raw call records exist, state that the result is a fallback realtime summary.

## Failure handling

- If `mcporter` is unavailable, tell the user to install OpenClaw/`mcporter` first.
- If `cticloud-local-tool` is not registered, run `node scripts/install_openclaw_tool.mjs`.
- If CTICloud returns auth/sign errors, tell the user to re-check `enterpriseId`, `token`, and timestamp-based signing config.
- If manual ASR is disabled in the tenant, explain that predictive-call RASR may still work, but manual `asr/create` will not.
