// 在 Computer Use 自己正在等待 Chrome 遠端偵錯授權時，用 cua-driver 背景點擊
// 「允許遠端偵錯嗎？」對話框的「允許」。只認瀏覽器介面裡的那個按鈕，不點網頁內容，
// 也不點拒絕或「前往設定關閉」。連線結束或失敗就停止，不會一直監視。

import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join, resolve } from 'node:path';
import { findCuaDriverBinary } from './doctor.mjs';
import { writeAllowClickActive } from './settings.mjs';
import {
  ALLOW_LABELS,
  REFUSE_LABELS,
  TITLE_PHRASES,
  TREE_QUERY,
  isAllowButtonLabel,
  isRemoteDebuggingTitle,
} from './chrome-allow-strings.mjs';

export { isAllowButtonLabel, isRemoteDebuggingTitle, TREE_QUERY };
export const SESSION = 'agy-chrome-allow';
const PIN_SCRIPT = join(dirname(fileURLToPath(import.meta.url)), 'pin_allow_cursor.py');

export function selectCursorOverlaysInsideDialog(overlays, dialog) {
  const left = Number(dialog?.x);
  const top = Number(dialog?.y);
  const width = Number(dialog?.width);
  const height = Number(dialog?.height);
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return [];
  const right = left + width;
  const bottom = top + height;
  const selected = [];
  for (const overlay of overlays || []) {
    const x = Number(overlay?.x);
    const y = Number(overlay?.y);
    const w = Number(overlay?.width);
    const h = Number(overlay?.height);
    if (![x, y, w, h].every(Number.isFinite) || w < 0 || h < 0) continue;
    const cx = x + w / 2;
    const cy = y + h / 2;
    if (cx >= left && cx < right && cy >= top && cy < bottom) selected.push(overlay.hwnd);
  }
  return selected;
}

export function selectAllowCursorOverlays(overlays, dialog, { foregroundZ } = {}) {
  const left = Number(dialog?.x);
  const top = Number(dialog?.y);
  const width = Number(dialog?.width);
  const height = Number(dialog?.height);
  if (![left, top, width, height].every(Number.isFinite) || width <= 0 || height <= 0) return [];
  const right = left + width;
  const bottom = top + height;
  const dialogCenterX = left + width / 2;
  const dialogCenterY = top + height / 2;
  const selected = [];
  for (const overlay of overlays || []) {
    const x = Number(overlay?.x);
    const y = Number(overlay?.y);
    const w = Number(overlay?.width);
    const h = Number(overlay?.height);
    if (![x, y, w, h].every(Number.isFinite) || w < 0 || h < 0) continue;
    const cursorInside = (x + w / 2) >= left && (x + w / 2) < right && (y + h / 2) >= top && (y + h / 2) < bottom;
    const coversDialog = dialogCenterX >= x && dialogCenterX < x + w && dialogCenterY >= y && dialogCenterY < y + h;
    if (!cursorInside && !coversDialog) continue;
    const aboveForeground = overlay?.topmost === true
      || (Number.isFinite(foregroundZ) && Number.isFinite(overlay?.z) && overlay.z < foregroundZ);
    if (!aboveForeground) continue;
    selected.push(overlay.hwnd);
  }
  return selected;
}

export function startAllowCursorPin({ spawnImpl = spawn, scriptPath = PIN_SCRIPT } = {}) {
  let child = null;
  let failed = false;
  let stopped = false;
  let readyPromise = null;
  const ensure = () => {
    if (readyPromise || stopped) return readyPromise || Promise.resolve();
    if (failed) return Promise.resolve();
    readyPromise = new Promise(resolveReady => {
      let settled = false;
      const finish = () => {
        if (settled) return;
        settled = true;
        resolveReady();
      };
      const timer = setTimeout(finish, 1500);
      timer.unref?.();
      try {
        child = spawnImpl('py', ['-3', scriptPath], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'ignore'],
        });
      } catch {
        failed = true;
        child = null;
        clearTimeout(timer);
        finish();
        return;
      }
      child.stdout?.on('data', chunk => {
        if (String(chunk).includes('ready')) {
          clearTimeout(timer);
          finish();
        }
      });
      child.on('error', () => {
        failed = true;
        child = null;
        clearTimeout(timer);
        finish();
      });
      child.on('exit', () => {
        child = null;
      });
    });
    return readyPromise;
  };
  const finishPin = (command, killDelayMs) => {
    stopped = true;
    const proc = child;
    child = null;
    if (!proc) return;
    try {
      proc.stdin?.write(`${command}\n`);
      proc.stdin?.end();
    } catch {}
    const killTimer = setTimeout(() => {
      try { proc.kill(); } catch {}
    }, killDelayMs);
    killTimer.unref?.();
  };
  return {
    ready() {
      return ensure();
    },
    watch(hwnd) {
      const id = Number(hwnd);
      if (!Number.isInteger(id) || id <= 0 || stopped) return;
      ensure();
      try { child?.stdin?.write(`${id}\n`); } catch {}
    },
    settle() {
      finishPin('settle', 4600);
    },
    stop() {
      finishPin('stop', 400);
    },
  };
}

export function isChromeApprovalWindow(win) {
  const app = String(win?.app_name || '').toLowerCase();
  const title = String(win?.title || '');
  if (app.includes('msedge') || /(^|[^a-z])edge([^a-z]|$)/.test(app)) return false;
  const chrome = app.includes('chrome') || /google chrome/i.test(title);
  if (!chrome || win?.minimized) return false;
  if (isRemoteDebuggingTitle(title)) return true;
  return /google chrome/i.test(title);
}

function asNode(node, source) {
  return {
    label: String(node?.label || node?.name || ''),
    role: String(node?.role || ''),
    inWeb: node?.in_web_content === true,
    parent: Number.isInteger(node?.parent_index) ? node.parent_index : null,
    index: Number.isInteger(node?.element_index) ? node.element_index : null,
    token: typeof node?.element_token === 'string' ? node.element_token : '',
    enabled: node?.enabled !== false,
    source,
  };
}

function ancestorLabels(node, byIndex) {
  const labels = [];
  let parent = node.parent;
  const seen = new Set();
  while (parent != null && !seen.has(parent)) {
    seen.add(parent);
    const next = byIndex.get(parent);
    if (!next) break;
    labels.push(next.label);
    parent = next.parent;
  }
  return labels;
}

export function findRemoteDebuggingAllowButton({ windowTitle, elements, observations } = {}) {
  const nodes = [
    ...(Array.isArray(elements) ? elements.map(node => asNode(node, 'element')) : []),
    ...(Array.isArray(observations) ? observations.map(node => asNode(node, 'observation')) : []),
  ];
  const byIndex = new Map();
  for (const node of nodes) {
    if (node.index != null && !byIndex.has(node.index)) byIndex.set(node.index, node);
  }

  const dialogWindow = isRemoteDebuggingTitle(windowTitle);
  const titled = nodes.some(node => !node.inWeb && isRemoteDebuggingTitle(node.label));
  if (!dialogWindow && !titled) return null;

  const buttons = nodes.filter(node =>
    node.source === 'element'
    && node.token
    && node.enabled
    && !node.inWeb
    && node.role.toLowerCase() === 'button'
    && isAllowButtonLabel(node.label));

  const rooted = buttons.filter(button =>
    dialogWindow || ancestorLabels(button, byIndex).some(isRemoteDebuggingTitle));
  if (rooted.length === 1) return { elementToken: rooted[0].token };
  if (rooted.length > 1) return null;
  if (buttons.length === 1) return { elementToken: buttons[0].token };
  return null;
}

function parseToolResult(stdout) {
  const text = String(stdout || '').trim();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(text.slice(start, end + 1));
      } catch {}
    }
  }
  return {};
}

const UIA_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
$titles = @($env:CUA_ALLOW_TITLES -split [char]10 | Where-Object { $_ })
$buttons = @($env:CUA_ALLOW_BUTTONS -split [char]10 | Where-Object { $_ })
$refuse = @($env:CUA_ALLOW_REFUSE -split [char]10 | Where-Object { $_ })
function Test-Title([string]$name) {
  if (-not $name) { return $false }
  foreach ($t in $titles) {
    if ($name.IndexOf($t, [StringComparison]::OrdinalIgnoreCase) -ge 0) { return $true }
  }
  return $false
}
function Test-Allow([string]$name) {
  $n = ([string]$name -replace '\\s', '').ToLower()
  foreach ($b in $refuse) { if ($n -eq (($b -replace '\\s', '').ToLower())) { return $false } }
  foreach ($b in $buttons) { if ($n -eq (($b -replace '\\s', '').ToLower())) { return $true } }
  return $false
}
function Invoke-Allow($el) {
  try {
    $pattern = $el.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern)
    $pattern.Invoke()
    return $true
  } catch { return $false }
}
$chrome = @{}
Get-Process -Name chrome -ErrorAction SilentlyContinue | ForEach-Object { $chrome[[int]$_.Id] = $true }
if ($chrome.Count -eq 0) { Write-Output 'miss'; exit 0 }
$root = [System.Windows.Automation.AutomationElement]::RootElement
$windows = @($root.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition))
$targets = @()
foreach ($win in $windows) {
  try { $cur = $win.Current } catch { continue }
  if (-not $chrome.ContainsKey([int]$cur.ProcessId)) { continue }
  $type = [string]$cur.ControlType.ProgrammaticName
  if ($type -ne 'ControlType.Window' -and $type -ne 'ControlType.Pane') { continue }
  $targets += $win
}
$dialogFirst = @($targets | Where-Object { Test-Title $_.Current.Name })
$rest = @($targets | Where-Object { -not (Test-Title $_.Current.Name) })
foreach ($win in @($dialogFirst + $rest)) {
  $queue = New-Object System.Collections.Generic.Queue[object]
  $queue.Enqueue(@{ El = $win; Depth = 0; Parent = -1 })
  $nodes = @{}
  $titleIds = New-Object System.Collections.Generic.List[int]
  $buttonIds = New-Object System.Collections.Generic.List[int]
  $nextId = 0
  $windowIsDialog = $false
  try { $windowIsDialog = Test-Title $win.Current.Name } catch {}
  while ($queue.Count -gt 0 -and $nextId -lt 800) {
    $item = $queue.Dequeue()
    if ($item.Depth -gt 18) { continue }
    $el = $item.El
    try { $cur = $el.Current } catch { continue }
    $type = [string]$cur.ControlType.ProgrammaticName
    if ($type -eq 'ControlType.Document') { continue }
    $id = $nextId
    $nextId++
    $nodes[$id] = @{ Name = [string]$cur.Name; Parent = [int]$item.Parent; El = $el }
    if (Test-Title $cur.Name) { $titleIds.Add($id) }
    if ($type -eq 'ControlType.Button' -and $cur.IsEnabled -and (Test-Allow $cur.Name)) { $buttonIds.Add($id) }
    $children = $el.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition)
    foreach ($child in $children) {
      $queue.Enqueue(@{ El = $child; Depth = ($item.Depth + 1); Parent = $id })
    }
  }
  $chosen = $null
  foreach ($bid in $buttonIds) {
    $parent = [int]$nodes[$bid].Parent
    $seen = @{}
    $rooted = $windowIsDialog
    while ($parent -ge 0 -and -not $seen.ContainsKey($parent)) {
      $seen[$parent] = $true
      if (Test-Title $nodes[$parent].Name) { $rooted = $true; break }
      $parent = [int]$nodes[$parent].Parent
    }
    if ($rooted) { if ($chosen) { $chosen = 'ambiguous'; break }; $chosen = $nodes[$bid].El }
  }
  if ($chosen -eq 'ambiguous') { continue }
  if (-not $chosen -and $buttonIds.Count -eq 1 -and ($windowIsDialog -or $titleIds.Count -gt 0)) {
    $chosen = $nodes[$buttonIds[0]].El
  }
  if ($chosen -and (Invoke-Allow $chosen)) { Write-Output 'clicked'; exit 0 }
}
Write-Output 'miss'
`;

export function createUiaAllowClicker({ spawnImpl = spawn, timeoutMs = 12000 } = {}) {
  return function clickAllow() {
    return new Promise((resolvePromise, reject) => {
      let child;
      try {
        child = spawnImpl('powershell.exe', ['-NoProfile', '-Sta', '-NonInteractive', '-Command', '-'], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
          env: {
            ...process.env,
            CUA_ALLOW_TITLES: TITLE_PHRASES.join('\n'),
            CUA_ALLOW_BUTTONS: ALLOW_LABELS.join('\n'),
            CUA_ALLOW_REFUSE: REFUSE_LABELS.join('\n'),
          },
        });
      } catch (err) {
        reject(err);
        return;
      }
      const out = [];
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error('UIA allow click timed out'));
      }, timeoutMs);
      child.stdout?.on('data', chunk => out.push(chunk));
      child.on('error', err => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', code => {
        clearTimeout(timer);
        const text = Buffer.concat(out).toString('utf8');
        if (code !== 0) {
          reject(new Error(text.trim() || 'UIA allow click failed'));
          return;
        }
        resolvePromise(text.includes('clicked') ? 'clicked' : 'miss');
      });
      child.stdin?.write(UIA_SCRIPT);
      child.stdin?.end();
    });
  };
}

export function createCuaDriverCaller({ binary, spawnImpl = spawn, timeoutMs = 20000 } = {}) {
  return function callTool(tool, args) {
    const payload = JSON.stringify(args ?? {});
    return new Promise((resolvePromise, reject) => {
      let child;
      try {
        child = spawnImpl(binary, ['call', tool], {
          windowsHide: true,
          stdio: ['pipe', 'pipe', 'pipe'],
        });
      } catch (err) {
        reject(err);
        return;
      }
      const out = [];
      const timer = setTimeout(() => {
        child.kill();
        reject(new Error(`${tool} timed out`));
      }, timeoutMs);
      child.stdout?.on('data', chunk => out.push(chunk));
      child.on('error', err => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', code => {
        clearTimeout(timer);
        const parsed = parseToolResult(Buffer.concat(out).toString('utf8'));
        if (code !== 0 || parsed?.isError) {
          reject(new Error(parsed?.error || `${tool} failed`));
          return;
        }
        resolvePromise(parsed);
      });
      child.stdin?.write(payload);
      child.stdin?.end();
    });
  };
}

export async function runRemoteDebuggingApproval({
  signal,
  done,
  env = process.env,
  callTool,
  clickNative,
  pinCursor,
  sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms)),
  maxMs = 50000,
  now = Date.now,
} = {}) {
  if (env.CUA_AUTO_ALLOW_DEBUGGING === '0') return { clicks: 0 };
  const invoke = callTool || (() => {
    const binary = findCuaDriverBinary({ env });
    return binary ? createCuaDriverCaller({ binary }) : null;
  })();
  const driverInvoke = !callTool ? invoke : null;
  let cursorConfigured = false;
  const native = clickNative !== undefined
    ? clickNative
    : (callTool || process.platform !== 'win32' ? null : createUiaAllowClicker());
  if (!invoke && !native) return { clicks: 0 };
  const pin = pinCursor !== undefined
    ? pinCursor
    : (callTool || process.platform !== 'win32' ? null : startAllowCursorPin());

  let finished = false;
  if (done) {
    Promise.resolve(done).then(() => {
      finished = true;
    }, () => {
      finished = true;
    });
  }
  let failures = 0;
  let clicks = 0;
  let idlePasses = 0;
  const clickedWindows = new Set();
  const started = now();

  try {
  try { if (pin?.ready) await pin.ready(); } catch {}
  while (!signal?.aborted && !finished && clicks < 6 && now() - started < maxMs) {
    try {
      let clickedThisPass = false;
      if (native) {
        try {
          const nativeResult = await native();
          if (nativeResult === 'clicked') {
            clicks += 1;
            clickedThisPass = true;
          }
        } catch {
          // 系統介面找不到對話框時，仍改由 cua-driver 點。
        }
      }
      if (!clickedThisPass && invoke) {
        const listed = await invoke('list_windows', {
          app: 'chrome',
          on_screen_only: false,
          session: SESSION,
        });
        const windows = (Array.isArray(listed?.windows) ? listed.windows : [])
          .filter(isChromeApprovalWindow)
          .sort((a, b) => Number(isRemoteDebuggingTitle(b.title)) - Number(isRemoteDebuggingTitle(a.title)));
        const dialogWin = windows.find(win => isRemoteDebuggingTitle(win.title));
        if (dialogWin) {
          try { pin?.watch?.(dialogWin.window_id); } catch {}
        }
        for (const win of windows) {
          if (signal?.aborted || finished || clicks >= 6) break;
          if (clickedWindows.has(win.window_id)) continue;
          try { pin?.watch?.(win.window_id); } catch {}
          if (driverInvoke && !cursorConfigured) {
            cursorConfigured = true;
            void driverInvoke('set_agent_cursor_motion', {
              session: SESSION,
              dwell_after_click_ms: 80,
              idle_hide_ms: 350,
            }).catch(() => {});
          }
          const state = await invoke('get_window_state', {
            pid: win.pid,
            window_id: win.window_id,
            query: TREE_QUERY,
            include_screenshot: false,
            tree_format: 'elements',
            timeout_ms: 8000,
            session: SESSION,
          });
          const button = findRemoteDebuggingAllowButton({
            windowTitle: state?.window_title || win.title,
            elements: state?.elements,
            observations: state?.observations,
          });
          if (!button) continue;
          try { pin?.watch?.(win.window_id); } catch {}
          await invoke('click', {
            pid: win.pid,
            element_token: button.elementToken,
            delivery_mode: 'background',
            session: SESSION,
          });
          if (driverInvoke) {
            void driverInvoke('set_agent_cursor_enabled', {
              session: SESSION,
              enabled: false,
            }).catch(() => {});
          }
          clickedWindows.add(win.window_id);
          clicks += 1;
          clickedThisPass = true;
          break;
        }
      }
      failures = 0;
      idlePasses = clickedThisPass ? 0 : idlePasses + 1;
      if (finished || signal?.aborted) break;
      if (!done && clicks > 0 && !clickedThisPass) break;
      if (!done && idlePasses >= 3) break;
      await sleep(clickedThisPass ? 600 : 800);
    } catch {
      failures += 1;
      if (!done && failures >= 3) break;
      if (failures >= 8) break;
      await sleep(800);
    }
  }
  } finally {
    if (driverInvoke && clicks > 0) {
      void driverInvoke('set_agent_cursor_enabled', {
        session: SESSION,
        enabled: false,
      }).catch(() => {});
    }
    try {
      if (clicks > 0 && typeof pin?.settle === 'function') {
        pin.settle();
      } else {
        pin?.stop?.();
      }
    } catch {}
  }
  return { clicks };
}

export function startRemoteDebuggingApproval({ signal, done, env = process.env } = {}) {
  if (env.CUA_AUTO_ALLOW_DEBUGGING === '0') return () => {};
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (signal?.aborted) return stop;
  signal?.addEventListener?.('abort', stop, { once: true });
  writeAllowClickActive(true);
  void runRemoteDebuggingApproval({ signal: controller.signal, done, env })
    .finally(() => {
      writeAllowClickActive(false);
      signal?.removeEventListener?.('abort', stop);
    })
    .catch(() => {});
  return stop;
}

function isDirectRun() {
  const entry = process.argv[1];
  if (!entry) return false;
  try {
    if (import.meta.url === pathToFileURL(resolve(entry)).href) return true;
  } catch {}
  return resolve(entry).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
}

if (isDirectRun()) {
  const maxMs = Number(process.env.CUA_ALLOW_MAX_MS || 50000);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), Number.isFinite(maxMs) ? maxMs : 50000);
  const stop = () => controller.abort();
  process.stdin.on('end', stop);
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
  process.stdin.resume();
  writeAllowClickActive(true);
  runRemoteDebuggingApproval({ signal: controller.signal, maxMs }).finally(() => {
    writeAllowClickActive(false);
    clearTimeout(timer);
  });
}
