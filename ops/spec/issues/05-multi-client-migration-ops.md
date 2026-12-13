# 05: 全端接入、分批迁移与日常开发/运维闭环验收

**What to build:** 完成 Windows、macOS（优先官方浏览器扩展；仅在未启用网页隐藏时可选用 PWA）、Linux、iOS、Android 与主流浏览器的全端接入与跨设备实时同步；分批迁入存量账号、云服务器/API Key/数据库密码/SSH 私钥及金融证件条目以避开 Workers Free 10ms CPU 与 D1 约 2 MB 单行限制；明确高频变动项目环境变量采用 `SOPS + age` 随 Git 管理并在库中仅存 `age` 私钥；验证断网离线缓存解密、导出迁后首份标准加密 JSON 兜底，并固化审慎升级检查习惯。

**Blocked by:** 04: 加固边缘 WAF 与收敛 Web Vault / Send / PWA 暴露面

**Status:** ready-for-agent

- [ ] 存量密码条目、开发凭证（云账号、API Key、数据库密码、SSH 私钥）与金融/证件备忘已完成分批导入，全程未触发 Workers Free `Error 1102` CPU 超时或 D1 单行容量失败
- [ ] 所有活跃目标设备（Windows/Linux/macOS 浏览器扩展与客户端、iOS/Android App；macOS 仅在网页端未隐藏时启用 PWA）已完成连接，实时同步、网页自动填充、日常 TOTP 生成与附件下载均正常
- [ ] 断网离线韧性验收通过：断开已同步客户端的网络连接后，仍可本地解锁并明文解密查看已缓存的密码条目
- [ ] 高频变更的项目级环境变量配置保持通过 `SOPS + age` 加密随 Git 管理（库内仅保管唯一 `age` 私钥），且金融与根平台账号的 2FA 仍严格保留在 Ente Auth 中未回流混放
- [ ] 已导出迁后首份标准加密 JSON（或带密码 ZIP）保存至离线加密介质，外部自动备份已捕获迁移后最新状态，且已建立“同步 GitHub Fork 前先审阅上游 Release Notes 与近期 Commits 并确认云备份成功”的固定升级检查流程
