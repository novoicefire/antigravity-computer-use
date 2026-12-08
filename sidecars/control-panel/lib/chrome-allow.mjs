// 在 Computer Use 自己正在等待 Chrome 遠端偵錯授權時，用 cua-driver 背景點擊
// 「允許遠端偵錯嗎？」對話框的「允許」。只認瀏覽器介面裡的那個按鈕，不點網頁內容，
// 也不點拒絕或「前往設定關閉」。連線結束或失敗就停止，不會一直監視。

import { spawn } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { findCuaDriverBinary } from './doctor.mjs';

export const SESSION = 'agy-cursor';
export const TREE_QUERY = '允許遠端偵錯|允许远程调试|Allow remote debugging|remote debugging|允許|允许|Allow';

const TITLE_RE = /允許遠端偵錯|允许远程调试|允許遠程調試|allow remote debugging|remote debugging/i;

export function isRemoteDebuggingTitle(text) {
  return TITLE_RE.test(String(text || ''));
}

export function isAllowButtonLabel(text) {
  const label = String(text || '').replace(/\s+/g, '').toLowerCase();
  return label === 'allow' || label === '允許' || label === '允许';
}

export function isChromeApprovalWindow(win) {
  const app = String(win?.app_name || '').toLowerCase();
  const title = String(win?.title || '');
  const chrome = app.includes('chrome') || /google chrome/i.test(title);
  if (!chrome || win?.minimized || win?.is_on_screen === false) return false;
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
  sleep = ms => new Promise(resolvePromise => setTimeout(resolvePromise, ms)),
  maxMs = 50000,
  now = Date.now,
} = {}) {
  if (env.CUA_AUTO_ALLOW_DEBUGGING === '0') return { clicks: 0 };
  const invoke = callTool || (() => {
    const binary = findCuaDriverBinary({ env });
    return binary ? createCuaDriverCaller({ binary }) : null;
  })();
  if (!invoke) return { clicks: 0 };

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
  const started = now();

  while (!signal?.aborted && !finished && clicks < 6 && now() - started < maxMs) {
    try {
      const listed = await invoke('list_windows', {
        app: 'chrome',
        on_screen_only: true,
        session: SESSION,
      });
      const windows = (Array.isArray(listed?.windows) ? listed.windows : [])
        .filter(isChromeApprovalWindow)
        .sort((a, b) => Number(isRemoteDebuggingTitle(b.title)) - Number(isRemoteDebuggingTitle(a.title)));
      let clickedThisPass = false;
      for (const win of windows) {
        if (signal?.aborted || finished || clicks >= 6) break;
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
        const click = {
          pid: win.pid,
          element_token: button.elementToken,
          delivery_mode: 'background',
          session: SESSION,
          target: { kind: 'window', pid: win.pid, window_id: win.window_id },
        };
        if (Number.isInteger(state?.ui_tree_revision)) click.ui_tree_revision = state.ui_tree_revision;
        await invoke('click', click);
        clicks += 1;
        clickedThisPass = true;
        break;
      }
      failures = 0;
      idlePasses = clickedThisPass ? 0 : idlePasses + 1;
      if (finished || signal?.aborted) break;
      if (!done && clicks > 0 && !clickedThisPass) break;
      if (!done && idlePasses >= 3) break;
      await sleep(clickedThisPass ? 600 : 800);
    } catch {
      failures += 1;
      if (failures >= 3) break;
      await sleep(800);
    }
  }
  return { clicks };
}

export function startRemoteDebuggingApproval({ signal, done, env = process.env } = {}) {
  if (env.CUA_AUTO_ALLOW_DEBUGGING === '0') return () => {};
  const controller = new AbortController();
  const stop = () => controller.abort();
  if (signal?.aborted) return stop;
  signal?.addEventListener?.('abort', stop, { once: true });
  void runRemoteDebuggingApproval({ signal: controller.signal, done, env })
    .finally(() => signal?.removeEventListener?.('abort', stop))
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
  runRemoteDebuggingApproval({ signal: controller.signal, maxMs }).finally(() => {
    clearTimeout(timer);
  });
}
