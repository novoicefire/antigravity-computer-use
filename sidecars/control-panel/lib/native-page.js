// Computer Use 中央主畫面原生設定與控制台頁面元件 (/computer-use)：
// 採用 Antigravity 原生膠囊與卡片語彙，透過 __computerUseHost RPC 提供狀態概覽、即時預覽、目標定位與非同步更新進度。

function createComputerUsePage({ React: R, renderIcon, renderTargetIcon, hostCall, getInitialSettings, onAttachTarget }) {
  if (!R) return null;
  const h = R.createElement;

  const COLOR_SWATCHES = [
    { color: '#4CCCE0', label: '青藍' },
    { color: '#5EC0E8', label: '天藍' },
    { color: '#34D399', label: '翠綠' },
    { color: '#A78BFA', label: '薰衣草' },
    { color: '#F59E0B', label: '琥珀' },
  ];

  const TABS = [
    { id: 'settings', label: '外觀與行為' },
    { id: 'targets', label: '即時目標' },
    { id: 'doctor', label: '系統與更新' },
  ];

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

  function ColorChoices({ value, autoLabel, groupLabel, onSelect }) {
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
      COLOR_SWATCHES.map(sw => h(
        'button',
        {
          key: sw.color,
          type: 'button',
          'aria-label': `${groupLabel}：${sw.label} (${sw.color})`,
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
        'aria-label': `${groupLabel}：自訂顏色`,
        title: '自訂顏色',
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
    const initialVer = String(globalThis.__computerUseConfig?.version || '2.2.0');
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

    const tabRefs = R.useRef([]);
    const updatePollRef = R.useRef(null);

    const flashToast = R.useCallback((message, undoAction = null, durationMs = 2400) => {
      setToast({ message, undoAction, durationMs, key: Date.now() });
    }, []);

    R.useEffect(() => {
      if (!toast) return undefined;
      const t = setTimeout(() => setToast(null), toast.durationMs || 2400);
      return () => clearTimeout(t);
    }, [toast]);

    const loadState = R.useCallback(async () => {
      try {
        const data = await hostCall('settings.get');
        if (data?.version) setVersion(data.version);
        setCdpConnected(Boolean(data?.cdp?.connected));
        if (data?.settings) setSettings(data.settings);
      } catch {}
    }, []);

    const loadDoctor = R.useCallback(async () => {
      setDoctorLoading(true);
      try {
        const report = await hostCall('doctor.run');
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

    const checkUpdates = R.useCallback(async (quiet = false) => {
      if (!quiet) setCheckingUpdate(true);
      try {
        const info = await hostCall('update.check');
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

    const pollUpdateStatus = R.useCallback(async () => {
      try {
        const st = await hostCall('update.status');
        if (st) {
          setUpdateStatus(st);
          if (!st.running) {
            stopUpdatePolling();
            if (st.ok === true) {
              void checkUpdates(true);
              void loadDoctor();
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
        void pollUpdateStatus();
      }, 400);
    }, [stopUpdatePolling, pollUpdateStatus]);

    R.useEffect(() => {
      void loadState();
      void loadTargets();
      void loadDoctor();
      void checkUpdates(true);
      void hostCall('update.status').then(st => {
        if (st) {
          setUpdateStatus(st);
          if (st.running) startUpdatePolling();
        }
      }).catch(() => {});
      return () => stopUpdatePolling();
    }, [loadState, loadTargets, loadDoctor, checkUpdates, startUpdatePolling, stopUpdatePolling]);

    R.useEffect(() => {
      if (tab === 'doctor') {
        void loadDoctor();
        void checkUpdates(true);
      }
      if (tab === 'targets') void loadTargets();
    }, [tab, loadDoctor, checkUpdates, loadTargets]);

    const updateSetting = async (patch, msg = '設定已即時套用') => {
      setSettings(prev => ({ ...prev, ...patch }));
      try {
        const next = await hostCall('settings.update', { patch });
        if (next) setSettings(next);
        if (msg) flashToast(msg);
      } catch {
        flashToast('儲存設定失敗');
      }
    };

    const resetAll = async () => {
      const snapshot = { ...settings };
      try {
        const next = await hostCall('settings.reset');
        if (next) setSettings(next);
        flashToast('已還原全部預設設定', async () => {
          const restored = await hostCall('settings.update', { patch: snapshot });
          if (restored) setSettings(restored);
          flashToast('已復原先前設定');
        }, 6000);
      } catch {
        flashToast('還原預設值失敗');
      }
    };

    const previewGlow = async (hwnd = 0) => {
      try {
        await hostCall('glow.preview', {
          color: settings.glowColor,
          holdSec: hwnd ? 2 : Math.min(3, Number(settings.glowHoldSec) || 2.5),
          hwnd,
        });
        flashToast(hwnd ? '已於目標視窗閃爍光暈定位' : '已送出視窗光暈預覽信號');
      } catch {
        flashToast('預覽觸發失敗');
      }
    };

    const patchShortcuts = async () => {
      try {
        const res = await hostCall('launcher.patch');
        const patched = res?.patched?.length || 0;
        const already = res?.alreadyPatched?.length || 0;
        flashToast(patched > 0 ? `已修補 ${patched} 個捷徑（重開 Antigravity 生效）` : `已有 ${already} 個捷徑含除錯埠參數`);
        void loadDoctor();
      } catch {
        flashToast('修補捷徑失敗');
      }
    };

    const runUpdate = async upgradeDriver => {
      try {
        const st = await hostCall('update.start', { upgradeDriver });
        if (st) {
          setUpdateStatus(st);
          if (st.running) startUpdatePolling();
        }
      } catch (err) {
        flashToast(err?.message || '更新啟動失敗');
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
      flashToast('無法存取剪貼簿，請手動複製');
    };

    const attachTarget = async target => {
      if (onAttachTarget?.(target)?.ok) {
        flashToast(`已附加「${target.title}」至對話輸入框`);
        return;
      }
      if (target.fallbackText) {
        await copyText(target.fallbackText, '已複製目標參照，可貼到對話輸入框');
        return;
      }
      flashToast('未能複製參照。請回到對話，使用 @cu: 選取目標。');
    };

    const connectChrome = async () => {
      setChromeConnecting(true);
      try {
        await hostCall('targets.connectChrome');
        await loadTargets();
        void loadDoctor();
        flashToast('Chrome 已連線');
      } catch {
        flashToast('Chrome 連線未完成。若還看得到「允許遠端偵錯嗎？」，再按一次「允許」。');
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
    const filteredTabs = allTabs.filter(t => !q || `${t.title || ''} ${t.domain || ''} ${t.url || ''}`.toLowerCase().includes(q));
    const filteredWins = allWins.filter(w => !q || `${w.title || ''} ${w.processName || ''}`.toLowerCase().includes(q));
    const showTabsSection = targetFilter === 'all' || targetFilter === 'tabs';
    const showWinsSection = targetFilter === 'all' || targetFilter === 'wins';

    // 狀態膠囊計算
    const chromePill = chromeState === 'connected'
      ? { level: 'pass', text: `Chrome · ${allTabs.length} 分頁` }
      : chromeState === 'approval-required'
        ? { level: 'info', text: 'Chrome · 點此連線' }
        : { level: 'warn', text: 'Chrome · 未啟用' };

    const updatePill = updateInfo?.hasUpdate
      ? { level: 'info', highlight: true, text: `有新版 v${updateInfo.latestVersion}` }
      : { level: 'pass', highlight: false, text: `v${version} · 已最新` };

    // 健檢問題優先排序
    const levelWeight = { fail: 0, warn: 1, pass: 2 };
    const sortedChecks = [...(doctor?.checks || [])].sort(
      (a, b) => (levelWeight[a.level] ?? 3) - (levelWeight[b.level] ?? 3)
    );
    const doctorSummary = doctor?.summary || { total: 0, fail: 0, warn: 0, pass: 0 };
    const hasIssues = doctorSummary.fail > 0 || doctorSummary.warn > 0;

    const renderQuickFix = check => {
      if (check.id === 'chrome-cdp' && chromeState === 'approval-required') {
        return h('button', { type: 'button', className: 'cu-page-btn cu-sm cu-primary', disabled: chromeConnecting, onClick: connectChrome }, chromeConnecting ? '連線中…' : '連線 Chrome');
      }
      if (check.level === 'pass') return null;
      if (check.id === 'antigravity-cdp') {
        return h('button', { type: 'button', className: 'cu-page-btn cu-sm', onClick: patchShortcuts }, '修補捷徑');
      }
      if (check.id === 'chrome-cdp') {
        return h('button', {
          type: 'button',
          className: 'cu-page-btn cu-sm',
          onClick: () => void copyText('chrome://inspect/#remote-debugging', '已複製 Chrome 偵錯網址，請貼到 Chrome 位址列'),
        }, '複製偵錯網址');
      }
      if (check.id === 'cua-driver') {
        return h('button', { type: 'button', className: 'cu-page-btn cu-sm', disabled: Boolean(updateStatus?.running), onClick: () => void runUpdate(true) }, '升級驅動');
      }
      return null;
    };

    const stepSymbol = st => (st === 'done' ? '✓' : st === 'error' ? '✕' : st === 'active' ? '●' : '○');

    return h(
      'div',
      { className: 'cu-page-wrap' },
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
            h('h1', { className: 'cu-page-h1' }, 'Computer Use'),
            h('span', { className: 'cu-page-ver' }, `v${version}`)
          ),
          h(
            'div',
            { className: 'cu-page-tabs', role: 'tablist', 'aria-label': 'Computer Use 功能分頁' },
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
            cdpConnected ? 'Antigravity · 已掛載' : 'Antigravity · 待重開生效'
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
                  h('div', { className: 'cu-page-label' }, '背景操作視覺預覽'),
                  h('div', { className: 'cu-page-desc' }, '即時呈現目前套用的視窗光暈與虛擬游標配色')
                ),
                h(
                  'button',
                  { type: 'button', className: 'cu-page-btn', onClick: () => void previewGlow(0) },
                  '在實機視窗閃一下'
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
                  h('span', { className: 'cu-page-desc', style: { margin: 0 } }, '目標應用程式視窗'),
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
                    `游標 ${settings.cursorColor === 'auto' ? '自動' : resolvedCursorHex}`
                  ),
                  h(
                    'span',
                    { className: 'cu-preview-tag' },
                    settings.glowEnabled ? `光暈 ${settings.glowHoldSec ?? 3.5} 秒` : '光暈已關閉'
                  ),
                  settings.excludeFromCapture
                    ? h('span', { className: 'cu-preview-tag' }, '截圖已隱藏疊層')
                    : null
                )
              )
            ),

            h(
              'section',
              null,
              h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, '視覺與游標')),
              h(
                'div',
                { className: 'cu-page-card' },
                h(SettingRow, {
                  title: '顯示視窗圓角螢光外框',
                  desc: '背景操作目標視窗時顯示霓虹識別邊框',
                  right: h(Toggle, {
                    checked: settings.glowEnabled,
                    label: '顯示視窗圓角螢光外框',
                    onChange: v => void updateSetting({ glowEnabled: v }),
                  }),
                }),
                h(
                  SettingRow,
                  {
                    title: '游標顏色',
                    desc: '「自動」會跟隨 Antigravity 強調色',
                  },
                  h(ColorChoices, {
                    value: settings.cursorColor,
                    autoLabel: '自動',
                    groupLabel: '游標顏色',
                    onSelect: color => void updateSetting(
                      { cursorColor: color },
                      color === 'auto' ? '游標顏色已改為自動' : `游標顏色已改為 ${String(color).toUpperCase()}`
                    ),
                  })
                ),
                h(
                  SettingRow,
                  {
                    title: '邊框顏色',
                    desc: '「自動」會跟隨游標顏色，亦可獨立指定',
                  },
                  h(ColorChoices, {
                    value: settings.glowColor,
                    autoLabel: '自動',
                    groupLabel: '邊框顏色',
                    onSelect: color => void updateSetting(
                      { glowColor: color },
                      color === 'auto' ? '邊框顏色已改為自動' : `邊框顏色已改為 ${String(color).toUpperCase()}`
                    ),
                  })
                ),
                h(
                  SettingRow,
                  {
                    title: '光暈停留秒數',
                    desc: '桌面視窗停留時間（Chrome 分頁最少維持 9 秒）',
                    right: h('span', { className: 'cu-page-mono' }, `${settings.glowHoldSec ?? 3.5} 秒`),
                  },
                  h('input', {
                    type: 'range',
                    min: 0.5,
                    max: 12,
                    step: 0.5,
                    value: settings.glowHoldSec ?? 3.5,
                    'aria-label': '光暈停留秒數',
                    className: 'cu-page-range',
                    onChange: e => setSettings(prev => ({ ...prev, glowHoldSec: Number(e.target.value) })),
                    onMouseUp: e => void updateSetting({ glowHoldSec: Number(e.target.value) }),
                    onKeyUp: e => void updateSetting({ glowHoldSec: Number(e.target.value) }),
                  })
                ),
                h(SettingRow, {
                  title: '截圖與錄影時隱藏光暈與游標',
                  desc: '啟用 WDA_EXCLUDEFROMCAPTURE，不把疊層拍進畫面',
                  right: h(Toggle, {
                    checked: settings.excludeFromCapture,
                    label: '截圖與錄影時隱藏光暈與游標',
                    onChange: v => void updateSetting({ excludeFromCapture: v }),
                  }),
                })
              )
            ),

            h(
              'section',
              null,
              h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, '目標選擇與 @ 選單')),
              h(
                'div',
                { className: 'cu-page-card' },
                h(SettingRow, {
                  title: '在聊天框 @ 選單顯示 Computer Use',
                  desc: '輸入 @ 或 @cu: 快速挑選 Chrome 分頁與桌面視窗',
                  right: h(Toggle, {
                    checked: settings.mentionMenuEnabled,
                    label: '在聊天框 @ 選單顯示 Computer Use',
                    onChange: v => void updateSetting({ mentionMenuEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '包含 Windows 桌面視窗',
                  desc: '於 @ 選單同時列出可見桌面應用程式視窗',
                  right: h(Toggle, {
                    checked: settings.mentionShowDesktopWindows,
                    label: '包含 Windows 桌面視窗',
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
                h('span', null, '進階設定與自動化維護'),
                h('span', { className: 'cu-page-desc', style: { margin: 0 } }, '入口、相容回退、自動更新')
              ),
              h(
                'div',
                null,
                h(SettingRow, {
                  title: '左側導覽欄顯示 Computer Use 入口',
                  desc: '關閉後仍可從右側面板 + 選單開啟',
                  right: h(Toggle, {
                    checked: settings.sidebarEntryEnabled,
                    label: '左側導覽欄顯示 Computer Use 入口',
                    onChange: v => void updateSetting({ sidebarEntryEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '無除錯埠時改回舊規則檔同步',
                  desc: '停用原生注入時自動切換為備援規則檔，不改寫其他規則',
                  right: h(Toggle, {
                    checked: settings.legacyRulesFallback,
                    label: '無除錯埠時改回舊規則檔同步',
                    onChange: v => void updateSetting({ legacyRulesFallback: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '啟動時自動修補 Antigravity 除錯埠捷徑',
                  desc: '確保捷徑帶有 --remote-debugging-port=0',
                  right: h(Toggle, {
                    checked: settings.autoPatchShortcut,
                    label: '啟動時自動修補 Antigravity 除錯埠捷徑',
                    onChange: v => void updateSetting({ autoPatchShortcut: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '背景自動更新',
                  desc: '僅於乾淨的 main 分支自動拉取遠端更新',
                  right: h(Toggle, {
                    checked: settings.autoUpdateEnabled,
                    label: '背景自動更新',
                    onChange: v => void updateSetting({ autoUpdateEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '更新檢查最短間隔（小時）',
                  desc: '設為 0 可每次檢查，不套用冷卻間隔',
                  right: h('input', {
                    type: 'number',
                    min: 0,
                    max: 168,
                    step: 1,
                    'aria-label': '更新檢查最短間隔（小時）',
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
              h('button', { type: 'button', className: 'cu-page-btn cu-ghost', onClick: resetAll }, '還原預設值')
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
                  'aria-label': '搜尋 Chrome 分頁或 Windows 桌面視窗',
                  placeholder: '搜尋 Chrome 分頁或 Windows 桌面視窗…',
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
                        'aria-label': '清除搜尋',
                        onClick: () => setSearch(''),
                      },
                      '×'
                    )
                  : null
              ),
              h('button', { type: 'button', className: 'cu-page-btn', onClick: loadTargets }, '重新整理')
            ),

            h(
              'div',
              { className: 'cu-filter-row', role: 'group', 'aria-label': '目標類型篩選' },
              [
                ['all', `全部 (${filteredTabs.length + filteredWins.length})`],
                ['tabs', `Chrome 分頁 (${filteredTabs.length})`],
                ['wins', `桌面視窗 (${filteredWins.length})`],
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
                        ? '正在連線 Chrome…'
                        : chromeState === 'approval-required'
                          ? 'Chrome 已準備好連線'
                          : chromeState === 'not-enabled'
                            ? '需要啟用 Chrome 遠端偵錯'
                            : '暫時無法讀取 Chrome 分頁',
                      desc: h(
                        'span',
                        null,
                        chromeConnecting
                          ? '偵測授權視窗 → 背景點擊「允許」 → 載入分頁中…'
                          : chromeState === 'approval-required'
                            ? '點擊右側按鈕後，外掛會在背景自動點擊 Chrome 的「允許」。'
                            : chromeState === 'not-enabled'
                              ? '1. 複製右側網址貼到 Chrome 位址列並開啟 → 2. 勾選允許遠端偵錯 → 3. 點擊重新檢查。'
                              : '請確認平常使用的 Chrome 仍在執行，再點擊重新檢查。'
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
                            }, chromeConnecting ? '連線中…' : '連線 Chrome')
                          : null,
                        chromeState === 'not-enabled'
                          ? h('button', {
                              type: 'button',
                              className: 'cu-page-btn cu-primary',
                              onClick: () => void copyText('chrome://inspect/#remote-debugging', '已複製偵錯頁網址，請貼到 Chrome 開啟'),
                            }, '複製偵錯頁網址')
                          : null,
                        h('button', { type: 'button', className: 'cu-page-btn', onClick: loadTargets }, '重新檢查')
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
                h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, `Chrome 分頁 (${filteredTabs.length})`)),
                h(
                  'div',
                  { className: 'cu-page-card' },
                  filteredTabs.length
                    ? filteredTabs.map(t =>
                        h(
                          'div',
                          { key: t.id, className: 'cu-target-item' },
                          h(
                            'button',
                            {
                              type: 'button',
                              className: 'cu-target-main',
                              title: `${t.title || '未命名分頁'}\n${t.url || t.domain || ''}`,
                              onClick: () => void attachTarget(t),
                            },
                            renderTargetIcon(t.faviconUrl),
                            h(
                              'div',
                              { className: 'cu-page-row-text' },
                              h('div', { className: 'cu-page-label', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, t.title || '未命名分頁'),
                              h('div', { className: 'cu-page-desc', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${t.viewing ? '● 目前瀏覽中 · ' : ''}${t.domain || t.url || ''}`)
                            ),
                            t.viewing ? h('span', { className: 'cu-page-badge cu-pass' }, '瀏覽中') : null,
                            h('span', { className: 'cu-target-action-hint', 'aria-hidden': true }, '附加')
                          )
                        )
                      )
                    : h(
                        SettingRow,
                        {
                          title: q ? `找不到符合「${search.trim()}」的 Chrome 分頁` : '目前沒有可顯示的 Chrome 分頁',
                          right: q ? h('button', { type: 'button', className: 'cu-page-btn cu-sm', onClick: () => setSearch('') }, '清除搜尋') : null,
                        }
                      )
                )
              ),

            showWinsSection &&
              h(
                'section',
                null,
                h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, `Windows 桌面視窗 (${filteredWins.length})`)),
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
                              h('div', { className: 'cu-page-label', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, w.title),
                              h('div', { className: 'cu-page-desc', style: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, `${w.processName} · PID ${w.pid}${w.minimized ? ' · 已最小化' : ''}`)
                            ),
                            h('span', { className: 'cu-target-action-hint', 'aria-hidden': true }, '附加')
                          ),
                          w.hwnd > 0
                            ? h(
                                'button',
                                {
                                  type: 'button',
                                  className: 'cu-target-locate',
                                  'aria-label': `在「${w.title}」視窗閃爍光暈定位`,
                                  title: '在真實視窗上閃一下邊框定位',
                                  onClick: () => void previewGlow(w.hwnd),
                                },
                                '閃一下'
                              )
                            : null
                        )
                      )
                    : h(
                        SettingRow,
                        {
                          title: q ? `找不到符合「${search.trim()}」的桌面視窗` : '目前沒有可顯示的桌面視窗',
                          right: q ? h('button', { type: 'button', className: 'cu-page-btn cu-sm', onClick: () => setSearch('') }, '清除搜尋') : null,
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
              h('div', { className: 'cu-page-sec-head' }, h('h2', { className: 'cu-page-sec-title' }, '外掛版本與更新進度')),
              h(
                'div',
                { className: 'cu-page-card' },
                h(
                  SettingRow,
                  {
                    title: updateInfo?.hasUpdate
                      ? `發現新版本 v${updateInfo.latestVersion}（目前 v${version}）`
                      : `目前版本 v${version}${updateInfo?.currentCommit ? ` · ${updateInfo.currentCommit}` : ''}`,
                    desc: updateInfo?.error
                      ? `版本檢查提示：${updateInfo.error}`
                      : updateInfo?.dirty
                        ? '本機程式碼有未提交修改（自動更新已暫停，避免覆蓋你的編輯）。'
                        : updateInfo?.latestVersion
                          ? (updateInfo.hasUpdate ? '可點擊更新按鈕同步 GitHub 最新程式碼。' : '已與 GitHub main 分支同步。')
                          : '點擊檢查更新可查詢 GitHub 最新版本。',
                    right: h(
                      'div',
                      { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
                      h('button', {
                        type: 'button',
                        className: 'cu-page-btn cu-ghost',
                        disabled: checkingUpdate || Boolean(updateStatus?.running),
                        onClick: () => void checkUpdates(false),
                      }, checkingUpdate ? '檢查中…' : '檢查更新'),
                      (updateInfo?.hasUpdate || updateInfo?.error || (updateStatus?.running && !updateStatus?.upgradeDriver))
                        ? h('button', {
                            type: 'button',
                            className: 'cu-page-btn' + (updateInfo?.hasUpdate ? ' cu-primary' : ''),
                            disabled: Boolean(updateStatus?.running),
                            onClick: () => void runUpdate(false),
                          }, updateStatus?.running && !updateStatus?.upgradeDriver
                            ? '更新中…'
                            : updateInfo?.hasUpdate
                              ? `更新至 v${updateInfo.latestVersion}`
                              : '手動嘗試更新')
                        : null,
                      h('button', {
                        type: 'button',
                        className: 'cu-page-btn',
                        disabled: Boolean(updateStatus?.running),
                        onClick: () => void runUpdate(true),
                      }, updateStatus?.running && updateStatus?.upgradeDriver
                        ? '升級中…'
                        : updateInfo?.hasUpdate
                          ? '更新並升級驅動'
                          : '升級 cua-driver')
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
                                h('span', null, '查看詳細輸出紀錄'),
                                h('button', {
                                  type: 'button',
                                  className: 'cu-page-btn cu-sm cu-ghost',
                                  onClick: e => {
                                    e.preventDefault();
                                    void copyText(updateStatus.output, '已複製更新紀錄');
                                  },
                                }, '複製紀錄')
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
                        ? `執行環境健檢 · 發現 ${doctorSummary.fail + doctorSummary.warn} 項需要注意`
                        : `執行環境健檢 · 全部就緒 (${doctorSummary.pass}/${doctorSummary.total})`)
                    : '執行環境健檢'
                ),
                h(
                  'div',
                  { style: { display: 'flex', gap: '8px' } },
                  h('button', { type: 'button', className: 'cu-page-btn cu-sm cu-ghost', onClick: patchShortcuts }, '修補除錯埠捷徑'),
                  h('button', { type: 'button', className: 'cu-page-btn cu-sm', disabled: doctorLoading, onClick: loadDoctor }, doctorLoading ? '檢查中…' : '重新健檢')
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
                          h('span', { className: `cu-page-badge cu-${c.level}` }, c.level === 'pass' ? '通過' : c.level === 'warn' ? '注意' : '異常')
                        ),
                      })
                    )
                  : h(SettingRow, { title: '載入中…', desc: '正在檢查本機執行環境狀態' })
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
                    '復原'
                  )
                : null
            )
          : null
      )
    );
  };
}
