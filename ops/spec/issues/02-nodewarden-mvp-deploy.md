# 02: 上线最小可用 NodeWarden 边缘实例并锁死公开注册

**What to build:** Fork（Fork 时修改仓库名与简介以避免 Cloudflare 识别异常）并在 Cloudflare Workers & Pages 上可视化部署 `shuaiplus/nodewarden`（按需选用需绑卡的 10 GB R2 模式或免绑卡的 1 GB KV 模式，并在自动绑定缺失时支持手动预建 D1/R2/KV 资源绑定回退），在 Runtime variables and secrets 中配置上线后保持固定的高强度 `JWT_SECRET` Secret、绑定自定义域名并停用默认 Workers 子域、抢先完成管理员账号与 Login 2FA 注册并记录至离线应急包，依靠系统内置“首用户即管理员 + 后续强制邀请码”机制自动锁死公开注册，并通过只读端点与官方 Bitwarden 客户端完成端到端登录及测试存取验证。

**Blocked by:** 01: 建立反锁死根安全底座（离线应急包 + Ente Auth 高危 2FA 隔离）

**Status:** ready-for-agent

- [ ] 自定义域名（如 `https://vault.yourdomain.com`）HTTPS 访问正常，同时默认分配的 Workers 子域已停用且不可访问
- [x] 生产环境 `JWT_SECRET` 已配置在 Cloudflare Worker 的 Runtime variables and secrets（非 Build variables，类型为 Secret，不少于 32 位高熵随机字符），并确认后续保持固定不随意轮换
- [ ] 个人管理员账号已完成首个注册并强制启用 Login 2FA（Passkey / YubiKey / TOTP），其主密码提示与一次性恢复码已抄录至离线根凭证应急包
- [x] `/web-bootstrap` 返回 `jwtUnsafeReason` 为 `null` 且 `registrationInviteRequired` 为 `true`，且无有效邀请码向注册端点提交同源请求时被服务器拒绝
- [ ] 至少一个官方 Bitwarden 客户端以 Self-hosted 模式连接自定义域名并通过 2FA 登录，成功完成测试条目的新增、读取、删除以及所选 R2 或 KV 模式下的测试附件存取
