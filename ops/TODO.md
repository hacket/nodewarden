# NodeWarden 后续待办清单

> 所有实际线上域名统一以 `https://vault.yourdomain.com` 占位，请勿在本文件填入个人邮箱、账号 ID、真实密钥或实际线上域名。操作细则见 [USER_GUIDE.md](./USER_GUIDE.md)。

---

## P0：反锁死根安全底座与管理员 2FA（[工单 01](./spec/issues/01-root-security-foundation.md) / [工单 02](./spec/issues/02-nodewarden-mvp-deploy.md)）

- [ ] **Ente Auth 物理隔离高危 2FA**：安装并备份 Ente Auth 24 词恢复密钥；将 **Cloudflare、GitHub、域名注册商、主恢复邮箱、外部备份存储及金融账户** 的 2FA 全部录入 Ente Auth（不与 NodeWarden 混放）。
- [ ] **填写离线根凭证应急包**：参照 [emergency-sheet-template.md](./emergency-sheet-template.md) 纸质抄写或离线加密保存根平台凭据、管理员主密码提示与各平台 2FA 一次性恢复码，**切勿提交进 Git**。
- [ ] **开启管理员 Login 2FA**：登录 `https://vault.yourdomain.com` Web Vault 开启 Passkey / YubiKey / TOTP，并将一次性恢复码补录入离线应急包。
- [ ] **首个官方客户端接入与 R2 附件实测**：使用官方 Bitwarden 客户端以 Self-hosted 模式连接 `https://vault.yourdomain.com` 完成 2FA 登录，新建测试条目并上传/下载测试附件，验证 D1 与 R2 读写正常。
- [ ] **无密码库冷启动演练**：在不打开任何 NodeWarden 客户端或网页端的前提下，仅凭离线应急包与 Ente Auth 独立登录 Cloudflare、GitHub 与域名注册商后台。

---

## P1：双轨异地灾备（[工单 03](./spec/issues/03-dual-track-backup-dr.md)）

- [ ] **配置云备份中心外部存储**：推荐接入免绑卡 10 GB 的 **Backblaze B2**（建立 `Private` 桶并创建仅限单桶 `Read and Write` 的受限 Application Key；或选用坚果云 / Koofr 专用应用密码，参见 [USER_GUIDE.md 第 5 节](./USER_GUIDE.md#5-云备份中心外部存储配置工单-03)）。
- [ ] **验证自动与手动增量备份**：开启定时备份并手动触发一次，确认外部桶/目录已写入 `.zip`（`db.json` + `manifest.json`）与 `attachments/` 索引；将受限子 Key 记入离线应急包并核实其越权访问其他桶被拒绝。
- [ ] **导出通用加密 JSON 兜底**：从官方 Bitwarden 客户端导出标准加密 JSON（推荐带密码加密）存至离线加密盘，并运行本地校验脚本拦截明文风险：
  ```powershell
  node ops/scripts/check-backup.mjs --bitwarden-export .\exports\bitwarden_encrypted.json
  ```

---

## P1：Cloudflare WAF 登录限流与旧子域收尾（[工单 04](./spec/issues/04-edge-waf-web-vault-exposure.md)）

- [x] **配置 `/identity/connect/token` 速率限制规则**：在 Cloudflare 控制台对应域名下 **安全性 → 安全规则 / WAF → 速率限制规则**，将 Free 套餐唯一的 1 条规则配给 `URI Path == /identity/connect/token`（如 IP 维度 10s 超 5 次触发 `Block`，参见 [USER_GUIDE.md 第 4 节](./USER_GUIDE.md#4-cloudflare-控制台配置-waf-登录限流工单-04)）。
- [x] **核对入口边界策略**：确认未对密码库域名开启 Cloudflare Access 登录墙；若启用了地域控制规则，确保日常代理/VPN 出口地区在放行名单内；确认保留网页端（`HIDE_WEB_VAULT` 未设为 `1`）符合 Send/PWA 需求。
- [x] **实测 WAF 限流生效**：规则生效后运行边缘验收脚本或并发突发探测验证返回 `HTTP 429/403`：
  ```powershell
  node ops/scripts/verify-nodewarden.mjs --url https://vault.yourdomain.com --expect-hide-web 0 --test-rate-limit
  ```
- [ ] **旧临时域名残留核查**：去 Cloudflare 控制台该域名的 **DNS 记录** 与 **SSL/TLS → 边缘证书** 确认此前临时绑定的子域无多余残留记录或高级证书。

---

## P2：全端接入与旧库分批迁移（[工单 05](./spec/issues/05-multi-client-migration-ops.md)）

- [ ] **全平台客户端与自动填充接入**：
  - 桌面端（Windows / Linux / macOS）：安装官方浏览器扩展接入 `https://vault.yourdomain.com`，关闭浏览器自带密码保存提示避免双弹窗冲突；未隐藏网页端时按需安装 Web Vault PWA。
  - 移动端（iOS / Android）：安装官方 Bitwarden App 并开启系统自动填充服务（国产 Android 系统加入后台防清理白名单）。
- [ ] **旧密码库分批导入与明文清理**：按每批 ≤100–200 条拆分导入以避开 Workers Free 10ms CPU 限制（`Error 1102`），确认无误后彻底删除本地导出的明文 CSV/JSON。
- [ ] **验证开发凭证边界与离线可读**：项目级高频 `.env` 继续由 `SOPS + age` 随 Git 管理（库内仅存 `age` 私钥）；断开已同步客户端网络后确认仍能本地解锁查看缓存条目。
- [ ] **导出迁后首份加密 JSON 并确认云备份已同步最新状态**。

---

## 仓库收尾（可选）

- [ ] **提交并推送本轮 `ops/` 更新**：审阅 `git diff` 后将新增的 [USER_GUIDE.md](./USER_GUIDE.md)、[TODO.md](./TODO.md)、工单进度更新及 `deploy-cli.mjs` 改进提交推送到个人 Fork。
- [ ] **安全重部署提醒**：今后本地重新部署或同步上游更新后部署，始终通过 `wrangler.my.toml` 执行（`node ops/scripts/deploy-cli.mjs --mode r2` 或 `npx --no-install wrangler deploy -c wrangler.my.toml`），避免直接跑 `npm run deploy` 重新打开 `*.workers.dev`。

---

## 已完成里程碑

- [x] R2 模式部署（Worker + D1 + R2 + Durable Objects + `JWT_SECRET` Runtime Secret）。
- [x] 首管理员抢注完成，`/web-bootstrap` 自动注册邀请码锁死生效（`registrationInviteRequired=true`、`jwtUnsafeReason=null`）。
- [x] 绑定自定义域名并停用默认 `*.workers.dev` 子域，`verify-nodewarden.mjs` 实测 `5/5` 项通过。
- [x] 本地私有配置 `wrangler.my.toml`（已 gitignore）与 [deploy-cli.mjs](./scripts/deploy-cli.mjs) 自动识别落盘，全部 `22/22` 本地自动化测试通过。
- [x] Cloudflare WAF 登录接口（`/identity/connect/token`）速率限制已生效，实测突发探测触发 `HTTP 429` 拦截。
