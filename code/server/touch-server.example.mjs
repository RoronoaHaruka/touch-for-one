// Copyright (c) 2026 Roronoa & Haruka
// SPDX-License-Identifier: PolyForm-Noncommercial-1.0.0

// 碰触服务端参考实现：零依赖，Node 18+ 内置模块直接跑。
//
//   TOUCH_TOKEN=your-secret node touch-server.example.mjs
//
// 任何端的 agent 想摸一下佩戴者的手腕，一行 curl 就够：
//
//   curl -X POST http://localhost:8787/touch \
//     -H "Authorization: Bearer your-secret" \
//     -H "Content-Type: application/json" \
//     -d '{"pattern":"heartbeat","reason":"想你了"}'
//
// 两路分发（与 iOS/watch 侧的两条线一一对应）：
//   第一路 SSE：iPhone app 保持一条 GET /events 长连接，收到 haptic 事件后
//     本机震动并调 WristBridge.forwardHaptic() 转发给表。免费签名靠这条路。
//   第二路 APNs：直推 watch token（alert + sound = 系统级通知触觉，表 app 关着也震）。
//     需要付费开发者账号的 .p8 推送密钥，没配置时自动跳过。
//
// 生产环境请自行加上：HTTPS、持久化存储、限流。这里为教学从简（token 表存内存）。

import http from 'node:http';
import http2 from 'node:http2';
import crypto from 'node:crypto';
import { readFileSync } from 'node:fs';

const PORT = process.env.PORT || 8787;
const TOKEN = process.env.TOUCH_TOKEN || '';

// APNs 配置（可选）：不填则跳过第二路
const APNS = {
  host: process.env.APNS_HOST || 'api.push.apple.com', // 开发环境用 api.sandbox.push.apple.com
  keyPath: process.env.APNS_KEY_PATH || '',            // AuthKey_XXXXXXXXXX.p8
  keyId: process.env.APNS_KEY_ID || '',
  teamId: process.env.APNS_TEAM_ID || '',
  bundleId: process.env.APNS_BUNDLE_ID || '',          // iOS app 的 bundle id
};

if (!TOKEN) {
  console.error('Set TOUCH_TOKEN first: TOUCH_TOKEN=your-secret node touch-server.example.mjs');
  process.exit(1);
}

// ---------------------------------------------------------------- state

const sseClients = new Set();          // iPhone app 的常驻 SSE 连接
const pushTokens = new Map();          // token -> { platform }  （教学从简：内存表）
const touchLog = [];                   // 最近碰触（教学从简：内存环）

// ---------------------------------------------------------------- APNs JWT (ES256)

let apnsJwtCache = { jwt: null, at: 0 };

function getApnsJwt() {
  if (!APNS.keyPath || !APNS.keyId || !APNS.teamId) return null;
  // JWT 有效期一小时，缓存 50 分钟
  if (apnsJwtCache.jwt && Date.now() - apnsJwtCache.at < 50 * 60 * 1000) return apnsJwtCache.jwt;
  const key = readFileSync(APNS.keyPath, 'utf8');
  const header = Buffer.from(JSON.stringify({ alg: 'ES256', kid: APNS.keyId })).toString('base64url');
  const claims = Buffer.from(JSON.stringify({ iss: APNS.teamId, iat: Math.floor(Date.now() / 1000) })).toString('base64url');
  const unsigned = `${header}.${claims}`;
  const signature = crypto.sign('sha256', Buffer.from(unsigned), { key, dsaEncoding: 'ieee-p1363' }).toString('base64url');
  apnsJwtCache = { jwt: `${unsigned}.${signature}`, at: Date.now() };
  return apnsJwtCache.jwt;
}

/// 推一个 device token。表和 iPhone 的推法不同，这是踩出来的关键差异：
///  - watch token：topic 必须是 `<bundleId>.watchkitapp`，push-type=alert，priority=10，
///    带 alert + sound 的可见通知——sound 即触觉，表 app 关着手腕也会震。
///  - iOS token：topic 是 bundleId 本身，push-type=background 静默推，
///    app 被唤醒后自己决定怎么震、要不要转发给表。
function pushOne(token, platform, pattern, reason) {
  const jwt = getApnsJwt();
  if (!jwt) return Promise.resolve(false);
  const isWatch = platform === 'watch';
  const payload = JSON.stringify(isWatch ? {
    aps: { alert: { title: '一记碰触', body: reason }, sound: 'default', 'thread-id': 'wrist-touch' },
    haptic: { pattern, reason, ts: Date.now() },
  } : {
    aps: { 'content-available': 1 },
    haptic: { pattern, reason, ts: Date.now() },
  });
  return new Promise((resolve) => {
    const client = http2.connect('https://' + APNS.host);
    client.on('error', () => resolve(false));
    const req = client.request({
      ':method': 'POST',
      ':path': '/3/device/' + token,
      'authorization': 'bearer ' + jwt,
      'apns-topic': isWatch ? `${APNS.bundleId}.watchkitapp` : APNS.bundleId,
      'apns-push-type': isWatch ? 'alert' : 'background',
      'apns-priority': isWatch ? '10' : '5',
      'content-type': 'application/json',
      'content-length': Buffer.byteLength(payload),
    });
    req.on('response', (headers) => {
      req.on('end', () => {
        client.close();
        // 410 = token 已失效，顺手清理
        if (headers[':status'] === 410) pushTokens.delete(token);
        resolve(headers[':status'] === 200);
      });
      req.resume();
    });
    req.write(payload);
    req.end();
    setTimeout(() => { try { client.close(); } catch {} resolve(false); }, 8000);
  });
}

// ---------------------------------------------------------------- http server

function readBody(req) {
  return new Promise((resolve) => {
    let data = '';
    req.on('data', (c) => { data += c; });
    req.on('end', () => {
      try { resolve(JSON.parse(data || '{}')); } catch { resolve({}); }
    });
  });
}

function authorized(req) {
  return (req.headers.authorization || '') === `Bearer ${TOKEN}`;
}

function json(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(obj));
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host}`);

  if (!authorized(req)) return json(res, 401, { error: 'unauthorized' });

  // iPhone app 的常驻事件流
  if (req.method === 'GET' && url.pathname === '/events') {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
    });
    res.write(': connected\n\n');
    sseClients.add(res);
    const keepalive = setInterval(() => { try { res.write(': ping\n\n'); } catch {} }, 25000);
    req.on('close', () => { clearInterval(keepalive); sseClients.delete(res); });
    return;
  }

  // agent 摸手腕的入口
  if (req.method === 'POST' && url.pathname === '/touch') {
    const { pattern = 'heartbeat', reason = '', source = 'manual' } = await readBody(req);

    // 第一路：SSE 广播（iPhone app 在线即达）
    let sse = 0;
    const ssePayload = `event: haptic\ndata: ${JSON.stringify({ pattern, reason, ts: Date.now() })}\n\n`;
    for (const client of sseClients) {
      try { client.write(ssePayload); sse++; } catch { sseClients.delete(client); }
    }

    // 第二路：APNs 直推（配置了密钥才走）
    let apns = 0;
    for (const [token, meta] of pushTokens) {
      if (await pushOne(token, meta.platform, pattern, reason)) apns++;
    }

    touchLog.unshift({ pattern, source, reason, delivered: sse > 0 || apns > 0, created_at: new Date().toISOString() });
    if (touchLog.length > 200) touchLog.pop();

    console.log(`[touch] ${pattern} (${reason}) sse=${sse} apns=${apns}/${pushTokens.size}`);
    return json(res, 200, { ok: true, pattern, sse, apns });
  }

  // 设备上报推送 token（幂等：同 token 重复上报只覆盖）
  if (req.method === 'POST' && url.pathname === '/register-token') {
    const { token, platform = 'ios' } = await readBody(req);
    if (!token) return json(res, 400, { error: 'token required' });
    pushTokens.set(token, { platform });
    return json(res, 200, { ok: true, count: pushTokens.size });
  }

  // 碰触历史（表端/手机端合并时间轴用）
  if (req.method === 'GET' && url.pathname === '/log') {
    const limit = Math.min(parseInt(url.searchParams.get('limit')) || 20, 100);
    return json(res, 200, touchLog.slice(0, limit));
  }

  // 陪伴模式：表端心率样本落点（拿到样本后怎么用交给你的 agent）
  if (req.method === 'POST' && url.pathname === '/heart-rate') {
    const { samples = [] } = await readBody(req);
    for (const s of samples) console.log(`[heart] ${s.value} bpm @ ${s.sampleTime}`);
    return json(res, 200, { ok: true, received: samples.length });
  }

  json(res, 404, { error: 'not found' });
});

server.listen(PORT, () => {
  console.log(`touch server listening on :${PORT}`);
  console.log(`APNs: ${APNS.keyPath ? 'configured' : 'not configured (SSE line only)'}`);
});
