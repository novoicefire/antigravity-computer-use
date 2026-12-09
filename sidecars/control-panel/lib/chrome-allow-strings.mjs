// Chromium 遠端偵錯詢問框的標題、允許、拒絕與「前往設定關閉」字串。
// 來源是 chrome/app/resources/generated_resources_*.xtb，執行時不再下載。

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const table = JSON.parse(readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), 'chrome-allow-locales.json'),
  'utf8',
));

function normalize(text) {
  return String(text || '').replace(/\s+/g, '').toLowerCase();
}

function uniqueStrings(values) {
  const seen = new Set();
  const out = [];
  for (const value of values) {
    const text = String(value || '').trim();
    const key = normalize(text);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

const rows = Object.values(table.locales || {});
export const TITLE_PHRASES = uniqueStrings(rows.map(row => row.title))
  .filter(text => normalize(text).length >= 8);
export const ALLOW_LABELS = uniqueStrings(rows.map(row => row.allow));
export const REFUSE_LABELS = uniqueStrings(rows.flatMap(row => [row.disable, row.deny]));

const titleKeys = TITLE_PHRASES.map(normalize);
const allowKeys = new Set(ALLOW_LABELS.map(normalize));
const refuseKeys = new Set(REFUSE_LABELS.map(normalize));

export function isRemoteDebuggingTitle(text) {
  const key = normalize(text);
  if (!key) return false;
  return titleKeys.some(phrase => key.includes(phrase));
}

export function isAllowButtonLabel(text) {
  const key = normalize(text);
  if (!key || refuseKeys.has(key)) return false;
  return allowKeys.has(key);
}

function escapeQuery(text) {
  return String(text).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export const TREE_QUERY = [...TITLE_PHRASES, ...ALLOW_LABELS].map(escapeQuery).join('|');
