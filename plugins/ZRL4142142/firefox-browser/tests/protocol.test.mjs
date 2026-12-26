import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import net from 'node:net';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { normalizeArgs } from '../server/lib/tools-runtime.mjs';
import { TOOLS } from '../server/lib/tool-definitions.mjs';
import { Bridge, BridgeError } from '../server/lib/bridge.mjs';
import { registerNativeHost, hostFilePaths } from '../server/lib/host-install.mjs';
import { buildXpi } from '../server/lib/xpi.mjs';
import { EXTENSION_ID, NATIVE_HOST_NAME } from '../server/lib/constants.mjs';
import { firefoxNativeHostDirs } from '../server/lib/paths.mjs';
import {
  ROOT,
  SERVER_DIR,
  EXTENSION_DIR,
  makeTempEnv,
  waitFor,
  sleep,
  encodeNativeFrame,
  NativeReader,
  spawnHost,
  parseZip,
} from './helpers.mjs';

test('tool definitions expose the 20 declared tools with schemas', () => {
  assert.equal(TOOLS.length, 20);
  const names = TOOLS.map((t) => t.name);
  assert.deepEqual(new Set(names), new Set([
    'group_status', 'tab_open', 'tab_close', 'group_done', 'tab_adopt', 'goto', 'snapshot', 'locate',
    'click', 'hover', 'type', 'fill_form', 'press_key', 'scroll', 'read_text', 'screenshot', 'wait_for',
    'attach_files', 'need_human', 'version',
  ]));
  for (const tool of TOOLS) {
    assert.equal(tool.inputSchema.type, 'object', tool.name);
    assert.ok(tool.description && tool.description.length > 20, tool.name);
  }
});

test('normalizeArgs validates and sanitizes tool arguments', () => {
  assert.deepEqual(normalizeArgs('group_status', { task: 'GitHub 通知整理', autoCreate: true, bogus: 1 }), {
    task: 'GitHub 通知整理',
    autoCreate: true,
  });
  assert.deepEqual(normalizeArgs('click', { tabId: '5', ref: 'e1', browser: 'firefox', force: 'true' }), {
    tabId: 5,
    ref: 'e1',
    force: true,
  });
  assert.deepEqual(normalizeArgs('type', { tabId: 5, text: '' }), { tabId: 5, text: '' });
  assert.deepEqual(normalizeArgs('scroll', { tabId: 5, amount: 1.5 }), { tabId: 5, amount: 1.5 });
  assert.deepEqual(normalizeArgs('need_human', { tabId: 5, kind: 'login', waitSec: 0 }), {
    tabId: 5,
    kind: 'login',
    waitSec: 0,
  });
  assert.throws(() => normalizeArgs('click', { tabId: 5 }), /provide ref, or both x and y/);
  assert.throws(() => normalizeArgs('click', { tabId: 5, x: 10 }), /provide ref, or both x and y/);
  assert.throws(() => normalizeArgs('click', { tabId: 'abc', ref: 'e1' }), /must be an integer/);
  assert.throws(() => normalizeArgs('snapshot', { tabId: 5, filter: 'everything' }), /must be one of/);
  assert.throws(() => normalizeArgs('fill_form', { tabId: 5, fields: [] }), /between 1 and 50/);
  assert.throws(() => normalizeArgs('fill_form', { tabId: 5, fields: [{ ref: 'e1', value: NaN }] }), /finite number/);
  assert.throws(() => normalizeArgs('attach_files', { tabId: 5, ref: 'e1', paths: [] }), /non-empty array/);
  assert.throws(() => normalizeArgs('need_human', { tabId: 5, waitSec: 101 }), /must be <= 100/);
  assert.throws(() => normalizeArgs('nope', {}), /unknown tool/);
  assert.throws(() => normalizeArgs('group_status', []), /must be an object/);
  assert.throws(() => normalizeArgs('group_status', { task: '   ' }), /must not be empty/);
});

test('Firefox UI pages are CSP-safe and script element ids exist in markup', async () => {
  for (const page of ['popup', 'sidebar']) {
    const html = await fs.readFile(path.join(EXTENSION_DIR, page + '.html'), 'utf8');
    const js = await fs.readFile(path.join(EXTENSION_DIR, page + '.js'), 'utf8');
    assert.ok(!/\son[a-z]+\s*=/i.test(html), page + '.html has an inline event handler');
    assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), page + '.html has an inline script');
    assert.ok(!/https?:\/\//i.test(html), page + '.html must not load remote resources');
    assert.ok(!/javascript:/i.test(html), page + '.html must not use javascript: URLs');
    assert.ok(html.includes('href="ui.css"') && html.includes(page + '.css'), page + ' links shared/local CSS');
    assert.ok(html.includes('src="' + page + '.js" defer'), page + ' loads its script with defer');
    const ids = new Set([...html.matchAll(/id="([^"]+)"/g)].map((m) => m[1]));
    const refs = new Set([...js.matchAll(/\$\('([^']+)'\)/g)].map((m) => m[1]));
    for (const ref of refs) assert.ok(ids.has(ref), page + '.js references missing #' + ref);
    assert.ok(refs.size > 10, page + '.js should wire the UI elements');
  }
});

test('bridge authenticates the native host and correlates calls', async () => {
  const bridge = new Bridge({ helloTimeoutMs: 300 });
  await bridge.start();
  try {
    assert.equal(bridge.server.address().address, '127.0.0.1');
    const bad = net.connect(bridge.port, '127.0.0.1');
    bad.write(JSON.stringify({ type: 'host_hello', token: 'wrong', pid: 1, version: '1.0.0' }) + '\n');
    await new Promise((resolve) => bad.once('close', resolve));
    assert.equal(bridge.isConnected(), false);

    const sock = net.connect(bridge.port, '127.0.0.1');
    sock.setEncoding('utf8');
    let buf = '';
    const inbox = [];
    const waiters = [];
    sock.on('data', (chunk) => {
      buf += chunk;
      let idx;
      while ((idx = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, idx);
        buf = buf.slice(idx + 1);
        if (!line.trim()) continue;
        const msg = JSON.parse(line);
        const w = waiters.shift();
        if (w) w(msg);
        else inbox.push(msg);
      }
    });
    const next = () => inbox.length ? Promise.resolve(inbox.shift()) : new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error('bridge message timeout')), 2000);
      waiters.push((msg) => { clearTimeout(timer); resolve(msg); });
    });
    sock.write(JSON.stringify({ type: 'host_hello', token: bridge.token, pid: process.pid, hostname: 'testhost', version: '9.9.9' }) + '\n');
    await waitFor(() => bridge.isConnected(), { label: 'bridge connected' });
    const hello = await next();
    assert.equal(hello.type, 'native');
    assert.equal(hello.msg.type, 'hello');
    assert.equal(hello.msg.hostName, 'testhost');
    sock.write(JSON.stringify({ type: 'native', msg: { type: 'ext_hello', version: '1.0.0', userAgent: 'Firefox/143.0' } }) + '\n');
    await waitFor(() => bridge.extensionInfo?.version === '1.0.0', { label: 'extension hello' });
    assert.match(bridge.extensionInfo.userAgent, /Firefox/);

    const callPromise = bridge.call('snapshot', { tabId: 7 }, { timeoutMs: 2000 });
    const callMsg = await next();
    assert.equal(callMsg.msg.type, 'call');
    assert.equal(callMsg.msg.tool, 'snapshot');
    assert.deepEqual(callMsg.msg.args, { tabId: 7 });
    sock.write(JSON.stringify({ type: 'native', msg: { type: 'result', id: callMsg.msg.id, ok: true, result: { text: 'ok' } } }) + '\n');
    assert.deepEqual(await callPromise, { text: 'ok' });

    const errPromise = bridge.call('locate', { tabId: 7, query: 'x' }, { timeoutMs: 2000 });
    const errCall = await next();
    sock.write(JSON.stringify({ type: 'native', msg: { type: 'result', id: errCall.msg.id, ok: false, error: 'boom', code: 'PAGE_ERROR' } }) + '\n');
    await assert.rejects(errPromise, (e) => e instanceof BridgeError && e.code === 'PAGE_ERROR' && /boom/.test(e.message));

    sock.destroy();
    await waitFor(() => !bridge.isConnected(), { label: 'bridge detached' });
    await assert.rejects(bridge.call('version', {}), (e) => e instanceof BridgeError && e.code === 'NOT_CONNECTED');
  } finally {
    await bridge.close();
  }
});

test('host registration writes into the isolated HOME and native host frames RPC', async () => {
  const tmp = await makeTempEnv();
  let host = null;
  const bridge = new Bridge({ log: () => {} });
  await bridge.start();
  try {
    assert.deepEqual(firefoxNativeHostDirs(tmp.env), [path.join(tmp.home, '.mozilla', 'native-messaging-hosts')]);
    const info = registerNativeHost({
      env: tmp.env,
      serverDir: SERVER_DIR,
      port: bridge.port,
      token: bridge.token,
      nodePath: process.execPath,
    });
    assert.equal(info.ok, true, info.errors.join('; '));
    assert.equal(info.manifestPaths.length, 2);
    const regManifestPath = path.join(tmp.home, '.mozilla', 'native-messaging-hosts', NATIVE_HOST_NAME + '.json');
    assert.ok(info.manifestPaths.includes(regManifestPath));
    const regManifest = JSON.parse(await fs.readFile(regManifestPath, 'utf8'));
    assert.equal(regManifest.name, NATIVE_HOST_NAME);
    assert.equal(regManifest.type, 'stdio');
    assert.deepEqual(regManifest.allowed_extensions, [EXTENSION_ID]);
    assert.equal(regManifest.path, info.launcherPath);
    assert.ok(regManifest.path.startsWith(tmp.data));
    const launcher = await fs.readFile(info.launcherPath, 'utf8');
    assert.match(launcher, /MCODE_FIREFOX_BRIDGE_PORT/);
    assert.match(launcher, new RegExp('MCODE_FIREFOX_BRIDGE_TOKEN'));
    assert.ok(!launcher.includes(tmp.env.MCODE_FIREFOX_HOME ? 'MCODE_FIREFOX_HOME' : 'never'));

    host = spawnHost(tmp.env);
    await waitFor(() => bridge.isConnected(), { label: 'native host connect' });
    const hello = await host.frames.next();
    assert.equal(hello.type, 'hello');
    assert.equal(hello.hostVersion, '1.0.0');
    host.send({ type: 'ext_hello', version: '1.0.0', userAgent: 'Firefox/143.0', platform: 'Linux' });
    await waitFor(() => bridge.extensionInfo?.version === '1.0.0', { label: 'extension hello via host' });
    assert.equal(bridge.extensionInfo.userAgent, 'Firefox/143.0');

    const callPromise = bridge.call('read_text', { tabId: 3, find: '价格' }, { timeoutMs: 3000 });
    const callFrame = await host.frames.next();
    assert.equal(callFrame.type, 'call');
    assert.equal(callFrame.tool, 'read_text');
    assert.deepEqual(callFrame.args, { tabId: 3, find: '价格' });
    host.send({ type: 'result', id: callFrame.id, ok: true, result: { text: 'matched' } });
    assert.deepEqual(await callPromise, { text: 'matched' });

    host.child.stdin.end();
    await waitFor(() => !bridge.isConnected(), { label: 'host disconnect after stdin end' });
  } finally {
    if (host) await host.stop();
    await bridge.close();
    await tmp.cleanup();
  }
});

test('XPI build contains manifest first and matches the extension directory', async () => {
  const tmp = await makeTempEnv();
  try {
    const outFile = path.join(tmp.base, 'test.xpi');
    const built = buildXpi({ extensionDir: EXTENSION_DIR, outFile });
    assert.ok(built.bytes > 10000);
    const entries = parseZip(await fs.readFile(outFile));
    assert.equal(entries[0].name, 'manifest.json');
    assert.equal(entries.length, built.files);
    const manifest = JSON.parse(entries[0].data.toString('utf8'));
    assert.equal(manifest.manifest_version, 2);
    assert.equal(manifest.browser_specific_settings.gecko.id, EXTENSION_ID);
    assert.equal(manifest.background.page, 'background.html');
    assert.equal(manifest.browser_action.default_popup, 'popup.html');
    assert.equal(manifest.sidebar_action.default_panel, 'sidebar.html');
    assert.ok(manifest.permissions.includes('nativeMessaging'));
    assert.ok(manifest.permissions.includes('<all_urls>'));
    assert.deepEqual(manifest.content_scripts[0].js, ['content/agent.js']);
    assert.equal(manifest.commands['toggle-sidebar'].suggested_key.default, 'Alt+Shift+M');
    for (const iconPath of Object.values(manifest.icons)) {
      assert.ok(entries.some((e) => e.name === iconPath), iconPath);
    }
    const names = new Set(entries.map((e) => e.name));
    for (const required of [
      'background.js', 'lib/tool-service.js', 'content/agent.js',
      'popup.js', 'popup.css', 'sidebar.js', 'sidebar.css', 'ui.css',
    ]) {
      assert.ok(names.has(required), required);
    }
    const bg = entries.find((e) => e.name === 'background.js').data.toString('utf8');
    assert.match(bg, /connectNative\(HOST_NAME\)/);
    assert.match(entries.find((e) => e.name === 'lib/constants.js').data.toString('utf8'), /com\.minimax\.mcode_firefox/);
  } finally {
    await tmp.cleanup();
  }
});

test('plugin package passes submission checks and contains the XPI', async () => {
  const output = execFileSync(process.execPath, [path.join(ROOT, 'dev', 'package.mjs')], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  assert.match(output, /全部通过，可以提交/);
  const zipPath = path.join(ROOT, 'dist', 'firefox-browser-1.0.0.zip');
  const entries = parseZip(await fs.readFile(zipPath));
  const names = entries.map((e) => e.name);
  for (const required of [
    '.minimax-plugin/plugin.json', 'firefox.mcp.json', 'catalog.json', 'package.json', 'icon.png',
    'skills/firefox-browser/SKILL.md', 'server/mcp-server.mjs', 'server/native-host.mjs',
    'extension/manifest.json', 'dist/mcode-firefox-1.0.0.xpi', 'README.md', 'README.zh-CN.md',
  ]) {
    assert.ok(names.includes(required), 'missing ' + required);
  }
  assert.ok(!names.includes('dist/firefox-browser-1.0.0.zip'));
  assert.ok(!names.some((n) => n.startsWith('tests/') || n.startsWith('dev/')));
  const plugin = JSON.parse(entries.find((e) => e.name === '.minimax-plugin/plugin.json').data.toString('utf8'));
  assert.equal(plugin.name, 'firefox-browser');
  assert.equal(plugin.version, '1.0.0');
  for (const ref of [...plugin.mcpServers, ...plugin.skills, plugin.icon]) {
    assert.ok(names.includes(ref), 'manifest ref missing in zip: ' + ref);
  }
  const xpiEntries = parseZip(entries.find((e) => e.name === 'dist/mcode-firefox-1.0.0.xpi').data);
  assert.equal(xpiEntries[0].name, 'manifest.json');
  const mcpCfg = JSON.parse(entries.find((e) => e.name === 'firefox.mcp.json').data.toString('utf8'));
  assert.equal(mcpCfg.mcpServers['firefox-browser'].type, 'stdio');
  assert.deepEqual(mcpCfg.mcpServers['firefox-browser'].args, ['./server/mcp-server.mjs']);
});
