# 03: 落地双轨异地灾备与冷启动恢复验证

**What to build:** 在保持 Web Vault 网页端可访问的前提下进入 NodeWarden 云备份中心，使用最小权限凭据（专用应用密码或单桶受限子 Key）对接非 Cloudflare 平台的 WebDAV 或 S3 兼容存储并验证自动定时与手动增量备份；同时通过官方 Bitwarden 客户端导出独立于 NodeWarden 的标准加密 JSON/ZIP，并执行一次不打开任何密码库实例的冷启动反锁死恢复演练。

**Blocked by:** 02: 上线最小可用 NodeWarden 边缘实例并锁死公开注册

**Status:** ready-for-agent

- [ ] 外部 WebDAV 或 S3 备份凭据已严格收敛至最小权限（应用密码或单桶读写子 Key，实测越权访问同账号其他存储桶或目录被拒绝），且凭据已收录进离线根凭证应急包
- [ ] 在云备份中心开启定时增量备份并手动触发一次成功完成，在外部目标存储中可直接观测到最新写入的加密快照产物（`db.json`、`manifest.json` 及附件对象）
- [ ] 使用官方 Bitwarden 客户端导出标准加密 JSON（或带密码 ZIP）并存至离线加密介质，确认格式可脱离当前 NodeWarden 实例独立识别或恢复，满足未来随时迁往官方 Bitwarden 或自建 Vaultwarden 的要求
- [ ] 冷启动反锁死演练通过：在完全不打开任何 NodeWarden 客户端或网页端的情况下，仅凭离线根凭证应急包与 Ente Auth 成功登录 Cloudflare、GitHub、域名注册商与外部备份存储后台
