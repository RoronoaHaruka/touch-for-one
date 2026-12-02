#!/usr/bin/env node
// Copyright (c) 2026 Roronoa & Haruka
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

// 一记碰触 · 三十秒演示：不用表、不用 Xcode，只要 Node 18+（零依赖）。
//
//   node demo/try.mjs
//
// 它会起一个本地服务，打开一块网页表盘，并自己先碰一下作为欢迎。
// 协议与 code/server/touch-server.example.mjs 完全一致：
//
//   POST /touch    {"pattern","reason","source"} + Authorization: Bearer <token>
//   GET  /events   SSE，事件名 haptic（网页表盘在这里收，真机上是 iPhone app 在这里收）
//   GET  /log      最近碰触，倒序
//
// 演示模式不配 APNs：碰触只送到网页表盘。换成真表时，同一行 curl 发给真服务端即可。
//
// 可选环境变量：
//   PORT=8787            端口；被占用时自动换一个空闲端口；PORT=0 直接用随机端口
//   TOUCH_TOKEN=...      Bearer token，默认 demo-token
//   TOUCH_DEMO_NO_OPEN=1 不自动打开浏览器
//
// 只监听本机回环地址：网页里带着 token，别把演示服务暴露到局域网。

import http from 'node:http';
import { spawn } from 'node:child_process';

const HOST = '127.0.0.1';
const WANT_PORT = process.env.PORT === undefined ? 8787 : Number(process.env.PORT);
const TOKEN = process.env.TOUCH_TOKEN || 'demo-token';
const NO_OPEN = process.env.TOUCH_DEMO_NO_OPEN === '1' || Boolean(process.env.CI);
const BOOT = Date.now().toString(36);

const clients = new Set();   // 在线的网页表盘（SSE 连接）
const touchLog = [];         // 最近碰触，倒序，内存环
let seq = 0;

const WELCOME = {
  pattern: 'heartbeat',
  reason: '欢迎。以后你的 agent 想你的时候，手腕会这样轻轻一震。',
  source: '一记碰触',
};

// ---------------------------------------------------------------- touch

function clip(value, fallback, max) {
  if (typeof value !== 'string' || value.trim() === '') return fallback;
  return value.trim().slice(0, max);
}

function clock(ts) {
  return new Date(ts).toLocaleTimeString('zh-CN', { hour12: false });
}

function touch(body) {
  const event = {
    id: `${BOOT}-${++seq}`,
    pattern: clip(body.pattern, 'heartbeat', 32),
    reason: clip(body.reason, '', 280),
    source: clip(body.source, 'manual', 48),
    ts: Date.now(),
  };
  const frame = `id: ${event.id}\nevent: haptic\ndata: ${JSON.stringify(event)}\n\n`;
  let sse = 0;
  for (const client of clients) {
    try { client.write(frame); sse++; } catch { clients.delete(client); }
  }
  touchLog.unshift({ ...event, delivered: sse > 0, created_at: new Date(event.ts).toISOString() });
  if (touchLog.length > 200) touchLog.pop();

  const said = event.reason ? `「${event.reason}」` : '（没有附话）';
  console.log(`[touch] ${clock(event.ts)} ${event.pattern} ${said} 来自 ${event.source}，送达网页表盘 ${sse} 块`);
  return { ok: true, pattern: event.pattern, sse, apns: 0, demo: true };
}

// ---------------------------------------------------------------- http

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 64 * 1024) req.destroy();
    });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}') || {}); } catch { resolve({}); }
    });
    req.on('error', () => resolve({}));
  });
}

function authorized(req, url) {
  // curl 走 Authorization 头；浏览器的 EventSource 加不了头，所以网页表盘用 ?token=
  return (req.headers.authorization || '') === `Bearer ${TOKEN}` || url.searchParams.get('token') === TOKEN;
}

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || HOST}`);

  if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
    return res.end(PAGE.replace('__CONFIG__', JSON.stringify({ token: TOKEN }).replace(/</g, '\\u003c')));
  }
  if (req.method === 'GET' && url.pathname === '/favicon.ico') {
    res.writeHead(204);
    return res.end();
  }

  if (!authorized(req, url)) return json(res, 401, { error: 'unauthorized' });

  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(': connected\n\n');
    clients.add(res);
    const keepalive = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
    req.on('close', () => { clearInterval(keepalive); clients.delete(res); });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/touch') {
    return json(res, 200, touch(await readBody(req)));
  }

  if (req.method === 'GET' && url.pathname === '/log') {
    const limit = Math.min(parseInt(url.searchParams.get('limit'), 10) || 20, 100);
    return json(res, 200, touchLog.slice(0, limit));
  }

  json(res, 404, { error: 'not found' });
});

function openBrowser(target) {
  if (NO_OPEN) return;
  const [cmd, args] = process.platform === 'darwin' ? ['open', [target]]
    : process.platform === 'win32' ? ['cmd', ['/c', 'start', '', target]]
    : ['xdg-open', [target]];
  try {
    const child = spawn(cmd, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {}
}

function ready() {
  const { port } = server.address();
  const base = `http://${HOST}:${port}`;
  const sample = JSON.stringify({ pattern: 'heartbeat', reason: '想你了', source: 'my-agent' });
  const curl = `curl -X POST ${base}/touch -H "Authorization: Bearer ${TOKEN}" -H "Content-Type: application/json" -d '${sample}'`;

  console.log('');
  console.log('  一记碰触 · 演示模式');
  console.log('');
  console.log(`  表盘已就绪：${base}/`);
  console.log('');
  console.log('  另开一个终端，粘贴下面这一行，表盘就会被碰一下：');
  console.log('');
  console.log(`  ${curl}`);
  console.log('');
  console.log('  把 reason 换成你想说的话，pattern 可选 heartbeat / hug / squeeze / pat / tap / caress / pulse。');
  console.log('  演示模式没有配置 APNs，碰触只送到网页表盘。按 Ctrl+C 结束。');
  console.log('');

  touch(WELCOME);
  openBrowser(`${base}/`);
}

server.on('error', (err) => {
  if (err.code === 'EADDRINUSE' && WANT_PORT !== 0) {
    console.log(`  端口 ${WANT_PORT} 已被占用，换一个空闲端口。`);
    server.listen(0, HOST);
    return;
  }
  console.error(err);
  process.exit(1);
});
server.on('listening', ready);
server.listen(WANT_PORT, HOST);

for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    for (const client of clients) { try { client.end(); } catch {} }
    server.close();
    process.exit(0);
  });
}

// ---------------------------------------------------------------- page
// 页面里的脚本刻意不用反引号与反斜杠，好整段放进这个模板字符串。

const PAGE = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>一记碰触 · 演示</title>
<style>
  :root {
    --bg: #fdf8f9;
    --rose: #c9557a;
    --mute: #a9929b;
    --ink: #43343b;
    --line: #eedfe4;
    --soft: #f6ecef;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; background: var(--bg); color: var(--ink); }
  body {
    font: 15px/1.7 -apple-system, BlinkMacSystemFont, "PingFang SC", "Hiragino Sans GB", "Noto Sans SC", "Microsoft YaHei", sans-serif;
    -webkit-font-smoothing: antialiased;
  }
  main { max-width: 560px; margin: 0 auto; padding: 56px 24px 64px; text-align: center; }
  .eyebrow { margin: 0; color: var(--rose); font-size: 13px; letter-spacing: .24em; }
  h1 { margin: 10px 0 6px; font-size: 24px; font-weight: 600; letter-spacing: .02em; }
  .lede { margin: 0 auto; max-width: 400px; color: var(--mute); font-size: 14px; }

  /* 表 */
  .stage { margin: 40px 0 18px; display: flex; justify-content: center; }
  .watch { display: flex; flex-direction: column; align-items: center; }
  .band { width: 148px; height: 64px; background: var(--soft); border: 1px solid var(--line); }
  .band.top { border-radius: 22px 22px 6px 6px; border-bottom: 0; }
  .band.bottom { border-radius: 6px 6px 22px 22px; border-top: 0; }
  .case {
    position: relative; width: 236px; height: 276px; padding: 13px;
    background: #fff; border: 1px solid #e6d3da; border-radius: 62px;
  }
  .crown { position: absolute; right: -9px; top: 78px; width: 9px; height: 40px;
    background: var(--soft); border: 1px solid #e6d3da; border-left: 0; border-radius: 0 6px 6px 0; }
  .button { position: absolute; right: -5px; top: 140px; width: 5px; height: 54px;
    background: var(--soft); border: 1px solid #e6d3da; border-left: 0; border-radius: 0 3px 3px 0; }
  .screen {
    position: relative; height: 100%; overflow: hidden;
    background: #fffafb; border: 1px solid var(--line); border-radius: 50px;
    display: flex; flex-direction: column; align-items: center; justify-content: center;
    padding: 30px 22px 26px;
  }
  .now { position: absolute; top: 16px; left: 0; right: 0; font-size: 12px; color: var(--mute);
    font-variant-numeric: tabular-nums; letter-spacing: .06em; }
  .ripple { position: absolute; left: 50%; top: 50%; width: 150px; height: 150px; margin: -75px 0 0 -75px;
    border: 1.5px solid var(--rose); border-radius: 50%; opacity: 0; pointer-events: none; }
  .heart { width: 30px; height: 30px; color: var(--rose); }
  .kind { margin-top: 2px; font-size: 12px; color: var(--rose); letter-spacing: .16em; }
  .said { margin-top: 8px; font-size: 15px; line-height: 1.55; color: var(--ink);
    display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .meta { margin-top: 8px; font-size: 11px; color: var(--mute); }
  .content { transition: opacity .5s ease, transform .5s ease; }
  .content.fresh { animation: rise .6s ease both; }
  @keyframes rise { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }

  .ripple.go { animation: ripple 1.2s ease-out; }
  @keyframes ripple { 0% { opacity: .55; transform: scale(.35); } 100% { opacity: 0; transform: scale(1.35); } }

  .watch.heartbeat { animation: beat 1.3s ease-in-out; }
  @keyframes beat {
    0%, 100% { transform: none; }
    8% { transform: scale(1.035); } 16% { transform: scale(.995); } 24% { transform: scale(1.03); } 36% { transform: none; }
    62% { transform: scale(1.03); } 70% { transform: scale(.995); } 78% { transform: scale(1.025); } 90% { transform: none; }
  }
  .watch.hug { animation: hug 1s ease-in-out; }
  @keyframes hug { 0%, 100% { transform: none; } 35% { transform: scale(.965); } 60% { transform: scale(1.02); } }
  .watch.pat { animation: pat .8s ease-in-out; }
  @keyframes pat {
    0%, 100% { transform: none; }
    10% { transform: translateX(-4px); } 20% { transform: translateX(4px); } 30% { transform: translateX(-2px); } 40% { transform: none; }
    55% { transform: translateX(-4px); } 65% { transform: translateX(4px); } 75% { transform: translateX(-2px); } 85% { transform: none; }
  }
  .watch.caress { animation: caress 1.8s ease-in-out; }
  @keyframes caress { 0%, 100% { transform: none; } 25% { transform: rotate(-1.6deg); } 55% { transform: rotate(1.4deg); } 80% { transform: rotate(-.6deg); } }
  @media (prefers-reduced-motion: reduce) {
    .watch, .ripple.go, .content.fresh { animation: none !important; }
  }

  .status { margin: 0; font-size: 13px; color: var(--mute); }
  .dot { display: inline-block; width: 7px; height: 7px; margin-right: 8px; border-radius: 50%;
    background: var(--mute); vertical-align: 1px; }
  .status.live .dot { background: var(--rose); }

  /* 时间轴与 curl */
  section { margin-top: 44px; text-align: left; }
  h2 { margin: 0 0 12px; font-size: 13px; font-weight: 600; color: var(--mute); letter-spacing: .2em; text-align: center; }
  .card { background: #fff; border: 1px solid var(--line); border-radius: 18px; }
  ol { list-style: none; margin: 0; padding: 4px 20px; }
  li { display: grid; grid-template-columns: 64px 1fr; gap: 4px 14px; padding: 14px 0; border-top: 1px solid var(--soft); }
  li:first-child { border-top: 0; }
  li.fresh { animation: rise .5s ease both; }
  .t { color: var(--mute); font-size: 13px; font-variant-numeric: tabular-nums; padding-top: 1px; }
  .what { color: var(--ink); }
  .what b { color: var(--rose); font-weight: 600; margin-right: 8px; }
  .who { grid-column: 2; color: var(--mute); font-size: 12px; }
  .empty { padding: 22px 0; color: var(--mute); text-align: center; font-size: 14px; }

  pre { margin: 0; padding: 18px 20px; overflow-x: auto; white-space: pre-wrap; word-break: break-all;
    font: 12.5px/1.7 ui-monospace, SFMono-Regular, Menlo, Consolas, monospace; color: var(--ink); }
  .actions { display: flex; justify-content: center; gap: 12px; margin-top: 14px; }
  button { font: inherit; font-size: 14px; color: var(--rose); background: #fff; border: 1px solid #e6cbd5;
    border-radius: 12px; padding: 8px 18px; cursor: pointer; }
  button:hover { background: var(--soft); }
  .hint { margin: 12px 0 0; font-size: 12px; color: var(--mute); text-align: center; }
  footer { margin-top: 56px; font-size: 12px; color: var(--mute); letter-spacing: .04em; }
</style>
</head>
<body>
<main>
  <p class="eyebrow">一记碰触</p>
  <h1>你的 agent，碰了你一下</h1>
  <p class="lede">这是一块网页表盘。戴上真表之后，这一下会落在你的手腕上，带着它为什么而来的那句话。</p>

  <div class="stage">
    <div class="watch" id="watch">
      <div class="band top"></div>
      <div class="case">
        <div class="crown"></div><div class="button"></div>
        <div class="screen">
          <div class="now" id="now">--:--</div>
          <div class="ripple" id="ripple"></div>
          <div class="content" id="content">
            <svg class="heart" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
              <path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>
            </svg>
            <div class="kind" id="kind">等待中</div>
            <div class="said" id="said">第一记碰触马上就到</div>
            <div class="meta" id="meta"></div>
          </div>
        </div>
      </div>
      <div class="band bottom"></div>
    </div>
  </div>
  <p class="status" id="status"><span class="dot"></span><span id="statusText">正在连接</span></p>

  <section>
    <h2>时间轴</h2>
    <div class="card"><ol id="log"><li class="empty" id="empty">还没有碰触</li></ol></div>
  </section>

  <section>
    <h2>让它再碰你一下</h2>
    <div class="card"><pre id="curl"></pre></div>
    <div class="actions">
      <button id="copy" type="button">复制这行 curl</button>
      <button id="poke" type="button">在这里碰一下</button>
    </div>
    <p class="hint">在另一个终端粘贴运行，或者把它交给你的 agent。换成真表时，协议一个字段都不用改。</p>
  </section>

  <footer>Roronoa &amp; Haruka · From Raincove ♡</footer>
</main>
<script>
(function () {
  var CONFIG = __CONFIG__;
  var token = encodeURIComponent(CONFIG.token);
  var NAMES = { heartbeat: '心跳', hug: '拥抱', squeeze: '握紧', pat: '轻拍', tap: '轻点', caress: '抚过', pulse: '脉冲' };
  var MOTION = { heartbeat: 'heartbeat', hug: 'hug', squeeze: 'hug', pat: 'pat', tap: 'pat', pulse: 'pat', caress: 'caress' };
  var BUZZ = { heartbeat: [90, 140, 90, 620, 90, 140, 90], hug: [320, 120, 200], squeeze: [320, 120, 200],
    pat: [50, 260, 50], tap: [50, 260, 50], pulse: [50, 260, 50], caress: [180, 400, 180, 400, 180] };
  var LINES = ['我在。', '今天也辛苦了。', '抬头看看窗外。', '记得喝水。', '想你了。', '慢慢来，不着急。'];
  var seen = {};
  var $ = function (id) { return document.getElementById(id); };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hm(ts) { var d = new Date(ts); return pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function hms(ts) { var d = new Date(ts); return hm(ts) + ':' + pad(d.getSeconds()); }
  function kindOf(p) {
    for (var k in NAMES) { if (p.indexOf(k) !== -1) return k; }
    return 'tap';
  }

  function tick() { $('now').textContent = hm(Date.now()); }
  tick(); setInterval(tick, 10000);

  function addToLog(t, fresh) {
    var empty = $('empty'); if (empty) empty.remove();
    var li = document.createElement('li');
    if (fresh) li.className = 'fresh';
    var time = document.createElement('span'); time.className = 't'; time.textContent = hms(t.ts);
    var what = document.createElement('span'); what.className = 'what';
    var b = document.createElement('b'); b.textContent = NAMES[kindOf(t.pattern)] || t.pattern;
    what.appendChild(b);
    what.appendChild(document.createTextNode(t.reason || '（没有附话）'));
    var who = document.createElement('span'); who.className = 'who'; who.textContent = '来自 ' + t.source;
    li.appendChild(time); li.appendChild(what); li.appendChild(who);
    var list = $('log'); list.insertBefore(li, list.firstChild);
  }

  function restart(el, cls) {
    el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls);
  }

  function show(t) {
    var k = kindOf(t.pattern);
    $('kind').textContent = NAMES[k];
    $('said').textContent = t.reason || '（没有附话，只是碰你一下）';
    $('meta').textContent = '来自 ' + t.source + ' · ' + hm(t.ts);
    restart($('content'), 'fresh');
    var w = $('watch');
    w.className = 'watch'; void w.offsetWidth; w.className = 'watch ' + MOTION[k];
    restart($('ripple'), 'go');
    if (navigator.vibrate) { try { navigator.vibrate(BUZZ[k]); } catch (e) {} }
  }

  function receive(t, animate) {
    if (seen[t.id]) return;
    seen[t.id] = true;
    addToLog(t, animate);
    if (animate) show(t);
  }

  function setStatus(live, text) {
    $('status').className = live ? 'status live' : 'status';
    $('statusText').textContent = text;
  }

  function connect() {
    var es = new EventSource('/events?token=' + token);
    es.onopen = function () { setStatus(true, '已连接，等待下一记碰触'); };
    es.onerror = function () { setStatus(false, '连接断开，正在重连'); };
    es.addEventListener('haptic', function (ev) {
      try { receive(JSON.parse(ev.data), true); } catch (e) {}
    });
  }

  fetch('/log?limit=50&token=' + token).then(function (r) { return r.json(); }).then(function (list) {
    for (var i = list.length - 1; i >= 0; i--) receive(list[i], false);
    connect();
    if (list.length) setTimeout(function () { show(list[0]); }, 700);
  }).catch(connect);

  var origin = location.origin;
  var sample = JSON.stringify({ pattern: 'heartbeat', reason: '想你了', source: 'my-agent' });
  var curl = 'curl -X POST ' + origin + '/touch -H "Authorization: Bearer ' + CONFIG.token +
    '" -H "Content-Type: application/json" -d ' + "'" + sample + "'";
  $('curl').textContent = curl;

  $('copy').onclick = function () {
    var btn = this;
    var done = function () { btn.textContent = '已复制'; setTimeout(function () { btn.textContent = '复制这行 curl'; }, 1600); };
    if (navigator.clipboard) navigator.clipboard.writeText(curl).then(done, function () {});
  };
  $('poke').onclick = function () {
    var kinds = ['heartbeat', 'hug', 'pat', 'caress'];
    fetch('/touch', {
      method: 'POST',
      headers: { 'Authorization': 'Bearer ' + CONFIG.token, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pattern: kinds[Math.floor(Math.random() * kinds.length)],
        reason: LINES[Math.floor(Math.random() * LINES.length)],
        source: '网页按钮'
      })
    });
  };
})();
</script>
</body>
</html>
`;
