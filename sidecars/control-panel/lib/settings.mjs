// Computer Use 共用設定儲存模組：以原子寫入管理 plugin_data/computer-use/settings.json，供 Sidecar 與 Python 代理層即時熱載入。
// 同時提供 CDP 運作狀態檔與光暈測試預覽信號寫入輔助函式。

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';

export const DEFAULT_SETTINGS = Object.freeze({
  glowEnabled: true,
  glowColor: 'auto',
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
});

const HEX_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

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
  ];
  for (const key of boolKeys) {
    if (typeof patch[key] === 'boolean') next[key] = patch[key];
  }

  if (typeof patch.glowColor === 'string') {
    const raw = patch.glowColor.trim();
    if (raw.toLowerCase() === 'auto' || raw === '') {
      next.glowColor = 'auto';
    } else if (HEX_COLOR_RE.test(raw)) {
      next.glowColor = raw.toUpperCase();
    } else if (/^[0-9a-fA-F]{6}$/.test(raw)) {
      next.glowColor = `#${raw.toUpperCase()}`;
    }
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

export function createSettingsStore({ dataDir = getPluginDataDir() } = {}) {
  const filePath = getSettingsFilePath(dataDir);
  const listeners = new Set();

  const load = () => {
    try {
      if (existsSync(filePath)) {
        const parsed = JSON.parse(readFileSync(filePath, 'utf8'));
        return sanitizeSettingsPatch(parsed, DEFAULT_SETTINGS);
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
      return { ...current };
    },
    update(patch) {
      const next = sanitizeSettingsPatch(patch, load());
      atomicWriteJson(filePath, next);
      current = next;
      for (const listener of listeners) {
        try {
          listener({ ...current });
        } catch {
          // 忽略單一監聽者異常
        }
      }
      return { ...current };
    },
    reset() {
      const next = { ...DEFAULT_SETTINGS };
      atomicWriteJson(filePath, next);
      current = next;
      for (const listener of listeners) {
        try {
          listener({ ...current });
        } catch {}
      }
      return { ...current };
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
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
