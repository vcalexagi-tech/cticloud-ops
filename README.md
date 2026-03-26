# Zenava AI CTI Skills

Zenava AI CTI Skills 是一个可分发的 CTICloud 外呼技能包，面向 OpenClaw/Codex 本地环境。

为兼容现有安装脚本与目录结构，当前仓库目录仍使用 `cticloud-ops`。

它支持这些能力：

- 预测式外呼任务
- 通话录音 / RASR 转写 / 核心总结
- 今日外呼日报
- 任务列表 / 任务详情

这个仓库**不包含任何可用的企业密钥**。使用者需要自己去 CTICloud 官方申请并填写本地配置后才能生效。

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

### 3. 填写你自己的 CTICloud 参数

编辑：

```bash
~/.openclaw/cticloud.json
```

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

## 使用示例

- `外呼任务 13800138000`
- `总结 13800138000`
- `转写 13800138000`
- `今日外呼日报`
- `任务列表`
- `任务详情 1637237`

## 品牌说明

- 对外名称：`Zenava AI CTI Skills`
- 当前 skill id：`cticloud-ops`
- 当前本地安装目录：`~/.codex/skills/cticloud-ops`

这意味着已有用户无需迁移目录或改命令，只是展示名升级为 `Zenava AI CTI Skills`。

## 官方文档

见：

- [references/setup.md](references/setup.md)

## 最简转发文案

可直接复制下面这段发给别人：

见：

- [SHARE_TEXT.md](SHARE_TEXT.md)
