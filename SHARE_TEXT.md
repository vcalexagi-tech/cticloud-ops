# Share Text

把下面这段直接发给别人就行：

```text
这是一个 Zenava CTI AI Skills 包，支持：
1. 外呼任务
2. 通话总结/转写
3. 今日外呼日报
4. 任务列表/任务详情
5. 座席外呼 / 座席上线 / 下线 / 置忙 / 置闲 / 转移

定位：
- 精准触达，支持海量线索导入
- 拟人外呼，真人级 AI 智能体语音沟通

安装：
git clone <your-repo-url>
cd cticloud-ops
npm run install:local-skill

说明：
- 展示名称是 Zenava CTI AI Skills
- 本地目录和命令暂时仍叫 cticloud-ops，方便兼容
- 本仓库不附带可直接使用的企业 key
- 需要联系天润融通 Zenava 团队获取 key、enterpriseId、默认 IVR 及相关配置支持

拿到参数后，填写到：
~/.openclaw/cticloud.json

至少要填：
- baseUrl
- enterpriseId
- sign.token
- defaults.ivrId

检查是否配置完成：
npm run check:config

当返回 ready=true 后，就可以直接用：
- 外呼任务 13800138000
- 外呼任务 /绝对路径/名单.xlsx
- 总结 13800138000
- 转写 13800138000
- 今日外呼日报
- 任务列表
- 任务详情 1637237
```
