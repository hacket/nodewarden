#!/usr/bin/env node
/**
 * Optional CLI deployment helper for shuaiplus/nodewarden on Cloudflare Workers (Option B).
 * Supports safe --dry-run planning and pre-flight auth checks before running Wrangler.
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const UPSTREAM_REPO_URL = 'https://github.com/shuaiplus/nodewarden.git';
const PREFLIGHT_TIMEOUT_MS = 15_000;
const DEPLOY_TIMEOUT_MS = 300_000;

/**
 * Print Chinese CLI usage instructions.
 */
function printHelp() {
  console.log(`
NodeWarden CLI 部署辅助脚本（方案 B 可选工具）

用法:
  node ops/scripts/deploy-cli.mjs [--mode r2|kv] [--dir .] [--dry-run]

选项:
  -h, --help           显示帮助信息
  --mode <r2|kv>       存储模式：r2=10GB对象存储需绑卡(默认)，kv=1GB免绑卡
  --dir <path>         目标 NodeWarden 仓库目录（默认 .，若目录不存在则自动克隆）
  --dry-run            只检查本地环境并打印待执行命令，不做任何修改或部署

前置要求（实际部署时）:
  1. 若需 Fork/同步个人仓库，先在终端运行: gh auth login
  2. 部署至 Cloudflare 前先在终端运行: npx wrangler login
`.trim());
}

/**
 * Run a non-interactive command synchronously with timeout.
 * @param {string} cmd
 * @param {string[]} args
 * @param {string} [cwd]
 * @param {boolean} [passthrough]
 * @returns {{ ok: boolean, status: number | null, stdout: string, stderr: string }}
 */
function runCommand(cmd, args, cwd = process.cwd(), passthrough = false, timeout = PREFLIGHT_TIMEOUT_MS) {
  const result = spawnSync(cmd, args, {
    cwd,
    encoding: 'utf8',
    timeout,
    shell: process.platform === 'win32',
    stdio: passthrough ? 'inherit' : 'pipe',
  });
  return {
    ok: !result.error && result.status === 0,
    status: result.status,
    stdout: String(result.stdout ?? ''),
    stderr: String(result.stderr ?? ''),
  };
}

/**
 * Check availability of a CLI executable on PATH.
 * @param {string} cmd
 * @returns {boolean}
 */
function isCommandAvailable(cmd) {
  const probe = process.platform === 'win32' ? 'where' : 'which';
  return runCommand(probe, [cmd]).ok;
}

/**
 * Build the ordered list of deployment commands for a given mode and target directory.
 * @param {'r2' | 'kv'} mode
 * @param {string} targetDir
 * @returns {Array<{ label: string, cmd: string, args: string[], cwd: string }>}
 */
function buildDeployPlan(mode, targetDir) {
  const steps = [];
  if (!existsSync(targetDir)) {
    steps.push({
      label: '克隆上游 shuaiplus/nodewarden 仓库',
      cmd: 'git',
      args: ['clone', UPSTREAM_REPO_URL, targetDir],
      cwd: process.cwd(),
    });
  }
  const hasLocalConfig = mode === 'r2' && existsSync(join(targetDir, 'wrangler.my.toml'));
  steps.push(
    { label: '安装项目依赖', cmd: 'npm', args: ['install'], cwd: targetDir },
    { label: '构建 Web Vault 前端资源', cmd: 'npm', args: ['run', 'build'], cwd: targetDir },
    hasLocalConfig
      ? {
          label: '部署至 Cloudflare Workers (R2 模式，使用本地 wrangler.my.toml)',
          cmd: 'npx',
          args: ['--no-install', 'wrangler', 'deploy', '-c', 'wrangler.my.toml'],
          cwd: targetDir,
        }
      : {
          label: `部署至 Cloudflare Workers (${mode.toUpperCase()} 模式)`,
          cmd: 'npm',
          args: ['run', mode === 'kv' ? 'deploy:kv' : 'deploy'],
          cwd: targetDir,
        },
  );
  return steps;
}

/**
 * Check whether current Node.js version satisfies upstream NodeWarden engine baselines.
 * Upstream package.json specifies: "^22.23.4 || ^24.22.1 || ^26.12.1".
 * @param {string} rawVersion
 * @returns {{ ok: boolean, current: string, detail: string }}
 */
function checkNodeEngine(rawVersion) {
  const clean = rawVersion.replace(/^v/, '');
  const parts = clean.split('.').map((n) => Number.parseInt(n, 10));
  const [major = 0, minor = 0, patch = 0] = parts;
  const ok =
    (major === 22 && (minor > 23 || (minor === 23 && patch >= 4))) ||
    (major === 24 && (minor > 22 || (minor === 22 && patch >= 1))) ||
    (major === 26 && (minor > 12 || (minor === 12 && patch >= 1))) ||
    major > 26;
  return {
    ok,
    current: rawVersion,
    detail: ok
      ? `满足上游要求 (${rawVersion})`
      : `当前 ${rawVersion} 低于上游声明 (^22.23.4 || ^24.22.1 || ^26.12.1)，本地 CLI 构建建议先升级 Node.js`,
  };
}

/**
 * Print environment diagnostics and deployment reminder.
 * @param {{ git: boolean, node: boolean, nodeEngine: { ok: boolean, detail: string }, npm: boolean, gh: boolean, ghAuthed: boolean, wranglerInstalled: boolean }} envCheck
 * @param {'r2' | 'kv'} mode
 * @param {string} targetDir
 */
function printDryRunReport(envCheck, mode, targetDir) {
  console.log(`[DRY-RUN] 模式: ${mode.toUpperCase()} | 目标目录: ${targetDir}\n`);
  console.log('本地工具预检:');
  console.log(`  - git     : ${envCheck.git ? '已安装' : '缺失'}`);
  console.log(`  - node    : ${envCheck.node ? `已安装 (${envCheck.nodeEngine.detail})` : '缺失'}`);
  console.log(`  - npm     : ${envCheck.npm ? '已安装' : '缺失'}`);
  console.log(`  - gh      : ${envCheck.gh ? (envCheck.ghAuthed ? '已安装且已登录' : '已安装但未登录 (如需 Fork/管理仓库请运行: gh auth login)') : '未安装（非纯 Wrangler 部署必需）'}`);
  console.log(`  - wrangler: ${envCheck.wranglerInstalled ? '已全局安装' : '未全局安装（正式执行前请运行 npx wrangler login，并由项目依赖提供 wrangler）'}`);

  const plan = buildDeployPlan(mode, targetDir);
  console.log('\n将按顺序执行以下操作（本次 dry-run 未做任何修改）:');
  plan.forEach((step, idx) => {
    console.log(`  ${idx + 1}. ${step.label}`);
    console.log(`     ${step.cmd} ${step.args.join(' ')}   (cwd: ${step.cwd})`);
  });

  console.log(`
部署后必须配置 Runtime Secret（切勿设为 Build 变量）:
  1. 生成密钥: node ops/scripts/verify-nodewarden.mjs --gen-secret
  2. 写入密钥: cd ${targetDir} && npx wrangler secret put JWT_SECRET
  3. 绑定自有域名、停用 *.workers.dev、立即访问自定义域名抢注首个管理员并核验 /web-bootstrap
`.trim());
}

/**
 * Entry point.
 */
function main() {
  let values;
  try {
    ({ values } = parseArgs({
      options: {
        help: { type: 'boolean', short: 'h', default: false },
        mode: { type: 'string', default: 'r2' },
        dir: { type: 'string', default: '.' },
        'dry-run': { type: 'boolean', default: false },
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

  const mode = values.mode;
  if (mode !== 'r2' && mode !== 'kv') {
    console.error(`错误：--mode 仅支持 r2 或 kv，收到: ${mode}`);
    process.exitCode = 1;
    return;
  }

  const targetDir = resolve(values.dir);
  const envCheck = {
    git: isCommandAvailable('git'),
    node: isCommandAvailable('node'),
    nodeEngine: checkNodeEngine(process.version),
    npm: isCommandAvailable('npm'),
    gh: isCommandAvailable('gh'),
    ghAuthed: false,
    wranglerInstalled: isCommandAvailable('wrangler'),
  };
  if (envCheck.gh) {
    envCheck.ghAuthed = runCommand('gh', ['auth', 'status']).ok;
  }

  if (values['dry-run']) {
    printDryRunReport(envCheck, mode, targetDir);
    return;
  }

  if (!envCheck.git || !envCheck.node || !envCheck.npm) {
    console.error('错误：缺少必要基础工具（git / node / npm），请先安装后重试。');
    process.exitCode = 1;
    return;
  }
  if (!envCheck.nodeEngine.ok) {
    console.log(`[WARN] ${envCheck.nodeEngine.detail}`);
  }
  if (envCheck.gh && !envCheck.ghAuthed) {
    console.log('[WARN] 检测到 gh 尚未登录；如后续需要通过 CLI 管理个人 GitHub Fork，请运行: gh auth login');
  }

  const wranglerCheck = runCommand('npx', ['--no-install', 'wrangler', 'whoami'], existsSync(targetDir) ? targetDir : process.cwd());
  if (!wranglerCheck.ok) {
    console.error('错误：Wrangler 尚未登录或未就绪，请先在终端完成 Cloudflare OAuth 授权：\n  npx wrangler login\n登录成功后再重新执行本脚本。');
    process.exitCode = 1;
    return;
  }

  const steps = buildDeployPlan(mode, targetDir);
  for (const step of steps) {
    console.log(`\n==> ${step.label}...`);
    const res = runCommand(step.cmd, step.args, step.cwd, true, DEPLOY_TIMEOUT_MS);
    if (!res.ok) {
      console.error(`失败：${step.label} 退出码 ${res.status ?? 'unknown'}`);
      process.exitCode = 1;
      return;
    }
  }

  console.log('\n部署完成！请立即配置 JWT_SECRET Runtime Secret：');
  console.log('  node ops/scripts/verify-nodewarden.mjs --gen-secret');
  console.log(`  cd ${targetDir} && npx wrangler secret put JWT_SECRET`);
}

main();
