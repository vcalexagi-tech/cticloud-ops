# Zenava CTI AI Skills Setup

Zenava CTI AI Skills is designed to be shareable. The package does not include any live tenant credentials.

For compatibility, the internal skill id and repository directory currently remain `cticloud-ops`.

## What the user must get from CTICloud

Ask the user to obtain these from the Tianrun Rongtong Zenava team, or from the CTICloud implementation side designated by that team:

- `baseUrl`
  Example: `https://api-1.cticloud.cn`
- `enterpriseId`
- `token`
- `ivrId` for predictive outbound tasks
- Optional `previewCno` for seat preview outcall

## Local config path

The local config file is:

`~/.openclaw/cticloud.json`

The install script will create a starter file if it does not exist.

## Default signing

This package uses:

`md5(enterpriseId + timestamp + token)`

That matches the CTICloud validation pattern used in the official docs for `validateType=2`.

## Official docs

- Task number import:
  [任务号码导入接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E9%A2%84%E6%B5%8B%E5%BC%8F%E5%A4%96%E5%91%BC/%E4%BB%BB%E5%8A%A1%E5%8F%B7%E7%A0%81%E5%AF%BC%E5%85%A5%E6%8E%A5%E5%8F%A3.html)
- Preview outcall:
  [座席外呼接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E5%BA%A7%E5%B8%ADAction/%E5%BA%A7%E5%B8%AD%E5%A4%96%E5%91%BC%E6%8E%A5%E5%8F%A3.html)
- Agent login:
  [座席上线接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E5%BA%A7%E5%B8%ADAction/%E5%BA%A7%E5%B8%AD%E4%B8%8A%E7%BA%BF%E6%8E%A5%E5%8F%A3.html)
- Agent logout:
  [座席下线接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E5%BA%A7%E5%B8%ADAction/%E5%BA%A7%E5%B8%AD%E4%B8%8B%E7%BA%BF%E6%8E%A5%E5%8F%A3.html)
- Agent pause:
  [座席置忙接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E5%BA%A7%E5%B8%ADAction/%E5%BA%A7%E5%B8%AD%E7%BD%AE%E5%BF%99%E6%8E%A5%E5%8F%A3.html)
- Agent unpause:
  [座席置闲接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E5%BA%A7%E5%B8%ADAction/%E5%BA%A7%E5%B8%AD%E7%BD%AE%E9%97%B2%E6%8E%A5%E5%8F%A3.html)
- Agent transfer:
  [座席转移接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E5%BA%A7%E5%B8%ADAction/%E5%BA%A7%E5%B8%AD%E8%BD%AC%E7%A7%BB%E6%8E%A5%E5%8F%A3.html)
- Predictive call records:
  [预测式外呼通话记录接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E9%80%9A%E8%AF%9D%E8%AE%B0%E5%BD%95/%E9%A2%84%E6%B5%8B%E5%BC%8F%E5%A4%96%E5%91%BC/%E9%A2%84%E6%B5%8B%E5%BC%8F%E5%A4%96%E5%91%BC%E9%80%9A%E8%AF%9D%E8%AE%B0%E5%BD%95%E6%8E%A5%E5%8F%A3.html)
- Recording URL:
  [获取通话录音地址接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E9%80%9A%E8%AF%9D%E8%AE%B0%E5%BD%95/%E8%8E%B7%E5%8F%96%E9%80%9A%E8%AF%9D%E5%BD%95%E9%9F%B3%E5%9C%B0%E5%9D%80%E6%8E%A5%E5%8F%A3.html)
- RASR transcript:
  [获取RASR信息接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E9%80%9A%E8%AF%9D%E8%AE%B0%E5%BD%95/%E8%8E%B7%E5%8F%96RASR%E4%BF%A1%E6%81%AF%E6%8E%A5%E5%8F%A3.html)
- Predictive daily report:
  [获取预测外呼日报表](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E6%95%B0%E6%8D%AE%E6%8A%A5%E8%A1%A8/%E8%8E%B7%E5%8F%96%E9%A2%84%E6%B5%8B%E5%A4%96%E5%91%BC%E6%97%A5%E6%8A%A5%E8%A1%A8.html)
- Task list:
  [获取任务列表接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E9%A2%84%E6%B5%8B%E5%BC%8F%E5%A4%96%E5%91%BC/%E8%8E%B7%E5%8F%96%E4%BB%BB%E5%8A%A1%E5%88%97%E8%A1%A8%E6%8E%A5%E5%8F%A3.html)
- Task detail:
  [获取任务信息接口](https://wiki.cticloud.cn/index.html?page=/html/wiki/API/%E9%A2%84%E6%B5%8B%E5%BC%8F%E5%A4%96%E5%91%BC/%E8%8E%B7%E5%8F%96%E4%BB%BB%E5%8A%A1%E4%BF%A1%E6%81%AF%E6%8E%A5%E5%8F%A3.html)

## Minimal user workflow

1. Copy this skill into their local skills directory.
2. Run `node scripts/install_openclaw_tool.mjs`.
3. Edit `~/.openclaw/cticloud.json`.
4. Run `node scripts/check_config.mjs`.
5. Start using commands such as:
   - `外呼任务 13800138000`
   - `总结 13800138000`
   - `今日外呼日报`

If the user does not yet have a working `baseUrl`, `enterpriseId`, `token`, or default IVR, tell them to contact the Tianrun Rongtong Zenava team first.
