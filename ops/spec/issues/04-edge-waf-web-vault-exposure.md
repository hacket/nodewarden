# 04: 加固边缘 WAF 与收敛 Web Vault / Send / PWA 暴露面

**What to build:** 在不阻断官方 Bitwarden 客户端正常通信的前提下加固公网入口：将 Cloudflare Free 唯一一条 WAF 速率限制规则专用于 `/identity/connect/token` 端点，若启用地域访问控制则显式放行常用代理/VPN 出口地区，确认域名前未套用 Cloudflare Access 交互式登录墙，并依据自身对 Bitwarden Send 外链与 Mac PWA 的取舍落地 `HIDE_WEB_VAULT` 策略。

**Blocked by:** 03: 落地双轨异地灾备与冷启动恢复验证

**Status:** ready-for-agent

- [x] Cloudflare Free 唯一一条 WAF 速率限制规则（按客户端 IP 计数、10s 或 60s 窗口）已指向 `/identity/connect/token`，短时间高频请求超过阈值后返回限流拦截响应
- [ ] 若启用了地域自定义规则，经由常用开发代理或 VPN 出口地区发起的同步与访问请求均可正常放行、无误拦截
- [x] 域名未启用 Cloudflare Access 交互式登录墙，官方 Bitwarden 客户端所有协议接口通信正常
- [x] `HIDE_WEB_VAULT` 策略与实际使用场景端到端一致：若选择保留网页端（未设置或设为非 `1`），网页登录、未登录外部浏览器打开 Bitwarden Send 分享链接及 Mac 安装 PWA 均成功；若选择纯客户端隐藏模式（设为 `1`），网页根路径及静态资源返回 `404 Not Found` 且官方客户端登录、同步与附件接口保持可用
