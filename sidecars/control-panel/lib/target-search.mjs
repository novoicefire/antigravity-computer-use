// Pure functions shared by the host, both panels and the native mention providers.
function targetSearch(rows, term = '', settings = {}) {
  const norm = value => String(value ?? '').normalize('NFKC').trim().toLowerCase();
  const words = norm(term).split(/\s+/).filter(Boolean);
  const favorites = new Set(settings.favoriteTargets || []);
  const filters = new Set(words.filter(w => ['★', 'recent', 'active'].includes(w)));
  const tokens = words.filter(w => !filters.has(w));
  function match(field, token) {
    if (field === token) return 0;
    if (field.startsWith(token)) return 1;
    if (field.includes(token)) return 2;
    if (token.length < 2) return Infinity;
    let pos = 0;
    for (const char of token) {
      pos = field.indexOf(char, pos);
      if (pos === -1) return Infinity;
      pos += char.length;
    }
    return 3;
  }
  const results = [];
  for (const row of rows) {
    const favorite = favorites.has(row.preferenceKey);
    if ((filters.has('★') && !favorite) || (filters.has('active') && !row.viewing)
      || (filters.has('recent') && !row.recent)) continue;
    const fields = [settings.targetAliases?.[row.preferenceKey], row.title, row.domain, row.url,
      row.processName, row.pid, row.viewing && 'current 瀏覽中'].filter(Boolean).map(norm);
    let score = 0;
    for (const word of tokens) {
      score += Math.min(...fields.map(field => match(field, word)));
      if (!Number.isFinite(score)) break;
    }
    if (Number.isFinite(score)) results.push({row, score, favorite});
  }
  return results.sort((a,b) => a.score - b.score || b.favorite - a.favorite ||
    (b.row.recent || 0) - (a.row.recent || 0)).map(entry => entry.row);
}

export { targetSearch };
