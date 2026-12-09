// Computer Use 原生符號探測模組：從 Antigravity 執行期模組安全解析 @ 選單分類基底類別 (CategoryBase / MentionItem)、
// Protobuf ContextScope 建構子、原生圖示元件與路由工廠。

function resolveComputerUseBindings(declaredNames = []) {
  const seen = new Set();
  const entries = [];

  for (const bag of [globalThis.__agyScopeOriginals, globalThis.__agyScopeExports]) {
    if (bag && typeof bag === 'object') {
      for (const name of Object.keys(bag)) {
        if (!seen.has(name)) {
          seen.add(name);
          entries.push({ name, value: bag[name] });
        }
      }
    }
  }

  for (const [name, desc] of Object.entries(Object.getOwnPropertyDescriptors(globalThis))) {
    if ('value' in desc && !seen.has(name)) {
      seen.add(name);
      entries.push({ name, value: desc.value });
    }
  }

  for (const name of Array.isArray(declaredNames) ? declaredNames : []) {
    if (!/^[A-Za-z_$][\w$]*$/.test(name) || seen.has(name)) continue;
    seen.add(name);
    try {
      entries.push({ name, value: (0, eval)(name) });
    } catch {}
  }

  const unwrapCallable = val => {
    try {
      let cur = val;
      for (let i = 0; i < 3 && cur && typeof cur !== 'function'; i++) {
        if (cur.$$typeof === Symbol.for('react.forward_ref')) cur = cur.render;
        else if (cur.$$typeof === Symbol.for('react.memo')) cur = cur.type;
        else return null;
      }
      return typeof cur === 'function' ? cur : null;
    } catch {
      return null;
    }
  };

  let categoryRegistry = null;
  let CategoryBase = null;
  let MentionItem = null;
  let NativeIcon = null;
  let Schemas = null;
  let protobufCreate = null;
  let attachFile = null;
  let insertNodes = null;

  for (const { name, value } of entries) {
    if (name.startsWith('__computerUse') || name.startsWith('__agy')) continue;

    if (!categoryRegistry && value && typeof value === 'object') {
      try {
        if (
          typeof value.rule?.create === 'function' &&
          typeof value.terminal?.create === 'function' &&
          typeof value.mcp?.create === 'function' &&
          typeof value.plugin?.create === 'function'
        ) {
          categoryRegistry = value;
        }
      } catch {}
    }

    if (!Schemas && value && typeof value === 'object') {
      try {
        if (Object.getOwnPropertyDescriptor(value, 'ContextScopeItemSchema')?.value) {
          Schemas = value;
        }
      } catch {}
    }

    const fn = unwrapCallable(value);
    if (!fn) continue;
    let src = '';
    try {
      src = Function.prototype.toString.call(fn);
    } catch {
      continue;
    }
    if (!src) continue;

    if (!CategoryBase && typeof value === 'function' && src.includes('this.isCategoryOption=!0') && src.includes('shouldTrigger(')) {
      CategoryBase = value;
    } else if (!MentionItem && typeof value === 'function' && src.includes('this.customDescription=') && src.includes('this.customLabel=')) {
      MentionItem = value;
    } else if (!NativeIcon && src.startsWith('({name:') && src.includes('google-symbols')) {
      NativeIcon = value;
    } else if (!protobufCreate && typeof value === 'function' && src.includes('.$typeName=') && src.includes('.members') && src.includes('oneof') && src.includes('Object.create')) {
      protobufCreate = value;
    } else if (!attachFile && typeof value === 'function' && src.length < 240 && src.includes('ContextScopeItemSchema') && src.includes('absoluteUri:') && !src.includes('switch(') && /^\s*function\s+[\w$]+\(\w+,\w+\)\{[\w$]+\(\w+,/.test(src)) {
      attachFile = value;
    } else if (!insertNodes && typeof value === 'function' && src.length < 320 && src.includes('.isCollapsed()') && src.includes('.insertNodes(') && src.includes('discrete:!0')) {
      insertNodes = value;
    }
  }

  const createFileScope = (protobufCreate && Schemas?.ContextScopeItemSchema)
    ? uri => protobufCreate(Schemas.ContextScopeItemSchema, {
        scopeItem: {
          case: 'file',
          value: { absoluteUri: String(uri || '') },
        },
      })
    : null;

  const createRoute = typeof globalThis.createFileRoute === 'function'
    ? options => globalThis.createFileRoute('/computer-use')(options)
    : null;

  return {
    React: globalThis.React || null,
    ReactDOM: globalThis.ReactDOM || null,
    categoryRegistry,
    CategoryBase,
    MentionItem,
    NativeIcon,
    Schemas,
    protobufCreate,
    createFileScope,
    attachFile,
    insertNodes,
    createRoute,
    canRegisterMentionCategory: Boolean(categoryRegistry && CategoryBase && MentionItem && createFileScope),
  };
}
