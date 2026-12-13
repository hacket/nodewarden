#!/usr/bin/env node
/**
 * NodeWarden Cloudflare edge deployment & Seam 1 acceptance verification helper.
 * Zero external dependencies; aligned with upstream shuaiplus/nodewarden v1.8.2.
 */

import { randomBytes } from 'node:crypto';
import { parseArgs } from 'node:util';

const REQUEST_TIMEOUT_MS = 10_000;

/**
 * Print Chinese CLI usage instructions.
 */
function printHelp() {
  console.log(`
NodeWarden 边缘验收与密钥生成工具（零外部依赖，适配 v1.8.2）

用法:
  node ops/scripts/verify-nodewarden.mjs --gen-secret
  node ops/scripts/verify-nodewarden.mjs --url https://vault.yourdomain.com [选项]

选项:
  -h, --help                    显示帮助信息
  --gen-secret                  生成 64 位十六进制高熵随机字符串（替代 openssl rand -hex 32）
  --url <https://...>           待验收的 NodeWarden 自定义域名（默认要求 https://）
  --allow-http                  允许 http:// URL（仅用于本地 mock 测试）
  --workers-dev <https://...>   可选：原默认 *.workers.dev 地址，验证已停用（非 HTTP 200）
  --expect-hide-web <0|1>       预期 HIDE_WEB_VAULT 状态：0=保留网页端(默认)，1=隐藏网页端(404)
  --test-rate-limit             可选：向 /identity/connect/token 发送无效账号探测以验证 WAF 限流
  --rate-limit-count <N>        限流探测请求次数（默认 15，范围 1–100）

示例:
  node ops/scripts/verify-nodewarden.mjs --gen-secret
  node ops/scripts/verify-nodewarden.mjs --url https://vault.yourdomain.com --expect-hide-web 0
  node ops/scripts/verify-nodewarden.mjs --url https://vault.yourdomain.com --workers-dev https://nw.xxx.workers.dev --expect-hide-web 1 --test-rate-limit
`.trim());
}

/**
 * Validate and normalize an HTTP(S) URL.
 * @param {string} rawUrl
 * @param {boolean} requireHttps
 * @returns {URL}
 */
function parseTargetUrl(rawUrl, requireHttps) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error(`无效 URL: ${rawUrl}`);
  }
  if (requireHttps && parsed.protocol !== 'https:') {
    throw new Error(`自定义域名必须使用 https:// 协议（本地测试可加 --allow-http）: ${rawUrl}`);
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error(`URL 必须使用 http:// 或 https:// 协议: ${rawUrl}`);
  }
  return parsed;
}

/**
 * Execute fetch with manual redirect handling and timeout.
 * @param {string} url
 * @param {RequestInit} [init]
 * @returns {Promise<{ ok: true, response: Response, text: string } | { ok: false, error: Error }>}
 */
async function safeFetch(url, init = {}) {
  try {
    const response = await fetch(url, {
      ...init,
      redirect: 'manual',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    const text = await response.text();
    return { ok: true, response, text };
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error : new Error(String(error)) };
  }
}

/**
 * Detect whether an HTTP response was intercepted by Cloudflare Access.
 * @param {Response} response
 * @param {string} bodyText
 * @returns {boolean}
 */
function isCloudflareAccessWall(response, bodyText) {
  const location = (response.headers.get('location') ?? '').toLowerCase();
  if (location.includes('cloudflareaccess.com') || location.includes('/cdn-cgi/access')) {
    return true;
  }
  const server = (response.headers.get('server') ?? '').toLowerCase();
  const sample = bodyText.slice(0, 2000).toLowerCase();
  return (
    sample.includes('cloudflareaccess.com') ||
    (sample.includes('cloudflare access') && sample.includes('sign in')) ||
    (server.includes('cloudflare') && sample.includes('/cdn-cgi/access/'))
  );
}

/**
 * Check 1: Verify /api/config reachability, JSON schema, and absence of Cloudflare Access gate.
 * @param {URL} baseUrl
 * @returns {Promise<'pass' | 'fail'>}
 */
async function checkApiConfig(baseUrl) {
  const target = new URL('/api/config', baseUrl).toString();
  const res = await safeFetch(target);
  if (!res.ok) {
    console.log(`[FAIL] GET /api/config 请求失败: ${res.error.message}`);
    return 'fail';
  }
  const { response, text } = res;
  if (isCloudflareAccessWall(response, text)) {
    console.log(`[FAIL] 检测到 Cloudflare Access 登录墙拦截 (${response.status} -> ${response.headers.get('location') ?? 'Access UI'})；官方客户端无法兼容，请关闭 Access。`);
    return 'fail';
  }
  if (response.status !== 200) {
    console.log(`[FAIL] GET /api/config 返回非 200 状态: HTTP ${response.status}`);
    return 'fail';
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    console.log('[FAIL] GET /api/config 返回 HTTP 200 但响应体不是有效 JSON');
    return 'fail';
  }
  if (!data || data.object !== 'config') {
    console.log(`[FAIL] GET /api/config 响应缺少 object==="config" 标识`);
    return 'fail';
  }
  console.log('[PASS] GET /api/config 返回 HTTP 200 合法 config JSON，且未检测到 Cloudflare Access 登录墙');
  return 'pass';
}

/**
 * Check 2: Verify /web-bootstrap reports strong JWT_SECRET and invite-locked registration.
 * @param {URL} baseUrl
 * @returns {Promise<'pass' | 'fail'>}
 */
async function checkWebBootstrap(baseUrl) {
  const target = new URL('/web-bootstrap', baseUrl).toString();
  const res = await safeFetch(target);
  if (!res.ok) {
    console.log(`[FAIL] GET /web-bootstrap 请求失败: ${res.error.message}`);
    return 'fail';
  }
  const { response, text } = res;
  if (isCloudflareAccessWall(response, text)) {
    console.log(`[FAIL] GET /web-bootstrap 被 Cloudflare Access 登录墙拦截 (${response.status})`);
    return 'fail';
  }
  if (response.status !== 200) {
    console.log(`[FAIL] GET /web-bootstrap 返回非 200 状态: HTTP ${response.status}`);
    return 'fail';
  }
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    console.log('[FAIL] GET /web-bootstrap 返回 HTTP 200 但响应体不是有效 JSON');
    return 'fail';
  }

  let ok = true;
  if (data.jwtUnsafeReason !== null) {
    console.log(`[FAIL] JWT_SECRET 未通过安全校验: jwtUnsafeReason=${JSON.stringify(data.jwtUnsafeReason)}（请确认已在 Runtime variables and secrets 中配置 ≥32 位的 Secret）`);
    ok = false;
  } else {
    console.log('[PASS] GET /web-bootstrap 确认 jwtUnsafeReason=null（JWT_SECRET 已安全配置）');
  }

  if (data.registrationInviteRequired !== true) {
    console.log(`[FAIL] 注册尚未自动锁死: registrationInviteRequired=${JSON.stringify(data.registrationInviteRequired)}（当前实例无管理员且仍允许任何人抢注首个账号，请立即完成首个管理员注册！）`);
    ok = false;
  } else {
    console.log('[PASS] GET /web-bootstrap 确认 registrationInviteRequired=true（公开注册已由邀请码机制自动锁死）');
  }

  return ok ? 'pass' : 'fail';
}

/**
 * Check 3: Verify GET / matches expected HIDE_WEB_VAULT setting.
 * @param {URL} baseUrl
 * @param {'0' | '1'} expectHideWeb
 * @returns {Promise<'pass' | 'fail'>}
 */
async function checkWebVaultVisibility(baseUrl, expectHideWeb) {
  const target = new URL('/', baseUrl).toString();
  const res = await safeFetch(target);
  if (!res.ok) {
    console.log(`[FAIL] GET / 请求失败: ${res.error.message}`);
    return 'fail';
  }
  const { response, text } = res;
  if (isCloudflareAccessWall(response, text)) {
    console.log(`[FAIL] GET / 被 Cloudflare Access 登录墙拦截 (${response.status})`);
    return 'fail';
  }
  const contentType = (response.headers.get('content-type') ?? '').toLowerCase();
  if (expectHideWeb === '1') {
    if (response.status === 404) {
      console.log('[PASS] HIDE_WEB_VAULT=1 符合预期：GET / 返回 HTTP 404（网页前端已隐藏，API 正常）');
      return 'pass';
    }
    console.log(`[FAIL] 预期 HIDE_WEB_VAULT=1（GET / 应返回 404），实际返回 HTTP ${response.status}`);
    return 'fail';
  }

  if (response.status === 200 && contentType.includes('text/html')) {
    console.log('[PASS] HIDE_WEB_VAULT=0 符合预期：GET / 返回 HTTP 200 text/html（网页端、Send 外链与 Mac PWA 就绪）');
    return 'pass';
  }
  console.log(`[FAIL] 预期保留 Web Vault（GET / 返回 200 text/html），实际 HTTP ${response.status} (${contentType || 'unknown'})`);
  return 'fail';
}

/**
 * Check 4: Verify optional default *.workers.dev URL is disabled.
 * @param {URL} workersDevUrl
 * @returns {Promise<'pass' | 'fail'>}
 */
async function checkWorkersDevDisabled(workersDevUrl) {
  const res = await safeFetch(workersDevUrl.toString());
  if (!res.ok) {
    console.log(`[PASS] 默认 *.workers.dev 入口不可达 (${res.error.message})`);
    return 'pass';
  }
  if (res.response.status === 200) {
    console.log('[FAIL] 默认 *.workers.dev 入口仍返回 HTTP 200，请在 Cloudflare 控制台停用该默认路由');
    return 'fail';
  }
  console.log(`[PASS] 默认 *.workers.dev 入口已拦截/不可用 (HTTP ${res.response.status})`);
  return 'pass';
}

/**
 * Check 5: Safe same-origin probe on POST /api/accounts/register with empty JSON {}.
 * Empty payload guarantees no user can ever be created while verifying the endpoint rejects with 400 or 403.
 * @param {URL} baseUrl
 * @returns {Promise<'pass' | 'fail'>}
 */
async function checkSameOriginRegisterGuard(baseUrl) {
  const target = new URL('/api/accounts/register', baseUrl).toString();
  const res = await safeFetch(target, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      origin: baseUrl.origin,
    },
    body: '{}',
  });
  if (!res.ok) {
    console.log(`[FAIL] POST /api/accounts/register 探测请求失败: ${res.error.message}`);
    return 'fail';
  }
  const { response, text } = res;
  if (isCloudflareAccessWall(response, text)) {
    console.log(`[FAIL] POST /api/accounts/register 被 Cloudflare Access 登录墙拦截 (${response.status})`);
    return 'fail';
  }
  const snippet = text.replace(/\s+/g, ' ').slice(0, 140);
  if (response.status === 400 || response.status === 403) {
    console.log(`[PASS] 同源空载荷注册探测按预期被拒 (POST /api/accounts/register 返回 HTTP ${response.status}: ${snippet})`);
    return 'pass';
  }
  console.log(`[FAIL] POST /api/accounts/register 空载荷探测返回异常状态 HTTP ${response.status}${snippet ? ` (${snippet})` : ''}`);
  return 'fail';
}

/**
 * Check 6: Opt-in rapid invalid-credential probes to POST /identity/connect/token to verify WAF rate limiting.
 * Uses a nonexistent dummy account so no real account lockout can occur.
 * @param {URL} baseUrl
 * @param {number} count
 * @returns {Promise<'pass' | 'fail'>}
 */
async function checkWafRateLimit(baseUrl, count) {
  const target = new URL('/identity/connect/token', baseUrl).toString();
  const body = new URLSearchParams({
    grant_type: 'password',
    username: 'waf-probe-nonexistent@invalid.example',
    password: 'invalid-probe-password-do-not-use',
    scope: 'api offline_access',
    client_id: 'web',
  }).toString();

  const statusCounts = new Map();
  let errorCount = 0;

  for (let i = 0; i < count; i += 1) {
    const res = await safeFetch(target, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    if (!res.ok) {
      errorCount += 1;
      continue;
    }
    const code = res.response.status;
    statusCounts.set(code, (statusCounts.get(code) ?? 0) + 1);
  }

  const summary = [...statusCounts.entries()]
    .map(([code, n]) => `HTTP ${code} x${n}`)
    .concat(errorCount > 0 ? [`ERR x${errorCount}`] : [])
    .join(', ');

  if ((statusCounts.get(429) ?? 0) > 0 || (statusCounts.get(403) ?? 0) > 0) {
    console.log(`[PASS] /identity/connect/token 触发 WAF 限流拦截 (${summary})`);
    return 'pass';
  }
  console.log(`[FAIL] 发送 ${count} 次快速探测后未观察到 HTTP 429/403 限流响应 (${summary || '无响应'})；请检查 Cloudflare WAF 限流阈值与窗口设置`);
  return 'fail';
}

/**
 * Entry point.
 */
async function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        help: { type: 'boolean', short: 'h', default: false },
        'gen-secret': { type: 'boolean', default: false },
        url: { type: 'string' },
        'allow-http': { type: 'boolean', default: false },
        'workers-dev': { type: 'string' },
        'expect-hide-web': { type: 'string', default: '0' },
        'test-rate-limit': { type: 'boolean', default: false },
        'rate-limit-count': { type: 'string', default: '15' },
      },
      strict: true,
    }));
  } catch (error) {
    console.error(`参数错误：${error instanceof Error ? error.message : String(error)}\n使用 --help 查看用法。`);
    process.exitCode = 1;
    return;
  }

  if (values.help) {
    printHelp();
    return;
  }

  if (values['gen-secret']) {
    const secret = randomBytes(32).toString('hex');
    console.log(secret);
    console.error('# 注意：以上为 64 位高熵随机密钥，请粘贴到 Cloudflare Worker 的 Runtime Secret (JWT_SECRET)，切勿明文提交至 Git。');
    return;
  }

  if (!values.url) {
    console.error('错误：请提供 --url <https://vault.yourdomain.com>，或使用 --gen-secret / --help。');
    process.exitCode = 1;
    return;
  }

  const expectHideWeb = values['expect-hide-web'];
  if (expectHideWeb !== '0' && expectHideWeb !== '1') {
    console.error(`错误：--expect-hide-web 仅支持 0 或 1，收到: ${expectHideWeb}`);
    process.exitCode = 1;
    return;
  }

  const rateLimitCount = Number.parseInt(values['rate-limit-count'], 10);
  if (!Number.isInteger(rateLimitCount) || rateLimitCount < 1 || rateLimitCount > 100) {
    console.error(`错误：--rate-limit-count 必须为 1–100 的整数，收到: ${values['rate-limit-count']}`);
    process.exitCode = 1;
    return;
  }

  let baseUrl;
  let workersDevUrl = null;
  try {
    baseUrl = parseTargetUrl(values.url, !values['allow-http']);
    if (values['workers-dev']) {
      workersDevUrl = parseTargetUrl(values['workers-dev'], false);
    }
  } catch (error) {
    console.error(`错误：${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
    return;
  }

  console.log(`开始验收目标: ${baseUrl.origin} (预期 HIDE_WEB_VAULT=${expectHideWeb})\n`);

  const results = [];
  results.push(await checkApiConfig(baseUrl));
  results.push(await checkWebBootstrap(baseUrl));
  results.push(await checkWebVaultVisibility(baseUrl, expectHideWeb));
  if (workersDevUrl) {
    results.push(await checkWorkersDevDisabled(workersDevUrl));
  }
  results.push(await checkSameOriginRegisterGuard(baseUrl));
  if (values['test-rate-limit']) {
    results.push(await checkWafRateLimit(baseUrl, rateLimitCount));
  }

  const failures = results.filter((r) => r === 'fail').length;
  console.log(`\n汇总: 通过 ${results.length - failures}/${results.length} 项，失败 ${failures} 项。`);
  if (failures > 0) {
    process.exitCode = 1;
  }
}

await main();
