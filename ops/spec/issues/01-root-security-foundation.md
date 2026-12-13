# 01: 建立反锁死根安全底座（离线应急包 + Ente Auth 高危 2FA 隔离）

**What to build:** 在上线任何云端密码服务之前，先完成经 Cure53 独立审计的跨平台开源认证器 Ente Auth（支持端到端加密云同步或纯离线模式）部署与离线根凭证应急包建设，将 Cloudflare、GitHub、域名注册商、主邮箱、外部备份存储及金融账户的登录凭据与高危 2FA 从未来的主密码库中彻底剥离，从第一天起杜绝循环锁死风险。

**Blocked by:** None (can start immediately)

**Status:** ready-for-agent

- [ ] 在目标跨平台设备上安装并验证 Ente Auth（或启用纯离线模式），并将其恢复密钥单独备份在脱离任何密码库的离线介质中
- [ ] 将高危与根依赖账号（Cloudflare、GitHub、域名注册商、主邮箱、外部备份存储及金融账户）的 2FA 全部录入 Ente Auth，而非计划存入 NodeWarden
- [ ] 完成离线根凭证应急包（纸质密封或离线加密介质），收录上述所有根依赖平台的登录凭据与 2FA 一次性恢复码，并与日常密码库物理隔离存放
- [ ] 完成无密码库验证：在不打开任何密码管理器的前提下，仅凭离线根凭证应急包与 Ente Auth 成功独立登录 Cloudflare、GitHub 与域名注册商后台
