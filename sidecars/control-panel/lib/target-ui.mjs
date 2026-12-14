import { targetSearch } from './target-search.mjs';

// Shared by the Sidecar document and the two DOM islands in the native React page.
function createTargetPicker() {
  let filter = 'all', multiple = false, busy = false;
  const selected = new Set();
  let toolbar, list, options, lastRender, dialog;
  let timer, popup, request = 0;
  const cache = new Map();
  const el = (tag, cls, text) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  };
  const button = (cls, text, key, click) => {
    const node = el('button', cls, text);
    node.type = 'button';
    node.dataset.focusKey = key;
    node.onclick = click;
    return node;
  };

  function hide() {
    clearTimeout(timer);
    ++request;
    popup?.remove();
    popup = null;
    document.removeEventListener('scroll', hide, true);
    document.removeEventListener('keydown', escape);
    document.removeEventListener('visibilitychange', hide);
    window.removeEventListener('blur', hide);
  }
  function escape(event) { if (event.key === 'Escape') hide(); }
  function schedule(anchor, row) {
    hide();
    if (!options.settings.targetPreviews || !row.key) return;
    const id = request;
    document.addEventListener('scroll', hide, true);
    document.addEventListener('keydown', escape);
    document.addEventListener('visibilitychange', hide);
    window.addEventListener('blur', hide);
    timer = setTimeout(async () => {
      const valid = () => id === request && anchor.isConnected && !document.hidden;
      if (!valid()) return;
      const box = el('div');
      box.setAttribute('role','status');
      box.style.cssText = 'position:fixed;z-index:2147483646;pointer-events:none;max-width:min(320px,94vw);padding:6px;border-radius:12px;background:Canvas;color:CanvasText;box-shadow:0 6px 26px #0004;border:1px solid #8886;font-size:13px';
      try {
        let thumb = cache.get(row.key);
        if (!thumb || thumb.expires <= Date.now()) {
          const source = await options.preview(row.key,row.kind);
          if (!valid()) return;
          const image = new Image();
          image.src = source;
          await image.decode();
          if (!valid()) return;
          const canvas = el('canvas');
          const scale = Math.min(1,320/image.width,320/image.height);
          canvas.width = Math.max(1, Math.round(image.width*scale));
          canvas.height = Math.max(1, Math.round(image.height*scale));
          canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
          thumb = {src:canvas.toDataURL('image/jpeg',0.85),expires:Date.now()+10000};
          cache.set(row.key,thumb);
          setTimeout(() => { if (cache.get(row.key) === thumb) cache.delete(row.key); },10000);
        }
        const img = el('img');
        img.alt = row.title;
        img.src = thumb.src;
        img.style.cssText = 'display:block;max-width:100%;max-height:40vh;border-radius:7px';
        await img.decode();
        box.append(img);
      } catch { box.textContent = options.t('picker.unavailable'); }
      if (!valid()) return;
      popup = box;
      document.body.append(box);
      const rect = anchor.getBoundingClientRect();
      box.style.left = Math.max(4, Math.min(rect.left, innerWidth - box.offsetWidth - 6))+'px';
      const top = rect.bottom + 6;
      box.style.top = Math.max(4, top+box.offsetHeight < innerHeight ? top : rect.top-box.offsetHeight-6)+'px';
    },400);
  }

  function editAlias(row) {
    hide();
    const {t} = options;
    const key = row.preferenceKey;
    dialog = el('dialog');
    dialog.style.cssText = 'color:CanvasText;background:Canvas;padding:18px;border:1px solid #8886;border-radius:16px;width:min(340px,90vw);max-width:90vw;box-sizing:border-box;box-shadow:0 8px 40px #0003';
    const label = el('label',null,t('picker.aliasHint'));
    const input = el('input');
    input.maxLength = 40;
    input.value = options.settings.targetAliases?.[key] || '';
    input.style.cssText = 'width:100%;box-sizing:border-box;margin:12px 0;padding:8px;border:1px solid #888;border-radius:8px;color:inherit;background:transparent';
    label.append(input);
    const form = el('form');
    const error = el('div');
    error.setAttribute('role','alert');
    const cancel = button('',t('picker.cancel'),'cancel',() => dialog.close());
    const save = el('button',null,t('picker.save'));
    save.type = 'submit';
    for (const btn of [cancel,save]) btn.style.cssText = 'font:inherit;color:inherit;background:transparent;padding:6px 14px;margin:4px;border:1px solid #888;border-radius:999px;cursor:pointer';
    form.onsubmit = async event => {
      event.preventDefault();
      const aliases = {...options.settings.targetAliases};
      delete aliases[key];
      const alias = input.value.normalize('NFKC').trim();
      if (alias && (alias.length > 40 || /(?:^|\s)(active|recent|★)(?:$|\s)/i.test(alias) || /[:\x00-\x1f]/.test(alias) ||
          Object.values(aliases).some(a => a.toLowerCase() === alias.toLowerCase()))) {
        error.textContent = t('picker.invalid');
        return;
      }
      if (alias) aliases[key] = alias;
      save.disabled = true;
      if (await options.save({targetAliases:aliases})) form.closest('dialog')?.close();
      else error.textContent = t('toast.saveFailed');
      save.disabled = false;
    };
    form.append(label,error,cancel,save);
    dialog.append(form);
    dialog.setAttribute('aria-label',t('picker.alias'));
    dialog.onclose = e => e.target.remove();
    document.body.append(dialog);
    dialog.showModal();
    input.select();
  }

  function draw(force = true) {
    const {settings, targets, query, t, native, locale} = options;
    const tabs = targets?.tabs || [], wins = targets?.windows || [];
    const signature = JSON.stringify([locale,query,settings.targetPreviews,settings.favoriteTargets,
      settings.targetAliases,targets?.chromeState,tabs,wins]);
    if (!force && lastRender === signature) return;
    lastRender = signature;
    hide();
    if (!settings.targetPreviews) cache.clear();
    const active = document.activeElement;
    const focusKey = (toolbar.contains(active) || list.contains(active)) && active.dataset.focusKey;
    toolbar.replaceChildren();
    list.replaceChildren();
    const css = name => native ? 'cu-'+name : name;
    const buttonClass = native ? 'cu-page-btn cu-sm' : 'btn btn-sm';
    const favorites = new Set(settings.favoriteTargets || []);
    const isFavorite = r => favorites.has(r.preferenceKey);
    const matches = targetSearch([...tabs,...wins],query,settings);
    const tabRows = new Set(tabs);
    const foundTabs = matches.filter(r => tabRows.has(r));
    const foundWins = matches.filter(r => !tabRows.has(r));
    const stars = matches.filter(isFavorite);
    const filters = el('div',css('filter-row'));
    filters.setAttribute('role','group');
    filters.setAttribute('aria-label',t('targets.filterAria'));
    const modes = [['all','targets.filterAll',matches],['tabs','targets.shortFilterTabs',foundTabs],
      ['wins','targets.shortFilterWins',foundWins],['favorites','picker.favorites',stars]];
    for (const [id,label,items] of modes) {
      const btn = button(css('filter-pill'),t(label,{count:items.length}),'mode-'+id,()=>{filter=id;draw();});
      btn.dataset.filter = id;
      btn.setAttribute('aria-pressed',filter === id);
      filters.append(btn);
    }
    const tools = el('div',css('filter-row'));
    tools.style.marginTop = '8px';
    const multi = button(css('filter-pill'),t('picker.multiple'),'multiple',()=>{
      multiple = !multiple;
      selected.clear();
      draw();
    });
    multi.disabled = busy;
    multi.setAttribute('aria-pressed',multiple);
    const preview = el('label',null);
    preview.style.cssText = 'display:inline-flex;align-items:center;gap:5px;min-height:28px;font-size:12px;cursor:pointer';
    const check = el('input');
    check.type = 'checkbox';
    check.checked = Boolean(settings.targetPreviews);
    check.dataset.focusKey = 'preview';
    check.onchange = async () => {
      if (!await options.save({targetPreviews:check.checked})) check.checked = !check.checked;
    };
    preview.title = t('picker.previewHint');
    preview.append(check,t('picker.preview'));
    tools.append(multi,preview);
    toolbar.append(filters,tools);

    function rowNode(row, isTab) {
      const key = row.key || row.id;
      const title = row.title || t(isTab?'targets.untitledTab':'targets.untitledWin');
      const item = el('div',css('target-item'));
      item.style.flexWrap = 'wrap';
      const toggle = () => {
        if (busy) return;
        if (selected.has(key)) selected.delete(key); else selected.add(key);
        draw();
      };
      if (multiple) {
        const box = el('input');
        box.type = 'checkbox';
        box.checked = selected.has(key);
        box.disabled = busy;
        box.dataset.focusKey = 'select-'+key;
        box.setAttribute('aria-label',t('picker.select',{title}));
        box.onchange = toggle;
        item.append(box);
      }
      const main = button(css('target-main'),null,(isTab?'tab-':'win-')+row.id,
        () => multiple ? toggle() : options.attach(row));
      if (multiple) main.setAttribute('aria-pressed',selected.has(key));
      const sub = isTab ? (row.viewing?t('targets.viewingPrefix'):'')+(row.domain || row.url || '')
        : row.processName+' · PID '+row.pid+(row.minimized?t('targets.minimized'):'');
      const alias = settings.targetAliases?.[row.preferenceKey];
      main.style.minWidth = '90px';
      main.setAttribute('aria-label', title + ' · ' + sub);
      main.title = title+'\n'+(isTab?row.url:sub);
      const icon = el('span',native?'':'t-icon');
      const source = row.faviconUrl || row.iconUrl || '';
      const fallback = () => {icon.textContent=isTab?'◎':'▣';};
      if (/^(data:image\/|https?:\/\/)/i.test(source)) {
        const img = el('img');
        img.alt = '';
        img.width = img.height = 16;
        img.referrerPolicy = 'no-referrer';
        img.onerror = fallback;
        img.src = source;
        icon.append(img);
      } else fallback();
      const meta = el('span',native?'cu-page-row-text':'t-meta');
      for (const [cls,text] of [[native?'cu-page-label':'t-title',title],[native?'cu-page-desc':'t-sub',alias?alias+' · '+sub:sub]]) {
        const line = el('span',cls,text);
        line.style.cssText = 'display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis';
        meta.append(line);
      }
      main.append(icon,meta);
      main.onmouseenter = () => schedule(main,row);
      main.onfocus = () => {if (main.matches(':focus-visible')) schedule(main,row);};
      main.onmouseleave = main.onblur = hide;
      item.append(main);
      if (!isTab && row.hwnd > 0) {
        const locate = button(css('target-locate'),t('targets.locateBtn'),'locate-'+row.id,()=>options.locate(row.hwnd));
        locate.title = t('targets.locateTitle');
        locate.setAttribute('aria-label',t('targets.locateAria',{title}));
        item.append(locate);
      }
      if (row.preferenceKey) {
        const favorite = isFavorite(row);
        const star = button(css('target-locate'),favorite?'★':'☆','favorite-'+row.id,()=>{
          const keys = new Set(settings.favoriteTargets);
          if (favorite) keys.delete(row.preferenceKey); else keys.add(row.preferenceKey);
          void options.save({favoriteTargets:[...keys]});
        });
        star.setAttribute('aria-pressed',favorite);
        star.title = t('picker.favorite',{title});
        const edit = button(css('target-locate'),'✎','alias-'+row.id,()=>editAlias(row));
        edit.title = t('picker.alias')+' · '+title;
        for (const btn of [star,edit]) {
          btn.style.cssText = 'font-size:16px;min-width:28px;min-height:28px;padding:0;justify-content:center';
          btn.setAttribute('aria-label',btn.title);
          item.append(btn);
        }
      }
      return item;
    }
    const visible = filter === 'favorites' ? stars : matches;
    for (const isTab of [true,false]) {
      if (filter === (isTab?'wins':'tabs')) continue;
      const rows = visible.filter(row => tabRows.has(row) === isTab);
      if (!rows.length && (filter === 'favorites' || (isTab && targets?.chromeState !== 'connected'))) continue;
      const section = el('section');
      section.style.marginBottom = '12px';
      const heading = el('div',native?'cu-page-sec-head':'sec-head');
      heading.append(el('h2',native?'cu-page-sec-title':'section-title',
        t(isTab?'targets.tabsHeading':'targets.winsHeading',{count:rows.length})));
      heading.firstChild.style.margin = '0';
      const card = el('div',native?'cu-page-card':'card');
      for (const row of rows) card.append(rowNode(row,isTab));
      if (!rows.length) {
        const empty = el('div',native?'cu-page-desc':'desc',
          query?t('picker.noMatches'):t(isTab?'targets.noTabs':'targets.noWins'));
        empty.style.padding = '12px';
        card.append(empty);
      }
      section.append(heading,card);
      list.append(section);
    }
    if (filter === 'favorites' && !stars.length) {
      list.append(el('div',native?'cu-page-desc':'desc',t(query?'picker.noMatches':'picker.emptyFavorites')));
    }
    if (multiple) {
      const bar = el('div',css('filter-row'));
      bar.style.cssText = 'position:sticky;bottom:4px;padding:10px;border-radius:14px;z-index:2;background:var(--card,var(--cu-card,Canvas));box-shadow:0 2px 12px #0002';
      const count = el('span',null,t('picker.selected',{count:selected.size}));
      count.style.cssText = 'font-size:12px;flex:1;white-space:nowrap';
      count.setAttribute('role','status');
      const clear = button(buttonClass,t('picker.clear'),'clear',()=>{selected.clear();draw();});
      const submit = button(buttonClass+(native?' cu-primary':' btn-primary'),t('picker.attach'),'batch',async()=>{
        if (busy || !selected.size) return;
        busy = true;
        draw();
        try {
          if (await options.batch([...selected])) { selected.clear(); multiple=false; }
        } finally {
          busy=false;
          if (list.isConnected) draw();
        }
      });
      submit.disabled = clear.disabled = busy || !selected.size;
      bar.append(count,clear,submit);
      list.append(bar);
    }
    if (focusKey) {
      const buttons = [...toolbar.querySelectorAll('[data-focus-key]'),...list.querySelectorAll('[data-focus-key]')];
      (buttons.find(node => !node.disabled && node.dataset.focusKey === focusKey) ||
        buttons.find(node => node.dataset.focusKey === 'mode-'+filter))?.focus({preventScroll:true});
    }
  }
  return {
    render(top, body, opts) {
      if (top !== toolbar || body !== list) lastRender = null;
      toolbar = top;
      list = body;
      options = opts;
      draw(false);
    },
    hide,
    dispose() { hide(); dialog?.close(); cache.clear(); lastRender = null; },
  };
}

export function pickerSource() {
  return targetSearch.toString()+'\n'+createTargetPicker.toString();
}
