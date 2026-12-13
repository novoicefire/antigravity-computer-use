// Computer Use 環境健檢與更新控制模組：將 doctor.ps1 檢查項目結構化為 JSON API，
// 並支援從設定面板觸發外掛更新與 cua-driver 升級。

import { existsSync, readFileSync } from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isAntigravityCdpActive, isAgyPowertoolsInstalled } from './launcher.mjs';
import { probeChromeHttp } from './chrome-discovery.mjs';
import { readChromeCdpEndpoint } from './targets.mjs';
import { resolveUiLocale } from './i18n.mjs';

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

export async function runHealthChecks({
  env = process.env,
  home = homedir(),
  cdpConnected = false,
  chromeDiscovery,
  locale = 'zh-TW',
} = {}) {
  const isEn = resolveUiLocale(locale, '') === 'en';
  const checks = [];

  // 1. OS
  checks.push({
    id: 'os',
    label: isEn ? 'Operating System' : '作業系統',
    level: process.platform === 'win32' ? 'pass' : 'fail',
    detail: process.platform === 'win32'
      ? `Windows (${process.arch})`
      : (isEn ? `${process.platform} (Windows only)` : `${process.platform}（目前僅支援 Windows）`),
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
    label: isEn ? 'Antigravity Debug Port (@ Integration)' : 'Antigravity 除錯埠 (@ 注入)',
    level: agyPortReachable && cdpConnected ? 'pass' : 'warn',
    detail: agyPortReachable && !cdpConnected
        ? (isEn ? 'Debug port reachable, native interface not ready' : '除錯埠可用，原生介面尚未就緒')
        : agyPortReachable
      ? (isEn
          ? `Connected (127.0.0.1:${agyCdp.port}${cdpConnected ? ' · Native @ attached' : ''})`
          : `已連線 (127.0.0.1:${agyCdp.port}${cdpConnected ? ' · 原生 @ 已掛載' : ''})`)
      : (isEn
          ? 'Missing --remote-debugging-port=0 (repair shortcuts and restart Antigravity)'
          : '尚未開啟 --remote-debugging-port=0（請修補捷徑後重開 Antigravity）'),
  });

  // 3. Chrome 遠端偵錯
  const chromeEndpoint = readChromeCdpEndpoint({ env, home });
  const chromeCheck = {
    id: 'chrome-cdp',
    label: isEn ? 'Chrome Remote Debugging' : 'Chrome 遠端偵錯',
    level: 'warn',
    detail: isEn
      ? 'Not detected. Open chrome://inspect/#remote-debugging in Chrome and enable it.'
      : '尚未偵測到 Chrome 遠端偵錯設定。請在 chrome://inspect/#remote-debugging 啟用。',
  };
  if (chromeEndpoint) {
    const { port } = chromeEndpoint;
    const { state, targets } = await (chromeDiscovery?.list(chromeEndpoint) ?? probeChromeHttp(chromeEndpoint));
    if (state === 'connected') {
      const tabCount = targets.filter(target => target?.type === 'page').length;
      chromeCheck.level = 'pass';
      chromeCheck.detail = isEn
        ? `Connected (Port ${port} · ${tabCount} tab(s))`
        : `運作正常 (Port ${port} · ${tabCount} 個分頁)`;
    } else if (state === 'approval-required') {
      chromeCheck.level = 'pass';
      chromeCheck.detail = isEn
        ? `Enabled (Port ${port}). Click "Connect Chrome" in Live Targets to auto-click Allow.`
        : `已啟用 (Port ${port})。在「即時目標」按「連線 Chrome」，外掛會用電腦操作點擊「允許」。`;
    } else {
      chromeCheck.detail = isEn
        ? `Found debug port config (Port ${port}), but tabs are temporarily unreadable. Ensure Chrome is running and recheck.`
        : `已找到 Chrome 偵錯埠設定 (Port ${port})，但暫時無法讀取分頁。請確認 Chrome 仍在執行後重新健檢。`;
    }
  }
  checks.push(chromeCheck);

  // 4. cua-driver
  const cuaBin = findCuaDriverBinary({ env, home });
  if (cuaBin) {
    const ver = runCmd(cuaBin, ['--version'], 4000);
    checks.push({
      id: 'cua-driver',
      label: isEn ? 'cua-driver Core' : 'cua-driver 核心',
      level: ver.ok ? 'pass' : 'warn',
      detail: ver.ok
        ? `${ver.stdout.split(/\r?\n/)[0]} (${cuaBin})`
        : (isEn ? `Found binary but version check failed (${cuaBin})` : `已找到執行檔但版本讀取異常 (${cuaBin})`),
    });
  } else {
    checks.push({
      id: 'cua-driver',
      label: isEn ? 'cua-driver Core' : 'cua-driver 核心',
      level: 'fail',
      detail: isEn ? 'cua-driver.exe not found. Run install.ps1 or click Upgrade Driver.' : '找不到 cua-driver.exe，請執行安裝腳本補齊。',
    });
  }

  // 5. Python / Node / Git
  const pyVer = runCmd('py', ['-3', '--version'], 3000);
  checks.push({
    id: 'python',
    label: 'Python (py -3)',
    level: pyVer.ok && compareVersions(pyVer.stdout.match(/\d+\.\d+\.\d+/)?.[0] || '0', '3.10.0') >= 0 ? 'pass' : 'fail',
    detail: pyVer.ok ? pyVer.stdout : (isEn ? 'py -3 not found (required by MCP glow proxy)' : '未找到 py -3（MCP 代理層必需）'),
  });

  checks.push({
    id: 'node',
    label: isEn ? 'Node.js Runtime' : 'Node.js 執行環境',
    level: compareVersions(process.versions.node, '22.15.0') >= 0 && typeof WebSocket === 'function' ? 'pass' : 'fail',
    detail: isEn ? `Node ${process.version} (Sidecar active)` : `Node ${process.version} (Sidecar 運行中)`,
  });

  const gitVer = runCmd('git', ['--version'], 3000);
  const gitBranch = gitVer.ok ? runCmd('git', ['-C', PLUGIN_ROOT, 'rev-parse', '--short', 'HEAD'], 3000) : { ok: false, stdout: '' };
  checks.push({
    id: 'git',
    label: isEn ? 'Git / Plugin Revision' : 'Git / 外掛版本',
    level: gitVer.ok && gitBranch.ok ? 'pass' : 'warn',
    detail: gitVer.ok
      ? `${gitVer.stdout}${gitBranch.ok ? ` · commit ${gitBranch.stdout}` : ''}`
      : (isEn ? 'Git not found (auto-update unavailable)' : '未找到 Git（無法使用自動更新）'),
  });

  // 6. 共存偵測
  checks.push({
    id: 'coexistence',
    label: isEn ? 'Agy Powertools Coexistence' : 'Agy Powertools 共存狀態',
    level: 'pass',
    detail: isAgyPowertoolsInstalled(home)
      ? (isEn
          ? 'Detected Agy Powertools — coexisting safely via isolated namespace (__computerUseHost / .cu-*)'
          : '已偵測到 Agy Powertools，採用隔離命名空間 (__computerUseHost / .cu-*) 安全共存')
      : (isEn
          ? 'Standalone mode (Computer Use manages debug-port shortcuts)'
          : '獨立運行模式（由 Computer Use 管理除錯埠捷徑）'),
  });

  const failCount = checks.filter(c => c.level === 'fail').length;
  const warnCount = checks.filter(c => c.level === 'warn').length;

  return {
    checkedAt: Date.now(),
    locale: isEn ? 'en' : 'zh-TW',
    summary: { total: checks.length, fail: failCount, warn: warnCount, pass: checks.length - failCount - warnCount },
    checks,
  };
}

function compareVersions(a, b) {
  const parse = v => String(v || '').trim().replace(/^v/i, '').split('.').map(n => Number.parseInt(n, 10) || 0);
  const pa = parse(a);
  const pb = parse(b);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function readLocalManifestVersion(pluginRoot = PLUGIN_ROOT) {
  try {
    const raw = readFileSync(join(pluginRoot, 'plugin.json'), 'utf8').replace(/^\s*\/\/.*$/gm, '');
    return String(JSON.parse(raw).version || '').trim();
  } catch {
    return '';
  }
}

const DRIVER_CHECK_TTL_MS = 60 * 60 * 1000;
let driverReleaseCache = { checkedAt: 0, version: '' };

function getInstalledCuaDriverVersion({ env = process.env, home = homedir() } = {}) {
  const cuaBin = findCuaDriverBinary({ env, home });
  if (!cuaBin) return '';
  const ver = runCmd(cuaBin, ['--version'], 3000);
  if (!ver.ok || !ver.stdout) return '';
  const m = /(\d+\.\d+\.\d+)/.exec(ver.stdout);
  return m ? m[1] : '';
}

async function fetchLatestCuaDriverVersion({ fetchImpl = fetch, force = false } = {}) {
  const useCache = fetchImpl === fetch;
  if (useCache && !force && driverReleaseCache.version && (Date.now() - driverReleaseCache.checkedAt) < DRIVER_CHECK_TTL_MS) {
    return driverReleaseCache.version;
  }
  const res = await fetchImpl('https://github.com/trycua/cua/releases?q=cua-driver-rs-v', {
    headers: {
      'User-Agent': 'antigravity-computer-use',
    },
    signal: AbortSignal.timeout(6000),
  });
  if (!res?.ok) throw new Error('cua-driver HTTP ' + (res?.status || 'error'));
  const html = await res.text();
  let best = '';
  for (const match of String(html || '').matchAll(/\/trycua\/cua\/releases\/tag\/cua-driver-rs-v(\d+\.\d+\.\d+)(?=["'?#<\s]|$)/g)) {
    const ver = match[1];
    if (!best || compareVersions(ver, best) > 0) best = ver;
  }
  if (best) {
    if (useCache) driverReleaseCache = { checkedAt: Date.now(), version: best };
    return best;
  }
  throw new Error('cua-driver release unavailable');
}

export async function checkPluginUpdate({
  branch = 'main',
  pluginRoot = PLUGIN_ROOT,
  fetchImpl = fetch,
  force = false,
  env = process.env,
  home = homedir(),
  checkDriver = true,
  driverVersion: overrideDriverVersion,
  locale = 'zh-TW',
} = {}) {
  const isEn = resolveUiLocale(locale, '') === 'en';
  const currentVersion = readLocalManifestVersion(pluginRoot);
  const headRes = runCmd('git', ['-C', pluginRoot, 'rev-parse', '--short', 'HEAD'], 3000);
  const statusRes = runCmd('git', ['-C', pluginRoot, 'status', '--porcelain'], 3000);
  const currentCommit = headRes.ok ? headRes.stdout : '';
  const dirty = statusRes.ok ? Boolean(statusRes.stdout) : false;

  let latestVersion = '';
  let error = '';
  const pluginPromise = (async () => {
    try {
      const url = `https://raw.githubusercontent.com/novoicefire/antigravity-computer-use/${encodeURIComponent(branch)}/plugin.json`;
      const res = await fetchImpl(url, { signal: AbortSignal.timeout(4000) });
      if (!res?.ok) {
        error = isEn
          ? `Unable to fetch remote version (HTTP ${res?.status || 'error'})`
          : `無法取得遠端版本 (HTTP ${res?.status || 'error'})`;
      } else {
        const remoteManifest = await res.json();
        latestVersion = String(remoteManifest?.version || '').trim();
        if (!latestVersion) {
          error = isEn ? 'Remote plugin.json missing version field' : '遠端 plugin.json 缺少版本資訊';
        }
      }
    } catch (err) {
      error = err?.message || (isEn ? 'Unable to reach GitHub for version check' : '無法連線至 GitHub 檢查版本');
    }
  })();

  const driverVersion = typeof overrideDriverVersion === 'string'
    ? overrideDriverVersion
    : (checkDriver ? getInstalledCuaDriverVersion({ env, home }) : '');
  let driverError = '';
  const driverPromise = checkDriver ? fetchLatestCuaDriverVersion({ fetchImpl, force }).catch(err => {
    driverError = err.message || 'cua-driver unavailable';
    return '';
  }) : Promise.resolve('');
  const [, latestDriverVersion] = await Promise.all([pluginPromise, driverPromise]);

  if (!driverVersion && checkDriver && !driverError) driverError = isEn ? 'Unknown installed driver version' : '無法確認本機驅動版本';
  if (!currentVersion && !error) error = isEn ? 'Unknown plugin version' : '無法確認外掛版本';
  const hasUpdate = Boolean(latestVersion && currentVersion && compareVersions(latestVersion, currentVersion) > 0);
  const driverHasUpdate = Boolean(
    driverVersion &&
    latestDriverVersion &&
    compareVersions(latestDriverVersion, driverVersion) > 0
  );

  return {
    ok: true,
    checkedAt: Date.now(),
    currentVersion,
    latestVersion,
    currentCommit,
    dirty,
    hasUpdate,
    error, driverError,
    driverVersion,
    latestDriverVersion,
    driverHasUpdate,
  };
}

export function createUpdateManager({ pluginRoot = PLUGIN_ROOT } = {}) {
  const STEP_LABELS = {
    'zh-TW': {
      check: '檢查本機 Git 工作區',
      fetch: '從 GitHub 拉取最新程式碼',
      driver: '升級 cua-driver 核心',
      verify: '執行環境健檢驗證',
      done: '完成更新',
    },
    en: {
      check: 'Check local Git workspace',
      fetch: 'Pull latest changes from GitHub',
      driver: 'Upgrade cua-driver binary',
      verify: 'Verify environment health',
      done: 'Update complete',
    },
  };

  const STAGE_LABELS = {
    'zh-TW': {
      idle: '尚未執行更新',
      check: '正在檢查本機 Git 工作區…',
      fetch: '正在從 GitHub 同步更新…',
      driver: '正在下載並升級 cua-driver…',
      verify: '正在執行環境健檢驗證…',
      'done-restart': '更新完成（建議重開 Antigravity 載入新版）',
      'done-latest': '已是最新版本，檢查完成',
      'missing-script': '找不到更新腳本',
      'spawn-error': '更新啟動失敗',
      failed: '更新過程中發生錯誤',
    },
    en: {
      idle: 'Not started',
      check: 'Checking local Git workspace...',
      fetch: 'Pulling updates from GitHub...',
      driver: 'Downloading and upgrading cua-driver...',
      verify: 'Running environment verification...',
      'done-restart': 'Update complete (restart Antigravity to load changes)',
      'done-latest': 'Already up to date',
      'missing-script': 'Update script not found',
      'spawn-error': 'Failed to start updater',
      failed: 'Update encountered an error',
    },
  };

  const buildSteps = mode => [
    ...(mode === 'driver' ? [] : [{ id: 'check', status: 'pending' }]),
    ...(mode === 'driver' ? [] : [{ id: 'fetch', status: 'pending' }]),
    ...(mode !== "plugin" ? [{ id: 'driver', status: 'pending' }] : []),
    { id: 'verify', status: 'pending' },
    { id: 'done', status: 'pending' },
  ];

  let state = {
    running: false,
    ok: null,
    upgradeDriver: false,
    stage: 'idle',
    stageKey: 'idle',
    percent: 0,
    startedAt: 0,
    finishedAt: 0,
    needsRestart: false,
    output: '',
    error: '',
    steps: buildSteps('plugin'),
  };

  const setActiveStep = (activeId, percent, stageKey = activeId) => {
    state.stage = activeId;
    state.stageKey = stageKey;
    state.percent = percent;
    let passedActive = false;
    state.steps = state.steps.map(step => {
      if (step.id === activeId) {
        passedActive = true;
        return { ...step, status: 'active' };
      }
      return { ...step, status: passedActive ? 'pending' : 'done' };
    });
  };

  const parseProgress = text => {
    if (!state.running) return;
    if (/Antigravity Computer Use Doctor/i.test(text)) {
      setActiveStep('verify', 85, 'verify');
    } else if (state.upgradeDriver && /Upgrading cua-driver/i.test(text)) {
      setActiveStep('driver', 65, 'driver');
    } else if (/Fetching latest updates|Incoming commits|Current revision/i.test(text)) {
      setActiveStep('fetch', 40, 'fetch');
    }
  };

  const snapshot = (locale = 'zh-TW') => {
    const loc = resolveUiLocale(locale, '') === 'en' ? 'en' : 'zh-TW';
    const stepLabels = STEP_LABELS[loc];
    const stageLabels = STAGE_LABELS[loc];
    const { stageKey, ...rest } = state;
    return {
      ...rest,
      stageLabel: stageLabels[stageKey] || stageLabels[state.stage] || '',
      steps: state.steps.map(s => ({
        id: s.id,
        status: s.status,
        label: stepLabels[s.id] || s.id,
      })),
    };
  };

  return {
    start({ upgradeDriver = false, mode = upgradeDriver ? 'all' : 'plugin', locale = 'zh-TW' } = {}) {
      if (state.running) return snapshot(locale);
      const scriptPath = join(pluginRoot, 'scripts', 'update.ps1');
      if (!['driver','plugin','all'].includes(mode)) throw new Error('Invalid update mode');
      const withDriver = mode !== 'plugin';
      state = {
        running: true,
        ok: null,
        mode, upgradeDriver: withDriver,
        stage: 'check',
        stageKey: 'check',
        percent: 15,
        startedAt: Date.now(),
        finishedAt: 0,
        needsRestart: false,
        output: '',
        error: '',
        steps: buildSteps(mode),
      };
      setActiveStep(mode === 'driver' ? 'driver' : 'check', 15);

      if (!existsSync(scriptPath)) {
        state.running = false;
        state.ok = false;
        state.finishedAt = Date.now();
        state.stageKey = 'missing-script';
        state.error = 'scripts/update.ps1 not found';
        state.output = state.error;
        state.steps = state.steps.map((s, i) => ({ ...s, status: i === 0 ? 'error' : 'pending' }));
        return snapshot(locale);
      }

      const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath];
      args.push('-PluginDir',pluginRoot,'-Mode',mode);

      const child = spawn('powershell.exe', args, {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      const appendChunk = chunk => {
        const text = String(chunk || '');
        if (!text) return;
        state.output = (state.output + text).slice(-16000);
        parseProgress(state.output);
      };

      child.stdout?.on('data', appendChunk);
      child.stderr?.on('data', appendChunk);

      child.on('error', err => {
        state.running = false;
        state.ok = false;
        state.finishedAt = Date.now();
        state.stageKey = 'spawn-error';
        state.error = err?.message || 'Failed to start updater';
        state.output = [state.output, state.error].filter(Boolean).join('\n').trim();
        state.steps = state.steps.map(s => (s.status === 'active' ? { ...s, status: 'error' } : s));
      });

      child.on('close', code => {
        state.running = false;
        state.finishedAt = Date.now();
        const trimmed = state.output.trim();
        if (code === 0) {
          state.ok = true;
          state.stage = 'done';
          state.percent = 100;
          state.needsRestart = /Updated successfully|Upgrading cua-driver/i.test(trimmed);
          state.stageKey = state.needsRestart ? 'done-restart' : 'done-latest';
          state.output = trimmed || STAGE_LABELS[resolveUiLocale(locale, '') === 'en' ? 'en' : 'zh-TW'][state.stageKey];
          state.steps = state.steps.map(s => ({ ...s, status: 'done' }));
        } else {
          state.ok = false;
          state.stageKey = 'failed';
          state.output = trimmed || `Update failed (exit ${code})`;
          state.error = state.output.split(/\r?\n/).filter(Boolean).pop() || `Update failed (exit ${code})`;
          state.steps = state.steps.map(s => (s.status === 'active' ? { ...s, status: 'error' } : s));
        }
      });

      return snapshot(locale);
    },
    getStatus(locale = 'zh-TW') {
      return snapshot(locale);
    },
  };
}

export function runPluginUpdate({ upgradeDriver = false, locale = 'zh-TW' } = {}) {
  const isEn = resolveUiLocale(locale, '') === 'en';
  const scriptPath = join(PLUGIN_ROOT, 'scripts', 'update.ps1');
  if (!existsSync(scriptPath)) {
    return { ok: false, output: isEn ? 'scripts/update.ps1 not found' : '找不到 scripts/update.ps1' };
  }
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath];
  args.push('-PluginDir',PLUGIN_ROOT,'-Mode',upgradeDriver ? 'all' : 'plugin');
  const res = runCmd('powershell.exe', args, 90000);
  return {
    ok: res.ok,
    output: [res.stdout, res.stderr].filter(Boolean).join('\n').trim()
      || (res.ok ? (isEn ? 'Update complete' : '更新完成') : (isEn ? 'Update failed' : '更新失敗')),
  };
}
