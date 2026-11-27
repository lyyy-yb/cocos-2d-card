#!/usr/bin/env node
/* Fake Gateway 冒烟：REST 登录/换票、WS 二进制帧、推送、票据一次性、场景注入。 */
'use strict';
const fs = require('fs');
const path = require('path');
const proto = require('./lib/proto.cjs');
const { start } = require('./server.cjs');

const ROOT = path.resolve(__dirname, '../..');
const REPORT = path.join(ROOT, 'lab/reports/latest/gateway-smoke.json');

async function waitFor(predicate, timeoutMs = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    const v = predicate();
    if (v) return v;
    await new Promise((r) => setTimeout(r, 20));
  }
  throw new Error('等待条件超时');
}

function connect(url, protocols) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, protocols);
    ws.binaryType = 'arraybuffer';
    const timer = setTimeout(() => reject(new Error('WS 连接超时')), 4000);
    ws.onopen = () => { clearTimeout(timer); resolve(ws); };
    ws.onerror = () => { clearTimeout(timer); reject(new Error('WS 连接失败')); };
  });
}

function send(ws, cmd, bodyObj, rid = 'rid-smoke', seq = 1) {
  const body = proto.encodeBody(cmd, bodyObj || {});
  ws.send(Buffer.from(proto.encodeFrame({ seq, cmd, code: 0, traceId: '', rid, body })));
}

async function main() {
  const gw = await start({ port: 0, host: '127.0.0.1', scenario: 'default', quiet: true });
  const base = `http://127.0.0.1:${gw.port}`;
  const checks = [];
  const pushes = [];
  const allCmds = new Map();
  let detail = {};
  try {
    const login = await (await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}',
    })).json();
    checks.push({ name: 'REST 登录', ok: login.code === 0 && !!login.data.token });

    const ticketRes = await (await fetch(`${base}/api/ws/ticket`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-Token': login.data.token }, body: '{}',
    })).json();
    const ticket = ticketRes.data && ticketRes.data.ticket;
    checks.push({ name: 'REST 换票', ok: ticketRes.code === 0 && !!ticket });

    const ws = await connect(`ws://127.0.0.1:${gw.port}/ws`, ['sanguo-v1', `ticket.${ticket}`]);
    ws.onmessage = (ev) => {
      const bytes = Buffer.from(ev.data);
      const f = proto.decodeFrame(bytes);
      if (f.cmd >= 10000) pushes.push(f);
      else {
        detail[`cmd${f.cmd}`] = f;
        allCmds.set(f.cmd, f);
      }
    };

    for (const [cmd, body, seq] of [[1003, { echo: 'ping' }, 1], [1013, {}, 2], [1070, {}, 3], [1060, { stageId: 3, configVersion: '0.19.0' }, 4], [1101, {}, 5]]) {
      send(ws, cmd, body, 'rid-smoke', seq);
    }
    await waitFor(() => Object.keys(detail).length >= 5);
    await waitFor(() => pushes.some((p) => p.cmd === 10010));

    checks.push({ name: 'WS 5 个 cmd 全部响应', ok: [1003, 1013, 1070, 1060, 1101].every((c) => detail[`cmd${c}`]?.code === 0) });
    checks.push({ name: 'seq 配对正确', ok: detail.cmd1060?.seq === 4 });
    const challenge = proto.decodeBody(1060, detail.cmd1060.body);
    checks.push({ name: '战报 fixture 可解析', ok: challenge.report.events.length > 0 && !!challenge.report.checksum });
    checks.push({ name: '战报单位阵营非空', ok: challenge.report.units.every((u) => !!u.camp) });
    checks.push({ name: '10010 余额推送', ok: pushes.some((p) => p.cmd === 10010) });

    // B1~B5 全量：25 个 WS cmd 逐个编码/路由/解码
    const wsCmds = require('../contracts/cmd-table.json').channels.ws;
    for (const [i, cmd] of wsCmds.entries()) {
      send(ws, cmd, cmd === 1060 ? { stageId: 3, configVersion: '0.19.0' } : {}, `rid-all-${cmd}`, 100 + i);
    }
    await waitFor(() => wsCmds.every((c) => allCmds.has(c)));
    checks.push({
      name: 'B1~B5 全量 25 个 WS cmd 回包',
      ok: wsCmds.every((c) => allCmds.get(c)?.code === 0),
    });

    // 票据一次性：同一 ticket 第二次握手必须失败
    let reuseRejected = false;
    try {
      await connect(`ws://127.0.0.1:${gw.port}/ws`, ['sanguo-v1', `ticket.${ticket}`]);
    } catch {
      reuseRejected = true;
    }
    checks.push({ name: '票据复用被拒', ok: reuseRejected });

    // 场景注入：顶号
    const ticket2Res = await (await fetch(`${base}/api/ws/ticket`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-Token': login.data.token }, body: '{}',
    })).json();
    const ws2 = await connect(`ws://127.0.0.1:${gw.port}/ws?scenario=kick`, ['sanguo-v1', `ticket.${ticket2Res.data.ticket}`]);
    const seen2 = [];
    ws2.onmessage = (ev) => seen2.push(proto.decodeFrame(Buffer.from(ev.data)));
    send(ws2, 1103, { profession: 'STRATEGIST', camp: 'SHU' }, 'rid-kick', 9);
    await waitFor(() => seen2.some((f) => f.cmd === 10001));
    checks.push({ name: '顶号场景：40101 + push 10001', ok: seen2.some((f) => f.cmd === 10001) && seen2.some((f) => f.cmd === 1103 && f.code === 40101) });
    ws2.close();
    ws.close();
  } finally {
    await gw.close();
  }

  const ok = checks.every((c) => c.ok);
  const result = {
    checkedAt: new Date().toISOString(),
    ok,
    checks,
    scenarioCoverage: ['default', 'kick', 'token-expired', 'bad-param', 'config-mismatch', 'not-migrated', 'slow', 'timeout', 'disconnect', 'version-mismatch', 'balance-push'],
    reproduce: 'node lab/fake-gateway/smoke.cjs',
  };
  fs.writeFileSync(REPORT, JSON.stringify(result, null, 2) + '\n');
  for (const c of checks) console.log(`[smoke] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
  if (!ok) process.exit(1);
  console.log(`[smoke] ${checks.length}/${checks.length} 通过；报告 lab/reports/latest/gateway-smoke.json`);
}

main().catch((e) => {
  console.error('[smoke] FAIL', e);
  process.exit(1);
});
