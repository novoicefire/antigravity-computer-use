// Computer Use 發行包建置腳本：收集純淨外掛檔案，產出標準 ZIP 與 SHA-256 校驗檔，供 GitHub Releases 使用。

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const EXCLUDED_DIRS = new Set([
  '.git',
  'dist',
  'node_modules',
  '__pycache__',
  '.pytest_cache',
  '.vscode',
  '.idea',
]);

const EXCLUDED_EXTENSIONS = ['.pyc', '.pyo', '.pyd', '.log', '.tmp'];

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let j = 0; j < 8; j++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c >>> 0;
  }
  return table;
})();

export function crc32(buffer) {
  let crc = 0xffffffff;
  for (let i = 0; i < buffer.length; i++) {
    crc = CRC32_TABLE[(crc ^ buffer[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function sha256Hex(buffer) {
  return createHash('sha256').update(buffer).digest('hex');
}

export function readPluginManifest(rootDir) {
  const manifestPath = join(rootDir, 'plugin.json');
  const raw = readFileSync(manifestPath, 'utf8').replace(/^\s*\/\/.*$/gm, '');
  return JSON.parse(raw);
}

export function collectReleaseFiles(rootDir) {
  const files = [];

  function walk(currentDir) {
    const entries = readdirSync(currentDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const fullPath = join(currentDir, entry.name);
      if (entry.isDirectory()) {
        if (EXCLUDED_DIRS.has(entry.name)) continue;
        walk(fullPath);
        continue;
      }
      if (!entry.isFile()) continue;
      const lower = entry.name.toLowerCase();
      if (lower === '.ds_store' || lower === 'thumbs.db' || lower === 'desktop.ini') continue;
      if (EXCLUDED_EXTENSIONS.some(ext => lower.endsWith(ext))) continue;

      const relPath = relative(rootDir, fullPath).replace(/\\/g, '/');
      files.push({ relPath, fullPath, data: readFileSync(fullPath) });
    }
  }

  walk(rootDir);
  return files;
}

export function createZipBuffer(entries, rootFolder = '') {
  const locals = [];
  const central = [];
  let offset = 0;
  const prefix = rootFolder ? `${rootFolder.replace(/\/+$/, '')}/` : '';

  for (const entry of entries) {
    const fileBytes = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data);
    const nameBytes = Buffer.from(`${prefix}${entry.relPath}`, 'utf8');
    const crc = crc32(fileBytes);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4);
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(0, 8); // STORE (0) for cross-tool zero-dependency compatibility
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(fileBytes.length, 18);
    localHeader.writeUInt32LE(fileBytes.length, 22);
    localHeader.writeUInt16LE(nameBytes.length, 26);
    localHeader.writeUInt16LE(0, 28);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(0, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(fileBytes.length, 20);
    centralHeader.writeUInt32LE(fileBytes.length, 24);
    centralHeader.writeUInt16LE(nameBytes.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    locals.push(localHeader, nameBytes, fileBytes);
    central.push(centralHeader, nameBytes);
    offset += localHeader.length + nameBytes.length + fileBytes.length;
  }

  const centralDir = Buffer.concat(central);
  const endRecord = Buffer.alloc(22);
  endRecord.writeUInt32LE(0x06054b50, 0);
  endRecord.writeUInt16LE(0, 4);
  endRecord.writeUInt16LE(0, 6);
  endRecord.writeUInt16LE(entries.length, 8);
  endRecord.writeUInt16LE(entries.length, 10);
  endRecord.writeUInt32LE(centralDir.length, 12);
  endRecord.writeUInt32LE(offset, 16);
  endRecord.writeUInt16LE(0, 20);

  return Buffer.concat([...locals, centralDir, endRecord]);
}

export function buildReleasePackage({ rootDir, outDir, expectedTag = '' } = {}) {
  const repoRoot = resolve(rootDir || join(dirname(fileURLToPath(import.meta.url)), '..'));
  const targetOutDir = resolve(outDir || join(repoRoot, 'dist'));
  const manifest = readPluginManifest(repoRoot);
  const version = String(manifest.version || '').trim();
  if (!version) {
    throw new Error('plugin.json 缺少 version 欄位');
  }
  if (expectedTag) {
    const cleanTag = String(expectedTag).trim().replace(/^refs\/tags\//, '').replace(/^v/, '');
    if (cleanTag !== version) {
      throw new Error(`Tag 版本 (${cleanTag}) 與 plugin.json 版本 (${version}) 不一致`);
    }
  }

  const files = collectReleaseFiles(repoRoot);
  const rootFolder = `computer-use-v${version}`;
  const zipName = `${rootFolder}.zip`;
  const shaName = `${zipName}.sha256`;
  const zipBuffer = createZipBuffer(files, rootFolder);
  const zipSha256 = sha256Hex(zipBuffer);

  mkdirSync(targetOutDir, { recursive: true });
  const zipPath = join(targetOutDir, zipName);
  const shaPath = join(targetOutDir, shaName);
  writeFileSync(zipPath, zipBuffer);
  writeFileSync(shaPath, `${zipSha256}  ${zipName}\n`, 'utf8');

  return {
    version,
    fileCount: files.length,
    zipName,
    zipPath,
    shaName,
    shaPath,
    sha256: zipSha256,
    bytes: zipBuffer.length,
  };
}

function parseCliArgs(argv) {
  let outDir = '';
  let expectedTag = '';
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === '--tag' && argv[i + 1]) {
      expectedTag = argv[++i];
    } else if (!arg.startsWith('-') && !outDir) {
      outDir = arg;
    }
  }
  return { outDir, expectedTag };
}

const isDirectRun = process.argv[1] && resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isDirectRun) {
  const { outDir, expectedTag } = parseCliArgs(process.argv.slice(2));
  const result = buildReleasePackage({ outDir: outDir || undefined, expectedTag });
  console.log(JSON.stringify(result, null, 2));
}
