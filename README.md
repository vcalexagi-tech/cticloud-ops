# Zenava CTI AI Skills

Zenava CTI AI Skills 是一个面向 OpenClaw/Codex 的可分发 CTICloud 外呼技能包，帮助团队快速把预测式外呼、座席控制、通话转写、日报查询和号码变量导入能力接入本地 AI Agent。

它的核心定位是：

- 精准触达，支持海量线索导入
- 拟人外呼，真人级 AI 智能体语音沟通

它适合这类场景：

- 需要让 bot 直接发起预测式外呼任务
- 需要按号码级传入业务变量，并支持 Excel/CSV 名单导入
- 需要查询录音、RASR 转写、通话总结和外呼日报
- 需要把座席上线、下线、置忙、置闲、转移等能力封装成可复用技能

为兼容现有安装脚本与目录结构，当前仓库目录仍使用 `cticloud-ops`。

它支持这些能力：

- 预测式外呼任务
- 座席外呼 / 座席上线 / 下线 / 置忙 / 置闲 / 转移
- 通话录音 / RASR 转写 / 核心总结
- 今日外呼日报
- 任务列表 / 任务详情

这个仓库**不包含任何可用的企业密钥**。使用者需要联系**天润融通 Zenava 团队**获取对应的 key、企业参数和配置支持，再填写本地配置后才能生效。

## 快速安装

### 1. 克隆仓库

```bash
git clone <your-repo-url>
cd cticloud-ops
```

### 2. 安装到本地技能目录

```bash
npm run install:local-skill
```

这一步会做两件事：

- 把 skill 安装到 `~/.codex/skills/cticloud-ops`
- 把 CTICloud MCP tool 注册到 `~/.openclaw`

### 3. 获取并填写 CTICloud 参数

编辑：

```bash
~/.openclaw/cticloud.json
```

建议先联系**天润融通 Zenava 团队**获取以下信息，再写入本地配置。

至少填这些：

- `baseUrl`
- `enterpriseId`
- `sign.token`
- `defaults.ivrId`

模板见：

- [assets/cticloud.example.json](assets/cticloud.example.json)

### 4. 检查配置

```bash
npm run check:config
```

当输出里出现：

```json
"ready": true
```

说明已经可用。

如果没有可用的 key、企业编号或默认 IVR，请先联系**天润融通 Zenava 团队**。

## 使用示例

- `外呼任务 13800138000`
- `外呼任务 /绝对路径/名单.xlsx`
- `座席外呼 13800138000`
- `座席上线 7001`
- `座席下线 7001`
- `座席置忙 7001`
- `座席置闲 7001`
- `总结 13800138000`
- `转写 13800138000`
- `今日外呼日报`
- `任务列表`
- `任务详情 1637237`

导号时，除了纯号码数组，也支持传 CTICloud `taskTelList` 结构；如果号码项里带了 `priority`、`property`、`backupTels`、`clid`、`clidGroup`，会按号码级字段透传；如果没带这些字段，则不会默认补传。

同一页官方文档里的批次级可选字段也已支持按需透传：

- `fileId`
- `priority`
- `bridgeVoicePath`
- `bridgeVoiceType`

这些字段同样遵循：

- 有值就传
- 没值就不传

如果传的是 Excel/CSV 文件路径，默认映射规则是：

- 电话号码列 -> `tel`
- 优先级列 -> `priority`
- 外显号码列 -> `clid`
- 备份号码列 -> `backupTels`
- 其余非空列 -> 自动进入 `property`

支持 `csv`、`xlsx`，以及内容实际为 `xlsx` 的 `.xls` 文件；如果是真正的老式二进制 `.xls`，请先另存为 `xlsx` 或 `csv`。

## 品牌说明

- 对外名称：`Zenava CTI AI Skills`
- 当前 skill id：`cticloud-ops`
- 当前本地安装目录：`~/.codex/skills/cticloud-ops`

这意味着已有用户无需迁移目录或改命令，只是展示名升级为 `Zenava CTI AI Skills`。

如果你要同步更新 GitHub 仓库 About，可直接参考：

- [ABOUT_TEXT.md](ABOUT_TEXT.md)

如果你要做 GitHub 仓库封面、社媒分享图或演示页首屏，建议直接使用这两组视觉方向：

- 精准触达，支持海量线索导入
  配图建议：系统快速筛选数据的动效，或带扫描感的雷达图
- 拟人外呼，真人级 AI 智能体语音沟通
  配图建议：声波纹 + 高效率闪电图标，突出系统快、效率高

## 官方文档

见：

- [references/setup.md](references/setup.md)

## 最简转发文案

可直接复制下面这段发给别人：

见：

- [SHARE_TEXT.md](SHARE_TEXT.md)
