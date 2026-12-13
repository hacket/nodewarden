import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createServer } from 'node:http';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SCRIPT_PATH = fileURLToPath(new URL('./verify-nodewarden.mjs', import.meta.url));

/**
 * Run verify-nodewarden.mjs asynchronously so in-process mock HTTP servers stay responsive.
 * @param {string[]} args
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
async function runVerify(args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [SCRIPT_PATH, ...args], {
      timeout: 15_000,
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

/**
 * Start a configurable mock NodeWarden v1.8.2 HTTP server on 127.0.0.1:0.
 * @param {object} initialState
 */
async function startMockServer(initialState = {}) {
  const state = {
    hideWeb: false,
    jwtUnsafeReason: null,
    registrationInviteRequired: true,
    accessRedirect: false,
    registerStatus: null,
    rateLimitAfter: null,
    tokenCalls: 0,
    ...initialState,
  };

  const server = createServer((req, res) => {
    const reqUrl = new URL(req.url ?? '/', 'http://127.0.0.1');

    if (state.accessRedirect) {
      res.writeHead(302, {
        location: 'https://team.cloudflareaccess.com/cdn-cgi/access/login',
        server: 'cloudflare',
      });
      res.end();
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/api/config') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(JSON.stringify({ object: 'config', gitHash: 'nodewarden' }));
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/web-bootstrap') {
      res.writeHead(200, { 'content-type': 'application/json; charset=utf-8' });
      res.end(
        JSON.stringify({
          defaultKdfIterations: 600000,
          jwtUnsafeReason: state.jwtUnsafeReason,
          jwtSecretMinLength: 32,
          registrationInviteRequired: state.registrationInviteRequired,
        }),
      );
      return;
    }

    if (req.method === 'GET' && reqUrl.pathname === '/') {
      if (state.hideWeb) {
        res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
      } else {
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
        res.end('<!doctype html><html><title>NodeWarden</title></html>');
      }
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/api/accounts/register') {
      if (state.registerStatus !== null) {
        res.writeHead(state.registerStatus, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ message: 'mock override' }));
        return;
      }
      if (!req.headers.origin) {
        res.writeHead(403, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Forbidden origin' }));
        return;
      }
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ ErrorModel: { Message: 'Email, masterPasswordHash, and key are required' } }));
      return;
    }

    if (req.method === 'POST' && reqUrl.pathname === '/identity/connect/token') {
      state.tokenCalls += 1;
      if (state.rateLimitAfter !== null && state.tokenCalls > state.rateLimitAfter) {
        res.writeHead(429, { 'content-type': 'application/json' });
        res.end(JSON.stringify({ error: 'Too Many Requests' }));
        return;
      }
      res.writeHead(400, { 'content-type': 'application/json' });
      res.end(JSON.stringify({ error: 'invalid_grant' }));
      return;
    }

    res.writeHead(404);
    res.end('Not Found');
  });

  await new Promise((resolveListen) => server.listen(0, '127.0.0.1', resolveListen));
  const address = server.address();
  const baseUrl = `http://127.0.0.1:${address.port}`;
  return { server, state, baseUrl };
}

describe('verify-nodewarden.mjs', () => {
  const servers = [];

  after(async () => {
    await Promise.all(servers.map((srv) => new Promise((r) => srv.close(() => r()))));
  });

  it('--gen-secret generates a 64-character hex secret', async () => {
    const res = await runVerify(['--gen-secret']);
    assert.equal(res.code, 0);
    assert.match(res.stdout.trim(), /^[0-9a-f]{64}$/);
  });

  it('rejects non-https:// URL unless --allow-http is passed', async () => {
    const res = await runVerify(['--url', 'http://127.0.0.1:8787']);
    assert.equal(res.code, 1);
    assert.match(res.stderr, /https:\/\//);
  });

  it('passes on a healthy HIDE_WEB_VAULT=0 mock instance', async () => {
    const mock = await startMockServer({ hideWeb: false });
    servers.push(mock.server);
    const res = await runVerify(['--url', mock.baseUrl, '--allow-http', '--expect-hide-web', '0']);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /jwtUnsafeReason=null/);
    assert.match(res.stdout, /registrationInviteRequired=true/);
  });

  it('passes HIDE_WEB_VAULT=1 with --expect-hide-web 1 and fails with --expect-hide-web 0', async () => {
    const mock = await startMockServer({ hideWeb: true });
    servers.push(mock.server);

    const passRes = await runVerify(['--url', mock.baseUrl, '--allow-http', '--expect-hide-web', '1']);
    assert.equal(passRes.code, 0, passRes.stdout + passRes.stderr);

    const failRes = await runVerify(['--url', mock.baseUrl, '--allow-http', '--expect-hide-web', '0']);
    assert.equal(failRes.code, 1);
  });

  it('fails when jwtUnsafeReason is missing or too_short', async () => {
    const missingMock = await startMockServer({ jwtUnsafeReason: 'missing' });
    const shortMock = await startMockServer({ jwtUnsafeReason: 'too_short' });
    servers.push(missingMock.server, shortMock.server);

    const res1 = await runVerify(['--url', missingMock.baseUrl, '--allow-http']);
    assert.equal(res1.code, 1);
    assert.match(res1.stdout, /JWT_SECRET/);

    const res2 = await runVerify(['--url', shortMock.baseUrl, '--allow-http']);
    assert.equal(res2.code, 1);
    assert.match(res2.stdout, /too_short/);
  });

  it('fails when registrationInviteRequired is false (open registration takeover risk)', async () => {
    const mock = await startMockServer({ registrationInviteRequired: false });
    servers.push(mock.server);
    const res = await runVerify(['--url', mock.baseUrl, '--allow-http']);
    assert.equal(res.code, 1);
    assert.match(res.stdout, /registrationInviteRequired=false/);
  });

  it('fails loudly when Cloudflare Access login wall redirects requests', async () => {
    const mock = await startMockServer({ accessRedirect: true });
    servers.push(mock.server);
    const res = await runVerify(['--url', mock.baseUrl, '--allow-http']);
    assert.equal(res.code, 1);
    assert.match(res.stdout, /Cloudflare Access/);
  });

  it('fails when --workers-dev returns 200 and passes when it returns 404', async () => {
    const mainMock = await startMockServer();
    const activeWorkersDev = await startMockServer();
    const disabledWorkersDev = await startMockServer({ hideWeb: true });
    servers.push(mainMock.server, activeWorkersDev.server, disabledWorkersDev.server);

    const failRes = await runVerify([
      '--url', mainMock.baseUrl,
      '--allow-http',
      '--workers-dev', activeWorkersDev.baseUrl,
    ]);
    assert.equal(failRes.code, 1);

    const passRes = await runVerify([
      '--url', mainMock.baseUrl,
      '--allow-http',
      '--workers-dev', disabledWorkersDev.baseUrl,
    ]);
    assert.equal(passRes.code, 0, passRes.stdout + passRes.stderr);
  });

  it('verifies --test-rate-limit passes on HTTP 429 and fails when unlimited', async () => {
    const limitedMock = await startMockServer({ rateLimitAfter: 3 });
    const unlimitedMock = await startMockServer({ rateLimitAfter: null });
    servers.push(limitedMock.server, unlimitedMock.server);

    const passRes = await runVerify([
      '--url', limitedMock.baseUrl,
      '--allow-http',
      '--test-rate-limit',
      '--rate-limit-count', '6',
    ]);
    assert.equal(passRes.code, 0, passRes.stdout + passRes.stderr);
    assert.match(passRes.stdout, /HTTP 429/);

    const failRes = await runVerify([
      '--url', unlimitedMock.baseUrl,
      '--allow-http',
      '--test-rate-limit',
      '--rate-limit-count', '5',
    ]);
    assert.equal(failRes.code, 1);
  });
});
