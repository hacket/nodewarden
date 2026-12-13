import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);
const SCRIPT_PATH = fileURLToPath(new URL('./check-backup.mjs', import.meta.url));

/**
 * Run check-backup.mjs with given arguments.
 * @param {string[]} args
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
async function runCheckBackup(args) {
  try {
    const { stdout, stderr } = await execFileAsync(process.execPath, [SCRIPT_PATH, ...args], {
      timeout: 10_000,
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

describe('check-backup.mjs', () => {
  const workDir = mkdtempSync(join(tmpdir(), 'nw-backup-test-'));

  after(() => {
    rmSync(workDir, { recursive: true, force: true });
  });

  it('passes for account-encrypted Bitwarden JSON without printing ciphertexts', async () => {
    const file = join(workDir, 'bw-account-encrypted.json');
    const secretSentinel = '2.fakeCipherTextShouldNeverBePrinted12345|hmac';
    writeFileSync(
      file,
      JSON.stringify({
        encrypted: true,
        encKeyValidation_DO_NOT_EDIT: secretSentinel,
        folders: [],
        items: [{ id: '1', name: secretSentinel }],
      }),
    );

    const res = await runCheckBackup(['--bitwarden-export', file]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /encrypted=true/);
    assert.doesNotMatch(res.stdout, /fakeCipherTextShouldNeverBePrinted12345/);
  });

  it('passes for password-protected Bitwarden JSON', async () => {
    const file = join(workDir, 'bw-password-protected.json');
    writeFileSync(
      file,
      JSON.stringify({
        encrypted: true,
        passwordProtected: true,
        salt: 'mock-salt',
        kdfType: 0,
        kdfIterations: 600000,
        encKeyValidation_DO_NOT_EDIT: '2.check|mac',
        data: '2.opaquePayloadNeverPrinted|mac',
      }),
    );

    const res = await runCheckBackup(['--bitwarden-export', file]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.doesNotMatch(res.stdout, /opaquePayloadNeverPrinted/);
  });

  it('fails loudly for unencrypted plaintext Bitwarden JSON', async () => {
    const file = join(workDir, 'bw-plaintext.json');
    writeFileSync(
      file,
      JSON.stringify({
        encrypted: false,
        items: [{ id: '1', name: 'Bank', login: { password: 'plaintext-password' } }],
      }),
    );

    const res = await runCheckBackup(['--bitwarden-export', file]);
    assert.equal(res.code, 1);
    assert.match(res.stdout, /未加密/);
    assert.doesNotMatch(res.stdout, /plaintext-password/);
  });

  it('passes for unzipped NodeWarden snapshot dir with manifest.json and db.json', async () => {
    const dir = join(workDir, 'unzipped-snapshot');
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'manifest.json'), JSON.stringify({ formatVersion: 1, createdAt: '2026-12-13T00:00:00Z' }));
    writeFileSync(join(dir, 'db.json'), JSON.stringify({ users: [{ id: 'u1' }], ciphers: [] }));

    const res = await runCheckBackup(['--nodewarden-backup-dir', dir]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
  });

  it('passes for NodeWarden remote ZIP dir with PK header and valid attachment index', async () => {
    const dir = join(workDir, 'remote-zip-backup');
    const attDir = join(dir, 'attachments');
    mkdirSync(attDir, { recursive: true });
    writeFileSync(join(dir, 'nodewarden-2026-12-13.zip'), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0x14, 0x00]));
    writeFileSync(
      join(attDir, '.nodewarden-attachment-index.v1.json'),
      JSON.stringify({
        version: 1,
        blobs: { 'cipher1/att1.bin': { sizeBytes: 128, updatedAt: '2026-12-13T00:00:00Z' } },
      }),
    );

    const res = await runCheckBackup(['--nodewarden-backup-dir', dir]);
    assert.equal(res.code, 0, res.stdout + res.stderr);
    assert.match(res.stdout, /PK\\x03\\x04/);
    assert.match(res.stdout, /记录数: 1/);
  });

  it('fails for missing, empty, or corrupt backup dir', async () => {
    const missingDir = join(workDir, 'does-not-exist');
    const res1 = await runCheckBackup(['--nodewarden-backup-dir', missingDir]);
    assert.equal(res1.code, 1);

    const emptyDir = join(workDir, 'empty-dir');
    mkdirSync(emptyDir, { recursive: true });
    const res2 = await runCheckBackup(['--nodewarden-backup-dir', emptyDir]);
    assert.equal(res2.code, 1);

    const corruptZipDir = join(workDir, 'corrupt-zip-dir');
    mkdirSync(corruptZipDir, { recursive: true });
    writeFileSync(join(corruptZipDir, 'bad.zip'), Buffer.from('NOT_A_ZIP_HEADER'));
    const res3 = await runCheckBackup(['--nodewarden-backup-dir', corruptZipDir]);
    assert.equal(res3.code, 1);
  });
});
