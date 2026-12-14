// Computer Use Sidecar 主程式：啟動設定熱載入層、本機 Web UI 設定面板 HTTP 服務、
// Antigravity 捷徑除錯埠自動修補與 CDP 原生 @ 注入宿主。

import { timingSafeEqual, randomUUID } from 'node:crypto';
import { existsSync, readFileSync, unlinkSync } from 'node:fs';
import { createServer } from 'node:http';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createSettingsStore, getPluginDataDir, triggerGlowPreview } from './lib/settings.mjs';
import { getManualLaunchCommand, patchAntigravityShortcuts } from './lib/launcher.mjs';
import { pickerSource } from './lib/target-ui.mjs';
import { createTargetActions } from './lib/target-actions.mjs';
import { listLiveTargets, readChromeCdpEndpoint } from './lib/targets.mjs';
import { createChromeTabDiscovery } from './lib/chrome-discovery.mjs';
import { startRemoteDebuggingApproval } from './lib/chrome-allow.mjs';
import { checkPluginUpdate, createUpdateManager, readLocalManifestVersion, runHealthChecks } from './lib/doctor.mjs';
import { normalizeUiLanguage, resolveUiLocale } from './lib/i18n.mjs';
import { startCdpNativeHost } from './lib/cdp-host.mjs';

const THIS_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)));
const PANEL_HTML_PATH = join(THIS_DIR, 'ui', 'panel.html');
const I18N_PATH = join(THIS_DIR, 'lib', 'i18n.mjs');

function buildPanelI18nScript() {
  const code = readFileSync(I18N_PATH, 'utf8').replace(/^\s*export\s+\{[\s\S]*?\}\s*;?\s*$/m, '');
  return `globalThis.__computerUseI18n = (() => {\n${code}\n${pickerSource()}\nreturn { createTargetPicker, updateView, UI_LANGUAGES, CU_I18N, normalizeUiLanguage, resolveUiLocale, tUi, getColorSwatches };\n})();\n`;
}

function loadPreloadJs(env = process.env) {
  const candidates = [
    env.ANTIGRAVITY_APP_DATA_DIR && join(env.ANTIGRAVITY_APP_DATA_DIR, 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
    join(homedir(), '.gemini', 'antigravity', 'lib', 'node_modules', 'sidecar_sdk', 'preload.js'),
  ].filter(Boolean);
  for (const p of candidates) {
    if (existsSync(p)) {
      try { return readFileSync(p, 'utf8'); } catch {}
    }
  }
  return '';
}

function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolvePromise, reject) => {
    let raw = '';
    req.on('data', chunk => {
      raw += chunk;
      if (raw.length > maxBytes) {
        reject(new Error('請求內容過大'));
        req.destroy();
      }
    });
    req.on('end', () => {
      if (!raw.trim()) {
        resolvePromise({});
        return;
      }
      try {
        resolvePromise(JSON.parse(raw));
      } catch {
        reject(new Error('JSON 格式無效'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(JSON.stringify(data));
}

export async function startControlPanelSidecar({ env = process.env, dataDir = getPluginDataDir() } = {}) {
  const version = readLocalManifestVersion() || '—';
  const port = Number(env.ANTIGRAVITY_SIDECAR_WEB_PORT || 0);
  const cleanToken = String(env.ANTIGRAVITY_SIDECAR_UI_TOKEN || '').trim();
  const preloadJs = loadPreloadJs(env);
  const settingsStore = createSettingsStore({ dataDir, env });
  const updateManager = createUpdateManager();
  const chromeDiscovery = createChromeTabDiscovery({
    approve: env.CUA_AUTO_ALLOW_DEBUGGING === '0'
      ? undefined
      : ctx => startRemoteDebuggingApproval({ ...ctx, env }),
  });

  // 啟動時依設定自動檢查並補齊 Antigravity 捷徑的 --remote-debugging-port=0
  if (settingsStore.get().autoPatchShortcut) {
    setTimeout(() => {
      void patchAntigravityShortcuts({ env, dataDir }).catch(() => {});
    }, 300).unref?.();
  }

  const getPanelUrl = () => {
    if (!Number.isInteger(port) || port < 1 || port > 65535) return '';
    return `http://127.0.0.1:${port}/${cleanToken ? `?token=${encodeURIComponent(cleanToken)}` : ''}`;
  };

  const actions = createTargetActions({settingsStore,env,dataDir,chromeDiscovery});
  const instanceId = randomUUID();
  const cdpHost = startCdpNativeHost({
    instanceId,
    actions,
    settingsStore,
    dataDir,
    getPanelUrl,
    env,
    chromeDiscovery,
    updateManager,
  });

  const authorized = (req, url) => {
    if (url.pathname === '/preload.js' || url.pathname === '/i18n.js' || url.pathname === '/') return true;
    if (!cleanToken) return true;
    const rawHeader = req.headers['x-sidecar-token'];
    const provided = String((Array.isArray(rawHeader) ? rawHeader[0] : rawHeader) || url.searchParams.get('token') || '');
    const a = Buffer.from(provided, 'utf8');
    const b = Buffer.from(cleanToken, 'utf8');
    return a.length === b.length && timingSafeEqual(a, b);
  };

  const resolveRequestLocale = (req, url) => {
    const explicit = normalizeUiLanguage(url.searchParams.get('lang'), '');
    if (explicit === 'zh-TW' || explicit === 'en') return explicit;
    return resolveUiLocale(settingsStore.get().uiLanguage, String(req.headers['accept-language'] || ''));
  };

  let server = null;
  if (Number.isInteger(port) && port >= 1 && port <= 65535) {
    server = createServer(async (req, res) => {
      const url = new URL(req.url || '/', `http://127.0.0.1:${port}`);
      if (!authorized(req, url)) {
        sendJson(res, 401, { ok: false, error: 'unauthorized' });
        return;
      }

      try {
        if (req.method === 'GET' && url.pathname === '/preload.js') {
          res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8' });
          res.end(preloadJs);
          return;
        }
        if (req.method === 'GET' && url.pathname === '/i18n.js') {
          res.writeHead(200, { 'Content-Type': 'application/javascript; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(buildPanelI18nScript());
          return;
        }
        if (req.method === 'GET' && url.pathname === '/') {
          const html = readFileSync(PANEL_HTML_PATH, 'utf8');
          res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
          res.end(html);
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/state') {
          sendJson(res, 200, {
            ok: true,
            version,
            settings: settingsStore.get(),
            cdp: cdpHost.getStatus(),
            manualCommand: getManualLaunchCommand({ env }),
          });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/settings') {
          const body = await readJsonBody(req);
          const next = settingsStore.update(body);
          sendJson(res, 200, { ok: true, settings: next });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/settings/reset') {
          const next = settingsStore.reset();
          sendJson(res, 200, { ok: true, settings: next });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/glow/preview') {
          const body = await readJsonBody(req);
          const cur = settingsStore.get();
          const signal = triggerGlowPreview({
            color: body.color ?? cur.glowColor,
            holdSec: body.holdSec ?? cur.glowHoldSec,
            hwnd: Number(body.hwnd || 0),
            dataDir,
          });
          sendJson(res, 200, { ok: true, signal });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/doctor') {
          const locale = resolveRequestLocale(req, url);
          const report = await runHealthChecks({ env, chromeDiscovery, cdpConnected: cdpHost.getStatus().connected, locale });
          sendJson(res, 200, { ok: true, report });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/launcher/patch') {
          const result = await patchAntigravityShortcuts({ env, dataDir });
          sendJson(res, 200, { ok: result.ok, result, manualCommand: getManualLaunchCommand({ env }) });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/update/check') {
          const force = url.searchParams.get('force') === '1';
          const locale = resolveRequestLocale(req, url);
          sendJson(res, 200, await checkPluginUpdate({ force, locale }));
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/update/status') {
          const locale = resolveRequestLocale(req, url);
          sendJson(res, 200, { ok: true, status: updateManager.getStatus(locale) });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/update') {
          const body = await readJsonBody(req);
          const locale = resolveRequestLocale(req, url);
          const status = updateManager.start({ mode: body.mode, upgradeDriver: Boolean(body.upgradeDriver), locale });
          sendJson(res, 200, { ok: true, status });
          return;
        }
        if (req.method === 'GET' && url.pathname === '/api/targets') {
          const cur = settingsStore.get();
          const includeWindows = url.searchParams.has('windows')
            ? url.searchParams.get('windows') !== '0'
            : cur.mentionShowDesktopWindows;
          const data = await listLiveTargets({ includeDesktopWindows: includeWindows, env, chromeDiscovery, recent:actions.recent });
          sendJson(res, 200, { ok: true, data });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/targets/connect-chrome') {
          await chromeDiscovery.connect(readChromeCdpEndpoint({ env }));
          sendJson(res, 200, { ok: true });
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/targets/preview') {
          const {key,kind} = await readJsonBody(req);
          sendJson(res, 200, {ok:true, data:await actions.preview(key,kind)});
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/targets/remember') {
          const {keys} = await readJsonBody(req);
          actions.remember(keys);
          sendJson(res, 200, {ok:true});
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/targets/attach-batch') {
          const {keys} = await readJsonBody(req);
          const file = await actions.batch(keys);
          sendJson(res, 200, await cdpHost.attachReference(file));
          return;
        }
        if (req.method === 'POST' && url.pathname === '/api/targets/attach') {
          const body = await readJsonBody(req);
          const result = await cdpHost.attachTargetToActiveComposer(body.target);
          sendJson(res, 200, result);
          return;
        }

        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not found');
      } catch (err) {
        const status = {'stale-target':409, 'preview-disabled':403, 'preview-unavailable':503}[err?.message];
        sendJson(res, Number.isInteger(status) ? status : 500, { ok: false, error: err?.message || String(err) });
      }
    });

    await new Promise((resolvePromise, reject) => {
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => resolvePromise());
    });
  }

  const request = join(dataDir, 'restart-' + instanceId + '.json');
  const watcher = setInterval(() => {
    if (!existsSync(request) || updateManager.getStatus().running) return;
    try {
      const data = JSON.parse(readFileSync(request,'utf8'));
      if (data.pid !== process.pid || data.instanceId !== instanceId) return;
      unlinkSync(request);
      shutdown();
      if (isMain) process.exit(0);
    } catch {}
  }, 1000);
  watcher.unref();
  const shutdown = () => {
    clearInterval(watcher);
    process.off('SIGTERM', shutdown);
    process.off('SIGINT', shutdown);
    chromeDiscovery.disconnect();
    cdpHost.stop();
    if (server) {
      try { server.close(); } catch {}
    }
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);

  return { shutdown, cdpHost, settingsStore };
}

const isMain = process.argv[1] && resolve(process.argv[1]).toLowerCase() === resolve(fileURLToPath(import.meta.url)).toLowerCase();
if (isMain) {
  void startControlPanelSidecar();
}
