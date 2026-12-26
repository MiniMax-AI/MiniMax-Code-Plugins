import http from 'node:http';

function listen(server) {
  return new Promise((resolve, reject) => {
    const onError = (err) => reject(err);
    server.once('error', onError);
    server.listen(0, '127.0.0.1', () => {
      server.off('error', onError);
      resolve(server.address().port);
    });
  });
}

function closeServer(server) {
  return new Promise((resolve) => {
    try {
      server.close(() => resolve());
    } catch {
      resolve();
    }
  });
}

function mainHtml(portB) {
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<title>MCFX 测试首页</title>
<style>
  body { font-family: sans-serif; margin: 24px; max-width: 760px; line-height: 1.5; }
  label { display: block; margin-top: 10px; font-weight: 600; }
  input, select, textarea, [contenteditable] { display: block; margin-top: 4px; padding: 4px; border: 1px solid #888; min-width: 240px; }
  [contenteditable] { min-height: 40px; border: 1px solid #888; background: #fff; }
  #hoverMenu { margin-top: 8px; }
  .spacer { height: 1500px; }
  iframe { display: block; border: 1px solid #aaa; }
</style>
</head>
<body>
<h1>MCFX 浏览器测试页面</h1>
<p id="intro">这是一段用于端到端测试的正文。今日价格信号：¥128；库存信号：充足。图片说明见下方。</p>
<img alt="测试图片替代文字甲" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Crect width='16' height='16' fill='%23e55'/%3E%3C/svg%3E" width="16" height="16">

<button id="btn" type="button">点我计数</button>
<span id="count" aria-live="polite">点击次数：0</span>

<div>
  <button id="hoverTarget" type="button">悬停这里</button>
  <div id="hoverMenu" hidden><button id="hoverAction" type="button">悬停操作</button> <span id="hoverCount">悬停操作次数：0</span></div>
</div>

<form id="demoForm" action="/submitted" method="get">
  <label for="name">姓名</label><input id="name" name="name" autocomplete="off">
  <label for="bio">简介</label><textarea id="bio" name="bio"></textarea>
  <label for="color">颜色</label>
  <select id="color" name="color"><option value="red">红色</option><option value="blue">蓝色</option></select>
  <label><input id="agree" type="checkbox" name="agree"> 同意条款</label>
  <label><input id="planPro" type="radio" name="plan" value="pro"> 专业版</label>
  <label><input id="planFree" type="radio" name="plan" value="free"> 免费版</label>
  <label for="note">备注</label><div id="note" contenteditable="true" role="textbox" aria-label="备注"></div>
  <label for="password">登录密码</label><input id="password" type="password" name="password" autocomplete="current-password">
  <label for="otp">短信验证码</label><input id="otp" name="otp" inputmode="numeric" placeholder="请输入验证码" autocomplete="one-time-code">
  <label for="file">上传附件</label><input id="file" type="file" multiple aria-label="上传附件">
  <div id="uploadResult">尚未选择文件</div>
  <button id="submitBtn" type="submit">提交表单</button>
  <div id="formResult" role="status">表单未提交</div>
</form>

<button id="startTimer" type="button">开始延时加载</button>
<div id="delayed" hidden>加载完成信号</div>

<p><a id="nextLink" href="/second.html">前往第二页</a></p>
<p><a id="blankLink" target="_blank" rel="noopener" href="/second.html">新窗口前往第二页</a></p>

<h2>同源 iframe</h2>
<iframe id="sameFrame" src="/frame.html" title="同源框架" width="320" height="120"></iframe>
<h2>跨域 iframe</h2>
<iframe id="crossFrame" src="http://127.0.0.1:${portB}/xframe.html" title="跨域框架" width="320" height="100"></iframe>

<div id="shadowHost"></div>
<div id="ticker" aria-live="off"></div>

<div class="spacer" aria-hidden="true"></div>
<div id="bottomSection"><p>页面底部文字信号</p><button id="bottomBtn" type="button">底部按钮</button></div>

<script>
(() => {
  const $ = (id) => document.getElementById(id);
  let clicks = 0;
  let hoverClicks = 0;
  $('btn').addEventListener('click', () => { clicks += 1; $('count').textContent = '点击次数：' + clicks; });
  const showHover = () => { $('hoverMenu').hidden = false; };
  $('hoverTarget').addEventListener('mouseenter', showHover);
  $('hoverTarget').addEventListener('mouseover', showHover);
  $('hoverAction').addEventListener('click', () => { hoverClicks += 1; $('hoverCount').textContent = '悬停操作次数：' + hoverClicks; });
  $('startTimer').addEventListener('click', () => {
    setTimeout(() => { $('delayed').hidden = false; }, 900);
  });
  $('file').addEventListener('change', () => {
    const names = Array.from($('file').files || []).map((f) => f.name);
    $('uploadResult').textContent = names.length ? '已选择：' + names.join(', ') : '尚未选择文件';
  });
  $('demoForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const data = new FormData($('demoForm'));
    const note = ($('note').innerText || $('note').textContent || '').trim();
    $('formResult').textContent = '表单已提交：' + String(data.get('name') || '') + '，颜色：' + String(data.get('color') || '') + '，备注：' + note;
  });
  let tick = 0;
  setInterval(() => { tick += 1; $('ticker').textContent = '服务端心跳：' + tick; }, 600);
  const host = $('shadowHost');
  const shadow = host.attachShadow({ mode: 'open' });
  shadow.innerHTML = '<button id="shadowBtn" type="button">影子按钮</button> <span id="shadowOut">影子次数：0</span>';
  let shadowClicks = 0;
  shadow.getElementById('shadowBtn').addEventListener('click', () => {
    shadowClicks += 1;
    shadow.getElementById('shadowOut').textContent = '影子次数：' + shadowClicks;
  });
})();
</script>
</body>
</html>`;
}

const secondHtml = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>MCFX 第二页</title></head>
<body><h1>第二页</h1><p>你已到达第二页，专属词：第二页信号。</p><p><a id="homeLink" href="/">返回首页</a></p></body></html>`;

const frameHtml = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>同源框架</title></head>
<body><input id="frameInput" aria-label="框架输入"><button id="frameBtn" type="button">框架按钮</button> <span id="frameOut">框架点击：0</span>
<script>let n = 0; document.getElementById('frameBtn').addEventListener('click', () => { n += 1; document.getElementById('frameOut').textContent = '框架点击：' + n; });</script></body></html>`;

const xframeHtml = `<!doctype html>
<html lang="zh-CN"><head><meta charset="utf-8"><title>跨域框架</title></head>
<body><p>跨域内容唯一词</p><button id="xbtn" type="button">跨域按钮</button> <span id="xout">跨域点击：0</span></body></html>`;

export async function startFixture() {
  const requests = [];
  let portB = 0;
  const crossServer = http.createServer((req, res) => {
    requests.push({ which: 'cross', url: req.url });
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(xframeHtml);
  });
  portB = await listen(crossServer);

  const mainServer = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    requests.push({ which: 'main', url: req.url });
    let body = '';
    let status = 200;
    if (u.pathname === '/') body = mainHtml(portB);
    else if (u.pathname === '/second.html') body = secondHtml;
    else if (u.pathname === '/frame.html') body = frameHtml;
    else if (u.pathname === '/submitted') {
      body = '<!doctype html><meta charset="utf-8"><title>已提交</title><p>原生表单提交</p>';
    } else {
      status = 404;
      body = '<!doctype html><meta charset="utf-8"><title>404</title><p>not found</p>';
    }
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body);
  });
  const portA = await listen(mainServer);
  const base = `http://127.0.0.1:${portA}`;
  return {
    mainUrl: base + '/',
    secondUrl: base + '/second.html',
    frameUrl: base + '/frame.html',
    xframeUrl: `http://127.0.0.1:${portB}/xframe.html`,
    portA,
    portB,
    requests,
    async close() {
      await Promise.all([closeServer(mainServer), closeServer(crossServer)]);
    },
  };
}
