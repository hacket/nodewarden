# NodeWarden 日常使用与运维操作手册

> 本文档面向已完成 Cloudflare Workers 部署与自定义域名绑定的日常使用阶段。所有示例域名均以 `https://vault.yourdomain.com` 占位，请替换为你的实际自定义域名；**切勿将个人邮箱、账号 ID、真实秘钥或加密导出文件提交至 Git**。

---

## 1. 各端接入与自动填充（Self-hosted）

### 1.1 桌面浏览器扩展（主力日常填充）

1. 在 Chrome / Edge / Firefox / Safari 扩展商店安装官方 **Bitwarden Password Manager**。
2. 打开扩展登录页，点击右上角或底部 **正在访问（Accessing）** 下拉菜单，选择 **自托管（Self-hosted）**。
3. 在 **服务器 URL** 填入 `https://vault.yourdomain.com` 并保存，输入主邮箱、主密码与 Login 2FA 登录。
4. **开启快捷填充与防弹窗冲突**：
   - 在扩展 **设置 → 自动填充** 中勾选所需自动填充选项，记住快捷键 `Ctrl + Shift + L`（macOS 为 `Cmd + Shift + L`），连续按可轮换同一网站的多组账号。
   - **关闭浏览器自带密码保存与自动填充**（如 Chrome `设置 → 自动填充和密码 → 密码管理器`，关闭“提示保存密码”和“自动登录”），避免双弹窗互相遮挡。

### 1.2 桌面端与移动端 App

| 平台 | 推荐客户端 | 接入与关键设置 |
| :--- | :--- | :--- |
| **Windows / Linux** | 官方 Bitwarden 桌面端 + 浏览器扩展 | 登录时选择 **Self-hosted** → `https://vault.yourdomain.com`；建议开启生物识别 / PIN 锁屏。 |
| **macOS** | **官方浏览器扩展 + Web Vault PWA** | macOS 原生桌面端上游标注尚未完全验证；日常填充用浏览器扩展，管理后台用 Safari `文件 → 添加到程序坞` 或 Chrome/Edge 地址栏安装 PWA（需未设置 `HIDE_WEB_VAULT=1`）。 |
| **iOS / iPadOS** | 官方 **Bitwarden** App | 切换 **Self-hosted** 登录后，到系统 **设置 → 通用 → 自动填充与密码**（旧版在 **密码 → 密码选项**）开启 **Bitwarden**（可关闭系统“密码”勾选避免重复提示）。 |
| **Android** | 官方 **Bitwarden** App | 切换 **Self-hosted** 登录后，到系统 **设置 → 密码与账号 → 自动填充服务** 选择 **Bitwarden**；国产定制系统建议将其加入后台自启/防清理白名单。 |

### 1.3 NodeWarden PWA（管理后台专用）

NodeWarden 专属功能（**云备份中心、邀请码管理、审计日志、管理员控制台**）仅在 Web Vault 提供，官方客户端不包含这些界面：

- **Windows / macOS（Chrome / Edge）**：访问 `https://vault.yourdomain.com` → 点击地址栏右侧 **安装应用**。
- **iOS / Android**：Safari `分享 → 添加到主屏幕`；Chrome/Edge 菜单 `安装应用`。
- *注意*：若设置了 `HIDE_WEB_VAULT=1`，网页与新设备 PWA 安装会返回 404，仅保留客户端 API；需要发 **Bitwarden Send** 外链或新装 PWA 时请勿开启。

---

## 2. 管理员安全与日常高频功能

### 2.1 开启管理员 Login 2FA 与离线应急包

1. 首次登录后立即进入 Web Vault **设置 → 安全 → 两步验证（2FA）**，开启 **Passkey / 硬件密钥** 或 **TOTP**。
2. 将系统生成的一次性 **2FA 恢复码**、管理员登录邮箱与主密码提示，按 [emergency-sheet-template.md](./emergency-sheet-template.md) 抄存或加密存放在脱离密码库的离线介质中。
3. **高危 2FA 物理隔离铁律**：
   - **必须放进独立验证器（Ente Auth）**：Cloudflare、GitHub、域名注册商、主恢复邮箱、外部备份存储（B2/网盘）与金融账户的 2FA——切勿只保存在 NodeWarden 库内。
   - **可放进 NodeWarden**：普通日常网站、论坛、工具类账号的 TOTP（可直接在登录条目里填写 `Authenticator Key (TOTP)` 自动出码并复制）。

### 2.2 开发者凭证、SSH Key 与 Bitwarden Send

- **SSH 私钥 / 云主机 / API Key**：NodeWarden v1.8.2 已原生支持 `SSH Key` 条目类型，也可通过“安全笔记 / 自定义隐藏字段”存放数据库密码与 API Key。
- **项目级 `.env` 边界**：频繁变动的项目级环境变量不要塞进密码库手工维护，推荐在项目仓库内使用 **`SOPS + age`** 加密后随 Git 管理，NodeWarden 中只保留唯一一把 `age` 私钥。
- **Bitwarden Send（阅后即焚分享）**：在网页端或扩展创建文本/文件 Send，可设置过期时间、最大访问次数与访问密码；对方免注册即可打开（前提：未启用 `HIDE_WEB_VAULT=1`）。

---

## 3. 旧密码库分批迁移（避开 `Error 1102`）

Cloudflare Workers Free 套餐存在**单次请求 10ms CPU 上限**与 **D1 单行约 2 MB 上限**；一次性导入成百上千条明文记录容易触发 `Error 1102` 超时。

1. **从旧密码库导出**：
   - Chrome / Edge：`密码管理器 → 设置 → 导出密码`（CSV）。
   - Apple 密码 / 其他客户端：导出为 CSV 或 Bitwarden JSON。
   - *建议借此机会先做一轮清理*：剔除废弃站点、重复条目与无效测试账号。
2. **分批切分与导入**：
   - 若总条目较多，按 **每批不超过 100–200 条** 拆分为多个小 CSV/JSON 文件（如按字母或文件夹拆分）。
   - 登录 Web Vault → **工具 → 导入数据**（Import）逐批导入；每次导入前选择对应格式，导入后等待客户端同步完成再导下一批。
   - 若带附件迁移，先完成条目导入，再逐个上传大附件（R2 模式单文件上限 100 MB；KV 模式 25 MiB）。
3. **清理明文并导出首份加密兜底**：
   - 确认所有条目就绪后，**彻底删除本地明文 CSV/JSON**（Windows 注意清空回收站）。
   - 打开官方 Bitwarden 客户端 → **导出密码库 → 选择 `.json (Encrypted)`（推荐带密码加密 `Password protected`）** 存至离线加密盘，并用本地脚本校验未误导成明文：
     ```powershell
     node ops/scripts/check-backup.mjs --bitwarden-export .\exports\bitwarden_encrypted.json
     ```

---

## 4. Cloudflare 控制台配置 WAF 登录限流（工单 04）

Cloudflare Free 计划为每个域名提供 **1 条 WAF 速率限制规则**（按客户端 IP 计数，统计周期与封禁时长均固定为 `10 秒`）。

### 4.1 控制台操作步骤

1. 登录 [Cloudflare 控制台](https://dash.cloudflare.com/)，进入你的域名（`yourdomain.com`）。
2. 左侧菜单进入 **安全性（Security）→ 安全规则（Security rules）**（旧版导航为 **WAF → 速率限制规则 / Rate limiting rules**），点击 **创建规则（Create rule）**。
3. 按下表填写规则条件与动作：

| 配置项 | 推荐值 | 说明 |
| :--- | :--- | :--- |
| **规则名称** | `Rate limit NodeWarden login` | 仅作标识 |
| **匹配条件（When incoming requests match）** | 可点 **编辑表达式（Edit expression）** 直接填入：<br>`(http.host eq "vault.yourdomain.com" and http.request.uri.path eq "/identity/connect/token")` | 精准匹配自托管域名与密码登录接口，避免误伤日常条目同步 |
| **特征（With the same characteristics）** | `IP` | Free 套餐默认仅支持按源 IP 统计 |
| **速率与周期（If request rate exceeds）** | `5` 次请求 / `10 秒` | Free 套餐周期固定为 `10 秒`；正常登录远低于此阈值且可阻断高频爆破 |
| **执行动作（Then take action）** | **阻止（Block）**（持续时间 `10 秒`） | Free 套餐持续时间固定为 `10 秒`，触发后返回 HTTP 429 |

4. 保存并部署规则。

### 4.2 避坑与验证

- **严禁启用 Cloudflare Access**：不要为密码库子域套用 Zero Trust 登录墙，否则官方 Bitwarden App 与浏览器扩展会因无法完成浏览器交互认证而全线同步失败。
- **地域控制注意代理出口**：如果额外配置了按国家/地区放行的 WAF 自定义规则，务必将日常代理 / VPN 常用出口地区一并加入白名单。
- **线上验证**：配置完成后在本仓库运行：
  ```powershell
  node ops/scripts/verify-nodewarden.mjs --url https://vault.yourdomain.com --expect-hide-web 0 --test-rate-limit
  ```
  看到 `/identity/connect/token 触发 WAF 限流拦截`（返回 `HTTP 429` 或 `403`）即验收通过。

---

## 5. 云备份中心外部存储配置（工单 03）

NodeWarden **云备份中心（Backup Center）** 会定时将加密后的数据库快照（`.zip`，内含 `db.json` + `manifest.json`）与增量附件推往非 Cloudflare 的外部存储。

### 5.1 首选：Backblaze B2（原生 S3，10 GB 免费、免绑卡）

1. 注册并登录 Backblaze B2（建议使用独立邮箱并在 **Ente Auth** 开启 2FA）。
2. 进入 **Buckets → Create a Bucket**：
   - 取一个唯一桶名（如 `nw-backup-xxxx`）
   - **Files in Bucket Are** 务必选 **`Private`**
   - 建议开启 **Object Lock** 或保留默认版本策略
3. 进入 **Application Keys → Add a New Application Key** 创建**最小权限子 Key**：
   - **Allow access to Bucket(s)**：只勾选刚创建的备份桶（**切勿选 All**）
   - **Type of Access**：**`Read and Write`**
   - **重要**：创建后页面只显示一次 **`keyID`** 与 **`applicationKey`**，以及存储桶页面上的 **Endpoint**（形如 `s3.us-west-004.backblazeb2.com`），立即抄录到离线应急包或临时粘贴使用。
4. 登录 NodeWarden Web Vault → **云备份中心（Backup Center）**：
   - 类型选择 **S3 兼容（S3 Compatible）**
   - **Endpoint**：填入 `https://<你的 B2 Endpoint>`
   - **Bucket**：填入你的私有桶名
   - **Access Key ID**：填上述受限子 Key 的 `keyID`
   - **Secret Access Key**：填对应的 `applicationKey`
   - 保存后开启 **自动定时备份**，并手动点击 **立即备份（Run Backup Now）**。
5. 登录 Backblaze B2 控制台 **Browse Files**，确认桶内已出现 `.zip` 归档与 `attachments/.nodewarden-attachment-index.v1.json`。

### 5.2 备选：坚果云 / Koofr 原生 WebDAV

- **坚果云（1 GB 上 / 3 GB 下每月）**：在坚果云网页版 **账户信息 → 安全选项 → 第三方应用管理** 生成**专用应用密码**（不要用主登录密码），备份频率设为每日或每周，避免触发 WebDAV 频率限制。
- **Koofr 自带空间（10 GB 免费）**：WebDAV 地址填 `https://app.koofr.net/dav/Koofr` + 后台生成的应用密码（不要使用需付费的 Google Drive 挂载功能）。

### 5.3 本地校验外部备份产物

从外部存储下载快照或加密导出到本地临时目录后，可用本地脚本核验结构完整性（脚本绝不打印任何密文内容）：

```powershell
node ops/scripts/check-backup.mjs --nodewarden-backup-dir .\backups\nodewarden
```

---

## 6. 日常升级与本地安全部署

### 6.1 同步上游前的检查习惯

1. 升级前先确认 **云备份中心** 最近一次备份已成功落盘，且最近导出过标准加密 JSON 兜底。
2. 审阅上游 `shuaiplus/nodewarden` 的 Release Notes 与近期 Commits，确认无破坏性变更或未知行为后，再将上游合入你的仓库。

### 6.2 本地部署必须使用 `wrangler.my.toml`

上游模板 [wrangler.toml](../wrangler.toml) 不包含个人 D1 `database_id`，也未配置自定义域名和 `workers_dev = false`。**直接执行 `npm run deploy` 会使用上游 `wrangler.toml`，从而重新打开 `*.workers.dev` 入口。**

日常重新部署或升级版本时，请采用以下两种安全方式之一：

- **方式 A（推荐，使用已适配的部署脚本）**：
  `ops/scripts/deploy-cli.mjs` 在检测到仓库根目录存在 `wrangler.my.toml` 时，会自动改用 `npx --no-install wrangler deploy -c wrangler.my.toml`：
  ```powershell
  # 先预览将执行的命令
  node ops/scripts/deploy-cli.mjs --dry-run --mode r2

  # 正式部署（如本机走系统代理，需先注入环境变量）
  $env:HTTP_PROXY='http://127.0.0.1:7897'; $env:HTTPS_PROXY='http://127.0.0.1:7897'
  node ops/scripts/deploy-cli.mjs --mode r2
  ```
- **方式 B（直接调用 Wrangler）**：
  ```powershell
  $env:HTTP_PROXY='http://127.0.0.1:7897'; $env:HTTPS_PROXY='http://127.0.0.1:7897'
  npx --no-install wrangler deploy -c wrangler.my.toml
  ```
  *(注：若在终端直连 `api.cloudflare.com` 无超时，则无需设置 `HTTP_PROXY` / `HTTPS_PROXY`。)*
