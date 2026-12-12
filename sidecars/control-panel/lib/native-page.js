// Computer Use 中央主畫面原生設定與控制台頁面元件 (/computer-use)：
// 採用 Antigravity 原生膠囊與卡片語彙，支援繁體中文／English 即時切換、視覺預覽、目標定位與非同步更新進度。

function createComputerUsePage({ React: R, renderIcon, renderTargetIcon, hostCall, getInitialSettings, subscribeSettings, onAttachTarget }) {
  if (!R) return null;
  const h = R.createElement;
  const REPO_URL = 'https://github.com/novoicefire/antigravity-computer-use';
  const RELEASES_URL = `${REPO_URL}/releases`;
  const ISSUES_URL = `${REPO_URL}/issues`;

  function resolveAccentHex() {
    try {
      const val = getComputedStyle(document.documentElement).getPropertyValue('--primary').trim();
      if (/^#[0-9a-fA-F]{6}$/.test(val)) return val;
    } catch {}
    return '#4CCCE0';
  }

  function hexToRgba(hex, alpha) {
    const clean = String(hex || '').replace('#', '');
    if (!/^[0-9a-fA-F]{6}$/.test(clean)) return `rgba(76, 204, 224, ${alpha})`;
    const r = Number.parseInt(clean.slice(0, 2), 16);
    const g = Number.parseInt(clean.slice(2, 4), 16);
    const b = Number.parseInt(clean.slice(4, 6), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  function ColorChoices({ value, autoLabel, groupLabel, customTitle, swatches, locale, onSelect }) {
    const current = String(value || 'auto').toLowerCase();
    const pickerValue = /^#[0-9a-fA-F]{6}$/.test(String(value || '')) ? value : '#4CCCE0';
    return h(
      'div',
      { className: 'cu-page-swatches', role: 'group', 'aria-label': groupLabel },
      h(
        'button',
        {
          type: 'button',
          'aria-pressed': current === 'auto',
          className: 'cu-page-swatch-auto' + (current === 'auto' ? ' cu-selected' : ''),
          onClick: () => onSelect('auto'),
        },
        autoLabel
      ),
      swatches.map(sw => h(
        'button',
        {
          key: sw.color,
          type: 'button',
          'aria-label': tUi(locale, 'color.itemAria', { group: groupLabel, label: sw.label, hex: sw.color }),
          'aria-pressed': current === sw.color.toLowerCase(),
          title: `${sw.label} (${sw.color})`,
          className: 'cu-page-swatch-dot-btn' + (current === sw.color.toLowerCase() ? ' cu-selected' : ''),
          style: { background: sw.color },
          onClick: () => onSelect(sw.color),
        }
      )),
      h('input', {
        type: 'color',
        className: 'cu-page-color-input',
        value: pickerValue,
        'aria-label': tUi(locale, 'color.customPrefix', { group: groupLabel }),
        title: customTitle,
        onChange: e => onSelect(e.target.value),
      })
    );
  }

  function Toggle({ checked, label, onChange }) {
    return h(
      'button',
      {
        type: 'button',
        role: 'switch',
        'aria-checked': Boolean(checked),
        'aria-label': label,
        onClick: () => onChange(!checked),
        className: 'cu-page-switch' + (checked ? ' cu-on' : ''),
      },
      h('span', { className: 'cu-page-knob', 'aria-hidden': true })
    );
  }

  function SettingRow({ title, desc, icon, right, children }) {
    return h(
      'div',
      { className: 'cu-page-row' },
      h(
        'div',
        { className: 'cu-page-row-main' },
        icon ? h('span', { className: 'cu-page-row-icon', 'aria-hidden': true }, icon) : null,
        h(
          'div',
          { className: 'cu-page-row-text' },
          h('div', { className: 'cu-page-label' }, title),
          desc ? h('div', { className: 'cu-page-desc' }, desc) : null
        ),
        right ? h('div', { className: 'cu-page-row-right' }, right) : null
      ),
      children ? h('div', { className: 'cu-page-row-extra' }, children) : null
    );
  }

  return function ComputerUseManagementPage() {
    const initialVer = String(globalThis.__computerUseConfig?.version || '2.3.1');
    const [tab, setTab] = R.useState('settings');
    const [version, setVersion] = R.useState(initialVer);
    const [cdpConnected, setCdpConnected] = R.useState(false);
    const [settings, setSettings] = R.useState(() => getInitialSettings());
    const [doctor, setDoctor] = R.useState(null);
    const [doctorLoading, setDoctorLoading] = R.useState(false);
    const [updateInfo, setUpdateInfo] = R.useState(null);
    const [checkingUpdate, setCheckingUpdate] = R.useState(false);
    const [updateStatus, setUpdateStatus] = R.useState(null);
    const [targets, setTargets] = R.useState(null);
    const [targetFilter, setTargetFilter] = R.useState('all');
    const [chromeConnecting, setChromeConnecting] = R.useState(false);
    const [search, setSearch] = R.useState('');
    const [toast, setToast] = R.useState(null);

    const locale = resolveUiLocale(settings.uiLanguage, globalThis.navigator?.language || '');
    const t = (key, vars) => tUi(locale, key, vars);
    const swatches = getColorSwatches(locale);

    const TABS = [
      { id: 'settings', label: t('tab.settings') },
      { id: 'targets', label: t('tab.targets') },
      { id: 'doctor', label: t('tab.doctor') },
    ];

    const tabRefs = R.useRef([]);
    const updatePollRef = R.useRef(null);
    const localeRef = R.useRef(locale);
    localeRef.current = locale;

    const flashToast = R.useCallback((message, undoAction = null, durationMs = 2400) => {
      setToast({ message, undoAction, durationMs, key: Date.now() });
    }, []);

    R.useEffect(() => {
      if (!toast) return undefined;
      const timer = setTimeout(() => setToast(null), toast.durationMs || 2400);
      return () => clearTimeout(timer);
    }, [toast]);

    R.useEffect(() => {
      if (typeof subscribeSettings !== 'function') return undefined;
      return subscribeSettings(next => {
        if (next) setSettings(next);
      });
    }, []);

    const loadState = R.useCallback(async () => {
      try {
        const data = await hostCall('settings.get');
        if (data?.version) setVersion(data.version);
        setCdpConnected(Boolean(data?.cdp?.connected));
        if (data?.settings) setSettings(data.settings);
      } catch {}
    }, []);

    const loadDoctor = R.useCallback(async (loc = localeRef.current) => {
      setDoctorLoading(true);
      try {
        const report = await hostCall('doctor.run', { locale: loc });
        setDoctor(report);
      } catch {
      } finally {
        setDoctorLoading(false);
      }
    }, []);

    const loadTargets = R.useCallback(async () => {
      try {
        const data = await hostCall('targets.listMaterialized', { includeDesktopWindows: true });
        if (data) setTargets(data);
      } catch {}
    }, []);

    const checkUpdates = R.useCallback(async (quiet = false, loc = localeRef.current) => {
      if (!quiet) setCheckingUpdate(true);
      try {
        const info = await hostCall('update.check', { force: !quiet, locale: loc });
        if (info) setUpdateInfo(info);
      } catch {
      } finally {
        if (!quiet) setCheckingUpdate(false);
      }
    }, []);

    const stopUpdatePolling = R.useCallback(() => {
      if (updatePollRef.current) {
        clearInterval(updatePollRef.current);
        updatePollRef.current = null;
      }
    }, []);

    const pollUpdateStatus = R.useCallback(async (loc = localeRef.current) => {
      try {
        const st = await hostCall('update.status', { locale: loc });
        if (st) {
          setUpdateStatus(st);
          if (!st.running) {
            stopUpdatePolling();
            if (st.ok === true) {
              void checkUpdates(true, loc);
              void loadDoctor(loc);
            }
          }
        }
      } catch {
        stopUpdatePolling();
      }
    }, [stopUpdatePolling, checkUpdates, loadDoctor]);

    const startUpdatePolling = R.useCallback(() => {
      stopUpdatePolling();
      updatePollRef.current = setInterval(() => {
        void pollUpdateStatus(localeRef.current);
      }, 400);
    }, [stopUpdatePolling, pollUpdateStatus]);

    R.useEffect(() => {
      void loadState();
      void loadTargets();
      return () => stopUpdatePolling();
    }, [loadState, loadTargets, stopUpdatePolling]);

    R.useEffect(() => {
      void loadDoctor(locale);
      void checkUpdates(true, locale);
      void hostCall('update.status', { locale }).then(st => {
        if (st) {
          setUpdateStatus(st);
          if (st.running) startUpdatePolling();
        }
      }).catch(() => {});
    }, [locale, loadDoctor, checkUpdates, startUpdatePolling]);

    R.useEffect(() => {
      if (tab === 'doctor') {
        void loadDoctor(locale);
        void checkUpdates(true, locale);
      }
      if (tab === 'targets') void loadTargets();
    }, [tab, locale, loadDoctor, checkUpdates, loadTargets]);

    const updateSetting = async (patch, msg = t('toast.saved')) => {
      setSettings(prev => ({ ...prev, ...patch }));
      try {
        const next = await hostCall('settings.update', { patch });
        if (next) setSettings(next);
        if (msg) flashToast(msg);
      } catch {
        flashToast(t('toast.saveFailed'));
      }
    };

    const setLanguage = async nextLang => {
      const nextLoc = resolveUiLocale(nextLang, globalThis.navigator?.language || '');
      await updateSetting({ uiLanguage: nextLang }, tUi(nextLoc, 'toast.langChanged'));
    };

    const resetAll = async () => {
      const snapshot = { ...settings };
      try {
        const next = await hostCall('settings.reset');
        if (next) setSettings(next);
        const resetLoc = resolveUiLocale(next?.uiLanguage || 'auto', globalThis.navigator?.language || '');
        flashToast(tUi(resetLoc, 'toast.resetDone'), async () => {
          const restored = await hostCall('settings.update', { patch: snapshot });
          if (restored) setSettings(restored);
          const backLoc = resolveUiLocale(restored?.uiLanguage || snapshot.uiLanguage, globalThis.navigator?.language || '');
          flashToast(tUi(backLoc, 'toast.restored'));
        }, 6000);
      } catch {
        flashToast(t('toast.resetFailed'));
      }
    };

    const previewGlow = async (hwnd = 0) => {
      try {
        await hostCall('glow.preview', {
          color: settings.glowColor,
          holdSec: hwnd ? 2 : Math.min(3, Number(settings.glowHoldSec) || 2.5),
          hwnd,
        });
        flashToast(t(hwnd ? 'toast.previewWin' : 'toast.previewTest'));
      } catch {
        flashToast(t('toast.previewFailed'));
      }
    };

    const patchShortcuts = async () => {
      try {
        const res = await hostCall('launcher.patch');
        const patched = res?.patched?.length || 0;
        const already = res?.alreadyPatched?.length || 0;
        flashToast(patched > 0
          ? t('toast.shortcutPatched', { count: patched })
          : t('toast.shortcutAlready', { count: already }));
        void loadDoctor(locale);
      } catch {
        flashToast(t('toast.shortcutFailed'));
      }
    };

    const runUpdate = async upgradeDriver => {
      try {
        const st = await hostCall('update.start', { upgradeDriver, locale });
        if (st) {
          setUpdateStatus(st);
          if (st.running) startUpdatePolling();
        }
      } catch (err) {
        flashToast(err?.message || t('toast.updateStartFailed'));
      }
    };

    const copyText = async (text, okMsg) => {
      try {
        if (navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(text);
          flashToast(okMsg);
          return;
        }
      } catch {}
      flashToast(t('toast.clipboardFailed'));
    };

    const attachTarget = async target => {
      if (onAttachTarget?.(target)?.ok) {
        flashToast(t('toast.attached', { title: target.title || '' }));
        return;
      }
      if (target.fallbackText) {
        await copyText(target.fallbackText, t('toast.copiedTarget'));
        return;
      }
      flashToast(t('toast.attachFailed'));
    };

    const connectChrome = async () => {
      setChromeConnecting(true);
      try {
        await hostCall('targets.connectChrome');
        await loadTargets();
        void loadDoctor(locale);
        flashToast(t('toast.chromeConnected'));
      } catch {
        flashToast(t('toast.chromeFailed'));
      } finally {
        setChromeConnecting(false);
      }
    };

    const onTabKeyDown = (e, idx) => {
      let nextIdx = idx;
      if (e.key === 'ArrowRight') nextIdx = (idx + 1) % TABS.length;
      else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + TABS.length) % TABS.length;
      else if (e.key === 'Home') nextIdx = 0;
      else if (e.key === 'End') nextIdx = TABS.length - 1;
      else return;
      e.preventDefault();
      setTab(TABS[nextIdx].id);
      tabRefs.current[nextIdx]?.focus();
    };

    // 計算即時預覽顏色
    const resolvedCursorHex = settings.cursorColor === 'auto'
      ? resolveAccentHex()
      : settings.cursorColor;
    const resolvedGlowHex = settings.glowColor === 'auto'
      ? resolvedCursorHex
      : settings.glowColor;

    // 目標篩選計算
    const chromeState = targets?.chromeState;
    const allTabs = targets?.tabs || [];
    const allWins = targets?.windows || [];
    const q = search.trim().toLowerCase();
    const filteredTabs = allTabs.filter(item => !q || `${item.title || ''} ${item.domain || ''} ${item.url || ''}`.toLowerCase().includes(q));
    const filteredWins = allWins.filter(w => !q || `${w.title || ''} ${w.processName || ''}`.toLowerCase().includes(q));
    const showTabsSection = targetFilter === 'all' || targetFilter === 'tabs';
    const showWinsSection = targetFilter === 'all' || targetFilter === 'wins';

    // 狀態膠囊計算
    const chromePill = chromeState === 'connected'
      ? { level: 'pass', text: t('pill.chrome.connected', { count: allTabs.length }) }
      : chromeState === 'approval-required'
        ? { level: 'info', text: t('pill.chrome.approval') }
        : { level: 'warn', text: t('pill.chrome.notEnabled') };

    const updatePill = updateInfo?.hasUpdate
      ? { level: 'info', highlight: true, text: t('pill.ver.pluginUpdate', { version: updateInfo.latestVersion }) }
      : updateInfo?.driverHasUpdate
        ? { level: 'info', highlight: true, text: t('pill.ver.driverUpdate', { version: updateInfo.latestDriverVersion }) }
        : { level: 'pass', highlight: false, text: t('pill.ver.upToDate', { version }) };

    // 健檢問題優先排序
    const levelWeight = { fail: 0, warn: 1, pass: 2 };
    const sortedChecks = [...(doctor?.checks || [])].sort(
      (a, b) => (levelWeight[a.level] ?? 3) - (levelWeight[b.level] ?? 3)
    );
    const doctorSummary = doctor?.summary || { total: 0, fail: 0, warn: 0, pass: 0 };
    const hasIssues = doctorSummary.fail > 0 || doctorSummary.warn > 0;

    const renderQuickFix = check => {
      if (check.id === 'chrome-cdp' && chromeState === 'approval-required') {
        return h('button', { type: 'button', className: 'cu-page-btn cu-sm cu-primary', disabled: chromeConnecting, onClick: connectChrome }, chromeConnecting ? t('chrome.btnConnecting') : t('chrome.btnConnect'));
      }
      if (check.level === 'pass') return null;
      if (check.id === 'antigravity-cdp') {
        return h('button', { type: 'button', className: 'cu-page-btn cu-sm', onClick: patchShortcuts }, t('doctor.shortBtnPatch'));
      }
      if (check.id === 'chrome-cdp') {
        return h('button', {
          type: 'button',
          className: 'cu-page-btn cu-sm',
          onClick: () => void copyText('chrome://inspect/#remote-debugging', t('toast.chromeUrlCopied')),
        }, t('doctor.fixCopyUrl'));
      }
      if (check.id === 'cua-driver') {
        return h('button', { type: 'button', className: 'cu-page-btn cu-sm', disabled: Boolean(updateStatus?.running), onClick: () => void runUpdate(true) }, t('doctor.fixUpgradeDriver'));
      }
      return null;
    };

    const stepSymbol = st => (st === 'done' ? '✓' : st === 'error' ? '✕' : st === 'active' ? '●' : '○');
    const langChoices = [
      { id: 'auto', label: t('lang.name.auto') },
      { id: 'zh-TW', label: t('lang.name.zhTW') },
      { id: 'en', label: t('lang.name.en') },
    ];

    return h(
      'div',
      { className: 'cu-page-wrap', lang: locale },
      h(
        'div',
        { className: 'cu-page-container' },
        // Header
        h(
          'div',
          { className: 'cu-page-header' },
          h(
            'div',
            { className: 'cu-page-title-group' },
            renderIcon ? renderIcon('monitor', 20) : null,
            h('h1', { className: 'cu-page-h1' }, t('app.title')),
            h(
              'a',
              {
                className: 'cu-page-ver',
                href: RELEASES_URL,
                target: '_blank',
                rel: 'noopener noreferrer',
                title: t('ver.releasesTitle'),
                'aria-label': `v${version} — ${t('ver.releasesTitle')}`,
              },
              `v${version}`
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'cu-lang-pill',
                title: t('lang.quick.title'),
                'aria-label': t('lang.quick.title'),
                onClick: () => void setLanguage(locale === 'en' ? 'zh-TW' : 'en'),
              },
              locale === 'en' ? t('lang.quick.toZh') : t('lang.quick.toEn')
            )
          ),
          h(
            'div',
            { className: 'cu-page-tabs', role: 'tablist', 'aria-label': t('tabs.aria') },
            TABS.map((item, idx) =>
              h(
                'button',
                {
                  key: item.id,
                  ref: el => { tabRefs.current[idx] = el; },
                  type: 'button',
                  role: 'tab',
                  id: `cu-tab-${item.id}`,
                  'aria-selected': tab === item.id,
                  'aria-controls': `cu-panel-${item.id}`,
                  tabIndex: tab === item.id ? 0 : -1,
                  className: 'cu-page-tab' + (tab === item.id ? ' cu-active' : ''),
                  onClick: () => setTab(item.id),
                  onKeyDown: e => onTabKeyDown(e, idx),
                },
                item.label
              )
            )
          )
        ),

        // Persistent 3-Pill Status Strip
        h(
          'div',
          { className: 'cu-status-strip' },
          h(
            'button',
            { type: 'button', className: 'cu-status-pill', onClick: () => setTab('doctor') },
            h('span', { className: `cu-status-dot ${cdpConnected ? 'cu-pass' : 'cu-warn'}`, 'aria-hidden': true }),
            cdpConnected ? t('pill.agy.connected') : t('pill.agy.disconnected')
          ),
          h(
            'button',
            { type: 'button', className: 'cu-status-pill', onClick: () => setTab('targets') },
            h('span', { className: `cu-status-dot cu-${chromePill.level}`, 'aria-hidden': true }),
            chromePill.text
          ),
          h(
            'button',
            {
              type: 'button',
              className: 'cu-status-pill' + (updatePill.highlight ? ' cu-highlight' : ''),
              onClick: () => setTab('doctor'),
            },
            h('span', { className: `cu-status-dot cu-${updatePill.level}`, 'aria-hidden': true }),
            updatePill.text
          )
        ),

        // Tab 1: 外觀與行為
        tab === 'settings' &&
          h(
            'div',
            {
              className: 'cu-page-sections',
              role: 'tabpanel',
              id: 'cu-panel-settings',
              'aria-labelledby': 'cu-tab-settings',
            },
            // 即時預覽舞台
            h(
              'div',
              { className: 'cu-preview-stage' },
              h(
                'div',
                { className: 'cu-preview-head' },
                h(
                  'div',
                  null,
                  h('div', { className: 'cu-page-label' }, t('preview.title')),
                  h('div', { className: 'cu-page-desc' }, t('preview.desc'))
                ),
                h(
                  'button',
                  { type: 'button', className: 'cu-page-btn', onClick: () => void previewGlow(0) },
                  t('preview.flashBtn')
                )
              ),
              h(
                'div',
                {
                  className: 'cu-preview-window' + (settings.glowEnabled ? '' : ' cu-glow-off'),
                  style: settings.glowEnabled ? {
                    '--cu-preview-glow': resolvedGlowHex,
                    '--cu-preview-shadow': `0 0 0 1px ${hexToRgba(resolvedGlowHex, 0.28)}, 0 0 18px ${hexToRgba(resolvedGlowHex, 0.2)}`,
                  } : undefined,
                },
                h(
                  'div',
                  { className: 'cu-preview-bar' },
                  h('span', { className: 'cu-page-desc', style: { margin: 0 } }, t('preview.winTitle')),
                  h(
                    'div',
                    { className: 'cu-preview-win-controls', 'aria-hidden': true },
                    h('span', null, '─'),
                    h('span', null, '□'),
                    h('span', null, '✕')
                  )
                ),
                h(
                  'div',
                  { className: 'cu-preview-tags' },
                  h(
                    'span',
                    { className: 'cu-preview-tag' },
                    h('span', { className: 'cu-preview-cursor-dot', style: { background: resolvedCursorHex }, 'aria-hidden': true }),
                    t('preview.cursorTag', { value: settings.cursorColor === 'auto' ? t('color.auto') : resolvedCursorHex })
                  ),
                  h(
                    'span',
                    { className: 'cu-preview-tag' },
                    settings.glowEnabled ? t('preview.holdTag', { sec: settings.glowHoldSec ?? 3.5 }) : t('preview.glowOff')
                  ),
                  settings.excludeFromCapture
                    ? h('span', { className: 'cu-preview-tag' }, t('preview.captureHidden'))
                    : null
                )
              )
            ),

            h(
              'section',
              null,
              h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, t('sec.visual'))),
              h(
                'div',
                { className: 'cu-page-card' },
                h(SettingRow, {
                  title: t('lang.settingTitle'),
                  desc: t('lang.settingDesc'),
                  right: h(
                    'div',
                    { className: 'cu-lang-seg', role: 'group', 'aria-label': t('lang.settingTitle') },
                    langChoices.map(opt => h(
                      'button',
                      {
                        key: opt.id,
                        type: 'button',
                        className: 'cu-lang-opt',
                        'aria-pressed': (settings.uiLanguage || 'auto') === opt.id,
                        onClick: () => void setLanguage(opt.id),
                      },
                      opt.label
                    ))
                  ),
                }),
                h(SettingRow, {
                  title: t('opt.glowEnabled.title'),
                  desc: t('opt.glowEnabled.desc'),
                  right: h(Toggle, {
                    checked: settings.glowEnabled,
                    label: t('opt.glowEnabled.title'),
                    onChange: v => void updateSetting({ glowEnabled: v }),
                  }),
                }),
                h(
                  SettingRow,
                  {
                    title: t('opt.cursorColor.title'),
                    desc: t('opt.cursorColor.desc'),
                  },
                  h(ColorChoices, {
                    value: settings.cursorColor,
                    autoLabel: t('color.auto'),
                    groupLabel: t('opt.cursorColor.title'),
                    customTitle: t('color.custom'),
                    swatches,
                    locale,
                    onSelect: color => void updateSetting(
                      { cursorColor: color },
                      color === 'auto' ? t('toast.cursorAuto') : t('toast.cursorHex', { color: String(color).toUpperCase() })
                    ),
                  })
                ),
                h(
                  SettingRow,
                  {
                    title: t('opt.glowColor.title'),
                    desc: t('opt.glowColor.desc'),
                  },
                  h(ColorChoices, {
                    value: settings.glowColor,
                    autoLabel: t('color.auto'),
                    groupLabel: t('opt.glowColor.title'),
                    customTitle: t('color.custom'),
                    swatches,
                    locale,
                    onSelect: color => void updateSetting(
                      { glowColor: color },
                      color === 'auto' ? t('toast.glowAuto') : t('toast.glowHex', { color: String(color).toUpperCase() })
                    ),
                  })
                ),
                h(
                  SettingRow,
                  {
                    title: t('opt.glowHoldSec.title'),
                    desc: t('opt.glowHoldSec.desc'),
                    right: h('span', { className: 'cu-page-mono' }, t('opt.glowHoldSec.unit', { sec: settings.glowHoldSec ?? 3.5 })),
                  },
                  h('input', {
                    type: 'range',
                    min: 0.5,
                    max: 12,
                    step: 0.5,
                    value: settings.glowHoldSec ?? 3.5,
                    'aria-label': t('opt.glowHoldSec.title'),
                    className: 'cu-page-range',
                    onChange: e => setSettings(prev => ({ ...prev, glowHoldSec: Number(e.target.value) })),
                    onMouseUp: e => void updateSetting({ glowHoldSec: Number(e.target.value) }),
                    onKeyUp: e => void updateSetting({ glowHoldSec: Number(e.target.value) }),
                  })
                ),
                h(SettingRow, {
                  title: t('opt.excludeFromCapture.title'),
                  desc: t('opt.excludeFromCapture.desc'),
                  right: h(Toggle, {
                    checked: settings.excludeFromCapture,
                    label: t('opt.excludeFromCapture.title'),
                    onChange: v => void updateSetting({ excludeFromCapture: v }),
                  }),
                })
              )
            ),

            h(
              'section',
              null,
              h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, t('sec.mention'))),
              h(
                'div',
                { className: 'cu-page-card' },
                h(SettingRow, {
                  title: t('opt.mentionMenuEnabled.title'),
                  desc: t('opt.mentionMenuEnabled.desc'),
                  right: h(Toggle, {
                    checked: settings.mentionMenuEnabled,
                    label: t('opt.mentionMenuEnabled.title'),
                    onChange: v => void updateSetting({ mentionMenuEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: t('opt.mentionShowDesktopWindows.title'),
                  desc: t('opt.mentionShowDesktopWindows.desc'),
                  right: h(Toggle, {
                    checked: settings.mentionShowDesktopWindows,
                    label: t('opt.mentionShowDesktopWindows.title'),
                    onChange: v => void updateSetting({ mentionShowDesktopWindows: v }),
                  }),
                })
              )
            ),

            h(
              'details',
              { className: 'cu-page-details' },
              h(
                'summary',
                null,
                h('span', null, t('adv.summary')),
                h('span', { className: 'cu-page-desc', style: { margin: 0 } }, t('adv.sub'))
              ),
              h(
                'div',
                null,
                h(SettingRow, {
                  title: t('opt.sidebarEntryEnabled.title'),
                  desc: t('opt.sidebarEntryEnabled.desc'),
                  right: h(Toggle, {
                    checked: settings.sidebarEntryEnabled,
                    label: t('opt.sidebarEntryEnabled.title'),
                    onChange: v => void updateSetting({ sidebarEntryEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: t('opt.legacyRulesFallback.title'),
                  desc: t('opt.legacyRulesFallback.desc'),
                  right: h(Toggle, {
                    checked: settings.legacyRulesFallback,
                    label: t('opt.legacyRulesFallback.title'),
                    onChange: v => void updateSetting({ legacyRulesFallback: v }),
                  }),
                }),
                h(SettingRow, {
                  title: t('opt.autoPatchShortcut.title'),
                  desc: t('opt.autoPatchShortcut.desc'),
                  right: h(Toggle, {
                    checked: settings.autoPatchShortcut,
                    label: t('opt.autoPatchShortcut.title'),
                    onChange: v => void updateSetting({ autoPatchShortcut: v }),
                  }),
                }),
                h(SettingRow, {
                  title: t('opt.autoUpdateEnabled.title'),
                  desc: t('opt.autoUpdateEnabled.desc'),
                  right: h(Toggle, {
                    checked: settings.autoUpdateEnabled,
                    label: t('opt.autoUpdateEnabled.title'),
                    onChange: v => void updateSetting({ autoUpdateEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: t('opt.autoUpdateIntervalHours.title'),
                  desc: t('opt.autoUpdateIntervalHours.desc'),
                  right: h('input', {
                    type: 'number',
                    min: 0,
                    max: 168,
                    step: 1,
                    'aria-label': t('opt.autoUpdateIntervalHours.title'),
                    value: settings.autoUpdateIntervalHours ?? 6,
                    className: 'cu-page-num',
                    onChange: e => void updateSetting({ autoUpdateIntervalHours: Number(e.target.value) }),
                  }),
                })
              )
            ),

            h(
              'div',
              { style: { display: 'flex', justifyContent: 'flex-end' } },
              h('button', { type: 'button', className: 'cu-page-btn cu-ghost', onClick: resetAll }, t('btn.reset'))
            )
          ),

        // Tab 2: 即時目標
        tab === 'targets' &&
          h(
            'div',
            {
              className: 'cu-page-sections',
              role: 'tabpanel',
              id: 'cu-panel-targets',
              'aria-labelledby': 'cu-tab-targets',
            },
            h(
              'div',
              { style: { display: 'flex', gap: '8px', alignItems: 'center' } },
              h(
                'div',
                { className: 'cu-search-box' },
                h('input', {
                  type: 'text',
                  'aria-label': t('targets.searchAria'),
                  placeholder: t('targets.searchPlaceholder'),
                  value: search,
                  onChange: e => setSearch(e.target.value),
                  className: 'cu-page-search',
                }),
                search
                  ? h(
                      'button',
                      {
                        type: 'button',
                        className: 'cu-search-clear',
                        'aria-label': t('targets.clearSearchAria'),
                        onClick: () => setSearch(''),
                      },
                      '×'
                    )
                  : null
              ),
              h('button', { type: 'button', className: 'cu-page-btn', onClick: loadTargets }, t('targets.refreshBtn'))
            ),

            h(
              'div',
              { className: 'cu-filter-row', role: 'group', 'aria-label': t('targets.filterAria') },
              [
                ['all', t('targets.filterAll', { count: filteredTabs.length + filteredWins.length })],
                ['tabs', t('targets.filterTabs', { count: filteredTabs.length })],
                ['wins', t('targets.filterWins', { count: filteredWins.length })],
              ].map(([id, label]) =>
                h(
                  'button',
                  {
                    key: id,
                    type: 'button',
                    className: 'cu-filter-pill',
                    'aria-pressed': targetFilter === id,
                    onClick: () => setTargetFilter(id),
                  },
                  label
                )
              )
            ),

            // Chrome 引導連線卡
            (chromeState && chromeState !== 'connected')
              ? h(
                  'div',
                  { className: 'cu-page-card' },
                  h(
                    SettingRow,
                    {
                      title: chromeConnecting
                        ? t('chrome.cardConnectingTitle')
                        : chromeState === 'approval-required'
                          ? t('chrome.cardReadyTitle')
                          : chromeState === 'not-enabled'
                            ? t('chrome.cardNotEnabledTitle')
                            : t('chrome.cardUnavailableTitle'),
                      desc: h(
                        'span',
                        null,
                        chromeConnecting
                          ? t('chrome.cardConnectingDesc')
                          : chromeState === 'approval-required'
                            ? t('chrome.cardReadyDesc')
                            : chromeState === 'not-enabled'
                              ? t('chrome.cardNotEnabledDesc')
                              : t('chrome.cardUnavailableDesc')
                      ),
                      right: h(
                        'div',
                        { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
                        chromeState === 'approval-required'
                          ? h('button', {
                              type: 'button',
                              className: 'cu-page-btn cu-primary',
                              disabled: chromeConnecting,
                              onClick: connectChrome,
                            }, chromeConnecting ? t('chrome.btnConnecting') : t('chrome.btnConnect'))
                          : null,
                        chromeState === 'not-enabled'
                          ? h('button', {
                              type: 'button',
                              className: 'cu-page-btn cu-primary',
                              onClick: () => void copyText('chrome://inspect/#remote-debugging', t('toast.chromeUrlCopied')),
                            }, t('chrome.btnCopyUrl'))
                          : null,
                        h('button', { type: 'button', className: 'cu-page-btn', onClick: loadTargets }, t('chrome.btnRecheck'))
                      ),
                    },
                    chromeConnecting
                      ? h('div', { className: 'cu-progress-track', style: { marginTop: '6px' } }, h('div', { className: 'cu-progress-fill cu-indeterminate' }))
                      : null
                  )
                )
              : null,

            showTabsSection && (filteredTabs.length > 0 || chromeState === 'connected') &&
              h(
                'section',
                null,
                h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, t('targets.tabsHeading', { count: filteredTabs.length }))),
                h(
                  'div',
                  { className: 'cu-page-card' },
                  filteredTabs.length
                    ? filteredTabs.map(item =>
                        h(
                          'div',
                          { key: item.id, className: 'cu-target-item' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'cu-target-main',
                              title: `${item.title || t('targets.untitledTab')}\n${item.url || item.domain || ''}`,
                              onClick: () => void attachTarget(item),
                            },
                            renderTargetIcon(item.faviconUrl),
                            h(
                              'div',
                              { className: 'cu-page-row-text' },
                              h('div', { className: 'cu-page-label', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.title || t('targets.untitledTab')),
                              h('div', { className: 'cu-page-desc', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${item.viewing ? t('targets.viewingPrefix') : ''}${item.domain || item.url || ''}`)
                            ),
                            item.viewing ? h('span', { className: 'cu-page-badge cu-pass' }, t('targets.viewingBadge')) : null,
                            h('span', { className: 'cu-target-action-hint', 'aria-hidden': true }, t('targets.attachHint'))
                          )
                        )
                      )
                    : h(
                        SettingRow,
                        {
                          title: q ? t('targets.noTabsMatch', { query: search.trim() }) : t('targets.noTabs'),
                          right: q ? h('button', { type: 'button', className: 'cu-page-btn cu-sm', onClick: () => setSearch('') }, t('targets.clearBtn')) : null,
                        }
                      )
                )
              ),

            showWinsSection &&
              h(
                'section',
                null,
                h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, t('targets.winsHeading', { count: filteredWins.length }))),
                h(
                  'div',
                  { className: 'cu-page-card' },
                  filteredWins.length
                    ? filteredWins.map(w =>
                        h(
                          'div',
                          { key: w.id, className: 'cu-target-item' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'cu-target-main',
                              title: `${w.title}\n${w.processName} (PID ${w.pid})`,
                              onClick: () => void attachTarget(w),
                            },
                            renderTargetIcon(w.iconUrl, 'window'),
                            h(
                              'div',
                              { className: 'cu-page-row-text' },
                              h('div', { className: 'cu-page-label', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, w.title || t('targets.untitledWin')),
                              h('div', { className: 'cu-page-desc', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${w.processName} · PID ${w.pid}${w.minimized ? t('targets.minimized') : ''}`)
                            ),
                            h('span', { className: 'cu-target-action-hint', 'aria-hidden': true }, t('targets.attachHint'))
                          ),
                          w.hwnd > 0
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'cu-target-locate',
                                  'aria-label': t('targets.locateAria', { title: w.title }),
                                  title: t('targets.locateTitle'),
                                  onClick: () => void previewGlow(w.hwnd),
                                },
                                t('targets.locateBtn')
                              )
                            : null
                        )
                      )
                    : h(
                        SettingRow,
                        {
                          title: q ? t('targets.noWinsMatch', { query: search.trim() }) : t('targets.noWins'),
                          right: q ? h('button', { type: 'button', className: 'cu-page-btn cu-sm', onClick: () => setSearch('') }, t('targets.clearBtn')) : null,
                        }
                      )
                )
              )
          ),

        // Tab 3: 系統與更新
        tab === 'doctor' &&
          h(
            'div',
            {
              className: 'cu-page-sections',
              role: 'tabpanel',
              id: 'cu-panel-doctor',
              'aria-labelledby': 'cu-tab-doctor',
            },
            // 版本檢查與非同步進度更新卡
            h(
              'section',
              null,
              h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, t('update.secTitle'))),
              h(
                'div',
                { className: 'cu-page-card' },
                h(
                  SettingRow,
                  {
                    title: (updateInfo?.hasUpdate && updateInfo?.driverHasUpdate)
                      ? t('update.titleBoth', { pluginVer: updateInfo.latestVersion, driverVer: updateInfo.latestDriverVersion })
                      : updateInfo?.hasUpdate
                        ? t('update.titlePlugin', { latest: updateInfo.latestVersion, current: version })
                        : updateInfo?.driverHasUpdate
                          ? t('update.titleDriver', { latest: updateInfo.latestDriverVersion, current: updateInfo.driverVersion })
                          : t('update.titleCurrent', { version, commit: updateInfo?.currentCommit ? ` · ${updateInfo.currentCommit}` : '' }),
                    desc: (updateInfo?.hasUpdate && updateInfo?.driverHasUpdate)
                      ? t('update.descBoth')
                      : updateInfo?.hasUpdate
                        ? t('update.descPlugin')
                        : updateInfo?.driverHasUpdate
                          ? t('update.descDriver', { version })
                          : updateInfo?.error
                            ? t('update.descError', { error: updateInfo.error })
                            : updateInfo?.dirty
                              ? t('update.descDirty')
                              : updateInfo?.latestVersion
                                ? t('update.descSynced', { driver: updateInfo.driverVersion ? ` (v${updateInfo.driverVersion})` : '' })
                                : t('update.descIdle'),
                    right: h(
                      'div',
                      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
                      h('button', {
                        type: 'button',
                        className: 'cu-page-btn cu-ghost',
                        disabled: checkingUpdate || Boolean(updateStatus?.running),
                        onClick: () => void checkUpdates(false, locale),
                      }, checkingUpdate ? t('update.btnChecking') : t('update.btnCheck')),
                      (updateInfo?.hasUpdate && updateInfo?.driverHasUpdate) || (updateStatus?.running && updateStatus?.upgradeDriver)
                        ? h('button', {
                            type: 'button',
                            className: 'cu-page-btn cu-primary',
                            disabled: Boolean(updateStatus?.running),
                            onClick: () => void runUpdate(true),
                          }, updateStatus?.running && updateStatus?.upgradeDriver ? t('update.btnUpgrading') : t('update.btnUpdateAll'))
                        : null,
                      (updateInfo?.hasUpdate || (!updateInfo?.driverHasUpdate && updateInfo?.error) || (updateStatus?.running && !updateStatus?.upgradeDriver))
                        ? h('button', {
                            type: 'button',
                            className: 'cu-page-btn' + (updateInfo?.hasUpdate && !updateInfo?.driverHasUpdate ? ' cu-primary' : ''),
                            disabled: Boolean(updateStatus?.running),
                            onClick: () => void runUpdate(false),
                          }, updateStatus?.running && !updateStatus?.upgradeDriver
                            ? t('update.btnUpdating')
                            : updateInfo?.hasUpdate
                              ? (updateInfo?.driverHasUpdate ? t('update.btnPluginOnly') : t('update.btnUpdateTo', { version: updateInfo.latestVersion }))
                              : t('update.btnManual'))
                        : null,
                      (!updateInfo?.hasUpdate && updateInfo?.driverHasUpdate && !(updateStatus?.running && updateStatus?.upgradeDriver))
                        ? h('button', {
                            type: 'button',
                            className: 'cu-page-btn cu-primary',
                            disabled: Boolean(updateStatus?.running),
                            onClick: () => void runUpdate(true),
                          }, t('update.btnUpgradeDriver', { version: updateInfo.latestDriverVersion }))
                        : null
                    ),
                  },
                  (updateStatus && (updateStatus.running || updateStatus.ok !== null))
                    ? h(
                        'div',
                        { style: { display: 'flex', flexDirection: 'column', gap: '10px', marginTop: '4px' } },
                        h(
                          'div',
                          { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '12px' } },
                          h('span', null, updateStatus.stageLabel || ''),
                          h('span', { className: 'cu-page-mono' }, `${updateStatus.percent ?? 0}%`)
                        ),
                        h(
                          'div',
                          {
                            className: 'cu-progress-track',
                            role: 'progressbar',
                            'aria-valuemin': 0,
                            'aria-valuemax': 100,
                            'aria-valuenow': updateStatus.percent ?? 0,
                          },
                          h('div', {
                            className: 'cu-progress-fill',
                            style: {
                              width: `${updateStatus.percent ?? 0}%`,
                              background: updateStatus.ok === false ? 'var(--cu-err)' : updateStatus.ok === true ? 'var(--cu-ok)' : undefined,
                            },
                          })
                        ),
                        h(
                          'div',
                          { className: 'cu-step-list' },
                          (updateStatus.steps || []).map(step =>
                            h(
                              'div',
                              { key: step.id, className: `cu-step-item cu-${step.status}` },
                              h('span', { 'aria-hidden': true }, stepSymbol(step.status)),
                              h('span', null, step.label)
                            )
                          )
                        ),
                        updateStatus.output
                          ? h(
                              'details',
                              { open: updateStatus.ok === false },
                              h(
                                'summary',
                                { style: { cursor: 'pointer', fontSize: '12px', color: 'var(--muted-foreground)', display: 'flex', alignItems: 'center', justifyContent: 'space-between' } },
                                h('span', null, t('update.logSummary')),
                                h('button', {
                                  type: 'button',
                                  className: 'cu-page-btn cu-sm cu-ghost',
                                  onClick: e => {
                                    e.preventDefault();
                                    void copyText(updateStatus.output, t('toast.logCopied'));
                                  },
                                }, t('update.copyLogBtn'))
                              ),
                              h('pre', { className: 'cu-page-log' }, updateStatus.output)
                            )
                          : null
                      )
                    : null
                )
              )
            ),

            // 環境健檢（問題優先＋就地修復）
            h(
              'section',
              null,
              h(
                'div',
                { className: 'cu-page-sec-head' },
                h(
                  'h2',
                  { className: 'cu-page-sec-title' },
                  doctor
                    ? (hasIssues
                        ? t('doctor.issues', { count: doctorSummary.fail + doctorSummary.warn })
                        : t('doctor.ready', { pass: doctorSummary.pass, total: doctorSummary.total }))
                    : t('doctor.title')
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '8px' } },
                  h('button', { type: 'button', className: 'cu-page-btn cu-sm cu-ghost', onClick: patchShortcuts }, t('doctor.btnPatch')),
                  h('button', { type: 'button', className: 'cu-page-btn cu-sm', disabled: doctorLoading, onClick: () => void loadDoctor(locale) }, doctorLoading ? t('doctor.btnRunning') : t('doctor.btnRun'))
                )
              ),
              h(
                'div',
                { className: 'cu-page-card' },
                sortedChecks.length
                  ? sortedChecks.map(c =>
                      h(SettingRow, {
                        key: c.id,
                        title: c.label,
                        desc: c.detail,
                        right: h(
                          'div',
                          { style: { display: 'flex', alignItems: 'center', gap: '8px' } },
                          renderQuickFix(c),
                          h('span', { className: `cu-page-badge cu-${c.level}` }, t(`doctor.badge.${c.level}`))
                        ),
                      })
                    )
                  : h(SettingRow, { title: t('doctor.loadingTitle'), desc: t('doctor.loadingDesc') })
              )
            ),

            // 關於與支援（專案連結）
            h(
              'section',
              null,
              h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, t('about.secTitle'))),
              h(
                'div',
                { className: 'cu-page-card' },
                h(SettingRow, {
                  title: t('about.title'),
                  desc: t('about.desc'),
                  right: h(
                    'div',
                    { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
                    h('a', { href: REPO_URL, target: '_blank', rel: 'noopener noreferrer', className: 'cu-page-btn cu-sm cu-ghost' }, t('about.linkRepo')),
                    h('a', { href: RELEASES_URL, target: '_blank', rel: 'noopener noreferrer', className: 'cu-page-btn cu-sm cu-ghost' }, t('about.linkReleases')),
                    h('a', { href: ISSUES_URL, target: '_blank', rel: 'noopener noreferrer', className: 'cu-page-btn cu-sm cu-ghost' }, t('about.linkIssues'))
                  ),
                })
              )
            )
          )
      ),
      // 固定掛載的無障礙 Toast 通知區
      h(
        'div',
        { className: 'cu-page-toast-wrap', role: 'status', 'aria-live': 'polite' },
        toast
          ? h(
              'div',
              { className: 'cu-page-toast' },
              h('span', null, toast.message),
              toast.undoAction
                ? h(
                    'button',
                    {
                      type: 'button',
                      className: 'cu-toast-undo',
                      onClick: () => {
                        const fn = toast.undoAction;
                        setToast(null);
                        void fn();
                      },
                    },
                    t('toast.undoBtn')
                  )
                : null
            )
          : null
      )
    );
  };
}
