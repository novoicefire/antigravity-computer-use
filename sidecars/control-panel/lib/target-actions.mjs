import { execFileSync, spawn } from 'node:child_process';
import { createInterface } from 'node:readline';
import { findCuaDriverBinary } from './doctor.mjs';
import { listLiveTargets, materializeBatch, readChromeCdpEndpoint } from './targets.mjs';

const mcpArgsCache = new Map();
export function resolvePreviewMcpArgs(binary) {
  if (mcpArgsCache.has(binary)) return mcpArgsCache.get(binary);
  const args = ['mcp'];
  try {
    const out = execFileSync(binary, ['mcp', '--help'], {
      encoding: 'utf8',
      timeout: 2000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    if (out.includes('--legacy-mcp')) args.push('--legacy-mcp');
    if (out.includes('--no-overlay')) args.push('--no-overlay');
  } catch {}
  mcpArgsCache.set(binary, args);
  return args;
}

// The CLI's JSON output drops image blocks. Read the MCP response directly so no
// screenshot file or desktop-wide fallback is needed.
export function captureWindow(row, env) {
  const binary = findCuaDriverBinary({env});
  if (!binary || row.minimized || !row.pid || !row.hwnd) throw new Error('preview-unavailable');
  return new Promise((resolve, reject) => {
    const child = spawn(binary, resolvePreviewMcpArgs(binary), {windowsHide:true, stdio:['pipe','pipe','ignore']});
    const lines = createInterface({input:child.stdout});
    const timeout = setTimeout(() => finish(), 6000);
    let done = false;
    function finish(image) {
      if (done) return;
      done = true;
      clearTimeout(timeout);
      lines.close();
      child.stdin.end();
      child.kill();
      if (image?.data) resolve(image);
      else reject(new Error('preview-unavailable'));
    }
    const send = (id,method,params) => child.stdin.write(JSON.stringify({jsonrpc:'2.0',id,method,params})+'\n');
    child.once('error', () => finish());
    child.once('close', () => finish());
    child.stdin.on('error', () => finish());
    lines.on('line', line => {
      if (done) return;
      let packet;
      try { packet = JSON.parse(line); } catch { return; }
      if (packet.error || packet.result?.isError) return finish();
      if (packet.id === 1) {
        send(undefined, 'notifications/initialized', {});
        send(2, 'tools/call', {name:'get_window_state', arguments:{
          pid:row.pid, window_id:row.hwnd, include_screenshot:true, session:'cu-preview', max_elements:1,
        }});
      } else if (packet.id === 2) {
        finish(packet.result?.content?.find(block => block.type === 'image'));
      }
    });
    send(1, 'initialize', {protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'computer-use-preview',version:'1'}});
  });
}

export function createTargetActions({settingsStore, dataDir, env, chromeDiscovery,
  list = listLiveTargets, capture = captureWindow}) {
  const recent = new Map();
  let sequence = 0;
  async function resolveKeys(keys, kind) {
    if (!Array.isArray(keys) || !keys.length || new Set(keys).size !== keys.length ||
        keys.some(key => typeof key !== 'string' || !key)) throw new Error('stale-target');
    const live = await list({env,chromeDiscovery,fresh:true,includeIcons:false,kind});
    const rows = [...live.tabs,...live.windows];
    return keys.map(key => {
      const matches = rows.filter(row => row.key === key);
      const row = matches[0];
      if (matches.length !== 1 || (row.kind === 'chrome-tab' ? !row.cdpTargetId : !row.pid || !row.hwnd)) {
        throw new Error('stale-target');
      }
      return row;
    });
  }
  return {
    recent,
    remember(keys) {
      if (!Array.isArray(keys)) return;
      for (const key of keys) {
        if (typeof key !== 'string' || !/^[a-f0-9]{32}$/.test(key)) continue;
        recent.delete(key);
        recent.set(key,++sequence);
        if (recent.size > 256) recent.delete(recent.keys().next().value);
      }
    },
    async batch(keys) {
      const rows = await resolveKeys(keys);
      return materializeBatch(rows, dataDir);
    },
    async preview(key,kind) {
      if (!settingsStore.get().targetPreviews) throw new Error('preview-disabled');
      const [row] = await resolveKeys([key],kind);
      const image = row.kind === 'chrome-tab'
        ? await chromeDiscovery.capture(readChromeCdpEndpoint({env}), row)
        : await capture(row,env);
      if (row.kind === 'window') await resolveKeys([key],kind);
      if (!settingsStore.get().targetPreviews || !/^image\/(png|jpeg|webp)$/.test(image?.mimeType)
          || !image.data || image.data.length > 16000000 || !/^[a-z0-9+/]+=*$/i.test(image.data)) {
        throw new Error('preview-unavailable');
      }
      return 'data:' + image.mimeType + ';base64,' + image.data;
    },
  };
}
