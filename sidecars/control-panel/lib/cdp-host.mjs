// Computer Use 本機 CDP 宿主模組：連線至 Antigravity DevToolsActivePort，以獨立命名空間 (__computerUseHost)
// 組合注入 native-bindings / native-page / native-injector，並提供原生 @ 分類選項與 /computer-use 設定頁所需的全部 RPC。

import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { get as httpsGet } from 'node:https';
import { get as httpGet } from 'node:http';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getAntigravityDevToolsPortFile,
  getPluginDataDir,
  triggerGlowPreview,
  writeAccentColor,
  writeRuntimeState,
} from './settings.mjs';
import { pickerSource } from './target-ui.mjs';
import { createTargetActions } from './target-actions.mjs';
import { listLiveTargets, listMaterializedTargets, materializeTargetFile, readChromeCdpEndpoint } from './targets.mjs';
import { checkPluginUpdate, createUpdateManager, readLocalManifestVersion, PLUGIN_ROOT, runHealthChecks, runPluginUpdate } from './doctor.mjs';
import { normalizeUiLanguage, resolveUiLocale } from './i18n.mjs';
import { connectCdpWebSocket } from './cdp-client.mjs';
import { getManualLaunchCommand, patchAntigravityShortcuts } from './launcher.mjs';

const THIS_DIR = resolve(fileURLToPath(new URL('.', import.meta.url)));
const BINDINGS_PATH = join(THIS_DIR, 'native-bindings.js');
const PAGE_PATH = join(THIS_DIR, 'native-page.js');
const INJECTOR_PATH = join(THIS_DIR, 'native-injector.js');
const MENTION_PATH = join(THIS_DIR, 'chrome-mention.mjs');
const I18N_PATH = join(THIS_DIR, 'i18n.mjs');
const HOST_BINDING = '__computerUseHost';
const STARTUP_RETRY_MS = 200;
const STARTUP_RETRY_WINDOW_MS = 10000;
const WINDOW_POLL_MS = 3500;

export function extractDeclaredNames(source) {
  return [...new Set([...String(source || '').matchAll(/(?:\b(?:var|const|let)\s+|[,;])([A-Za-z_$][\w$]*)\s*=/g)].map(m => m[1]))];
}

export function isLoopbackHubUrl(input) {
  let url;
  try {
    url = input instanceof URL ? input : new URL(String(input || ''));
  } catch {
    return false;
  }
  return Boolean(
    !url.username &&
    !url.password &&
    ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && Number(url.port) > 0))
  );
}

export function readLocalMainBundle(origin, headers = {}) {
  let url;
  try {
    url = new URL('/main.js', origin);
  } catch {
    return Promise.reject(new Error('僅支援本機 Antigravity 介面'));
  }
  if (!isLoopbackHubUrl(url)) {
    return Promise.reject(new Error('僅支援本機 Antigravity 介面'));
  }
  const isHttps = url.protocol === 'https:';
  const get = isHttps ? httpsGet : httpGet;
  const options = isHttps ? { rejectUnauthorized: false, headers } : { headers };
  return new Promise((resolvePromise, reject) => {
    const req = get(url, options, res => {
      if (res.statusCode === 304) {
        res.resume();
        resolvePromise({ status: 304, headers: res.headers });
        return;
      }
      if (res.statusCode !== 200) {
        res.resume();
        reject(new Error(`讀取 main.js 失敗 (${res.statusCode})`));
        return;
      }
      let source = '';
      res.setEncoding('utf8');
      res.on('data', chunk => {
        source += chunk;
        if (source.length > 36 * 1024 * 1024) req.destroy(new Error('main.js 過大'));
      });
      res.on('end', () => resolvePromise({ status: 200, headers: res.headers, source }));
      res.on('error', reject);
    });
    req.setTimeout(5000, () => req.destroy(new Error('讀取 main.js 超時')));
    req.on('error', reject);
  });
}

function createSymbolCache(dataDir) {
  const cacheFile = join(dataDir, 'native-mention-cache.json');
  let mem = null;

  const load = () => {
    if (mem) return mem;
    try {
      if (existsSync(cacheFile)) {
        const parsed = JSON.parse(readFileSync(cacheFile, 'utf8'));
        if (parsed && Array.isArray(parsed.names) && parsed.names.length > 0) {
          mem = parsed;
          return mem;
        }
      }
    } catch {}
    return null;
  };

  return async function discoverDeclaredNames(origin, fallbackFetch) {
    const cached = load();
    const headers = {};
    if (cached?.etag) headers['If-None-Match'] = cached.etag;
    else if (cached?.lastModified) headers['If-Modified-Since'] = cached.lastModified;

    let res = null;
    try {
      res = await readLocalMainBundle(origin, headers);
    } catch {
      if (typeof fallbackFetch === 'function') {
        try {
          res = await fallbackFetch(headers);
        } catch {}
      }
    }

    if (res?.status === 304 && cached?.names) return cached.names;
    if (res?.status === 200 && typeof res.source === 'string') {
      const sourceHash = createHash('sha256').update(res.source).digest('hex');
      const names = cached?.sourceHash === sourceHash ? cached.names : extractDeclaredNames(res.source);
      const record = {
        sourceHash,
        etag: res.headers?.etag || '',
        lastModified: res.headers?.['last-modified'] || '',
        names,
      };
      mem = record;
      try {
        mkdirSync(dataDir, { recursive: true });
        writeFileSync(cacheFile, JSON.stringify(record), 'utf8');
      } catch {}
      return names;
    }
    return cached?.names || [];
  };
}

export function buildInjectedBundle({ declaredNames, settings, panelUrl, version }) {
  const i18nCode = readFileSync(I18N_PATH, 'utf8').replace(/^\s*export\s+\{[\s\S]*?\}\s*;?\s*$/m, '');
  const bindingsCode = readFileSync(BINDINGS_PATH, 'utf8');
  const pageCode = readFileSync(PAGE_PATH, 'utf8');
  const injectorCode = readFileSync(INJECTOR_PATH, 'utf8');
  const mentionCode = readFileSync(MENTION_PATH, 'utf8').replace(/^\s*export\s+\{[\s\S]*?\}\s*;?\s*$/m, '');
  const combined = `${pickerSource()}\n${i18nCode}\n${mentionCode}\n${bindingsCode}\n${pageCode}\n${injectorCode}`;
  const bundleHash = createHash('sha256').update(combined).digest('hex').slice(0, 16);
  return [
    `globalThis.__computerUseConfig = ${JSON.stringify({
      bundleHash,
      version: version || readLocalManifestVersion() || '—',
      settings,
      panelUrl,
      declaredNames,
    })};`,
    `(() => {
      if (window.top !== window) return;
      clearTimeout(globalThis.__computerUseBootTimer);
      const deadline = Date.now() + ${STARTUP_RETRY_WINDOW_MS};
      const boot = () => {
        delete globalThis.__computerUseBootTimer;
        if (!document.body || !globalThis.React || !globalThis.ReactDOM?.createRoot) {
          if (Date.now() < deadline) globalThis.__computerUseBootTimer = setTimeout(boot, 50);
          return;
        }
        ${combined}
      };
      boot();
    })();`,
  ].join('\n');
}

export function startCdpNativeHost({
  settingsStore,
  dataDir = getPluginDataDir(),
  getPanelUrl = () => '',
  env = process.env,
  chromeDiscovery,
  updateManager = createUpdateManager(),
  instanceId,
  actions = createTargetActions({settingsStore,dataDir,env,chromeDiscovery}),
} = {}) {
  const version = readLocalManifestVersion() || '—';
  const discoverNames = createSymbolCache(dataDir);
  const clients = new Map();
  const failures = new Map();
  const readiness = 'Boolean(globalThis.__computerUseNative?.isReady?.())';
  const probeReady = async client => {
    const response = await client.send('Runtime.evaluate', {expression: readiness, returnByValue:true});
    return response?.result?.value === true;
  };
  let stopped = false;
  const startupDeadline = Date.now() + STARTUP_RETRY_WINDOW_MS;
  let pollTimer;
  let lastError = '';
  let activePort = null;

  const syncRuntimeFile = () => {
    const cur = settingsStore.get();
    writeRuntimeState({
      instanceId, pluginRoot: PLUGIN_ROOT,
      cdpConnected: clients.size > 0,
      cdpPort: activePort,
      attachedWindows: clients.size,
      mentionMenuEnabled: cur.mentionMenuEnabled,
      legacyRulesFallback: cur.legacyRulesFallback,
      forceLegacyRulesSync: cur.forceLegacyRulesSync,
      lastError,
    }, { dataDir });
  };

  const broadcast = expression => {
    for (const client of clients.values()) {
      if (client.closed) continue;
      void client.send('Runtime.evaluate', { expression }).catch(() => {});
    }
  };

  const unsubscribeSettings = settingsStore.subscribe(nextSettings => {
    broadcast(`globalThis.__computerUseNative?.applySettings?.(${JSON.stringify(nextSettings)});`);
    syncRuntimeFile();
  });

  const handleHostRequest = async (client, executionContextId, rawPayload) => {
    let req;
    try {
      req = JSON.parse(rawPayload);
    } catch {
      return;
    }
    if (!req?.id || !req?.method) return;

    let reply;
    try {
      const curSettings = settingsStore.get();
      const reqLang = normalizeUiLanguage(req.locale, '');
      const locale = (reqLang === 'zh-TW' || reqLang === 'en') ? reqLang : resolveUiLocale(curSettings.uiLanguage, '');
      if (req.method === 'targets.list') {
        const includeWindows = req.includeDesktopWindows ?? curSettings.mentionShowDesktopWindows;
        reply = { ok: true, data: await listLiveTargets({ includeDesktopWindows: Boolean(includeWindows), env, chromeDiscovery, recent:actions.recent }) };
      } else if (req.method === 'targets.listMaterialized') {
        const includeWindows = req.includeDesktopWindows ?? curSettings.mentionShowDesktopWindows;
        reply = { ok: true, data: await listMaterializedTargets({
          includeDesktopWindows: Boolean(includeWindows), dataDir, env, chromeDiscovery,
          settings:curSettings, term:req.term, prefix:req.prefix, recent:actions.recent,
        }) };
      } else if (req.method === 'targets.connectChrome' && chromeDiscovery) {
        await chromeDiscovery.connect(readChromeCdpEndpoint({ env }));
        reply = { ok: true };
      } else if (req.method === 'targets.preview') {
        reply = {ok:true, data:await actions.preview(req.key,req.kind)};
      } else if (req.method === 'targets.batch') {
        reply = {ok:true, data:await actions.batch(req.keys)};
      } else if (req.method === 'targets.remember') {
        actions.remember(req.keys);
        reply = {ok:true};
      } else if (req.method === 'targets.materialize') {
        reply = { ok: true, data: materializeTargetFile(req.target, { dataDir }) };
      } else if (req.method === 'settings.get') {
        reply = {
          ok: true,
          data: {
            version,
            settings: curSettings,
            cdp: { connected: clients.size > 0, port: activePort, attachedWindows: clients.size },
            manualCommand: getManualLaunchCommand({ env }),
          },
        };
      } else if (req.method === 'settings.update') {
        reply = { ok: true, data: settingsStore.update(req.patch || {}) };
      } else if (req.method === 'settings.reset') {
        reply = { ok: true, data: settingsStore.reset() };
      } else if (req.method === 'theme.accent') {
        const saved = writeAccentColor(req.color, { dataDir });
        reply = saved ? { ok: true, data: saved } : { ok: false, error: '強調色無法讀取' };
      } else if (req.method === 'glow.preview') {
        reply = {
          ok: true,
          data: triggerGlowPreview({
            color: req.color ?? curSettings.glowColor,
            holdSec: req.holdSec ?? curSettings.glowHoldSec,
            hwnd: req.hwnd || 0,
            dataDir,
          }),
        };
      } else if (req.method === 'doctor.run') {
        reply = { ok: true, data: await runHealthChecks({ env, chromeDiscovery, cdpConnected: clients.size > 0, locale }) };
      } else if (req.method === 'launcher.patch') {
        reply = { ok: true, data: await patchAntigravityShortcuts({ env, dataDir }) };
      } else if (req.method === 'update.check') {
        reply = { ok: true, data: await checkPluginUpdate({ force: Boolean(req.force), locale }) };
      } else if (req.method === 'update.start') {
        reply = { ok: true, data: updateManager.start({ mode: req.mode, upgradeDriver: Boolean(req.upgradeDriver), locale }) };
      } else if (req.method === 'update.status') {
        reply = { ok: true, data: updateManager.getStatus(locale) };
      } else if (req.method === 'update.run') {
        reply = { ok: true, data: runPluginUpdate({ upgradeDriver: Boolean(req.upgradeDriver), locale }) };
      } else {
        reply = { ok: false, error: `未知操作: ${req.method}` };
      }
    } catch (err) {
      reply = { ok: false, error: err?.message || String(err) };
    }

    const expr = `globalThis.__computerUseNative?.onHostReply?.(${JSON.stringify(req.id)}, ${JSON.stringify(reply)});`;
    const evalParams = { expression: expr };
    if (Number.isInteger(executionContextId)) evalParams.contextId = executionContextId;
    try {
      await client.send('Runtime.evaluate', evalParams);
    } catch {}
  };

  const attachTarget = async target => {
    if (!target?.id || !target?.webSocketDebuggerUrl || clients.has(target.id)) return;
    let client;
    try {
      client = await connectCdpWebSocket(target.webSocketDebuggerUrl);
    } catch (err) {
      failures.set(target.id, err.message);
      return;
    }
    if (stopped) {
      client.close();
      return;
    }
    failures.delete(target.id);

    client.onEvent(evt => {
      if (evt.method === '__closed__') {
        if (clients.get(target.id) === client) clients.delete(target.id);
        if (!stopped) syncRuntimeFile();
        return;
      }
      if (evt.method === 'Runtime.bindingCalled' && evt.params?.name === HOST_BINDING) {
        void handleHostRequest(client, evt.params.executionContextId, evt.params.payload);
      }
    });

    try {
      await client.send('Runtime.enable');
      await client.send('Page.enable');
      await client.send('Runtime.addBinding', { name: HOST_BINDING });

      const probe = await client.send('Runtime.evaluate', {
        expression: '({ href: location.href, origin: location.origin, hasRoot: Boolean(document.querySelector("#root")), hasHostApp: Boolean(globalThis.createFileRoute || globalThis.electronNative || globalThis.sshRemote) })',
        returnByValue: true,
      });
      const info = probe?.result?.value || {};
      if (!info.origin || info.origin === 'null' || !info.hasRoot || !info.hasHostApp) {
        client.close();
        clients.delete(target.id);
        return;
      }

      const fallbackFetch = async reqHeaders => {
        const init = reqHeaders && Object.keys(reqHeaders).length ? `, ${JSON.stringify({ headers: reqHeaders })}` : '';
        const fetched = await client.send('Runtime.evaluate', {
          expression: `fetch('/main.js'${init}).then(async r => ({ status: r.status, source: r.ok ? await r.text() : '', headers: { etag: r.headers.get('etag') || '', 'last-modified': r.headers.get('last-modified') || '' } }))`,
          awaitPromise: true,
          returnByValue: true,
        });
        return fetched?.result?.value || null;
      };

      const declaredNames = await discoverNames(info.origin, fallbackFetch);
      const source = buildInjectedBundle({
        declaredNames,
        settings: settingsStore.get(),
        panelUrl: getPanelUrl(),
        version,
      });

      // Probe each new document on poll. Avoid stacking startup scripts across retries.
      const result = await client.send('Runtime.evaluate', { expression: source });
      if (result?.exceptionDetails) throw new Error(result.exceptionDetails.text || 'Injection failed');
      if (!await probeReady(client)) throw new Error('Native sidebar or @ menu not ready');
      if (stopped || client.closed) { client.close(); return; }
      clients.set(target.id, client);
      failures.delete(target.id);
    } catch (err) {
      failures.set(target.id, err?.message || String(err));
      client.close();
    }
  };

  function detach(id) {
    const client = clients.get(id);
    clients.delete(id);
    client?.close();
  }

  const poll = async () => {
    if (stopped) return;
    try {
      const portFile = getAntigravityDevToolsPortFile({ env });
      if (!existsSync(portFile)) {
        for (const id of clients.keys()) detach(id);
        activePort = null;
        lastError = 'DevToolsActivePort 不存在';
        syncRuntimeFile();
        return;
      }
      const port = Number(readFileSync(portFile, 'utf8').split(/\r?\n/)[0]?.trim());
      if (!Number.isInteger(port) || port < 1 || port > 65535) {
        for (const id of clients.keys()) detach(id);
        activePort = null;
        lastError = '除錯埠號無效';
        syncRuntimeFile();
        return;
      }
      if (activePort !== port) {
        for (const id of clients.keys()) detach(id);
        failures.clear();
      }
      activePort = port;
      const res = await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(2000) });
      if (!res.ok) throw new Error(`CDP HTTP ${res.status}`);
      const list = await res.json();
      const validIds = new Set();

      for (const target of Array.isArray(list) ? list : []) {
        if (target?.type !== 'page') continue;
        if (!isLoopbackHubUrl(target.url)) continue;
        validIds.add(target.id);
        const current = clients.get(target.id);
        if (current && !await probeReady(current).catch(() => false)) detach(target.id);
        if (!clients.has(target.id)) {
          await attachTarget(target);
        }
      }

      for (const [id, client] of clients.entries()) {
        if (!validIds.has(id)) {
          client.close();
          clients.delete(id);
        }
      }
      for (const id of failures.keys()) if (!validIds.has(id)) failures.delete(id);
      lastError = [...failures.values()].join(' | ') ||
        (clients.size ? '' : '找不到可連線的 Antigravity 視窗');
      syncRuntimeFile();
    } catch (err) {
      for (const id of clients.keys()) detach(id);
      lastError = err?.message || String(err);
      syncRuntimeFile();
    } finally {
      if (!stopped) {
        const starting = clients.size === 0 && !failures.size && Date.now() < startupDeadline;
        pollTimer = setTimeout(poll, starting ? STARTUP_RETRY_MS : WINDOW_POLL_MS);
        pollTimer.unref?.();
      }
    }
  };

  void poll();

  return {
    getStatus() {
      return {
        connected: clients.size > 0,
        attachedWindows: clients.size,
        port: activePort,
        lastError,
      };
    },
    async attachTargetToActiveComposer(target) {
      return this.attachReference(materializeTargetFile(target, { dataDir }));
    },
    async attachReference(materialized) {
      if (clients.size === 0) {
        return { ok: false, materialized, reason: 'cdp-disconnected' };
      }
      // Require exactly one focused, visible host. Recheck the route and focus in
      // the same evaluation that performs the insertion, or use clipboard fallback.
      const focused = 'document.hasFocus() && document.visibilityState === "visible"';
      const candidates = await Promise.all([...clients.values()].map(async client => {
        const info = await client.send('Runtime.evaluate', {
          expression: '(' + focused + ') ? location.href : null', returnByValue: true,
        }).catch(() => null);
        const href = info?.result?.value;
        return typeof href === 'string' && href ? {client,href} : null;
      }));
      const matches = candidates.filter(Boolean);
      if (matches.length !== 1) return {ok:false, materialized, reason:'ambiguous-composer'};
      const {client,href} = matches[0];
      const response = await client.send('Runtime.evaluate', {
        expression: `(${focused}) && location.href === ${JSON.stringify(href)} && globalThis.__computerUseNative?.attachMaterializedTarget?.(${JSON.stringify(materialized)})`,
        returnByValue: true,
      }).catch(() => null);
      return { ok: Boolean(response?.result?.value?.ok), materialized };
    },
    stop() {
      stopped = true;
      clearTimeout(pollTimer);
      unsubscribeSettings();
      for (const client of clients.values()) {
        try {
          void client.send('Runtime.evaluate', { expression: 'globalThis.__computerUseNative?.dispose?.();' }).catch(() => {});
        } catch {}
        client.close();
      }
      clients.clear();
      syncRuntimeFile();
    },
  };
}
