# Cloudflare 自托管密码管理体系（NodeWarden 方案）Spec

Status: ready-for-agent

## Problem Statement

个人开发者日常跨 Windows、macOS、Linux、iOS、Android 及 Chrome/Edge/Firefox/Safari 多浏览器工作，同时管理网站登录账号、金融与证件信息、2FA 恢复码及云服务器/API Key/数据库密码/SSH 私钥等高敏感凭证，面临以下核心痛点：

- **商业免费方案功能受限或生态割裂**：浏览器或系统自带密码管理（Chrome、Apple 密码）无法完整覆盖 Windows/Linux/Android 跨生态同步；Bitwarden 官方免费版不包含内置 TOTP 验证码生成与加密文件附件，而升级付费版或选用 1Password 等商业服务会产生持续年费或存在生态锁定与国内网络直连波动问题。
- **传统自托管存在服务器运维负担**：直接运行原版 Vaultwarden 需要长期维护一台 VPS、NAS 或付费 PaaS 实例，且免费 PaaS 普遍存在休眠、卷持久化受限或回收风险。
- **高敏感凭证与防锁死风险集中**：将开发密钥明文放在本地记事本或聊天收藏中极易泄露；若把密码库自身的 2FA 或支撑自托管服务的根账号凭证（Cloudflare、GitHub、域名注册商）仅保存在密码库内部，一旦出现异常或换机将引发循环锁死；同时单纯依赖单一云平台也存在账号风控或误删风险。

## Solution

基于 Cloudflare 免费无服务器额度自部署 **NodeWarden**（`shuaiplus/nodewarden`）作为核心服务端，绑定自有域名并停用默认 Workers 子域，使用官方全平台 Bitwarden 客户端（桌面端、移动端与浏览器扩展）接入，在不引入任何 VPS 成本的前提下实现端到端加密（Zero-Knowledge）、内置 TOTP、文件附件（R2 或 KV）与 Bitwarden Send 能力。

为消除社区无审计边缘项目的单点与锁死风险，方案同时配套三层加固体系：
1. **高危 2FA 物理隔离**：将 Cloudflare、GitHub、域名注册商、主邮箱与金融账户的 2FA 隔离至经 Cure53 独立审计的开源跨端认证器 **Ente Auth**。
2. **离线根凭证应急包**：将主密码、2FA 恢复码及所有根依赖账号凭据独立离线保存，彻底打破循环锁死。
3. **双轨异地灾备**：通过 NodeWarden 云备份中心使用最小权限凭据定时向外部 WebDAV/S3 增量备份，并定期及在重大资产变更后从官方 Bitwarden 客户端手动导出可跨平台迁移的标准加密 JSON/ZIP。

## User Stories

1. 作为个人用户，我希望在所有网站注册和登录时自动生成高强度随机密码并自动填充，以便脑中只需记住一个主密码并防止单点泄露引发撞库。
2. 作为跨设备用户，我希望密码库能在 Windows、macOS、Linux、iOS、Android 与主流浏览器（Chrome、Edge、Firefox、Safari）间无缝加密同步，以便换手机或重装系统后一键恢复账号与 2FA。
3. 作为中国大陆网络环境下的开发者，我希望在 Cloudflare 免费线路偶发高延迟或断网时仍能离线解密查看客户端本地已缓存的密码，以便日常查询不被网络波动阻断。
4. 作为开发者，我希望将云服务器账号、大模型与第三方 API Key、数据库密码及 SSH 私钥集中加密存放于密码库，以便替代本地明文记事本或聊天收藏。
5. 作为关注代码仓库安全的开发者，我希望用 `SOPS + age` 将频繁变更的项目环境变量加密后纳入 Git 版本控制，并只在密码库中保管唯一一把 `age` 私钥，以便既享受版本追踪又不把高频改动的配置硬塞进密码库。
6. 作为高敏感资产持有者，我希望集中加密保管金融账户密码、软件买断激活码以及各类平台的 2FA 一次性恢复码，以便在应急情况下快速取用。
7. 作为日常需要填表和证件备忘的用户，我希望在密码库中安全保存护照、身份证、银行卡及常用表单信息，以便随时查验与自动填充。
8. 作为需要临时分享敏感信息的发送方，我希望通过 Bitwarden Send 生成带过期时间或访问次数限制的加密链接，以便接收方免注册即看且阅后即焚，同时确保在需要此功能时保持 Web Vault 网页前端处于开启状态。
9. 作为追求零服务器成本的自托管者，我希望通过 Fork GitHub 仓库并在 Cloudflare 控制台可视化部署 NodeWarden（无需购置 VPS 或常开 NAS），以便在 Cloudflare 免费额度内完成 5–10 分钟快速上线。
10. 作为对 Cloudflare 绑卡策略有不同偏好的部署者，我希望能在 R2 存储模式（10 GB 免费空间、单文件上限 100 MB、需绑卡）与 KV 存储模式（1 GB 免费空间、单文件上限 25 MiB、免绑卡）之间自由二选一，以便匹配个人账号条件。
11. 作为首次部署的运维者，我希望首次访问服务时自动初始化 D1 数据库表结构，并在自动绑定失败时具备在控制台或通过工具手动预建绑定资源的回退路径，以便顺利完成初始化。
12. 作为系统管理员，我希望配置至少 32 位的高熵随机 `JWT_SECRET` 并在上线后保持固定，以便确保登录令牌安全且已登录的各端会话不会因密钥变动而集体失效。
13. 作为域名与入口管理员，我希望为密码库绑定自有域名（如 `https://vault.yourdomain.com`）并停用默认的 Workers 分配子域，以便缩小公网扫描暴露面并保证在大陆环境下的自定义域名可达性。
14. 作为单人私有库管理员，我希望在上线后第一时间注册成为首个管理员并立即开启 Login 2FA（Passkey / YubiKey / TOTP），借助系统内置的“后续注册强制管理员邀请码”机制自动锁死公开注册，并通过 `/web-bootstrap` 端点核验 `registrationInviteRequired` 为 `true` 与 `jwtUnsafeReason` 为 `null`，以便杜绝任何外部人员注册使用该实例。
15. 作为注重入口最小化暴露的用户，我希望能够按需切换 `HIDE_WEB_VAULT`：需要 Send 外部链接或 Mac PWA / 临时网页访问时不开启；仅在纯客户端使用且不发 Send 外链时设为 `1` 使网页前端返回 404，同时保留客户端 API 正常可用。
16. 作为重视纵深防御的用户，我希望将普通日常网站的 TOTP 放在 NodeWarden 内置生成器图便利，而将 Cloudflare、GitHub、域名注册商、主邮箱与金融账户的 2FA 隔离到独立开源审计过的 Ente Auth 中，以便在主库失守时核心资产仍受真双因素保护。
17. 作为防范极端灾难的用户，我希望将主密码、2FA 恢复码以及 Cloudflare、GitHub、域名注册商、主邮箱、备份存储等根依赖账号凭据独立制作成离线根凭证应急包，绝不仅存放在 NodeWarden 库内，以便杜绝“打不开密码库就登不上平台修服务”的循环锁死。
18. 作为防御公网爆破的管理员，我希望将 Cloudflare Free 计划唯一一条 WAF 速率限制规则专用于 `/identity/connect/token` 登录端点，以便阻断暴力破解尝试。
19. 作为常用开发代理的用户，我希望在启用 WAF 地域访问控制时把常用代理/VPN 出口地区一并放行，且绝对不在密码库域名前套用 Cloudflare Access 登录墙，以便官方 Bitwarden 客户端正常通信而不被自锁。
20. 作为依赖云端自动化备份的用户，我希望在 NodeWarden 云备份中心配置非 Cloudflare 平台的 WebDAV 或 S3 兼容存储并仅授予最小权限凭据（应用密码或单桶子 Key），以便实现自动增量备份同时防止单一凭据泄露波及整个网盘或云账号。
21. 作为防范平台锁定的数据主权所有者，我希望除云备份中心的自有快照外，每季度及每次录入或变更关键资产后都从官方 Bitwarden 客户端手动导出一次标准加密 JSON（或带密码的 ZIP）存至离线介质，以便随时无损迁移至官方 Bitwarden 或自建 Vaultwarden。
22. 作为从旧密码库迁移大量数据的用户，我希望分批导入初始条目而非一次性导入数千条记录，以便避开 Cloudflare Workers Free 单次 10ms CPU 与 D1 单行约 2 MB 限制而导致的超时报错。
23. 作为长期维护者，我希望在同步 GitHub 上游更新前先审阅 Release Notes 与近期 Commits 变更并确认云备份已完成，以便避免将有破坏性或异常的上游提交直接自动推向生产环境。
24. 作为 macOS 用户，我希望在 Mac 上优先使用官方浏览器扩展进行自动填充，且仅在确认未启用网页隐藏时把网页版安装为 PWA，以便规避 macOS 原生桌面端尚未完全验证的兼容风险。

## Implementation Decisions

- **核心服务端与运行栈**：选定开源社区项目 `shuaiplus/nodewarden`（TypeScript），运行于 Cloudflare Workers 免费无服务器平台，结合 Cloudflare D1 存储加密密文与基础元数据、Durable Objects 处理实时推送同步、Cron Triggers 驱动定时备份检查，并允许在 R2（10 GB 免费、单文件上限 100 MB、需绑卡）与 KV（1 GB 免费、单文件上限 25 MiB、免绑卡）两种附件存储配置间按需选择对应的构建与部署模式。
- **零知识隐私边界与功能范围**：延续 Bitwarden 客户端本地加解密协议，服务端与 Cloudflare 仅存储加密密文与邮箱、条目数、更新时间等基础元数据；明确接受 NodeWarden 仅面向个人及轻量场景的功能边界（不包含企业级组织、多层级集合、RBAC、SSO 与 SCIM）。
- **部署与初始化流程**：通过个人 GitHub Fork 仓库（Fork 时修改仓库名与描述以避免 Cloudflare GitHub 集成识别异常）连接 Cloudflare Workers & Pages 实现可视化构建与部署；首次访问由 Worker 自动完成 D1 表结构初始化，若自动资源绑定缺失则采用手动预建 D1/R2/KV 资源并绑定 ID 的回退路径；初次从旧库迁移海量条目须分批导入，以适配 Workers Free 单次 10ms CPU 上限与 D1 单行约 2 MB 上限；明确仅删除 Worker 不会清理 D1/KV 持久化数据，重置时需一并清理对应存储绑定。
- **核心环境变量与鉴权契约**：
  - `JWT_SECRET`：必须配置在 Worker 的 Runtime variables and secrets（不可置于 Build variables）且类型为 Secret，由本地高熵随机生成器生成不少于 32 个字符的密钥；上线后保持固定，不随意轮换以免使所有端会话失效。
  - 注册自动锁死机制（无公开注册开关环境变量）：NodeWarden v1.8.2 原生约定首位注册用户自动成为管理员，此后任意注册请求均强制校验管理员签发的有效邀请码（无邀请码返回拒绝）；可通过只读接口 `/web-bootstrap` 核验 `registrationInviteRequired` 为 `true` 且 `jwtUnsafeReason` 为 `null`。
  - `HIDE_WEB_VAULT`：改为按需选配文本变量（默认不启用）。开启值 `1` 后服务端网页前端与静态资源将统一返回 404 状态码，保留登录/同步/附件等客户端 API，但会直接阻断外部 Bitwarden Send 分享链接打开以及新设备的 PWA 安装与更新；仅当确认不使用 Send 对外分享且不需要新装 PWA 或网页查密时方启用 `1`。
- **网络入口与 Cloudflare Free WAF 策略**：绑定自定义域名（如 `vault.yourdomain.com`）并关闭默认 Workers 子域入口；鉴于 Cloudflare Free 仅提供 1 条基于客户端 IP、固定 10s 或 60s 窗口的 WAF 速率限制规则，将该唯一规则专用于 `/identity/connect/token` 登录认证端点；若配置地域自定义规则须同时放行日常开发代理常用出口国家/地区；严禁在该域名上启用 Cloudflare Access 交互式登录墙，以免阻断官方 Bitwarden 客户端协议请求。
- **高危 2FA 分层与反循环锁死设计**：普通日常账号 TOTP 可存于 NodeWarden；Cloudflare、GitHub、域名注册商、主邮箱与金融账户的 2FA 强制隔离至独立且经 Cure53 审计的开源跨端认证器 **Ente Auth**（启用端到端加密或离线模式）；同时将主密码、2FA 恢复码及上述根依赖账号与外部备份存储凭据独立制作离线根凭证应急包，严禁仅存于 NodeWarden 库内。
- **开发者密钥拆分边界**：云服务器密码、API Key、数据库密码及 SSH 私钥（NodeWarden v1.8.2 原生支持 SSH Key 条目类型）存于 NodeWarden；频繁变动的项目级应用环境配置采用 `SOPS + age` 在 Git 中做键值分离加密管理，密码库仅保管 `age` 私钥。
- **分层备份与审慎升级策略**：
  - 自动层：在 NodeWarden 云备份中心配置外部非 Cloudflare 的 WebDAV 或 S3 兼容存储定时增量备份，且仅填写最小权限凭据（应用密码或单桶受限子 Key）；明确其产出快照为 NodeWarden 自有结构，用于本实例灾难恢复，不能直接导入官方 Bitwarden。
  - 标准迁移兜底层：每季度以及每次新增或修改关键资产后，从官方 Bitwarden 客户端手动导出标准加密 JSON 或带密码 ZIP 至离线加密介质，确保随时可脱离 NodeWarden 迁往官方 Bitwarden 或自建 Vaultwarden。
  - 升级纪律：禁止不加审查地触发 GitHub Fork 同步自动发布；每次合并上游前人工检查 Release Notes 与提交差异并确认云备份成功。
- **跨平台客户端策略**：Windows、Linux、iOS、Android 与主流浏览器统一使用官方 Bitwarden 客户端以 Self-hosted 模式连接自定义域名；macOS 环境优先使用官方浏览器扩展，仅在未启用 `HIDE_WEB_VAULT=1` 时使用网页端 PWA 替代尚未完全验证的 macOS 原生桌面客户端。

## Testing Decisions

本工作区当前没有既有自动化测试代码或框架，所有验收严格遵循**仅验证外部可观测行为、不探测内部实现细节（如 D1 内部表结构或 Worker 内部代码状态）**的原则，围绕以下两个最高层接缝开展端到端验收：

### 接缝 1：线上自定义域名边缘边界（`https://vault.yourdomain.com` + 官方 Bitwarden 客户端 / HTTP 探测）
- **好的测试标准**：通过真实 HTTPS 端点响应、浏览器访问结果及官方客户端同步行为判定成败，无需访问 Cloudflare D1 控制台内部结构。
- **覆盖范围与验收项**：
  1. **入口与注册锁死**：自定义域名 HTTPS 正常响应；停用后的默认 Workers 子域不可访问；`/web-bootstrap` 返回 `jwtUnsafeReason` 为 `null` 且 `registrationInviteRequired` 为 `true`；向注册端点无邀请码提交请求被拒绝；登录流程强制触发 Login 2FA 校验。
  2. **Web Vault / Send / PWA 一致性**：若按策略保留网页端（未设 `HIDE_WEB_VAULT=1`），网页登录与外部浏览器无登录打开 Bitwarden Send 分享链接均正常、Mac 可安装 PWA；若选择纯客户端隐藏模式（`HIDE_WEB_VAULT=1`），网页根路径及静态资源返回 `404 Not Found`，同时官方客户端登录与同步 API 保持可用。
  3. **客户端端到端与平台边界**：官方客户端（桌面端、移动端与浏览器扩展）完成登录、密码条目增删改、附件上传下载（R2 或 KV 模式）、跨设备实时同步与断网离线缓存解密；验证首批条目导入不触发 Workers `Error 1102` 超时。
  4. **WAF 护栏**：在短时间窗口内高频探测 `/identity/connect/token` 确认触发 Cloudflare WAF 速率限制拦截；通过常用代理出口地区发起同步请求正常放行；确认未触发 Cloudflare Access 登录墙拦截官方客户端。

### 接缝 2：外部灾备与反锁死边界（外部 WebDAV/S3 目标存储 + 官方客户端导出文件 + 离线应急包 / Ente Auth）
- **好的测试标准**：在不假定服务端必然在线的前提下，直接检验外部存储产物、跨平台导出格式独立性与无密码库冷启动恢复能力。
- **覆盖范围与验收项**：
  1. **最小权限异地自动备份**：使用受限应用密码或单桶子 Key 配置云备份中心后手动触发一次备份，在外部 WebDAV/S3 目标存储中可直接观测到最新写入的加密备份产物（含 `db.json`、`manifest.json` 及 `attachments/`），且确认该凭据越权访问同账号其他存储桶或目录被拒绝。
  2. **标准格式可迁移性**：从官方 Bitwarden 客户端导出的标准加密 JSON（或带密码 ZIP）可被本地校验并在脱离当前 NodeWarden 实例的环境中独立识别/解析格式，满足随时迁出需求。
  3. **冷启动反锁死演练**：在**完全不打开任何 NodeWarden 客户端或网页端**的前提下，仅凭离线根凭证应急包与独立的 Ente Auth 应用，验证能够成功登录 Cloudflare 控制台、GitHub 账号、域名注册商与外部备份存储后台。

## Out of Scope

- **非 Cloudflare 托管方案**：独立租用 VPS、自有 NAS / 迷你主机部署 Vaultwarden + Cloudflare Tunnel、PikaPods 托管、Oracle Cloud Always Free，以及 Koyeb / Render / Hugging Face Spaces 等存在休眠或持久卷风险的免费 PaaS。
- **商业或云端 SaaS 主密码库**：Bitwarden 官方云（免费版或 $19.80/年 Premium）、1Password、Proton Pass、Apple 密码、Enpass、NordPass、Dashlane。
- **Cloudflare Containers + 原版 Vaultwarden**：需强制开通 Workers Paid（≥ $5/月起加按量计费）并外接托管 Postgres 数据库，性价比不符合零服务器零费用目标。
- **其他纯 Cloudflare 或本地优先替代底座**：`qaz741wsd856/warden-worker`（Rust）、KeePass + R2 WebDAV 作为主力库、已于 2025 年 6 月停更归档的 Buttercup，以及 Passbolt、AliasVault。
- **企业与复杂团队协作特性**：组织（Organizations）、多层级集合（Collections）、细粒度成员角色（RBAC）、企业目录同步、SSO 与 SCIM。
- **被禁止的运维与安全反模式**：把 Cloudflare / GitHub / 域名注册商等根依赖账号或其 2FA 的唯一副本仅存放在 NodeWarden 内；为密码库域名套用 Cloudflare Access 登录墙；盲目开启 GitHub Fork 自动同步而不审查上游变更。
- **专用云端 `.env` SaaS 与自研服务端代码**：Doppler、Infisical、Bitwarden Secrets Manager 等应用运行时密钥平台（高频 `.env` 仅约定用 `SOPS + age` 随 Git 管理，且不作为本次部署交付物），以及自行编写或魔改 Bitwarden 服务端核心源码。

## Further Notes

- **安全信任与审计现状**：NodeWarden 尚未经过独立第三方安全审计，高敏感账号必须严格执行“高危 2FA 隔离至 Ente Auth + 离线根凭证应急包 + 定期标准加密 JSON 导出”。
- **平台配额与客户端边界**：Cloudflare Workers Free 存在单次 10ms CPU 限制与 D1 单行约 2 MB 限制；macOS 原生桌面客户端官方标注尚未完全验证，需以浏览器扩展（或未隐藏网页端时的 PWA）为主。
- **网络波动应对**：中国大陆部分运营商或高峰时段直连 Cloudflare 免费线路可能出现延迟升高或丢包，依赖官方客户端的本地加密缓存可保证离线读取可用，执行写入同步或新设备登录时建议配合代理。
- **后续拆解建议**：若需将本 Spec 拆分为多轮可独立执行的工单（如基础设施与部署、WAF 加固、备份与反锁死演练），可在同一对话中运行 `/to-tickets` 继续拆解，或直接依据本 Spec 逐项落地实施。
