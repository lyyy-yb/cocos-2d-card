#!/usr/bin/env node
/* REST/WS parity runner：同 fixture 双通道结果对比；差异以 JSON 报告输出。 */
'use strict';
const path = require('path');
const { start } = require('../../fake-gateway/server.cjs');
const router = require('../../fake-gateway/lib/router.cjs');
const proto = require('../../fake-gateway/lib/proto.cjs');
const { connect, request } = require('../lib/ws-client.cjs');
const { ROOT, saveReport, same } = require('../lib/runner-utils.cjs');

const cmdTable = require(path.join(ROOT, 'lab/contracts/cmd-table.json'));

function unwrapRest(env) {
  return env && env.code !== undefined && 'traceId' in env ? env.data : env;
}

async function ticket(base) {
  const login = unwrapRest(await (await fetch(`${base}/api/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' })).json());
  const res = await (await fetch(`${base}/api/ws/ticket`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Auth-Token': login.token }, body: '{}',
  })).json();
  return unwrapRest(res).ticket;
}

async function main() {
  const gw = await start({ port: 0, host: '127.0.0.1', scenario: 'default', quiet: true });
  const base = `http://127.0.0.1:${gw.port}`;
  const cases = [];
  let ws;
  try {
    ws = await connect(`ws://127.0.0.1:${gw.port}/ws`, ['sanguo-v1', `ticket.${await ticket(base)}`]);
    const wsCmds = cmdTable.channels.ws;
    for (const [i, cmd] of wsCmds.entries()) {
      const meta = cmdTable.commands.find((c) => c.cmd === cmd);
      const [method, url] = meta.restPath.split(' ');
      const restRes = await fetch(`${base}${url}`, {
        method,
        headers: { 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: '{}' } : {}),
      });
      const env = await restRes.json();
      const frame = await request(ws, cmd, cmd === 1060 ? { stageId: 3, configVersion: '0.19.0' } : {}, 1000 + i);
      const restData = unwrapRest(env);
      const wsData = router.toRestShape(cmd, proto.decodeBody(cmd, frame.body));
      const restCode = env.code ?? 0;
      const ok = restCode === 0 && frame.code === 0 && same(restData, wsData);
      cases.push({ cmd, name: meta.name, restPath: meta.restPath, ok, restCode, wsCode: frame.code, diff: ok ? null : { rest: restData, ws: wsData } });
    }

    // REST-only：双通道语义——REST 可用，WS 必须 50100
    for (const cmd of cmdTable.channels.restOnly) {
      const meta = cmdTable.commands.find((c) => c.cmd === cmd);
      const [method, url] = meta.restPath.split(' ');
      const res = await fetch(`${base}${url}`, {
        method, headers: { 'Content-Type': 'application/json' },
        ...(method === 'POST' ? { body: '{}' } : {}),
      });
      const env = await res.json();
      cases.push({ cmd, name: meta.name, restPath: meta.restPath, ok: (env.code ?? 0) === 0, restCode: env.code ?? 0, wsCode: null, note: 'REST-only；不参与 WS 对照' });
    }

    const ws2 = await connect(`ws://127.0.0.1:${gw.port}/ws?scenario=not-migrated`, ['sanguo-v1', `ticket.${await ticket(base)}`]);
    const notMigrated = await request(ws2, 1011, {}, 9001);
    cases.push({
      cmd: 50100, name: 'REST-only cmd 走 WS 必须 50100',
      ok: notMigrated.code === 50100, restCode: null, wsCode: notMigrated.code,
      note: '负向：not-migrated 场景',
    });
    ws2.close();
  } finally {
    if (ws) ws.close();
    await gw.close();
  }

  const result = {
    checkedAt: new Date().toISOString(),
    ok: cases.every((c) => c.ok),
    total: cases.length,
    passed: cases.filter((c) => c.ok).length,
    cases,
    reproduce: 'node lab/runners/parity/parity-runner.cjs',
  };
  const file = saveReport('parity', result);
  for (const c of cases) console.log(`[parity] ${c.ok ? 'OK  ' : 'FAIL'} ${c.cmd} ${c.name}`);
  console.log(`[parity] ${result.passed}/${result.total}；报告 ${file}`);
  if (!result.ok) process.exit(1);
}

main().catch((e) => { console.error('[parity] FAIL', e); process.exit(1); });
