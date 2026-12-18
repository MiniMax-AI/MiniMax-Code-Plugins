(() => {
  'use strict';

  const $ = (id) => document.getElementById(id);
  const state = {
    data: null,
    tab: 'overview',
    dirty: false,
    rawRevealed: false,
    check: null,
    logTimer: null,
    loading: false,
    instance: '',
    instances: [],
    discovered: [],
  };

  /* ---------- 基础工具 ---------- */

  async function api(path, options = {}) {
    const init = { method: options.method || 'GET', headers: { accept: 'application/json' } };
    if (options.body !== undefined) {
      init.method = options.method || 'POST';
      init.headers['content-type'] = 'application/json';
      init.body = JSON.stringify(options.body);
    }
    if (state.instance) {
      const join = path.includes('?') ? '&' : '?';
      path += join + 'instance=' + encodeURIComponent(state.instance);
    }
    const response = await fetch(path, init);
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload) {
      const error = new Error((payload && payload.error) || '请求失败（HTTP ' + response.status + '）');
      error.payload = payload;
      error.status = response.status;
      throw error;
    }
    return payload;
  }

  function el(tag, attrs = {}, children = []) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      if (key === 'class') node.className = value;
      else if (key === 'text') node.textContent = value;
      else if (key === 'dataset') Object.assign(node.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') node.addEventListener(key.slice(2).toLowerCase(), value);
      else if (key in node) node[key] = value;
      else node.setAttribute(key, value === true ? '' : String(value));
    }
    for (const child of [].concat(children)) {
      if (child === null || child === undefined || child === false) continue;
      node.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return node;
  }

  let toastTimer = null;
  function toast(message, kind = 'info') {
    const node = $('toast');
    node.textContent = message;
    node.dataset.kind = kind;
    node.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { node.hidden = true; }, 5000);
  }

  function showNotice(message) {
    const node = $('notice');
    if (!message) { node.hidden = true; node.textContent = ''; return; }
    node.textContent = message;
    node.hidden = false;
  }

  function fmtBytes(size) {
    if (!Number.isFinite(size)) return '—';
    if (size < 1024) return size + ' B';
    if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
    return (size / 1024 / 1024).toFixed(1) + ' MB';
  }

  function fmtTime(iso) {
    if (!iso) return '—';
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '—';
    return date.toLocaleString('zh-CN', { hour12: false });
  }

  function pair(term, value) {
    return el('div', { class: 'pair' }, [el('dt', { text: term }), el('dd', { text: value })]);
  }

  function confirmDialog({ title, text, ack, okLabel = '确认' }) {
    return new Promise((resolve) => {
      const dialog = $('confirm-dialog');
      const ackBox = $('confirm-ack');
      const okBtn = $('confirm-ok');
      const cancelBtn = $('confirm-cancel');
      $('confirm-title').textContent = title;
      $('confirm-text').textContent = text;
      $('confirm-ack-wrap').hidden = !ack;
      $('confirm-ack-text').textContent = ack || '';
      okBtn.textContent = okLabel;
      ackBox.checked = false;
      okBtn.disabled = Boolean(ack);

      const cleanup = () => {
        ackBox.onchange = null;
        okBtn.onclick = null;
        cancelBtn.onclick = null;
        dialog.removeEventListener('cancel', onCancel);
      };
      const finish = (value) => {
        cleanup();
        if (dialog.open) dialog.close();
        resolve(value);
      };
      const onCancel = (event) => { event.preventDefault(); finish(false); };

      ackBox.onchange = () => { okBtn.disabled = ack ? !ackBox.checked : false; };
      okBtn.onclick = () => finish(true);
      cancelBtn.onclick = () => finish(false);
      dialog.addEventListener('cancel', onCancel);

      if (typeof dialog.showModal === 'function') {
        if (!dialog.open) dialog.showModal();
      } else {
        finish(window.confirm(text));
      }
    });
  }

  /* ---------- 主题与页签 ---------- */

  function applyTheme(theme) {
    document.documentElement.dataset.theme = theme === 'dark' ? 'dark' : 'light';
  }

  function systemTheme() {
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  function initTheme() {
    const hostUi = window.miniapp && window.miniapp.host && window.miniapp.host.ui;
    if (hostUi && typeof hostUi.subscribe === 'function') {
      try {
        const subscription = hostUi.subscribe(
          (prefs) => applyTheme(prefs && prefs.theme),
          { onError: () => applyTheme(systemTheme()) },
        );
        window.addEventListener('pagehide', () => {
          if (subscription && typeof subscription.dispose === 'function') subscription.dispose();
        }, { once: true });
        return;
      } catch {
        /* 宿主接口不可用时退回系统主题 */
      }
    }
    applyTheme(systemTheme());
    const query = window.matchMedia ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    if (query && typeof query.addEventListener === 'function') {
      query.addEventListener('change', () => applyTheme(systemTheme()));
    }
  }

  function selectTab(name) {
    state.tab = name;
    for (const tab of document.querySelectorAll('[role="tab"]')) {
      const active = tab.dataset.tab === name;
      tab.setAttribute('aria-selected', String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    for (const panel of document.querySelectorAll('[role="tabpanel"]')) {
      panel.hidden = panel.id !== 'panel-' + name;
    }
    if (name === 'logs') void loadLogs();
    if (name === 'instances') void loadInstances();
  }

  function initTabs() {
    const tabs = [...document.querySelectorAll('[role="tab"]')];
    for (const tab of tabs) {
      tab.addEventListener('click', () => selectTab(tab.dataset.tab));
      tab.addEventListener('keydown', (event) => {
        const index = tabs.indexOf(tab);
        let next = -1;
        if (event.key === 'ArrowRight') next = (index + 1) % tabs.length;
        else if (event.key === 'ArrowLeft') next = (index - 1 + tabs.length) % tabs.length;
        else if (event.key === 'Home') next = 0;
        else if (event.key === 'End') next = tabs.length - 1;
        if (next < 0) return;
        event.preventDefault();
        tabs[next].focus();
        selectTab(tabs[next].dataset.tab);
      });
    }
  }

  /* ---------- 概览 ---------- */

  function serviceText(service) {
    if (!service.loaded) return '未加载';
    if (service.state === 'running') return '运行中';
    if (service.state === 'not running') return '已加载，未运行';
    if (service.state === 'xpcproxy') return '启动中';
    return service.state;
  }

  function renderHeader() {
    const { service, targets } = state.data;
    const pill = $('service-pill');
    const running = service.loaded && service.state === 'running';
    pill.dataset.state = running ? 'running' : (service.loaded ? 'stopped' : 'unloaded');
    pill.textContent = serviceText(service);
    const version = service.version ? 'frpc ' + service.version : 'frpc';
    const name = state.data.instance ? state.data.instance.name : '';
    $('subtitle').textContent = (name ? name + ' · ' : '') + targets.label + ' · ' + version;
    renderInstanceSelect();
  }

  function renderInstanceSelect() {
    const select = $('instance-select');
    const list = state.data.instances || [];
    select.replaceChildren(...list.map((item) => el('option', {
      value: item.id,
      text: item.name + ' · ' + (item.state === 'running' ? '运行中' : (item.loaded ? '已加载' : '未加载')),
      selected: item.id === state.instance,
    })));
    if (!list.length) select.append(el('option', { text: '没有实例' }));
  }

  function renderOverview() {
    const { service, config, targets } = state.data;
    const model = config.model;
    const autostart = service.autostart;
    const autostartText = autostart.disabled
      ? '已关闭'
      : (autostart.configured && autostart.runAtLoad ? '已开启' : '未配置');

    const effective = !service.loaded || service.state !== 'running'
      ? '服务未运行'
      : (service.configPendingRestart ? '有改动尚未生效，需重启服务' : '已生效');

    const grid = $('status-grid');
    grid.replaceChildren(
      pair('服务状态', serviceText(service)),
      pair('进程 PID', service.pid ? String(service.pid) : '—'),
      pair('运行时长', service.uptimeText || '—'),
      pair('frpc 版本', service.version || (service.versionError || '—')),
      pair('登录自启', autostartText),
      pair('frps 地址', model ? model.serverAddr + ':' + model.serverPort : '—'),
      pair('鉴权与加密', model ? model.authMethod + ' · TLS ' + (model.tlsEnable ? '开' : '关') : '—'),
      pair('配置是否生效', effective),
      pair('配置文件', targets.configPath),
    );

    const wrap = $('proxy-table-wrap');
    wrap.replaceChildren();
    if (!model || !model.proxies.length) {
      wrap.append(el('p', { class: 'muted', text: '配置里没有任何隧道。' }));
      return;
    }
    const checkByName = new Map((state.check ? state.check.proxies : []).map((item) => [item.name, item]));
    const body = el('tbody', {}, model.proxies.map((proxy) => {
      const checked = checkByName.get(proxy.name);
      const listen = !checked
        ? el('span', { class: 'muted', text: '未检测' })
        : el('span', { class: 'tag ' + (checked.ok ? 'ok' : 'bad'), text: checked.ok ? '在监听 ' + checked.ms + ' ms' : (checked.error || '连不上') });
      return el('tr', {}, [
        el('td', { text: proxy.name }),
        el('td', { text: proxy.type }),
        el('td', { text: proxy.localIP + ':' + proxy.localPort }),
        el('td', {}, [el('span', { class: 'tag ' + (proxy.useEncryption ? 'ok' : ''), text: proxy.useEncryption ? '开' : (proxy.useEncryption === false ? '关' : '未设置') })]),
        el('td', { text: proxy.secretKeySet ? '已配置' : '未设置' }),
        el('td', {}, [listen]),
      ]);
    }));
    wrap.append(el('table', {}, [
      el('thead', {}, [el('tr', {}, [
        el('th', { text: '名称' }), el('th', { text: '类型' }), el('th', { text: '本地地址' }),
        el('th', { text: '隧道加密' }), el('th', { text: '隧道密钥' }), el('th', { text: '本地端口' }),
      ])]),
      body,
    ]));
  }

  function renderCheckResult(payload) {
    const box = $('check-result');
    box.replaceChildren();
    if (!payload) return;
    const { results, checkedAt } = payload;
    const rows = [];
    if (results.frps) {
      rows.push(['frps ' + results.frps.target, results.frps.ok, results.frps.ok ? '连得上 ' + results.frps.ms + ' ms' : (results.frps.error || '连不上')]);
    }
    for (const item of results.proxies) {
      rows.push(['本地 ' + item.name + ' ' + item.target, item.ok, item.ok ? '在监听 ' + item.ms + ' ms' : (item.error || '连不上')]);
    }
    if (results.public) {
      rows.push(['公网入口 ' + results.public.url, results.public.ok, results.public.ok ? 'HTTP ' + results.public.status + ' · ' + results.public.ms + ' ms' : (results.public.error || ('HTTP ' + (results.public.status || '—')))]);
    }
    box.append(el('p', { class: 'muted', text: '检测时间 ' + fmtTime(checkedAt) }));
    if (!rows.length) {
      box.append(el('div', { class: 'msg warn', text: '没有可检测的项目。' }));
      return;
    }
    box.append(el('table', {}, [
      el('thead', {}, [el('tr', {}, [el('th', { text: '检查项' }), el('th', { text: '结果' })])]),
      el('tbody', {}, rows.map(([label, ok, detail]) => el('tr', {}, [
        el('td', { text: label }),
        el('td', {}, [el('span', { class: 'tag ' + (ok ? 'ok' : 'bad'), text: ok ? '正常' : '异常' }), ' ' + detail]),
      ]))),
    ]));
  }

  /* ---------- 配置表单 ---------- */

  function setDirty(value) {
    state.dirty = value;
    $('dirty-flag').textContent = value ? '有未保存的改动' : '';
  }

  // 配置里没写过的开关显示成「未设置」（半选）：用户不碰就不提交，服务端也就不会补写。
  function flagField(key, label, value) {
    const unset = value === null || value === undefined;
    const input = el('input', { type: 'checkbox', dataset: { key } });
    input.checked = !unset && value === true;
    input.indeterminate = unset;
    if (unset) input.dataset.unset = '1';
    const text = el('span', { text: unset ? label + '（配置里未写，勾选才写入）' : label });
    input.addEventListener('change', () => {
      delete input.dataset.unset;
      input.indeterminate = false;
      text.textContent = label;
      setDirty(true);
    });
    return el('label', { class: 'check' }, [input, text]);
  }

  const unsetFlag = (input) => (input.dataset.unset === '1' ? undefined : input.checked);

  // 配置里的类型不在表单支持列表里时，原样带一个选项：没动就不该被悄悄改成第一种类型。
  function typeOptions(current) {
    const list = state.data.options.proxyTypes.map((type) => el('option', { value: type, text: type, selected: type === current }));
    if (current && !state.data.options.proxyTypes.includes(current)) {
      list.unshift(el('option', { value: current, text: current + '（当前配置，表单不支持）', selected: true }));
    }
    return list;
  }

  function renderProxyEditor(proxies) {
    const editor = $('proxy-editor');
    editor.replaceChildren();
    if (!proxies.length) {
      editor.append(el('p', { class: 'muted', text: '还没有隧道，可以点「添加隧道」。' }));
      return;
    }
    proxies.forEach((proxy, index) => {
      const field = (label, input) => el('label', { class: 'field grow' }, [el('span', { text: label }), input]);
      const card = el('div', {
        class: 'proxy-card',
        dataset: {
          originalName: proxy.originalName || '',
          scope: proxy.scope === null || proxy.scope === undefined ? '' : String(proxy.scope),
          index: String(index),
          secretSet: String(Boolean(proxy.secretKeySet)),
          otherKeys: (proxy.otherKeys || []).join(','),
        },
      }, [
        el('div', { class: 'row' }, [
          field('名称', el('input', { type: 'text', dataset: { key: 'name' }, value: proxy.name || '', spellcheck: false, autocomplete: 'off' })),
          el('div', { class: 'field small' }, [
            el('label', { htmlFor: 'proxy-type-' + index, text: '类型' }),
            el('select', { id: 'proxy-type-' + index, dataset: { key: 'type' } }, typeOptions(proxy.type)),
          ]),
          field('本地地址', el('input', { type: 'text', dataset: { key: 'localIP' }, value: proxy.localIP || '', spellcheck: false, autocomplete: 'off' })),
          el('label', { class: 'field small' }, [
            el('span', { text: '本地端口' }),
            el('input', { type: 'number', dataset: { key: 'localPort' }, value: proxy.localPort === null || proxy.localPort === undefined ? '' : String(proxy.localPort), min: '1', max: '65535', inputMode: 'numeric' }),
          ]),
        ]),
        el('div', { class: 'row' }, [
          el('div', { class: 'field grow' }, [
            el('label', { htmlFor: 'proxy-secret-' + index, text: '隧道密钥 secretKey' }),
            el('span', { class: 'secret' }, [
              el('input', {
                id: 'proxy-secret-' + index,
                type: 'password', dataset: { key: 'secretKey' }, autocomplete: 'off', spellcheck: false,
                placeholder: proxy.secretKeySet ? '已配置，留空表示不修改' : '未配置',
              }),
              el('button', {
                type: 'button', class: 'btn ghost', text: '显示',
                onclick: (event) => toggleSecret(event.currentTarget.previousElementSibling, event.currentTarget, 'proxy:' + (proxy.originalName || ''), proxy.secretKeySet),
              }),
            ]),
          ]),
          flagField('useEncryption', '隧道加密', proxy.useEncryption),
          flagField('useCompression', '隧道压缩', proxy.useCompression),
          el('button', {
            type: 'button', class: 'btn danger', text: '删除',
            onclick: () => {
              const name = card.querySelector('[data-key="name"]').value || '这条隧道';
              void confirmDialog({
                title: '删除隧道',
                text: '将从配置里移除「' + name + '」。保存后需要重启服务才会生效，云端访问端也要同步删除。',
                okLabel: '从表单移除',
              }).then((ok) => {
                if (!ok) return;
                card.remove();
                setDirty(true);
                if (!editor.querySelector('.proxy-card')) renderProxyEditor([]);
              });
            },
          }),
        ]),
        proxy.otherKeys && proxy.otherKeys.length
          ? el('p', { class: 'muted', text: '未在此编辑的字段（会原样保留）：' + proxy.otherKeys.join('、') })
          : null,
      ]);
      editor.append(card);
    });
  }

  async function toggleSecret(input, button, field, isSet) {
    if (input.type === 'password') {
      if (!input.value && isSet && field) {
        try {
          const payload = await api('/api/config/secret?field=' + encodeURIComponent(field));
          input.value = payload.value || '';
          input.dataset.fetched = input.value;
        } catch (error) {
          toast('读取密钥失败：' + error.message, 'error');
          return;
        }
      }
      input.type = 'text';
      button.textContent = '隐藏';
    } else {
      if (input.dataset.fetched !== undefined && input.value === input.dataset.fetched) {
        input.value = '';
        delete input.dataset.fetched;
      }
      input.type = 'password';
      button.textContent = '显示';
    }
  }

  function renderConfigForm() {
    const config = state.data.config;
    const blocked = $('config-blocked');
    const editable = Boolean(config.exists && config.editable && config.model);

    if (!config.exists) {
      blocked.hidden = false;
      blocked.replaceChildren(el('h2', { text: '读不到配置文件' }), el('p', { text: config.error || '配置文件不存在或无法读取。' }));
    } else if (!config.editable) {
      blocked.hidden = false;
      blocked.replaceChildren(
        el('h2', { text: '这份配置暂时只能查看' }),
        el('p', { text: '配置里有表单无法安全处理的写法，为避免写坏配置，已停用表单编辑。' }),
        el('ul', {}, (config.problems || []).map((item) => el('li', { text: '第 ' + item.line + ' 行：' + item.reason }))),
      );
    } else {
      blocked.hidden = true;
      blocked.replaceChildren();
    }

    $('fs-server').disabled = !editable;
    $('fs-proxies').disabled = !editable;
    $('validate-btn').disabled = !editable;
    $('save-btn').disabled = !editable;
    $('save-restart-btn').disabled = !editable;
    $('add-proxy-btn').disabled = !editable;

    if (editable) {
      const model = config.model;
      $('f-serverAddr').value = model.serverAddr || '';
      $('f-serverPort').value = model.serverPort === null || model.serverPort === undefined ? '' : String(model.serverPort);
      $('f-authMethod').value = model.authMethod || 'token';
      $('f-authToken').value = '';
      $('f-authToken').type = 'password';
      $('f-authToken').placeholder = model.authTokenSet ? '已配置，留空表示不修改' : '未配置';
      delete $('f-authToken').dataset.fetched;
      $('reveal-authToken').textContent = '显示';
      const tls = $('f-tlsEnable');
      const tlsUnset = model.tlsEnable === null || model.tlsEnable === undefined;
      tls.checked = !tlsUnset && model.tlsEnable === true;
      tls.indeterminate = tlsUnset;
      if (tlsUnset) tls.dataset.unset = '1'; else delete tls.dataset.unset;
      $('f-tlsEnable-hint').textContent = tlsUnset ? '配置里没写这一项：不碰就不会写；勾选后会写入 true。' : '';
      const levels = $('f-logLevel');
      const levelOptions = state.data.options.logLevels.map((level) => el('option', { value: level, text: level, selected: level === model.logLevel }));
      // 配置里没有 log.level 时给一个「未设置」选项，避免顺手保存就把 info 写进去。
      if (!model.logLevel) levelOptions.unshift(el('option', { value: '', text: '（未设置）', selected: true }));
      levels.replaceChildren(...levelOptions);
      renderProxyEditor(model.proxies || []);
      setDirty(false);
    }

    state.rawRevealed = false;
    $('raw-toggle-btn').textContent = '显示明文';
    $('raw-note').textContent = '默认脱敏显示，密钥以占位符代替。';
    $('raw-view').textContent = config.raw || '';
  }

  function collectForm() {
    const problems = [];
    const port = (input, label) => {
      if (input.value.trim() === '') { problems.push(label + '不能为空'); return null; }
      const value = Number(input.value);
      if (!Number.isInteger(value)) { problems.push(label + '必须是整数'); return null; }
      return value;
    };
    const proxies = [...document.querySelectorAll('#proxy-editor .proxy-card')].map((card) => {
      const read = (key) => card.querySelector('[data-key="' + key + '"]');
      const name = read('name').value.trim();
      const localPort = port(read('localPort'), '隧道 ' + (name || '（未命名）') + ' 的本地端口');
      return {
        originalName: card.dataset.originalName || null,
        scope: card.dataset.scope === '' || card.dataset.scope === undefined ? null : Number(card.dataset.scope),
        name,
        type: read('type').value,
        secretKey: read('secretKey').value.trim(),
        localIP: read('localIP').value.trim(),
        localPort,
        useEncryption: unsetFlag(read('useEncryption')),
        useCompression: unsetFlag(read('useCompression')),
      };
    });
    return {
      problems,
      changes: {
        serverAddr: $('f-serverAddr').value.trim(),
        serverPort: port($('f-serverPort'), '服务端端口'),
        authMethod: $('f-authMethod').value,
        authToken: $('f-authToken').value.trim(),
        tlsEnable: unsetFlag($('f-tlsEnable')),
        logLevel: $('f-logLevel').value,
        proxies,
      },
    };
  }

  function renderConfigResult(payload) {
    const box = $('config-result');
    box.replaceChildren();
    if (!payload) return;

    if (payload.message) box.append(el('div', { class: 'msg ok', text: payload.message }));
    if (payload.errors && payload.errors.length) {
      box.append(el('div', { class: 'msg error' }, [
        el('strong', { text: '没有通过：' }),
        el('ul', {}, payload.errors.map((item) => el('li', { text: item }))),
      ]));
    }
    if (payload.warnings && payload.warnings.length) {
      box.append(el('div', { class: 'msg warn' }, [
        el('strong', { text: '注意：' }),
        el('ul', {}, payload.warnings.map((item) => el('li', { text: item }))),
      ]));
    }
    if (payload.changes && payload.changes.length) {
      const cloud = payload.changes.some((item) => item.risk === 'cloud');
      box.append(el('div', { class: 'msg' + (cloud ? ' warn' : '') }, [
        el('strong', { text: '将要改动：' }),
        el('ul', {}, payload.changes.map((item) => el('li', {}, [
          item.risk === 'cloud' ? el('span', { class: 'tag cloud', text: '需同步云端' }) : null,
          ' ' + item.text,
        ]))),
        cloud ? el('p', { class: 'muted', text: '标了「需同步云端」的改动要同时改服务端上的 frps.toml 或 frpc-visitor.toml，否则隧道会断开。' }) : null,
      ]));
    }
    if (payload.verify) {
      box.append(el('div', { class: 'msg ' + (payload.verify.ok ? 'ok' : 'error'), text: (payload.verify.ok ? 'frpc 校验通过：' : 'frpc 校验失败：') + payload.verify.message }));
    }
    if (payload.backup) {
      box.append(el('div', { class: 'msg ok', text: '已备份改动前的配置：' + payload.backup.id }));
    }
    if (payload.restart) {
      box.append(el('div', { class: 'msg ' + (payload.restart.ok ? 'ok' : 'error'), text: payload.restart.message }));
    }
    if (payload.preview) {
      box.append(el('details', {}, [
        el('summary', { text: '查看改动后的配置（脱敏）' }),
        el('pre', { class: 'code', text: payload.preview }),
      ]));
    }
  }

  function renderBackups() {
    const box = $('backup-list');
    box.replaceChildren();
    const backups = state.data.backups || [];
    if (!backups.length) {
      box.append(el('p', { class: 'muted', text: '还没有备份。' }));
      return;
    }
    box.append(el('table', {}, [
      el('thead', {}, [el('tr', {}, [el('th', { text: '时间' }), el('th', { text: '大小' }), el('th', { text: '操作' })])]),
      el('tbody', {}, backups.map((item) => el('tr', {}, [
        el('td', { text: fmtTime(item.mtime) }),
        el('td', { text: fmtBytes(item.size) }),
        el('td', {}, [el('button', {
          type: 'button', class: 'btn ghost', text: '恢复',
          onclick: () => { void restoreBackup(item); },
        })]),
      ]))),
    ]));
  }

  /* ---------- 服务 ---------- */

  function renderService() {
    const { service, targets } = state.data;
    const running = service.loaded && service.state === 'running';
    $('service-summary').textContent = '当前状态：' + serviceText(service)
      + (service.pid ? '（PID ' + service.pid + '，已运行 ' + (service.uptimeText || '—') + '）' : '')
      + (service.error ? '。' + service.error : '');

    // 没有 launchd 标签的实例拼不出 launchctl 目标，服务端会拒绝；按钮也一并关掉。
    const manageable = Boolean(targets.plistFound && targets.label);
    $('start-btn').disabled = !manageable || running;
    $('restart-btn').disabled = !manageable;
    $('stop-btn').disabled = !manageable || !service.loaded;

    const toggle = $('autostart-toggle');
    toggle.disabled = !manageable;
    toggle.checked = Boolean(targets.plistFound && targets.runAtLoad && !service.autostart.disabled);
    $('autostart-note').textContent = service.autostart.disabled
      ? '已关闭：当前正在运行的实例不受影响，但 launchd 会拒绝再次加载它；启动或重启前请先打开这个开关。'
      : (targets.runAtLoad ? '由 LaunchAgent 的 RunAtLoad 控制，登录时自动启动。' : 'LaunchAgent 没有开启 RunAtLoad。');

    const grid = $('paths-grid');
    grid.replaceChildren(
      pair('服务标签', targets.label),
      pair('launchd 域', targets.domain),
      pair('LaunchAgent', targets.plistPath + (targets.plistFound ? '' : '（未找到）')),
      pair('frpc 可执行文件', targets.binaryPath),
      pair('配置文件', targets.configPath),
      pair('日志文件', targets.logPath),
    );
  }

  function renderActionResult(payload) {
    const box = $('action-result');
    const output = $('action-output');
    box.replaceChildren();
    if (!payload) { output.hidden = true; output.textContent = ''; return; }
    box.append(el('div', { class: 'msg ' + (payload.ok ? 'ok' : 'error'), text: payload.message || (payload.ok ? '完成' : '失败') }));
    const commands = payload.commands || [];
    if (commands.length) {
      output.hidden = false;
      output.textContent = commands.map((item) => '$ ' + item.command + '\n' + (item.output || '（无输出）') + '\n[退出码 ' + item.code + ']').join('\n\n');
    } else {
      output.hidden = true;
      output.textContent = '';
    }
  }

  /* ---------- 日志 ---------- */

  async function loadLogs() {
    try {
      const lines = $('log-lines').value;
      const info = await api('/api/logs?lines=' + encodeURIComponent(lines));
      $('log-view').textContent = info.exists ? (info.lines.join('\n') || '（日志为空）') : '（日志文件还不存在）';
      $('log-meta').textContent = info.exists
        ? info.path + ' · ' + fmtBytes(info.size) + ' · 更新于 ' + fmtTime(info.mtime) + (info.truncated ? ' · 只显示末尾部分' : '')
        : info.path;
    } catch (error) {
      $('log-meta').textContent = '读取日志失败：' + error.message;
    }
  }

  function setAutoRefresh(enabled) {
    clearInterval(state.logTimer);
    state.logTimer = null;
    if (enabled) state.logTimer = setInterval(() => { if (state.tab === 'logs') void loadLogs(); }, 5000);
  }

  /* ---------- 动作 ---------- */

  function applyState(payload) {
    if (!payload || !payload.state) return;
    state.data = payload.state;
    state.instances = payload.state.instances || [];
    // 页面显示哪个实例，操作就必须打到哪个实例：永远以服务端刚返回的那一个为准。
    // 否则「设为当前」之后会出现「看着 B、却操作 A」的错位。
    if (payload.state.instance && payload.state.instance.id) state.instance = payload.state.instance.id;
    else if (!state.instance) state.instance = payload.state.activeInstance || '';
    showNotice('');
    renderHeader();
    renderOverview();
    renderService();
    renderBackups();
    renderConfigForm();
    renderInstancePanel();
  }

  async function refresh() {
    if (state.loading) return;
    state.loading = true;
    $('refresh-btn').disabled = true;
    try {
      const data = await api('/api/state');
      state.data = data;
      state.instances = data.instances || [];
      if (data.instance && data.instance.id) state.instance = data.instance.id;
      else if (!state.instance) state.instance = data.activeInstance || '';
      showNotice('');
      renderHeader();
      renderOverview();
      renderService();
      renderBackups();
      if (!state.dirty) renderConfigForm();
      if (state.tab === 'logs') await loadLogs();
      if (state.tab === 'instances') await loadInstances();
    } catch (error) {
      showNotice('读取状态失败：' + error.message);
    } finally {
      state.loading = false;
      $('refresh-btn').disabled = false;
    }
  }

  async function validateConfig() {
    const { problems, changes } = collectForm();
    if (problems.length) { renderConfigResult({ errors: problems }); return; }
    $('validate-btn').disabled = true;
    try {
      const payload = await api('/api/config/validate', { body: { changes } });
      renderConfigResult(payload);
    } catch (error) {
      renderConfigResult({ errors: [error.message] });
    } finally {
      $('validate-btn').disabled = false;
    }
  }

  async function saveConfig(withRestart) {
    const { problems, changes } = collectForm();
    if (problems.length) { renderConfigResult({ errors: problems }); return; }
    if (withRestart) {
      const ok = await confirmDialog({
        title: '保存并重启服务',
        text: '会先校验并备份，再写入配置，然后重启 frpc。重启期间公网访问会短暂中断。',
        ack: '我知道这会中断公网访问',
        okLabel: '保存并重启',
      });
      if (!ok) return;
    }
    $('save-btn').disabled = true;
    $('save-restart-btn').disabled = true;
    try {
      const payload = await api('/api/config/save', { body: { changes, restart: withRestart, confirm: withRestart ? 'restart' : undefined } });
      renderConfigResult(payload);
      applyState(payload);
      if (payload.restart) renderActionResult(payload.restart);
      toast(payload.unchanged ? '配置没有变化' : '配置已保存', 'ok');
    } catch (error) {
      const payload = error.payload || {};
      renderConfigResult({ errors: payload.errors && payload.errors.length ? payload.errors : [error.message], verify: payload.verify });
      toast('保存失败', 'error');
    } finally {
      $('save-btn').disabled = false;
      $('save-restart-btn').disabled = false;
    }
  }

  async function restoreBackup(item) {
    const ok = await confirmDialog({
      title: '恢复备份',
      text: '将用 ' + fmtTime(item.mtime) + ' 的备份覆盖当前配置。当前配置会先自动备份。恢复后需要重启服务才会生效。',
      okLabel: '恢复这份备份',
    });
    if (!ok) return;
    try {
      const payload = await api('/api/backups/restore', { body: { id: item.id, confirm: 'restore' } });
      applyState(payload);
      renderConfigResult({ message: '已恢复备份 ' + item.id, verify: payload.verify, backup: payload.backup });
      toast('已恢复备份', 'ok');
    } catch (error) {
      renderConfigResult({ errors: [error.message], verify: error.payload && error.payload.verify });
      toast('恢复失败', 'error');
    }
  }

  async function runServiceAction(action) {
    const needsAck = action === 'stop';
    const copy = {
      start: { title: '启动服务', text: '将加载 LaunchAgent 并启动 frpc。', okLabel: '启动' },
      stop: { title: '停止服务', text: '将卸载 LaunchAgent 并停止 frpc。公网访问会立刻断开，下次登录 macOS 时才会自动恢复。', ack: '我知道这会断开公网访问', okLabel: '停止服务' },
      restart: { title: '重启服务', text: '会先结束当前 frpc 进程再启动，公网访问会短暂中断。', okLabel: '重启' },
    }[action];
    const ok = await confirmDialog(copy);
    if (!ok) return;
    try {
      const payload = await api('/api/service/' + action, { body: { confirm: action } });
      applyState(payload);
      renderActionResult(payload);
      toast(payload.message, payload.ok ? 'ok' : 'error');
    } catch (error) {
      renderActionResult({ ok: false, message: error.message });
      toast('操作失败', 'error');
    }
  }

  async function toggleAutostart(enabled) {
    if (!enabled) {
      const ok = await confirmDialog({
        title: '关闭登录自启',
        text: '关闭后，登录 macOS 时不会再自动启动 frpc，需要手动启动。',
        okLabel: '关闭自启',
      });
      if (!ok) { $('autostart-toggle').checked = true; return; }
    }
    try {
      const payload = await api('/api/service/autostart', { body: { enabled, confirm: enabled ? undefined : 'disable' } });
      applyState(payload);
      renderActionResult(payload);
      toast(payload.message, payload.ok ? 'ok' : 'error');
    } catch (error) {
      renderActionResult({ ok: false, message: error.message });
      $('autostart-toggle').checked = !enabled;
      toast('操作失败', 'error');
    }
  }

  async function runCheck() {
    const publicUrl = $('public-url').value.trim();
    $('check-btn').disabled = true;
    try {
      const payload = await api('/api/check', { body: { publicUrl } });
      state.check = payload.results;
      renderCheckResult(payload);
      renderOverview();
    } catch (error) {
      $('check-result').replaceChildren(el('div', { class: 'msg error', text: '检测失败：' + error.message }));
    } finally {
      $('check-btn').disabled = false;
    }
  }

  async function savePublicUrl() {
    try {
      const payload = await api('/api/settings', { body: { publicUrl: $('public-url').value.trim() } });
      state.data.settings = payload.settings;
      $('public-url').value = payload.settings.publicUrl;
      toast(payload.settings.publicUrl ? '已记住公网入口' : '已清空公网入口', 'ok');
    } catch (error) {
      toast('保存失败：' + error.message, 'error');
    }
  }

  async function toggleRaw() {
    const button = $('raw-toggle-btn');
    if (state.rawRevealed) {
      state.rawRevealed = false;
      button.textContent = '显示明文';
      $('raw-note').textContent = '默认脱敏显示，密钥以占位符代替。';
      $('raw-view').textContent = state.data.config.raw || '';
      return;
    }
    try {
      const payload = await api('/api/config/raw?reveal=1');
      state.rawRevealed = true;
      button.textContent = '恢复脱敏';
      $('raw-note').textContent = '当前显示明文，密钥可见。';
      $('raw-view').textContent = payload.text;
    } catch (error) {
      toast('读取原文失败：' + error.message, 'error');
    }
  }

  /* ---------- 实例 ---------- */

  function instanceStateText(item) {
    if (item.state === 'running') return '运行中' + (item.pid ? '（PID ' + item.pid + '）' : '');
    if (item.loaded) return '已加载，未运行';
    return '未加载';
  }

  function renderInstancePanel() {
    const grid = $('instance-grid');
    const current = state.data.instance;
    const active = (state.data.instances || []).find((item) => item.id === state.instance);
    grid.replaceChildren(
      pair('实例名称', current ? current.name : '—'),
      pair('服务标签', state.data.targets.label || '—'),
      pair('状态', active ? instanceStateText(active) : '—'),
      pair('配置文件', state.data.targets.configPath),
      pair('备份数量', String((state.data.backups || []).length)),
    );

    const box = $('instance-list');
    box.replaceChildren();
    const list = state.data.instances || [];
    if (!list.length) {
      box.append(el('p', { class: 'muted', text: '还没有登记任何实例。' }));
    } else {
      box.append(el('table', {}, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: '名称' }), el('th', { text: '服务标签' }), el('th', { text: '状态' }),
          el('th', { text: '配置文件' }), el('th', { text: '操作' }),
        ])]),
        el('tbody', {}, list.map((item) => el('tr', {}, [
          el('td', { text: item.name + (item.active ? '（当前）' : '') }),
          el('td', { text: item.label || '—' }),
          el('td', {}, [el('span', { class: 'tag ' + (item.state === 'running' ? 'ok' : ''), text: instanceStateText(item) })]),
          el('td', { class: 'path', text: item.configPath || '—' }),
          el('td', {}, [
            el('div', { class: 'row' }, [
              el('button', {
                type: 'button', class: 'btn ghost', text: '查看',
                onclick: () => { void switchInstance(item.id); },
              }),
              item.active ? null : el('button', {
                type: 'button', class: 'btn ghost', text: '设为当前',
                onclick: () => { void activateInstance(item.id); },
              }),
              list.length > 1 ? el('button', {
                type: 'button', class: 'btn danger', text: '移除',
                onclick: () => { void removeInstance(item); },
              }) : null,
            ]),
          ]),
        ]))),
      ]));
    }

    const found = $('instance-discovered');
    found.replaceChildren();
    const discovered = state.discovered || [];
    if (!discovered.length) {
      found.append(el('p', { class: 'muted', text: '本机没有发现其他跑 frpc 的作业。' }));
    } else {
      found.append(el('table', {}, [
        el('thead', {}, [el('tr', {}, [
          el('th', { text: '服务标签' }), el('th', { text: '配置文件' }), el('th', { text: '操作' }),
        ])]),
        el('tbody', {}, discovered.map((item) => el('tr', {}, [
          el('td', { text: item.label || '—' }),
          el('td', { class: 'path', text: item.configPath || '—' }),
          el('td', {}, [el('button', {
            type: 'button', class: 'btn primary', text: '添加',
            onclick: () => { void addDiscoveredInstance(item); },
          })]),
        ]))),
      ]));
    }
  }

  async function loadInstances() {
    try {
      const payload = await api('/api/instances');
      state.instances = payload.instances || [];
      state.discovered = payload.discovered || [];
      renderInstancePanel();
    } catch (error) {
      toast('读取实例列表失败：' + error.message, 'error');
    }
  }

  async function switchInstance(id) {
    if (state.dirty) {
      const ok = await confirmDialog({
        title: '切换实例',
        text: '当前实例有未保存的改动，切换后这些改动会丢失。',
        okLabel: '放弃改动并切换',
      });
      if (!ok) { renderInstanceSelect(); return; }
    }
    state.instance = id;
    state.check = null;
    state.dirty = false;
    setDirty(false);
    await refresh();
    toast('已切换到 ' + (state.data.instance ? state.data.instance.name : id), 'ok');
  }

  async function activateInstance(id) {
    try {
      const payload = await api('/api/instances', { body: { action: 'activate', id } });
      applyState(payload);
      await loadInstances();
      toast('已设为当前实例', 'ok');
    } catch (error) {
      toast('设置失败：' + error.message, 'error');
    }
  }

  async function removeInstance(item) {
    const ok = await confirmDialog({
      title: '移除实例',
      text: '将从本应用里移除「' + item.name + '」。这只影响本应用的登记，不会删除它的配置文件、LaunchAgent 或备份。',
      okLabel: '移除登记',
    });
    if (!ok) return;
    try {
      const payload = await api('/api/instances', { body: { action: 'remove', id: item.id } });
      state.instance = payload.state.activeInstance;
      applyState(payload);
      await loadInstances();
      toast('已移除 ' + item.name, 'ok');
    } catch (error) {
      toast('移除失败：' + error.message, 'error');
    }
  }

  async function addDiscoveredInstance(item) {
    try {
      const payload = await api('/api/instances', { body: { action: 'add', plistPath: item.plistPath } });
      state.instance = payload.state.activeInstance;
      applyState(payload);
      await loadInstances();
      toast('已添加 ' + (item.label || '实例'), 'ok');
    } catch (error) {
      toast('添加失败：' + error.message, 'error');
    }
  }

  async function addManualInstance() {
    const label = $('new-instance-label').value.trim();
    const configPath = $('new-instance-config').value.trim();
    const binaryPath = $('new-instance-binary').value.trim();
    const logPath = $('new-instance-log').value.trim();
    if (!label || !configPath) { toast('服务标签和配置文件路径都要填', 'error'); return; }
    try {
      const payload = await api('/api/instances', { body: { action: 'add', label, configPath, binaryPath, logPath } });
      state.instance = payload.state.activeInstance;
      applyState(payload);
      await loadInstances();
      $('new-instance-label').value = '';
      $('new-instance-config').value = '';
      $('new-instance-binary').value = '';
      $('new-instance-log').value = '';
      toast('已添加 ' + label, 'ok');
    } catch (error) {
      toast('添加失败：' + error.message, 'error');
    }
  }

  /* ---------- 启动 ---------- */

  function init() {
    initTheme();
    initTabs();

    $('refresh-btn').addEventListener('click', () => { void refresh(); });
    $('config-form').addEventListener('submit', (event) => event.preventDefault());
    $('config-form').addEventListener('input', () => setDirty(true));
    $('config-form').addEventListener('change', () => setDirty(true));
    $('validate-btn').addEventListener('click', () => { void validateConfig(); });
    $('save-btn').addEventListener('click', () => { void saveConfig(false); });
    $('save-restart-btn').addEventListener('click', () => { void saveConfig(true); });
    $('add-proxy-btn').addEventListener('click', () => {
      // 保留表单里已经改过但还没保存的内容，只在末尾追加一条空隧道。
      const kept = [...document.querySelectorAll('#proxy-editor .proxy-card')].map((card) => {
        const read = (key) => card.querySelector('[data-key="' + key + '"]');
        const port = read('localPort').value.trim();
        return {
          originalName: card.dataset.originalName || null,
          scope: card.dataset.scope === '' || card.dataset.scope === undefined ? null : Number(card.dataset.scope),
          name: read('name').value,
          type: read('type').value,
          secretKey: read('secretKey').value,
          secretKeySet: card.dataset.secretSet === 'true',
          localIP: read('localIP').value,
          localPort: port === '' ? '' : Number(port),
          useEncryption: read('useEncryption').dataset.unset === '1' ? null : read('useEncryption').checked,
          useCompression: read('useCompression').dataset.unset === '1' ? null : read('useCompression').checked,
          otherKeys: card.dataset.otherKeys ? card.dataset.otherKeys.split(',') : [],
        };
      });
      const blank = {
        originalName: null, name: '', type: 'stcp', secretKey: '', secretKeySet: false,
        localIP: '127.0.0.1', localPort: '', useEncryption: true, useCompression: false, otherKeys: [],
      };
      renderProxyEditor(kept.concat([blank]));
      setDirty(true);
      const cards = document.querySelectorAll('#proxy-editor .proxy-card');
      const last = cards[cards.length - 1];
      if (last) last.querySelector('[data-key="name"]').focus();
    });
    $('f-tlsEnable').addEventListener('change', (event) => {
      const input = event.currentTarget;
      delete input.dataset.unset;
      input.indeterminate = false;
      $('f-tlsEnable-hint').textContent = '';
    });
    $('reveal-authToken').addEventListener('click', (event) => {
      const input = $('f-authToken');
      void toggleSecret(input, event.currentTarget, 'authToken', state.data.config.model ? state.data.config.model.authTokenSet : false);
    });
    $('raw-toggle-btn').addEventListener('click', () => { void toggleRaw(); });
    $('start-btn').addEventListener('click', () => { void runServiceAction('start'); });
    $('restart-btn').addEventListener('click', () => { void runServiceAction('restart'); });
    $('stop-btn').addEventListener('click', () => { void runServiceAction('stop'); });
    $('autostart-toggle').addEventListener('change', (event) => { void toggleAutostart(event.currentTarget.checked); });
    $('check-btn').addEventListener('click', () => { void runCheck(); });
    $('save-url-btn').addEventListener('click', () => { void savePublicUrl(); });
    $('instance-select').addEventListener('change', (event) => { void switchInstance(event.currentTarget.value); });
    $('add-instance-btn').addEventListener('click', () => { void addManualInstance(); });
    $('log-refresh-btn').addEventListener('click', () => { void loadLogs(); });
    $('log-lines').addEventListener('change', () => { void loadLogs(); });
    $('log-auto').addEventListener('change', (event) => setAutoRefresh(event.currentTarget.checked));

    void refresh().then(() => {
      if (state.data && state.data.settings) $('public-url').value = state.data.settings.publicUrl || '';
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
