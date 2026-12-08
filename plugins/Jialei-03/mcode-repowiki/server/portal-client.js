(() => {
  // ─── Precision 1.6px Stroke Geometric Vector Icon System (Zero Emoji) ───
  const ICON_PATHS = {
    prism:
      '<path d="M12 2L3 7l9 5 9-5-9-5z"/><path d="M3 12l9 5 9-5"/><path d="M3 17l9 5 9-5"/>',
    book:
      '<path d="M2 4h7a3 3 0 0 1 3 3v13a2.5 2.5 0 0 0-2.5-2.5H2z"/><path d="M22 4h-7a3 3 0 0 0-3 3v13a2.5 2.5 0 0 1 2.5-2.5H22z"/>',
    network:
      '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="6" r="2.5"/><circle cx="12" cy="18" r="2.5"/><path d="M8.2 7.2L10.8 16"/><path d="M15.8 7.2L13.2 16"/><path d="M8.5 6h7"/>',
    activity:
      '<polyline points="22 12 18 12 15 20 9 4 6 12 2 12"/>',
    search:
      '<circle cx="11" cy="11" r="7.5"/><path d="m20 20-3.8-3.8"/>',
    sun:
      '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
    moon:
      '<path d="M12 3a6.5 6.5 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
    sidebar:
      '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/>',
    fileCode:
      '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><path d="m10 13-2 2 2 2"/><path d="m14 17 2-2-2-2"/>',
    fileText:
      '<path d="M14.5 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7.5L14.5 2z"/><polyline points="14 2 14 8 20 8"/><line x1="8" x2="16" y1="13" y2="13"/><line x1="8" x2="13" y1="17" y2="17"/>',
    arrowUpRight:
      '<path d="M7 17L17 7"/><path d="M8 7h9v9"/>',
    chevronLeft:
      '<path d="m15 18-6-6 6-6"/>',
    chevronRight:
      '<path d="m9 18 6-6-6-6"/>',
    copy:
      '<rect width="13" height="13" x="9" y="9" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
    check:
      '<polyline points="20 6 9 17 4 12"/>',
    refresh:
      '<path d="M21 12a9 9 0 1 1-2.64-6.36L21 8"/><path d="M21 3v5h-5"/>',
    plus:
      '<path d="M12 5v14"/><path d="M5 12h14"/>',
    minus:
      '<path d="M5 12h14"/>',
    maximize:
      '<polyline points="15 3 21 3 21 9"/><polyline points="9 21 3 21 3 15"/><line x1="21" x2="14" y1="3" y2="10"/><line x1="3" x2="10" y1="21" y2="14"/>',
    minimize:
      '<polyline points="4 14 10 14 10 20"/><polyline points="20 10 14 10 14 4"/><line x1="14" x2="21" y1="10" y2="3"/><line x1="3" x2="10" y1="21" y2="14"/>',
    close:
      '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
    info:
      '<circle cx="12" cy="12" r="9.5"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
    layers:
      '<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>',
    terminal:
      '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
    alert:
      '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><line x1="12" x2="12" y1="9" y2="13"/><line x1="12" x2="12.01" y1="17" y2="17"/>',
    gitCommit:
      '<circle cx="12" cy="12" r="3"/><line x1="3" x2="9" y1="12" y2="12"/><line x1="15" x2="21" y1="12" y2="12"/>',
    clock:
      '<circle cx="12" cy="12" r="9.5"/><polyline points="12 6.5 12 12 15.5 14"/>',
    code:
      '<polyline points="16 18 22 12 16 6"/><polyline points="8 6 2 12 8 18"/>',
    folder:
      '<path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z"/>',
    listTree:
      '<line x1="8" x2="21" y1="6" y2="6"/><line x1="8" x2="21" y1="12" y2="12"/><line x1="8" x2="21" y1="18" y2="18"/><line x1="3" x2="3.01" y1="6" y2="6"/><line x1="3" x2="3.01" y1="12" y2="12"/><line x1="3" x2="3.01" y1="18" y2="18"/>',
    checkCircle:
      '<path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/>',
  };

  function icon(name, size = 14) {
    const body = ICON_PATHS[name] || ICON_PATHS.info;
    return (
      '<svg class="ico" width="' +
      size +
      '" height="' +
      size +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
      body +
      '</svg>'
    );
  }

  function esc(s) {
    return String(s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function cleanPlainTitle(raw) {
    return String(raw || '')
      .replace(/`([^`]+)`/g, '$1')
      .replace(/\*\*([^*]+)\*\*/g, '$1')
      .replace(/\s*\([a-z0-9_./-]+\/[a-z0-9_./-]+\)\s*$/iu, '')
      .trim();
  }

  // Sidebar label: the page heading stays full; the nav only needs the name.
  // "pi-schema — 零开销 JSON Schema 类型构建器" -> "pi-schema"
  // "earendil-works/pi — 仓库全景导览（80.9 万行…）" -> "仓库全景导览"
  function navShortTitle(page, isFirstPage) {
    const plain = cleanPlainTitle(page.title).replace(/\s*[（(][^（）()]*[）)]\s*$/u, '');
    const parts = plain.split(/\s+[—–]\s+/u);
    if (parts.length < 2) return plain;
    return isFirstPage ? parts.slice(1).join(' — ') : parts[0];
  }

  // Notion-style page icon: one colour + glyph per page, stable across renders.
  const MODULE_COLORS = ['orange', 'green', 'pink', 'yellow', 'red', 'brown', 'blue', 'purple'];
  function pageStyle(page) {
    const g = page.group;
    if (g === '概览') return { color: 'blue', icon: 'book' };
    if (g === '系统架构') return { color: 'purple', icon: 'layers' };
    if (g === '开发指南') return { color: 'green', icon: 'terminal' };
    if (g === '核心模块') {
      const mods = PORTAL.pages.filter((p) => p.group === '核心模块');
      const i = Math.max(0, mods.findIndex((p) => p.id === page.id));
      return { color: MODULE_COLORS[i % MODULE_COLORS.length], icon: 'code' };
    }
    return { color: 'gray', icon: 'fileText' };
  }

  // Same grouping as server/describe.mjs#moduleGroupOf.
  function moduleGroupOfPath(relPath) {
    const parts = String(relPath).split('/');
    if (['packages', 'apps', 'crates', 'services'].includes(parts[0]) && parts.length >= 2) return parts[0] + '/' + parts[1];
    if (parts[0] === 'src' && parts.length >= 3) return 'src/' + parts[1];
    if (parts.length >= 2) return parts[0];
    return 'root';
  }

  // The module a chapter is about: the module most of its cited files live in (>= 60%).
  function pageModuleGroup(page) {
    const refs = page.referencedFiles || [];
    if (!refs.length) return '';
    const counts = new Map();
    for (const f of refs) counts.set(moduleGroupOfPath(f), (counts.get(moduleGroupOfPath(f)) || 0) + 1);
    const [best, n] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    return n / refs.length >= 0.6 ? best : '';
  }

  // Under the title: a one-line summary (module pages) and Notion-style property tags.
  // Stats live here, never in the title.
  function pageHeaderMetaHtml(page, ps) {
    const tag = (text, color) =>
      '<span class="n-tag" style="background:var(--n-' + color + '-bg);color:var(--n-' + color + ')">' + esc(text) + '</span>';
    const tags = [tag(page.group || '文档', ps.color)];
    let subtitle = '';
    const isOverview = PORTAL.pages.indexOf(page) === 0;
    if (isOverview) {
      const st = PORTAL.stats || {};
      if (st.fileCount) tags.push(tag(st.fileCount.toLocaleString() + ' 个文件', 'gray'));
      if (st.totalLines) {
        const lines = st.totalLines >= 10000 ? (st.totalLines / 10000).toFixed(1) + ' 万行' : st.totalLines.toLocaleString() + ' 行';
        tags.push(tag(lines, 'gray'));
      }
      if (PORTAL.packageCount > 1) tags.push(tag(PORTAL.packageCount + ' 个子包', 'gray'));
    } else {
      const g = page.group === '核心模块' ? pageModuleGroup(page) : '';
      if (g) {
        tags.push(tag(g, 'gray'));
        const d = PORTAL.descriptions && PORTAL.descriptions.modules && PORTAL.descriptions.modules[g];
        if (d) subtitle = '<p class="page-subtitle">' + esc(d) + '</p>';
      }
      if (page.referencedFiles && page.referencedFiles.length) tags.push(tag(page.referencedFiles.length + ' 个源码文件', 'gray'));
    }
    return subtitle + '<div class="page-props">' + tags.join('') + '</div>';
  }

  function compactDirMiddle(dirPath, maxLen = 27) {
    const clean = String(dirPath || '').replace(/\/+$/g, '');
    if (!clean || clean === '.') return './';
    if (clean.length <= maxLen) return clean;
    const parts = clean.split('/');
    if (parts.length <= 2) return clean;
    return parts[0] + '/…/' + parts.slice(-2).join('/');
  }

  function renderTitleHtml(raw) {
    let out = esc(String(raw || '').trim());
    out = out.replace(/`([^`]+)`/g, '<code>$1</code>');
    return out;
  }

  function formatLineRangeLabel(start, end) {
    if (!start) return '';
    if (!end || end <= start) return 'L' + start;
    return 'L' + start + '–' + end;
  }

  function inferLangFromPath(relPath) {
    const ext = (relPath.split('.').pop() || '').toLowerCase();
    if (['ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs'].includes(ext)) return 'ts';
    if (ext === 'py') return 'py';
    if (ext === 'go') return 'go';
    if (ext === 'rs') return 'rs';
    return ext || 'text';
  }

  // ─── State & Initial Hydration ───
  if (!PORTAL.sync) {
    PORTAL.sync = { stalePages: [], changedSourceFiles: [], freshCount: PORTAL.pages.length, lastScanMs: 0 };
  }
  if (!PORTAL.activityLog) PORTAL.activityLog = [];

  const isHttpProtocol = window.location.protocol === 'http:' || window.location.protocol === 'https:';
  let liveConnected = false;
  let activeView = 'wiki'; // 'wiki' | 'graph' | 'sync'
  let activePageIdx = 0;
  let activeDrawerCtx = null;
  let toastTimer = null;

  // Hydrate Static Controls in Minimal Topbar (null-guarded)
  const setHtml = (id, html) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };
  const setText = (id, txt) => {
    const el = document.getElementById(id);
    if (el) el.textContent = txt;
  };
  setHtml('mobileMenuBtn', icon('sidebar', 15));
  const tabIco = (name, color) =>
    '<span class="seg-ico" style="color:var(--n-' + color + ')">' + icon(name, 14) + '</span>';
  setHtml('tabWikiBtn', tabIco('book', 'blue') + '<span>文档</span>');
  setHtml('tabGraphBtn', tabIco('network', 'purple') + '<span>图谱</span>');
  setHtml(
    'tabSyncBtn',
    tabIco('refresh', 'green') + '<span>同步</span><span class="seg-count" id="staleCountBadge">0</span>',
  );
  setHtml('brandMark', icon('prism', 13));
  setHtml('cmdkTriggerBtn', icon('search', 13) + '<span class="cmdk-kbd">⌘K</span>');
  setHtml('cmdkSearchIcon', icon('search', 15));
  setText('expandFullFileBtn', '完整');
  setText('copyPromptBtn', '复制');
  setHtml('closeDrawerBtn', icon('close', 14));

  function refreshHeaderMeta() {
    setText('repoNameLabel', PORTAL.repoName);

    const staleLen = (PORTAL.sync?.stalePages || []).length;
    const countBadge = document.getElementById('staleCountBadge');
    if (countBadge) {
      countBadge.textContent = String(staleLen);
      countBadge.classList.toggle('visible', staleLen > 0);
    }

    const pill = document.getElementById('liveStatusPill');
    if (pill) {
      pill.classList.remove('is-live', 'is-stale');
      pill.innerHTML = '<span class="status-dot"></span>';
      if (liveConnected) {
        if (staleLen > 0) {
          pill.classList.add('is-stale');
          pill.title = staleLen + ' 篇待同步';
        } else {
          pill.classList.add('is-live');
          pill.title = '已同步';
        }
      } else if (isHttpProtocol && PORTAL.liveMode) {
        pill.title = '重连中';
      } else {
        pill.title = '静态快照';
      }
    }
  }

  function showToast(msg) {
    const el = document.getElementById('liveToast');
    if (!el) return;
    el.innerHTML = '<span>' + esc(msg) + '</span>';
    el.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2200);
  }

  // ─── Theme Toggle (Default: Dark Matte Charcoal, Persisted via localStorage) ───
  const themeBtn = document.getElementById('themeToggleBtn');
  function syncThemeButton() {
    if (!themeBtn) return;
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';
    themeBtn.innerHTML = isDark ? icon('sun', 14) : icon('moon', 14);
  }
  syncThemeButton();
  if (themeBtn) {
    themeBtn.onclick = () => {
      const cur = document.documentElement.getAttribute('data-theme');
      const next = cur === 'light' ? 'dark' : 'light';
      document.documentElement.setAttribute('data-theme', next);
      try {
        localStorage.setItem('repowiki-theme', next);
      } catch {
        // Ignore storage restrictions
      }
      syncThemeButton();
      renderCurrentPage(true);
      if (window.RepoWikiGraph) window.RepoWikiGraph.redraw();
    };
  }

  // ─── Overlays & View Switching ───
  const overlayBackdrop = document.getElementById('overlayBackdrop');
  const sidebarShell = document.getElementById('sidebarShell');
  const leftNav = document.getElementById('leftNav');
  const codeDrawer = document.getElementById('codeDrawer');
  const cmdkBackdrop = document.getElementById('cmdkBackdrop');
  const mobileDrawerEl = sidebarShell || leftNav;

  function syncBackdropVisibility() {
    const anyOpen = codeDrawer.classList.contains('open') || mobileDrawerEl.classList.contains('mobile-open');
    overlayBackdrop.classList.toggle('visible', anyOpen);
  }

  function closeAllOverlays() {
    codeDrawer.classList.remove('open');
    mobileDrawerEl.classList.remove('mobile-open');
    cmdkBackdrop.classList.remove('open');
    document.querySelectorAll('.diagram-card.expanded').forEach((d) => {
      d.classList.remove('expanded');
      const btn = d.querySelector('.diag-expand-btn');
      if (btn) btn.textContent = '全屏';
    });
    if (document.activeElement && typeof document.activeElement.blur === 'function') {
      document.activeElement.blur();
    }
    syncBackdropVisibility();
  }

  const mobileMenuBtn = document.getElementById('mobileMenuBtn');
  if (mobileMenuBtn) {
    mobileMenuBtn.onclick = () => {
      mobileDrawerEl.classList.toggle('mobile-open');
      syncBackdropVisibility();
    };
  }
  overlayBackdrop.onclick = closeAllOverlays;
  document.getElementById('closeDrawerBtn').onclick = () => {
    codeDrawer.classList.remove('open');
    syncBackdropVisibility();
  };

  const tabWikiBtn = document.getElementById('tabWikiBtn');
  const tabGraphBtn = document.getElementById('tabGraphBtn');
  const tabSyncBtn = document.getElementById('tabSyncBtn');
  const wikiView = document.getElementById('wikiView');
  const graphView = document.getElementById('graphView');
  const syncView = document.getElementById('syncView');

  function switchView(next) {
    activeView = next;
    tabWikiBtn.classList.toggle('active', next === 'wiki');
    tabGraphBtn.classList.toggle('active', next === 'graph');
    tabSyncBtn.classList.toggle('active', next === 'sync');
    wikiView.classList.toggle('hidden', next !== 'wiki');
    graphView.classList.toggle('active', next === 'graph');
    syncView.classList.toggle('active', next === 'sync');
    if (next === 'graph') window.RepoWikiGraph && window.RepoWikiGraph.show();
    else window.RepoWikiGraph && window.RepoWikiGraph.hide();
    if (next === 'sync') renderSyncDashboard();
  }

  tabWikiBtn.onclick = () => switchView('wiki');
  tabGraphBtn.onclick = () => switchView('graph');
  tabSyncBtn.onclick = () => switchView('sync');
  document.getElementById('liveStatusPill').onclick = () => switchView('sync');

  // ─── Left Sidebar Navigation ───
  function getStaleEntryForPage(pageId) {
    return (PORTAL.sync?.stalePages || []).find((s) => s.page === pageId) || null;
  }

  function renderSidebar() {
    leftNav.innerHTML = '';
    const groups = new Map();
    PORTAL.pages.forEach((p, idx) => {
      if (!groups.has(p.group)) groups.set(p.group, []);
      groups.get(p.group).push({ p, idx });
    });

    for (const [gName, items] of groups.entries()) {
      const grp = document.createElement('div');
      grp.className = 'nav-group';
      const lbl = document.createElement('div');
      lbl.className = 'nav-group-label';
      lbl.textContent = gName;
      grp.appendChild(lbl);

      items.forEach(({ p, idx }) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'nav-item' + (idx === activePageIdx ? ' active' : '');
        const isStale = Boolean(getStaleEntryForPage(p.id));
        btn.title = cleanPlainTitle(p.title);
        const ps = pageStyle(p);
        btn.innerHTML =
          '<span class="nav-ico" style="color:var(--n-' +
          ps.color +
          ')">' +
          icon(ps.icon, 15) +
          '</span>' +
          '<span class="nav-title-text">' +
          esc(navShortTitle(p, idx === 0)) +
          '</span>' +
          (isStale ? '<span class="nav-stale-dot" title="待同步"></span>' : '');
        btn.onclick = () => selectPage(idx);
        grp.appendChild(btn);
      });
      leftNav.appendChild(grp);
    }
  }

  function selectPage(idx) {
    if (idx < 0 || idx >= PORTAL.pages.length) return;
    activePageIdx = idx;
    mobileDrawerEl.classList.remove('mobile-open');
    syncBackdropVisibility();
    if (activeView !== 'wiki') switchView('wiki');
    renderSidebar();
    renderCurrentPage(false);
    const scroller = document.getElementById('docScroll');
    scroller.scrollTo({ top: 0, behavior: 'instant' });
    scroller.scrollTop = 0;
  }

  // ─── Syntax Highlighter & Inline Math ───
  function highlightCodeHtml(rawCode, lang) {
    const normalized = String(rawCode).replace(/\t/g, '  ');
    if (!lang || lang === 'text' || lang === 'plaintext') return esc(normalized);
    const tokRe =
      /(\/\/[^\n]*|#[^\n]*|\/\*[\s\S]*?\*\/)|("(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'|`(?:\\.|[^`\\])*`)|\b(import|export|from|const|let|var|function|async|await|return|class|interface|type|extends|implements|new|if|else|for|while|switch|case|try|catch|throw|def|self|None|True|False|pub|fn|struct|enum|impl|trait|func|package|readonly|private|protected|public)\b|\b(\d+(?:\.\d+)?)\b/g;
    let last = 0;
    let out = '';
    let m;
    while ((m = tokRe.exec(normalized)) !== null) {
      out += esc(normalized.slice(last, m.index));
      if (m[1]) out += '<span class="hl-cmt">' + esc(m[1]) + '</span>';
      else if (m[2]) out += '<span class="hl-str">' + esc(m[2]) + '</span>';
      else if (m[3]) out += '<span class="hl-kw">' + esc(m[3]) + '</span>';
      else if (m[4]) out += '<span class="hl-num">' + esc(m[4]) + '</span>';
      last = tokRe.lastIndex;
    }
    out += esc(normalized.slice(last));
    return out;
  }

  function renderMathExpr(tex) {
    let s = esc(tex.trim());
    s = s
      .replace(
        /\\frac\{([^{}]+)\}\{([^{}]+)\}/g,
        '<span class="math-frac"><span class="mf-num">$1</span><span class="mf-den">$2</span></span>',
      )
      .replace(/\\le\b/g, '≤')
      .replace(/\\ge\b/g, '≥')
      .replace(/\\neq\b/g, '≠')
      .replace(/\\approx\b/g, '≈')
      .replace(/\\times\b/g, '×')
      .replace(/\\cdot\b/g, '·')
      .replace(/\\to\b/g, '→')
      .replace(/\\sum\b/g, '∑')
      .replace(/\\ln\b/g, 'ln')
      .replace(/\\log\b/g, 'log')
      .replace(/_\{([^{}]+)\}/g, '<sub>$1</sub>')
      .replace(/_([A-Za-z0-9])/g, '<sub>$1</sub>')
      .replace(/\^\{([^{}]+)\}/g, '<sup>$1</sup>')
      .replace(/\^([A-Za-z0-9])/g, '<sup>$1</sup>');
    return '<span class="math-inline">' + s + '</span>';
  }

  function resolveWikiDocIndex(href) {
    const cleanDoc = href.split('#')[0].replace(/^\.\//, '').replace(/^\.\.\//, '');
    let idx = PORTAL.pages.findIndex((p) => p.id === cleanDoc || p.id.endsWith('/' + cleanDoc));
    if (idx >= 0) return idx;
    const tailSlug = cleanDoc
      .split('/')
      .pop()
      .replace(/^\d+-/, '');
    if (tailSlug) {
      idx = PORTAL.pages.findIndex((p) => p.id.endsWith('-' + tailSlug) || p.id.endsWith('/' + tailSlug));
    }
    return idx;
  }

  function renderSourcePillHtml(fp, s, e) {
    const base = fp.split('/').pop();
    const lnLabel = formatLineRangeLabel(s, e);
    return (
      '<button type="button" class="cite-pill" title="' +
      esc(fp) +
      '" onclick="window.__openSource(\'' +
      fp.replace(/'/g, '') +
      "'," +
      s +
      ',' +
      Math.max(e, s + 20) +
      ')">' +
      esc(base) +
      (lnLabel ? '<span class="cite-ln">:' + esc(lnLabel) + '</span>' : '') +
      '</button>'
    );
  }

  function renderInline(text) {
    const slots = [];
    const stash = (html) => {
      slots.push(html);
      return '\u0000SLOT' + (slots.length - 1) + '\u0000';
    };

    let working = String(text).replace(/`([^`]+)`/g, (_, inner) => {
      const cm = inner.match(/^\[?([A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,5}):L?(\d+)(?:-L?(\d+))?\]?$/);
      if (cm) {
        const fp = cm[1].replace(/^\.\//, '');
        const s = parseInt(cm[2], 10);
        const e = cm[3] ? parseInt(cm[3], 10) : s;
        return stash(renderSourcePillHtml(fp, s, e));
      }
      return stash('<code>' + esc(inner) + '</code>');
    });

    working = working.replace(/\$([^$\n]{1,120})\$/g, (full, expr) => {
      if (/^\d/.test(expr) && expr.includes(' ')) return full;
      return stash(renderMathExpr(expr));
    });

    let out = esc(working);

    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, (_, label, href) => {
      if (href.endsWith('.md') || href.includes('.md#')) {
        const targetIdx = resolveWikiDocIndex(href);
        if (targetIdx >= 0) {
          return (
            '<button type="button" class="doc-link-pill" onclick="window.__goPage(' +
            targetIdx +
            ')">' +
            label +
            '</button>'
          );
        }
        return '<span class="doc-link-pill">' + label + '</span>';
      }
      const m = href.match(/^([^#]+)(?:#L?(\d+)(?:-L?(\d+))?)?$/);
      if (m && !href.startsWith('http')) {
        const fp = m[1].replace(/^\.\//, '');
        const s = m[2] ? parseInt(m[2], 10) : 1;
        const e = m[3] ? parseInt(m[3], 10) : s;
        return renderSourcePillHtml(fp, s, e);
      }
      return '<a class="ext-link" href="' + href + '" target="_blank" rel="noopener">' + label + '</a>';
    });

    out = out.replace(/\[([A-Za-z0-9_./-]+\.[A-Za-z0-9]{1,5}):L?(\d+)(?:-L?(\d+))?\]/g, (_, fp, sStr, eStr) => {
      const cleanFp = fp.replace(/^\.\//, '');
      const s = parseInt(sStr, 10);
      const e = eStr ? parseInt(eStr, 10) : s;
      return renderSourcePillHtml(cleanFp, s, e);
    });

    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/\u0000SLOT(\d+)\u0000/g, (_, idx) => slots[Number(idx)] || '');
    return out;
  }

  // ─── Offline Geist-Blueprint Vector Diagram Renderer ───
  function measureTextPx(str, fontPx = 12.5) {
    let units = 0;
    for (const ch of String(str)) {
      units += ch.charCodeAt(0) > 255 ? 1.02 : 0.58;
    }
    return Math.ceil(units * fontPx);
  }

  function splitTwoLines(label, maxCharsPerLine = 20) {
    const raw = String(label).trim();
    if (/<br\s*\/?>/i.test(raw)) {
      const parts = raw
        .split(/<br\s*\/?>/i)
        .map((s) => s.trim())
        .filter(Boolean);
      if (parts.length >= 2) return [parts[0], parts.slice(1).join(' · ')];
      if (parts.length === 1) return [parts[0]];
    }
    const clean = raw;
    const parenIdx = clean.indexOf(' (');
    const cnParenIdx = clean.indexOf('（');
    if (parenIdx > 2 && clean.length > maxCharsPerLine - 3) {
      return [clean.slice(0, parenIdx).trim(), clean.slice(parenIdx).trim()];
    }
    if (cnParenIdx > 2 && clean.length > maxCharsPerLine - 3) {
      return [clean.slice(0, cnParenIdx).trim(), clean.slice(cnParenIdx).trim()];
    }
    if (clean.length <= maxCharsPerLine) return [clean];
    const spaceIdx = clean.lastIndexOf(' ', maxCharsPerLine);
    if (spaceIdx > 5) {
      return [clean.slice(0, spaceIdx).trim(), clean.slice(spaceIdx + 1).trim()];
    }
    return [clean.slice(0, maxCharsPerLine), clean.slice(maxCharsPerLine, maxCharsPerLine * 2 - 2)];
  }

  let diagramSeq = 0;
  window.__toggleDiagramExpand = (id, btnEl) => {
    const el = document.getElementById(id);
    if (!el) return;
    const isExp = el.classList.toggle('expanded');
    const btn = btnEl || el.querySelector('.diag-expand-btn');
    if (btn) {
      btn.textContent = isExp ? '收起' : '全屏';
      btn.blur();
    }
  };

  function wrapDiagramCard(svgHtml) {
    const id = 'diag_' + ++diagramSeq;
    return (
      '<figure class="diagram-card" id="' +
      id +
      '"><button type="button" class="diag-expand-btn" onclick="window.__toggleDiagramExpand(\'' +
      id +
      '\', this)">全屏</button><div class="diagram-canvas">' +
      svgHtml +
      '</div></figure>'
    );
  }

  function renderOfflineMermaidSvg(code) {
    const trimmed = code.trim();
    const lines = trimmed
      .split('\n')
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith('%%'));
    const isDark = document.documentElement.getAttribute('data-theme') !== 'light';

    const boxFill = isDark ? '#242424' : '#ffffff';
    const boxStroke = isDark ? 'rgba(255,255,255,0.14)' : '#d4d4d4';
    const textCol = isDark ? '#e5e5e5' : '#171717';
    const mutedCol = isDark ? '#9a9a9a' : '#737373';
    const edgeStroke = isDark ? '#666666' : '#a3a3a3';
    const SUBGRAPH_COLORS = ['blue', 'purple', 'green', 'orange', 'pink', 'yellow', 'brown', 'red'];
    const groupBg = isDark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.015)';
    const groupBorder = isDark ? 'rgba(255,255,255,0.10)' : '#e5e5e5';
    const noteBg = isDark ? '#1c1c1c' : '#ffffff';
    const svgFont = '-apple-system, BlinkMacSystemFont, Inter, PingFang SC, sans-serif';
    const seqMarkerId = 'seqArr_' + (diagramSeq + 1);
    const flMarkerId = 'flArr_' + (diagramSeq + 1);

    // Sequence Diagram
    if (/^sequenceDiagram\b/.test(lines[0])) {
      const actors = [];
      const actorMap = new Map();
      const msgs = [];
      const ensureActor = (id, label) => {
        if (!actorMap.has(id)) {
          actorMap.set(id, { id, label: label || id, idx: actors.length });
          actors.push(actorMap.get(id));
        }
      };
      for (let i = 1; i < lines.length; i++) {
        const l = lines[i];
        const pm = l.match(/^(?:participant|actor)\s+([A-Za-z0-9_.-]+)(?:\s+as\s+(.+))?$/);
        if (pm) {
          ensureActor(pm[1], (pm[2] || pm[1]).replace(/^"|"$/g, ''));
          continue;
        }
        const noteMatch = l.match(/^Note\s+(?:over|left of|right of)\s+([^:]+):\s*(.+)$/i);
        if (noteMatch) {
          msgs.push({ isNote: true, text: noteMatch[2].trim() });
          continue;
        }
        const mm = l.match(/^([A-Za-z0-9_.-]+)\s*(->>|-->>|->|-->)\s*([A-Za-z0-9_.-]+)\s*:\s*(.+)$/);
        if (mm) {
          ensureActor(mm[1]);
          ensureActor(mm[3]);
          msgs.push({ from: mm[1], to: mm[3], dashed: mm[2].startsWith('--'), text: mm[4].trim() });
        }
      }
      if (actors.length >= 2) {
        const colW = actors.length >= 6 ? 152 : 168;
        const padX = 20;
        const W = Math.max(580, actors.length * colW + padX * 2);
        const H = 96 + msgs.length * 46;
        const minRenderW = Math.max(560, actors.length * 134);
        let svg =
          '<svg viewBox="0 0 ' +
          W +
          ' ' +
          H +
          '" font-family="' +
          svgFont +
          '" style="width:100%;min-width:' +
          minRenderW +
          'px;max-width:' +
          W +
          'px;height:auto;display:block;margin:0 auto">';
        svg +=
          '<defs><marker id="' +
          seqMarkerId +
          '" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="' +
          edgeStroke +
          '"/></marker></defs>';
        actors.forEach((a, idx) => {
          const cx = padX + colW * idx + colW / 2;
          const boxW = Math.min(colW - 14, Math.max(96, measureTextPx(a.label, 12) + 22));
          svg +=
            '<line x1="' +
            cx +
            '" y1="50" x2="' +
            cx +
            '" y2="' +
            (H - 18) +
            '" stroke="' +
            groupBorder +
            '" stroke-dasharray="3 3"/>';
          svg +=
            '<rect x="' +
            (cx - boxW / 2) +
            '" y="14" width="' +
            boxW +
            '" height="34" rx="6" fill="' +
            boxFill +
            '" stroke="' +
            boxStroke +
            '" stroke-width="1"/>';
          svg +=
            '<text x="' +
            cx +
            '" y="35" text-anchor="middle" fill="' +
            textCol +
            '" font-size="11.75" font-weight="500">' +
            esc(a.label) +
            '</text>';
        });
        msgs.forEach((m, idx) => {
          const y = 80 + idx * 46;
          if (m.isNote) {
            const nw = Math.min(W - 60, Math.max(240, measureTextPx(m.text, 11.25) + 32));
            svg +=
              '<rect x="' +
              (W / 2 - nw / 2) +
              '" y="' +
              (y - 14) +
              '" width="' +
              nw +
              '" height="22" rx="4" fill="' +
              noteBg +
              '" stroke="' +
              groupBorder +
              '" stroke-width="0.9"/>' +
              '<text x="' +
              W / 2 +
              '" y="' +
              (y + 1) +
              '" text-anchor="middle" fill="' +
              mutedCol +
              '" font-size="11" font-weight="500">' +
              esc(m.text) +
              '</text>';
            return;
          }
          const a1 = actorMap.get(m.from);
          const a2 = actorMap.get(m.to);
          const x1 = padX + colW * a1.idx + colW / 2;
          const x2 = padX + colW * a2.idx + colW / 2;
          if (x1 === x2) {
            svg +=
              '<path d="M ' +
              x1 +
              ' ' +
              y +
              ' L ' +
              (x1 + 38) +
              ' ' +
              y +
              ' L ' +
              (x1 + 38) +
              ' ' +
              (y + 18) +
              ' L ' +
              x1 +
              ' ' +
              (y + 18) +
              '" fill="none" stroke="' +
              edgeStroke +
              '" stroke-width="1.25" marker-end="url(#' +
              seqMarkerId +
              ')"/>';
            svg +=
              '<text x="' +
              (x1 + 45) +
              '" y="' +
              (y + 13) +
              '" fill="' +
              textCol +
              '" font-size="11.25">' +
              esc(m.text) +
              '</text>';
          } else {
            const midX = (x1 + x2) / 2;
            const tw = measureTextPx(m.text, 11.25) + 12;
            svg +=
              '<line x1="' +
              x1 +
              '" y1="' +
              y +
              '" x2="' +
              x2 +
              '" y2="' +
              y +
              '" stroke="' +
              edgeStroke +
              '" stroke-width="1.25" ' +
              (m.dashed ? 'stroke-dasharray="4 3" ' : '') +
              'marker-end="url(#' +
              seqMarkerId +
              ')"/>';
            svg +=
              '<rect x="' +
              (midX - tw / 2) +
              '" y="' +
              (y - 19) +
              '" width="' +
              tw +
              '" height="15" rx="3" fill="' +
              noteBg +
              '" stroke="' +
              groupBorder +
              '" stroke-width="0.9"/>';
            svg +=
              '<text x="' +
              midX +
              '" y="' +
              (y - 8) +
              '" text-anchor="middle" fill="' +
              textCol +
              '" font-size="11" font-weight="400">' +
              esc(m.text) +
              '</text>';
          }
        });
        svg += '</svg>';
        return wrapDiagramCard(svg);
      }
    }

    // Layered Flowchart / Subgraph Architecture DAG
    if (/^(?:flowchart|graph)\b/.test(lines[0])) {
      const isLR = /\bLR\b/.test(lines[0]);
      const nodes = new Map();
      const edges = [];
      const subgraphs = [];
      let currentSubgraph = null;

      const parseNodeToken = (rawToken) => {
        if (!rawToken) return null;
        const clean = rawToken.trim().replace(/:::[\w-]+$/, '');
        const m = clean.match(
          /^([A-Za-z0-9_.-]+)(?:\s*(?:\["([^"]+)"\]|\("([^"]+)"\)|\{\{"([^"]+)"\}\}|\[([^\]]+)\]|\(([^)]+)\)|\{([^}]+)\}))?$/,
        );
        if (!m) return null;
        const id = m[1];
        if (id === 'subgraph' || id === 'end') return null;
        const rawLabel = m[2] || m[3] || m[4] || m[5] || m[6] || m[7];
        const label = (rawLabel || id).replace(/^"|"$/g, '').trim();
        if (!nodes.has(id)) {
          nodes.set(id, {
            id,
            label,
            layer: currentSubgraph ? currentSubgraph.idx : 0,
            subgraphIdx: currentSubgraph ? currentSubgraph.idx : -1,
          });
        } else {
          if (rawLabel) nodes.get(id).label = label;
          if (currentSubgraph && nodes.get(id).subgraphIdx === -1) {
            nodes.get(id).subgraphIdx = currentSubgraph.idx;
            nodes.get(id).layer = currentSubgraph.idx;
          }
        }
        return id;
      };

      for (let i = 1; i < lines.length; i++) {
        const l = lines[i];
        if (
          l.startsWith('style ') ||
          l.startsWith('classDef ') ||
          l.startsWith('class ') ||
          l.startsWith('direction ')
        ) {
          continue;
        }
        const sgMatch = l.match(/^subgraph\s+([A-Za-z0-9_.-]+)(?:\s*\["?([^"\]]+)"?\])?(?:\s+(.+))?$/);
        if (sgMatch) {
          const title = (sgMatch[2] || sgMatch[3] || sgMatch[1]).replace(/^"|"$/g, '').trim();
          currentSubgraph = { idx: subgraphs.length, id: sgMatch[1], title };
          subgraphs.push(currentSubgraph);
          continue;
        }
        if (l === 'end') {
          currentSubgraph = null;
          continue;
        }

        const edgeMatch = l.match(
          /^(.+?)\s*(?:-->|-\.->|==>|---)\s*(?:\|"([^"]*)"\|\s*|\|([^|]*)\|\s*)?(.+)$/,
        );
        if (edgeMatch) {
          const u = parseNodeToken(edgeMatch[1]);
          const lbl = (edgeMatch[2] || edgeMatch[3] || '').trim();
          const v = parseNodeToken(edgeMatch[4]);
          if (u && v) edges.push({ u, v, label: lbl, dashed: l.includes('-.->') });
        } else {
          parseNodeToken(l);
        }
      }

      if (nodes.size >= 2) {
        const nodeArr = [...nodes.values()];
        if (isLR || subgraphs.length < 2) {
          for (let pass = 0; pass < 8; pass++) {
            for (const e of edges) {
              const nu = nodes.get(e.u);
              const nv = nodes.get(e.v);
              if (nu !== nv && nv.layer <= nu.layer && nv.layer < 7) nv.layer = nu.layer + 1;
            }
          }
        } else {
          for (const e of edges) {
            const nu = nodes.get(e.u);
            const nv = nodes.get(e.v);
            if (nu !== nv && nv.subgraphIdx === -1 && nv.layer <= nu.layer) {
              nv.layer = nu.layer + 1;
            }
          }
        }

        for (const n of nodeArr) {
          n.lines = splitTwoLines(n.label, 19);
          const widest = Math.max(...n.lines.map((ln) => measureTextPx(ln, 12.25)));
          n.w = Math.max(138, Math.min(228, widest + 30));
          n.h = n.lines.length > 1 ? 52 : 40;
        }

        const byLayer = new Map();
        for (const n of nodeArr) {
          if (!byLayer.has(n.layer)) byLayer.set(n.layer, []);
          byLayer.get(n.layer).push(n);
        }
        const layers = [...byLayer.keys()].sort((a, b) => a - b);
        const gapMain = subgraphs.length > 0 ? 106 : 78;
        const gapCross = 24;

        let W = 620;
        let H = 300;

        if (isLR) {
          const layerWidths = layers.map((ly) => Math.max(...byLayer.get(ly).map((n) => n.w)));
          const maxColH = Math.max(
            ...layers.map((ly) => {
              const items = byLayer.get(ly);
              return items.reduce((s, n) => s + n.h, 0) + (items.length - 1) * gapCross;
            }),
          );
          W = layerWidths.reduce((a, b) => a + b, 0) + (layers.length - 1) * gapMain + 64;
          H = maxColH + 64;
          let curX = 32;
          layers.forEach((ly, lIdx) => {
            const items = byLayer.get(ly);
            const lw = layerWidths[lIdx];
            const colH = items.reduce((s, n) => s + n.h, 0) + (items.length - 1) * gapCross;
            let curY = (H - colH) / 2;
            items.forEach((n) => {
              n.x = curX + lw / 2;
              n.y = curY + n.h / 2;
              curY += n.h + gapCross;
            });
            curX += lw + gapMain;
          });
        } else {
          const layerHeights = layers.map((ly) => Math.max(...byLayer.get(ly).map((n) => n.h)));
          const maxRowW = Math.max(
            ...layers.map((ly) => {
              const items = byLayer.get(ly);
              return items.reduce((s, n) => s + n.w, 0) + (items.length - 1) * gapCross;
            }),
          );
          W = Math.max(580, maxRowW + 84);
          H = layerHeights.reduce((a, b) => a + b, 0) + (layers.length - 1) * gapMain + 92;
          let curY = 44;
          layers.forEach((ly, lIdx) => {
            const items = byLayer.get(ly);
            const lh = layerHeights[lIdx];
            const rowW = items.reduce((s, n) => s + n.w, 0) + (items.length - 1) * gapCross;
            let curX = (W - rowW) / 2;
            items.forEach((n) => {
              n.x = curX + n.w / 2;
              n.y = curY + lh / 2;
              curX += n.w + gapCross;
            });
            curY += lh + gapMain;
          });
        }

        const minRenderW = Math.min(W, Math.max(520, Math.round(W * 0.85)));
        let svg =
          '<svg viewBox="0 0 ' +
          W +
          ' ' +
          H +
          '" font-family="' +
          svgFont +
          '" style="width:100%;min-width:' +
          minRenderW +
          'px;max-width:' +
          W +
          'px;height:auto;display:block;margin:0 auto">';
        svg +=
          '<defs><marker id="' +
          flMarkerId +
          '" markerWidth="8" markerHeight="6" refX="7" refY="3" orient="auto"><polygon points="0 0, 8 3, 0 6" fill="' +
          edgeStroke +
          '"/></marker></defs>';

        const subgraphHeaders = [];
        subgraphs.forEach((sg) => {
          const members = nodeArr.filter((n) => n.subgraphIdx === sg.idx);
          if (members.length === 0) return;
          const minX = Math.min(...members.map((m) => m.x - m.w / 2)) - 20;
          const maxX = Math.max(...members.map((m) => m.x + m.w / 2)) + 20;
          const minY = Math.min(...members.map((m) => m.y - m.h / 2)) - 26;
          const maxY = Math.max(...members.map((m) => m.y + m.h / 2)) + 14;
          const pillW = measureTextPx(sg.title, 11) + 16;
          subgraphHeaders.push({
            cx: minX + 6 + pillW / 2,
            cy: minY + 13,
            w: pillW + 8,
            h: 20,
            pillX: minX + 6,
            pillY: minY + 4,
            pillW,
            title: sg.title,
            color: SUBGRAPH_COLORS[sg.idx % SUBGRAPH_COLORS.length],
          });
          svg +=
            '<rect x="' +
            minX +
            '" y="' +
            minY +
            '" width="' +
            (maxX - minX) +
            '" height="' +
            (maxY - minY) +
            '" rx="8" style="fill:var(--n-' +
            SUBGRAPH_COLORS[sg.idx % SUBGRAPH_COLORS.length] +
            '-bg)" stroke="none"/>';
        });

        const edgeBadges = [];
        edges.forEach((e, eIdx) => {
          const a = nodes.get(e.u);
          const b = nodes.get(e.v);
          if (!a || !b || a === b) return;
          let x1;
          let y1;
          let x2;
          let y2;
          if (isLR) {
            const forward = b.x >= a.x;
            x1 = forward ? a.x + a.w / 2 : a.x - a.w / 2;
            y1 = a.y;
            x2 = forward ? b.x - b.w / 2 : b.x + b.w / 2;
            y2 = b.y;
          } else {
            const sameRow = Math.abs(a.y - b.y) < 10;
            if (sameRow) {
              const right = b.x >= a.x;
              x1 = right ? a.x + a.w / 2 : a.x - a.w / 2;
              y1 = a.y;
              x2 = right ? b.x - b.w / 2 : b.x + b.w / 2;
              y2 = b.y;
            } else {
              const downward = b.y >= a.y;
              const portOffset = ((eIdx % 3) - 1) * 12;
              x1 = a.x + portOffset;
              y1 = downward ? a.y + a.h / 2 : a.y - a.h / 2;
              x2 = b.x + portOffset * 0.5;
              y2 = downward ? b.y - b.h / 2 : b.y + b.h / 2;
            }
          }
          const cx1 = isLR ? (x1 + x2) / 2 : x1;
          const cy1 = isLR ? y1 : (y1 + y2) / 2;
          const cx2 = isLR ? (x1 + x2) / 2 : x2;
          const cy2 = isLR ? y2 : (y1 + y2) / 2;

          svg +=
            '<path d="M ' +
            x1 +
            ' ' +
            y1 +
            ' C ' +
            cx1 +
            ' ' +
            cy1 +
            ', ' +
            cx2 +
            ' ' +
            cy2 +
            ', ' +
            x2 +
            ' ' +
            y2 +
            '" fill="none" stroke="' +
            edgeStroke +
            '" stroke-width="1.2" ' +
            (e.dashed ? 'stroke-dasharray="4 3" ' : '') +
            'marker-end="url(#' +
            flMarkerId +
            ')"/>';

          if (e.label) {
            const evalBez = (tt) => {
              const mt = 1 - tt;
              return {
                x: mt * mt * mt * x1 + 3 * mt * mt * tt * cx1 + 3 * mt * tt * tt * cx2 + tt * tt * tt * x2,
                y: mt * mt * mt * y1 + 3 * mt * mt * tt * cy1 + 3 * mt * tt * tt * cy2 + tt * tt * tt * y2,
              };
            };
            const spansMultipleLayers = Math.abs(b.layer - a.layer) > 1;
            const candidateTs = spansMultipleLayers
              ? eIdx % 2 === 0
                ? [0.22, 0.72, 0.30, 0.64]
                : [0.72, 0.22, 0.64, 0.30]
              : [0.32 + (eIdx % 3) * 0.08, 0.26, 0.44];
            const lw = measureTextPx(e.label, 10.25) + 12;
            let chosen = evalBez(candidateTs[0]);
            for (const tt of candidateTs) {
              const pt = evalBez(tt);
              const hitsNode = nodeArr.some(
                (nd) =>
                  Math.abs(pt.x - nd.x) < (lw + nd.w) / 2 + 4 &&
                  Math.abs(pt.y - nd.y) < (18 + nd.h) / 2 + 4,
              );
              const hitsHeader = subgraphHeaders.some(
                (sh) =>
                  Math.abs(pt.x - sh.cx) < (lw + sh.w) / 2 &&
                  Math.abs(pt.y - sh.cy) < (18 + sh.h) / 2,
              );
              const hitsBadge = edgeBadges.some(
                (prev) => Math.abs(pt.x - prev.mx) < (lw + prev.lw) / 2 + 6 && Math.abs(pt.y - prev.my) < 19,
              );
              if (!hitsNode && !hitsHeader && !hitsBadge) {
                chosen = pt;
                break;
              }
            }
            let mx = chosen.x;
            let my = chosen.y;
            for (const prev of edgeBadges) {
              if (Math.abs(mx - prev.mx) < (lw + prev.lw) / 2 + 4 && Math.abs(my - prev.my) < 18) {
                my += 19;
              }
            }
            edgeBadges.push({ mx, my, lw, label: e.label });
          }
        });

        for (const n of nodeArr) {
          svg +=
            '<rect x="' +
            (n.x - n.w / 2) +
            '" y="' +
            (n.y - n.h / 2) +
            '" width="' +
            n.w +
            '" height="' +
            n.h +
            '" rx="6" fill="' +
            boxFill +
            '" stroke="' +
            boxStroke +
            '" stroke-width="1"/>';
          if (n.lines.length === 1) {
            svg +=
              '<text x="' +
              n.x +
              '" y="' +
              (n.y + 4.5) +
              '" text-anchor="middle" fill="' +
              textCol +
              '" font-size="12" font-weight="500">' +
              esc(n.lines[0]) +
              '</text>';
          } else {
            svg +=
              '<text x="' +
              n.x +
              '" y="' +
              (n.y - 4) +
              '" text-anchor="middle" fill="' +
              textCol +
              '" font-size="11.75" font-weight="500">' +
              esc(n.lines[0]) +
              '</text>' +
              '<text x="' +
              n.x +
              '" y="' +
              (n.y + 13) +
              '" text-anchor="middle" fill="' +
              mutedCol +
              '" font-size="10.75" font-weight="400">' +
              esc(n.lines[1]) +
              '</text>';
          }
        }

        // Render subgraph title labels ON TOP of crossing connector lines so text is never crossed
        for (const sh of subgraphHeaders) {
          svg +=
            '<rect x="' +
            sh.pillX +
            '" y="' +
            sh.pillY +
            '" width="' +
            sh.pillW +
            '" height="18" rx="4" style="fill:var(--n-' +
            sh.color +
            '-bg)"/>' +
            '<text x="' +
            (sh.pillX + 8) +
            '" y="' +
            (sh.pillY + 12.5) +
            '" style="fill:var(--n-' +
            sh.color +
            ')" font-size="11" font-weight="600">' +
            esc(sh.title) +
            '</text>';
        }

        for (const b of edgeBadges) {
          svg +=
            '<rect x="' +
            (b.mx - b.lw / 2) +
            '" y="' +
            (b.my - 8) +
            '" width="' +
            b.lw +
            '" height="16" rx="3" fill="' +
            noteBg +
            '" stroke="' +
            groupBorder +
            '" stroke-width="0.9"/>' +
            '<text x="' +
            b.mx +
            '" y="' +
            (b.my + 3.5) +
            '" text-anchor="middle" fill="' +
            mutedCol +
            '" font-size="10" font-family="ui-monospace,monospace" font-weight="400">' +
            esc(b.label) +
            '</text>';
        }
        svg += '</svg>';
        return wrapDiagramCard(svg);
      }
    }

    return '<pre class="code-pre"><code>' + esc(trimmed) + '</code></pre>';
  }

  let codeBlockSeq = 0;
  const codeBlockStore = new Map();
  window.__copyCodeBlock = (id, btnEl) => {
    const raw = codeBlockStore.get(id) || '';
    if (navigator.clipboard) navigator.clipboard.writeText(raw);
    btnEl.innerHTML = icon('check', 11) + '<span>已复制</span>';
    setTimeout(() => {
      btnEl.innerHTML = icon('copy', 11) + '<span>复制</span>';
    }, 1400);
  };

  function renderListBlock(lines, startIdx) {
    const items = [];
    let i = startIdx;
    const firstMatch = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
    const isOrdered = /^\d+\./.test(firstMatch[2]);

    while (i < lines.length) {
      const m = lines[i].match(/^(\s*)([-*]|\d+\.)\s+(.*)$/);
      if (!m) break;
      const indent = m[1].length;
      if (indent > 0 && items.length > 0) {
        const subLines = [];
        while (i < lines.length) {
          const sm = lines[i].match(/^(\s+)([-*]|\d+\.)\s+(.*)$/);
          if (!sm) break;
          subLines.push('<li>' + renderInline(sm[3]) + '</li>');
          i++;
        }
        items[items.length - 1].subHtml = '<ul>' + subLines.join('') + '</ul>';
        continue;
      }
      items.push({ html: renderInline(m[3]), subHtml: '' });
      i++;
    }
    const tag = isOrdered ? 'ol' : 'ul';
    const html =
      '<' +
      tag +
      '>' +
      items.map((it) => '<li>' + it.html + (it.subHtml || '') + '</li>').join('') +
      '</' +
      tag +
      '>';
    return { html, nextIdx: i };
  }

  function renderMarkdownToHtml(md) {
    const lines = md.replace(/\r\n/g, '\n').split('\n');
    const out = [];
    const toc = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      if (line.trim().startsWith('```')) {
        const lang = line.trim().slice(3).trim().toLowerCase();
        const buf = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          buf.push(lines[i]);
          i++;
        }
        i++;
        if (lang === 'mermaid') {
          out.push(renderOfflineMermaidSvg(buf.join('\n')));
        } else {
          const rawCode = buf.join('\n');
          const id = 'cb_' + ++codeBlockSeq;
          codeBlockStore.set(id, rawCode);
          const langLabel = lang || '';
          out.push(
            '<div class="code-card"><div class="code-card-meta">' +
              (langLabel ? '<span class="code-lang">' + esc(langLabel) + '</span>' : '') +
              '<button type="button" class="copy-code-btn" onclick="window.__copyCodeBlock(\'' +
              id +
              '\', this)">' +
              icon('copy', 11) +
              '<span>复制</span></button></div><pre class="code-pre"><code>' +
              highlightCodeHtml(rawCode, lang) +
              '</code></pre></div>',
          );
        }
        continue;
      }

      if (line.includes('|') && i + 1 < lines.length && /^\s*\|?[\s:-]+\|[\s|:-]*$/.test(lines[i + 1])) {
        const parseRow = (r) =>
          r
            .trim()
            .replace(/^\||\|$/g, '')
            .split('|')
            .map((c) => c.trim());
        const headers = parseRow(line);
        i += 2;
        const rows = [];
        while (i < lines.length && lines[i].includes('|') && lines[i].trim() !== '') {
          rows.push(parseRow(lines[i]));
          i++;
        }
        let tbl = '<div class="table-wrap"><table><thead><tr>';
        headers.forEach((h) => {
          tbl += '<th>' + renderInline(h) + '</th>';
        });
        tbl += '</tr></thead><tbody>';
        rows.forEach((r) => {
          tbl += '<tr>';
          headers.forEach((_, cIdx) => {
            const cell = r[cIdx] ?? '';
            const cls = cIdx === 0 || cell.length <= 14 ? ' class="td-nowrap"' : '';
            tbl += '<td' + cls + '>' + renderInline(cell) + '</td>';
          });
          tbl += '</tr>';
        });
        tbl += '</tbody></table></div>';
        out.push(tbl);
        continue;
      }

      if (line.startsWith('>')) {
        const qLines = [];
        while (i < lines.length && lines[i].startsWith('>')) {
          qLines.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        const alertMatch = qLines[0]?.match(/^\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]\s*(.*)$/i);
        if (alertMatch) {
          const kind = alertMatch[1].toUpperCase();
          const labelMap = {
            NOTE: '说明',
            TIP: '提示',
            IMPORTANT: '要点',
            WARNING: '注意',
            CAUTION: '警告',
          };
          const label = labelMap[kind] || '说明';
          const bodyLines = [alertMatch[2], ...qLines.slice(1)].filter(Boolean);
          const calloutIcon = { NOTE: 'info', TIP: 'checkCircle', IMPORTANT: 'alert', WARNING: 'alert', CAUTION: 'alert' };
          out.push(
            '<div class="callout callout-' +
              kind.toLowerCase() +
              '"><div class="callout-ico">' +
              icon(calloutIcon[kind] || 'info', 18) +
              '</div><div class="callout-main"><div class="callout-title">' +
              label +
              '</div><div class="callout-body">' +
              renderInline(bodyLines.join(' ')) +
              '</div></div></div>',
          );
        } else {
          out.push('<blockquote>' + renderInline(qLines.join(' ')) + '</blockquote>');
        }
        continue;
      }

      if (/^#\s+/.test(line)) {
        i++;
        continue;
      }

      const hm = line.match(/^(#{2,4})\s+(.+)$/);
      if (hm) {
        const lvl = hm[1].length;
        const rawText = hm[2].trim();
        const cleanTocText = cleanPlainTitle(rawText);
        const hid = 'sec-' + toc.length;
        if (lvl <= 3) toc.push({ id: hid, level: lvl, text: cleanTocText });
        out.push('<h' + lvl + ' id="' + hid + '">' + renderInline(rawText) + '</h' + lvl + '>');
        i++;
        continue;
      }

      if (/^\s*([-*]|\d+\.)\s+/.test(line)) {
        const { html, nextIdx } = renderListBlock(lines, i);
        out.push(html);
        i = nextIdx;
        continue;
      }

      if (/^---+$/.test(line.trim())) {
        out.push('<hr class="divider" />');
        i++;
        continue;
      }

      if (!line.trim()) {
        i++;
        continue;
      }

      const pBuf = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !lines[i].startsWith('#') &&
        !lines[i].startsWith('```') &&
        !lines[i].startsWith('>') &&
        !/^\s*([-*]|\d+\.)\s+/.test(lines[i])
      ) {
        pBuf.push(lines[i].trim());
        i++;
      }
      out.push('<p>' + renderInline(pBuf.join(' ')) + '</p>');
    }
    return { html: out.join('\n'), toc };
  }

  function estimateReadMins(md) {
    const cjk = (md.match(/[\u4e00-\u9fa5]/g) || []).length;
    const words = md.split(/\s+/).length;
    return Math.max(2, Math.round((cjk + words * 1.2) / 380));
  }

  window.__copySyncPromptForPage = (pageId) => {
    const entry = getStaleEntryForPage(pageId);
    const cites = entry
      ? [...(entry.changedCitations || []), ...(entry.brokenCitations || [])]
          .map((c) => (c.symbol ? c.symbol + ' ' : '') + c.file + ':' + c.lines)
          .join('；')
      : '';
    const prompt =
      '用 mcode-repowiki 更新 Wiki 章节 `' +
      pageId +
      '`：先 wiki_plan sync 修正行号；它引用的这些代码已经改了：' +
      (cites || (entry ? entry.dirtySourceFiles.join('、') : '')) +
      '。逐条用 wiki_locate 看现在的代码，只改说错了的段落，再用 wiki_write_page 保存整章。';
    if (navigator.clipboard) navigator.clipboard.writeText(prompt);
    showToast('已复制');
  };

  window.__ackSyncNow = async (pageId) => {
    if (!liveConnected && !isHttpProtocol) return;
    try {
      const res = await fetch('/api/ack-sync' + (pageId ? '?page=' + encodeURIComponent(pageId) : ''), { method: 'POST' });
      if (res.ok) showToast('已核对');
    } catch {
      // Ignore offline
    }
  };

  function renderCurrentPage(preserveScroll = false) {
    const scroller = document.getElementById('docScroll');
    const prevTop = preserveScroll ? scroller.scrollTop : 0;

    const page = PORTAL.pages[activePageIdx];
    if (!page) return;
    codeBlockStore.clear();
    const { html, toc } = renderMarkdownToHtml(page.markdown);
    const staleEntry = getStaleEntryForPage(page.id);

    const staleCites = staleEntry
      ? [...(staleEntry.changedCitations || []), ...(staleEntry.brokenCitations || [])]
      : [];
    const driftHtml = staleEntry
      ? '<div class="drift-banner"><div class="drift-banner-left">' +
        '<span>本章引用的代码改过了，文字可能过时：' +
        (staleCites.length
          ? staleCites
              .slice(0, 4)
              .map((c) => '<code>' + esc((c.symbol ? c.symbol + ' · ' : '') + c.file.split('/').pop() + ':' + c.lines) + '</code>')
              .join(' ') + (staleCites.length > 4 ? ' 等 ' + staleCites.length + ' 处' : '')
          : '<strong>' + staleEntry.dirtySourceFiles.length + '</strong> 个文件') +
        '</span></div><div style="display:flex;gap:6px">' +
        '<button type="button" class="ghost-btn" title="复制一段给 MiniMax Code 的更新指令" onclick="window.__copySyncPromptForPage(\'' +
        esc(page.id) +
        '\')">复制更新指令</button>' +
        (liveConnected
          ? '<button type="button" class="ghost-btn" title="已对照新代码看过，文字仍然正确" onclick="window.__ackSyncNow(\'' +
            esc(page.id) +
            '\')">标记已核对</button>'
          : '') +
        '</div></div>'
      : '';

    const ps = pageStyle(page);
    const heroHtml =
      '<div class="page-icon" style="background:var(--n-' +
      ps.color +
      '-bg);color:var(--n-' +
      ps.color +
      ')">' +
      icon(ps.icon, 28) +
      '</div>' +
      '<h1 class="article-title">' +
      renderTitleHtml(page.title) +
      '</h1>' +
      pageHeaderMetaHtml(page, ps) +
      driftHtml;

    document.getElementById('docArticle').innerHTML = heroHtml + html;

    const pager = document.getElementById('docPager');
    const prev = activePageIdx > 0 ? PORTAL.pages[activePageIdx - 1] : null;
    const next = activePageIdx + 1 < PORTAL.pages.length ? PORTAL.pages[activePageIdx + 1] : null;
    pager.innerHTML =
      (prev
        ? '<div class="pager-card" onclick="window.__goPage(' +
          (activePageIdx - 1) +
          ')"><div class="pager-lbl">' +
          icon('chevronLeft', 12) +
          '<span>上一篇</span></div><div class="pager-title">' +
          esc(cleanPlainTitle(prev.title)) +
          '</div></div>'
        : '<div style="flex:1"></div>') +
      (next
        ? '<div class="pager-card" style="text-align:right" onclick="window.__goPage(' +
          (activePageIdx + 1) +
          ')"><div class="pager-lbl" style="justify-content:flex-end"><span>下一篇</span>' +
          icon('chevronRight', 12) +
          '</div><div class="pager-title">' +
          esc(cleanPlainTitle(next.title)) +
          '</div></div>'
        : '<div style="flex:1"></div>');

    const rtoc = document.getElementById('rightToc');
    let rHtml = '';
    if (toc.length > 0) {
      rHtml += '<div class="toc-header">大纲</div>';
      toc.forEach((t, tIdx) => {
        rHtml +=
          '<a class="toc-link' +
          (t.level === 3 ? ' h3' : '') +
          (tIdx === 0 ? ' active' : '') +
          '" data-sec="' +
          t.id +
          '" href="#' +
          t.id +
          '">' +
          esc(t.text) +
          '</a>';
      });
    }
    if (page.referencedFiles.length > 0) {
      rHtml += '<div class="toc-header" style="margin-top:26px">源码</div>';
      page.referencedFiles.slice(0, 14).forEach((rf) => {
        const base = rf.split('/').pop();
        rHtml +=
          '<button type="button" class="ref-file-chip" title="' +
          esc(rf) +
          '" onclick="window.__openSource(\'' +
          rf.replace(/'/g, '') +
          '\',1,45)">' +
          esc(base) +
          '</button>';
      });
    }
    rtoc.innerHTML = rHtml;

    if (preserveScroll) {
      scroller.scrollTop = prevTop;
    }
  }

  document.getElementById('docScroll').addEventListener('scroll', () => {
    const links = [...document.querySelectorAll('#rightToc .toc-link')];
    if (links.length === 0) return;
    let activeId = links[0].getAttribute('data-sec');
    for (const l of links) {
      const secId = l.getAttribute('data-sec');
      const el = document.getElementById(secId);
      if (el && el.getBoundingClientRect().top <= 128) activeId = secId;
    }
    links.forEach((l) => l.classList.toggle('active', l.getAttribute('data-sec') === activeId));
  });

  window.__goPage = (idx) => selectPage(idx);

  // ─── Live Disk + Snapshot Fallback Source Code Drawer ───
  function renderDrawerRows(relPath, linesArr, start, end, isLiveDisk, totalLines) {
    const lang = inferLangFromPath(relPath);
    const baseName = relPath.split('/').pop();
    const rangeLabel = formatLineRangeLabel(start, end);
    const titleEl = document.getElementById('drawerTitle');
    if (titleEl) {
      titleEl.title = relPath;
      titleEl.innerHTML =
        '<span>' +
        esc(baseName) +
        '</span>' +
        (rangeLabel
          ? ' <span style="color:var(--text-muted);font-weight:400">' + esc(rangeLabel) + '</span>'
          : '');
    }

    const badge = document.getElementById('drawerSourceBadge');
    if (badge) {
      badge.textContent = '';
    }

    // Track multi-line /* ... */ JSDoc block comments across rows so keywords inside comments aren't bolded!
    let inBlockComment = false;
    const body = document.getElementById('drawerBody');
    body.innerHTML = linesArr
      .map(([ln, txt]) => {
        const hl = ln >= start && ln <= end ? ' hl' : '';
        const normTxt = String(txt).replace(/\t/g, '  ');
        let codeHtml = '';
        if (inBlockComment) {
          const closeIdx = normTxt.indexOf('*/');
          if (closeIdx === -1) {
            codeHtml = '<span class="hl-cmt">' + esc(normTxt) + '</span>';
          } else {
            inBlockComment = false;
            codeHtml =
              '<span class="hl-cmt">' +
              esc(normTxt.slice(0, closeIdx + 2)) +
              '</span>' +
              highlightCodeHtml(normTxt.slice(closeIdx + 2), lang);
          }
        } else {
          const openIdx = normTxt.indexOf('/*');
          const lineCmtIdx = normTxt.indexOf('//');
          if (openIdx >= 0 && (lineCmtIdx === -1 || openIdx < lineCmtIdx) && !normTxt.includes('*/', openIdx + 2)) {
            inBlockComment = true;
            codeHtml =
              highlightCodeHtml(normTxt.slice(0, openIdx), lang) +
              '<span class="hl-cmt">' +
              esc(normTxt.slice(openIdx)) +
              '</span>';
          } else {
            codeHtml = highlightCodeHtml(normTxt, lang);
          }
        }
        return (
          '<div class="src-row' +
          hl +
          '" data-ln="' +
          ln +
          '"><span class="src-ln">' +
          ln +
          '</span><span>' +
          codeHtml +
          '</span></div>'
        );
      })
      .join('');

    requestAnimationFrame(() => {
      const targetRow = body.querySelector('.src-row.hl');
      if (targetRow) targetRow.scrollIntoView({ block: 'center', behavior: 'instant' });
    });
  }

  async function openSourceDrawer(relPath, start, end, fullFile = false) {
    activeDrawerCtx = { relPath, start, end, fullFile };
    codeDrawer.classList.add('open');
    syncBackdropVisibility();

    document.getElementById('copyPromptBtn').onclick = () => {
      const prompt = '请结合 `@' + relPath + '` (第 ' + start + '-' + end + ' 行) 进一步解析其实现细节与边界情况。';
      if (navigator.clipboard) navigator.clipboard.writeText(prompt);
      showToast('已复制');
    };

    const fullBtn = document.getElementById('expandFullFileBtn');
    fullBtn.style.display = isHttpProtocol ? 'inline-flex' : 'none';
    fullBtn.onclick = () => openSourceDrawer(relPath, start, end, !activeDrawerCtx.fullFile);
    fullBtn.textContent = fullFile ? '片段' : '完整';

    // Try real-time disk read first when served over HTTP
    if (isHttpProtocol) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 1600);
        const url =
          '/api/file?path=' +
          encodeURIComponent(relPath) +
          '&start=' +
          start +
          '&end=' +
          end +
          (fullFile ? '&full=1' : '');
        const res = await fetch(url, { signal: ctrl.signal });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          if (Array.isArray(data.lines)) {
            renderDrawerRows(relPath, data.lines, start, end, true, data.totalLines);
            return;
          }
        }
      } catch {
        // Fallback to embedded snapshot below
      }
    }

    const exactKey = relPath + ':' + start + '-' + end;
    let snip = PORTAL.codeSnippets[exactKey] || PORTAL.codeSnippets[relPath];
    if (!snip) {
      const prefix = relPath + ':';
      const k = Object.keys(PORTAL.codeSnippets).find((key) => key.startsWith(prefix));
      if (k) snip = PORTAL.codeSnippets[k];
    }

    if (!snip) {
      const titleEl = document.getElementById('drawerTitle');
      if (titleEl) {
        titleEl.title = relPath;
        titleEl.textContent = relPath.split('/').pop();
      }
      const badgeEl = document.getElementById('drawerSourceBadge');
      if (badgeEl) badgeEl.textContent = '';
      document.getElementById('drawerBody').innerHTML =
        '<div style="padding:20px;color:var(--text-muted)">离线快照未内嵌此片段</div>';
      return;
    }
    renderDrawerRows(relPath, snip.lines, start, end, false, snip.totalLines);
  }

  window.__openSource = (relPath, start, end) => openSourceDrawer(relPath, start, end, false);

  // ─── Command-K (⌘K / /) Universal Search Palette ───
  const cmdkInput = document.getElementById('cmdkInput');
  const cmdkList = document.getElementById('cmdkList');
  let cmdkActions = [];
  let cmdkSelectedIdx = 0;

  function openCmdk() {
    cmdkBackdrop.classList.add('open');
    cmdkInput.value = '';
    renderCmdkResults('');
    setTimeout(() => cmdkInput.focus(), 10);
  }

  document.getElementById('cmdkTriggerBtn').onclick = openCmdk;
  cmdkBackdrop.addEventListener('mousedown', (e) => {
    if (e.target === cmdkBackdrop) cmdkBackdrop.classList.remove('open');
  });

  function stripMarkdownForSnippet(mdSlice) {
    return String(mdSlice)
      .replace(/```mermaid[\s\S]*?```/g, ' ')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/\[!(NOTE|TIP|IMPORTANT|WARNING|CAUTION)\]/gi, '')
      .replace(/[#*`>|]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
  }

  function renderCmdkResults(rawQuery) {
    const q = rawQuery.trim().toLowerCase();
    const hits = [];

    // 1. Wiki Chapters (with clean stripped Markdown snippets & relevance score)
    PORTAL.pages.forEach((p, idx) => {
      const cleanT = cleanPlainTitle(p.title);
      if (!q) {
        hits.push({
          score: 100 - idx,
          kind: '章节',
          icon: 'book',
          title: cleanT,
          sub: p.group + ' · ' + p.id,
          run: () => selectPage(idx),
        });
        return;
      }
      const titleHit = cleanT.toLowerCase().includes(q) || p.id.toLowerCase().includes(q);
      const cleanDocText = stripMarkdownForSnippet(p.markdown);
      const pos = cleanDocText.toLowerCase().indexOf(q);
      if (titleHit || pos >= 0) {
        const snippet =
          pos >= 0
            ? cleanDocText.slice(Math.max(0, pos - 20), pos + 64)
            : p.group + ' · ' + p.id;
        hits.push({
          score: titleHit ? 92 : 50,
          kind: '章节',
          icon: 'book',
          title: cleanT,
          sub: snippet,
          run: () => selectPage(idx),
        });
      }
    });

    // 2. Graph & Cited Source Files + AST Symbols (ranked above generic body prose hits!)
    if (q.length >= 2) {
      for (const n of PORTAL.graph.nodes) {
        const lowerPath = n.path.toLowerCase();
        const lowerBase = n.label.toLowerCase();
        if (lowerPath.includes(q)) {
          hits.push({
            score: lowerBase.startsWith(q) ? 98 : 84,
            kind: '源码',
            icon: 'fileCode',
            title: n.label,
            sub: n.path,
            run: () => openSourceDrawer(n.path, 1, 45, false),
          });
        }
        for (const s of n.symbols) {
          const lowerSig = s.sig.toLowerCase();
          if (lowerSig.includes(q)) {
            const lnMatch = s.span.match(/L(\d+)(?:-L(\d+))?/);
            const st = lnMatch ? parseInt(lnMatch[1], 10) : 1;
            const ed = lnMatch && lnMatch[2] ? parseInt(lnMatch[2], 10) : st + 25;
            hits.push({
              score: 88,
              kind: '符号',
              icon: 'code',
              title: s.sig.slice(0, 68),
              sub: n.path + ':' + s.span.replace(/^L(\d+)-L\1$/, 'L$1'),
              run: () => openSourceDrawer(n.path, st, ed, false),
            });
          }
        }
      }
    }

    hits.sort((a, b) => b.score - a.score);
    cmdkActions = hits.slice(0, 18);
    cmdkSelectedIdx = 0;
    const countEl = document.getElementById('cmdkResultCount');
    if (countEl) countEl.textContent = String(cmdkActions.length);

    if (cmdkActions.length === 0) {
      cmdkList.innerHTML = '<div style="padding:20px;text-align:center;color:var(--text-faint);font-size:13px">无匹配结果</div>';
      return;
    }

    cmdkList.innerHTML = cmdkActions
      .map(
        (item, idx) =>
          '<div class="cmdk-item' +
          (idx === 0 ? ' selected' : '') +
          '" data-cidx="' +
          idx +
          '"><div class="cmdk-item-main"><div class="cmdk-item-title">' +
          icon(item.icon, 13) +
          '<span>' +
          esc(item.title) +
          '</span></div><div class="cmdk-item-sub">' +
          esc(item.sub) +
          '</div></div><span class="cmdk-type">' +
          esc(item.kind) +
          '</span></div>',
      )
      .join('');

    cmdkList.querySelectorAll('.cmdk-item').forEach((el) => {
      el.onclick = () => {
        const idx = Number(el.getAttribute('data-cidx'));
        cmdkBackdrop.classList.remove('open');
        cmdkActions[idx]?.run();
      };
    });
  }

  cmdkInput.addEventListener('input', () => renderCmdkResults(cmdkInput.value));
  cmdkInput.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      if (cmdkActions.length > 0) {
        cmdkSelectedIdx = (cmdkSelectedIdx + 1) % cmdkActions.length;
        cmdkList.querySelectorAll('.cmdk-item').forEach((el, idx) => el.classList.toggle('selected', idx === cmdkSelectedIdx));
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      if (cmdkActions.length > 0) {
        cmdkSelectedIdx = (cmdkSelectedIdx - 1 + cmdkActions.length) % cmdkActions.length;
        cmdkList.querySelectorAll('.cmdk-item').forEach((el, idx) => el.classList.toggle('selected', idx === cmdkSelectedIdx));
      }
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (cmdkActions[cmdkSelectedIdx]) {
        cmdkBackdrop.classList.remove('open');
        cmdkActions[cmdkSelectedIdx].run();
      }
    }
  });

  window.addEventListener('keydown', (e) => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
      e.preventDefault();
      openCmdk();
      return;
    }
    if (e.key === '/' && document.activeElement !== cmdkInput && document.activeElement?.tagName !== 'INPUT') {
      e.preventDefault();
      openCmdk();
      return;
    }
    if (e.key === 'Escape') {
      closeAllOverlays();
    }
  });

  // ─── Ultra-Minimal Sync View ───
  window.__triggerRescan = async () => {
    if (!isHttpProtocol) return;
    try {
      const res = await fetch('/api/rescan', { method: 'POST' });
      if (res.ok) {
        const d = await res.json();
        showToast((d.elapsedMs ?? 0) + 'ms');
      }
    } catch {
      showToast('离线模式');
    }
  };

  function renderSyncDashboard() {
    const shell = document.getElementById('syncShell');
    const stalePages = PORTAL.sync?.stalePages || [];
    const scanMs = PORTAL.sync?.lastScanMs ?? PORTAL.stats.elapsedMs ?? 0;

    const staleSectionHtml =
      stalePages.length > 0
        ? '<section class="sync-section"><div class="sync-section-head">待同步</div>' +
          stalePages
            .map((sp) => {
              const pIdx = PORTAL.pages.findIndex((p) => p.id === sp.page);
              return (
                '<div class="event-row">' +
                '<div style="min-width:0;font-family:var(--font-mono);font-size:12.5px;color:var(--heading);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
                esc(sp.page) +
                '</div>' +
                '<div style="display:flex;gap:4px;flex-shrink:0">' +
                '<button type="button" class="ghost-btn" onclick="window.__copySyncPromptForPage(\'' +
                esc(sp.page) +
                '\')">复制更新指令</button>' +
                (pIdx >= 0
                  ? '<button type="button" class="ghost-btn" onclick="window.__goPage(' + pIdx + ')">打开</button>'
                  : '') +
                '</div></div>'
              );
            })
            .join('') +
          '</section>'
        : '';

    // "feat(tui): add X" -> [feat] [tui] add X, with Notion-coloured tags per commit type.
    const COMMIT_COLORS = {
      feat: 'green', fix: 'red', refactor: 'purple', perf: 'orange', test: 'yellow',
      docs: 'blue', style: 'pink', build: 'brown', ci: 'brown', chore: 'gray', revert: 'red',
    };
    const commitSubjectHtml = (subject) => {
      if (!subject) return '';
      const m = String(subject).match(/^(\w+)(?:\(([^)]+)\))?!?:\s*(.*)$/);
      const textSpan = (t) =>
        '<span style="color:var(--text);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' + esc(t) + '</span>';
      if (!m) return textSpan(subject);
      const c = COMMIT_COLORS[m[1].toLowerCase()] || 'gray';
      return (
        '<span class="n-tag" style="background:var(--n-' + c + '-bg);color:var(--n-' + c + ')">' + esc(m[1]) + '</span>' +
        (m[2] ? '<span class="n-tag" style="background:var(--n-gray-bg);color:var(--n-gray)">' + esc(m[2]) + '</span>' : '') +
        textSpan(m[3])
      );
    };
    // One row per commit: older manifests may hold several entries for the same HEAD.
    const historyItems = [];
    const seenHeads = new Set();
    for (const h of PORTAL.sync?.syncHistory || []) {
      if (seenHeads.has(h.gitHead)) continue;
      seenHeads.add(h.gitHead);
      historyItems.push(h);
    }
    // "L116-L191" -> "116–191", "L12-L12" -> "12"
    const spanText = (span) => {
      const m = String(span || '').match(/^L(\d+)(?:-L(\d+))?$/);
      if (!m) return '';
      return !m[2] || m[2] === m[1] ? m[1] : m[1] + '–' + m[2];
    };
    const historyHtml =
      historyItems.length === 0
        ? '<div class="sync-quiet-line">已同步</div>'
        : historyItems
            .slice(0, 10)
            .map((h) => {
              const seenChip = new Set();
              const uniqueDetails = (h.reanchoredDetails || []).filter((d) => {
                const k = d.file + ':' + d.symbol + ':' + d.to;
                if (seenChip.has(k)) return false;
                seenChip.add(k);
                return true;
              });
              const details = uniqueDetails
                .slice(0, 8)
                .map((d) => {
                  const fileName = d.file.split('/').pop();
                  if (d.symbol === '(renamed)') {
                    return (
                      '<button type="button" class="reanchor-link" title="' +
                      esc(d.from + ' → ' + d.to) +
                      '" onclick="window.__openSource(\'' +
                      d.file.replace(/'/g, '') +
                      '\',1,40)">' +
                      esc(String(d.from).split('/').pop()) +
                      '<span class="reanchor-arrow">→</span>' +
                      esc(fileName) +
                      '</button>'
                    );
                  }
                  const fromText = spanText(d.from);
                  const toText = spanText(d.to);
                  const st = parseInt(String(d.to).slice(1), 10) || 1;
                  const ed = parseInt(String(d.to).split('-L')[1], 10) || st + 30;
                  const symbolText = d.symbol && !String(d.symbol).startsWith('(') ? d.symbol : '';
                  return (
                    '<button type="button" class="reanchor-link" title="' +
                    esc(d.file + (symbolText ? ' · ' + symbolText : '') + '：第 ' + fromText + ' 行 移到 第 ' + toText + ' 行') +
                    '" onclick="window.__openSource(\'' +
                    d.file.replace(/'/g, '') +
                    '\',' +
                    st +
                    ',' +
                    ed +
                    ')">' +
                    esc(symbolText || fileName) +
                    '<span class="reanchor-move">' +
                    esc(fromText) +
                    '<span class="reanchor-arrow">→</span>' +
                    esc(toText) +
                    ' 行</span></button>'
                  );
                })
                .join('');
              return (
                '<div class="event-row" style="align-items:flex-start;flex-direction:column;gap:6px">' +
                '<div style="display:flex;justify-content:space-between;width:100%;align-items:center;gap:12px">' +
                '<div style="display:flex;align-items:center;gap:8px;min-width:0">' +
                '<span style="font-family:var(--font-mono);font-size:12px;color:var(--heading);flex-shrink:0">' +
                esc(h.gitHead) +
                '</span>' +
                commitSubjectHtml(h.commitSubject) +
                '</div><span class="event-time">' +
                esc((h.elapsedMs ?? 0) + 'ms') +
                '</span></div>' +
                (details ? '<div style="display:flex;flex-wrap:wrap">' + details + '</div>' : '') +
                '</div>'
              );
            })
            .join('');

    const logItems = PORTAL.activityLog || [];
    const logSectionHtml =
      logItems.length > 0
        ? '<section class="sync-section"><div class="sync-section-head">动态</div>' +
          logItems
            .slice(0, 12)
            .map(
              (ev) =>
                '<div class="event-row"><span style="color:var(--text-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap">' +
                esc(ev.message) +
                '</span><span class="event-time">' +
                esc(ev.time) +
                '</span></div>',
            )
            .join('') +
          '</section>'
        : '';

    const dotColor = liveConnected
      ? stalePages.length > 0
        ? 'var(--live-warn)'
        : 'var(--live-ok)'
      : 'var(--text-faint)';

    shell.innerHTML =
      '<div class="sync-strip">' +
      '<div class="sync-metrics">' +
      '<span class="sync-metric-item"><span class="status-dot" style="background:' +
      dotColor +
      '"></span><span>' +
      (liveConnected ? '在线' : '离线') +
      '</span></span>' +
      '<span class="sync-metric-sep">/</span>' +
      '<span class="sync-metric-item">' +
      PORTAL.stats.fileCount.toLocaleString() +
      ' <span class="sync-metric-muted">文件</span></span>' +
      '<span class="sync-metric-sep">/</span>' +
      '<span class="sync-metric-item">' +
      (PORTAL.pages.length - stalePages.length) +
      ' / ' +
      PORTAL.pages.length +
      '</span>' +
      '<span class="sync-metric-sep">/</span>' +
      '<span class="sync-metric-item sync-metric-muted">' +
      scanMs +
      'ms</span>' +
      '</div>' +
      '<div class="sync-actions">' +
      (liveConnected
        ? '<button type="button" class="ghost-btn" onclick="window.__triggerRescan()">重扫</button>' +
          (stalePages.length > 0
            ? '<button type="button" class="primary-btn" onclick="window.__ackSyncNow()">全部标记已核对</button>'
            : '')
        : '') +
      '</div></div>' +
      staleSectionHtml +
      '<section class="sync-section"><div class="sync-section-head">记录</div>' +
      historyHtml +
      '</section>' +
      logSectionHtml;
  }

  // ─── Server-Sent Events (SSE) Real-Time Client ───
  function connectLiveEventStream() {
    if (!isHttpProtocol) return;
    let es;
    try {
      es = new EventSource('/api/events');
    } catch {
      return;
    }

    es.addEventListener('connected', (ev) => {
      liveConnected = true;
      try {
        const data = JSON.parse(ev.data);
        if (data.sync) PORTAL.sync = data.sync;
        if (data.gitHead) PORTAL.gitHead = data.gitHead;
        if (Array.isArray(data.activityLog)) PORTAL.activityLog = data.activityLog;
      } catch {
        // Ignore malformed
      }
      refreshHeaderMeta();
      renderSidebar();
      if (activeView === 'sync') renderSyncDashboard();
    });

    es.addEventListener('repo_changed', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        if (data.stats) PORTAL.stats = data.stats;
        if (data.gitHead) PORTAL.gitHead = data.gitHead;
        if (data.sync) PORTAL.sync = data.sync;
        if (data.activityEntry) PORTAL.activityLog.unshift(data.activityEntry);
        if (data.graph || data.descriptions) {
          if (data.graph) PORTAL.graph = data.graph;
          if (data.descriptions) PORTAL.descriptions = data.descriptions;
          if (window.RepoWikiGraph) window.RepoWikiGraph.update({ graph: data.graph, descriptions: data.descriptions });
        }
        refreshHeaderMeta();
        renderSidebar();
        if (activeView === 'wiki') renderCurrentPage(true);
        if (activeView === 'sync') renderSyncDashboard();
        if (activeDrawerCtx && codeDrawer.classList.contains('open')) {
          openSourceDrawer(
            activeDrawerCtx.relPath,
            activeDrawerCtx.start,
            activeDrawerCtx.end,
            activeDrawerCtx.fullFile,
          );
        }
        if (data.toast) showToast(data.toast);
      } catch {
        // Ignore parse error
      }
    });

    es.addEventListener('wiki_updated', (ev) => {
      try {
        const data = JSON.parse(ev.data);
        const curPageId = PORTAL.pages[activePageIdx]?.id;
        if (Array.isArray(data.pages) && data.pages.length > 0) {
          PORTAL.pages = data.pages;
          const newIdx = PORTAL.pages.findIndex((p) => p.id === curPageId);
          activePageIdx = newIdx >= 0 ? newIdx : 0;
        }
        if (data.sync) PORTAL.sync = data.sync;
        if (data.activityEntry) PORTAL.activityLog.unshift(data.activityEntry);
        if (data.descriptions) {
          PORTAL.descriptions = data.descriptions;
          if (window.RepoWikiGraph) window.RepoWikiGraph.update({ descriptions: data.descriptions });
        }
        refreshHeaderMeta();
        renderSidebar();
        if (activeView === 'wiki') renderCurrentPage(true);
        if (activeView === 'sync') renderSyncDashboard();
        if (data.toast) showToast(data.toast);
      } catch {
        // Ignore parse error
      }
    });

    es.onerror = () => {
      liveConnected = false;
      refreshHeaderMeta();
    };
  }

  refreshHeaderMeta();
  renderSidebar();
  renderCurrentPage(false);
  connectLiveEventStream();
})();
