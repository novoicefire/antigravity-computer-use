// Computer Use 中央主畫面原生設定與控制台頁面元件 (/computer-use)：
// 直接使用頁面既有 React 與原生主題變數渲染寬版設定頁，透過 __computerUseHost RPC 即時熱載入設定、健檢與目標清單。

function createComputerUsePage({ React: R, renderIcon, renderTargetIcon, hostCall, getInitialSettings, onAttachTarget }) {
  if (!R) return null;
  const h = R.createElement;

  const SWATCHES = [
    { color: 'auto', label: 'Auto (跟隨游標)' },
    { color: '#4CCCE0', label: '青藍' },
    { color: '#5EC0E8', label: '天藍' },
    { color: '#34D399', label: '翠綠' },
    { color: '#A78BFA', label: '薰衣草' },
    { color: '#F59E0B', label: '琥珀' },
  ];

  function Toggle({ checked, onChange }) {
    return h(
      'button',
      {
        type: 'button',
        role: 'switch',
        'aria-checked': Boolean(checked),
        onClick: () => onChange(!checked),
        className: 'cu-page-switch' + (checked ? ' cu-on' : ''),
      },
      h('span', { className: 'cu-page-knob' })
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
    const [tab, setTab] = R.useState('settings');
    const [version, setVersion] = R.useState('2.0.1');
    const [cdpConnected, setCdpConnected] = R.useState(false);
    const [settings, setSettings] = R.useState(() => getInitialSettings());
    const [doctor, setDoctor] = R.useState(null);
    const [doctorLoading, setDoctorLoading] = R.useState(false);
    const [updateLog, setUpdateLog] = R.useState('');
    const [updating, setUpdating] = R.useState(false);
    const [targets, setTargets] = R.useState(null);
    const [chromeConnecting, setChromeConnecting] = R.useState(false);
    const [search, setSearch] = R.useState('');
    const [toast, setToast] = R.useState('');

    const flashToast = R.useCallback(msg => {
      setToast(msg);
    }, []);

    R.useEffect(() => {
      if (!toast) return undefined;
      const t = setTimeout(() => setToast(''), 2200);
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

    R.useEffect(() => {
      void loadState();
    }, [loadState]);

    R.useEffect(() => {
      if (tab === 'doctor') void loadDoctor();
      if (tab === 'targets') void loadTargets();
    }, [tab, loadDoctor, loadTargets]);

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
      try {
        const next = await hostCall('settings.reset');
        if (next) setSettings(next);
        flashToast('已還原全部預設設定');
      } catch {}
    };

    const previewGlow = async () => {
      try {
        await hostCall('glow.preview', {
          color: settings.glowColor,
          holdSec: Math.min(3, Number(settings.glowHoldSec) || 2.5),
        });
        flashToast('已送出視窗光暈閃爍預覽信號');
      } catch {
        flashToast('預覽觸發失敗');
      }
    };

    const patchShortcuts = async () => {
      try {
        const res = await hostCall('launcher.patch');
        const patched = res?.patched?.length || 0;
        const already = res?.alreadyPatched?.length || 0;
        flashToast(patched > 0 ? `已修補 ${patched} 個捷徑` : `已有 ${already} 個捷徑含除錯埠參數`);
        void loadDoctor();
      } catch {
        flashToast('修補捷徑失敗');
      }
    };

    const runUpdate = async upgradeDriver => {
      setUpdating(true);
      setUpdateLog(upgradeDriver ? '正在更新外掛並升級 cua-driver…' : '正在從 GitHub 檢查並拉取最新更新…');
      try {
        const res = await hostCall('update.run', { upgradeDriver });
        setUpdateLog(res?.output || (res?.ok ? '更新完成' : '更新失敗'));
        flashToast(res?.ok ? '更新檢查完成，詳情請見下方紀錄' : '更新發生錯誤');
      } catch (err) {
        setUpdateLog(err?.message || String(err));
      } finally {
        setUpdating(false);
      }
    };

    const attachTarget = async target => {
      if (onAttachTarget?.(target)?.ok) {
        flashToast(`已附加「${target.title}」至對話輸入框`);
        return;
      }
      try {
        if (target.fallbackText && navigator.clipboard?.writeText) {
          await navigator.clipboard.writeText(target.fallbackText);
          flashToast('已複製目標參照，可貼到對話輸入框');
          return;
        }
      } catch {}
      flashToast('未能複製參照。請回到對話，使用 @cu: 選取目標。');
    };

    const connectChrome = async () => {
      setChromeConnecting(true);
      try {
        await hostCall('targets.connectChrome');
        await loadTargets();
      } catch {
        flashToast('Chrome 連線未完成。若還看得到「允許遠端偵錯嗎？」，再按一次「允許」。');
      } finally {
        setChromeConnecting(false);
      }
    };

    const chromeState = targets?.chromeState;
    const canConnectChrome = chromeState === 'approval-required';
    const chromeHint = chromeConnecting ? '正在用電腦操作點擊 Chrome 的「允許」。若畫面還在，再手動按一次即可。'
      : canConnectChrome ? 'Chrome 已啟用遠端偵錯。按「連線 Chrome」後，會自動點擊「允許」。'
      : chromeState === 'not-enabled' ? '請確認 Chrome 已開啟，並在 chrome://inspect/#remote-debugging 啟用遠端偵錯。'
      : chromeState === 'unavailable' ? '暫時無法讀取 Chrome 分頁。請確認 Chrome 仍在執行，再按重新整理。'
      : '';

    const q = search.trim().toLowerCase();
    const filteredTabs = (targets?.tabs || []).filter(t => !q || `${t.title || ''} ${t.domain || ''} ${t.url || ''}`.toLowerCase().includes(q));
    const filteredWins = (targets?.windows || []).filter(w => !q || `${w.title || ''} ${w.processName || ''}`.toLowerCase().includes(q));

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
            h('span', { className: 'cu-page-ver' }, `v${version}`),
            cdpConnected ? h('span', { className: 'cu-page-status-pill' }, '● Antigravity CDP 已連線') : null
          ),
          h(
            'div',
            { className: 'cu-page-tabs', role: 'tablist' },
            [
              ['settings', '設定'],
              ['doctor', '環境健檢'],
              ['targets', '即時目標'],
            ].map(([id, label]) =>
              h(
                'button',
                {
                  key: id,
                  type: 'button',
                  className: 'cu-page-tab' + (tab === id ? ' cu-active' : ''),
                  onClick: () => setTab(id),
                },
                label
              )
            )
          )
        ),

        // Settings Tab
        tab === 'settings' &&
          h(
            'div',
            { className: 'cu-page-sections' },
            h(
              'section',
              null,
              h('h2', { className: 'cu-page-sec-title' }, '螢光邊框與虛擬游標（即時熱載入）'),
              h(
                'div',
                { className: 'cu-page-card' },
                h(SettingRow, {
                  title: '顯示視窗圓角螢光外框',
                  desc: '背景操作目標視窗或 Chrome 分頁時，於該視窗 Z-Order 圖層顯示同色霓虹光暈',
                  right: h(Toggle, {
                    checked: settings.glowEnabled,
                    onChange: v => void updateSetting({ glowEnabled: v }),
                  }),
                }),
                h(
                  SettingRow,
                  {
                    title: '邊框色碼',
                    desc: '預設 Auto 會自動同步 cua-driver 虛擬游標顏色（#4CCCE0）',
                  },
                  h(
                    'div',
                    { className: 'cu-page-swatches' },
                    SWATCHES.map(sw => {
                      const selected = String(settings.glowColor || 'auto').toLowerCase() === sw.color.toLowerCase();
                      return h(
                        'button',
                        {
                          key: sw.color,
                          type: 'button',
                          className: 'cu-page-swatch' + (selected ? ' cu-selected' : ''),
                          onClick: () => void updateSetting({ glowColor: sw.color }, `邊框色碼已切換為 ${sw.color}`),
                        },
                        sw.color !== 'auto'
                          ? h('span', { className: 'cu-page-swatch-dot', style: { background: sw.color } })
                          : null,
                        sw.label
                      );
                    }),
                    h('input', {
                      type: 'color',
                      className: 'cu-page-color-input',
                      value: /^#[0-9a-fA-F]{6}$/.test(String(settings.glowColor || '')) ? settings.glowColor : '#4CCCE0',
                      title: '自訂色碼',
                      onChange: e => void updateSetting({ glowColor: e.target.value }, `邊框色碼已更新為 ${e.target.value.toUpperCase()}`),
                    })
                  )
                ),
                h(
                  SettingRow,
                  {
                    title: '光暈停留秒數',
                    desc: '桌面視窗的光暈停留時間。Chrome 分頁至少停留 9 秒。',
                    right: h('span', { className: 'cu-page-mono' }, `${settings.glowHoldSec ?? 3.5} 秒`),
                  },
                  h('input', {
                    type: 'range',
                    min: 0.5,
                    max: 12,
                    step: 0.5,
                    value: settings.glowHoldSec ?? 3.5,
                    className: 'cu-page-range',
                    onChange: e => setSettings(prev => ({ ...prev, glowHoldSec: Number(e.target.value) })),
                    onMouseUp: e => void updateSetting({ glowHoldSec: Number(e.target.value) }),
                    onKeyUp: e => void updateSetting({ glowHoldSec: Number(e.target.value) }),
                  })
                ),
                h(SettingRow, {
                  title: '截圖與錄影時隱藏光暈',
                  desc: '啟用 Windows WDA_EXCLUDEFROMCAPTURE，避免螢幕擷取拍到外框疊層',
                  right: h(Toggle, {
                    checked: settings.excludeFromCapture,
                    onChange: v => void updateSetting({ excludeFromCapture: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '即時測試光暈預覽',
                  desc: '於前景視窗短暫閃爍預覽目前設定的邊框顏色',
                  right: h('button', { type: 'button', className: 'cu-page-btn', onClick: previewGlow }, '測試預覽'),
                })
              )
            ),

            h(
              'section',
              null,
              h('h2', { className: 'cu-page-sec-title' }, '原生 @ 選單與介面整合'),
              h(
                'div',
                { className: 'cu-page-card' },
                h(SettingRow, {
                  title: '於聊天框 @ 選單顯示「Computer Use」分類',
                  desc: '輸入 @ 時在頂部顯示原生分類選項，展開選取 Chrome 分頁與桌面視窗（零 rules/ 汙染）',
                  right: h(Toggle, {
                    checked: settings.mentionMenuEnabled,
                    onChange: v => void updateSetting({ mentionMenuEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '@ 選單包含 Windows 桌面視窗',
                  desc: '除開啟中的 Chrome 分頁外，亦列出 LINE、檔案總管、記事本等可見桌面視窗',
                  right: h(Toggle, {
                    checked: settings.mentionShowDesktopWindows,
                    onChange: v => void updateSetting({ mentionShowDesktopWindows: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '左側導覽欄顯示「Computer Use」入口',
                  desc: '關閉後仍可從右側面板「+ -> Computer Use」開啟控制台',
                  right: h(Toggle, {
                    checked: settings.sidebarEntryEnabled,
                    onChange: v => void updateSetting({ sidebarEntryEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '無 CDP 時自動降級同步 rules/chrome-tab-*.md',
                  desc: '當未開啟除錯埠時自動回退舊版規則檔同步，確保基礎功能不中斷',
                  right: h(Toggle, {
                    checked: settings.legacyRulesFallback,
                    onChange: v => void updateSetting({ legacyRulesFallback: v }),
                  }),
                })
              )
            ),

            h(
              'section',
              null,
              h('h2', { className: 'cu-page-sec-title' }, '自動更新與啟動捷徑'),
              h(
                'div',
                { className: 'cu-page-card' },
                h(SettingRow, {
                  title: '啟動時自動修補 Antigravity 除錯埠捷徑',
                  desc: '自動確保 Windows 捷徑包含 --remote-debugging-port=0',
                  right: h(Toggle, {
                    checked: settings.autoPatchShortcut,
                    onChange: v => void updateSetting({ autoPatchShortcut: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '背景無感自動更新',
                  desc: '僅於 main 分支且本機無未提交修改時執行 git pull --ff-only',
                  right: h(Toggle, {
                    checked: settings.autoUpdateEnabled,
                    onChange: v => void updateSetting({ autoUpdateEnabled: v }),
                  }),
                }),
                h(SettingRow, {
                  title: '更新檢查最短間隔（小時）',
                  desc: '設為 0 會取消兩次更新檢查間的時間限制。',
                  right: h('input', {
                    type: 'number',
                    min: 0,
                    max: 168,
                    step: 1,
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
              h('button', { type: 'button', className: 'cu-page-btn', onClick: resetAll }, '還原預設值')
            )
          ),

        // Doctor Tab
        tab === 'doctor' &&
          h(
            'div',
            { className: 'cu-page-sections' },
            h(
              'div',
              { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } },
              h(
                'button',
                { type: 'button', className: 'cu-page-btn cu-primary', disabled: doctorLoading, onClick: loadDoctor },
                doctorLoading ? '正在檢查…' : '重新執行環境健檢'
              ),
              h('button', { type: 'button', className: 'cu-page-btn', onClick: patchShortcuts }, '一鍵修補除錯埠捷徑')
            ),
            h(
              'div',
              { className: 'cu-page-card' },
              doctor?.checks?.length
                ? doctor.checks.map(c =>
                    h(SettingRow, {
                      key: c.id,
                      title: c.label,
                      desc: c.detail,
                      right: h('span', { className: `cu-page-badge cu-${c.level}` }, String(c.level || '').toUpperCase()),
                    })
                  )
                : h(SettingRow, { title: '載入中…', desc: '正在檢查本機執行環境狀態' })
            ),
            h(
              'section',
              null,
              h('h2', { className: 'cu-page-sec-title' }, '外掛與底層驅動更新'),
              h(
                'div',
                { className: 'cu-page-card' },
                h(
                  SettingRow,
                  {
                    title: '同步 GitHub 最新版本或升級 cua-driver',
                    desc: '可直接於此一鍵拉取最新外掛程式碼或更新官方 cua-driver 執行檔',
                    right: h(
                      'div',
                      { style: { display: 'flex', gap: '8px' } },
                      h('button', { type: 'button', className: 'cu-page-btn', disabled: updating, onClick: () => void runUpdate(false) }, '立即更新外掛'),
                      h('button', { type: 'button', className: 'cu-page-btn', disabled: updating, onClick: () => void runUpdate(true) }, '更新並升級 cua-driver')
                    ),
                  },
                  updateLog ? h('pre', { className: 'cu-page-log' }, updateLog) : null
                )
              )
            )
          ),

        // Live Targets Tab
        tab === 'targets' &&
          h(
            'div',
            { className: 'cu-page-sections' },
            h(
              'div',
              { style: { display: 'flex', gap: '8px' } },
              h('input', {
                type: 'text',
                placeholder: '搜尋 Chrome 分頁或 Windows 桌面視窗…',
                value: search,
                onChange: e => setSearch(e.target.value),
                className: 'cu-page-search',
              }),
              h('button', { type: 'button', className: 'cu-page-btn', onClick: loadTargets }, '重新整理')
            ),
            h(
              'section',
              null,
              h('h2', { className: 'cu-page-sec-title' }, `Chrome 分頁 (${filteredTabs.length})`),
              chromeHint ? h('div', { className: 'cu-page-card' }, h(SettingRow, {
                title: chromeConnecting ? '正在點擊「允許」' : 'Chrome 連線',
                desc: h('span', { role: 'status' }, chromeHint),
                right: canConnectChrome ? h('button', {
                  type: 'button',
                  className: 'cu-page-btn',
                  disabled: chromeConnecting,
                  onClick: connectChrome,
                }, '連線 Chrome') : null,
              })) : null,
              (filteredTabs.length || !chromeHint) ? h(
                'div',
                { className: 'cu-page-card' },
                filteredTabs.length
                  ? filteredTabs.map(t =>
                      h(SettingRow, {
                        key: t.id,
                        title: `${t.viewing ? '● ' : ''}${t.title || '未命名分頁'}`,
                        icon: renderTargetIcon(t.faviconUrl),
                        desc: `${t.viewing ? '目前瀏覽中 · ' : ''}${t.domain || t.url || ''}`,
                        right: h(
                          'button',
                          {
                            type: 'button',
                            className: 'cu-page-btn',
                            onClick: () => void attachTarget(t),
                          },
                          '附加或複製參照'
                        ),
                      })
                    )
                  : h(SettingRow, { title: targets ? '無符合的 Chrome 分頁' : '正在讀取分頁…' })
              ) : null
            ),
            h(
              'section',
              null,
              h('h2', { className: 'cu-page-sec-title' }, `Windows 桌面視窗 (${filteredWins.length})`),
              h(
                'div',
                { className: 'cu-page-card' },
                filteredWins.length
                  ? filteredWins.map(w =>
                      h(SettingRow, {
                        key: w.id,
                        title: w.title,
                        icon: renderTargetIcon(w.iconUrl, 'window'),
                        desc: `${w.processName} · PID ${w.pid}${w.minimized ? ' · 已最小化' : ''}`,
                        right: h(
                          'button',
                          {
                            type: 'button',
                            className: 'cu-page-btn',
                            onClick: () => void attachTarget(w),
                          },
                          '附加或複製參照'
                        ),
                      })
                    )
                  : h(SettingRow, { title: '無符合的桌面視窗' })
              )
            )
          )
      ),
      toast ? h('div', { className: 'cu-page-toast' }, toast) : null
    );
  };
}
