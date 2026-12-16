# Cloudflare 自托管密码管理规划（NodeWarden 方案）

## 1. 建设目标与核心应用场景

在零服务器运维成本的前提下，借助 Cloudflare 免费额度搭建一套**端到端加密、跨平台无缝同步、完全自主可控**的个人密码与敏感凭证管理体系。

### 核心使用场景
- **日常账号与防撞库**：为每个网站自动生成高强度随机密码并自动填充，脑中只需记住一个主密码，避免单点泄露引发撞库。
- **跨生态无缝同步**：打通 Windows、macOS、Linux、iOS、Android 与各大浏览器（Chrome/Edge/Firefox/Safari），换手机或重装电脑时登录即可一键恢复全部账号与 2FA 验证码。
- **开发与云服务凭证管理**：集中加密存放云服务器账号、大模型及第三方 API Key、数据库密码与 SSH 私钥（NodeWarden v1.8.2 已原生支持 `SSH Key` 条目类型），替代本地明文记事本或聊天工具收藏。注意：频繁变更的项目级 `.env` 更推荐用 `SOPS + age` 加密后随仓库入 Git 管理，密码库中仅保留 `age` 私钥；同时**切勿将根依赖凭证（Cloudflare / GitHub / 域名注册商账号）的唯一副本仅存在库内**（详见第 3 节防锁死原则）。
- **高敏感资产与应急恢复码**：集中保管金融账户密码、各类平台 2FA 一次性恢复码（Recovery Codes）及软件买断激活码。
- **证件备忘与安全分享**：存储护照、身份证、银行卡与常用填表信息；通过 Bitwarden **Send** 生成带过期时间或访问次数限制的加密链接，实现敏感信息阅后即焚式分享（注：对外发送 Send 分享链接时需保持 Web Vault 开启，不可设置 `HIDE_WEB_VAULT=1`）。

## 2. 方案评估与选型结论

### 2.1 自托管方案对比（Cloudflare 生态）

| 方案 | 运行架构 | 好用度（自动填充/多端） | 安全与成熟度 | 适用定位 |
| :--- | :--- | :--- | :--- | :--- |
| **[NodeWarden](https://github.com/shuaiplus/nodewarden)（已选定）** | 纯 Cloudflare Workers + D1（+ R2/KV） | 极高（直接兼容官方 Bitwarden 全端客户端） | 端到端加密；社区项目较年轻，需配合异地备份 | **首选**：零服务器、可视化一键部署、功能全开 |
| **[Warden Worker](https://github.com/qaz741wsd856/warden-worker)** | 纯 Cloudflare Workers + D1（Rust 编写） | 极高（兼容官方 Bitwarden 客户端） | 端到端加密；需 CLI 或 GitHub Actions 部署 | 偏好 Rust 技术栈的纯 Cloudflare 备选方案 |
| **KeePass + R2 WebDAV** | 现代 KeePass 客户端（KeePassXC 2.8 + KeePassium + KeePassDX）+ [cloudflare_webdav_server](https://github.com/bugparty/cloudflare_webdav_server) / [CFr2-webdav](https://github.com/aigem/CFr2-webdav) / [r2-webdav](https://github.com/abersheeran/r2-webdav) | 中高（支持 Passkey / TOTP / SSH Agent，但多端同时写入偶发文件同步冲突） | **极高**（零服务端密码逻辑，支持主密码 + 本地密钥文件） | 极致安全派，完全不信任非官方服务端代码 |
| **[Vaultwarden](https://github.com/dani-garcia/vaultwarden/discussions/4073) + Cloudflare Tunnel** | 自备轻主机/NAS Docker + CF Zero Trust 隧道 | 极高（兼容官方 Bitwarden 全端客户端） | **极高**（服务端久经考验，零入站端口暴露） | 手头已有 NAS/VPS、追求长期最稳的进阶方案 |

> **关于 Cloudflare Containers + 原版 Vaultwarden 的排除说明**：虽然技术上可通过 Cloudflare Containers 部署原版 Rust Vaultwarden 并外接托管 Postgres（如 Neon），但 Containers 强制依赖 Workers Paid 套餐（≥ $5/月起 + 按量计费），月度费用远高于纯免费 Workers 方案甚至高于官方付费版，性价比极差，故排除。

### 2.2 与主流替代方案对比

| 对比维度 | 浏览器 / 系统自带（Chrome、iCloud 密码） | Bitwarden 官方免费版 | Cloudflare 自托管（NodeWarden） |
| :--- | :--- | :--- | :--- |
| **上手门槛** | 极低 | 低 | 中（约 5–10 分钟完成部署与安全配置） |
| **跨平台体验** | 较差（跨苹果/安卓/Windows 割裂） | 极好 | 极好（使用官方全平台客户端） |
| **内置 2FA 动态验证码** | 仅 Apple 密码支持，Chrome 不支持 | 免费版不支持内置生成（可搭配免费开源的 **Ente Auth** 解耦；官方 Premium 约 $19.80/年解锁） | **免费解锁**（自动生成并复制） |
| **附件 / 密钥 / Send** | 较弱 | 免费版不支持文件附件（仅支持文本 Send；官方 Premium 约 $19.80/年含 5 GB 附件） | **免费解锁**（R2 10 GB 或 KV 1 GB） |
| **安全与运维责任** | 零运维，单账号被盗风险集中 | 零运维 + 专业安全审计 | 需自行负责异地备份与定期同步更新 |

**选型结论**：在“纯 Cloudflare 免费额度、零服务器自托管”前提下，**NodeWarden（Cloudflare Workers + D1）** 是当前综合功能与部署体验最优的底座。本方案采用 **“NodeWarden 主库 + Ente Auth（高危账号 2FA 物理隔离）+ 离线根凭证应急包”** 的加固组合，并可通过标准加密 JSON/ZIP 随时无缝迁移至官方 Bitwarden 或自建 Vaultwarden。

## 3. 安全模型、隐私边界与防锁死原则

- **客户端视角（日常使用）**：输入主密码或通过生物识别解锁后，密码库在本地设备解密，可明文查看、搜索、复制、编辑与导出。
- **Cloudflare 后台视角（管理员/平台）**：所有条目在离开本地设备前均已完成端到端加密（Zero-Knowledge）。登录 Cloudflare 查看 D1 数据库或 R2/KV 存储时，只能看到加密密文及基础元数据（如登录邮箱、条目数量、更新时间），无法还原任何明文密码。
- **风险底线**：主密码不会上传服务器，一旦遗忘，管理员亦无法从后台重置或找回数据；必须离线妥善保管主密码及 2FA 恢复码。
- **高危 2FA 分层隔离**：普通日常网站的 TOTP 可存于 NodeWarden 图便利；但 **Cloudflare、GitHub、域名注册商、主邮箱与金融账户** 的 2FA 必须隔离存放至独立验证器（推荐 **Ente Auth**，亦可使用 Google Authenticator、Microsoft Authenticator 或手机系统自带验证器），避免主库失守导致 2FA 退化为单因素或陷入循环锁死。
- **防循环锁死（离线根凭证应急包）**：主密码、2FA 恢复码，以及维持本系统运转的所有**根依赖账号**（Cloudflare、GitHub、域名注册商、主邮箱、异地备份 WebDAV/S3 凭据），必须脱离密码库单独制作离线应急包（纸质密封或离线加密介质），严禁仅存放在 NodeWarden 库内，防止出现“进不去密码库就登不上 Cloudflare 修复服务”的死锁。
- **平台与代码边界**：NodeWarden 尚未经过独立第三方安全审计，需审慎跟进上游更新；同时受限于 Cloudflare Workers Free 单次 **10ms CPU 上限**（大规模批量导入或超大请求易触发 `Error 1102`，初次迁移大量条目需分批导入）以及 D1 单行约 **2 MB** 上限。

### 3.1 独立 2FA 验证器选型对比（Ente Auth vs. 常见闭源验证器）

| 对比维度 | **Ente Auth（推荐）** | **Google / Microsoft Authenticator / 系统自带** |
| :--- | :--- | :--- |
| **核心防锁死作用** | **有效**（与 NodeWarden 物理隔离） | **有效**（与 NodeWarden 物理隔离） |
| **开源与审计** | 开源，经 Cure53 独立安全审计 | 闭源商业软件 |
| **跨端同步与桌面端** | 免费支持 Win / Mac / Linux / iOS / Android 全端端到端加密同步，也支持纯离线模式 | 无官方独立桌面端；Google 云同步国内依赖代理，微软换平台迁移不便 |
| **迁移与导出自由度** | 随时一键导出标准明文/加密备份，无锁定 | 导出受限于二维码或生态绑定 |

> **底线要求**：无论选用哪款独立验证器，开启 2FA 时务必把各平台提供的**一次性恢复码（Recovery Codes）**抄存到离线根凭证应急包。

## 4. NodeWarden 实施部署清单

> [!NOTE]
> **当前部署进展速览**：已完成 R2 模式部署（Worker + D1 + R2 + Durable Objects + `JWT_SECRET` Runtime Secret）、首管理员抢注与注册自动锁死，且已完成**自定义域名绑定、停用默认 `*.workers.dev` 子域及 Cloudflare WAF 登录接口限流（实测触发 `HTTP 429`）**，线上 `verify-nodewarden.mjs` 基础 5/5 项通过（`jwtUnsafeReason=null`、`registrationInviteRequired=true`、`HIDE_WEB_VAULT=0`、`*.workers.dev` 已停用、同源注册防线返回 400）。**待办收口项**：确认管理员 Login 2FA 与离线应急包填写、首个客户端实测、配置外部云备份以及全端接入迁移。

### 4.1 前置准备
- [x] 准备一个 GitHub 账号与一个 Cloudflare 账号
- [x] 准备一个托管在 Cloudflare 上的自有域名（例如 `vault.yourdomain.com`）
- [x] 确定附件存储模式：
  - **R2 模式（默认）**：10 GB 免费空间、单文件上限 100 MB（Cloudflare 需绑定支付卡）
  - **KV 模式（免绑卡）**：1 GB 免费空间、单文件上限 25 MiB

### 4.2 七步部署与初始化流程
- [x] **第 1 步：Fork 仓库（建议重命名）** — 访问 [shuaiplus/nodewarden](https://github.com/shuaiplus/nodewarden)，点击右上角 **Fork** 到个人 GitHub 账号下。**避坑提示**：Fork 时建议**修改仓库名与简介**（例如改为 `my-warden`），以免 Cloudflare 连接 GitHub 仓库时出现列表不可见或 404 异常。
- [x] **第 2 步：Cloudflare 可视化部署** — 进入 Cloudflare 控制台 **Workers & Pages → Create → Continue with GitHub**，选中 Fork 的仓库。构建命令填 `npm run build`；部署命令按存储模式二选一：R2 模式填 `npm run deploy`，免绑卡 KV 模式填 `npm run deploy:kv`。开始部署后，首次访问会自动初始化 D1 表结构，无需手动导入 SQL（若首次构建因未自动预创建 D1/R2/KV 绑定报错，可回退为在 Cloudflare 控制台或通过 `wrangler` CLI 先手动创建对应资源并绑定后再部署）。
- [x] **第 3 步：配置核心密钥 `JWT_SECRET`（Runtime Secret）** — 在本地终端运行 `node ops/scripts/verify-nodewarden.mjs --gen-secret`（或 `openssl rand -hex 32`）生成 ≥32 位高熵随机字符串。在 Worker 的 **Settings → Variables and Secrets** 中**必须添加到 Runtime variables and secrets（切勿填在 Build variables）**，类型选 **Secret**，名称为 `JWT_SECRET`，保存并重新部署。部署完成后请妥善固定该值，切勿随意轮换（修改会导致所有已登录客户端会话立即失效）。
- [x] **第 4 步：绑定自定义域名并停用默认子域** — 在 **Settings → Domains & Routes** 中绑定自有域名（如 `vault.yourdomain.com`）。验证可正常访问后，关闭默认的 `*.workers.dev` 入口以减少扫描暴露面。
- [ ] **第 5 步：抢占首个管理员账号、开启 2FA 并核验注册自动锁死** — 访问自定义域名立即注册**第一个账号**（NodeWarden v1.8.2 内置“首用户自动成为管理员，后续注册强制要求管理员邀请码”机制，**不存在 `SIGNUPS_ALLOWED` 环境变量**）并设置高强度主密码；立刻开启 **Login 2FA**（Passkey / YubiKey / TOTP）并离线抄存一次性恢复码。随后通过 `GET /web-bootstrap`（或运行验收脚本）核验返回 `registrationInviteRequired: true` 且 `jwtUnsafeReason: null`（注：若需彻底重装重置，仅删除 Worker 不会清理已落盘的 D1/KV 数据，必须连同对应 D1 数据库与 KV 命名空间一并删除）。
- [ ] **第 6 步：配置异地自动备份（若计划隐藏网页端则此步必做）** — 在网页端打开 **云备份中心（Backup Center）**，按第 5.2 节对比表接入非 Cloudflare 的 **S3 兼容存储**（首选免绑卡 10 GB 的 **Backblaze B2**）或 **WebDAV**（如 **坚果云**、NAS、**Koofr 自带空间**；注意 Koofr 挂载 Google Drive 与 pCloud WebDAV 现均需付费）。填写凭据时务必使用**最小权限凭据**（如 B2 单桶受限 Application Key、坚果云专用应用密码，严禁使用主账号密钥）。开启定时增量备份并手动触发一次，核实目标存储已写入加密备份（注：此功能生成的 `.zip` / `db.json` 为 NodeWarden 自有快照格式，不可直接导入官方 Bitwarden，还原需依赖 NodeWarden 实例）。
- [ ] **第 7 步：按需决定是否隐藏 Web Vault 并接入客户端** — 根据使用习惯二选一配置后，在各设备安装官方 Bitwarden 客户端，将服务器切换为 **Self-hosted**，填写 `https://vault.yourdomain.com` 登录使用：
  - **保留网页端（默认推荐，如需用 Send 或 Mac PWA）**：**不设置** `HIDE_WEB_VAULT`（或设为非 `1`），确保外部接收者可正常打开 Bitwarden Send 分享链接，且支持新设备安装/更新 Mac PWA 或临时网页查密（安全面由强主密码 + 2FA + 邀请码注册自动锁死 + WAF 限流保障）。
  - **隐藏网页端（纯客户端模式）**：仅当确认**不使用 Bitwarden Send 对外分享链接**且**不需要安装新的 Mac PWA / 网页登录**时，在 **Variables and Secrets** 新增文本变量 `HIDE_WEB_VAULT=1` 并重新部署（网页前端与静态资源将返回 `404 Not Found`，客户端登录与同步 API 不受影响）。

### 4.3 关键环境变量速查表

| 变量名 | 类型 | 生产配置值 | 说明 |
| :--- | :--- | :--- | :--- |
| `JWT_SECRET` | **Runtime Secret** | 32 位以上随机字符串 | 签发登录令牌的核心密钥，切勿置于 Build variables 或提交进仓库；部署后应保持固定 |
| `HIDE_WEB_VAULT` | Text | **按需选配**（纯客户端设 `1`；用 Send/PWA 则不设） | 设为 `1` 将关闭服务端网页前端（返回 404），同时导致**外部 Send 链接与新 PWA 安装/更新返回 404**；需要恢复网页后台时删除该变量或改为非 `1` 即可 |
| `WEBAUTHN_RP_ID` / `WEBAUTHN_ALLOWED_ORIGINS` | Text（可选） | 一般留空（自动识别当前域名） | 仅当 Passkey / WebAuthn 涉及特殊多域或自定义 Relying Party 调优时按需配置 |

> **注**：NodeWarden v1.8.2 通过“首个用户即管理员 + 后续注册强制邀请码”自动锁死公开注册，无需也无 `SIGNUPS_ALLOWED` 环境变量。

## 5. 进阶安全加固与长期运维规划

### 5.1 Cloudflare WAF 防护
- **登录接口限流**：Cloudflare Free 计划仅允许 **1 条 WAF 速率限制规则**（按客户端 IP 计数，窗口固定为 10s 或 60s），务必将该唯一规则专用于 `vault.yourdomain.com` 的 `/identity/connect/token` 路径，阻断暴力破解尝试。
- **地域访问控制（注意代理出口）**：若启用 WAF 自定义规则按国家/地区放行，务必将日常使用的**代理 / VPN 常用出口地区**一并加入白名单，避免开发挂代理时把自己拦在门外。
- **禁套 Cloudflare Access 登录墙**：**切勿**为密码库域名开启 Cloudflare Access（Zero Trust 浏览器前置认证），Bitwarden 官方客户端不支持此类交互式拦截，开启后全端同步将直接中断。

### 5.2 分层备份与灾备

#### 云备份中心到底备份什么？
- **数据库加密快照（`.zip` 归档，内含 `db.json` + `manifest.json`）**：涵盖所有密码、内置 TOTP、SSH 私钥、证件/银行卡、安全笔记、文件夹、域名规则与 Send 记录（个人 CLI API Key 除外）。
- **R2/KV 加密附件（`attachments/` 目录与 `.nodewarden-attachment-index.v1.json`）**：按增量索引同步，仅上传新增或变化的加密附件块。
- **零知识保密性**：云备份中心输出的所有条目与附件均为客户端端到端加密后的密文，外部网盘或对象存储服务商拿不到主密码，无法解密还原任何明文。

#### 外部备份目标实测对比与避坑指南（2026）

| 备份目标 | 协议 | 免费额度 / 绑卡 | 实测优缺点与权限收敛建议 |
| :--- | :--- | :--- | :--- |
| **Backblaze B2（首选）** | 原生 S3 | **10 GB 免费、私有桶免信用卡** | **零中转直连、协议最稳**；可建仅限单一备份桶读写的 Application Key，跨云完全独立于 Cloudflare |
| **坚果云** | 原生 WebDAV | **1 GB 上 / 3 GB 下每月、免卡** | 国内直连极快、客户端易随时查看；务必在后台生成**专用应用密码**，备份频率设每日或每周一次以避开请求限流 |
| **Koofr 自带空间** | 原生 WebDAV | **10 GB 免费、免卡** | 地址填 `https://app.koofr.net/dav/Koofr` + 应用密码；只用 Koofr 自家空间依然永久免费 |
| **Google Drive（间接兜底）** | 无原生 WebDAV/S3 | 15 GB（随谷歌账号） | **⚠️ 避坑**：NodeWarden 界面推荐的 **Koofr 挂载 Google Drive 现已转为付费功能**（约 €0.50/月起，且需授权第三方读写你整个 Google Drive）；同页面列出的 **pCloud WebDAV** 同样需付费；**Google Cloud Storage (GCS)** 虽支持 S3 兼容（美区 5 GB 免费）但需绑卡且存在超额计费风险。**零成本稳妥做法**：自动备份跑在 **Backblaze B2**（或坚果云/Koofr 自带空间），定期把官方客户端手动导出的 **标准加密 JSON** 丢一份进本地 Google Drive 同步盘即可 |

#### 三层灾备纪律
- **自动层（Cloud Backup Center）**：依赖 NodeWarden 云备份中心使用最小权限凭据定时向外部 S3 / WebDAV 执行增量备份（自有快照格式，用于 NodeWarden 实例灾难恢复）。
- **标准迁移兜底层（通用加密 JSON）**：每季度以及**每次录入或变更关键资产后**，从官方 Bitwarden 客户端手动导出一次**标准加密 JSON（或带密码的 ZIP）**存至离线加密盘或 Google Drive 同步盘，并可用本地 `ops/scripts/check-backup.mjs` 校验非明文与完整性——这是脱离 NodeWarden 直接迁往官方 Bitwarden 或 Vaultwarden 的真正兜底。
- **离线根凭证应急包**：主密码提示、2FA 一次性恢复码，以及 Cloudflare / GitHub / 域名注册商 / 主邮箱 / 备份存储凭据独立离线保存，不与密码库同处一地。

### 5.3 全平台客户端与 PWA 接入指南

#### iOS 与 Android 官方客户端（日常自动填充主力）
1. **下载安装**：iOS 在 App Store 搜索 **Bitwarden**（开发者 `Bitwarden Inc.`）；Android 在 Google Play、官方 GitHub Releases 或 F-Droid 下载官方 **Bitwarden** App。
2. **连接自托管实例**：登录页点击服务器切换为 **自托管（Self-hosted）**，填写自定义域名（或当前部署地址），保存后使用主邮箱、主密码与 2FA 登录。
3. **开启系统自动填充**：
   - **iOS**：系统 **设置 → 通用 → 自动填充与密码**（旧版在 **设置 → 密码 → 密码选项**）→ 开启 **Bitwarden**。
   - **Android**：系统 **设置 → 密码与账号 → 自动填充服务** → 选 **Bitwarden**（国产定制系统建议将其加入后台防清理白名单）。

#### NodeWarden 内置 PWA 安装（管理后台与跨端网页窗口）
NodeWarden 构建产物已内置 `manifest.webmanifest` 与 `sw.js`，**未设置 `HIDE_WEB_VAULT=1` 时**可在各端直接安装为独立窗口应用：
- **Windows / macOS（Chrome / Edge）**：访问站点后点击地址栏右侧 **安装应用**。
- **macOS（Safari）**：顶部菜单 **文件 → 添加到程序坞**。
- **iOS（Safari）**：打开网址 → 底部 **分享 → 添加到主屏幕**。
- **Android（Chrome / Edge）**：浏览器菜单 → **安装应用 / 添加到主屏幕**。

#### 官方 App / 扩展 vs. NodeWarden PWA 职责分工

| 能力维度 | **官方 Bitwarden App / 浏览器扩展** | **NodeWarden PWA（网页应用）** |
| :--- | :--- | :--- |
| **系统 / 网页自动填充** | ✅ **支持**（手机与桌面日常填充主力） | ❌ **不支持**（浏览器沙箱限制，仅可手动复制） |
| **云备份中心 / 邀请码 / 审计日志** | ❌ 官方客户端不含 NodeWarden 专属后台 | ✅ **完整支持**（管理备份、邀请码、审计日志必须进网页端/PWA） |
| **推荐定位** | **iOS / Android + 电脑浏览器扩展** 负责日常全部自动填充 | 作为 **独立后台管理窗口** 及 macOS 上替代桌面端查看全库的工具 |

### 5.4 日常升级、批量导入与排障注意事项
- **审慎升级与安全重部署**：切勿无脑点击 GitHub 的 **Sync fork → Update branch** 自动上线；同步上游前应先查看 Release Notes 与近期 Commits 确认无破坏性变更或异常修改，且升级前核实云备份已成功执行。本地通过 CLI 重新部署时，请使用已加入 `.gitignore` 的 `wrangler.my.toml`（运行 `npx --no-install wrangler deploy -c wrangler.my.toml` 或 `node ops/scripts/deploy-cli.mjs --mode r2`），避免直接运行默认 `wrangler.toml` 重新打开 `*.workers.dev`。
- **批量导入与网络韧性**：初次从旧密码库迁移大量条目时建议**分批导入**，避免单次请求触碰 Workers Free 10ms CPU 限制（`Error 1102`）；国内部分网络环境下 CF 免费线路偶发波动时，Bitwarden 客户端已缓存的数据可离线正常解密查看，写入同步或新设备登录时配合代理即可。
- **客户端兼容性**：Windows 桌面端、Linux 桌面端、iOS/Android App 及主流浏览器插件均已验证可用；macOS 桌面端官方标注尚未完全验证，Mac 环境下优先使用**浏览器扩展**，若未设置 `HIDE_WEB_VAULT=1` 亦可使用网页端 PWA。
