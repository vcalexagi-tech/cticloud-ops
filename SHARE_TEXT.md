# Share Text

把下面这段直接发给别人就行：

```text
这是一个 CTICloud 外呼 skill，支持：
1. 外呼任务
2. 通话总结/转写
3. 今日外呼日报
4. 任务列表/任务详情

安装：
git clone <your-repo-url>
cd cticloud-ops
npm run install:local-skill

然后去 CTICloud 官方申请你自己的 API 参数，填写到：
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
- 总结 13800138000
- 转写 13800138000
- 今日外呼日报
- 任务列表
- 任务详情 1637237
```
