import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import {
  ROOT,
  EXTENSION_DIR,
  makeTempEnv,
  waitFor,
  sleep,
  McpClient,
  waitExit,
  parseNativeLog,
} from './helpers.mjs';
import { startFixture } from './e2e-fixture.mjs';

const ENABLED = process.env.MCODE_FIREFOX_E2E === '1';
const FIREFOX_BIN = process.env.FIREFOX_BIN || '/tmp/mcode-fx-e2e/firefox/firefox';
const WEB_EXT_BIN = process.env.WEB_EXT_BIN || '/tmp/mcode-fx-e2e/webext/node_modules/.bin/web-ext';

const textOf = (res) => {
  if (!res || !Array.isArray(res.content)) return '';
  return res.content.filter((c) => c.type === 'text').map((c) => c.text).join('\n');
};

function assertOk(res, label) {
  if (!res) throw new Error(label + ' returned no result');
  if (res.isError) throw new Error(label + ' failed: ' + textOf(res));
  return textOf(res);
}

function findRef(snapshotText, role, nameIncludes) {
  for (const line of snapshotText.split('\n')) {
    const m = /^\[(e\d+)\] ([a-z]+) "((?:[^"\\]|\\.)*)"/.exec(line);
    if (m && m[2] === role && m[3].includes(nameIncludes)) return m[1];
  }
  throw new Error('ref not found: ' + role + ' "' + nameIncludes + '" in snapshot:\n' + snapshotText);
}

function lineWith(snapshotText, needle) {
  const line = snapshotText.split('\n').find((l) => l.includes(needle));
  if (!line) throw new Error('line not found for ' + needle + ' in:\n' + snapshotText);
  return line;
}

test('real Firefox headless end-to-end: native bridge, snapshot, forms, upload, screenshot, handover, tabs', {
  skip: ENABLED ? false : 'set MCODE_FIREFOX_E2E=1 and FIREFOX_BIN/WEB_EXT_BIN to run the real Firefox e2e test',
  timeout: 240000,
}, async () => {
  assert.ok(fs.existsSync(FIREFOX_BIN), 'Firefox binary missing: ' + FIREFOX_BIN);
  assert.ok(fs.existsSync(WEB_EXT_BIN), 'web-ext binary missing: ' + WEB_EXT_BIN);
  const fixture = await startFixture();
  const tmp = await makeTempEnv('mcode-fx-e2e-');
  const mcp = new McpClient(tmp.env);
  let fxProc = null;
  let fxLog = '';
  try {
    const init = await mcp.initialize();
    assert.equal(init.serverInfo.name, 'firefox-browser');
    const hostManifest = path.join(tmp.home, '.mozilla', 'native-messaging-hosts', 'com.minimax.mcode_firefox.json');
    await waitFor(() => fs.existsSync(hostManifest), { label: 'native host manifest' });

    fxProc = spawn(WEB_EXT_BIN, [
      'run', '--source-dir', EXTENSION_DIR, '--firefox', FIREFOX_BIN,
      '--no-reload', '--no-input', '--start-url', fixture.mainUrl,
      '--args=-headless', '--pref=devtools.console.stdout.content=true',
    ], {
      env: { ...tmp.env, MOZ_HEADLESS: '1' },
      cwd: ROOT,
      stdio: ['ignore', 'pipe', 'pipe'],
      detached: true,
    });
    const collect = (d) => {
      fxLog += String(d);
      if (fxLog.length > 200000) fxLog = fxLog.slice(-100000);
    };
    fxProc.stdout.on('data', collect);
    fxProc.stderr.on('data', collect);

    let versionText = '';
    const deadline = Date.now() + 50000;
    while (Date.now() < deadline) {
      if (fxProc.exitCode !== null) throw new Error('web-ext exited early with code ' + fxProc.exitCode + '\n' + fxLog.slice(-4000));
      const v = await mcp.callTool('version', {});
      const t = textOf(v);
      if (/Firefox extension v1\.0\.0 on Firefox/.test(t)) {
        versionText = t;
        break;
      }
      await sleep(600);
    }
    assert.match(versionText, /Firefox extension v1\.0\.0 on Firefox 153\./, 'extension did not connect. web-ext log:\n' + fxLog.slice(-4000));

    // Task group and background tab
    const gs0 = await mcp.callTool('group_status', { task: 'E2E 浏览器测试' });
    assertOk(gs0, 'group_status create');
    const groupId = gs0.structuredContent.groupId;
    assert.ok(Number.isInteger(groupId));
    const opened = await mcp.callTool('tab_open', { url: fixture.mainUrl });
    const openText = assertOk(opened, 'tab_open');
    assert.match(openText, /Created tabId \d+ in group #\d+ "E2E 浏览器测试"/);
    assert.match(openText, /Title: MCFX 测试首页/);
    assert.match(openText, /Loaded \(complete\)/);
    const tabId = opened.structuredContent.tabIds[0];

    const gsAll = await mcp.callTool('group_status', { task: 'E2E 浏览器测试', all: true });
    const allText = assertOk(gsAll, 'group_status all');
    const activeUserLine = allText.split('\n').find((l) => l.includes('[active]') && l.includes(fixture.mainUrl) && !l.includes('tabId ' + tabId + ':'));
    assert.ok(activeUserLine, 'initial user tab should remain active while controlled tab opens in background:\n' + allText);
    const userTabId = Number(/tabId (\d+):/.exec(activeUserLine)[1]);
    assert.notEqual(userTabId, tabId);
    assert.ok(gsAll.structuredContent.userTabIds.includes(userTabId));

    // Snapshot and locate
    const snap1 = await mcp.callTool('snapshot', { tabId, filter: 'all' });
    const snapText = assertOk(snap1, 'snapshot');
    for (const needle of [
      '# MCFX 浏览器测试页面',
      'button "点我计数"',
      'textbox "姓名"',
      'combobox "颜色"',
      'file "上传附件"',
      'button "影子按钮"',
      'button "框架按钮"',
      '[iframe] "同源框架" (same-origin',
      '(cross-origin 127.0.0.1:',
    ]) {
      assert.ok(snapText.includes(needle), 'snapshot missing ' + needle + ':\n' + snapText.slice(0, 4000));
    }
    assert.ok(!snapText.includes('跨域内容唯一词'));
    assert.ok(!snapText.includes('跨域按钮'));
    const passwordLine = lineWith(snapText, '登录密码');
    assert.ok(!passwordLine.includes('value='), 'empty password must not expose value: ' + passwordLine);

    const btnRef = findRef(snapText, 'button', '点我计数');
    const hoverTargetRef = findRef(snapText, 'button', '悬停这里');
    const nameRef = findRef(snapText, 'textbox', '姓名');
    const bioRef = findRef(snapText, 'textbox', '简介');
    const colorRef = findRef(snapText, 'combobox', '颜色');
    const agreeRef = findRef(snapText, 'checkbox', '同意条款');
    const proRef = findRef(snapText, 'radio', '专业版');
    const noteRef = findRef(snapText, 'textbox', '备注');
    const passwordRef = findRef(snapText, 'textbox', '登录密码');
    const otpRef = findRef(snapText, 'textbox', '短信验证码');
    const fileRef = findRef(snapText, 'file', '上传附件');
    const startTimerRef = findRef(snapText, 'button', '开始延时加载');
    const bottomRef = findRef(snapText, 'button', '底部按钮');
    const frameBtnRef = findRef(snapText, 'button', '框架按钮');
    const shadowBtnRef = findRef(snapText, 'button', '影子按钮');
    const nextLinkRef = findRef(snapText, 'link', '前往第二页');

    const locName = assertOk(await mcp.callTool('locate', { tabId, query: '姓名' }), 'locate 姓名');
    assert.match(locName, /\d+ match\(es\):/);
    assert.match(locName, /textbox "姓名"/);
    const locCross = assertOk(await mcp.callTool('locate', { tabId, query: '跨域按钮' }), 'locate cross');
    assert.match(locCross, /No visible element matches|No element matches/);
    const locHidden = assertOk(await mcp.callTool('locate', { tabId, query: '悬停操作' }), 'locate hidden');
    assert.match(locHidden, /hidden one\(s\) do/);
    assert.match(locHidden, /悬停操作/);

    // Read text and find
    const rt = await mcp.callTool('read_text', { tabId });
    const rtText = assertOk(rt, 'read_text');
    for (const needle of [
      '今日价格信号：¥128',
      '库存信号：充足',
      '[image: 测试图片替代文字甲]',
      '框架点击：0',
      '影子次数：0',
      '页面底部文字信号',
    ]) {
      assert.ok(rtText.includes(needle), 'read_text missing ' + needle + ':\n' + rtText.slice(0, 3000));
    }
    assert.ok(!rtText.includes('跨域内容唯一词'), 'read_text must not include cross-origin iframe text');
    const found = await mcp.callTool('read_text', { tabId, find: '价格信号|库存信号' });
    const foundText = assertOk(found, 'read_text find');
    assert.match(foundText, /2 match\(es\) for/);
    assert.ok(foundText.includes('价格信号') && foundText.includes('库存信号'));
    const notFound = await mcp.callTool('read_text', { tabId, find: '根本不存在的关键词xyz' });
    assert.match(assertOk(notFound, 'read_text find miss'), /No match for/);

    // Typing, masking and refusals
    const t1 = assertOk(await mcp.callTool('type', { tabId, ref: nameRef, text: '张三' }), 'type 1');
    assert.match(t1, /Current value: "张三"/);
    assert.ok(!t1.includes('Note:'), 'unexpected note: ' + t1);
    const t2 = assertOk(await mcp.callTool('type', { tabId, ref: nameRef, text: '先生' }), 'type caret');
    assert.match(t2, /Current value: "张三先生"/);
    assert.ok(!t2.includes('Note:'), 'caret insertion note bug: ' + t2);
    const t3 = assertOk(await mcp.callTool('type', { tabId, ref: nameRef, text: '李四', clear: true }), 'type clear');
    assert.match(t3, /Current value: "李四"/);
    const pwdType = await mcp.callTool('type', { tabId, ref: passwordRef, text: 'hunter2-secret' });
    assert.equal(pwdType.isError, true);
    assert.match(textOf(pwdType), /NEEDS_HUMAN/);
    assert.match(textOf(pwdType), /password/i);
    const otpType = await mcp.callTool('type', { tabId, ref: otpRef, text: '123456' });
    assert.equal(otpType.isError, true);
    assert.match(textOf(otpType), /NEEDS_HUMAN/);
    const fillPwd = await mcp.callTool('fill_form', { tabId, fields: [{ ref: passwordRef, value: 'hunter2-secret' }] });
    const fillPwdText = assertOk(fillPwd, 'fill_form password');
    assert.match(fillPwdText, /✗/);
    assert.match(fillPwdText, /Filled 0\/1 field\(s\)/);
    assert.match(fillPwdText, /NEEDS_HUMAN/);
    assert.equal(fillPwd.structuredContent.failCount, 1);
    const snapAfterPwd = assertOk(await mcp.callTool('snapshot', { tabId }), 'snapshot after pwd');
    assert.ok(!snapAfterPwd.includes('hunter2-secret'), 'secret value leaked into snapshot');
    const pwdLine2 = lineWith(snapAfterPwd, '登录密码');
    assert.ok(!pwdLine2.includes('hunter2'), 'password value leaked: ' + pwdLine2);
    const otpLine2 = lineWith(snapAfterPwd, '短信验证码');
    assert.ok(!otpLine2.includes('123456'), 'otp value leaked: ' + otpLine2);

    // Fill form in one call
    const filled = await mcp.callTool('fill_form', {
      tabId,
      fields: [
        { ref: nameRef, value: '李四' },
        { ref: bioRef, value: '热爱测试' },
        { ref: colorRef, value: '蓝色' },
        { ref: agreeRef, value: true },
        { ref: proRef, value: true },
        { ref: noteRef, value: '这是备注' },
      ],
    });
    const filledText = assertOk(filled, 'fill_form');
    assert.match(filledText, /Filled 6\/6 field\(s\)/);
    assert.ok(!filledText.includes('✗'), filledText);
    assert.equal(filled.structuredContent.okCount, 6);
    assert.equal(filled.structuredContent.failCount, 0);
    const snap2 = assertOk(await mcp.callTool('snapshot', { tabId }), 'snapshot after fill');
    assert.ok(lineWith(snap2, 'textbox "姓名"').includes('value="李四"'));
    assert.ok(lineWith(snap2, 'textbox "简介"').includes('value="热爱测试"'));
    const colorLine = lineWith(snap2, 'combobox "颜色"');
    assert.ok(colorLine.includes('value="blue"') && colorLine.includes('蓝色'), colorLine);
    assert.ok(lineWith(snap2, 'checkbox "同意条款"').includes('checked'));
    assert.ok(lineWith(snap2, 'radio "专业版"').includes('checked'));
    assert.ok(lineWith(snap2, 'textbox "备注"').includes('text="这是备注"'));

    const badFill = await mcp.callTool('fill_form', { tabId, fields: [{ ref: colorRef, value: '不存在的颜色' }] });
    const badFillText = assertOk(badFill, 'fill_form invalid option');
    assert.match(badFillText, /Filled 0\/1 field\(s\)/);
    assert.match(badFillText, /✗/);
    assert.match(badFillText, /no option matches/);
    const setFill = await mcp.callTool('fill_form', { tabId, mode: 'set', fields: [{ ref: bioRef, value: '设置模式简介' }] });
    assert.match(assertOk(setFill, 'fill_form set'), /Filled 1\/1 field\(s\)/);
    assert.ok(lineWith(assertOk(await mcp.callTool('snapshot', { tabId }), 'snapshot set'), 'textbox "简介"').includes('value="设置模式简介"'));

    // Click, wait, hover, shadow DOM, same-origin iframe
    const clicked = assertOk(await mcp.callTool('click', { tabId, ref: btnRef }), 'click button');
    assert.match(clicked, /Clicked e\d+ button "点我计数"/);
    const wf1 = await mcp.callTool('wait_for', { tabId, text: '点击次数：1', timeoutMs: 5000 });
    assert.match(assertOk(wf1, 'wait_for click'), /Found/);
    assert.equal(wf1.structuredContent.found, true);
    const wfTimeout = await mcp.callTool('wait_for', { tabId, text: '永不出现的文字xyz', timeoutMs: 800 });
    const wfTimeoutText = assertOk(wfTimeout, 'wait_for timeout');
    assert.match(wfTimeoutText, /Timed out/);
    assert.equal(wfTimeout.structuredContent.found, false);

    const hovered = assertOk(await mcp.callTool('hover', { tabId, ref: hoverTargetRef }), 'hover');
    assert.match(hovered, /Hovering over/);
    const snap3 = assertOk(await mcp.callTool('snapshot', { tabId }), 'snapshot after hover');
    const hoverActionRef = findRef(snap3, 'button', '悬停操作');
    assertOk(await mcp.callTool('click', { tabId, ref: hoverActionRef }), 'click hover action');
    assert.match(assertOk(await mcp.callTool('wait_for', { tabId, text: '悬停操作次数：1', timeoutMs: 5000 }), 'wait hover'), /Found/);

    assertOk(await mcp.callTool('click', { tabId, ref: shadowBtnRef }), 'click shadow');
    assert.match(assertOk(await mcp.callTool('wait_for', { tabId, text: '影子次数：1', timeoutMs: 5000 }), 'wait shadow'), /Found/);
    assertOk(await mcp.callTool('click', { tabId, ref: frameBtnRef }), 'click frame button');
    assert.match(assertOk(await mcp.callTool('wait_for', { tabId, text: '框架点击：1', timeoutMs: 5000 }), 'wait frame'), /Found/);
    const rtAfter = assertOk(await mcp.callTool('read_text', { tabId }), 'read_text after interactions');
    assert.ok(rtAfter.includes('影子次数：1'));
    assert.ok(rtAfter.includes('框架点击：1'));

    // Timer + wait_for
    assertOk(await mcp.callTool('click', { tabId, ref: startTimerRef }), 'click start timer');
    const wfDelayed = await mcp.callTool('wait_for', { tabId, text: '加载完成信号', timeoutMs: 5000 });
    assert.match(assertOk(wfDelayed, 'wait_for delayed'), /Found/);

    // Scroll
    const scrolled = await mcp.callTool('scroll', { tabId, ref: bottomRef });
    const scrollText = assertOk(scrolled, 'scroll to ref');
    const mScroll = /Position y=(\d+) of (\d+) \(viewport (\d+)\)/.exec(scrollText);
    assert.ok(mScroll, scrollText);
    assert.ok(Number(mScroll[1]) > 500, 'expected page scrolled down, got ' + scrollText);
    const scrolledUp = await mcp.callTool('scroll', { tabId, direction: 'up', amount: 50 });
    const upText = assertOk(scrolledUp, 'scroll up');
    const mUp = /Position y=(\d+) of (\d+)/.exec(upText);
    assert.ok(mUp && Number(mUp[1]) < Number(mScroll[1]), upText);

    // Press keys
    const keyClip = await mcp.callTool('press_key', { tabId, keys: 'ctrl+c' });
    const keyClipText = assertOk(keyClip, 'press_key clipboard');
    assert.match(keyClipText, /Pressed ctrl\+c/);
    assert.match(keyClipText, /clipboard shortcut c is not supported/);
    const keyTab = assertOk(await mcp.callTool('press_key', { tabId, keys: 'Tab' }), 'press_key Tab');
    assert.match(keyTab, /Pressed Tab\./);
    assert.match(keyTab, /Notes: /);
    const keyEsc = assertOk(await mcp.callTool('press_key', { tabId, keys: 'Escape' }), 'press_key Escape');
    assert.match(keyEsc, /pressed Escape/);

    // Type with submit -> form submission
    const submitted = assertOk(await mcp.callTool('type', { tabId, ref: nameRef, text: '赵六', clear: true, submit: true }), 'type submit');
    assert.match(submitted, /Current value: "赵六"/);
    assert.match(submitted, /Enter: submitted form/);
    assert.match(assertOk(await mcp.callTool('wait_for', { tabId, text: '表单已提交：赵六', timeoutMs: 5000 }), 'wait submit'), /Found/);
    const rtSubmitted = assertOk(await mcp.callTool('read_text', { tabId }), 'read_text after submit');
    assert.ok(rtSubmitted.includes('表单已提交：赵六，颜色：blue，备注：这是备注'), 'form result not reflected:\n' + rtSubmitted.slice(-1500));

    // attach_files
    const uploadA = path.join(tmp.base, 'upload-a.txt');
    const uploadB = path.join(tmp.base, 'upload-b.txt');
    await fs.promises.writeFile(uploadA, 'hello-upload-1\n');
    await fs.promises.writeFile(uploadB, 'hello-upload-2\n');
    const attached = await mcp.callTool('attach_files', { tabId, ref: fileRef, paths: [uploadA, uploadB] });
    const attachedText = assertOk(attached, 'attach_files');
    assert.match(attachedText, /Attached 2 file\(s\)/);
    assert.equal(attached.structuredContent.count, 2);
    assert.deepEqual(attached.structuredContent.names, ['upload-a.txt', 'upload-b.txt']);
    assert.match(assertOk(await mcp.callTool('wait_for', { tabId, text: '已选择：upload-a.txt, upload-b.txt', timeoutMs: 5000 }), 'wait upload'), /Found/);
    const snapUpload = assertOk(await mcp.callTool('snapshot', { tabId }), 'snapshot upload');
    assert.ok(lineWith(snapUpload, 'file "上传附件"').includes('files="upload-a.txt, upload-b.txt"'), lineWith(snapUpload, 'file "上传附件"'));

    // Screenshot
    const shot = await mcp.callTool('screenshot', { tabId });
    assert.equal(shot.isError, undefined, textOf(shot));
    const img = shot.content.find((c) => c.type === 'image');
    assert.ok(img, 'screenshot must return image content');
    assert.equal(img.mimeType, 'image/png');
    const png = Buffer.from(img.data, 'base64');
    assert.ok(png.length > 2000, 'screenshot too small: ' + png.length);
    assert.equal(png.subarray(0, 8).toString('hex'), '89504e470d0a1a0a');
    const pngWidth = png.readUInt32BE(16);
    const pngHeight = png.readUInt32BE(20);
    assert.ok(pngWidth >= 800 && pngHeight >= 400, 'unexpected screenshot size ' + pngWidth + 'x' + pngHeight);
    const shotText = shot.content.find((c) => c.type === 'text');
    assert.match(shotText.text, /Screenshot of tab/);

    // need_human immediate and waiting for visible change
    const nh = await mcp.callTool('need_human', { tabId, reason: '请确认登录测试', kind: 'login' });
    const nhText = assertOk(nh, 'need_human');
    assert.match(nhText, /^🧩 NEEDS_HUMAN \(login\)/);
    assert.equal(nh.structuredContent.needHuman.kind, 'login');
    assert.equal(nh.structuredContent.needHuman.tabId, tabId);
    const nhWaitStart = Date.now();
    const nhWait = await mcp.callTool('need_human', { tabId, reason: '页面自动变化测试', kind: 'verify', waitSec: 4 });
    const nhWaitText = assertOk(nhWait, 'need_human wait');
    assert.ok(nhWaitText.includes('Update: the page changed after'), nhWaitText);
    assert.equal(nhWait.structuredContent.changed, true);
    assert.ok(Date.now() - nhWaitStart < 6000, 'need_human waitSec took too long');

    // Second controlled tab, background, close
    const opened2 = await mcp.callTool('tab_open', { url: fixture.secondUrl });
    const opened2Text = assertOk(opened2, 'tab_open second');
    assert.match(opened2Text, /Title: MCFX 第二页/);
    const tabId2 = opened2.structuredContent.tabIds[0];
    assert.notEqual(tabId2, tabId);
    const gsTwo = assertOk(await mcp.callTool('group_status', { task: 'E2E 浏览器测试' }), 'group_status two tabs');
    const line2 = gsTwo.split('\n').find((l) => l.includes('tabId ' + tabId2 + ':'));
    assert.ok(line2, gsTwo);
    assert.ok(!line2.includes('[active]'), 'second tab must open in background: ' + line2);
    const closed2 = await mcp.callTool('tab_close', { tabId: tabId2 });
    assert.match(assertOk(closed2, 'tab_close'), new RegExp('Closed tab ' + tabId2));
    const gsOne = assertOk(await mcp.callTool('group_status', { task: 'E2E 浏览器测试' }), 'group_status after close');
    assert.ok(!gsOne.includes('tabId ' + tabId2 + ':'));

    // Navigation: goto, back, restricted scheme
    const goto2 = await mcp.callTool('goto', { tabId, url: fixture.secondUrl });
    const goto2Text = assertOk(goto2, 'goto second');
    assert.match(goto2Text, /Title: MCFX 第二页/);
    assert.match(goto2Text, /Loaded \(complete\)/);
    assert.match(assertOk(await mcp.callTool('read_text', { tabId }), 'read_text second'), /第二页信号/);

    const gotoBack = await mcp.callTool('goto', { tabId, url: 'back' });
    const gotoBackText = assertOk(gotoBack, 'goto back');
    assert.match(gotoBackText, /Title: MCFX 测试首页/);
    const badScheme = await mcp.callTool('goto', { tabId, url: 'about:config' });
    assert.equal(badScheme.isError, true);
    assert.match(textOf(badScheme), /Unsupported URL scheme/);

    // target=_blank link is kept in the same tab
    const snapBack = assertOk(await mcp.callTool('snapshot', { tabId }), 'snapshot after back');
    const blankLinkRef = findRef(snapBack, 'link', '新窗口前往第二页');
    const clickedBlank = await mcp.callTool('click', { tabId, ref: blankLinkRef });
    const clickedBlankText = assertOk(clickedBlank, 'click target=_blank');
    assert.match(clickedBlankText, /Navigated → .*\/second\.html/);
    assert.ok(!clickedBlankText.includes('Opened '), 'target=_blank should stay in same tab: ' + clickedBlankText);
    const gsAfterBlankRes = await mcp.callTool('group_status', { task: 'E2E 浏览器测试' });
    assertOk(gsAfterBlankRes, 'group_status after blank link');
    assert.equal(gsAfterBlankRes.structuredContent.tabIds.length, 1);

    // tab_adopt + group_done(keep=true)
    const adopted = await mcp.callTool('tab_adopt', { tabId: userTabId, task: 'E2E 浏览器测试' });
    const adoptedText = assertOk(adopted, 'tab_adopt');
    assert.match(adoptedText, new RegExp('Moved tab ' + userTabId + ' .* into group #' + groupId));
    const doneKeep = await mcp.callTool('group_done', { groupId, keep: true });
    const doneKeepText = assertOk(doneKeep, 'group_done keep');
    assert.match(doneKeepText, /Kept 2 tab\(s\) from group #/);
    assert.match(doneKeepText, /now the user's own tabs/);
    assert.equal(doneKeep.structuredContent.kept, 2);
    const afterKeep = await mcp.callTool('group_status', { task: 'E2E 浏览器测试', autoCreate: false, all: true });
    const afterKeepText = assertOk(afterKeep, 'group_status after keep');
    assert.match(afterKeepText, /No MiniMax Code task group/);
    assert.ok(afterKeep.structuredContent.userTabIds.includes(userTabId), 'adopted user tab must remain open');
    assert.ok(afterKeep.structuredContent.userTabIds.includes(tabId), 'kept controlled tab must remain open');

    // A second group cleanly closes its tabs with group_done()
    const gsClean = await mcp.callTool('group_status', { task: 'E2E 清理测试' });
    const cleanGroupId = gsClean.structuredContent.groupId;
    const cleanOpen = await mcp.callTool('tab_open', { url: fixture.secondUrl });
    const cleanTabId = cleanOpen.structuredContent.tabIds[0];
    const cleanDone = await mcp.callTool('group_done', { task: 'E2E 清理测试' });
    const cleanDoneText = assertOk(cleanDone, 'group_done cleanup');
    assert.match(cleanDoneText, /Done: closed group #\d+ "E2E 清理测试" \(1 tab\(s\)\)/);
    assert.equal(cleanDone.structuredContent.closed, 1);
    assert.ok(cleanGroupId !== groupId);
    const cleanGone = assertOk(await mcp.callTool('group_status', { task: 'E2E 清理测试', autoCreate: false }), 'group_status cleanup gone');
    assert.match(cleanGone, /No MiniMax Code task group/);
    const allAfterCleanup = await mcp.callTool('group_status', { all: true });
    const allAfterText = assertOk(allAfterCleanup, 'group_status all after cleanup');
    assert.ok(!allAfterCleanup.structuredContent.userTabIds.includes(cleanTabId), 'closed group tab must not exist:\n' + allAfterText);
    assert.ok(allAfterCleanup.structuredContent.userTabIds.includes(tabId), 'kept tab must still exist after unrelated cleanup');

    // Extension logs and bridge log sanity
    await mcp.close();
    const bridgeLog = fs.existsSync(path.join(tmp.data, 'logs', 'bridge.log'))
      ? fs.readFileSync(path.join(tmp.data, 'logs', 'bridge.log'), 'utf8')
      : '';
    assert.match(bridgeLog, /native host connected/);
    assert.match(bridgeLog, /extension hello v1\.0\.0/);
    assert.match(bridgeLog, /tool (?:group_status|snapshot|screenshot) ok/);
    const hostLog = parseNativeLog(path.join(tmp.data, 'logs', 'native-host.log'));
    assert.match(hostLog, /connected to bridge/);
  } catch (e) {
    if (fxLog) e.message = e.message + '\n--- web-ext output tail ---\n' + fxLog.slice(-4000);
    throw e;
  } finally {
    try {
      await mcp.close();
    } catch {}
    if (fxProc) {
      try { process.kill(-fxProc.pid, 'SIGTERM'); } catch {}
      await sleep(600);
      try { process.kill(-fxProc.pid, 'SIGKILL'); } catch {}
      try { await waitExit(fxProc, 1500); } catch {}
    }
    await fixture.close();
    await tmp.cleanup();
  }
});
