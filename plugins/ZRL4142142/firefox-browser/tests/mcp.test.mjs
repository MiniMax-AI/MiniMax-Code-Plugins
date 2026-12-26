import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import {
  ROOT,
  makeTempEnv,
  waitFor,
  sleep,
  McpClient,
  spawnHost,
  parseNativeLog,
} from './helpers.mjs';

test('MCP stdio server: handshake, setup guide, fake extension full RPC and attach_files chunking', async () => {
  const tmp = await makeTempEnv();
  let mcp = null;
  let host = null;
  let stopping = false;
  let responder = null;
  try {
    mcp = new McpClient(tmp.env);
    const init = await mcp.initialize('2025-06-18');
    assert.equal(init.protocolVersion, '2025-06-18');
    assert.equal(init.serverInfo.name, 'firefox-browser');
    assert.equal(init.serverInfo.version, '1.0.0');
    assert.match(init.instructions, /group_status/);
    assert.match(init.instructions, /never type or ask for passwords/i);

    const fallbackInit = await mcp.request('initialize', { protocolVersion: '1999-01-01' });
    assert.equal(fallbackInit.protocolVersion, '2025-06-18');

    const list = await mcp.request('tools/list');
    assert.equal(list.tools.length, 20);
    assert.ok(list.tools.some((t) => t.name === 'attach_files'));
    assert.deepEqual(await mcp.request('ping'), {});
    assert.deepEqual(await mcp.request('resources/list'), { resources: [] });
    assert.deepEqual(await mcp.request('prompts/list'), { prompts: [] });
    await assert.rejects(mcp.request('no/such/method'), /-32601/);
    mcp.notify('notifications/initialized', {});

    const guide = await mcp.callTool('group_status', { task: '测试任务' });
    assert.equal(guide.isError, undefined);
    assert.match(guide.content[0].text, /^🧩 NEEDS_HUMAN \(load_extension\)/);
    assert.ok(guide.content[0].text.includes(path.join(ROOT, 'extension', 'manifest.json')));
    const versionBefore = await mcp.callTool('version', {});
    assert.match(versionBefore.content[0].text, /Firefox extension: not connected/);

    assert.equal((await mcp.callTool('bogus_tool', {})).isError, true);
    const badArgs = await mcp.callTool('click', { tabId: 101 });
    assert.equal(badArgs.isError, true);
    assert.match(badArgs.content[0].text, /Invalid arguments for click: provide ref, or both x and y/);
    await assert.rejects(mcp.callTool('', {}), /-32602/);

    const manifestPath = path.join(tmp.home, '.mozilla', 'native-messaging-hosts', 'com.minimax.mcode_firefox.json');
    await waitFor(() => fsSync.existsSync(manifestPath), { label: 'host manifest registered by MCP server' });
    const manifest = JSON.parse(await fs.readFile(manifestPath, 'utf8'));
    assert.deepEqual(manifest.allowed_extensions, ['mcode-firefox@minimax.ai']);
    assert.ok(manifest.path.startsWith(tmp.data));

    host = spawnHost(tmp.env);
    const seenCalls = [];
    let upload = null;
    let resolveExtReady;
    const extReady = new Promise((resolve) => { resolveExtReady = resolve; });

    const fakeResults = (tool, args) => {
      switch (tool) {
        case 'version':
          return { type: 'result', ok: true, result: { text: 'Firefox extension v1.0.0 on Firefox 143.0' } };
        case 'group_status':
          return {
            type: 'result',
            ok: true,
            result: { text: 'Your MiniMax Code task group #1 "' + args.task + '"', meta: { groupId: 1, task: args.task, tabIds: [101] } },
          };
        case 'snapshot':
          return {
            type: 'result',
            ok: true,
            result: { text: 'URL: http://127.0.0.1/\nTitle: Test\n[e1] button "保存"', meta: { tabId: args.tabId, groupId: 1, count: 1 } },
          };
        case 'screenshot':
          return {
            type: 'result',
            ok: true,
            result: {
              text: 'Screenshot caption',
              image: { mimeType: 'image/png', data: Buffer.from('PNGDATA').toString('base64') },
              meta: { tabId: args.tabId, groupId: 1, url: 'http://127.0.0.1/' },
            },
          };
        case 'locate':
          return { type: 'result', ok: false, error: 'page exploded', code: 'PAGE_ERROR' };
        case 'attach_prepare': {
          upload = {
            uploadId: args.uploadId,
            meta: args.files,
            chunks: args.files.map(() => []),
            multiple: args.ref !== 'e10',
            seenRef: args.ref,
          };
          return {
            type: 'result',
            ok: true,
            result: { uploadId: args.uploadId, label: 'Upload', multiple: upload.multiple, accept: '', text: '' },
          };
        }
        case 'attach_chunk': {
          if (!upload || upload.uploadId !== args.uploadId) {
            return { type: 'result', ok: false, error: 'missing upload', code: 'BAD_UPLOAD' };
          }
          upload.chunks[args.fileIndex][args.chunkIndex] = args.data;
          return {
            type: 'result',
            ok: true,
            result: { received: true, chunks: upload.chunks[args.fileIndex].length, text: '' },
          };
        }
        case 'attach_commit': {
          if (!upload || upload.uploadId !== args.uploadId) {
            return { type: 'result', ok: false, error: 'missing upload', code: 'BAD_UPLOAD' };
          }
          const data = Buffer.from(upload.chunks[0].join(''), 'base64');
          upload.decoded = data;
          upload.chunkCount = upload.chunks[0].length;
          return {
            type: 'result',
            ok: true,
            result: {
              text: 'Attached 1 file(s) to ' + upload.seenRef,
              meta: { tabId: 101, groupId: 1, names: [upload.meta[0].name], count: 1, ref: upload.seenRef },
            },
          };
        }
        case 'group_done':
          return { type: 'result', ok: true, result: { text: 'Done: closed group #1 "测试任务" (1 tab)', meta: { groupId: 1, closed: 1 } } };
        default:
          return { type: 'result', ok: true, result: { text: 'ok:' + tool, meta: { tool } } };
      }
    };

    responder = (async () => {
      while (!stopping) {
        let msg;
        try {
          msg = await host.frames.next(1500);
        } catch {
          if (stopping || host.child.exitCode !== null) break;
          continue;
        }
        if (msg.type === 'hello') {
          host.send({ type: 'ext_hello', version: '1.0.0', userAgent: 'Firefox/143.0', platform: 'Linux' });
          resolveExtReady();
          continue;
        }
        if (msg.type === 'call') {
          seenCalls.push(msg);
          host.send({ ...fakeResults(msg.tool, msg.args || {}), id: msg.id });
        }
      }
    })();
    await extReady;
    await sleep(60);

    const version = await mcp.callTool('version', {});
    assert.equal(version.isError, undefined);
    assert.match(version.content[0].text, /^firefox-browser MCP server v1\.0\.0/);
    assert.match(version.content[0].text, /Firefox extension v1\.0\.0 on Firefox 143\.0/);

    const group = await mcp.callTool('group_status', { task: '测试任务' });
    assert.equal(group.isError, undefined);
    assert.match(group.content[0].text, /task group #1/);
    assert.deepEqual(group.structuredContent, { groupId: 1, task: '测试任务', tabIds: [101] });

    const snap = await mcp.callTool('snapshot', { tabId: '101', filter: 'interactive' });
    assert.equal(snap.isError, undefined);
    assert.match(snap.content[0].text, /\[e1\] button/);
    assert.equal(snap.structuredContent.count, 1);
    const snapCall = seenCalls.find((c) => c.tool === 'snapshot');
    assert.deepEqual(snapCall.args, { tabId: 101, filter: 'interactive' });

    const shot = await mcp.callTool('screenshot', { tabId: 101 });
    assert.equal(shot.isError, undefined);
    assert.equal(shot.content[0].type, 'image');
    assert.equal(shot.content[0].mimeType, 'image/png');
    assert.equal(shot.content[0].data, Buffer.from('PNGDATA').toString('base64'));
    assert.equal(shot.content[1].text, 'Screenshot caption');
    assert.equal(shot.structuredContent.tabId, 101);

    const locErr = await mcp.callTool('locate', { tabId: 101, query: 'x' });
    assert.equal(locErr.isError, true);
    assert.match(locErr.content[0].text, /Tool locate failed: page exploded/);

    const uploadFile = path.join(tmp.base, 'upload-sample.bin');
    const uploadBytes = Buffer.alloc(300 * 1024);
    for (let i = 0; i < uploadBytes.length; i += 1) uploadBytes[i] = i % 251;
    await fs.writeFile(uploadFile, uploadBytes);
    const attached = await mcp.callTool('attach_files', { tabId: 101, ref: 'e9', paths: [uploadFile] });
    assert.equal(attached.isError, undefined, attached.content?.[0]?.text);
    assert.match(attached.content[0].text, /Attached 1 file\(s\) to e9/);
    assert.equal(attached.structuredContent.count, 1);
    assert.equal(upload.seenRef, 'e9');
    assert.equal(upload.meta.length, 1);
    assert.equal(upload.meta[0].name, 'upload-sample.bin');
    assert.equal(upload.meta[0].size, uploadBytes.length);
    assert.equal(upload.meta[0].data, undefined);
    assert.equal(upload.chunkCount, 2);
    assert.ok(upload.decoded.equals(uploadBytes));

    const file2 = path.join(tmp.base, 'second.txt');
    await fs.writeFile(file2, 'hello');
    const singleErr = await mcp.callTool('attach_files', { tabId: 101, ref: 'e10', paths: [file2, uploadFile] });
    assert.equal(singleErr.isError, true);
    assert.match(singleErr.content[0].text, /single-file input/);

    const missing = await mcp.callTool('attach_files', { tabId: 101, ref: 'e9', paths: [path.join(tmp.base, 'nope.bin')] });
    assert.equal(missing.isError, true);
    assert.match(missing.content[0].text, /cannot read/);

    const done = await mcp.callTool('group_done', { groupId: 1 });
    assert.equal(done.isError, undefined);
    assert.match(done.content[0].text, /Done: closed group #1/);

    stopping = true;
    await mcp.close();
    mcp = null;
    assert.equal(mcp === null, true);
    await responder;
    responder = null;
    await host.stop();
    host = null;

    const stdoutLines = (await fs.readFile(path.join(tmp.data, 'logs', 'bridge.log'), 'utf8')).trim().split('\n');
    assert.ok(stdoutLines.length > 0);
    const hostLog = parseNativeLog(path.join(tmp.data, 'logs', 'native-host.log'));
    assert.match(hostLog, /connected to bridge/);
  } finally {
    stopping = true;
    if (mcp) await mcp.close();
    if (host) await host.stop();
    if (responder) await responder.catch(() => {});
    await tmp.cleanup();
  }
});

test('MCP server exits cleanly on stdin end without touching real Firefox profile', async () => {
  const tmp = await makeTempEnv();
  let mcp = null;
  try {
    mcp = new McpClient(tmp.env);
    const init = await mcp.initialize();
    assert.equal(init.serverInfo.name, 'firefox-browser');
    await mcp.close();
    mcp = null;
    const hostManifest = path.join(tmp.home, '.mozilla', 'native-messaging-hosts', 'com.minimax.mcode_firefox.json');
    assert.ok(fsSync.existsSync(hostManifest));
    assert.ok(fsSync.existsSync(path.join(tmp.data, 'host', 'native-host.mjs')));
    assert.ok(fsSync.existsSync(path.join(tmp.data, 'host', 'run-native-host.sh')));
  } finally {
    if (mcp) await mcp.close();
    await tmp.cleanup();
  }
});
