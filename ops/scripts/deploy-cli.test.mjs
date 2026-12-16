import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SCRIPT_PATH = fileURLToPath(new URL('./deploy-cli.mjs', import.meta.url));

/**
 * Run deploy-cli.mjs with arguments.
 * @param {string[]} args
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
async function runDeployCli(args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [SCRIPT_PATH, ...args], {
      timeout: 20_000,
    });
    return { code: 0, stdout: String(stdout), stderr: String(stderr) };
  } catch (error) {
    return {
      code: typeof error.code === 'number' ? error.code : 1,
      stdout: String(error.stdout ?? ''),
      stderr: String(error.stderr ?? ''),
    };
  }
}

describe('deploy-cli.mjs', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'nw-deploy-cli-test-'));

  after(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('--help prints usage and exits 0', async () => {
    const res = await runDeployCli(['--help']);
    assert.equal(res.code, 0);
    assert.match(res.stdout, /--dry-run/);
  });

  it('rejects unsupported --mode values', async () => {
    const res = await runDeployCli(['--mode', 's3', '--dry-run']);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /r2 或 kv/);
  });

  it('--dry-run --mode r2 prints clone, install, build, deploy without mutating target dir', async () => {
    const missingTarget = join(workDir, 'r2-checkout');
    const res = await runDeployCli(['--dry-run', '--mode', 'r2', '--dir', missingTarget]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /git clone https:\/\/github\.com\/shuaiplus\/nodewarden\.git/);
    assert.match(res.stdout, /npm run deploy\b/);
    assert.match(res.stdout, /JWT_SECRET/);
  });

  it('--dry-run --mode kv prints deploy:kv command', async () => {
    const missingTarget = join(workDir, 'kv-checkout');
    const res = await runDeployCli(['--dry-run', '--mode', 'kv', '--dir', missingTarget]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /npm run deploy:kv/);
  });

  it('--dry-run --mode r2 defaults to current repo without git clone', async () => {
    const res = await runDeployCli(['--dry-run', '--mode', 'r2']);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.doesNotMatch(res.stdout, /git clone/);
    assert.match(res.stdout, /npm install/);
    assert.match(res.stdout, /npm run build/);
    assert.match(res.stdout, /(npm run deploy\b|wrangler deploy -c wrangler\.my\.toml)/);
  });

  it('--dry-run --mode r2 uses wrangler.my.toml when present in target dir', async () => {
    const dirWithLocalConfig = join(workDir, 'with-my-toml');
    mkdirSync(dirWithLocalConfig, { recursive: true });
    writeFileSync(join(dirWithLocalConfig, 'wrangler.my.toml'), 'name = "nodewarden"\n');

    const res = await runDeployCli(['--dry-run', '--mode', 'r2', '--dir', dirWithLocalConfig]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.doesNotMatch(res.stdout, /git clone/);
    assert.match(res.stdout, /npx --no-install wrangler deploy -c wrangler\.my\.toml/);
    assert.doesNotMatch(res.stdout, /npm run deploy\b/);
  });

  it('--dry-run --mode r2 uses npm run deploy when wrangler.my.toml is absent', async () => {
    const dirWithoutLocalConfig = join(workDir, 'without-my-toml');
    mkdirSync(dirWithoutLocalConfig, { recursive: true });

    const res = await runDeployCli(['--dry-run', '--mode', 'r2', '--dir', dirWithoutLocalConfig]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.doesNotMatch(res.stdout, /git clone/);
    assert.match(res.stdout, /npm run deploy\b/);
  });
});
