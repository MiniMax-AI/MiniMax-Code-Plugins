(() => {
  'use strict';
  if (globalThis.__mcodeFirefoxAgent) return;

  const VERSION = '1.0.0';
  const MAX_VISIT = 8000;
  const MAX_REFS = 6000;
  const MAX_ENTRIES = 1500;
  const NON_TEXT_TAGS = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'META', 'LINK', 'HEAD', 'TITLE', 'SVG', 'svg']);
  const BLOCK_TAGS = new Set(['ADDRESS', 'ARTICLE', 'ASIDE', 'BLOCKQUOTE', 'DD', 'DETAILS', 'DIALOG', 'DIV', 'DL', 'DT', 'FIELDSET', 'FIGCAPTION', 'FIGURE', 'FOOTER', 'FORM', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'HEADER', 'HR', 'LI', 'MAIN', 'NAV', 'OL', 'P', 'PRE', 'SECTION', 'SUMMARY', 'TABLE', 'TBODY', 'TFOOT', 'THEAD', 'TR', 'UL']);
  const INTERACTIVE_ROLES = new Set([
    'button', 'link', 'checkbox', 'radio', 'switch', 'tab', 'menuitem', 'menuitemcheckbox', 'menuitemradio',
    'option', 'combobox', 'textbox', 'searchbox', 'slider', 'spinbutton', 'file', 'clickable', 'treeitem',
  ]);

  let refs = new Map();
  let byEl = new WeakMap();
  let nextRef = 1;

  // ---------- small helpers ----------
  const clean = (s) => String(s == null ? '' : s).replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  const cut = (s, n) => {
    const str = String(s == null ? '' : s);
    return str.length > n ? `${str.slice(0, Math.max(0, n - 1))}…` : str;
  };
  const q = (s) => JSON.stringify(String(s == null ? '' : s));
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

  function fail(message, code) {
    const err = new Error(message);
    if (code) err.code = code;
    return err;
  }

  function viewOf(el) {
    return (el && el.ownerDocument && el.ownerDocument.defaultView) || window;
  }

  function getRect(el) {
    try {
      return el.getBoundingClientRect();
    } catch {
      return null;
    }
  }

  function composedContains(ancestor, node) {
    for (let cur = node; cur; cur = cur.parentNode || cur.host) if (cur === ancestor) return true;
    return false;
  }

  function related(a, b) {
    return composedContains(a, b) || composedContains(b, a);
  }

  function isVisible(el) {
    if (!el || el.nodeType !== 1) return false;
    const tag = el.tagName;
    if (NON_TEXT_TAGS.has(tag) || tag === 'OPTION' || tag === 'OPTGROUP') return false;
    if (el.hidden) return false;
    try {
      if (typeof el.checkVisibility === 'function') {
        const ok = el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true });
        if (!ok) return false;
      }
    } catch {}
    const view = viewOf(el);
    let cs;
    try {
      cs = view.getComputedStyle(el);
    } catch {
      return false;
    }
    if (!cs || cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') return false;
    if (Number(cs.opacity) === 0) return false;
    const r = getRect(el);
    if (!r || r.width < 1 || r.height < 1) return false;
    return true;
  }

  function describe(el) {
    if (!el || el.nodeType !== 1) return 'nothing';
    const tag = el.tagName.toLowerCase();
    const id = el.id ? `#${el.id}` : '';
    const cls = typeof el.className === 'string' && el.className.trim() ? `.${el.className.trim().split(/\s+/)[0]}` : '';
    const txt = cut(clean(el.innerText || el.textContent || ''), 40);
    return `<${tag}${id}${cls}>${txt ? ` ${q(txt)}` : ''}`;
  }

  function composedParent(node) {
    if (!node) return null;
    if (node.parentNode) return node.parentNode;
    if (node.host) return node.host;
    return null;
  }

  function deepActiveElement(doc) {
    let root = doc || document;
    let active = root.activeElement || root.body;
    for (let i = 0; i < 6; i += 1) {
      if (!active) break;
      if (active.shadowRoot && active.shadowRoot.activeElement) {
        active = active.shadowRoot.activeElement;
        continue;
      }
      if ((active.tagName === 'IFRAME' || active.tagName === 'FRAME') && active.contentDocument && active.contentDocument.activeElement) {
        root = active.contentDocument;
        active = root.activeElement;
        continue;
      }
      break;
    }
    return active;
  }

  function closestDeep(el, selector) {
    let cur = el;
    for (let i = 0; i < 40 && cur; i += 1) {
      if (cur.nodeType === 1) {
        try {
          const hit = cur.closest(selector);
          if (hit) return hit;
        } catch {}
      }
      const parent = composedParent(cur);
      if (!parent) break;
      if (parent.nodeType === 1) cur = parent;
      else if (parent.host) cur = parent.host;
      else break;
    }
    return null;
  }

  // ---------- refs ----------
  function clearRefs() {
    refs = new Map();
    byEl = new WeakMap();
  }

  function refOf(el) {
    const current = byEl.get(el);
    if (current && refs.has(current)) return current;
    const ref = `e${nextRef}`;
    nextRef += 1;
    byEl.set(el, ref);
    refs.set(ref, el);
    if (refs.size > MAX_REFS) {
      const oldest = refs.keys().next().value;
      refs.delete(oldest);
    }
    return ref;
  }

  function resolveRef(ref) {
    const key = String(ref || '').trim();
    const el = refs.get(key);
    if (!el) {
      throw fail(`Unknown ref ${q(key)}. Refs are page-specific and reset on navigation; take a new snapshot or locate.`, 'STALE_REF');
    }
    if (!el.isConnected) {
      refs.delete(key);
      throw fail(`Ref ${key} is no longer attached to the page (DOM changed or navigated). Take a new snapshot or locate again.`, 'STALE_REF');
    }
    return el;
  }

  // ---------- names / roles / state ----------
  function nameOf(el) {
    const tag = el.tagName;
    const aria = el.getAttribute('aria-label');
    if (aria && clean(aria)) return clean(aria);
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) {
      const texts = labelledby
        .split(/\s+/)
        .map((id) => {
          try {
            const root = el.getRootNode && el.getRootNode();
            const target = (root && root.getElementById && root.getElementById(id)) || el.ownerDocument.getElementById(id);
            return target ? target.textContent || '' : '';
          } catch {
            return '';
          }
        })
        .join(' ');
      if (clean(texts)) return clean(texts);
    }
    if (el.labels && el.labels.length) {
      const txt = Array.from(el.labels).map((l) => l.innerText || l.textContent || '').join(' ');
      if (clean(txt)) return clean(txt);
    }
    if (tag === 'INPUT') {
      const type = (el.getAttribute('type') || 'text').toLowerCase();
      if (['button', 'submit', 'reset'].includes(type) && el.value) return clean(el.value);
      if (type === 'image' && el.alt) return clean(el.alt);
      const ph = el.getAttribute('placeholder');
      if (ph && clean(ph)) return clean(ph);
      const title = el.getAttribute('title');
      if (title && clean(title)) return clean(title);
      return clean(el.getAttribute('name') || '');
    }
    if (tag === 'TEXTAREA') {
      const ph = el.getAttribute('placeholder');
      if (ph && clean(ph)) return clean(ph);
      const title = el.getAttribute('title');
      if (title && clean(title)) return clean(title);
      return clean(el.getAttribute('name') || '');
    }
    if (tag === 'SELECT') {
      const title = el.getAttribute('title');
      if (title && clean(title)) return clean(title);
      const sel = el.selectedOptions && el.selectedOptions[0];
      if (sel) return clean(sel.textContent || sel.value || '');
      return clean(el.getAttribute('name') || '');
    }
    const text = clean(el.innerText || el.textContent || '');
    if (text) return text;
    const title = el.getAttribute('title');
    if (title && clean(title)) return clean(title);
    return clean(el.getAttribute('name') || el.id || '');
  }

  function dialogName(el) {
    const aria = el.getAttribute('aria-label');
    if (aria && clean(aria)) return clean(aria);
    const labelledby = el.getAttribute('aria-labelledby');
    if (labelledby) {
      const ids = labelledby.split(/\s+/);
      const txt = ids.map((id) => { try { return el.ownerDocument.getElementById(id)?.textContent || ''; } catch { return ''; } }).join(' ');
      if (clean(txt)) return clean(txt);
    }
    return '';
  }

  function roleOf(el) {
    const tag = el.tagName;
    const explicit = clean(el.getAttribute('role') || '').toLowerCase().split(/\s+/)[0];
    const type = tag === 'INPUT' ? (el.getAttribute('type') || 'text').toLowerCase() : '';
    if (explicit) {
      if (explicit === 'presentation' || explicit === 'none') return '';
      if (explicit === 'heading' || explicit === 'dialog' || explicit === 'alertdialog' || INTERACTIVE_ROLES.has(explicit)) return explicit;
      return '';
    }
    if (tag === 'A' && el.hasAttribute('href')) return 'link';
    if (tag === 'BUTTON' || tag === 'SUMMARY') return 'button';
    if (tag === 'DIALOG') return 'dialog';
    if (tag === 'INPUT') {
      if (type === 'hidden') return '';
      if (['button', 'submit', 'reset', 'image'].includes(type)) return 'button';
      if (type === 'checkbox') return 'checkbox';
      if (type === 'radio') return 'radio';
      if (type === 'range') return 'slider';
      if (type === 'number') return 'spinbutton';
      if (type === 'search') return 'searchbox';
      if (type === 'file') return 'file';
      return 'textbox';
    }
    if (tag === 'TEXTAREA') return 'textbox';
    if (tag === 'SELECT') return el.multiple || Number(el.getAttribute('size') || 0) > 1 ? 'listbox' : 'combobox';
    if (tag === 'OPTION') return 'option';
    if (/^H[1-6]$/.test(tag)) return 'heading';
    if (el.isContentEditable || el.getAttribute('contenteditable') === '' || el.getAttribute('contenteditable') === 'true') return 'textbox';
    if (el.hasAttribute('onclick') || (el.hasAttribute('tabindex') && Number(el.getAttribute('tabindex')) >= 0)) return 'clickable';
    return '';
  }

  function stateOf(el, role) {
    const parts = [];
    const tag = el.tagName;
    const type = tag === 'INPUT' ? (el.getAttribute('type') || 'text').toLowerCase() : '';
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') parts.push('disabled');
    if (el.required || el.getAttribute('aria-required') === 'true') parts.push('required');
    if (el.getAttribute('aria-invalid') === 'true') parts.push('invalid');
    if (el.readOnly) parts.push('readonly');
    if (tag === 'INPUT') {
      if (isSecretField(el)) {
        if (el.value) parts.push('value="(masked)"');
      } else if (type === 'checkbox') {
        parts.push(el.checked ? 'checked' : 'unchecked');
      } else if (type === 'radio') {
        if (el.checked) parts.push('checked');
      } else if (type === 'file') {
        const names = Array.from(el.files || []).map((f) => f.name);
        parts.push(names.length ? `files=${q(cut(names.join(', '), 80))}` : 'no file');
        if (el.accept) parts.push(`accept=${q(cut(el.accept, 60))}`);
        if (el.multiple) parts.push('multiple');
      } else {
        if (el.value) parts.push(`value=${q(cut(el.value, 80))}`);
        else if (el.placeholder) parts.push(`placeholder=${q(cut(el.placeholder, 60))}`);
      }
    } else if (tag === 'TEXTAREA') {
      if (el.value) parts.push(`value=${q(cut(el.value, 80))}`);
      else if (el.placeholder) parts.push(`placeholder=${q(cut(el.placeholder, 60))}`);
    } else if (tag === 'SELECT') {
      const sel = Array.from(el.selectedOptions || []).map((o) => clean(o.textContent || o.value)).join(', ');
      parts.push(`value=${q(cut(el.value, 60))}${sel ? ` option=${q(cut(sel, 60))}` : ''}`);
      if (el.multiple) parts.push('multiple');
    } else if (el.isContentEditable || el.getAttribute('contenteditable') === 'true' || role === 'textbox') {
      const txt = clean(el.innerText || el.textContent || '');
      if (isSecretField(el)) {
        if (txt) parts.push('value="(masked)"');
      } else if (txt) {
        parts.push(`text=${q(cut(txt, 80))}`);
      }
    }
    const expanded = el.getAttribute('aria-expanded');
    if (expanded === 'true') parts.push('expanded');
    else if (expanded === 'false') parts.push('collapsed');
    if (el.getAttribute('aria-pressed') === 'true') parts.push('pressed');
    if (el.getAttribute('aria-selected') === 'true') parts.push('selected');
    const ariaChecked = el.getAttribute('aria-checked');
    if (ariaChecked === 'true') parts.push('checked');
    else if (ariaChecked === 'mixed') parts.push('mixed');
    else if (ariaChecked === 'false' && (role === 'checkbox' || role === 'switch')) parts.push('unchecked');
    const current = el.getAttribute('aria-current');
    if (current && current !== 'false') parts.push('current');
    return parts;
  }

  // ---------- tree walking ----------
  function buildEntries({ filter = 'interactive' } = {}) {
    const out = [];
    const includeText = filter === 'all';
    let visited = 0;
    let limited = false;

    function emit(line, hay) {
      if (out.length >= MAX_ENTRIES) {
        limited = true;
        return;
      }
      out.push({ line, hay: String(hay == null ? line : hay).toLowerCase() });
    }

    function visit(root, ctx) {
      if (!root || limited) return;
      let children;
      try {
        children = root.children;
      } catch {
        return;
      }
      if (!children) return;
      for (let i = 0; i < children.length; i += 1) {
        if (limited) return;
        const el = children[i];
        visited += 1;
        if (visited > MAX_VISIT) {
          limited = true;
          return;
        }
        const tag = el.tagName;
        if (NON_TEXT_TAGS.has(tag)) continue;
        if (!isVisible(el)) continue;

        if (tag === 'IFRAME' || tag === 'FRAME') {
          const r = getRect(el) || { left: 0, top: 0, width: 0, height: 0 };
          const frameName = clean(el.getAttribute('title') || el.getAttribute('aria-label') || el.getAttribute('name') || '');
          let doc = null;
          try {
            doc = el.contentDocument;
          } catch {
            doc = null;
          }
          if (doc && doc.body) {
            emit(`[iframe] ${q(frameName || 'same-origin frame')} (same-origin; elements below are inside it)`);
            visit(doc.body, { inInteractive: ctx.inInteractive, frame: true });
          } else {
            let srcHint = '';
            try {
              const u = new URL(el.src || '', location.href);
              const hp = `${u.host}${u.pathname === '/' ? '' : u.pathname}`;
              if (hp) srcHint = ` ${cut(hp, 80)}`;
            } catch {}
            emit(`[iframe] iframe${frameName ? ` ${q(cut(frameName, 60))}` : ''} (cross-origin${srcHint}) at (${Math.round(r.left)},${Math.round(r.top)}) ${Math.round(r.width)}x${Math.round(r.height)} — inner elements are not in the snapshot and cannot be DOM-clicked; open the frame URL in its own tab or ask the user to handle it`);
          }
          continue;
        }

        const role = roleOf(el);
        const r = getRect(el) || { left: 0, top: 0, right: 0, bottom: 0, width: 0, height: 0 };
        const view = viewOf(el);
        const inViewport = r.bottom >= 0 && r.top <= view.innerHeight && r.right >= 0 && r.left <= view.innerWidth;
        const isHeading = role === 'heading';
        const isDialog = role === 'dialog' || role === 'alertdialog';
        const isInteractive = Boolean(role) && !isHeading && !isDialog;

        if (isHeading) {
          const name = cut(nameOf(el), 120);
          if (name) {
            const lvl = Math.min(6, Math.max(1, Number(el.getAttribute('aria-level')) || Number(tag[1]) || 2));
            emit(`${'#'.repeat(lvl)} ${name}`);
          }
        } else if (isDialog) {
          emit(`[dialog] ${q(cut(dialogName(el) || 'dialog', 80))}`);
        } else if (isInteractive) {
          const ref = refOf(el);
          const name = cut(nameOf(el), 100);
          const states = stateOf(el, role);
          if (!inViewport) states.push('offscreen');
          const extra = `${el.id || ''} ${el.getAttribute('name') || ''} ${el.getAttribute('placeholder') || ''} ${el.getAttribute('title') || ''} ${cut(el.getAttribute('href') || '', 160)}`;
          emit(`[${ref}] ${role}${name ? ` ${q(name)}` : ''}${states.length ? ` (${states.join(', ')})` : ''}`, `${role} ${name} ${states.join(' ')} ${extra}`);
        } else if (includeText && !ctx.inInteractive) {
          let own = '';
          for (const node of el.childNodes) if (node.nodeType === 3) own += node.textContent || '';
          own = clean(own);
          if (own.length >= 2) {
            const ref = refOf(el);
            emit(`[${ref}] text ${q(cut(own, 200))}`);
          }
        }

        const nativeInteractive = isInteractive && ['BUTTON', 'A', 'INPUT', 'SELECT', 'TEXTAREA', 'OPTION'].includes(tag);
        const nextCtx = { inInteractive: ctx.inInteractive || nativeInteractive, frame: ctx.frame };
        if (el.shadowRoot) visit(el.shadowRoot, nextCtx);
        visit(el, nextCtx);
      }
    }

    if (document.documentElement) visit(document.documentElement, { inInteractive: false, frame: false });
    return { entries: out, limited };
  }

  // ---------- text extraction ----------
  function normalizeExtracted(raw) {
    let text = String(raw || '').replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ');
    text = text
      .split('\n')
      .map((line) => line.replace(/[ \t\f\v]+/g, ' ').trim())
      .join('\n');
    text = text.replace(/\n{3,}/g, '\n\n');
    return text.trim();
  }

  function collectText(node, out, opts, depth = 0) {
    if (!node || depth > 80) return;
    if (node.nodeType === 3) {
      out.push(node.textContent || '');
      return;
    }
    if (node.nodeType === 9) {
      collectText(node.body || node.documentElement, out, opts, depth + 1);
      return;
    }
    if (node.nodeType === 11) {
      for (const child of node.childNodes) collectText(child, out, opts, depth + 1);
      return;
    }
    if (node.nodeType !== 1) return;
    const el = node;
    const tag = el.tagName;
    if (NON_TEXT_TAGS.has(tag) || tag === 'CANVAS' || tag === 'OBJECT' || tag === 'EMBED' || tag === 'AUDIO' || tag === 'VIDEO' || tag === 'MAP' || tag === 'AREA') return;
    if (!isVisible(el)) return;
    if (tag === 'BR') {
      out.push('\n');
      return;
    }
    if (tag === 'IMG') {
      const alt = clean(el.getAttribute('alt') || '');
      if (alt && alt.length <= 300) out.push(` [image: ${alt}] `);
      return;
    }
    if (tag === 'IFRAME' || tag === 'FRAME') {
      const r = getRect(el) || { width: 0, height: 0 };
      if (r.width < 80 || r.height < 40) return;
      const title = clean(el.getAttribute('title') || el.getAttribute('aria-label') || el.getAttribute('name') || '');
      let doc = null;
      try {
        doc = el.contentDocument;
      } catch {
        doc = null;
      }
      if (doc && doc.body) {
        out.push(`\n\n[iframe${title ? `: ${title}` : ''}]\n`);
        collectText(doc.body, out, opts, depth + 1);
        out.push('\n');
      } else if (r.width >= 200 && r.height >= 100) {
        out.push(`\n[cross-origin iframe${title ? `: ${title}` : ''} — content not readable by the extension]\n`);
      }
      return;
    }
    const isBlock = BLOCK_TAGS.has(tag);
    const isCell = tag === 'TD' || tag === 'TH';
    const isOption = tag === 'OPTION';
    if (isBlock) out.push('\n');
    if (isOption) {
      out.push(' ');
      for (const child of el.childNodes) collectText(child, out, opts, depth + 1);
      out.push(' ');
      return;
    }
    if (el.shadowRoot) {
      for (const child of el.shadowRoot.childNodes) collectText(child, out, opts, depth + 1);
    }
    for (const child of el.childNodes) collectText(child, out, opts, depth + 1);
    if (isCell) out.push(' | ');
    if (isBlock) out.push('\n');
  }

  function extractAllText() {
    const out = [];
    collectText(document.body || document.documentElement, out, {});
    return normalizeExtracted(out.join(''));
  }

  function chooseTextRoot() {
    const bodyText = extractAllText();
    const candidates = [];
    for (const sel of ['main', '[role="main"]']) {
      for (const el of document.querySelectorAll(sel)) if (isVisible(el)) candidates.push(el);
    }
    const articles = Array.from(document.querySelectorAll('article')).filter((el) => isVisible(el));
    const pick = (el) => {
      const out = [];
      collectText(el, out, {});
      return normalizeExtracted(out.join(''));
    };
    const mainEl = candidates.find((el) => pick(el).length >= 100);
    if (mainEl) {
      const t = pick(mainEl);
      if (t.length >= 200 && (bodyText.length < 3000 || t.length >= bodyText.length * 0.35)) return { root: mainEl, text: t, whole: bodyText };
    }
    let bestArticle = null;
    let bestLen = 0;
    for (const el of articles) {
      const t = pick(el);
      if (t.length > bestLen) {
        bestLen = t.length;
        bestArticle = el;
      }
    }
    if (bestArticle && bestLen >= 200 && (bodyText.length < 3000 || bestLen >= bodyText.length * 0.35)) {
      return { root: bestArticle, text: pick(bestArticle), whole: bodyText };
    }
    return { root: document.body, text: bodyText, whole: bodyText };
  }

  function escapeRegExp(s) {
    return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  }

  // ---------- field helpers ----------
  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : el.tagName === 'SELECT' ? HTMLSelectElement.prototype : HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value);
    else el.value = value;
  }

  function fireInput(el, inputType = 'insertText', data = null) {
    const view = viewOf(el);
    let ev;
    try {
      ev = new view.InputEvent('input', { bubbles: true, composed: true, inputType, data });
    } catch {
      ev = new view.Event('input', { bubbles: true, composed: true });
    }
    el.dispatchEvent(ev);
  }

  function fireChange(el) {
    const view = viewOf(el);
    el.dispatchEvent(new view.Event('change', { bubbles: true }));
  }

  function isSecretField(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.tagName === 'INPUT' && (el.getAttribute('type') || 'text').toLowerCase() === 'password') return true;
    const ac = clean(el.getAttribute('autocomplete') || '').toLowerCase();
    if (/(^|\s)(current-password|new-password|one-time-code)(\s|$)/.test(ac)) return true;
    const hint = clean([
      el.getAttribute('name'),
      el.getAttribute('id'),
      el.getAttribute('placeholder'),
      el.getAttribute('aria-label'),
      el.getAttribute('autocomplete'),
    ].filter(Boolean).join(' ')).toLowerCase();
    return /(one[-_ ]?time|otp|totp|2fa|mfa|verif(y|ication)[-_ ]?code|sms[-_ ]?code|auth[-_ ]?code|security[-_ ]?code|验证码|校验码|动态码|短信码)/.test(hint);
  }

  function fieldKind(el) {
    if (!el || el.nodeType !== 1) return 'other';
    const tag = el.tagName;
    const type = tag === 'INPUT' ? (el.getAttribute('type') || 'text').toLowerCase() : '';
    if (tag === 'INPUT') {
      if (type === 'file') return 'file';
      if (type === 'checkbox' || type === 'radio') return 'toggle';
      if (['hidden', 'button', 'submit', 'reset', 'image', 'range', 'color'].includes(type)) return 'other';
      return 'text';
    }
    if (tag === 'TEXTAREA') return 'text';
    if (tag === 'SELECT') return 'select';
    if (el.isContentEditable || el.getAttribute('contenteditable') === 'true' || el.getAttribute('contenteditable') === '') return 'editable';
    const role = (el.getAttribute('role') || '').toLowerCase();
    if (role === 'checkbox' || role === 'switch' || role === 'radio') return 'toggle';
    return 'other';
  }

  function focusField(el) {
    try {
      el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' });
    } catch {}
    try {
      el.focus({ preventScroll: true });
    } catch {
      try {
        el.focus();
      } catch {}
    }
  }

  function insertIntoEditable(el, text, { clear = false, mode = 'type' } = {}) {
    const doc = el.ownerDocument;
    const view = viewOf(el);
    el.focus({ preventScroll: true });
    if (mode === 'set') {
      el.textContent = text;
      fireInput(el, 'insertReplacementText', text);
      return;
    }
    if (clear) {
      el.textContent = '';
      fireInput(el, 'deleteContentBackward', null);
    }
    if (!text) return;
    let inserted = false;
    try {
      const range = doc.createRange();
      range.selectNodeContents(el);
      range.collapse(false);
      const sel = view.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      inserted = doc.execCommand('insertText', false, text);
    } catch {
      inserted = false;
    }
    if (!inserted) {
      el.textContent = `${el.textContent || ''}${text}`;
      fireInput(el, 'insertText', text);
    }
  }

  function insertTextIntoField(el, text, clear) {
    focusField(el);
    const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
    const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
    const apply = (v) => {
      if (setter) setter.call(el, v);
      else el.value = v;
    };
    if (clear) {
      apply(text);
      try {
        el.setSelectionRange(text.length, text.length);
      } catch {}
      fireInput(el, text ? 'insertText' : 'deleteContentBackward', text || null);
      fireChange(el);
      return el.value;
    }
    const cur = el.value;
    const start = Number.isInteger(el.selectionStart) ? el.selectionStart : cur.length;
    const end = Number.isInteger(el.selectionEnd) ? el.selectionEnd : cur.length;
    apply(cur.slice(0, start) + text + cur.slice(end));
    try {
      el.setSelectionRange(start + text.length, start + text.length);
    } catch {}
    fireInput(el, 'insertText', text);
    fireChange(el);
    return el.value;
  }

  // ---------- snapshot / locate / read_text / wait ----------
  function opPing() {
    return { pong: true, version: VERSION, url: location.href, title: document.title };
  }

  function opSnapshot(args) {
    const filter = args.filter === 'all' ? 'all' : 'interactive';
    const maxChars = Math.max(500, Math.min(60000, Number(args.maxChars) || 25000));
    const { entries, limited } = buildEntries({ filter });
    let text = '';
    let truncated = limited;
    let count = 0;
    for (const e of entries) {
      if (text.length + e.line.length + 1 > maxChars) {
        truncated = true;
        break;
      }
      text += `${e.line}\n`;
      count += 1;
    }
    if (count === 0) {
      text = '(nothing interactive found — the page may still be loading, be empty, or contain only canvas/graphics; try wait_for, read_text or screenshot)\n';
    }
    return {
      url: location.href,
      title: document.title,
      vw: innerWidth,
      vh: innerHeight,
      sy: Math.round(scrollY),
      sh: document.documentElement ? document.documentElement.scrollHeight : 0,
      truncated,
      count,
      text,
    };
  }

  function opLocate(args) {
    const toks = clean(args.query).toLowerCase().split(/\s+/).filter(Boolean);
    const limit = Math.max(1, Math.min(50, Number(args.limit) || 30));
    const { entries } = buildEntries({ filter: 'all' });
    const hits = entries.filter((e) => /^\[e\d+\]/.test(e.line) && toks.every((t) => e.hay.includes(t)));
    let hidden = [];
    if (!hits.length) {
      const candidates = Array.from(document.querySelectorAll('button,a[href],[role="button"],[role="menuitem"],[role="link"],input[type="submit"],input[type="button"]'));
      hidden = candidates
        .filter((el) => {
          const hay = clean(`${el.getAttribute('aria-label') || ''} ${el.getAttribute('title') || ''} ${el.textContent || ''} ${el.value || ''}`).toLowerCase();
          return toks.every((t) => hay.includes(t)) && !isVisible(el);
        })
        .slice(0, 3)
        .map((el) => cut(clean(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent || el.value || ''), 60));
    }
    return { count: hits.length, text: hits.slice(0, limit).map((e) => e.line).join('\n'), hidden };
  }

  function opReadText(args) {
    const maxChars = Math.max(500, Math.min(60000, Number(args.maxChars) || 30000));
    const url = location.href;
    const title = document.title;
    if (args.find != null && String(args.find).trim()) {
      const context = Math.max(20, Math.min(400, Number(args.context) || 160));
      const whole = extractAllText();
      const alts = String(args.find).split('|').map((s) => s.trim()).filter(Boolean);
      if (!alts.length) throw fail('find is empty');
      let re;
      try {
        re = new RegExp(alts.map(escapeRegExp).join('|'), 'gi');
      } catch (e) {
        throw fail(`Invalid find pattern: ${e?.message || e}`);
      }
      const snippets = [];
      let total = 0;
      let match;
      while ((match = re.exec(whole)) !== null) {
        total += 1;
        if (snippets.length < 20) {
          const start = Math.max(0, match.index - context);
          const end = Math.min(whole.length, match.index + match[0].length + context);
          snippets.push(clean(whole.slice(start, end)));
        }
        if (match[0].length === 0) re.lastIndex += 1;
        if (total > 500) break;
      }
      return { url, title, mode: 'find', total, snippets, wholeChars: whole.length };
    }
    const { text, whole } = chooseTextRoot();
    const totalChars = text.length;
    const shown = text.length > maxChars ? text.slice(0, maxChars) : text;
    return { url, title, mode: 'text', text: shown, totalChars, wholeChars: whole.length, truncated: text.length > maxChars };
  }

  async function opWaitFor(args) {
    const timeout = Math.max(200, Math.min(110000, Number(args.timeoutMs) || 15000));
    const wantText = args.text != null ? clean(args.text).toLowerCase() : '';
    const selector = args.selector != null ? String(args.selector) : '';
    const gone = args.gone === true;
    if (!wantText && !selector) throw fail('Provide text or selector.');
    if (selector) {
      try {
        document.querySelector(selector);
      } catch (e) {
        throw fail(`Invalid CSS selector: ${selector}`);
      }
    }
    const parts = [];
    if (wantText) parts.push(`text ${q(cut(args.text, 80))}`);
    if (selector) parts.push(`selector ${q(cut(selector, 80))}`);
    const description = `${gone ? 'disappearance of ' : ''}${parts.join(' and ')}`;
    const start = Date.now();
    const check = () => {
      let hasSel = true;
      if (selector) hasSel = Boolean(document.querySelector(selector));
      let hasText = true;
      if (wantText) hasText = clean(extractAllText()).toLowerCase().includes(wantText);
      if (selector && wantText) return gone ? !hasSel && !hasText : hasSel && hasText;
      if (selector) return gone ? !hasSel : hasSel;
      return gone ? !hasText : hasText;
    };
    for (;;) {
      if (check()) return { found: true, elapsedMs: Date.now() - start, description };
      if (Date.now() - start >= timeout) return { found: false, elapsedMs: Date.now() - start, description };
      await sleep(200);
    }
  }

  // ---------- click / hover ----------
  function deepElementFromPoint(doc, x, y) {
    if (!doc || typeof doc.elementFromPoint !== 'function') return null;
    let el = null;
    try {
      el = doc.elementFromPoint(x, y);
    } catch {
      return null;
    }
    for (let i = 0; i < 20 && el && el.shadowRoot; i += 1) {
      let inner = null;
      try {
        inner = el.shadowRoot.elementFromPoint(x, y);
      } catch {}
      if (!inner || inner === el) break;
      el = inner;
    }
    return el;
  }

  function elementAtPoint(x, y) {
    let doc = document;
    let px = x;
    let py = y;
    for (let depth = 0; depth < 8; depth += 1) {
      const el = deepElementFromPoint(doc, px, py);
      if (!el) return { el: null, x: px, y: py };
      if (el.tagName === 'IFRAME' || el.tagName === 'FRAME') {
        let childDoc = null;
        try {
          childDoc = el.contentDocument;
        } catch {
          childDoc = null;
        }
        if (!childDoc || !childDoc.documentElement) return { el, crossOrigin: true, x: px, y: py };
        const r = el.getBoundingClientRect();
        px = px - r.left - el.clientLeft;
        py = py - r.top - el.clientTop;
        doc = childDoc;
        continue;
      }
      return { el, x: px, y: py };
    }
    return { el: null, x: px, y: py };
  }

  function ensureInView(el) {
    let r = getRect(el);
    if (!r) throw fail('Element has no layout box.');
    const view = viewOf(el);
    const clipped = (() => {
      for (let p = el.parentElement; p && p !== el.ownerDocument.body; p = p.parentElement) {
        const cs = view.getComputedStyle(p);
        if (!/(auto|scroll|hidden)/.test(`${cs.overflowY}${cs.overflowX}`)) continue;
        if (p.scrollHeight <= p.clientHeight + 1 && p.scrollWidth <= p.clientWidth + 1) continue;
        const pr = p.getBoundingClientRect();
        if (r.top < pr.top - 1 || r.bottom > pr.bottom + 1 || r.left < pr.left - 1 || r.right > pr.right + 1) return true;
      }
      return false;
    })();
    if (r.top < 0 || r.left < 0 || r.bottom > view.innerHeight || r.right > view.innerWidth || clipped) {
      try {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' });
      } catch {}
      r = getRect(el) || r;
    }
    return r;
  }

  function firePointer(el, type, x, y, opts = {}) {
    const view = viewOf(el);
    const Ctor = view.PointerEvent || view.MouseEvent;
    if (!Ctor) return;
    try {
      el.dispatchEvent(
        new Ctor(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          view,
          clientX: x,
          clientY: y,
          button: opts.button ?? 0,
          buttons: opts.buttons ?? 1,
          pointerId: 1,
          pointerType: 'mouse',
          isPrimary: true,
        }),
      );
    } catch {}
  }

  function fireMouse(el, type, x, y, opts = {}) {
    const view = viewOf(el);
    const Ctor = view.MouseEvent;
    if (!Ctor) return;
    try {
      el.dispatchEvent(
        new Ctor(type, {
          bubbles: true,
          cancelable: true,
          composed: true,
          view,
          clientX: x,
          clientY: y,
          button: opts.button ?? 0,
          buttons: opts.buttons ?? 0,
          detail: opts.detail ?? 1,
        }),
      );
    } catch {}
  }

  function performClick(el, { button = 'left', double = false, force = false } = {}) {
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') throw fail(`${describe(el)} is disabled and cannot be clicked.`);
    const r = ensureInView(el);
    const x = r.left + r.width / 2;
    const y = r.top + r.height / 2;
    const doc = el.ownerDocument;
    const hit = deepElementFromPoint(doc, x, y);
    const covered = Boolean(hit && !related(hit, el));
    if (covered && !force) {
      throw fail(`${describe(el)} is covered by ${describe(hit)} at (${Math.round(x)},${Math.round(y)}). Take a new snapshot/locate, scroll it into view, or retry click with force=true to use a DOM click.`);
    }
    const anchor = closestDeep(el, 'a[href]');
    let restoreTarget = null;
    if (anchor && ['_blank', '_new'].includes((anchor.getAttribute('target') || '').toLowerCase())) {
      restoreTarget = anchor.getAttribute('target');
      anchor.setAttribute('target', '_self');
    }
    const btnCode = button === 'middle' ? 1 : button === 'right' ? 2 : 0;
    firePointer(el, 'pointerover', x, y, { button: btnCode, buttons: 0 });
    firePointer(el, 'pointerenter', x, y, { button: btnCode, buttons: 0 });
    fireMouse(el, 'mouseover', x, y, { button: btnCode, buttons: 0 });
    fireMouse(el, 'mouseenter', x, y, { button: btnCode, buttons: 0 });
    fireMouse(el, 'mousemove', x, y, { button: btnCode, buttons: 0 });
    if (button === 'left') {
      firePointer(el, 'pointerdown', x, y, { button: 0, buttons: 1 });
      fireMouse(el, 'mousedown', x, y, { button: 0, buttons: 1 });
      try {
        if (typeof el.focus === 'function') el.focus({ preventScroll: true });
      } catch {}
      firePointer(el, 'pointerup', x, y, { button: 0, buttons: 0 });
      fireMouse(el, 'mouseup', x, y, { button: 0, buttons: 0 });
      if (typeof el.click === 'function') el.click();
      else fireMouse(el, 'click', x, y, { button: 0, buttons: 0 });
      if (double) {
        fireMouse(el, 'click', x, y, { button: 0, buttons: 0, detail: 2 });
        fireMouse(el, 'dblclick', x, y, { button: 0, buttons: 0, detail: 2 });
      }
    } else if (button === 'right') {
      fireMouse(el, 'mousedown', x, y, { button: 2, buttons: 2 });
      fireMouse(el, 'mouseup', x, y, { button: 2, buttons: 0 });
      fireMouse(el, 'contextmenu', x, y, { button: 2, buttons: 0 });
    } else {
      fireMouse(el, 'mousedown', x, y, { button: 1, buttons: 4 });
      fireMouse(el, 'mouseup', x, y, { button: 1, buttons: 0 });
      fireMouse(el, 'auxclick', x, y, { button: 1, buttons: 0 });
    }
    if (restoreTarget !== null) {
      setTimeout(() => {
        try {
          anchor.setAttribute('target', restoreTarget);
        } catch {}
      }, 1000);
    }
    return { x: Math.round(x), y: Math.round(y), covered, note: covered ? `(forced DOM click through ${describe(hit)})` : '' };
  }

  function opClick(args) {
    let el;
    let refLabel = '';
    if (args.ref != null) {
      el = resolveRef(args.ref);
      refLabel = String(args.ref);
    } else {
      const x = Number(args.x);
      const y = Number(args.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw fail('Provide ref, or x and y.');
      const hit = elementAtPoint(x, y);
      if (!hit.el) throw fail(`No element at (${Math.round(x)},${Math.round(y)}).`);
      if (hit.crossOrigin) throw fail(`(${Math.round(x)},${Math.round(y)}) is inside a cross-origin iframe that the extension cannot click with DOM events. Use the user handover (need_human) for that step.`);
      el = hit.el;
    }
    const button = ['left', 'right', 'middle'].includes(args.button) ? args.button : 'left';
    const res = performClick(el, { button, double: args.double === true, force: args.force === true });
    const role = roleOf(el) || el.tagName.toLowerCase();
    const name = cut(nameOf(el), 60);
    const desc = `${refLabel || `(${res.x},${res.y})`} ${role}${name ? ` ${q(name)}` : ''}`;
    return { ...res, desc };
  }

  function opHover(args) {
    let el;
    let px;
    let py;
    if (args.ref != null) {
      el = resolveRef(args.ref);
      const r = ensureInView(el);
      px = r.left + r.width / 2;
      py = r.top + r.height / 2;
    } else {
      const x = Number(args.x);
      const y = Number(args.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) throw fail('Provide ref, or x and y.');
      const hit = elementAtPoint(x, y);
      if (!hit.el) throw fail(`No element at (${Math.round(x)},${Math.round(y)}).`);
      if (hit.crossOrigin) throw fail('Coordinates are over a cross-origin iframe; only its outer frame can be hovered.');
      el = hit.el;
      px = hit.x;
      py = hit.y;
    }
    firePointer(el, 'pointerover', px, py, { buttons: 0 });
    firePointer(el, 'pointerenter', px, py, { buttons: 0 });
    fireMouse(el, 'mouseover', px, py, { buttons: 0 });
    fireMouse(el, 'mouseenter', px, py, { buttons: 0 });
    fireMouse(el, 'mousemove', px, py, { buttons: 0 });
    return { x: Math.round(px), y: Math.round(py), desc: describe(el) };
  }

  // ---------- keyboard ----------
  function activeElement() {
    const active = deepActiveElement(document);
    if (active && active !== document.body && active !== document.documentElement) return active;
    return document.body || document.documentElement;
  }

  function isMacPlatform() {
    try {
      return /Mac/i.test(navigator.platform || navigator.userAgent || '');
    } catch {
      return false;
    }
  }

  const KEY_CODES = {
    Enter: 13, Tab: 9, Escape: 27, Backspace: 8, Delete: 46, ' ': 32, ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39,
    ArrowDown: 40, Home: 36, End: 35, PageUp: 33, PageDown: 34, Shift: 16, Control: 17, Alt: 18, Meta: 91,
    CapsLock: 20, Insert: 45, ContextMenu: 93, F1: 112, F2: 113, F3: 114, F4: 115, F5: 116, F6: 117, F7: 118,
    F8: 119, F9: 120, F10: 121, F11: 122, F12: 123,
  };

  function normalizeKeyName(raw) {
    const k = String(raw || '');
    const lower = k.toLowerCase();
    if (lower === 'enter' || lower === 'return') return 'Enter';
    if (lower === 'tab') return 'Tab';
    if (lower === 'escape' || lower === 'esc') return 'Escape';
    if (lower === 'backspace') return 'Backspace';
    if (lower === 'delete' || lower === 'del') return 'Delete';
    if (lower === 'space' || lower === 'spacebar') return ' ';
    if (lower === 'up' || lower === 'arrowup') return 'ArrowUp';
    if (lower === 'down' || lower === 'arrowdown') return 'ArrowDown';
    if (lower === 'left' || lower === 'arrowleft') return 'ArrowLeft';
    if (lower === 'right' || lower === 'arrowright') return 'ArrowRight';
    if (lower === 'pageup' || lower === 'pgup') return 'PageUp';
    if (lower === 'pagedown' || lower === 'pgdn') return 'PageDown';
    if (lower === 'home') return 'Home';
    if (lower === 'end') return 'End';
    if (/^f([1-9]|1[0-2])$/.test(lower)) return lower.toUpperCase();
    if (k.length === 1) return k;
    return k.charAt(0).toUpperCase() + k.slice(1);
  }

  function keyCodeOf(key) {
    if (KEY_CODES[key] != null) return KEY_CODES[key];
    if (key.length === 1) return key.toUpperCase().charCodeAt(0);
    return 0;
  }

  function codeOf(key) {
    if (key === ' ') return 'Space';
    if (key.length === 1) {
      if (/[a-z]/i.test(key)) return `Key${key.toUpperCase()}`;
      if (/[0-9]/.test(key)) return `Digit${key}`;
    }
    return key;
  }

  function dispatchKeyEvent(target, type, key, modifiers = {}) {
    if (!target || typeof target.dispatchEvent !== 'function') return true;
    const view = viewOf(target);
    const code = keyCodeOf(key);
    let ev;
    try {
      ev = new view.KeyboardEvent(type, {
        key,
        code: codeOf(key),
        keyCode: code,
        which: code,
        bubbles: true,
        cancelable: true,
        composed: true,
        view,
        ctrlKey: Boolean(modifiers.ctrlKey),
        metaKey: Boolean(modifiers.metaKey),
        altKey: Boolean(modifiers.altKey),
        shiftKey: Boolean(modifiers.shiftKey),
      });
    } catch {
      ev = new view.Event(type, { bubbles: true, cancelable: true, composed: true });
    }
    return target.dispatchEvent(ev);
  }

  function getTabbables() {
    const selector = 'a[href], button, input:not([type="hidden"]), select, textarea, iframe, [tabindex], [contenteditable=""], [contenteditable="true"], summary, audio[controls], video[controls]';
    const list = Array.from(document.querySelectorAll(selector));
    return list.filter((el) => !el.disabled && el.tabIndex >= 0 && isVisible(el) && el.getAttribute('aria-hidden') !== 'true');
  }

  function moveFocus(backward) {
    const list = getTabbables();
    if (!list.length) return null;
    const active = deepActiveElement(document);
    let idx = list.indexOf(active);
    if (idx < 0) {
      // active element may be inside a same-origin iframe / shadow root; try to match by containment
      idx = list.findIndex((el) => el.contains(active) || (active && active.ownerDocument !== document && el.tagName === 'IFRAME'));
    }
    let next;
    if (backward) next = idx <= 0 ? list[list.length - 1] : list[idx - 1];
    else next = idx < 0 || idx >= list.length - 1 ? list[0] : list[idx + 1];
    try {
      next.focus({ preventScroll: false });
    } catch {}
    return next;
  }

  function implicitSubmit(el) {
    const target = el && el.nodeType === 1 ? el : null;
    if (target) {
      if (target.tagName === 'BUTTON' || (target.tagName === 'INPUT' && ['submit', 'button', 'image'].includes((target.type || '').toLowerCase()))) {
        if (!target.disabled) {
          target.click();
          return 'clicked button';
        }
        return null;
      }
      if (target.tagName === 'A' && target.hasAttribute('href')) {
        target.click();
        return 'followed link';
      }
      const roleBtn = target.closest && target.closest('[role="button"], [role="link"]');
      if (roleBtn && !target.closest('form')) {
        roleBtn.click();
        return 'clicked widget';
      }
    }
    let form = null;
    if (target) {
      if (target.form) form = target.form;
      else if (target.closest) form = target.closest('form');
    }
    if (!form) return null;
    let submitter = null;
    try {
      submitter = form.querySelector('button:not([type]), button[type="submit"]') || form.querySelector('input[type="submit"], input[type="image"]');
    } catch {}
    if (submitter && submitter.disabled) submitter = null;
    try {
      if (typeof form.requestSubmit === 'function') {
        form.requestSubmit(submitter || undefined);
        return 'submitted form';
      }
    } catch (e) {
      if (submitter) {
        submitter.click();
        return 'clicked submit button';
      }
      throw e;
    }
    if (submitter) {
      submitter.click();
      return 'clicked submit button';
    }
    form.submit();
    return 'submitted form';
  }

  function submitFrom(el) {
    const canceled = !dispatchKeyEvent(el, 'keydown', 'Enter', {});
    dispatchKeyEvent(el, 'keypress', 'Enter', {});
    dispatchKeyEvent(el, 'keyup', 'Enter', {});
    if (canceled) return { handledByPage: true };
    return { handledByPage: false, action: implicitSubmit(el) };
  }

  function deleteAtCaret(el, forward) {
    if (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA') {
      const start = Number.isInteger(el.selectionStart) ? el.selectionStart : el.value.length;
      const end = Number.isInteger(el.selectionEnd) ? el.selectionEnd : start;
      let from;
      let to;
      if (start !== end) {
        from = start;
        to = end;
      } else if (forward) {
        from = start;
        to = Math.min(el.value.length, start + 1);
      } else {
        from = Math.max(0, start - 1);
        to = start;
      }
      if (from === to) return false;
      setNativeValue(el, el.value.slice(0, from) + el.value.slice(to));
      try {
        el.setSelectionRange(from, from);
      } catch {}
      fireInput(el, forward ? 'deleteContentForward' : 'deleteContentBackward', null);
      fireChange(el);
      return true;
    }
    if (el.isContentEditable) {
      try {
        return el.ownerDocument.execCommand(forward ? 'forwardDelete' : 'delete', false);
      } catch {
        return false;
      }
    }
    return false;
  }

  function moveCaret(el, key, modifiers) {
    if (!(el.tagName === 'INPUT' || el.tagName === 'TEXTAREA')) return false;
    if (modifiers.ctrlKey || modifiers.metaKey || modifiers.altKey) {
      if (key === 'Home') {
        el.setSelectionRange(0, 0);
        return true;
      }
      if (key === 'End') {
        el.setSelectionRange(el.value.length, el.value.length);
        return true;
      }
      return false;
    }
    const len = el.value.length;
    let start = Number.isInteger(el.selectionStart) ? el.selectionStart : len;
    let end = Number.isInteger(el.selectionEnd) ? el.selectionEnd : len;
    if (key === 'ArrowLeft') {
      const pos = start !== end ? start : Math.max(0, start - 1);
      el.setSelectionRange(pos, pos);
      return true;
    }
    if (key === 'ArrowRight') {
      const pos = start !== end ? end : Math.min(len, end + 1);
      el.setSelectionRange(pos, pos);
      return true;
    }
    if (key === 'Home') {
      el.setSelectionRange(0, 0);
      return true;
    }
    if (key === 'End') {
      el.setSelectionRange(len, len);
      return true;
    }
    return false;
  }

  function selectAllInScope(active) {
    if (active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') && typeof active.select === 'function') {
      active.focus();
      active.select();
      return 'field';
    }
    try {
      const range = document.createRange();
      range.selectNodeContents(document.body);
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      return 'page';
    } catch {
      return 'none';
    }
  }

  function scrollWindowBy(dx, dy) {
    const beforeX = window.scrollX;
    const beforeY = window.scrollY;
    window.scrollBy(dx, dy);
    if (window.scrollX === beforeX && window.scrollY === beforeY) {
      const scroller = getScroller();
      if (scroller && scroller !== document.scrollingElement) scroller.scrollBy(dx, dy);
    }
  }

  function performKeyChord(key, mods, notes) {
    const active = activeElement();
    const target = active || document.body;
    const lower = key.toLowerCase();
    const mod = mods.ctrlKey || mods.metaKey;
    const canceled = !dispatchKeyEvent(target, 'keydown', key, mods);
    const isPrintable = key.length === 1 && !mod && !mods.altKey;
    if (!canceled && (isPrintable || key === 'Enter')) dispatchKeyEvent(target, 'keypress', key, mods);
    dispatchKeyEvent(target, 'keyup', key, mods);
    if (canceled) {
      notes.push(`"${key}" was handled by the page`);
      return;
    }

    if (mod && lower === 'a' && !mods.altKey) {
      const where = selectAllInScope(active);
      notes.push(where === 'page' ? 'selected all page text' : where === 'field' ? 'selected all text in the focused field' : 'could not select all');
      return;
    }
    if (mod && ['c', 'x', 'v'].includes(lower)) {
      notes.push(`clipboard shortcut ${key} is not supported by this Firefox extension`);
      return;
    }
    if (key === 'Tab') {
      const next = moveFocus(mods.shiftKey);
      notes.push(next ? `focus moved to ${describe(next)}` : 'no focusable element to move to');
      return;
    }
    if (key === 'Escape') {
      notes.push('pressed Escape');
      return;
    }
    const editable = active && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA' || active.isContentEditable);
    if (editable && isSecretField(active) && (isPrintable || key === 'Backspace' || key === 'Delete' || key === ' ')) {
      notes.push('NEEDS_HUMAN: password / one-time-code fields cannot be edited by the agent; call need_human');
      return;
    }
    if (key === 'Enter') {
      if (editable && (active.tagName === 'TEXTAREA' || active.isContentEditable) && !mod && !mods.altKey) {
        if (active.tagName === 'TEXTAREA') {
          insertTextIntoField(active, '\n', false);
        } else {
          insertIntoEditable(active, '\n', { clear: false, mode: 'type' });
        }
        notes.push('inserted newline');
        return;
      }
      const action = implicitSubmit(active);
      if (action) notes.push(action);
      return;
    }
    if (key === ' ' && !editable) {
      const clickable = active && (active.tagName === 'BUTTON' || active.tagName === 'SUMMARY' || (active.tagName === 'INPUT' && ['button', 'submit', 'reset', 'checkbox', 'radio', 'image'].includes((active.type || '').toLowerCase())) || (active.tagName === 'A' && active.hasAttribute('href')) || /^(button|checkbox|switch|tab|menuitem|menuitemcheckbox|menuitemradio|radio|link)$/.test((active.getAttribute && active.getAttribute('role')) || ''));
      if (clickable) {
        active.click();
        notes.push('activated focused control with Space');
      } else {
        scrollWindowBy(0, Math.round(window.innerHeight * 0.85));
        notes.push('scrolled down');
      }
      return;
    }
    if ((key === 'Backspace' || key === 'Delete') && !mod && !mods.altKey) {
      if (editable) {
        const ok = deleteAtCaret(active, key === 'Delete');
        notes.push(ok ? `deleted ${key === 'Delete' ? 'forward' : 'backward'}` : 'nothing to delete');
      } else {
        notes.push('ignored (focus is not in an editable field; page back navigation is not triggered)');
      }
      return;
    }
    if (['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown'].includes(key)) {
      if (editable && (key === 'ArrowLeft' || key === 'ArrowRight' || key === 'Home' || key === 'End') && (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA')) {
        moveCaret(active, key, mods);
        return;
      }
      if (editable && active.tagName === 'INPUT') {
        if (key === 'ArrowUp' || key === 'ArrowDown') {
          notes.push('arrow keys inside inputs are delivered to the page only');
          return;
        }
      }
      if (editable) {
        notes.push('arrow keys inside editable fields are delivered to the page only');
        return;
      }
      let dx = 0;
      let dy = 0;
      if (key === 'ArrowDown') dy = 50;
      else if (key === 'ArrowUp') dy = -50;
      else if (key === 'ArrowLeft') dx = -50;
      else if (key === 'ArrowRight') dx = 50;
      else if (key === 'PageDown') dy = Math.round(window.innerHeight * 0.9);
      else if (key === 'PageUp') dy = -Math.round(window.innerHeight * 0.9);
      else if (key === 'Home') dy = -1e9;
      else if (key === 'End') dy = 1e9;
      scrollWindowBy(dx, dy);
      notes.push('scrolled page');
      return;
    }
    if (isPrintable) {
      if (editable) {
        if (active.tagName === 'INPUT' || active.tagName === 'TEXTAREA') insertTextIntoField(active, key, false);
        else insertIntoEditable(active, key, { clear: false, mode: 'type' });
        notes.push(`inserted ${q(key)} into focused field`);
      }
      return;
    }
  }

  function opPressKey(args) {
    const tokens = String(args.keys || '').trim().split(/\s+/).filter(Boolean);
    if (!tokens.length) throw fail('keys is empty.');
    const notes = [];
    for (const token of tokens) {
      let parts = token.split('+').map((s) => s.trim());
      if (token === '+') parts = ['+'];
      parts = parts.filter(Boolean);
      if (!parts.length) continue;
      const mods = { ctrlKey: false, metaKey: false, altKey: false, shiftKey: false };
      let keyToken = '';
      for (let i = 0; i < parts.length; i += 1) {
        const part = parts[i];
        const lower = part.toLowerCase();
        if (i < parts.length - 1) {
          if (lower === 'ctrl' || lower === 'control') mods.ctrlKey = true;
          else if (lower === 'alt' || lower === 'option') mods.altKey = true;
          else if (lower === 'shift') mods.shiftKey = true;
          else if (lower === 'meta' || lower === 'win' || lower === 'super') mods.metaKey = true;
          else if (lower === 'cmd' || lower === 'command') {
            if (isMacPlatform()) mods.metaKey = true;
            else mods.ctrlKey = true;
          } else notes.push(`unknown modifier ${q(part)} ignored`);
        } else {
          keyToken = part;
        }
      }
      if (!keyToken) continue;
      const key = normalizeKeyName(keyToken);
      if (mods.shiftKey && key.length === 1) {
        const upper = key.toUpperCase();
        if (upper !== key) keyToken = upper;
      }
      performKeyChord(mods.shiftKey && keyToken.length === 1 ? keyToken : key, mods, notes);
    }
    return { pressed: args.keys, notes };
  }

  // ---------- type / fill_form / scroll ----------
  function opType(args) {
    const text = String(args.text ?? '');
    let el;
    if (args.ref != null) el = resolveRef(args.ref);
    else {
      const a = deepActiveElement(document);
      if (!a || a === document.body || a === document.documentElement) throw fail('No ref given and no field is focused. Pass ref from snapshot.');
      el = a;
    }
    if (el.disabled || el.readOnly || el.getAttribute('aria-disabled') === 'true') throw fail(`${describe(el)} is disabled or read-only.`);
    if (isSecretField(el)) throw fail('NEEDS_HUMAN: this is a password / one-time-code field. Stop and call need_human so the user can fill it themselves; never type passwords or verification codes.', 'NEEDS_HUMAN');
    const kind = fieldKind(el);
    if (kind !== 'text' && kind !== 'editable') throw fail(`${describe(el)} (${roleOf(el) || 'element'}) is not a native text field; use click + snapshot for custom widgets.`);
    const clear = args.clear === true;
    const before = kind === 'text' ? el.value : clean(el.innerText || el.textContent || '');
    const selStart = kind === 'text' && Number.isInteger(el.selectionStart) ? el.selectionStart : before.length;
    const selEnd = kind === 'text' && Number.isInteger(el.selectionEnd) ? el.selectionEnd : before.length;
    let value;
    if (kind === 'text') {
      value = insertTextIntoField(el, text, clear);
    } else {
      insertIntoEditable(el, text, { clear, mode: 'type' });
      fireChange(el);
      value = clean(el.innerText || el.textContent || '');
    }
    const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
    let expected;
    if (clear) expected = norm(text);
    else if (kind === 'text') expected = norm(`${before.slice(0, selStart)}${text}${before.slice(selEnd)}`);
    else expected = norm(`${before}${text}`);
    let note = '';
    if (norm(value) !== expected) note = 'The field formatted or limited the input.';
    let submitted = false;
    let submitAction = null;
    if (args.submit === true) {
      focusField(el);
      const res = submitFrom(el);
      submitted = true;
      submitAction = res.action || (res.handledByPage ? 'handledByPage' : null);
    }
    return { value, charCount: text.length, submitted, submitAction, note };
  }

  function parseBool(v) {
    if (typeof v === 'boolean') return v;
    if (typeof v === 'number') return v !== 0;
    const s = clean(v).toLowerCase();
    if (['true', '1', 'yes', 'on', 'y', 'checked'].includes(s)) return true;
    if (['false', '0', 'no', 'off', 'n', 'unchecked', ''].includes(s)) return false;
    throw fail(`cannot interpret ${q(v)} as true/false`);
  }

  function fillOne(field, mode) {
    const ref = String(field.ref || '').trim();
    const el = resolveRef(ref);
    const label = cut(nameOf(el), 50);
    if (isSecretField(el)) throw fail('NEEDS_HUMAN: password / one-time-code fields must be filled by the user; stop and call need_human.', 'NEEDS_HUMAN');
    if (el.disabled || el.getAttribute('aria-disabled') === 'true') throw fail(`${describe(el)} is disabled.`);
    const kind = fieldKind(el);
    if (kind === 'select') {
      const opts = Array.from(el.options || []);
      const want = String(field.value);
      let match = opts.find((o) => o.value === want);
      if (!match) {
        const nw = clean(want).toLowerCase();
        match = opts.find((o) => clean(o.textContent || '') === want || clean(o.textContent || '').toLowerCase() === nw) || (nw.length >= 2 ? opts.find((o) => clean(o.textContent || '').toLowerCase().includes(nw)) : null);
      }
      if (!match) throw fail(`no option matches ${q(want)} (available: ${opts.slice(0, 8).map((o) => q(clean(o.textContent || o.value))).join(', ')})`);
      if (!el.multiple) {
        setNativeValue(el, match.value);
        if (el.value !== match.value) match.selected = true;
      } else {
        for (const o of opts) o.selected = o === match;
      }
      fireInput(el, 'insertReplacementText', null);
      fireChange(el);
      const selected = Array.from(el.selectedOptions || []).map((o) => clean(o.textContent || o.value)).join(', ');
      return { text: `${ref}${label ? ` ${q(label)}` : ''} selected ${q(selected)} (value=${q(el.value)})` };
    }
    if (kind === 'toggle') {
      const want = parseBool(field.value);
      const isNative = el.tagName === 'INPUT' && (el.type === 'checkbox' || el.type === 'radio');
      const isChecked = () => (isNative ? el.checked : el.getAttribute('aria-checked') === 'true');
      const type = isNative ? el.type : (el.getAttribute('role') || '').toLowerCase();
      if (type === 'radio') {
        if (!want) throw fail('radio buttons cannot be unchecked directly; choose another radio instead.');
        if (!isChecked()) el.click();
        if (!isChecked()) throw fail('could not select this radio button.');
        return { text: `${ref}${label ? ` ${q(label)}` : ''} checked=true` };
      }
      if (isChecked() !== want) el.click();
      if (isChecked() !== want) el.click();
      if (isChecked() !== want) throw fail(`could not set checked=${want} (still ${isChecked()}).`);
      return { text: `${ref}${label ? ` ${q(label)}` : ''} checked=${want}` };
    }
    if (kind === 'file') throw fail('file input — use attach_files instead.');
    if (kind === 'text' || kind === 'editable') {
      const want = String(field.value ?? '');
      if (el.readOnly) throw fail('field is read-only.');
      let got;
      if (kind === 'text') {
        if (mode === 'set') {
          focusField(el);
          setNativeValue(el, want);
          fireInput(el, 'insertReplacementText', want);
          fireChange(el);
          got = el.value;
        } else {
          got = insertTextIntoField(el, want, true);
        }
      } else {
        insertIntoEditable(el, want, { clear: true, mode: mode === 'set' ? 'set' : 'type' });
        fireChange(el);
        got = clean(el.innerText || el.textContent || '');
      }
      const norm = (s) => String(s).replace(/\s+/g, ' ').trim();
      if (norm(got) !== norm(want) && kind === 'text' && mode !== 'set') {
        setNativeValue(el, want);
        fireInput(el, 'insertReplacementText', want);
        fireChange(el);
        got = el.value;
      }
      const stillDiffers = norm(got) !== norm(want);
      return { text: `${ref}${label ? ` ${q(label)}` : ''} value=${q(cut(got, 160))}${stillDiffers ? ' ⚠️ differs from requested (field may format/limit input)' : ''}` };
    }
    throw fail(`${roleOf(el) || 'element'} is not a native form field (custom widget). Operate it with click + snapshot.`);
  }

  function opFillForm(args) {
    const mode = args.mode === 'set' ? 'set' : 'type';
    const lines = [];
    let okCount = 0;
    for (const field of args.fields || []) {
      try {
        const r = fillOne(field, mode);
        lines.push(`✓ ${r.text}`);
        okCount += 1;
      } catch (e) {
        lines.push(`✗ ${field.ref}: ${e?.message || e}`);
      }
    }
    try {
      const ae = deepActiveElement(document);
      if (ae && ae !== document.body && typeof ae.blur === 'function') ae.blur();
    } catch {}
    return { lines, okCount, failCount: lines.length - okCount };
  }

  function getScroller() {
    const se = document.scrollingElement || document.documentElement;
    if (se && se.scrollHeight > window.innerHeight + 4) return se;
    let best = null;
    let bestArea = 0;
    const candidates = document.querySelectorAll('div, main, section, article, ul, ol, table');
    for (const el of candidates) {
      const cs = getComputedStyle(el);
      if (!/(auto|scroll|overlay)/.test(cs.overflowY)) continue;
      if (el.scrollHeight <= el.clientHeight + 20) continue;
      const r = el.getBoundingClientRect();
      if (r.width < window.innerWidth * 0.35 || r.height < window.innerHeight * 0.25) continue;
      const area = Math.min(r.width, window.innerWidth) * Math.min(r.height, window.innerHeight);
      if (area > bestArea) {
        best = el;
        bestArea = area;
      }
    }
    return best || se;
  }

  function scrollMetrics(scroller) {
    const se = document.scrollingElement || document.documentElement;
    if (!scroller || scroller === se || scroller === document.documentElement || scroller === document.body) {
      const el = se || document.documentElement;
      return { y: Math.round(window.scrollY), h: el.scrollHeight, vh: window.innerHeight, x: Math.round(window.scrollX), w: el.scrollWidth, vw: window.innerWidth };
    }
    return { y: Math.round(scroller.scrollTop), h: scroller.scrollHeight, vh: scroller.clientHeight, x: Math.round(scroller.scrollLeft), w: scroller.scrollWidth, vw: scroller.clientWidth };
  }

  function opScroll(args) {
    if (args.ref != null) {
      const el = resolveRef(args.ref);
      try {
        el.scrollIntoView({ block: 'center', inline: 'center', behavior: 'auto' });
      } catch {}
      return scrollMetrics(getScroller());
    }
    const dir = ['up', 'down', 'left', 'right'].includes(args.direction) ? args.direction : 'down';
    const amount = Number.isFinite(Number(args.amount)) ? Math.max(0.1, Math.min(100, Number(args.amount))) : 5;
    const px = amount * 100;
    const dx = dir === 'left' ? -px : dir === 'right' ? px : 0;
    const dy = dir === 'up' ? -px : dir === 'down' ? px : 0;
    const before = getScroller();
    const bm = scrollMetrics(before);
    if (before === document.scrollingElement || before === document.documentElement || before === document.body) window.scrollBy(dx, dy);
    else before.scrollBy({ left: dx, top: dy, behavior: 'auto' });
    let m = scrollMetrics(before);
    if (m.y === bm.y && m.x === bm.x) {
      window.scrollBy(dx, dy);
      m = scrollMetrics(getScroller());
    }
    return m;
  }

  // ---------- page signature / uploads ----------
  function fnv1a(str) {
    let h = 0x811c9dc5;
    for (let i = 0; i < str.length; i += 1) {
      h ^= str.charCodeAt(i);
      h = Math.imul(h, 0x01000193);
    }
    return (h >>> 0).toString(16);
  }

  function opPageSignature() {
    const text = clean(extractAllText()).slice(0, 6000);
    const inputs = document.querySelectorAll('input, textarea, select').length;
    const hasPassword = Boolean(document.querySelector('input[type="password"]'));
    return { url: location.href, title: document.title, hasPassword, hash: fnv1a(`${location.href}\n${document.title}\n${text}\ninputs=${inputs}`) };
  }

  function resolveFileInput(ref) {
    const el = resolveRef(ref);
    if (el.tagName === 'INPUT' && (el.getAttribute('type') || '').toLowerCase() === 'file') return { input: el, via: ref };
    if (el.tagName === 'LABEL' && el.htmlFor) {
      const target = el.ownerDocument.getElementById(el.htmlFor);
      if (target && target.tagName === 'INPUT' && (target.getAttribute('type') || '').toLowerCase() === 'file') return { input: target, via: ref };
    }
    let cur = el;
    for (let i = 0; i < 4 && cur; i += 1) {
      if (cur.querySelector) {
        const cand = cur.querySelector('input[type="file"]');
        if (cand) return { input: cand, via: ref };
      }
      cur = cur.parentElement;
    }
    throw fail(`Ref ${ref} is not a file input and no <input type="file"> was found in its container. Take a snapshot and pass the file input ref.`);
  }

  function opUploadProbe(args) {
    const el = resolveRef(args.ref);
    const { input } = resolveFileInput(args.ref);
    if (input.disabled) throw fail('The file input is disabled.');
    return { label: cut(nameOf(input) || nameOf(el), 80), multiple: Boolean(input.multiple), accept: input.getAttribute('accept') || '' };
  }

  function base64ToBytes(b64) {
    const bin = atob(String(b64 || ''));
    const len = bin.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i += 1) bytes[i] = bin.charCodeAt(i);
    return bytes;
  }

  function opUploadFiles(args) {
    const { input } = resolveFileInput(args.ref);
    const view = viewOf(input);
    const files = args.files || [];
    if (!input.multiple && files.length > 1) throw fail('This file input does not accept multiple files.');
    let dt;
    try {
      dt = new view.DataTransfer();
    } catch (e) {
      throw fail(`This Firefox version does not allow constructing DataTransfer for file uploads: ${e?.message || e}`);
    }
    for (const f of files) {
      const bytes = base64ToBytes(f.dataBase64);
      const type = f.type || 'application/octet-stream';
      const blob = new view.Blob([bytes], { type });
      const file = new view.File([blob], String(f.name || 'file'), { type, lastModified: Number(f.lastModified) || Date.now() });
      dt.items.add(file);
    }
    try {
      input.files = dt.files;
    } catch (e) {
      throw fail(`Could not set files on ${describe(input)}: ${e?.message || e}`);
    }
    fireInput(input, 'insertFromPaste', null);
    fireChange(input);
    const names = Array.from(input.files || []).map((f) => f.name);
    if (names.length !== files.length) throw fail(`Firefox accepted ${names.length} of ${files.length} file(s) on ${describe(input)}.`);
    return { names, count: names.length, label: cut(nameOf(input), 80) };
  }

  // ---------- message dispatch ----------
  const ops = {
    ping: opPing,
    snapshot: opSnapshot,
    locate: opLocate,
    read_text: opReadText,
    wait_for: opWaitFor,
    click: opClick,
    hover: opHover,
    type: opType,
    fill_form: opFillForm,
    press_key: opPressKey,
    scroll: opScroll,
    page_signature: opPageSignature,
    upload_probe: opUploadProbe,
    upload_files: opUploadFiles,
  };

  browser.runtime.onMessage.addListener((msg) => {
    if (!msg || msg.__mcode !== 'agent') return undefined;
    const fn = ops[msg.op];
    if (typeof fn !== 'function') return Promise.resolve({ ok: false, error: `Unknown page op ${q(msg.op)}`, code: 'UNKNOWN_OP' });
    return Promise.resolve()
      .then(() => fn(msg.args || {}))
      .then(
        (value) => ({ ok: true, value }),
        (err) => ({ ok: false, error: err?.message || String(err), code: err?.code || 'PAGE_ERROR' }),
      );
  });

  globalThis.__mcodeFirefoxAgent = { version: VERSION };
})();
