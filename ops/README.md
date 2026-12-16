# Cloudflare 自托管密码管理项目（NodeWarden 方案）

在零服务器运维成本下，基于 Cloudflare Workers + D1 + R2/KV 自部署 **NodeWarden**（`shuaiplus/nodewarden`），配套 **Ente Auth 高危 2FA 隔离**、**离线根凭证应急包** 与 **双轨异地灾备**。

## 核心文档导航

| 文档 | 用途 |
| :--- | :--- |
| [TODO.md](./TODO.md) | 后续待办清单（按优先级跟踪未完成的控制台加固、灾备与迁移收口项） |
| [USER_GUIDE.md](./USER_GUIDE.md) | 日常使用与运维操作手册（各端扩展/App 接入、分批导入、WAF 限流、B2 云备份与 `wrangler.my.toml` 安全重部署） |
| [cloudflare_password_manager_plan.md](./cloudflare_password_manager_plan.md) | 架构选型、部署进展、2FA 验证器对比、Backblaze B2/Koofr/Google Drive 备份指南与 iOS/Android/PWA 接入 |
| [spec.md](./spec/spec.md) | 工程规格说明书（含用户故事、架构契约与两条外部验收接缝） |
| [emergency-sheet-template.md](./emergency-sheet-template.md) | 离线根凭证应急包空白填写模板（打印手写或离线加密保存） |

### 垂直切片工单列表（按依赖顺序推进）

1. [01-root-security-foundation.md](./spec/issues/01-root-security-foundation.md) — 建立反锁死根安全底座（离线应急包 + Ente Auth 高危 2FA 隔离）
2. [02-nodewarden-mvp-deploy.md](./spec/issues/02-nodewarden-mvp-deploy.md) — 上线最小可用 NodeWarden 边缘实例并核验注册自动锁死
3. [03-dual-track-backup-dr.md](./spec/issues/03-dual-track-backup-dr.md) — 落地双轨异地灾备与冷启动恢复验证
4. [04-edge-waf-web-vault-exposure.md](./spec/issues/04-edge-waf-web-vault-exposure.md) — 加固边缘 WAF 与收敛 Web Vault / Send / PWA 暴露面
5. [05-multi-client-migration-ops.md](./spec/issues/05-multi-client-migration-ops.md) — 全端接入、分批迁移与日常开发/运维闭环验收

---

## 常用 PowerShell 工具命令

### 1. 生成高熵 `JWT_SECRET`（替代缺失的 `openssl`）

```powershell
node ops/scripts/verify-nodewarden.mjs --gen-secret
```

### 2. 接缝 1：线上边缘与安全验收（工单 02 & 04）

```powershell
# 工单 02：核验自定义域名、/api/config、/web-bootstrap、Web Vault 可见性与默认子域停用
node ops/scripts/verify-nodewarden.mjs --url https://vault.yourdomain.com --workers-dev https://your-worker.subdomain.workers.dev --expect-hide-web 0

# 工单 04：额外对 /identity/connect/token 探测 WAF 限流（如启用隐藏网页端则改 --expect-hide-web 1）
node ops/scripts/verify-nodewarden.mjs --url https://vault.yourdomain.com --expect-hide-web 0 --test-rate-limit
```

### 3. 接缝 2：本地加密导出与 NodeWarden 备份核验（工单 03 & 05）

```powershell
# 校验官方 Bitwarden 客户端导出的加密 JSON（明文导出会直接报错拦截）
node ops/scripts/check-backup.mjs --bitwarden-export .\exports\bitwarden_encrypted.json

# 校验 NodeWarden 云备份目录（支持 ZIP 归档或解压后的 manifest.json + db.json）
node ops/scripts/check-backup.mjs --nodewarden-backup-dir .\backups\nodewarden
```

### 4. 可选：CLI 方式辅助部署（方案 B）

> 若仓库根目录存在本地私有配置 `wrangler.my.toml`（已加入 `.gitignore`），`--mode r2` 会自动改用 `npx --no-install wrangler deploy -c wrangler.my.toml` 部署，避免误用默认 `wrangler.toml` 重新开启 `*.workers.dev`。

```powershell
# 预检本机工具并打印将执行的命令（不改动任何文件）
node ops/scripts/deploy-cli.mjs --dry-run --mode r2
node ops/scripts/deploy-cli.mjs --dry-run --mode kv

# 先完成 npx wrangler login 授权后正式执行部署
node ops/scripts/deploy-cli.mjs --mode r2
```

### 5. 运行本地自动化测试（无外网依赖）

```powershell
node --test ops/scripts/verify-nodewarden.test.mjs ops/scripts/check-backup.test.mjs ops/scripts/deploy-cli.test.mjs
```
