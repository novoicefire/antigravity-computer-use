// 從目前 Chromium 設定檔的本機快取查詢開啟分頁的 PNG 圖示。
import { readFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';

const PNG_HEADER = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const BITMAP_QUERY = `
  SELECT b.image_data
  FROM icon_mapping m
  JOIN favicons f ON f.id = m.icon_id
  JOIN favicon_bitmaps b ON b.icon_id = f.id
  WHERE %WHERE% AND length(b.image_data) BETWEEN 8 AND 65536
  ORDER BY f.icon_type = 1 DESC, abs(min(b.width, b.height) - 32), b.last_updated DESC
  LIMIT 1`;

function activeProfiles(userDataDir) {
  try {
    const { profile } = JSON.parse(readFileSync(join(userDataDir, 'Local State'), 'utf8'));
    const active = Array.isArray(profile?.last_active_profiles) ? profile.last_active_profiles : [];
    const names = [profile?.last_used, ...active].filter(name =>
      typeof name === 'string' && /^(?:Default|Profile \d+)$/.test(name));
    if (names.length) return [...new Set(names)];
  } catch {}
  return ['Default'];
}

function readIcons(DatabaseSync, file, pages) {
  function read(databasePath) {
    const db = new DatabaseSync(databasePath, { readOnly: true });
    try {
      const exact = db.prepare(BITMAP_QUERY.replace('%WHERE%', 'm.page_url = ?'));
      const origin = db.prepare(BITMAP_QUERY.replace('%WHERE%', 'm.page_url >= ? AND m.page_url < ?'));
      const icons = new Map();
      for (const [url, page] of pages) {
        const prefix = `${page.origin}/`;
        const bitmap = exact.get(page.href) || exact.get(prefix) || origin.get(prefix, prefix + '\uffff');
        if (!bitmap?.image_data) continue;
        const png = Buffer.from(bitmap.image_data);
        if (png.subarray(0, PNG_HEADER.length).equals(PNG_HEADER)) {
          icons.set(url, `data:image/png;base64,${png.toString('base64')}`);
        }
      }
      return icons;
    } finally {
      db.close();
    }
  }

  try {
    return read(file);
  } catch (error) {
    if (!/locked|busy/i.test(error.message)) return new Map();
  }

  // Chrome 可能長時間持有快取鎖。僅在檔案穩定且沒有待提交日誌時，以唯讀快照查詢。
  const stamp = () => {
    if (['-journal', '-wal'].some(suffix => statSync(file + suffix, { throwIfNoEntry: false })?.size)) return '';
    const stat = statSync(file, { throwIfNoEntry: false });
    return stat ? `${stat.size}:${stat.mtimeMs}:${stat.ctimeMs}` : '';
  };
  try {
    const before = stamp();
    if (!before) return new Map();
    const snapshot = pathToFileURL(file);
    snapshot.searchParams.set('immutable', '1');
    const icons = read(snapshot);
    return stamp() === before ? icons : new Map();
  } catch {
    return new Map();
  }
}

let sqlite;
export async function readChromeFavicons(endpoint, urls) {
  const pages = new Map();
  for (const url of urls) {
    try {
      const page = new URL(url);
      if (page.protocol !== 'https:' && page.protocol !== 'http:') continue;
      page.hash = '';
      pages.set(url, page);
    } catch {}
  }
  const icons = new Map();
  if (!endpoint?.portFile || !pages.size) return icons;
  sqlite ??= import('node:sqlite').catch(() => null);
  const module = await sqlite;
  if (!module) return icons;

  const userDataDir = dirname(endpoint.portFile);
  // 先用同一設定檔內的頁面比對，僅查詢清單中尚未取得圖示的分頁。
  for (const profile of activeProfiles(userDataDir)) {
    const file = join(userDataDir, profile, 'Favicons');
    for (const [url, icon] of readIcons(module.DatabaseSync, file, pages)) {
      icons.set(url, icon);
      pages.delete(url);
    }
    if (!pages.size) break;
  }
  return icons;
}
