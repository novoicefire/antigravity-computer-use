// Computer Use 共用設定儲存模組：以原子寫入管理 plugin_data/computer-use/settings.json，供 Sidecar 與 Python 代理層即時熱載入。
// 同時提供 CDP 運作狀態檔與光暈測試預覽信號寫入輔助函式。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { normalizeUiLanguage } from './i18n.mjs';

export const DEFAULT_SETTINGS = Object.freeze({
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
  forceLegacyRulesSync: false,
  autoUpdateEnabled: true,
  autoUpdateIntervalHours: 6,
  autoPatchShortcut: true,
  liveTargetsAutoRefresh: true,
  targetPreviews: false,
  favoriteTargets: [],
  targetAliases: {},
});

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

export function normalizeColor(raw, fallback = 'auto') {
  const text = String(raw ?? '').trim();
  if (text.toLowerCase() === 'auto' || text === '') return 'auto';
  if (HEX_COLOR_RE.test(text)) return text.toUpperCase();
  if (/^[0-9a-fA-F]{6}$/.test(text)) return `#${text.toUpperCase()}`;
  return fallback;
}

export function getPluginDataDir(home = homedir()) {
  return join(home, '.gemini', 'antigravity', 'plugin_data', 'computer-use');
}

export function getSettingsFilePath(dataDir = getPluginDataDir()) {
  return join(dataDir, 'settings.json');
}

export function getRuntimeStatePath(dataDir = getPluginDataDir()) {
  return join(dataDir, 'sidecar-runtime.json');
}

export function getGlowPreviewSignalPath(dataDir = getPluginDataDir()) {
  return join(dataDir, 'glow-preview-trigger.json');
}

export function getAntigravityDevToolsPortFile({ env = process.env, home = homedir() } = {}) {
  if (env.ANTIGRAVITY_CDP_PORT_FILE) return env.ANTIGRAVITY_CDP_PORT_FILE;
  if (env.ANTIGRAVITY_USER_DATA_DIR) return join(env.ANTIGRAVITY_USER_DATA_DIR, 'DevToolsActivePort');
  const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
  return join(appData, 'Antigravity', 'DevToolsActivePort');
}

export function atomicWriteJson(filePath, data) {
  const dir = dirname(filePath);
  mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${randomUUID().slice(0, 8)}.tmp`;
  writeFileSync(tmpPath, JSON.stringify(data, null, 2) + '\n', 'utf8');
  renameSync(tmpPath, filePath);
}

export function sanitizeSettingsPatch(patch, base = DEFAULT_SETTINGS) {
  const next = { ...DEFAULT_SETTINGS, ...(base && typeof base === 'object' ? base : {}) };
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) return next;

  const validKey = key => typeof key === 'string' && /^(site|app):[0-9a-f]{32}$/.test(key);
  if (Array.isArray(patch.favoriteTargets)) {
    next.favoriteTargets = [...new Set(patch.favoriteTargets.filter(validKey))];
  }
  if (patch.targetAliases && typeof patch.targetAliases === 'object' && !Array.isArray(patch.targetAliases)) {
    next.targetAliases = {};
    const used = new Set();
    for (const [key, value] of Object.entries(patch.targetAliases)) {
      if (!validKey(key) || typeof value !== 'string') continue;
      const alias = value.normalize('NFKC').trim();
      if (!alias || alias.length > 40 || /(?:^|\s)(active|recent|★)(?:$|\s)/i.test(alias) || /[\x00-\x1f:]/.test(alias) || used.has(alias.toLowerCase())) continue;
      next.targetAliases[key] = alias;
      used.add(alias.toLowerCase());
    }
  }

  const boolKeys = [
    'glowEnabled',
    'excludeFromCapture',
    'mentionMenuEnabled',
    'mentionShowDesktopWindows',
    'sidebarEntryEnabled',
    'legacyRulesFallback',
    'forceLegacyRulesSync',
    'autoUpdateEnabled',
    'autoPatchShortcut',
    'liveTargetsAutoRefresh',
    'targetPreviews',
  ];
  for (const key of boolKeys) {
    if (typeof patch[key] === 'boolean') next[key] = patch[key];
  }

  if (typeof patch.uiLanguage === 'string') {
    next.uiLanguage = normalizeUiLanguage(patch.uiLanguage, next.uiLanguage);
  }
  if (typeof patch.glowColor === 'string') {
    next.glowColor = normalizeColor(patch.glowColor, next.glowColor);
  }
  if (typeof patch.cursorColor === 'string') {
    next.cursorColor = normalizeColor(patch.cursorColor, next.cursorColor);
  }

  if (patch.glowHoldSec !== undefined) {
    const val = Number(patch.glowHoldSec);
    if (Number.isFinite(val)) {
      next.glowHoldSec = Math.round(Math.min(15, Math.max(0.5, val)) * 10) / 10;
    }
  }

  if (patch.autoUpdateIntervalHours !== undefined) {
    const val = Number(patch.autoUpdateIntervalHours);
    if (Number.isFinite(val)) {
      next.autoUpdateIntervalHours = Math.round(Math.min(168, Math.max(0, val)) * 10) / 10;
    }
  }

  return next;
}

export function createSettingsStore({ dataDir = getPluginDataDir(), env = process.env } = {}) {
  const filePath = getSettingsFilePath(dataDir);
  const listeners = new Set();

  function effective(saved) {
    const values = { ...saved };
    if (/^(false|off|no|0)$/i.test(env.CUA_AUTO_UPDATE || '')) values.autoUpdateEnabled = false;
    if (/^(true|on|yes|1)$/i.test(env.CUA_EXCLUDE_FROM_CAPTURE || '')) values.excludeFromCapture = true;
    if (!saved.explicitInterval && saved.autoUpdateIntervalHours === 6 && env.CUA_AUTO_UPDATE_INTERVAL_HOURS)
      values.autoUpdateIntervalHours = sanitizeSettingsPatch({autoUpdateIntervalHours:env.CUA_AUTO_UPDATE_INTERVAL_HOURS}).autoUpdateIntervalHours;
    if (!saved.explicitHold && saved.glowHoldSec === 3.5 && env.CUA_GLOW_HOLD_SEC)
      values.glowHoldSec = sanitizeSettingsPatch({glowHoldSec:env.CUA_GLOW_HOLD_SEC}).glowHoldSec;
    delete values.explicitInterval;
    delete values.explicitHold;
    return values;
  }
  const load = () => {
    try {
      if (existsSync(filePath)) {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
        const saved = sanitizeSettingsPatch(parsed, DEFAULT_SETTINGS);
        if (parsed.explicitInterval === true) saved.explicitInterval = true;
        if (parsed.explicitHold === true) saved.explicitHold = true;
        return saved;
      }
    } catch {
      // 檔案損毀時回退預設設定
    }
    return { ...DEFAULT_SETTINGS };
  };

  let current = load();
  if (!existsSync(filePath)) {
    try {
      atomicWriteJson(filePath, current);
    } catch {
      // 忽略唯讀目錄錯誤
    }
  }

  return {
    filePath,
    dataDir,
    get() {
      current = load();
      return effective(current);
    },
    update(patch) {
      const next = sanitizeSettingsPatch(patch, load());
      if (Number.isFinite(patch?.autoUpdateIntervalHours)) next.explicitInterval = true;
      if (Number.isFinite(patch?.glowHoldSec)) next.explicitHold = true;
      atomicWriteJson(filePath, next);
      current = next;
      for (const listener of listeners) {
        try {
          listener(effective(current));
        } catch {
          // 忽略單一監聽者異常
        }
      }
      return effective(current);
    },
    reset() {
      const next = { ...DEFAULT_SETTINGS };
      atomicWriteJson(filePath, next);
      current = next;
      for (const listener of listeners) {
        try {
          listener(effective(current));
        } catch {}
      }
      return effective(current);
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function writeAccentColor(color, { dataDir = getPluginDataDir() } = {}) {
  const hex = normalizeColor(color, '');
  if (!HEX_COLOR_RE.test(hex)) return null;
  const payload = { color: hex, updatedAt: Date.now() };
  try {
    atomicWriteJson(join(dataDir, 'accent.json'), payload);
  } catch {
    return null;
  }
  return payload;
}

export function writeAllowClickActive(active, { dataDir = getPluginDataDir() } = {}) {
  const payload = { active: Boolean(active), updatedAt: Date.now() };
  try {
    atomicWriteJson(join(dataDir, 'allow-click.json'), payload);
  } catch {
    // 熱更新可以略過這份狀態
  }
  return payload;
}

export function writeRuntimeState(state, { dataDir = getPluginDataDir() } = {}) {
  const payload = {
    pid: process.pid,
    updatedAt: Date.now(),
    ...state,
  };
  try {
    atomicWriteJson(getRuntimeStatePath(dataDir), payload);
  } catch {
    // 忽略寫入失敗
  }
  return payload;
}

export function triggerGlowPreview({ color = 'auto', holdSec = 2.5, hwnd = 0, dataDir = getPluginDataDir() } = {}) {
  const payload = {
    nonce: randomUUID(),
    requestedAt: Date.now(),
    color,
    holdSec: Math.min(8, Math.max(0.8, Number(holdSec) || 2.5)),
    hwnd: Number.isInteger(hwnd) && hwnd > 0 ? hwnd : 0,
  };
  atomicWriteJson(getGlowPreviewSignalPath(dataDir), payload);
  return payload;
}
