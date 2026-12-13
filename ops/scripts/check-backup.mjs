#!/usr/bin/env node
/**
 * Seam 2 backup verification helper for Bitwarden standard encrypted JSON exports
 * and NodeWarden Cloud Backup Center snapshots (ZIP or unzipped manifest + db.json).
 * Never prints secret contents or ciphertexts.
 */

import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04];

/**
 * Print Chinese CLI usage instructions.
 */
function printHelp() {
  console.log(`
NodeWarden / Bitwarden 本地灾备校验工具（接缝 2 验收，不打印任何密文内容）

用法:
  node ops/scripts/check-backup.mjs --bitwarden-export <export.json>
  node ops/scripts/check-backup.mjs --nodewarden-backup-dir <backup-dir>
  node ops/scripts/check-backup.mjs --bitwarden-export <export.json> --nodewarden-backup-dir <backup-dir>

选项:
  -h, --help                          显示帮助信息
  --bitwarden-export <file.json>      校验官方 Bitwarden 客户端导出的加密 JSON 文件
  --nodewarden-backup-dir <dir>       校验 NodeWarden 云备份目录（支持 ZIP 归档或解压后的 manifest.json + db.json）
`.trim());
}

/**
 * Read and parse a JSON file safely without throwing unhandled errors.
 * @param {string} filePath
 * @returns {{ ok: true, data: any } | { ok: false, error: string }}
 */
function readJsonFile(filePath) {
  let raw;
  try {
    raw = readFileSync(filePath, 'utf8');
  } catch (error) {
    return { ok: false, error: error instanceof Error ? error.message : String(error) };
  }
  try {
    return { ok: true, data: JSON.parse(raw) };
  } catch (error) {
    return { ok: false, error: `JSON 解析失败 (${error instanceof Error ? error.message : String(error)})` };
  }
}

/**
 * Check whether a file starts with the standard PK\x03\x04 ZIP header.
 * @param {string} filePath
 * @returns {boolean}
 */
function hasZipMagicBytes(filePath) {
  const buf = Buffer.alloc(4);
  const fd = openSync(filePath, 'r');
  try {
    const bytesRead = readSync(fd, buf, 0, 4, 0);
    if (bytesRead < 4) return false;
    return ZIP_MAGIC.every((byte, idx) => buf[idx] === byte);
  } finally {
    closeSync(fd);
  }
}

/**
 * Verify a Bitwarden export JSON file is strictly encrypted and well-formed.
 * @param {string} rawPath
 * @returns {boolean}
 */
function verifyBitwardenExport(rawPath) {
  const filePath = resolve(rawPath);
  if (!existsSync(filePath)) {
    console.log(`[FAIL] Bitwarden 导出文件不存在: ${filePath}`);
    return false;
  }
  const parsed = readJsonFile(filePath);
  if (!parsed.ok) {
    console.log(`[FAIL] Bitwarden 导出文件读取失败: ${parsed.error}`);
    return false;
  }
  const data = parsed.data;
  if (!data || typeof data !== 'object' || Array.isArray(data)) {
    console.log('[FAIL] Bitwarden 导出文件顶层必须是 JSON 对象');
    return false;
  }
  if (data.encrypted !== true) {
    console.log('[FAIL] 安全警告：检测到未加密的明文 Bitwarden 导出文件 (encrypted !== true)！请立即删除并重新导出加密 JSON。');
    return false;
  }

  const hasAccountKeyMarker =
    typeof data.encKeyValidation_DO_NOT_EDIT === 'string' &&
    data.encKeyValidation_DO_NOT_EDIT.length > 0;
  const isPasswordProtected =
    data.passwordProtected === true &&
    data.kdfType !== undefined &&
    data.kdfType !== null &&
    typeof data.data === 'string' &&
    data.data.length > 0;
  const hasEncryptedItemsArray = Array.isArray(data.items);

  if (!hasAccountKeyMarker && !isPasswordProtected && !hasEncryptedItemsArray) {
    console.log('[FAIL] Bitwarden 加密导出文件缺少有效结构标识（encKeyValidation_DO_NOT_EDIT / passwordProtected+data / items）');
    return false;
  }

  const modeDesc = isPasswordProtected
    ? '带密码加密导出 (passwordProtected=true)'
    : hasAccountKeyMarker
      ? '账号密钥加密导出 (encKeyValidation_DO_NOT_EDIT)'
      : '加密条目导出';
  const countDesc = Array.isArray(data.items)
    ? `，条目数: ${data.items.length}`
    : '（整库密文块已封装，不展示条目明细）';

  console.log(`[PASS] Bitwarden 导出校验通过: encrypted=true，类型: ${modeDesc}${countDesc}`);
  return true;
}

/**
 * Validate optional NodeWarden attachment index if present.
 * @param {string} dirPath
 * @returns {boolean}
 */
function verifyOptionalAttachmentIndex(dirPath) {
  const indexPath = join(dirPath, 'attachments', '.nodewarden-attachment-index.v1.json');
  if (!existsSync(indexPath)) return true;

  const parsed = readJsonFile(indexPath);
  if (!parsed.ok) {
    console.log(`[FAIL] 附件索引文件损坏: ${parsed.error}`);
    return false;
  }
  const payload = parsed.data;
  if (
    !payload ||
    payload.version !== 1 ||
    !payload.blobs ||
    typeof payload.blobs !== 'object' ||
    Array.isArray(payload.blobs)
  ) {
    console.log('[FAIL] 附件索引文件结构无效（预期 version===1 且 blobs 为对象）');
    return false;
  }
  console.log(`[PASS] 附件增量索引校验通过 (version=1，记录数: ${Object.keys(payload.blobs).length})`);
  return true;
}

/**
 * Verify a NodeWarden backup directory (either unzipped manifest+db.json or .zip archives).
 * @param {string} rawDir
 * @returns {boolean}
 */
function verifyNodeWardenBackupDir(rawDir) {
  const dirPath = resolve(rawDir);
  if (!existsSync(dirPath)) {
    console.log(`[FAIL] NodeWarden 备份目录不存在: ${dirPath}`);
    return false;
  }
  let stat;
  try {
    stat = statSync(dirPath);
  } catch (error) {
    console.log(`[FAIL] 无法读取备份目录信息: ${error instanceof Error ? error.message : String(error)}`);
    return false;
  }
  if (!stat.isDirectory()) {
    console.log(`[FAIL] 指定路径不是目录: ${dirPath}`);
    return false;
  }

  const manifestPath = join(dirPath, 'manifest.json');
  const dbPath = join(dirPath, 'db.json');
  const hasUnzippedPair = existsSync(manifestPath) && existsSync(dbPath);

  const entries = readdirSync(dirPath, { withFileTypes: true });
  const zipFiles = entries
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.zip'))
    .map((entry) => join(dirPath, entry.name));

  if (!hasUnzippedPair && zipFiles.length === 0) {
    console.log('[FAIL] 备份目录中既未找到 manifest.json + db.json，也未找到任何 .zip 备份归档');
    return false;
  }

  let ok = true;

  if (hasUnzippedPair) {
    const manifestParsed = readJsonFile(manifestPath);
    const dbParsed = readJsonFile(dbPath);
    if (!manifestParsed.ok || !manifestParsed.data || typeof manifestParsed.data !== 'object' || Object.keys(manifestParsed.data).length === 0) {
      console.log(`[FAIL] manifest.json 无效或为空${manifestParsed.ok ? '' : `: ${manifestParsed.error}`}`);
      ok = false;
    } else if (!dbParsed.ok || !dbParsed.data || typeof dbParsed.data !== 'object' || Object.keys(dbParsed.data).length === 0) {
      console.log(`[FAIL] db.json 无效或为空${dbParsed.ok ? '' : `: ${dbParsed.error}`}`);
      ok = false;
    } else {
      console.log('[PASS] 解压态备份快照校验通过 (manifest.json 与 db.json 均为非空有效 JSON)');
    }
  }

  if (zipFiles.length > 0) {
    for (const zipPath of zipFiles) {
      const zipStat = statSync(zipPath);
      if (zipStat.size === 0 || !hasZipMagicBytes(zipPath)) {
        console.log(`[FAIL] ZIP 备份归档为空或头部魔数异常: ${zipPath}`);
        ok = false;
      }
    }
    if (ok) {
      console.log(`[PASS] ZIP 备份归档校验通过（共 ${zipFiles.length} 个有效 PK\\x03\\x04 归档文件）`);
    }
  }

  if (!verifyOptionalAttachmentIndex(dirPath)) {
    ok = false;
  }

  return ok;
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
        'bitwarden-export': { type: 'string' },
        'nodewarden-backup-dir': { type: 'string' },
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

  if (!values['bitwarden-export'] && !values['nodewarden-backup-dir']) {
    console.error('错误：请至少指定 --bitwarden-export 或 --nodewarden-backup-dir 之一；使用 --help 查看用法。');
    process.exitCode = 1;
    return;
  }

  let allPassed = true;
  if (values['bitwarden-export']) {
    allPassed = verifyBitwardenExport(values['bitwarden-export']) && allPassed;
  }
  if (values['nodewarden-backup-dir']) {
    allPassed = verifyNodeWardenBackupDir(values['nodewarden-backup-dir']) && allPassed;
  }

  if (!allPassed) {
    process.exitCode = 1;
  }
}

main();
