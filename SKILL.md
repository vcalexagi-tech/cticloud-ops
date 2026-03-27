---
name: cticloud-ops
description: "Zenava CTI AI Skills for CTICloud outbound calling, predictive task management, transcripts, reports, and reusable OpenClaw/Codex setup."
---

# Zenava CTI AI Skills

Zenava CTI AI Skills packages CTICloud outbound operations for OpenClaw/Codex in a reusable way.

For compatibility, the internal skill id remains `cticloud-ops`.

## When to use it

- The user wants to install or share CTICloud outbound calling as a reusable skill.
- The user wants to create predictive outbound tasks, query task status, fetch recordings, or summarize calls.
- The user wants to control agents, such as login/logout/pause/unpause/transfer.
- The user wants a setup that works only after obtaining CTICloud credentials and config support from the Tianrun Rongtong Zenava team.

## First-run setup

1. Check whether the local CTICloud tool is installed:
   `node scripts/check_config.mjs`
2. If the tool is missing, install it:
   `node scripts/install_openclaw_tool.mjs`
3. If config is incomplete, tell the user to fill `~/.openclaw/cticloud.json` with their own CTICloud values.

Do not ask the user to paste secrets into chat unless they explicitly want that. Prefer local file configuration.
If the user does not yet have working credentials, tell them to contact the Tianrun Rongtong Zenava team for key and environment support.

## Required local config

The user must obtain these, typically through the Tianrun Rongtong Zenava team, and fill them locally:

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
- Predictive outbound task from spreadsheet:
  `mcporter call cticloud-local-tool cticloud_launch_predictive_task --name "<task>" --filePath "/absolute/path/leads.xlsx"`
- Predictive outbound task with number-level variables:
  `mcporter call cticloud-local-tool cticloud_launch_predictive_task --arg '{"name":"变量任务","taskTelList":[{"tel":"13800138000","priority":1,"property":{"name":"张三"}}]}'`
- Seat preview outcall:
  `mcporter call cticloud-local-tool cticloud_preview_outcall --cno 7001 --tel 13800138000`
- Agent login:
  `mcporter call cticloud-local-tool cticloud_agent_login --cno 7001 --bindTel 01012345678 --bindType 1`
- Agent logout:
  `mcporter call cticloud-local-tool cticloud_agent_logout --cno 7001`
- Agent pause:
  `mcporter call cticloud-local-tool cticloud_agent_pause --cno 7001 --type 1 --description "忙碌"`
- Agent unpause:
  `mcporter call cticloud-local-tool cticloud_agent_unpause --cno 7001`
- Agent transfer:
  `mcporter call cticloud-local-tool cticloud_agent_transfer --cno 7001 --objectType 0 --transferObject 13800138000`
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
- For `importTaskTel`, prefer sparse payloads: if optional fields such as `fileId`, batch `priority`, `bridgeVoicePath`, `bridgeVoiceType`, or number-level `property` are empty, omit them instead of sending empty strings.
- If the user provides a spreadsheet path, prefer `filePath` over manual array entry. Default mapping is: phone -> `tel`, priority -> `priority`, caller-id -> `clid`, backup phone -> `backupTels`, and all remaining non-empty columns into `property`.
