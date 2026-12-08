// Computer Use 環境健檢與更新控制模組：將 doctor.ps1 檢查項目結構化為 JSON API，
// 並支援從設定面板觸發外掛更新與 cua-driver 升級。

import { existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAntigravityCdpActive, isAgyPowertoolsInstalled } from './launcher.mjs';
import { probeChromeHttp } from './chrome-discovery.mjs';
import { readChromeCdpEndpoint } from './targets.mjs';

const THIS_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)));
export const PLUGIN_ROOT = resolve(THIS_DIR, '..', '..', '..');

function runCmd(command, args, timeout = 5000) {
  try {
    const res = spawnSync(command, args, {
      encoding: 'utf8',
      windowsHide: true,
      timeout,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    return {
      ok: !res.error && res.status === 0,
      stdout: (res.stdout || '').trim(),
      stderr: (res.stderr || '').trim(),
      status: res.status,
    };
  } catch (err) {
    return { ok: false, stdout: '', stderr: err.message, status: -1 };
  }
}

export function findCuaDriverBinary({ env = process.env, home = homedir() } = {}) {
  const localApp = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const candidates = [
    env.CUA_DRIVER_BIN,
    join(localApp, 'Programs', 'Cua', 'cua-driver', 'bin', 'cua-driver.exe'),
    join(home, 'scoop', 'apps', 'cua-driver', 'current', 'cua-driver.exe'),
    join(home, '.cua-driver', 'packages', 'current', 'cua-driver.exe'),
  ].filter(Boolean);
  for (const c of candidates) {
    if (existsSync(c)) return c;
  }
  const whereRes = runCmd('where.exe', ['cua-driver.exe'], 3000);
  if (whereRes.ok && whereRes.stdout) {
    return whereRes.stdout.split(/\r?\n/)[0].trim();
  }
  return '';
}

export async function runHealthChecks({ env = process.env, home = homedir(), cdpConnected = false, chromeDiscovery } = {}) {
  const checks = [];

  // 1. OS
  checks.push({
    id: 'os',
    label: '作業系統',
    level: process.platform === 'win32' ? 'pass' : 'fail',
    detail: process.platform === 'win32' ? `Windows (${process.arch})` : `${process.platform}（目前僅支援 Windows）`,
  });

  // 2. Antigravity CDP 除錯埠
  const agyCdp = isAntigravityCdpActive({ env, home });
  let agyPortReachable = false;
  if (agyCdp.active && agyCdp.port) {
    try {
      const r = await fetch(`http://127.0.0.1:${agyCdp.port}/json/version`, { signal: AbortSignal.timeout(1200) });
      agyPortReachable = r.ok;
    } catch {}
  }
  checks.push({
    id: 'antigravity-cdp',
    label: 'Antigravity 除錯埠 (@ 注入)',
    level: agyPortReachable ? 'pass' : 'warn',
    detail: agyPortReachable
      ? `已連線 (127.0.0.1:${agyCdp.port}${cdpConnected ? ' · 原生 @ 已掛載' : ''})`
      : '尚未開啟 --remote-debugging-port=0（請修補捷徑後重開 Antigravity）',
  });

  // 3. Chrome 遠端偵錯
  const chromeEndpoint = readChromeCdpEndpoint({ env, home });
  const chromeCheck = {
    id: 'chrome-cdp',
    label: 'Chrome 遠端偵錯',
    level: 'warn',
    detail: '尚未偵測到 Chrome 遠端偵錯設定。請在 chrome://inspect/#remote-debugging 啟用。',
  };
  if (chromeEndpoint) {
    const { port } = chromeEndpoint;
    const { state, targets } = await (chromeDiscovery?.list(chromeEndpoint) ?? probeChromeHttp(chromeEndpoint));
    if (state === 'connected') {
      const tabCount = targets.filter(target => target?.type === 'page').length;
      chromeCheck.level = 'pass';
      chromeCheck.detail = `運作正常 (Port ${port} · ${tabCount} 個分頁)`;
    } else if (state === 'approval-required') {
      chromeCheck.level = 'pass';
      chromeCheck.detail = `已啟用 (Port ${port})。在「即時目標」按「連線 Chrome」，外掛會用電腦操作點擊「允許」。`;
    } else {
      chromeCheck.detail = `已找到 Chrome 偵錯埠設定 (Port ${port})，但暫時無法讀取分頁。請確認 Chrome 仍在執行後重新健檢。`;
    }
  }
  checks.push(chromeCheck);

  // 4. cua-driver
  const cuaBin = findCuaDriverBinary({ env, home });
  if (cuaBin) {
    const ver = runCmd(cuaBin, ['--version'], 4000);
    checks.push({
      id: 'cua-driver',
      label: 'cua-driver 核心',
      level: ver.ok ? 'pass' : 'warn',
      detail: ver.ok ? `${ver.stdout.split(/\r?\n/)[0]} (${cuaBin})` : `已找到執行檔但版本讀取異常 (${cuaBin})`,
    });
  } else {
    checks.push({
      id: 'cua-driver',
      label: 'cua-driver 核心',
      level: 'fail',
      detail: '找不到 cua-driver.exe，請執行安裝腳本補齊。',
    });
  }

  // 5. Python / Node / Git
  const pyVer = runCmd('py', ['-3', '--version'], 3000);
  checks.push({
    id: 'python',
    label: 'Python (py -3)',
    level: pyVer.ok ? 'pass' : 'fail',
    detail: pyVer.ok ? pyVer.stdout : '未找到 py -3（MCP 代理層必需）',
  });

  checks.push({
    id: 'node',
    label: 'Node.js 執行環境',
    level: 'pass',
    detail: `Node ${process.version} (Sidecar 運行中)`,
  });

  const gitVer = runCmd('git', ['--version'], 3000);
  const gitBranch = gitVer.ok ? runCmd('git', ['-C', PLUGIN_ROOT, 'rev-parse', '--short', 'HEAD'], 3000) : { ok: false, stdout: '' };
  checks.push({
    id: 'git',
    label: 'Git / 外掛版本',
    level: gitVer.ok ? 'pass' : 'warn',
    detail: gitVer.ok ? `${gitVer.stdout}${gitBranch.ok ? ` · commit ${gitBranch.stdout}` : ''}` : '未找到 Git（無法使用自動更新）',
  });

  // 6. 共存偵測
  checks.push({
    id: 'coexistence',
    label: 'Agy Powertools 共存狀態',
    level: 'pass',
    detail: isAgyPowertoolsInstalled(home)
      ? '已偵測到 Agy Powertools，採用隔離命名空間 (__computerUseHost / .cu-*) 安全共存'
      : '獨立運行模式（由 Computer Use 管理除錯埠捷徑）',
  });

  const failCount = checks.filter(c => c.level === 'fail').length;
  const warnCount = checks.filter(c => c.level === 'warn').length;

  return {
    checkedAt: Date.now(),
    summary: { total: checks.length, fail: failCount, warn: warnCount, pass: checks.length - failCount - warnCount },
    checks,
  };
}

export function runPluginUpdate({ upgradeDriver = false } = {}) {
  const scriptPath = join(PLUGIN_ROOT, 'scripts', 'update.ps1');
  if (!existsSync(scriptPath)) {
    return { ok: false, output: '找不到 scripts/update.ps1' };
  }
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath];
  if (upgradeDriver) args.push('-UpgradeDriver');
  const res = runCmd('powershell.exe', args, 90000);
  return {
    ok: res.ok,
    output: [res.stdout, res.stderr].filter(Boolean).join('\n').trim() || (res.ok ? '更新完成' : '更新失敗'),
  };
}
