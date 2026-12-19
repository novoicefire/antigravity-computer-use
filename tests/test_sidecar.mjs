// Computer Use Sidecar 核心模組單元與整合測試（使用 Node.js 內建 node:test，全隔離暫存目錄，不觸碰真實設定與捷徑）。

import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Script, runInNewContext } from 'node:vm';
import { createServer } from 'node:net';
import { createServer as createHttpServer } from 'node:http';

import {
  createSettingsStore,
  DEFAULT_SETTINGS,
  sanitizeSettingsPatch,
  triggerGlowPreview,
  getGlowPreviewSignalPath,
} from '../sidecars/control-panel/lib/settings.mjs';
import {
  listMaterializedTargets,
  makeTargetSlug,
  materializeTargetFile,
  safeDomain,
} from '../sidecars/control-panel/lib/targets.mjs';
import {
  DEBUG_FLAG,
  injectDebugArg,
  removeDebugArg,
} from '../sidecars/control-panel/lib/launcher.mjs';
import {
  buildInjectedBundle,
  extractDeclaredNames,
  isLoopbackHubUrl,
  readLocalMainBundle,
  startCdpNativeHost,
} from '../sidecars/control-panel/lib/cdp-host.mjs';
import { readChromeFavicons } from '../sidecars/control-panel/lib/chrome-favicons.mjs';
import { createChromeTabDiscovery } from '../sidecars/control-panel/lib/chrome-discovery.mjs';
import { chromeMentionConnectOffer, chromeMentionKindVisible } from '../sidecars/control-panel/lib/chrome-mention.mjs';
import {
  findRemoteDebuggingAllowButton,
  isAllowButtonLabel,
  isChromeApprovalWindow,
  isRemoteDebuggingTitle,
  runRemoteDebuggingApproval,
  selectCursorOverlaysInsideDialog,
  selectAllowCursorOverlays,
} from '../sidecars/control-panel/lib/chrome-allow.mjs';
import { startControlPanelSidecar } from '../sidecars/control-panel/main.mjs';
import { checkPluginUpdate, runHealthChecks } from '../sidecars/control-panel/lib/doctor.mjs';
import { normalizeUiLanguage, resolveUiLocale, tUi } from '../sidecars/control-panel/lib/i18n.mjs';
import { buildReleasePackage, collectReleaseFiles, sha256Hex } from '../scripts/build-release.mjs';

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.listen(0, '127.0.0.1', () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on('error', reject);
  });
}

test('settings store persists, sanitizes bounds, notifies subscribers, and resets', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cu-settings-'));
  try {
    const store = createSettingsStore({ dataDir: dir });
    assert.deepEqual(store.get(), DEFAULT_SETTINGS);

    let notified = null;
    const unsub = store.subscribe(next => { notified = next; });
    const updated = store.update({
      glowColor: '34d399',
      glowHoldSec: 99,
      autoUpdateIntervalHours: -5,
      mentionShowDesktopWindows: false,
    });
    assert.equal(updated.glowColor, '#34D399');
    assert.equal(updated.cursorColor, 'auto');
    const colored = store.update({ cursorColor: 'a855f7' });
    assert.equal(colored.cursorColor, '#A855F7');
    assert.equal(sanitizeSettingsPatch({ cursorColor: 'nope' }, colored).cursorColor, '#A855F7');
    assert.equal(updated.glowHoldSec, 15);
    assert.equal(updated.autoUpdateIntervalHours, 0);
    assert.equal(updated.mentionShowDesktopWindows, false);
    assert.equal(notified.glowColor, '#34D399');
    unsub();

    assert.equal(sanitizeSettingsPatch({ glowColor: 'not-a-color' }, updated).glowColor, '#34D399');
    assert.equal(store.update({ uiLanguage: 'en' }).uiLanguage, 'en');
    assert.equal(sanitizeSettingsPatch({ uiLanguage: 'fr-FR' }, { uiLanguage: 'en' }).uiLanguage, 'en');
    assert.equal(store.update({ uiLanguage: 'zh-Hant' }).uiLanguage, 'zh-TW');

    const reset = store.reset();
    assert.deepEqual(reset, DEFAULT_SETTINGS);

    const sig = triggerGlowPreview({ color: '#4CCCE0', holdSec: 2, dataDir: dir });
    assert.ok(sig.nonce);
    assert.ok(existsSync(getGlowPreviewSignalPath(dir)));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('targets module materializes Chrome tab and Windows desktop target files cleanly', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cu-targets-'));
  try {
    assert.equal(safeDomain('https://github.com/novoicefire/antigravity-computer-use'), 'github.com');
    assert.match(makeTargetSlug('chrome-tab', 'github.com GitHub Issues'), /^chrome-tab-github-com/);

    const tabMat = materializeTargetFile({
      kind: 'chrome-tab',
      title: 'GitHub',
      url: 'https://github.com',
      domain: 'github.com',
      target_id: 'bt-1',
      tab_id: 'tab-9',
      pid: 1234,
      window_id: '555',
      viewing: true,
    }, { dataDir: dir });

    assert.ok(tabMat.uri.startsWith('file:///'));
    assert.ok(existsSync(tabMat.filePath));
    const tabMd = readFileSync(tabMat.filePath, 'utf8');
    assert.match(tabMd, /target_id=bt-1/);
    assert.match(tabMd, /tab_id=tab-9/);

    const winMat = materializeTargetFile({
      kind: 'window',
      title: 'LINE',
      processName: 'LINE',
      pid: 4321,
      window_id: '998877',
      minimized: false,
    }, { dataDir: dir });
    assert.ok(existsSync(winMat.filePath));
    const winMd = readFileSync(winMat.filePath, 'utf8');
    assert.match(winMd, /pid=4321/);
    assert.match(winMd, /window_id=998877/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('launcher debug arg injection and removal are idempotent', () => {
  assert.equal(injectDebugArg(''), DEBUG_FLAG);
  assert.equal(injectDebugArg('--foo'), `--foo ${DEBUG_FLAG}`);
  assert.equal(injectDebugArg(`--foo ${DEBUG_FLAG}`), `--foo ${DEBUG_FLAG}`);
  assert.equal(removeDebugArg(`--foo ${DEBUG_FLAG} --bar`), '--foo --bar');
});

test('chat mention offers a Chrome connect action until the browser is connected', () => {
  assert.equal(chromeMentionConnectOffer('connected'), null);
  assert.equal(chromeMentionConnectOffer('approval-required').label, '連線 Chrome');
  assert.equal(chromeMentionConnectOffer('approval-required').actionable, true);
  assert.equal(chromeMentionConnectOffer('not-enabled').actionable, false);
  assert.equal(chromeMentionConnectOffer('unavailable').actionable, true);
  assert.equal(chromeMentionKindVisible('chrome-connect', 'chrome'), true);
  assert.equal(chromeMentionKindVisible('chrome-connect', 'win'), false);
  assert.equal(chromeMentionKindVisible('window', ''), true);

  const bundle = buildInjectedBundle({ declaredNames: [], settings: DEFAULT_SETTINGS, panelUrl: 'http://127.0.0.1:9/' });
  assert.match(bundle, /function chromeMentionConnectOffer/);
  assert.match(bundle, /function refreshOpenComputerUseMention/);
  assert.doesNotMatch(bundle, /^\s*export\s+\{/m);
  assert.match(bundle, /opt\.action = \(\) => \{ void connectChromeFromMention\(\); \}/);
});

test('cdp-host extracts declared symbols and builds modular v2 bundle cleanly', async () => {
  const names = extractDeclaredNames('const MUa=function(a,b){},Shd=1;let Gy=2;var fooBar=3;');
  assert.deepEqual(names.sort(), ['Gy', 'MUa', 'Shd', 'fooBar']);

  const bundle = buildInjectedBundle({
    declaredNames: names,
    settings: DEFAULT_SETTINGS,
    panelUrl: 'http://127.0.0.1:9999/',
    version: '2.0.1',
  });
  assert.match(bundle, /function resolveComputerUseBindings/);
  assert.match(bundle, /function createComputerUsePage/);
  assert.match(bundle, /ComputerUseMentionCategory/);

  const dir = mkdtempSync(join(tmpdir(), 'cu-mat-list-'));
  try {
    const live = await listMaterializedTargets({ includeDesktopWindows: true, dataDir: dir });
    assert.ok(Array.isArray(live.tabs));
    assert.ok(Array.isArray(live.windows));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('injected bundle waits for the renderer before initializing', () => {
  const retries = new Set();
  const style = { remove() {} };
  const context = {
    document: {
      body: null,
      getElementById: id => id === 'cu-native-v2-styles' ? style : null,
      querySelector: () => null,
    },
    MutationObserver: class { observe() {} },
    addEventListener() {},
    setTimeout(callback) {
      retries.add(callback);
      return callback;
    },
    clearTimeout: callback => retries.delete(callback),
  };
  context.window = context;
  context.top = context;
  const bundle = buildInjectedBundle({ declaredNames: [], settings: DEFAULT_SETTINGS });
  runInNewContext(bundle, context);
  runInNewContext(bundle, context);
  assert.equal(retries.size, 1);
  assert.equal(context.__computerUseNative, undefined);

  context.__computerUseResolveBindings = () => {};
  context.__computerUseCreatePage = () => {};
  context.document.body = {};
  context.React = {};
  context.ReactDOM = { createRoot() {} };
  const [retry] = retries;
  retries.delete(retry);
  retry();
  assert.equal(retries.size, 0);
  assert.equal(typeof context.__computerUseNative.applySettings, 'function');
  assert.equal(Object.hasOwn(context, '__computerUseResolveBindings'), false);
  assert.equal(Object.hasOwn(context, '__computerUseCreatePage'), false);
  assert.equal(Object.hasOwn(context, 'resolveComputerUseBindings'), false);
  assert.equal(Object.hasOwn(context, 'createComputerUsePage'), false);
  assert.equal(Object.hasOwn(context, 'tUi'), false);
  assert.equal(Object.hasOwn(context, 'resolveUiLocale'), false);
});

test('sidebar leaves Powertools and its running group together without moving its own row again', () => {
  const children = [];
  let moves = 0;
  let renders = 0;
  let onMutation;
  let runFrame;
  const nav = {
    querySelector(selector) {
      const name = selector.split('"')[1];
      return children.find(row => row.name === name) || null;
    },
    insertBefore(row, before) {
      moves++;
      row.remove();
      children.splice(before ? children.indexOf(before) : children.length, 0, row);
    },
  };
  const newRow = name => ({
    name,
    get parentElement() { return children.includes(this) ? nav : null; },
    get isConnected() { return children.includes(this); },
    get nextElementSibling() { return children[children.indexOf(this) + 1] || null; },
    remove() {
      const index = children.indexOf(this);
      if (index !== -1) children.splice(index, 1);
    },
    setAttribute() {},
  });
  const plugins = newRow('plugins');
  const management = newRow('management');
  const runningGroup = newRow('sidebar-running-group');
  children.push(plugins, management, runningGroup);
  const route = {
    options: {},
    update(options) { this.options = options; },
  };
  const router = {
    navigate() {},
    buildRouteTree() {},
    routesById: { '/manager-layout/manager-landing-layout/computer-use': route },
  };
  plugins.closest = () => nav;
  plugins.__reactFiber$fixture = { tag: 10, memoizedProps: { value: router } };
  const context = {
    document: {
      body: {},
      getElementById: id => id === 'cu-native-v2-styles' ? { remove() {} } : null,
      querySelector: selector => selector === 'a[href="/customizations"]' ? plugins : null,
      querySelectorAll: () => [],
      createElement: () => newRow('computer-use'),
    },
    MutationObserver: class {
      constructor(callback) { onMutation = callback; }
      observe() {}
    },
    location: { pathname: '/powertools' },
    React: { createElement() {} },
    ReactDOM: { createRoot: () => ({ render: () => { renders++; } }) },
    createFileRoute() {},
    addEventListener() {},
    removeEventListener() {},
    clearTimeout() {},
    requestAnimationFrame(callback) { runFrame = callback; return 1; },
  };
  context.window = context;
  context.top = context;
  runInNewContext(buildInjectedBundle({}), context);

  const computerUse = children.at(-1);
  assert.deepEqual(children.map(row => row.name), ['plugins', 'management', 'sidebar-running-group', 'computer-use']);
  assert.equal(management.nextElementSibling, runningGroup);
  for (let i = 0; i < 3; i++) {
    onMutation();
    runFrame();
  }
  assert.equal(moves, 1);
  assert.equal(renders, 1);

  runningGroup.remove();
  onMutation();
  runFrame();
  assert.equal(management.nextElementSibling, computerUse);
  assert.equal(moves, 1);
  assert.equal(renders, 1);
});

test('injected bundle registers Computer Use via dynamicContextCategories without IIFE globals', () => {
  const dyn = {
    providers: new Map(),
    listeners: new Set(),
    subscribe(fn) {
      this.listeners.add(fn);
      return () => this.listeners.delete(fn);
    },
  };
  let listenerCalls = 0;
  dyn.subscribe(() => { listenerCalls++; });
  const registry = { get: key => (key === 'dynamicContextCategories' ? dyn : null) };
  const anchorEl = {
    __reactFiber$test: { tag: 10, memoizedProps: { value: registry }, return: null },
  };
  const context = {
    document: {
      body: {},
      getElementById: id => id === 'cu-native-v2-styles' ? { remove() {} } : null,
      querySelector: selector => selector === '[data-testid="agent-input-box"]' ? anchorEl : null,
      querySelectorAll: () => [],
      createElement: () => ({ setAttribute() {}, remove() {} }),
    },
    MutationObserver: class { observe() {} disconnect() {} },
    location: { pathname: '/' },
    React: { createElement() {} },
    ReactDOM: { createRoot: () => ({ render() {}, unmount() {} }) },
    addEventListener() {},
    removeEventListener() {},
    clearTimeout() {},
    requestAnimationFrame() { return 1; },
  };
  context.window = context;
  context.top = context;

  runInNewContext(buildInjectedBundle({ declaredNames: [], settings: DEFAULT_SETTINGS }), context);
  assert.equal(dyn.providers.has('cu'), true);
  assert.equal(dyn.providers.has('tab'), true);
  assert.equal(dyn.providers.has('win'), true);
  const other = { trigger: 'tab' };
  dyn.providers.set('tab',other);
  context.__computerUseNative.applySettings({uiLanguage:'en'});
  assert.equal(dyn.providers.get('tab'),other);
  assert.equal(dyn.providers.get('cu').categoryLabel, 'Computer Use');
  assert.ok(listenerCalls >= 1);

  // 模擬外部重置 dyn.providers 後，keepAliveListener 應自動補回 'cu'
  dyn.providers = new Map();
  for (const fn of [...dyn.listeners]) fn();
  assert.equal(dyn.providers.has('cu'), true);

  // 卸載時應乾淨移除 'cu'
  context.__computerUseNative.dispose();
  assert.equal(dyn.providers.size, 0);
});

test('attachMaterializedTarget dispatches native Lexical dynamicContext paste without obfuscated bindings', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cu-lexical-paste-'));
  try {
    const tabRef = materializeTargetFile({
      kind: 'chrome-tab',
      title: '(21) YouTube',
      domain: 'www.youtube.com',
      url: 'https://www.youtube.com/',
      viewing: true,
      cdpTargetId: 'ABCDEF1234',
      faviconUrl: 'data:image/png;base64,' + 'A'.repeat(40000),
    }, { dataDir: dir });
    assert.equal(tabRef.dynamicContext.providerLabel, 'tab');
    assert.equal(tabRef.dynamicContext.itemLabel, '● (21) YouTube');
    assert.equal(tabRef.dynamicContext.iconUri, 'chrome_product');
    assert.equal(tabRef.dynamicContext.uri, tabRef.uri);

    const winRef = materializeTargetFile({
      kind: 'window',
      title: 'Status',
      processName: 'Typeless',
      pid: 21828,
      window_id: 99,
    }, { dataDir: dir });
    assert.equal(winRef.dynamicContext.providerLabel, 'win');
    assert.equal(winRef.dynamicContext.itemLabel, 'Status');
    assert.equal(winRef.dynamicContext.iconUri, 'computer');

    let dispatched = null;
    const fakeRoot = {
      isConnected: true,
      focus() {},
      contains() { return true; },
      dispatchEvent(evt) {
        dispatched = evt;
        evt.defaultPrevented = true;
        return false;
      },
    };
    const fakeEditor = {
      _config: { namespace: 'Input' },
      _editable: true,
      _rootElement: fakeRoot,
    };
    const edEl = { __lexicalEditor: fakeEditor };
    class FakeDataTransfer {
      constructor() { this.map = new Map(); }
      setData(type, val) { this.map.set(type, val); }
      getData(type) { return this.map.get(type) || ''; }
    }
    class FakeClipboardEvent {
      constructor(type, init) {
        this.type = type;
        this.clipboardData = init.clipboardData;
        this.defaultPrevented = false;
      }
    }
    const context = {
      document: {
        body: {},
        head: { appendChild() {} },
        getElementById: () => null,
        querySelector: selector => selector.includes('contenteditable') ? edEl : null,
        querySelectorAll: () => [],
        createElement: () => ({ setAttribute() {}, remove() {} }),
      },
      DataTransfer: FakeDataTransfer,
      ClipboardEvent: FakeClipboardEvent,
      MutationObserver: class { observe() {} disconnect() {} },
      location: { pathname: '/' },
      React: { createElement() {} },
      ReactDOM: { createRoot: () => ({ render() {}, unmount() {} }) },
      getSelection: () => ({ rangeCount: 1, anchorNode: fakeRoot }),
      addEventListener() {},
      removeEventListener() {},
      clearTimeout() {},
      requestAnimationFrame() { return 1; },
    };
    context.window = context;
    context.top = context;

    runInNewContext(buildInjectedBundle({ declaredNames: [], settings: DEFAULT_SETTINGS }), context);
    const result = context.__computerUseNative.attachMaterializedTarget(tabRef);
    assert.equal(result.ok, true);
    assert.equal(result.mode, 'native-lexical-paste');
    assert.equal(dispatched.type, 'paste');
    assert.equal(dispatched.clipboardData.getData('text/plain'), '');
    const parsed = JSON.parse(dispatched.clipboardData.getData('application/x-lexical-editor'));
    assert.equal(parsed.namespace, 'Input');
    assert.equal(parsed.nodes[0].type, 'contextScopeItemMention');
    assert.equal(parsed.nodes[0].trigger, '@');
    const scope = JSON.parse(parsed.nodes[0].data.data);
    assert.equal(scope.dynamicContext.providerLabel, 'tab');
    assert.equal(scope.dynamicContext.itemLabel, '● (21) YouTube');
    assert.equal(scope.dynamicContext.uri, tabRef.uri);
    context.__computerUseNative.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('sidecar discovers a debug port published after its first startup check', { timeout: 3000 }, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cu-startup-'));
  let onProbe;
  const probed = new Promise(resolve => { onProbe = resolve; });
  const server = createHttpServer((req, res) => {
    assert.equal(req.url, '/json/list');
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('[]');
    onProbe(Date.now());
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const portFile = join(dir, 'DevToolsActivePort');
  const host = startCdpNativeHost({
    settingsStore: createSettingsStore({ dataDir: dir }),
    dataDir: dir,
    env: { ANTIGRAVITY_CDP_PORT_FILE: portFile },
  });
  t.after(async () => {
    host.stop();
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  assert.equal(host.getStatus().port, null);
  const publishedAt = Date.now();
  writeFileSync(portFile, String(server.address().port));
  const elapsed = (await probed) - publishedAt;
  t.diagnostic(`Startup rediscovery after port publication: ${elapsed} ms`);
  assert.ok(elapsed < 2000, `expected to retry before the steady-state poll, took ${elapsed} ms`);
});

test('Chrome favicon cache prefers the open page and only falls back on the same origin', async t => {
  const { DatabaseSync } = await import('node:sqlite');
  const dir = mkdtempSync(join(tmpdir(), 'cu-favicons-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const profile = join(dir, 'Profile 2');
  mkdirSync(profile);
  writeFileSync(join(dir, 'Local State'), JSON.stringify({ profile: { last_used: 'Profile 2' } }));
  const db = new DatabaseSync(join(profile, 'Favicons'));
  const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+/lxcAAAAASUVORK5CYII=', 'base64');
  try {
    db.exec(`
      CREATE TABLE icon_mapping (page_url TEXT, icon_id INTEGER);
      CREATE TABLE favicons (id INTEGER PRIMARY KEY, icon_type INTEGER);
      CREATE TABLE favicon_bitmaps (icon_id INTEGER, width INTEGER, height INTEGER, last_updated INTEGER, image_data BLOB);
      INSERT INTO icon_mapping VALUES ('https://example.com/current', 1), ('https://example.com/', 2);
      INSERT INTO favicons VALUES (1, 1), (2, 1);
    `);
    const bitmap = db.prepare('INSERT INTO favicon_bitmaps VALUES (?, ?, ?, ?, ?)');
    bitmap.run(1, 16, 16, 10, png);
    bitmap.run(2, 32, 32, 20, Buffer.from('not an image'));
  } finally {
    db.close();
  }
  const valid = 'https://example.com/current#section';
  const uncached = 'https://elsewhere.example/current';
  const icons = await readChromeFavicons({ portFile: join(dir, 'DevToolsActivePort') }, [valid, uncached, 'chrome://settings']);
  assert.equal(icons.get(valid), `data:image/png;base64,${png.toString('base64')}`);
  assert.equal(icons.has(uncached), false);
  assert.equal(icons.has('chrome://settings'), false);
  assert.equal(icons.size, 1);
});

test('Chrome approval mode only opens a socket on request and then returns live page targets', async t => {
  const server = createHttpServer((request, response) => {
    assert.equal(request.url, '/json/list');
    response.writeHead(404);
    response.end();
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const endpoint = { port: server.address().port, wsPath: '/devtools/browser' };
  let opens = 0;
  let authorize;
  let chromeResponds = true;
  const client = {
    closed: false,
    close() { this.closed = true; },
    async send(method) {
      assert.equal(method, 'Target.getTargets');
      if (!chromeResponds) throw new Error('Target.getTargets timed out');
      return { targetInfos: [
        { targetId: 'open-page', type: 'page', url: 'https://example.com/', title: 'Example' },
        { targetId: 'other-target', type: 'worker' },
      ] };
    },
  };
  let approvals = 0;
  let stopped = 0;
  const discovery = createChromeTabDiscovery({
    approve() {
      approvals += 1;
      return () => { stopped += 1; };
    },
    connectSocket(url) {
      assert.equal(url, `ws://127.0.0.1:${endpoint.port}/devtools/browser`);
      opens++;
      return new Promise(resolve => { authorize = () => resolve(client); });
    },
  });
  t.after(async () => {
    discovery.disconnect();
    await new Promise(resolve => server.close(resolve));
  });

  assert.equal((await discovery.list(endpoint)).state, 'approval-required');
  assert.equal(opens, 0);
  const first = discovery.connect(endpoint);
  const second = discovery.connect(endpoint);
  assert.equal((await discovery.list(endpoint)).state, 'approval-required');
  assert.equal(opens, 1);
  authorize();
  await Promise.all([first, second]);
  assert.equal(approvals, 1);
  assert.equal(stopped, 1);
  const approved = await discovery.list(endpoint);
  assert.equal(approved.state, 'connected');
  assert.deepEqual(approved.targets.map(target => target.id), ['open-page']);

  chromeResponds = false;
  assert.deepEqual(await discovery.list(endpoint), { state: 'unavailable', targets: [] });
  assert.equal(client.closed, false);

  chromeResponds = true;
  const recovered = await discovery.list(endpoint);
  assert.equal(recovered.state, 'connected');
  assert.deepEqual(recovered.targets.map(target => target.id), ['open-page']);
  assert.equal(opens, 1);

  discovery.disconnect();
  assert.equal(client.closed, true);
  assert.equal((await discovery.list(endpoint)).state, 'approval-required');
  assert.equal(opens, 1);
});

test('remote debugging approval clicks only the browser Allow button', async () => {
  const dialog = {
    window_title: 'Example - Google Chrome',
    ui_tree_revision: 4,
    observations: [{ label: '允許遠端偵錯嗎？', role: 'Text', element_index: 1 }],
    elements: [
      { label: '允許', role: 'Button', element_token: 's00000003:2', element_index: 2, parent_index: 1, enabled: true },
      { label: '拒絕', role: 'Button', element_token: 's00000003:3', element_index: 3, parent_index: 1 },
      { label: '前往設定關閉', role: 'Button', element_token: 's00000003:4', element_index: 4, parent_index: 1 },
      { label: '允許', role: 'Button', element_token: 's00000003:9', element_index: 9, in_web_content: true, parent_index: 8 },
    ],
  };
  assert.deepEqual(findRemoteDebuggingAllowButton({
    windowTitle: dialog.window_title,
    elements: dialog.elements,
    observations: dialog.observations,
  }), { elementToken: 's00000003:2' });
  assert.deepEqual(findRemoteDebuggingAllowButton({
    windowTitle: 'Allow remote debugging?',
    elements: [{ label: 'Allow', role: 'Button', element_token: 's2:1', enabled: true }],
  }), { elementToken: 's2:1' });
  assert.equal(findRemoteDebuggingAllowButton({
    windowTitle: 'Example - Google Chrome',
    elements: [{ label: 'Allow', role: 'Button', element_token: 's1:1', in_web_content: true }],
    observations: [{ label: 'Allow remote debugging?', in_web_content: true }],
  }), null);
  assert.equal(isChromeApprovalWindow({ app_name: 'chrome.exe', title: 'Example - Google Chrome', minimized: true }), false);
  assert.equal(isChromeApprovalWindow({ app_name: 'notepad.exe', title: 'Untitled - Notepad' }), false);

  let resolveDone;
  const done = new Promise(resolve => { resolveDone = resolve; });
  const calls = [];
  const result = await runRemoteDebuggingApproval({
    done,
    sleep: async () => {},
    callTool: async (tool, args) => {
      calls.push({ tool, args });
      if (tool === 'list_windows') {
        return { windows: [{ app_name: 'chrome.exe', title: 'Example - Google Chrome', pid: 9, window_id: 70, minimized: false, is_on_screen: true }] };
      }
      if (tool === 'get_window_state') return dialog;
      resolveDone();
      return { ok: true };
    },
  });
  assert.equal(result.clicks, 1);
  const click = calls.find(call => call.tool === 'click');
  assert.equal(click.args.element_token, 's00000003:2');
  assert.equal(click.args.delivery_mode, 'background');
  assert.equal(click.args.session, 'agy-chrome-allow');
  assert.equal(click.args.target, undefined);
  assert.equal(click.args.ui_tree_revision, undefined);
  assert.equal(calls.some(call => call.tool === 'click' && call.args.element_token !== 's00000003:2'), false);

  const dialogBounds = { x: 978, y: 204, width: 924, height: 500 };
  assert.deepEqual(selectCursorOverlaysInsideDialog([
    { hwnd: 11, x: 1400, y: 400, width: 24, height: 24 },
    { hwnd: 22, x: 10, y: 10, width: 24, height: 24 },
    { hwnd: 33, x: 1890, y: 400, width: 40, height: 20 },
  ], dialogBounds), [11]);
  assert.deepEqual(selectAllowCursorOverlays([
    { hwnd: 11, x: 1400, y: 400, width: 24, height: 24, z: 1 },
    { hwnd: 22, x: 10, y: 10, width: 24, height: 24, z: 1 },
    { hwnd: 33, x: 0, y: 0, width: 2880, height: 1620, z: 1 },
    { hwnd: 44, x: 0, y: 0, width: 2880, height: 1620, z: 20 },
    { hwnd: 55, x: 3000, y: 0, width: 1920, height: 1080, z: 1 },
  ], dialogBounds, { foregroundZ: 10 }), [11, 33]);
  assert.deepEqual(selectCursorOverlaysInsideDialog([{ hwnd: 1, x: 0, y: 0, width: 10, height: 10 }], null), []);

  const watched = [];
  let resolveDialog;
  const dialogDone = new Promise(resolve => { resolveDialog = resolve; });
  await runRemoteDebuggingApproval({
    done: dialogDone,
    sleep: async () => {},
    pinCursor: {
      watch(hwnd) { watched.push(hwnd); },
      stop() {},
    },
    callTool: async tool => {
      if (tool === 'list_windows') {
        return {
          windows: [
            { app_name: 'chrome.exe', title: '允許遠端偵錯嗎？', pid: 9, window_id: 39192594, minimized: false, is_on_screen: true },
            { app_name: 'chrome.exe', title: 'Example - Google Chrome', pid: 9, window_id: 70, minimized: false, is_on_screen: true },
          ],
        };
      }
      if (tool === 'get_window_state') {
        resolveDialog();
        return {
          window_title: '允許遠端偵錯嗎？',
          elements: [{ label: '允許', role: 'Button', element_token: 's00000016:3', enabled: true }],
        };
      }
      return { ok: true };
    },
  });
  assert.ok(watched.includes(39192594));
  assert.equal(watched.includes(70), false);

  const ac = new AbortController();
  const skipped = [];
  await runRemoteDebuggingApproval({
    signal: ac.signal,
    sleep: async () => {},
    callTool: async (tool, args) => {
      skipped.push(tool);
      if (tool === 'get_window_state') {
        ac.abort();
        return {
          elements: [{ label: '允許', role: 'Button', element_token: 's9:1', in_web_content: true }],
          observations: [{ label: '允許遠端偵錯嗎？', in_web_content: true }],
        };
      }
      return { windows: [{ app_name: 'chrome.exe', title: 'Example - Google Chrome', pid: 9, window_id: 70 }] };
    },
  });
  assert.equal(skipped.includes('click'), false);

  let nativeDone;
  const nativeFinished = new Promise(resolve => { nativeDone = resolve; });
  const nativeCalls = [];
  const nativeResult = await runRemoteDebuggingApproval({
    done: nativeFinished,
    sleep: async () => {},
    clickNative: async () => {
      nativeCalls.push('uia');
      nativeDone();
      return 'clicked';
    },
    callTool: async tool => {
      nativeCalls.push(tool);
      return { windows: [] };
    },
  });
  assert.equal(nativeResult.clicks, 1);
  assert.deepEqual(nativeCalls, ['uia']);
});

test('remote debugging approval ignores screen position, unknown labels, and a missing cursor pin', async () => {
  assert.equal(isRemoteDebuggingTitle('remote debugging'), false);
  assert.equal(isRemoteDebuggingTitle('要允许远程调试吗？'), true);
  assert.equal(isRemoteDebuggingTitle('允許遠端偵錯嗎？'), true);
  assert.equal(isAllowButtonLabel('允許'), true);
  assert.equal(isAllowButtonLabel('OK'), false);
  assert.equal(isAllowButtonLabel('拒絕'), false);
  assert.equal(isChromeApprovalWindow({
    app_name: 'chrome.exe',
    title: '允許遠端偵錯嗎？',
    minimized: false,
    is_on_screen: false,
  }), true);
  assert.equal(isChromeApprovalWindow({ app_name: 'msedge.exe', title: 'Allow remote debugging?' }), false);
  assert.equal(findRemoteDebuggingAllowButton({
    windowTitle: 'Allow remote debugging?',
    elements: [
      { label: 'Allow', role: 'Button', element_token: 's1:1', enabled: true },
      { label: 'Allow', role: 'Button', element_token: 's1:2', enabled: true },
    ],
  }), null);

  const calls = [];
  const result = await runRemoteDebuggingApproval({
    sleep: async () => {},
    pinCursor: {
      ready() { return Promise.reject(new Error('pin missing')); },
      watch() {},
      stop() {},
    },
    callTool: async (tool, args) => {
      calls.push({ tool, args });
      if (tool === 'list_windows') {
        return {
          windows: [
            { app_name: 'chrome.exe', title: '允許遠端偵錯嗎？', pid: 9, window_id: 11, minimized: false, is_on_screen: false },
            { app_name: 'msedge.exe', title: 'Allow remote debugging?', pid: 8, window_id: 12, minimized: false, is_on_screen: true },
          ],
        };
      }
      if (tool === 'get_window_state') {
        return {
          window_title: '允許遠端偵錯嗎？',
          elements: [{ label: '允許', role: 'Button', element_token: 's11:1', enabled: true }],
        };
      }
      return { ok: true };
    },
  });
  assert.equal(result.clicks, 1);
  const listed = calls.find(call => call.tool === 'list_windows');
  assert.equal(listed.args.on_screen_only, false);
  const click = calls.find(call => call.tool === 'click');
  assert.equal(click.args.pid, 9);
  assert.equal(click.args.element_token, 's11:1');
  assert.equal(click.args.x, undefined);
  assert.equal(click.args.y, undefined);

  let finished;
  const done = new Promise(resolve => { finished = resolve; });
  const clicked = [];
  await runRemoteDebuggingApproval({
    done,
    sleep: async () => {},
    callTool: async (tool, args) => {
      if (tool === 'list_windows') {
        return {
          windows: [
            { app_name: 'chrome.exe', title: 'Allow remote debugging?', pid: 3, window_id: 21, minimized: false, is_on_screen: false },
            { app_name: 'chrome.exe', title: '要允许远程调试吗？', pid: 4, window_id: 22, minimized: false, is_on_screen: true },
          ],
        };
      }
      if (tool === 'get_window_state') {
        return {
          window_title: args.window_id === 22 ? '要允许远程调试吗？' : 'Allow remote debugging?',
          elements: [{ label: args.window_id === 22 ? '允许' : 'Allow', role: 'Button', element_token: `s${args.window_id}:1`, enabled: true }],
        };
      }
      clicked.push(args.pid);
      if (clicked.length >= 2) finished();
      return { ok: true };
    },
  });
  assert.deepEqual(clicked.sort(), [3, 4]);
});

test('remote debugging approval pins embedded Chrome windows before inspection and settles cursor on click', async () => {
  const embeddedEvents = [];
  let resolveEmbedded;
  const embeddedDone = new Promise(resolve => { resolveEmbedded = resolve; });
  const embeddedResult = await runRemoteDebuggingApproval({
    done: embeddedDone,
    sleep: async () => {},
    pinCursor: {
      ready() { embeddedEvents.push('ready'); return Promise.resolve(); },
      watch(hwnd) { embeddedEvents.push(`watch:${hwnd}`); },
      settle() { embeddedEvents.push('settle'); },
      stop() { embeddedEvents.push('stop'); },
    },
    callTool: async (tool, args) => {
      embeddedEvents.push(`${tool}:${args.window_id ?? ''}`);
      if (tool === 'list_windows') {
        return {
          windows: [
            { app_name: 'chrome.exe', title: 'Example - Google Chrome', pid: 5, window_id: 777, minimized: false, is_on_screen: true },
          ],
        };
      }
      if (tool === 'get_window_state') {
        return {
          window_title: 'Example - Google Chrome',
          elements: [
            { label: '允許遠端偵錯嗎？', role: 'Text', element_token: 's1:1', in_web_content: false },
            { label: '允許', role: 'Button', element_token: 's1:2', enabled: true, in_web_content: false },
          ],
        };
      }
      if (tool === 'click') {
        resolveEmbedded();
        return { ok: true };
      }
      return { ok: true };
    },
  });
  assert.equal(embeddedResult.clicks, 1);
  assert.ok(embeddedEvents.indexOf('watch:777') >= 0);
  assert.ok(embeddedEvents.indexOf('watch:777') < embeddedEvents.indexOf('get_window_state:777'));
  assert.equal(embeddedEvents.at(-1), 'settle');
  assert.equal(embeddedEvents.includes('stop'), false);

  const ac = new AbortController();
  const abortEvents = [];
  await runRemoteDebuggingApproval({
    signal: ac.signal,
    sleep: async () => {},
    pinCursor: {
      watch(hwnd) { abortEvents.push(`watch:${hwnd}`); },
      settle() { abortEvents.push('settle'); },
      stop() { abortEvents.push('stop'); },
    },
    callTool: async () => {
      ac.abort();
      return { windows: [] };
    },
  });
  assert.equal(abortEvents.includes('stop'), true);
  assert.equal(abortEvents.includes('settle'), false);
});

test('health check recognizes Chrome with and without HTTP tab discovery', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'cu-chrome-doctor-'));
  let status = 404;
  let body = '';
  const server = createHttpServer((req, res) => {
    assert.equal(req.url, '/json/list');
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => {
    await new Promise(resolve => server.close(resolve));
    rmSync(dir, { recursive: true, force: true });
  });
  const env = {
    ...process.env,
    LOCALAPPDATA: dir,
    ANTIGRAVITY_CDP_PORT_FILE: join(dir, 'missing-agy-port'),
  };
  const report = async () => {
    const { checks } = await runHealthChecks({ env, home: dir });
    return checks.find(check => check.id === 'chrome-cdp');
  };

  assert.match((await report()).detail, /尚未偵測到/);

  const chromeDir = join(dir, 'Google', 'Chrome', 'User Data');
  mkdirSync(chromeDir, { recursive: true });
  const portFile = join(chromeDir, 'DevToolsActivePort');
  writeFileSync(portFile, `${server.address().port}\n/devtools/browser`);
  const approvalMode = await report();
  assert.equal(approvalMode.level, 'pass');
  assert.match(approvalMode.detail, /電腦操作點擊「允許」/);

  body = 'not a Chrome endpoint';
  const unreachable = await report();
  assert.equal(unreachable.level, 'warn');
  assert.match(unreachable.detail, /暫時無法讀取分頁/);

  status = 200;
  body = JSON.stringify([{ type: 'page' }, { type: 'worker' }]);
  const discovery = await report();
  assert.equal(discovery.level, 'pass');
  assert.match(discovery.detail, /1 個分頁/);
});

test('Sidecar HTTP server enforces token auth and serves panel & settings API', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cu-http-'));
  const port = await getFreePort();
  const token = 'test-secret-token-123';
  createSettingsStore({ dataDir: dir }).update({ autoPatchShortcut: false });
  const sidecar = await startControlPanelSidecar({
    dataDir: dir,
    env: {
      ...process.env,
      ANTIGRAVITY_SIDECAR_WEB_PORT: String(port),
      ANTIGRAVITY_SIDECAR_UI_TOKEN: token,
      ANTIGRAVITY_CDP_PORT_FILE: join(dir, 'missing-DevToolsActivePort'),
    },
  });

  try {
    // 禁止未授權存取 API
    const unauth = await fetch(`http://127.0.0.1:${port}/api/state`);
    assert.equal(unauth.status, 401);

    // 授權取得 HTML 面板
    const htmlRes = await fetch(`http://127.0.0.1:${port}/?token=${token}`);
    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.match(html, /Computer Use/);
    assert.match(html, /href="https:\/\/github\.com\/novoicefire\/antigravity-computer-use" target="_blank" rel="noopener noreferrer"/);
    assert.match(html, /href="https:\/\/github\.com\/novoicefire\/antigravity-computer-use\/releases" target="_blank" rel="noopener noreferrer"/);
    assert.match(html, /href="https:\/\/github\.com\/novoicefire\/antigravity-computer-use\/issues" target="_blank" rel="noopener noreferrer"/);
    const panelScript = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
    assert.ok(panelScript);
    assert.doesNotThrow(() => new Script(panelScript, { filename: 'panel.html' }));

    // 授權讀寫設定
    const postRes = await fetch(`http://127.0.0.1:${port}/api/settings`, {
      method: 'POST',
      headers: { 'x-sidecar-token': token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ glowColor: '#A78BFA', glowHoldSec: 5 }),
    });
    assert.equal(postRes.status, 200);
    const body = await postRes.json();
    assert.equal(body.ok, true);
    assert.equal(body.settings.glowColor, '#A78BFA');
    assert.equal(body.settings.glowHoldSec, 5);

    // 查詢非同步更新初始狀態
    const updRes = await fetch(`http://127.0.0.1:${port}/api/update/status`, {
      headers: { 'x-sidecar-token': token },
    });
    assert.equal(updRes.status, 200);
    const updBody = await updRes.json();
    assert.equal(updBody.ok, true);
    assert.equal(updBody.status.running, false);
    assert.equal(updBody.status.stage, 'idle');

    // 驗證 /i18n.js 與雙語 /api/doctor?lang=en 端點
    const i18nRes = await fetch(`http://127.0.0.1:${port}/i18n.js`);
    assert.equal(i18nRes.status, 200);
    const i18nJs = await i18nRes.text();
    assert.match(i18nJs, /__computerUseI18n/);
    assert.doesNotMatch(i18nJs, /^\s*export\s+\{/m);
    assert.doesNotThrow(() => new Script(i18nJs, { filename: 'i18n.js' }));

    const docEnRes = await fetch(`http://127.0.0.1:${port}/api/doctor?lang=en`, {
      headers: { 'x-sidecar-token': token },
    });
    assert.equal(docEnRes.status, 200);
    const docEn = await docEnRes.json();
    assert.equal(docEn.ok, true);
    assert.equal(docEn.report.locale, 'en');
    assert.equal(docEn.report.checks.find(c => c.id === 'os')?.label, 'Operating System');
  } finally {
    sidecar.shutdown();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('build-release packages clean plugin files with matching SHA-256 and validates tag', () => {
  const dir = mkdtempSync(join(tmpdir(), 'cu-release-'));
  try {
    const version = JSON.parse(readFileSync('plugin.json','utf8')).version;
    const res = buildReleasePackage({ outDir: dir, expectedTag: 'v'+version });
    assert.equal(res.version,version);
    assert.equal(res.zipName,'computer-use-v'+version+'.zip');
    assert.ok(existsSync(res.zipPath));
    assert.ok(existsSync(res.shaPath));

    const zipBytes = readFileSync(res.zipPath);
    assert.equal(sha256Hex(zipBytes), res.sha256);
    const shaLine = readFileSync(res.shaPath, 'utf8').trim();
    assert.equal(shaLine, `${res.sha256}  ${res.zipName}`);

    const relPaths = collectReleaseFiles('.').map(f => f.relPath);
    assert.ok(relPaths.includes('plugin.json'));
    assert.ok(relPaths.includes('assets/logo.png'));
    assert.ok(relPaths.includes('assets/cover.jpg'));
    assert.ok(relPaths.includes('README.md'));
    assert.ok(relPaths.includes('README_ZH-TW.md'));
    assert.ok(relPaths.every(p => !p.startsWith('.git/') && !p.startsWith('dist/') && !p.includes('__pycache__')));

    assert.throws(() => buildReleasePackage({ outDir: dir, expectedTag: 'v9.9.9' }), /不一致/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('isLoopbackHubUrl accepts local http (with port) and https URLs and rejects others', () => {
  for (const url of [
    'http://127.0.0.1:50125/c/abc',
    'http://localhost:5000/',
    'http://[::1]:5000/',
    'https://127.0.0.1:5000/',
    'https://localhost/',
  ]) {
    assert.equal(isLoopbackHubUrl(url), true, url);
  }

  for (const url of [
    'http://localhost/',
    'http://localhost:0/',
    'http://127.0.0.1/',
    'http://user@127.0.0.1:5000/',
    'https://example.com/',
    'ws://127.0.0.1:5000/',
    'file:///c/abc',
    'not-a-url',
  ]) {
    assert.equal(isLoopbackHubUrl(url), false, url);
  }
});

test('readLocalMainBundle reads /main.js over http with ETag support and rejects invalid origins', async t => {
  const etag = '"main-v240"';
  const body = 'var cuDemo = 42;';
  const server = createHttpServer((req, res) => {
    assert.equal(req.url, '/main.js');
    if (req.headers['if-none-match'] === etag) {
      res.writeHead(304, { ETag: etag });
      res.end();
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/javascript', ETag: etag });
    res.end(body);
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise(resolve => server.close(resolve)));

  const origin = `http://127.0.0.1:${server.address().port}`;
  const first = await readLocalMainBundle(origin);
  assert.equal(first.status, 200);
  assert.equal(first.source, body);

  const cached = await readLocalMainBundle(origin, { 'If-None-Match': etag });
  assert.equal(cached.status, 304);

  await assert.rejects(() => readLocalMainBundle('http://127.0.0.1'), /僅支援本機 Antigravity 介面/);
  await assert.rejects(() => readLocalMainBundle('https://example.com'), /僅支援本機 Antigravity 介面/);
  await assert.rejects(() => readLocalMainBundle('not-a-url'), /僅支援本機 Antigravity 介面/);
});

test('checkPluginUpdate compares local, remote, and cua-driver versions cleanly', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'cu-upd-check-'));
  const driverHtml = [
    '<a href="/trycua/cua/releases/tag/nightly-cua-driver-rs-v0.99.0-nightly.20261212.1">nightly</a>',
    '<a href="/trycua/cua/releases/tag/cua-driver-v9.9.9">swift</a>',
    '<a href="/trycua/cua/releases/tag/cua-driver-rs-v0.75.0-rc.1">rc</a>',
    '<a href="/trycua/cua/releases/tag/cua-driver-rs-v0.73.7">prev</a>',
    '<a href="/trycua/cua/releases/tag/cua-driver-rs-v0.74.0">latest</a>',
  ].join('\n');
  const mockFetch = pluginVer => async url => {
    if (String(url).includes('github.com/trycua/cua/releases')) {
      return { ok: true, text: async () => driverHtml };
    }
    return { ok: true, json: async () => ({ version: pluginVer }) };
  };
  try {
    writeFileSync(join(dir, 'plugin.json'), JSON.stringify({ name: 'computer-use', version: '2.1.4' }));

    const newer = await checkPluginUpdate({
      pluginRoot: dir,
      driverVersion: '0.73.7',
      fetchImpl: mockFetch('2.2.0'),
    });
    assert.equal(newer.ok, true);
    assert.equal(newer.currentVersion, '2.1.4');
    assert.equal(newer.latestVersion, '2.2.0');
    assert.equal(newer.hasUpdate, true);
    assert.equal(newer.driverVersion, '0.73.7');
    assert.equal(newer.latestDriverVersion, '0.74.0');
    assert.equal(newer.driverHasUpdate, true);

    const same = await checkPluginUpdate({
      pluginRoot: dir,
      driverVersion: '0.74.0',
      fetchImpl: mockFetch('2.1.4'),
    });
    assert.equal(same.hasUpdate, false);
    assert.equal(same.latestDriverVersion, '0.74.0');
    assert.equal(same.driverHasUpdate, false);

    const offline = await checkPluginUpdate({
      pluginRoot: dir,
      driverVersion: '0.73.7',
      fetchImpl: async () => { throw new Error('offline'); },
    });
    assert.equal(offline.ok, true);
    assert.equal(offline.hasUpdate, false);
    assert.equal(offline.driverHasUpdate, false);
    assert.match(offline.error, /offline/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('bilingual i18n resolves auto system locales and localizes mention & health checks', async () => {
  assert.equal(normalizeUiLanguage('zh-Hant-TW'), 'zh-TW');
  assert.equal(normalizeUiLanguage('en-US'), 'en');
  assert.equal(normalizeUiLanguage('auto'), 'auto');
  assert.equal(resolveUiLocale('auto', 'en-US'), 'en');
  assert.equal(resolveUiLocale('auto', 'ja-JP'), 'en');
  assert.equal(resolveUiLocale('auto', 'zh-TW'), 'zh-TW');
  assert.equal(resolveUiLocale('auto', 'zh-CN'), 'zh-TW');
  assert.equal(resolveUiLocale('en', 'zh-TW'), 'en');
  assert.equal(resolveUiLocale('zh-TW', 'en-US'), 'zh-TW');

  assert.equal(tUi('en', 'tab.settings'), 'Appearance & Behavior');
  assert.equal(tUi('zh-TW', 'tab.settings'), '外觀與行為');
  assert.equal(tUi('en', 'pill.chrome.connected', { count: 4 }), 'Chrome · 4 Tabs');

  assert.equal(chromeMentionConnectOffer('approval-required', 'en').label, 'Connect Chrome');
  assert.equal(chromeMentionConnectOffer('not-enabled', 'en').actionable, false);

  const report = await runHealthChecks({
    locale: 'en',
    home: tmpdir(),
    env: { ...process.env, LOCALAPPDATA: tmpdir(), ANTIGRAVITY_CDP_PORT_FILE: join(tmpdir(), 'missing-agy-port') },
  });
  assert.equal(report.locale, 'en');
  assert.equal(report.checks.find(c => c.id === 'os')?.label, 'Operating System');
});
