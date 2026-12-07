// Antigravity 啟動捷徑修補與還原模組：比照 Agy Powertools 自動為 Windows .lnk 捷徑補上 --remote-debugging-port=0，
// 並於卸載時安全還原（若偵測到 agy-powertools 仍在安裝狀態則保留共用除錯參數，避免互相破壞）。

import { existsSync, openSync, readFileSync, readSync, closeSync } from 'node:fs';
import { execFile, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';
import { promisify } from 'node:util';
import { atomicWriteJson, getAntigravityDevToolsPortFile, getPluginDataDir } from './settings.mjs';

const execFileAsync = promisify(execFile);

export const DEBUG_FLAG = '--remote-debugging-port=0';
const HAS_DEBUG_RE = /(?:^|\s)--remote-debugging-port(?:=\S+|\s+\d+|\b)/i;
const STRIP_DEBUG_RE = /(?:^|\s+)--remote-debugging-port=0(?=\s|$)/gi;

export function injectDebugArg(args = '') {
  const trimmed = String(args || '').trim();
  if (HAS_DEBUG_RE.test(trimmed)) return trimmed;
  return trimmed ? `${trimmed} ${DEBUG_FLAG}` : DEBUG_FLAG;
}

export function removeDebugArg(args = '') {
  return String(args || '').replace(STRIP_DEBUG_RE, ' ').replace(/\s{2,}/g, ' ').trim();
}

function getLauncherStatePath(dataDir = getPluginDataDir()) {
  return join(dataDir, 'launcher-state.json');
}

function readLauncherState(dataDir = getPluginDataDir()) {
  const p = getLauncherStatePath(dataDir);
  try {
    if (existsSync(p)) return JSON.parse(readFileSync(p, 'utf8'));
  } catch {}
  return { patchedShortcuts: [] };
}

function containsFoldedBytes(buf, lowerAsciiToken, stride = 1) {
  const len = lowerAsciiToken.length;
  if (!len || buf.length < len * stride) return false;
  const maxStart = buf.length - len * stride;
  for (let i = 0; i <= maxStart; i++) {
    let ok = true;
    for (let j = 0; j < len; j++) {
      const idx = i + j * stride;
      if (stride === 2 && buf[idx + 1] !== 0) { ok = false; break; }
      let byte = buf[idx];
      if (byte >= 65 && byte <= 90) byte += 32;
      if (byte !== lowerAsciiToken.charCodeAt(j)) { ok = false; break; }
    }
    if (ok) return true;
  }
  return false;
}

function inspectShortcutBytes(filePath) {
  try {
    const fd = openSync(filePath, 'r');
    try {
      const chunk = Buffer.allocUnsafe(128 * 1024);
      const bytesRead = readSync(fd, chunk, 0, chunk.length, 0);
      const buf = chunk.subarray(0, bytesRead);
      const has = token => containsFoldedBytes(buf, token, 1) || containsFoldedBytes(buf, token, 2);
      const nameMatches = /antigravity/i.test(basename(filePath));
      return {
        isAntigravity: nameMatches || has('antigravity.exe'),
        hasDebugFlag: has('--remote-debugging-port'),
      };
    } finally {
      closeSync(fd);
    }
  } catch {
    return { isAntigravity: false, hasDebugFlag: false };
  }
}

export function isAgyPowertoolsInstalled(home = homedir()) {
  return existsSync(join(home, '.gemini', 'config', 'plugins', 'agy-powertools', 'plugin.json'));
}

export function isAntigravityCdpActive(options = {}) {
  const portFile = getAntigravityDevToolsPortFile(options);
  if (!existsSync(portFile)) return { active: false, port: null, portFile };
  try {
    const lines = readFileSync(portFile, 'utf8').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const port = Number(lines[0]);
    if (Number.isInteger(port) && port > 0 && port <= 65535) {
      return { active: true, port, portFile };
    }
  } catch {}
  return { active: false, port: null, portFile };
}

function getShortcutSearchDirs({ env = process.env, home = homedir() } = {}) {
  const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
  const publicDir = env.PUBLIC || 'C:\\Users\\Public';
  return [
    join(home, 'Desktop'),
    join(publicDir, 'Desktop'),
    join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs'),
    join(appData, 'Microsoft', 'Internet Explorer', 'Quick Launch', 'User Pinned', 'TaskBar'),
  ].filter(d => d && existsSync(d));
}

export async function patchAntigravityShortcuts({ env = process.env, home = homedir(), dataDir = getPluginDataDir() } = {}) {
  if (process.platform !== 'win32') {
    return { ok: false, patched: [], skipped: [], reason: 'windows-only' };
  }

  const dirs = getShortcutSearchDirs({ env, home });
  if (!dirs.length) return { ok: true, patched: [], skipped: [], alreadyPatched: [] };

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$dirs = $env:CU_SHORTCUT_DIRS -split ';' | Where-Object { $_ -and (Test-Path $_) }
$shell = New-Object -ComObject WScript.Shell
$results = @()
foreach ($dir in $dirs) {
  Get-ChildItem -Path $dir -Filter '*.lnk' -Recurse -ErrorAction SilentlyContinue | ForEach-Object {
    try {
      $sc = $shell.CreateShortcut($_.FullName)
      $target = [string]$sc.TargetPath
      if ($target -match 'Antigravity\\.exe$') {
        $argsStr = [string]$sc.Arguments
        if ($argsStr -notmatch '(^|\\s)--remote-debugging-port(=\\S+|\\s+\\d+|\\b)') {
          $sc.Arguments = if ($argsStr.Trim()) { "$($argsStr.Trim()) --remote-debugging-port=0" } else { "--remote-debugging-port=0" }
          $sc.Save()
          $results += [PSCustomObject]@{ path = $_.FullName; action = 'patched'; oldArgs = $argsStr }
        } else {
          $results += [PSCustomObject]@{ path = $_.FullName; action = 'already' }
        }
      }
    } catch {}
  }
}
$results | ConvertTo-Json -Compress -Depth 3
`;

  let stdout;
  try {
    ({ stdout } = await execFileAsync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
      env: { ...process.env, CU_SHORTCUT_DIRS: dirs.join(';') },
    }));
  } catch (error) {
    return { ok: false, patched: [], alreadyPatched: [], error: error.stderr || error.message || 'powershell-failed' };
  }

  let rows = [];
  try {
    const out = (stdout || '').trim();
    if (out) {
      const parsed = JSON.parse(out);
      rows = Array.isArray(parsed) ? parsed : [parsed];
    }
  } catch {}

  const patched = rows.filter(r => r.action === 'patched').map(r => r.path);
  const alreadyPatched = rows.filter(r => r.action === 'already').map(r => r.path);

  if (patched.length > 0) {
    const prev = readLauncherState(dataDir);
    const merged = [...new Set([...(prev.patchedShortcuts || []), ...patched])];
    try {
      atomicWriteJson(getLauncherStatePath(dataDir), {
        updatedAt: Date.now(),
        patchedShortcuts: merged,
      });
    } catch {}
  }

  return {
    ok: true,
    patched,
    alreadyPatched,
    totalFound: rows.length,
  };
}

export function restoreAntigravityShortcuts({ home = homedir(), dataDir = getPluginDataDir(), force = false } = {}) {
  if (process.platform !== 'win32') return { ok: true, restored: [], skipped: true, reason: 'windows-only' };
  if (!force && isAgyPowertoolsInstalled(home)) {
    return {
      ok: true,
      restored: [],
      skipped: true,
      reason: 'agy-powertools-coexists',
    };
  }

  const state = readLauncherState(dataDir);
  const targets = (state.patchedShortcuts || []).filter(p => typeof p === 'string' && existsSync(p));
  if (!targets.length) return { ok: true, restored: [], skipped: false };

  const psScript = `
$ErrorActionPreference = 'SilentlyContinue'
$paths = $env:CU_RESTORE_PATHS -split ';' | Where-Object { $_ -and (Test-Path $_) }
$shell = New-Object -ComObject WScript.Shell
$restored = @()
foreach ($p in $paths) {
  try {
    $sc = $shell.CreateShortcut($p)
    $argsStr = [string]$sc.Arguments
    $next = ($argsStr -replace '(^|\\s+)--remote-debugging-port=0(?=\\s|$)', ' ').Trim() -replace '\\s{2,}', ' '
    if ($next -ne $argsStr) {
      $sc.Arguments = $next
      $sc.Save()
      $restored += $p
    }
  } catch {}
}
$restored | ConvertTo-Json -Compress
`;

  const res = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', psScript], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 15000,
    env: { ...process.env, CU_RESTORE_PATHS: targets.join(';') },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let restored = [];
  try {
    const out = (res.stdout || '').trim();
    if (out) {
      const parsed = JSON.parse(out);
      restored = Array.isArray(parsed) ? parsed : [parsed];
    }
  } catch {}

  try {
    atomicWriteJson(getLauncherStatePath(dataDir), { updatedAt: Date.now(), patchedShortcuts: [] });
  } catch {}

  return { ok: !res.error && res.status === 0, restored, skipped: false };
}

export function getManualLaunchCommand({ env = process.env } = {}) {
  const localApp = env.LOCALAPPDATA || '%LOCALAPPDATA%';
  const exe = join(localApp, 'Programs', 'antigravity', 'Antigravity.exe');
  return `"${exe}" ${DEBUG_FLAG}`;
}

export { inspectShortcutBytes };
