// Computer Use 前端原生整合注入器：
// 1. 將 Computer Use 以原生 CategoryBase / MentionItem 混入聊天框 @ 選單頂層選項（零右側懸浮彈窗）。
// 2. 將左側欄按鈕精確垂直掛載於 [data-testid="sidebar-navigation-items"]，並註冊 /computer-use 中央主畫面路由。

(() => {
  // 清除舊版暴露的探測函式，避免其他外掛把它們當成 Antigravity 原生元件。
  delete globalThis.__computerUseResolveBindings;
  delete globalThis.__computerUseCreatePage;

  const cfg = globalThis.__computerUseConfig || {};
  const bundleHash = String(cfg.bundleHash || '');
  if (globalThis.__computerUseNative && globalThis.__computerUseNative.bundleHash === bundleHash) {
    globalThis.__computerUseNative.applySettings?.(cfg.settings || {});
    return;
  }
  try { globalThis.__computerUseNative?.dispose?.(); } catch {}

  // 清除任何舊版殘留 DOM（如舊懸浮彈窗、舊抽屜、舊側欄按鈕）
  for (const legacyId of ['cu-mention-popup', 'cu-settings-drawer', 'cu-sidebar-entry', 'cu-native-styles']) {
    document.getElementById(legacyId)?.remove();
  }

  const HOST_BINDING = '__computerUseHost';
  const STYLE_ID = 'cu-native-v2-styles';
  const SIDEBAR_MOUNT_ATTR = 'data-computer-use-sidebar-root';
  const ROUTE_PATH = '/computer-use';
  const FULL_ROUTE_ID = '/manager-layout/manager-landing-layout/computer-use';

  let disposed = false;
  let seq = 1;
  let settings = {
    uiLanguage: 'auto',
    glowEnabled: true,
    glowColor: 'auto',
    cursorColor: 'auto',
    glowHoldSec: 3.5,
    excludeFromCapture: false,
    mentionMenuEnabled: true,
    mentionShowDesktopWindows: true,
    sidebarEntryEnabled: true,
    legacyRulesFallback: true,
    autoPatchShortcut: true,
    autoUpdateEnabled: true,
    autoUpdateIntervalHours: 6,
    ...(cfg.settings || {}),
  };

  const getLocale = () => resolveUiLocale(settings.uiLanguage, globalThis.navigator?.language || '');
  const settingsListeners = new Set();
  const subscribeSettings = listener => {
    settingsListeners.add(listener);
    return () => settingsListeners.delete(listener);
  };

  const pendingRpc = new Map();
  function hostCall(method, payload = {}) {
    return new Promise((resolve, reject) => {
      const fn = globalThis[HOST_BINDING];
      if (typeof fn !== 'function') {
        reject(new Error('Computer Use host binding unavailable'));
        return;
      }
      const id = `cu_${Date.now()}_${seq++}`;
      const timer = setTimeout(() => {
        pendingRpc.delete(id);
        reject(new Error(`Host RPC timeout: ${method}`));
      }, method === 'targets.connectChrome' ? 65000 : 15000);
      pendingRpc.set(id, { resolve, reject, timer });
      try {
        fn(JSON.stringify({ id, method, ...payload }));
      } catch (err) {
        clearTimeout(timer);
        pendingRpc.delete(id);
        reject(err);
      }
    });
  }

  let chromeConnectInFlight = false;
  function showMentionToast(message) {
    let el = document.getElementById('cu-mention-toast');
    if (!el) {
      el = document.createElement('div');
      el.id = 'cu-mention-toast';
      el.setAttribute('role', 'status');
      Object.assign(el.style, {
        position: 'fixed',
        left: '50%',
        bottom: '28px',
        transform: 'translateX(-50%)',
        zIndex: '100000',
        maxWidth: '440px',
        padding: '10px 14px',
        borderRadius: '10px',
        background: '#1f1f1f',
        color: '#fafafa',
        font: '13px/1.45 system-ui, sans-serif',
        boxShadow: '0 8px 24px rgba(0,0,0,.35)',
        pointerEvents: 'none',
      });
      document.body?.appendChild(el);
    }
    el.textContent = message;
    clearTimeout(el._cuTimer);
    el._cuTimer = setTimeout(() => el.remove(), 5000);
  }

  async function connectChromeFromMention() {
    if (chromeConnectInFlight) return;
    chromeConnectInFlight = true;
    const loc = getLocale();
    showMentionToast(tUi(loc, 'mention.toastConnecting'));
    try {
      await hostCall('targets.connectChrome');
      const refreshed = refreshOpenComputerUseMention();
      showMentionToast(tUi(loc, refreshed ? 'mention.toastConnected' : 'mention.toastConnectedHint'));
    } catch (err) {
      showMentionToast(err?.message || tUi(loc, 'toast.chromeFailed'));
    } finally {
      chromeConnectInFlight = false;
    }
  }

  function onHostReply(id, reply) {
    const entry = pendingRpc.get(id);
    if (!entry) return;
    pendingRpc.delete(id);
    clearTimeout(entry.timer);
    if (reply?.ok) entry.resolve(reply.data);
    else entry.reject(new Error(reply?.error || 'Host error'));
  }

  const B = resolveComputerUseBindings(cfg.declaredNames || []);
  const R = B.React;

  // ---- React Fiber 輔助：尋找 Router、Composer 與全域 Providers ----
  function getFiber(el) {
    if (!el) return null;
    const key = Object.keys(el).find(k => k.startsWith('__reactFiber$'));
    return key ? el[key] : null;
  }

  function getProviders(el) {
    const list = [];
    for (let node = getFiber(el); node; node = node.return) {
      if (node.tag === 10 && node.memoizedProps?.value !== undefined) {
        list.push(node.memoizedProps.value);
      }
    }
    return list;
  }

  function pageAnchor() {
    return (
      document.querySelector('[data-testid="agent-input-box"]') ||
      document.querySelector('a[href="/customizations"]') ||
      document.querySelector('#root')?.firstElementChild ||
      document.body?.firstElementChild
    );
  }

  function mentionHookStates(fiber) {
    const states = [];
    let hook = fiber?.memoizedState;
    for (let guard = 0; hook && guard < 80; guard += 1) {
      states.push(hook.memoizedState);
      hook = hook.next;
    }
    return states;
  }

  function openComputerUseQuery(fiber) {
    for (const state of mentionHookStates(fiber)) {
      if (state && typeof state === 'object' && typeof state.current === 'string'
        && /^(?:cu|tab|tabs|chrome|win|window):/i.test(state.current)) {
        return state.current;
      }
    }
    return '';
  }

  function mentionReloader(fiber) {
    for (const state of mentionHookStates(fiber)) {
      const fn = Array.isArray(state) ? state[0] : state;
      if (typeof fn !== 'function') continue;
      const source = Function.prototype.toString.call(fn);
      if (source.includes('getOptions') && source.includes('requestId')) return fn;
    }
    return null;
  }

  function refreshOpenComputerUseMention() {
    const anchor = pageAnchor();
    const origin = getFiber(anchor);
    if (!origin) return false;
    let top = origin;
    for (let i = 0; i < 30 && top.return; i += 1) top = top.return;
    const seen = new Set();
    let refreshed = false;
    const walk = (node, depth) => {
      if (!node || depth > 90 || seen.has(node)) return;
      seen.add(node);
      const provider = node.memoizedProps?.provider;
      if (provider && typeof provider.getOptions === 'function' && typeof provider.onDidQueryResultsUpdate === 'function') {
        const query = openComputerUseQuery(node);
        const reload = query && mentionReloader(node);
        if (reload) {
          try {
            reload(query);
            refreshed = true;
          } catch {}
        }
      }
      walk(node.child, depth + 1);
      walk(node.sibling, depth + 1);
    };
    walk(top, 0);
    return refreshed;
  }

  function findRouter() {
    const isRouter = value => typeof value?.navigate === 'function' && typeof value?.buildRouteTree === 'function';
    const pluginsLink = document.querySelector('a[href="/customizations"]');
    return getProviders(pluginsLink).find(isRouter) || getProviders(pageAnchor()).find(isRouter) || null;
  }

  function findActiveComposer(preferredEl = null) {
    const anchors = [
      preferredEl,
      document.querySelector('[data-testid="conversation-view"] [data-testid="agent-input-box"]'),
      document.querySelector('[data-testid="agent-input-box"]'),
      pageAnchor(),
    ].filter(Boolean);

    for (const anchor of anchors) {
      const vals = getProviders(anchor);
      const ibCtx = vals.find(v => v?.inputBoxRef && typeof v?.getLexicalEditor === 'function');
      const chatCtx = vals.find(v => v?.inputBoxRef?.current);
      const box = ibCtx?.inputBoxRef?.current || chatCtx?.inputBoxRef?.current;
      const editor = box?.lexicalRef?.current || ibCtx?.getLexicalEditor?.();
      if (box || editor) return { box, editor };
    }
    return null;
  }

  function findActiveLexicalEditor(preferredEl = null) {
    const fromCtx = findActiveComposer(preferredEl)?.editor;
    if (fromCtx) return fromCtx;
    const selectors = [
      '[data-testid="conversation-view"] [contenteditable="true"][data-lexical-editor="true"]',
      '[data-testid="agent-input-box"] [contenteditable="true"][data-lexical-editor="true"]',
      '[data-testid="conversation-view"] [contenteditable="true"]',
      '[data-testid="agent-input-box"] [contenteditable="true"]',
      '[contenteditable="true"][data-lexical-editor="true"]',
    ];
    for (const sel of selectors) {
      const el = document.querySelector(sel);
      if (el?.__lexicalEditor) return el.__lexicalEditor;
    }
    return null;
  }

  function buildLexicalMentionPayload(editor, materialized) {
    const namespace = editor?._config?.namespace;
    const uri = materialized?.uri;
    if (!namespace || !uri) return null;
    const dc = materialized?.dynamicContext;
    const scopeItem = (dc && typeof dc === 'object' && dc.itemLabel)
      ? {
          dynamicContext: {
            providerLabel: String(dc.providerLabel || 'cu'),
            itemValue: String(dc.itemValue || uri),
            itemLabel: String(dc.itemLabel),
            uri: String(dc.uri || uri),
            iconUri: String(dc.iconUri || 'computer'),
            description: String(dc.description || ''),
          },
        }
      : {
          file: {
            absoluteUri: String(uri),
          },
        };
    return {
      namespace,
      nodes: [
        {
          trigger: '@',
          value: 'contextScopeItemMention',
          data: { data: JSON.stringify(scopeItem) },
          type: 'contextScopeItemMention',
          version: 1,
        },
        {
          detail: 0,
          format: 0,
          mode: 'normal',
          style: '',
          text: ' ',
          type: 'text',
          version: 1,
        },
      ],
    };
  }

  function insertMentionViaLexicalPaste(editor, materialized) {
    const root = editor?._rootElement;
    if (!root?.isConnected || editor._editable === false) return false;
    if (typeof DataTransfer !== 'function' || typeof ClipboardEvent !== 'function') return false;
    const payload = buildLexicalMentionPayload(editor, materialized);
    if (!payload) return false;
    const dt = new DataTransfer();
    dt.setData('application/x-lexical-editor', JSON.stringify(payload));
    // Leave text/plain empty so paste handlers cannot fall back to raw @[Chrome: ...] text.
    dt.setData('text/plain', '');
    root.focus?.({ preventScroll: true });
    // Ensure a selection exists inside the editor before dispatching paste.
    try {
      const sel = window.getSelection?.();
      if (sel && (!sel.rangeCount || !root.contains(sel.anchorNode))) {
        const range = document.createRange();
        range.selectNodeContents(root);
        range.collapse(false);
        sel.removeAllRanges();
        sel.addRange(range);
      }
    } catch {}
    const event = new ClipboardEvent('paste', {
      bubbles: true,
      cancelable: true,
      clipboardData: dt,
    });
    root.dispatchEvent(event);
    // Lexical commits paste updates asynchronously, so defaultPrevented confirms acceptance.
    return Boolean(event.defaultPrevented);
  }

  function attachMaterializedTarget(materialized) {
    const editor = findActiveLexicalEditor();
    const uri = materialized?.uri;
    if (editor && uri) {
      try {
        if (insertMentionViaLexicalPaste(editor, materialized)) {
          return { ok: true, mode: 'native-lexical-paste' };
        }
      } catch {}
      try {
        if (typeof B.attachFile === 'function') {
          B.attachFile(editor, uri);
          editor.focus?.();
          return { ok: true, mode: 'native-mention' };
        }
        if (typeof B.insertNodes === 'function' && typeof B.createFileScope === 'function') {
          B.insertNodes(editor, B.createFileScope(uri));
          editor.focus?.();
          return { ok: true, mode: 'native-mention' };
        }
      } catch {}
    }
    return { ok: false, mode: 'no-active-composer' };
  }

  // 精確對齊 Antigravity 側邊欄與 @ 選單線條比例的純向量 SVG 圖示（不依賴字型連字或外部 Context）
  function renderCuIcon(kind = 'monitor', size = 16) {
    if (!R) return null;
    const baseProps = {
      width: size,
      height: size,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 1.85,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
      style: { width: size, height: size, flexShrink: 0, display: 'block' },
    };
    if (kind === 'globe') {
      return R.createElement(
        'svg',
        baseProps,
        R.createElement('circle', { cx: 12, cy: 12, r: 9 }),
        R.createElement('path', { d: 'M3.6 9h16.8M3.6 15h16.8' }),
        R.createElement('path', { d: 'M12 3a14.5 14.5 0 0 0 0 18M12 3a14.5 14.5 0 0 1 0 18' })
      );
    }
    if (kind === 'window') {
      return R.createElement(
        'svg',
        baseProps,
        R.createElement('rect', { x: 3, y: 4, width: 18, height: 16, rx: 2.5 }),
        R.createElement('path', { d: 'M3 9h18' })
      );
    }
    return R.createElement(
      'svg',
      baseProps,
      R.createElement('rect', { x: 3, y: 4, width: 18, height: 12.5, rx: 2.2 }),
      R.createElement('path', { d: 'M8.5 20h7M12 16.5V20' })
    );
  }
  function TargetIcon({ src, fallback = 'globe', size = 16 }) {
    const [failed, setFailed] = R.useState('');
    if (!src || failed === src) return renderCuIcon(fallback, size);
    return R.createElement('img', {
      src,
      width: size,
      height: size,
      alt: '',
      'aria-hidden': 'true',
      referrerPolicy: 'no-referrer',
      style: { borderRadius: 3, flexShrink: 0, objectFit: 'contain' },
      onError: () => setFailed(src),
    });
  }

  // ---- 1. 原生 @ 選單頂層分類整合（優先使用 Antigravity 原生 dynamicContextCategories，不受閉包改版影響） ----
  let origTerminalCreate = null;
  let origMcpCreate = null;
  let categoryHookInstalled = false;
  let registeredDyn = null;
  let dynKeepAliveListener = null;

  function mentionPrefix(row) {
    const alias = settings.targetAliases?.[row.preferenceKey];
    return (settings.favoriteTargets?.includes(row.preferenceKey) ? '★ ' : '') + (alias ? alias + ' · ' : '');
  }

  function buildDynamicMentionItems(rawTerm) {
    return (async () => {
      if (disposed || !settings.mentionMenuEnabled) return [];
      try {
        const loc = getLocale();
        const { prefix, term } = stripCategoryPrefix(rawTerm.includes(':') ? rawTerm : `cu:${rawTerm}`);
        const lower = term.toLowerCase();
        const data = await hostCall('targets.listMaterialized', {
          term, prefix,
          includeDesktopWindows: Boolean(settings.mentionShowDesktopWindows),
        });
        const items = [];
        const connectOffer = chromeMentionConnectOffer(data?.chromeState, loc);
        if (connectOffer && chromeMentionKindVisible('chrome-connect', prefix)) {
          const hay = `${connectOffer.label} ${connectOffer.description} chrome connect allow 連線 允許`.toLowerCase();
          if (!lower || hay.includes(lower)) {
            items.push({
              value: '__cu_connect_chrome__',
              label: connectOffer.label,
              description: connectOffer.description,
              iconUri: 'chrome_product',
              disabled: !connectOffer.actionable,
              onAction: connectOffer.actionable ? () => { void connectChromeFromMention(); } : undefined,
            });
          }
        }

        const untitledTab = tUi(loc, 'targets.untitledTab');
        const viewingPrefix = tUi(loc, 'targets.viewingPrefix');
        for (const tab of data?.tabs || []) {
          if (!tab?.uri || !chromeMentionKindVisible('chrome-tab', prefix)) continue;
          items.push({
            value: tab.id || tab.uri,
            label: mentionPrefix(tab) + `${tab.viewing ? '● ' : ''}${tab.title || untitledTab}`,
            description: `${tab.viewing ? viewingPrefix : ''}${tab.domain || tab.url || ''}`,
            iconUri: tab.faviconUrl || 'chrome_product',
            uri: tab.uri,
          });
        }

        if (settings.mentionShowDesktopWindows && chromeMentionKindVisible('window', prefix)) {
          const untitledWin = tUi(loc, 'targets.untitledWin');
          const minTag = tUi(loc, 'mention.minimizedTag');
          for (const win of data?.windows || []) {
            if (!win?.uri) continue;
            const label = mentionPrefix(win) + (win.title || untitledWin);
            items.push({
              value: win.id || win.uri,
              label,
              description: `${win.processName || 'App'} · PID ${win.pid}${win.minimized ? minTag : ''}`,
              iconUri: win.iconUrl || 'computer',
              uri: win.uri,
            });
          }
        }

        return items;
      } catch {
        return [];
      }
    })();
  }

  function findDynamicContextCategories() {
    for (const anchor of [pageAnchor(), document.querySelector('#root')?.firstElementChild, document.body?.firstElementChild].filter(Boolean)) {
      for (const val of getProviders(anchor)) {
        const dyn = typeof val?.get === 'function' ? val.get('dynamicContextCategories') : null;
        if (
          dyn &&
          typeof dyn.providers?.get === 'function' &&
          typeof dyn.providers?.has === 'function' &&
          typeof dyn.providers?.set === 'function' &&
          typeof dyn.providers?.delete === 'function' &&
          typeof dyn.listeners?.[Symbol.iterator] === 'function'
        ) {
          return dyn;
        }
      }
    }
    return null;
  }

  function notifyDynamicListeners(dyn, skipListener = null) {
    for (const fn of [...(dyn?.listeners || [])]) {
      if (fn === skipListener) continue;
      try { fn(); } catch {}
    }
  }

  const ownedProviders = new Map();
  function createDynamicCuProvider(trigger) {
    return {
      trigger,
      categoryLabel: trigger === 'cu' ? 'Computer Use' : trigger === 'tab' ? 'Chrome' : 'Windows',
      categoryIconUri: 'computer',
      description: tUi(getLocale(), 'mention.categoryDesc'),
      supportsMultiWord: true,
      query: term => buildDynamicMentionItems(trigger === 'cu' ? String(term || '') :
        trigger + ':' + String(term || '').replace(/^(cu|tab|win):/i, '')),
    };
  }

  function syncDynamicMentionCategory(refresh = false) {
    const dyn = registeredDyn || findDynamicContextCategories();
    if (!dyn) return false;
    registeredDyn = dyn;
    if (!dynKeepAliveListener && typeof dyn.subscribe === 'function') {
      dynKeepAliveListener = () => { if (!disposed) syncDynamicMentionCategory(); };
      dyn.subscribe(dynKeepAliveListener);
    }
    let changed = false;
    for (const key of ['cu','tab','win']) {
      const existing = dyn.providers.get(key);
      const ours = existing && existing === ownedProviders.get(key);
      if (!disposed && settings.mentionMenuEnabled) {
        if (!existing || (ours && refresh)) {
          const provider = createDynamicCuProvider(key);
          ownedProviders.set(key, provider);
          dyn.providers.set(key, provider);
          changed = true;
        }
      } else if (ours) {
        dyn.providers.delete(key);
        changed = true;
      }
    }
    if (changed) notifyDynamicListeners(dyn, dynKeepAliveListener);
    return true;
  }

  function stripCategoryPrefix(rawQuery) {
    const q = String(rawQuery || '');
    const m = /^(?:cu|tab|tabs|chrome|win|window):(.*)$/i.exec(q);
    return m ? { prefix: q.slice(0, q.indexOf(':')).toLowerCase(), term: m[1].trim() } : { prefix: '', term: q.trim() };
  }

  function installNativeMentionCategory() {
    if (syncDynamicMentionCategory()) return;
    if (categoryHookInstalled || !B.canRegisterMentionCategory || !R) return;
    const { categoryRegistry, CategoryBase, MentionItem, NativeIcon, createFileScope } = B;

    class ComputerUseMentionCategory extends CategoryBase {
      constructor() {
        super(createFileScope(''));
        this.trigger = 'cu';
        this.useCache = false;
        this.isSelfDebounced = true;
        this.supportsMultiWord = true;
      }

      shouldShow(query) {
        if (disposed || !settings.mentionMenuEnabled) return false;
        const q = String(query || '').trim().toLowerCase();
        if (!q) return true;
        return ['cu', 'computer use', 'computer-use', 'chrome', 'tab', 'tabs', 'win', 'window'].some(k => k.startsWith(q) || k.includes(q));
      }

      shouldTrigger(query) {
        if (disposed || !settings.mentionMenuEnabled) return false;
        return /^(?:cu|tab|tabs|chrome|win|window):/i.test(String(query || ''));
      }

      getRenderInfo() {
        return {
          label: 'Computer Use',
          icon: renderCuIcon('monitor', 14),
          description: { text: tUi(getLocale(), 'mention.categoryDesc') },
        };
      }

      filterOptions(items, rawQuery) {
        const loc = getLocale();
        const { prefix, term } = stripCategoryPrefix(rawQuery);
        const lower = term.toLowerCase();
        const filtered = (Array.isArray(items) ? items : []).filter(opt => {
          if (!chromeMentionKindVisible(opt._cuKind, prefix)) return false;
          if (!lower) return true;
          if (opt._cuRow) return targetSearch([opt._cuRow], term, settings).length > 0;
          return String(opt._cuSearchText || '').includes(lower);
        });

        // 設定原生分組標題（Chrome 分頁 / Windows 桌面視窗）
        let taggedTab = false;
        let taggedWin = false;
        for (const opt of filtered) {
          opt.sectionHeader = undefined;
          if ((opt._cuKind === 'chrome-tab' || opt._cuKind === 'chrome-connect') && !taggedTab) {
            opt.sectionHeader = tUi(loc, 'mention.sectionTabs');
            taggedTab = true;
          } else if (opt._cuKind === 'window' && !taggedWin) {
            opt.sectionHeader = tUi(loc, 'mention.sectionWins');
            taggedWin = true;
          }
        }
        return filtered;
      }

      async fetchOptions(rawQuery) {
        if (disposed || !settings.mentionMenuEnabled) return [];
        try {
          const loc = getLocale();
          const { prefix, term } = stripCategoryPrefix(rawQuery);
          const data = await hostCall('targets.listMaterialized', {
            term, prefix,
            includeDesktopWindows: Boolean(settings.mentionShowDesktopWindows),
          });
          const options = [];
          const connectOffer = chromeMentionConnectOffer(data?.chromeState, loc);
          if (connectOffer) {
            const iconEl = renderCuIcon('globe', 14);
            const opt = new MentionItem(createFileScope(''), [], connectOffer.description, connectOffer.label, iconEl);
            opt._cuKind = 'chrome-connect';
            opt._cuSearchText = `${connectOffer.label} ${connectOffer.description} chrome connect allow 連線 允許`.toLowerCase();
            if (connectOffer.actionable) opt.action = () => { void connectChromeFromMention(); };
            else opt.disabled = true;
            options.push(opt);
          }

          const untitledTab = tUi(loc, 'targets.untitledTab');
          const viewingPrefix = tUi(loc, 'targets.viewingPrefix');
          for (const tab of data?.tabs || []) {
            if (!tab?.uri) continue;
            const label = mentionPrefix(tab) + `${tab.viewing ? '● ' : ''}${tab.title || untitledTab}`;
            const desc = `${tab.viewing ? viewingPrefix : ''}${tab.domain || tab.url || ''}`;
            const iconEl = R.createElement(TargetIcon, { src: tab.faviconUrl, size: 14 });
            const hoverCard = {
              icon: iconEl,
              title: tab.title || untitledTab,
              subtitle: tUi(loc, tab.viewing ? 'mention.subActive' : 'mention.subBg'),
              description: tab.url || '',
            };
            const opt = new MentionItem(createFileScope(tab.uri), [], desc, label, iconEl, undefined, hoverCard);
            opt._cuKind = 'chrome-tab';
            opt._cuRow = tab;
            opt._cuSearchText = `${tab.title || ''} ${tab.domain || ''} ${tab.url || ''} ${tab.viewing ? 'current active 瀏覽中' : ''}`.toLowerCase();
            options.push(opt);
          }

          if (settings.mentionShowDesktopWindows) {
            const untitledWin = tUi(loc, 'targets.untitledWin');
            const minTag = tUi(loc, 'mention.minimizedTag');
            for (const win of data?.windows || []) {
              if (!win?.uri) continue;
              const label = mentionPrefix(win) + (win.title || untitledWin);
              const desc = `${win.processName || 'App'} · PID ${win.pid}${win.minimized ? minTag : ''}`;
              const iconEl = R.createElement(TargetIcon, { src: win.iconUrl, fallback: 'window', size: 14 });
              const hoverCard = {
                icon: iconEl,
                title: label,
                subtitle: tUi(loc, 'mention.winAppSub', { app: win.processName || 'App', pid: win.pid }),
                description: tUi(loc, 'mention.winIdDesc', { id: win.window_id || win.hwnd }),
              };
              const opt = new MentionItem(createFileScope(win.uri), [], desc, label, iconEl, undefined, hoverCard);
              opt._cuKind = 'window';
              opt._cuRow = win;
              opt._cuSearchText = `${win.title || ''} ${win.processName || ''} ${win.pid || ''}`.toLowerCase();
              options.push(opt);
            }
          }

          return this.filterOptions(options, rawQuery);
        } catch {
          return [];
        }
      }
    }

    origTerminalCreate = categoryRegistry.terminal.create;
    origMcpCreate = categoryRegistry.mcp.create;

    categoryRegistry.terminal.create = ctx => {
      const orig = origTerminalCreate?.(ctx);
      if (orig) return orig;
      return settings.mentionMenuEnabled && !disposed ? new ComputerUseMentionCategory() : null;
    };

    categoryRegistry.mcp.create = ctx => {
      const orig = origMcpCreate?.(ctx);
      if (orig) return orig;
      // 僅在 terminal 槽位已被原生佔用時才由 mcp 槽位補位，避免重複出現兩列
      if (origTerminalCreate?.(ctx)) {
        return settings.mentionMenuEnabled && !disposed ? new ComputerUseMentionCategory() : null;
      }
      return null;
    };

    categoryHookInstalled = true;
    nudgeMentionCategoriesMemo();
  }

  function nudgeMentionCategoriesMemo() {
    if (syncDynamicMentionCategory()) return;
    // 備援：觸發舊版訂閱回呼，使已掛載對話中的 Pod useMemo 重新計算 categories
    try {
      const anchor = pageAnchor();
      for (const val of getProviders(anchor)) {
        const dyn = typeof val?.get === 'function' ? val.get('dynamicContextCategories') : null;
        if (dyn && typeof dyn.register === 'function') {
          const handle = dyn.register({ trigger: '__cu_noop__', query: async () => [] });
          handle?.dispose?.();
          break;
        }
      }
    } catch {}
  }

  function restoreNativeMentionCategory() {
    if (registeredDyn) {
      try {
        syncDynamicMentionCategory();
        ownedProviders.clear();
        if (dynKeepAliveListener) {
          registeredDyn.listeners?.delete?.(dynKeepAliveListener);
        }
      } catch {}
      registeredDyn = null;
      dynKeepAliveListener = null;
    }
    if (!categoryHookInstalled || !B.categoryRegistry) return;
    try {
      if (origTerminalCreate) B.categoryRegistry.terminal.create = origTerminalCreate;
      if (origMcpCreate) B.categoryRegistry.mcp.create = origMcpCreate;
      categoryHookInstalled = false;
      nudgeMentionCategoriesMemo();
    } catch {}
  }

  // ---- 2. 注入 /computer-use 原生主畫面樣式與路由 ----
  function injectPageStyles() {
    if (document.getElementById(STYLE_ID)) return;
    const style = document.createElement('style');
    style.id = STYLE_ID;
    style.textContent = `
      .cu-page-wrap {
        height: 100%;
        width: 100%;
        overflow-y: auto;
        overscroll-behavior: contain;
        background: var(--background);
        color: var(--foreground);
        padding: 28px 32px 56px;
        --cu-ease: var(--ease-cubic-out, cubic-bezier(0.23, 1, 0.32, 1));
        --cu-focus: var(--nux-focus-ring, color-mix(in srgb, var(--primary, #2F71E3) 55%, transparent));
        --cu-card-bg: var(--card, color-mix(in srgb, var(--foreground) 4%, var(--background)));
        --cu-card-bd: var(--card-border, var(--border));
        --cu-pill-sec: var(--secondary, color-mix(in srgb, var(--foreground) 7.5%, transparent));
        --cu-ok: var(--success, #10b981);
        --cu-warn: var(--warning, #f59e0b);
        --cu-err: var(--error, #ef4444);
      }
      .cu-page-wrap :is(button, input, summary, a):focus-visible {
        outline: 2px solid var(--cu-focus);
        outline-offset: 2px;
      }
      .cu-page-container {
        max-width: 820px;
        margin: 0 auto;
        display: flex;
        flex-direction: column;
        gap: 18px;
      }
      .cu-page-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        flex-wrap: wrap;
        gap: 12px;
        padding-bottom: 14px;
        border-bottom: 1px solid var(--border);
      }
      .cu-page-title-group {
        display: flex;
        align-items: center;
        gap: 10px;
        min-width: 0;
      }
      .cu-page-h1 {
        font-size: 18px;
        font-weight: 600;
        letter-spacing: -0.015em;
        line-height: 1.25;
        margin: 0;
      }
      .cu-page-ver {
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
        color: var(--muted-foreground);
        background: var(--cu-pill-sec);
        border: 1px solid var(--border);
        border-radius: var(--nux-radius-pill, 9999px);
        padding: 2px 9px;
        text-decoration: none;
        display: inline-flex;
        align-items: center;
        cursor: pointer;
        transition: background-color 140ms var(--cu-ease), color 140ms var(--cu-ease);
      }
      .cu-lang-pill {
        min-height: 24px;
        padding: 2px 10px;
        border-radius: var(--nux-radius-pill, 9999px);
        border: 1px solid var(--cu-card-bd);
        background: var(--cu-card-bg);
        color: var(--muted-foreground);
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 140ms var(--cu-ease), color 140ms var(--cu-ease);
      }
      .cu-lang-pill:hover { color: var(--foreground); background: var(--cu-pill-sec); }
      .cu-lang-seg {
        display: inline-flex;
        align-items: center;
        gap: 3px;
        padding: 3px;
        border-radius: var(--nux-radius-pill, 9999px);
        background: var(--background);
        border: 1px solid var(--cu-card-bd);
      }
      .cu-lang-opt {
        border: 1px solid transparent;
        background: transparent;
        color: var(--muted-foreground);
        font-size: 12px;
        font-weight: 500;
        min-height: 28px;
        padding: 3px 11px;
        border-radius: var(--nux-radius-pill, 9999px);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 140ms var(--cu-ease), color 140ms var(--cu-ease);
      }
      .cu-lang-opt[aria-pressed="true"] {
        background: var(--cu-pill-sec);
        color: var(--foreground);
        border-color: var(--cu-card-bd);
      }
      .cu-page-tabs {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        padding: 4px;
        border-radius: var(--nux-radius-pill, 9999px);
        background: var(--cu-card-bg);
        border: 1px solid var(--cu-card-bd);
      }
      .cu-page-tab {
        border: 1px solid transparent;
        background: transparent;
        color: var(--muted-foreground);
        font-size: 12.5px;
        font-weight: 500;
        min-height: 30px;
        padding: 4px 14px;
        border-radius: var(--nux-radius-pill, 9999px);
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 140ms var(--cu-ease), color 140ms var(--cu-ease);
      }
      .cu-page-tab.cu-active {
        background: var(--cu-pill-sec);
        color: var(--foreground);
        border-color: var(--cu-card-bd);
      }
      .cu-status-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .cu-status-pill {
        display: inline-flex;
        align-items: center;
        gap: 7px;
        min-height: 30px;
        padding: 4px 12px;
        border-radius: var(--nux-radius-pill, 9999px);
        border: 1px solid var(--cu-card-bd);
        background: var(--cu-card-bg);
        color: var(--secondary-foreground, var(--foreground));
        font-size: 12px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 140ms var(--cu-ease), border-color 140ms var(--cu-ease);
      }
      .cu-status-pill.cu-highlight {
        border-color: color-mix(in srgb, var(--primary, #2F71E3) 45%, var(--border));
        background: color-mix(in srgb, var(--primary, #2F71E3) 12%, var(--cu-card-bg));
        color: var(--foreground);
      }
      .cu-status-dot {
        width: 7px;
        height: 7px;
        border-radius: 9999px;
        flex-shrink: 0;
        background: var(--muted-foreground);
      }
      .cu-status-dot.cu-pass { background: var(--cu-ok); }
      .cu-status-dot.cu-warn { background: var(--cu-warn); }
      .cu-status-dot.cu-fail { background: var(--cu-err); }
      .cu-status-dot.cu-info { background: var(--primary, #2F71E3); }
      .cu-page-sections {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }
      .cu-page-sec-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        margin: 0 0 8px 4px;
      }
      .cu-page-sec-title {
        font-size: 12px;
        font-weight: 600;
        color: var(--muted-foreground);
        margin: 0;
        letter-spacing: 0.02em;
      }
      .cu-page-card {
        border: 1px solid var(--cu-card-bd);
        border-radius: var(--nux-radius-lg, 16px);
        background: var(--cu-card-bg);
        overflow: hidden;
      }
      .cu-preview-stage {
        border: 1px solid var(--cu-card-bd);
        border-radius: var(--nux-radius-lg, 16px);
        background: var(--cu-card-bg);
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .cu-preview-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .cu-preview-window {
        position: relative;
        border-radius: var(--nux-radius-md, 12px);
        background: var(--background);
        border: 1.5px solid var(--cu-preview-glow, var(--primary, #4CCCE0));
        box-shadow: var(--cu-preview-shadow, 0 0 0 1px rgba(76,204,224,0.22), 0 0 18px rgba(76,204,224,0.18));
        padding: 12px 14px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        transition: border-color 160ms var(--cu-ease), box-shadow 160ms var(--cu-ease), opacity 160ms var(--cu-ease);
      }
      .cu-preview-window.cu-glow-off {
        border-color: var(--border);
        box-shadow: none;
      }
      .cu-preview-bar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .cu-preview-win-controls {
        display: inline-flex;
        align-items: center;
        gap: 10px;
        font-size: 11px;
        line-height: 1;
        color: var(--muted-foreground);
        opacity: 0.72;
        user-select: none;
      }
      .cu-preview-tags {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 11.5px;
        font-variant-numeric: tabular-nums;
        color: var(--muted-foreground);
      }
      .cu-preview-tag {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 2px 8px;
        border-radius: var(--nux-radius-pill, 9999px);
        background: var(--cu-pill-sec);
        border: 1px solid var(--border);
      }
      .cu-preview-cursor-dot {
        width: 9px;
        height: 9px;
        border-radius: 9999px;
        flex-shrink: 0;
        border: 1px solid rgba(255,255,255,0.45);
      }
      .cu-page-row {
        padding: 14px 16px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .cu-page-row + .cu-page-row {
        border-top: 1px solid var(--border);
      }
      .cu-page-row-main {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
      }
      .cu-page-row-icon { display: inline-flex; flex-shrink: 0; color: var(--muted-foreground); }
      .cu-page-row-text { min-width: 0; flex: 1; }
      .cu-page-label { font-size: 13.5px; font-weight: 500; line-height: 1.4; }
      .cu-page-desc { font-size: 12px; color: var(--muted-foreground); margin-top: 2px; line-height: 1.45; }
      .cu-page-row-right { flex-shrink: 0; display: flex; align-items: center; gap: 8px; }
      .cu-page-switch {
        position: relative;
        width: 38px;
        height: 22px;
        border-radius: var(--nux-radius-pill, 9999px);
        border: 1px solid transparent;
        background: color-mix(in srgb, var(--foreground) 18%, var(--background));
        cursor: pointer;
        padding: 0;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 150ms var(--cu-ease);
      }
      .cu-page-switch.cu-on { background: var(--primary, #2F71E3); }
      .cu-page-knob {
        position: absolute;
        top: 2px;
        left: 2px;
        width: 16px;
        height: 16px;
        border-radius: 9999px;
        background: #ffffff;
        box-shadow: 0 1px 2px rgba(0,0,0,0.28);
        transition: transform 150ms var(--cu-ease);
      }
      .cu-page-switch.cu-on .cu-page-knob { transform: translateX(16px); }
      .cu-page-swatches { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
      .cu-page-swatch-auto {
        height: 30px;
        padding: 0 12px;
        border-radius: var(--nux-radius-pill, 9999px);
        border: 1px solid var(--border);
        background: var(--cu-pill-sec);
        color: var(--foreground);
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 6px;
        -webkit-tap-highlight-color: transparent;
      }
      .cu-page-swatch-dot-btn {
        width: 28px;
        height: 28px;
        padding: 0;
        border-radius: 9999px;
        border: 1px solid rgba(255,255,255,0.2);
        cursor: pointer;
        flex-shrink: 0;
        -webkit-tap-highlight-color: transparent;
        transition: transform 140ms var(--cu-ease), box-shadow 140ms var(--cu-ease);
      }
      .cu-page-swatch-auto.cu-selected,
      .cu-page-swatch-dot-btn.cu-selected {
        box-shadow: 0 0 0 2px var(--background), 0 0 0 4px var(--primary, #2F71E3);
        border-color: transparent;
      }
      .cu-page-color-input {
        width: 28px;
        height: 28px;
        border: 1px solid var(--border);
        border-radius: 9999px;
        background: transparent;
        padding: 0;
        overflow: hidden;
        cursor: pointer;
      }
      .cu-page-color-input::-webkit-color-swatch-wrapper { padding: 2px; }
      .cu-page-color-input::-webkit-color-swatch { border: none; border-radius: 9999px; }
      .cu-page-range { width: 100%; accent-color: var(--primary, #2F71E3); cursor: pointer; }
      .cu-page-mono { font-size: 12.5px; color: var(--muted-foreground); font-variant-numeric: tabular-nums; }
      .cu-page-num, .cu-page-search {
        background: var(--background);
        color: var(--foreground);
        border: 1px solid var(--cu-card-bd);
        border-radius: var(--nux-radius-pill, 9999px);
        min-height: 34px;
        padding: 6px 14px;
        font-size: 13px;
      }
      .cu-page-num { width: 84px; text-align: center; font-variant-numeric: tabular-nums; }
      .cu-search-box {
        position: relative;
        flex: 1;
        display: flex;
        align-items: center;
        min-width: 0;
      }
      .cu-search-box .cu-page-search {
        width: 100%;
        padding-right: 34px;
      }
      .cu-search-clear {
        position: absolute;
        right: 6px;
        width: 24px;
        height: 24px;
        border-radius: 9999px;
        border: 1px solid transparent;
        background: var(--cu-pill-sec);
        color: var(--muted-foreground);
        display: inline-flex;
        align-items: center;
        justify-content: center;
        cursor: pointer;
        font-size: 13px;
        line-height: 1;
      }
      .cu-filter-row {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
      }
      .cu-filter-pill {
        min-height: 28px;
        padding: 3px 12px;
        border-radius: var(--nux-radius-pill, 9999px);
        border: 1px solid var(--border);
        background: transparent;
        color: var(--muted-foreground);
        font-size: 12px;
        font-weight: 500;
        font-variant-numeric: tabular-nums;
        cursor: pointer;
      }
      .cu-filter-pill[aria-pressed="true"] {
        background: var(--cu-pill-sec);
        color: var(--foreground);
        border-color: var(--cu-card-bd);
      }
      .cu-page-btn {
        border: 1px solid var(--cu-card-bd);
        background: var(--cu-pill-sec);
        color: var(--foreground);
        font-size: 12.5px;
        font-weight: 500;
        min-height: 32px;
        padding: 5px 14px;
        border-radius: var(--nux-radius-pill, 9999px);
        text-decoration: none;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        white-space: nowrap;
        -webkit-tap-highlight-color: transparent;
        transition: background-color 140ms var(--cu-ease), opacity 140ms var(--cu-ease), transform 150ms ease-out;
      }
      .cu-page-btn:disabled { opacity: 0.48; cursor: not-allowed; }
      .cu-page-btn.cu-primary {
        background: var(--primary, #2F71E3);
        color: var(--primary-foreground, #ffffff);
        border-color: transparent;
      }
      .cu-page-btn.cu-ghost {
        background: transparent;
        border-color: var(--border);
      }
      .cu-page-btn.cu-sm {
        min-height: 28px;
        padding: 3px 11px;
        font-size: 12px;
      }
      .cu-target-item {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 4px 10px 4px 6px;
      }
      .cu-target-item + .cu-target-item {
        border-top: 1px solid var(--border);
      }
      .cu-target-main {
        flex: 1;
        min-width: 0;
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 8px 10px;
        border: 1px solid transparent;
        border-radius: var(--nux-radius-md, 12px);
        background: transparent;
        color: inherit;
        text-align: left;
        cursor: pointer;
      }
      .cu-target-action-hint {
        flex-shrink: 0;
        font-size: 11.5px;
        font-weight: 500;
        padding: 2px 10px;
        border-radius: var(--nux-radius-pill, 9999px);
        background: var(--cu-pill-sec);
        color: var(--muted-foreground);
        opacity: 0;
        transition: opacity 120ms ease;
      }
      .cu-target-locate {
        flex-shrink: 0;
        min-height: 28px;
        padding: 3px 10px;
        border-radius: var(--nux-radius-pill, 9999px);
        border: 1px solid var(--border);
        background: var(--cu-pill-sec);
        color: var(--muted-foreground);
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
        display: inline-flex;
        align-items: center;
        gap: 4px;
      }
      .cu-page-details {
        border: 1px solid var(--cu-card-bd);
        border-radius: var(--nux-radius-lg, 16px);
        background: var(--cu-card-bg);
        overflow: hidden;
      }
      .cu-page-details > summary {
        list-style: none;
        padding: 13px 16px;
        font-size: 13px;
        font-weight: 600;
        color: var(--secondary-foreground, var(--foreground));
        cursor: pointer;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }
      .cu-page-details > summary::-webkit-details-marker { display: none; }
      .cu-page-details[open] > summary { border-bottom: 1px solid var(--border); }
      .cu-page-badge {
        font-size: 11px;
        font-weight: 600;
        font-variant-numeric: tabular-nums;
        padding: 2px 9px;
        border-radius: var(--nux-radius-pill, 9999px);
        white-space: nowrap;
      }
      .cu-page-badge.cu-pass { color: var(--cu-ok); background: color-mix(in srgb, var(--cu-ok) 15%, transparent); }
      .cu-page-badge.cu-warn { color: var(--cu-warn); background: color-mix(in srgb, var(--cu-warn) 16%, transparent); }
      .cu-page-badge.cu-fail { color: var(--cu-err); background: color-mix(in srgb, var(--cu-err) 16%, transparent); }
      .cu-progress-track {
        height: 6px;
        width: 100%;
        border-radius: var(--nux-radius-pill, 9999px);
        background: var(--cu-pill-sec);
        overflow: hidden;
      }
      .cu-progress-fill {
        height: 100%;
        border-radius: var(--nux-radius-pill, 9999px);
        background: var(--primary, #2F71E3);
        transition: width 220ms var(--cu-ease);
      }
      .cu-progress-fill.cu-indeterminate {
        width: 40%;
      }
      .cu-step-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 12px;
      }
      .cu-step-item {
        display: flex;
        align-items: center;
        gap: 8px;
        color: var(--muted-foreground);
      }
      .cu-step-item.cu-active { color: var(--foreground); font-weight: 500; }
      .cu-step-item.cu-done { color: var(--cu-ok); }
      .cu-step-item.cu-error { color: var(--cu-err); }
      .cu-page-log {
        margin: 8px 0 0;
        padding: 12px 14px;
        border-radius: var(--nux-radius-md, 12px);
        border: 1px solid var(--border);
        background: var(--background);
        color: var(--muted-foreground);
        font-family: var(--font-mono, ui-monospace, monospace);
        font-size: 11.5px;
        line-height: 1.5;
        white-space: pre-wrap;
        word-break: break-word;
        max-height: 190px;
        overflow-y: auto;
        overscroll-behavior: contain;
      }
      .cu-page-toast-wrap {
        position: fixed;
        right: 24px;
        bottom: 24px;
        z-index: 99999;
        pointer-events: none;
      }
      .cu-page-toast {
        pointer-events: auto;
        display: inline-flex;
        align-items: center;
        gap: 10px;
        padding: 9px 14px;
        border-radius: var(--nux-radius-pill, 9999px);
        background: var(--card, #1c1c21);
        color: var(--foreground);
        border: 1px solid var(--glass-border, var(--border));
        font-size: 12.5px;
        font-weight: 500;
        box-shadow: 0 10px 28px rgba(0,0,0,0.28);
      }
      .cu-toast-undo {
        border: 1px solid transparent;
        background: var(--primary, #2F71E3);
        color: var(--primary-foreground, #ffffff);
        border-radius: var(--nux-radius-pill, 9999px);
        padding: 2px 10px;
        font-size: 11.5px;
        font-weight: 600;
        cursor: pointer;
      }
      @media (hover: hover) {
        .cu-page-tab:hover { color: var(--foreground); }
        .cu-page-ver:hover { color: var(--foreground); }
        .cu-status-pill:hover { background: var(--sidebar-muted, rgba(128,128,128,0.12)); }
        .cu-page-btn:not(:disabled):hover { filter: brightness(1.08); }
        .cu-page-btn.cu-ghost:not(:disabled):hover { background: var(--cu-pill-sec); filter: none; }
        .cu-target-main:hover { background: var(--sidebar-muted, rgba(128,128,128,0.08)); }
        .cu-target-main:hover .cu-target-action-hint,
        .cu-target-main:focus-visible .cu-target-action-hint { opacity: 1; }
        .cu-target-locate:hover { color: var(--foreground); border-color: var(--primary, #2F71E3); }
        .cu-filter-pill:hover { color: var(--foreground); }
      }
      @media (prefers-reduced-motion: no-preference) {
        .cu-page-btn:not(:disabled):active,
        .cu-status-pill:active,
        .cu-page-tab:active { transform: scale(0.96); }
        @keyframes cu-slide-indeterminate {
          0% { transform: translateX(-100%); }
          100% { transform: translateX(260%); }
        }
        .cu-progress-fill.cu-indeterminate {
          animation: cu-slide-indeterminate 1.2s ease-in-out infinite;
        }
      }
    `;
    document.head.appendChild(style);
  }

  const PageComponent = createComputerUsePage({
    React: R,
    renderIcon: renderCuIcon,
    hostCall,
    getInitialSettings: () => ({ ...settings }),
    subscribeSettings,
    onAttachTarget: item => attachMaterializedTarget(item),
  });

  function preparePageRouter() {
    if (!PageComponent || typeof B.createRoute !== 'function') return null;
    const router = findRouter();
    if (!router) return null;

    const existing = router.routesById?.[FULL_ROUTE_ID];
    if (existing) {
      if (existing.options.component !== PageComponent) existing.update({ component: PageComponent });
      return router;
    }

    const parent = router.routesById?.['/manager-layout/manager-landing-layout'];
    if (!parent) return null;

    const pending = parent.children?.find(route => route.options.path === ROUTE_PATH);
    if (pending) {
      pending.update({ component: PageComponent });
    } else {
      if (typeof parent.addChildren !== 'function') return null;
      parent.addChildren([
        ...(parent.children || []),
        B.createRoute({ getParentRoute: () => parent, path: ROUTE_PATH, component: PageComponent }),
      ]);
    }
    router.routeTree = null;
    router.update({ routeTree: router.options.routeTree });
    if (!router.routesById?.[FULL_ROUTE_ID]) return null;
    if (location.pathname === ROUTE_PATH) void router.load();
    return router;
  }

  // ---- 3. 左側導覽欄垂直對齊掛載（插入 sidebar-navigation-items，絕不進入 group/plugin-row） ----
  let sidebarRoot = null;
  let sidebarMountEl = null;
  let sidebarView = null;

  function resolveSidebarTarget() {
    const navSelector = '[data-testid="sidebar-navigation-items"]';
    const customizations = document.querySelector('a[href="/customizations"]');
    const parent = customizations?.closest(navSelector) || document.querySelector(navSelector);
    if (!parent) return null;

    const management = parent.querySelector(':scope > [data-agy-powertools-root="management"]');
    if (management) {
      // Powertools 會把執行中群組固定到管理入口正下方，即使群組暫時沒有內容。
      const runningGroup = parent.querySelector(':scope > [data-agy-powertools-root="sidebar-running-group"]');
      return { parent, after: runningGroup || management, anchorLink: customizations };
    }

    // 外掛連結可能嵌在橫向列中，掛載點須是導覽容器的直接子元素。
    for (let row = customizations; row?.parentElement; row = row.parentElement) {
      if (row.parentElement === parent) return { parent, after: row, anchorLink: customizations };
    }

    return { parent, after: null, anchorLink: customizations };
  }

  function measureSidebarAnchor(anchorLink, selfLink) {
    if (!anchorLink?.isConnected || !selfLink?.isConnected) return null;
    const anchorRect = anchorLink.getBoundingClientRect();
    const selfRect = selfLink.getBoundingClientRect();
    if (anchorRect.width <= 0 || selfRect.width <= 0) return null;

    const style = getComputedStyle(anchorLink);
    const nativeIcon = anchorLink.querySelector('svg,[role="img"],i,span[class*="symbol"]');
    const iconRect = nativeIcon?.getBoundingClientRect();
    let labelLeft = NaN;
    const walker = document.createTreeWalker(anchorLink, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      if (nativeIcon?.contains(n) || !n.nodeValue?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(n);
      const r = range.getBoundingClientRect();
      if (r.width > 0) {
        labelLeft = r.left;
        break;
      }
    }
    const hasIcon = iconRect && iconRect.width >= 10 && iconRect.width <= 28;
    const gap = hasIcon && Number.isFinite(labelLeft) ? Math.max(0, labelLeft - iconRect.right) : parseFloat(style.columnGap) || 8;
    return {
      paddingLeft: hasIcon ? Math.max(0, iconRect.left - selfRect.left) : parseFloat(style.paddingLeft) || 10,
      iconWidth: hasIcon ? iconRect.width : 16,
      iconSize: hasIcon && iconRect.height >= 12 && iconRect.height <= 24 ? Math.round(iconRect.height) : 16,
      gap,
      height: anchorRect.height || 32,
      fontSize: style.fontSize,
      lineHeight: style.lineHeight,
    };
  }

  function SidebarTrigger({ anchorLink, router, active }) {
    const linkRef = R.useRef(null);
    const [metrics, setMetrics] = R.useState(null);

    R.useEffect(() => {
      const update = () => {
        const m = measureSidebarAnchor(anchorLink || document.querySelector('a[href="/customizations"]'), linkRef.current);
        if (m) setMetrics(prev => (prev && Object.keys(m).every(k => prev[k] === m[k]) ? prev : m));
      };
      const frame = requestAnimationFrame(update);
      window.addEventListener('resize', update);
      return () => {
        cancelAnimationFrame(frame);
        window.removeEventListener('resize', update);
      };
    }, [anchorLink]);

    const linkStyle = metrics
      ? {
          paddingLeft: metrics.paddingLeft,
          gap: metrics.gap,
          height: metrics.height,
          fontSize: metrics.fontSize,
          lineHeight: metrics.lineHeight,
        }
      : undefined;

    return R.createElement(
      'a',
      {
        ref: linkRef,
        href: ROUTE_PATH,
        style: linkStyle,
        'data-testid': 'computer-use-sidebar-trigger',
        'aria-current': active ? 'page' : undefined,
        className:
          'flex w-full items-center justify-start h-8 min-w-0 gap-2 px-2.5 py-1.5 rounded-lg text-secondary-foreground hover:bg-sidebar-muted transition-colors duration-150 ' +
          (active ? 'bg-sidebar-muted text-foreground font-medium' : ''),
        onClick: e => {
          if (!e.ctrlKey && !e.metaKey && !e.shiftKey && !e.altKey && e.button === 0) {
            e.preventDefault();
            void router.navigate({ to: ROUTE_PATH });
          }
        },
      },
      R.createElement(
        'span',
        {
          className: 'inline-flex shrink-0 items-center justify-center',
          style: metrics ? { width: metrics.iconWidth } : undefined,
        },
        renderCuIcon('monitor', metrics?.iconSize || 16)
      ),
      R.createElement('span', { className: 'truncate' }, 'Computer Use')
    );
  }

  function unmountSidebar() {
    sidebarView = null;
    if (sidebarRoot) {
      try { sidebarRoot.unmount(); } catch {}
      sidebarRoot = null;
    }
    if (sidebarMountEl) {
      sidebarMountEl.remove();
      sidebarMountEl = null;
    }
    document.querySelectorAll(`[${SIDEBAR_MOUNT_ATTR}]`).forEach(el => el.remove());
  }

  function syncUI() {
    if (disposed) return;
    injectPageStyles();
    installNativeMentionCategory();
    const router = preparePageRouter();

    if (!settings.sidebarEntryEnabled || !B.ReactDOM?.createRoot) {
      if (sidebarRoot) unmountSidebar();
      return;
    }

    const target = resolveSidebarTarget();
    if (!target || !router) return;
    const { parent, after, anchorLink } = target;
    const before = after?.nextElementSibling || null;

    if (!sidebarMountEl?.isConnected) {
      unmountSidebar();
      sidebarMountEl = document.createElement('span');
      sidebarMountEl.setAttribute(SIDEBAR_MOUNT_ATTR, '1');
      sidebarMountEl.className = 'block w-full';
      parent.insertBefore(sidebarMountEl, before);
      sidebarRoot = B.ReactDOM.createRoot(sidebarMountEl);
    } else if (
      sidebarMountEl.parentElement !== parent ||
      (after ? before !== sidebarMountEl : parent.lastElementChild !== sidebarMountEl)
    ) {
      parent.insertBefore(sidebarMountEl, before);
    }

    const active = location.pathname === ROUTE_PATH;
    if (!sidebarView || sidebarView.anchorLink !== anchorLink || sidebarView.router !== router || sidebarView.active !== active) {
      sidebarView = { anchorLink, router, active };
      sidebarRoot.render(R.createElement(SidebarTrigger, sidebarView));
    }
  }

  function cssColorToHex(value) {
    const raw = String(value || '').trim();
    const hex = raw.match(/^#([0-9a-f]{3}|[0-9a-f]{6})$/i);
    if (hex) {
      const body = hex[1].length === 3 ? hex[1].split('').map(ch => ch + ch).join('') : hex[1];
      return `#${body.toUpperCase()}`;
    }
    const rgb = raw.match(/rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i);
    if (!rgb) return '';
    const channel = part => Math.max(0, Math.min(255, Math.round(Number(part))));
    return `#${[channel(rgb[1]), channel(rgb[2]), channel(rgb[3])].map(n => n.toString(16).padStart(2, '0')).join('').toUpperCase()}`;
  }

  let lastAccent = '';
  let accentObserver = null;
  let accentTimer = null;
  function watchClientAccent() {
    const publish = () => {
      let color = '';
      try {
        color = cssColorToHex(getComputedStyle(document.documentElement).getPropertyValue('--primary'));
      } catch {}
      if (!color || color === lastAccent) return;
      lastAccent = color;
      void hostCall('theme.accent', { color }).catch(() => {});
    };
    publish();
    accentObserver = new MutationObserver(publish);
    accentObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['style', 'class'] });
    if (typeof globalThis.setInterval === 'function') accentTimer = globalThis.setInterval(publish, 2000);
  }

  let syncFrame = null;
  function scheduleSyncUI() {
    if (disposed || syncFrame !== null) return;
    syncFrame = requestAnimationFrame(() => {
      syncFrame = null;
      syncUI();
    });
  }

  watchClientAccent();

  const observer = new MutationObserver(scheduleSyncUI);
  observer.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('popstate', scheduleSyncUI);
  syncUI();

  globalThis.__computerUseNative = {
    bundleHash,
    registeredTriggers: () => [...ownedProviders.keys()].filter(key => registeredDyn?.providers.get(key) === ownedProviders.get(key)),
    isReady: () => !disposed &&
      (!settings.mentionMenuEnabled || categoryHookInstalled ||
        (ownedProviders.has('cu') && registeredDyn?.providers.get('cu') === ownedProviders.get('cu'))) &&
      (!settings.sidebarEntryEnabled || Boolean(sidebarMountEl?.isConnected)),
    onHostReply,
    applySettings(next) {
      if (next && typeof next === 'object') {
        settings = { ...settings, ...next };
        if (registeredDyn) syncDynamicMentionCategory(true);
        nudgeMentionCategoriesMemo();
        syncUI();
        for (const fn of [...settingsListeners]) {
          try { fn({ ...settings }); } catch {}
        }
      }
    },
    attachMaterializedTarget,
    dispose() {
      disposed = true;
      observer.disconnect();
      accentObserver?.disconnect();
      if (accentTimer && typeof globalThis.clearInterval === 'function') globalThis.clearInterval(accentTimer);
      window.removeEventListener('popstate', scheduleSyncUI);
      if (syncFrame !== null) cancelAnimationFrame(syncFrame);
      unmountSidebar();
      restoreNativeMentionCategory();
      document.getElementById(STYLE_ID)?.remove();
      document.getElementById('cu-mention-toast')?.remove();
      for (const entry of pendingRpc.values()) {
        clearTimeout(entry.timer);
      }
      pendingRpc.clear();
      delete globalThis.__computerUseNative;
    },
  };
})();
