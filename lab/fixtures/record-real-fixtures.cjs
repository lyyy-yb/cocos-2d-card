#!/usr/bin/env node
/*
 * 真实服务端 fixtures 录制器（E1-3）。
 *
 * 用法：
 *   node lab/fixtures/record-real-fixtures.cjs
 *   node lab/fixtures/record-real-fixtures.cjs --base http://127.0.0.1:8080 --out lab/fixtures/real
 *
 * 产出（默认 lab/fixtures/real/）：
 *   record-meta.json          录制时间 / 服务端版本 / 账号 / 接口状态
 *   rest/*.json               每个 REST 接口的原始响应（含 code/data/traceId）
 *   ws/*.json                 每个 WS cmd 解码后的 data
 *   contract-fixtures.json    按 cmd 汇总的真实 data（新基线候选）
 *   battle/<battleId>.json    真实战报（扁平，checksum 计算源）
 *   term-alignment.json       词条 id -> 中文，验证 [词条N] 占位是否消失
 *
 * 规则：
 *   - 只录真实响应，不造数据；失败接口记录 error 但不中断整轮。
 *   - 副作用接口（抽卡/升级/领奖/挑战）使用唯一 rid，保证幂等可重放。
 *   - 原始响应带 traceId/session 等动态字段，基线只取 data 部分。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../..');
const proto = require(path.join(ROOT, 'lab/fake-gateway/lib/proto.cjs'));
const wsClient = require(path.join(ROOT, 'lab/runners/lib/ws-client.cjs'));

function arg(name, def) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] ? process.argv[i + 1] : def;
}
const BASE = arg('base', 'http://8.145.55.171:8080').replace(/\/$/, '');
const OUT = path.resolve(ROOT, arg('out', 'lab/fixtures/real'));
const CMD_TABLE = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/contracts/cmd-table.json'), 'utf8'));

for (const d of ['rest', 'ws', 'battle']) fs.mkdirSync(path.join(OUT, d), { recursive: true });

let seq = 0;
const rid = (tag) => `rec-${Date.now()}-${tag}-${++seq}`;

async function request(method, url, { token, body, query } = {}) {
  const headers = { Accept: 'application/json' };
  if (token) headers['X-Auth-Token'] = token;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  let full = BASE + url;
  if (query) full += '?' + new URLSearchParams(query).toString();
  const res = await fetch(full, {
    method, headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    signal: AbortSignal.timeout(10000),
  });
  const text = await res.text();
  let json;
  try { json = JSON.parse(text); } catch { json = { rawText: text.slice(0, 2000) }; }
  return { httpStatus: res.status, body: json };
}

/** 统一外壳：登录/列表不套壳，其余 code/msg/data/traceId。 */
function unwrap(resp) {
  const b = resp.body;
  if (b && typeof b === 'object' && 'code' in b && 'data' in b) return b;
  return { code: 0, msg: '', data: b, traceId: '' };
}

const meta = {
  recordedAt: new Date().toISOString(),
  base: BASE,
  node: process.version,
  commands: [],
  errors: [],
  realBattleId: null,
};

async function recordRest(name, method, url, opts, cmd) {
  try {
    const resp = await request(method, url, opts);
    const env = unwrap(resp);
    const entry = {
      cmd, name, method, url, httpStatus: resp.httpStatus,
      code: env.code, msg: env.msg, traceId: env.traceId || '',
      data: env.data,
    };
    fs.writeFileSync(path.join(OUT, 'rest', `${name}.json`), JSON.stringify(entry, null, 2));
    meta.commands.push({ cmd, name, channel: 'REST', code: env.code, ok: env.code === 0 });
    if (env.code !== 0) meta.errors.push({ cmd, name, code: env.code, msg: env.msg });
    return env.data;
  } catch (e) {
    meta.commands.push({ cmd, name, channel: 'REST', ok: false, error: String(e.message) });
    meta.errors.push({ cmd, name, error: String(e.message) });
    return null;
  }
}

async function main() {
  console.log(`[录制] 目标 ${BASE}`);

  // 1) 无会话接口
  const health = await recordRest('1002-health', 'GET', '/health', {}, 1002);
  const version = await recordRest('1001-version', 'GET', '/api/version', {}, 1001);
  const servers = await recordRest('1010-server-list', 'GET', '/api/server/list', {}, 1010);

  // 2) 登录（真实游客账号）
  const loginRaw = await request('POST', '/api/auth/login', {
    body: { guest: true, serverId: 1 },
  });
  const login = unwrap(loginRaw);
  const token = login.data && login.data.token;
  fs.writeFileSync(path.join(OUT, 'rest', '1011-login.json'), JSON.stringify({
    cmd: 1011, name: 'AUTH_LOGIN', method: 'POST', url: '/api/auth/login',
    httpStatus: loginRaw.httpStatus, code: login.code, msg: login.msg,
    traceId: login.traceId || '', data: login.data,
  }, null, 2));
  meta.commands.push({ cmd: 1011, name: 'AUTH_LOGIN', channel: 'REST', code: login.code, ok: login.code === 0 });
  if (!token) throw new Error('登录失败，无法继续录制：' + JSON.stringify(login));
  meta.account = { accountId: login.data.accountId, playerId: login.data.playerId, guest: true };
  console.log(`[录制] 账号 accountId=${login.data.accountId} playerId=${login.data.playerId}`);

  const T = { token };
  const data = { 1002: health, 1001: version, 1010: servers, 1011: login.data };

  // 3) 读接口（无副作用）
  data[1013] = await recordRest('1013-profile', 'GET', '/api/player/profile', T, 1013);
  data[1070] = await recordRest('1070-stage-list', 'GET', '/api/stage/list', T, 1070);
  data[1020] = await recordRest('1020-task-main', 'GET', '/api/task/main', T, 1020);
  data[1030] = await recordRest('1030-gacha-pools', 'GET', '/api/gacha/pools', T, 1030);
  data[1040] = await recordRest('1040-idle', 'GET', '/api/idle', T, 1040);
  data[1050] = await recordRest('1050-card-list', 'GET', '/api/card/list', T, 1050);
  data[1081] = await recordRest('1081-formation-get', 'GET', '/api/formation', T, 1081);
  data[1090] = await recordRest('1090-guide-state', 'GET', '/api/guide', T, 1090);
  data[1104] = await recordRest('1104-player-cards', 'POST', '/api/player/cards', T, 1104);
  data[1101] = await recordRest('1101-bag-query', 'POST', '/api/bag/query', T, 1101);

  // 3.5) 真实前置流程：先初始化君主卡，再编队；否则 lord/战斗/编队都会 40400/40001
  data[1103] = await recordRest('1103-player-init', 'POST', '/api/player/init', {
    ...T, body: { rid: rid('init'), profession: 'STRATEGIST', camp: 'SHU' },
  }, 1103);
  data[1105] = await recordRest('1105-player-lord', 'GET', '/api/player/lord', T, 1105);
  const linkedUid = data[1103] && data[1103].linkedCardUid;
  const slots = Array(9).fill(null); // 真实服务端空位必须是 null；空串会触发 parseLong("") 99999
  slots[0] = 'LORD';
  if (linkedUid) slots[1] = String(linkedUid);
  data[1080] = await recordRest('1080-formation-save', 'POST', '/api/formation/save', {
    ...T, body: { rid: rid('formation'), type: 'MAIN', slots },
  }, 1080);

  // 4) 真实战斗（产出真实战报）。真实 stageId 从 101 起，mock 里的 1 不存在
  const STAGE_ID = (data[1070] && data[1070].stages && data[1070].stages[0]
    && data[1070].stages[0].stageId) || 101;
  const challenge = await recordRest('1060-battle-challenge', 'POST', '/api/battle/challenge', {
    ...T, body: { rid: rid('challenge'), stageId: STAGE_ID, configVersion: version.configVersion },
  }, 1060);
  data[1060] = challenge;
  if (challenge && challenge.report) {
    const battleId = challenge.report.battleId;
    meta.realBattleId = battleId;
    // 真实战报用扁平结构落盘（checksum 计算源），与 lab/fixtures/battle 同构
    const flat = { ...challenge.report };
    delete flat.events;
    const reportRaw = await recordRest('1071-battle-report', 'GET', '/api/battle/report', {
      ...T, query: { battleId },
    }, 1071);
    const events = reportRaw && reportRaw.report && reportRaw.report.events;
    flat.events = events || challenge.report.events || [];
    fs.writeFileSync(path.join(OUT, 'battle', `${battleId}.json`), JSON.stringify(flat, null, 2));
    data[1071] = reportRaw;
    console.log(`[录制] 真实战报 ${battleId}，事件 ${flat.events.length} 条`);
  }
  data[1072] = await recordRest('1072-battle-recent', 'GET', '/api/battle/reports', { ...T, query: { limit: 10 } }, 1072);
  data[1061] = await recordRest('1061-battle-sweep', 'POST', '/api/battle/sweep', {
    ...T, body: { rid: rid('sweep'), stageId: STAGE_ID, times: 1 },
  }, 1061);

  // 5) 副作用接口（各一次）
  data[1021] = await recordRest('1021-task-claim', 'POST', '/api/task/main/claim', {
    ...T, body: { rid: rid('task') },
  }, 1021);
  data[1031] = await recordRest('1031-gacha-draw', 'POST', '/api/gacha/draw', {
    ...T, body: { rid: rid('draw'), poolId: 1, count: 1 },
  }, 1031);
  data[1041] = await recordRest('1041-idle-claim', 'POST', '/api/idle/claim', {
    ...T, body: { rid: rid('idle') },
  }, 1041);
  data[1042] = await recordRest('1042-idle-quick', 'POST', '/api/idle/quick', {
    ...T, body: { rid: rid('quick') },
  }, 1042);
  const firstCard = (data[1050] && data[1050].cards && data[1050].cards[0] || {}).cardUid;
  if (firstCard) {
    data[1051] = await recordRest('1051-card-upgrade', 'POST', '/api/card/upgrade', {
      ...T, body: { rid: rid('upgrade'), cardUid: firstCard },
    }, 1051);
  }
  const firstGuide = (data[1090] && data[1090].features && data[1090].features[0] || {}).guideId;
  if (firstGuide) {
    data[1091] = await recordRest('1091-guide-step', 'POST', '/api/guide/step', {
      ...T, body: { guideId: firstGuide },
    }, 1091);
  }
  data[1102] = await recordRest('1102-asset-log', 'POST', '/api/asset/log', {
    ...T, query: { itemKey: 'silver', limit: 20 },
  }, 1102);
  await recordRest('1003-ping', 'POST', '/api/ping', {
    body: { rid: rid('ping'), configVersion: version.configVersion, clientVersion: version.clientVersion },
  }, 1003);

  // 6) WS 通道：一次性 ticket -> protobuf Frame
  try {
    const t = unwrap(await request('POST', '/api/ws/ticket', T));
    if (!t.data || !t.data.ticket) throw new Error('ticket 缺失: ' + JSON.stringify(t));
    const ticket = t.data.ticket;
    const protocols = ['sanguo-v1', `ticket.${ticket}`];
    const ws = await wsClient.connect(`ws://${BASE.replace(/^https?:\/\//, '')}/ws`, protocols);
    const wsCmds = CMD_TABLE.channels.ws;
    let n = 0;
    for (const cmd of wsCmds) {
      if (cmd === 1003) continue; // ping 已走 REST
      const reqBody = {
        1010: {}, 1013: {}, 1020: {}, 1030: {}, 1040: {}, 1050: {},
        1070: {}, 1081: {}, 1090: {}, 1105: {}, 1104: {}, 1101: {},
        1060: { rid: rid('ws-challenge'), stageId: STAGE_ID, configVersion: version.configVersion },
        1071: { battleId: meta.realBattleId || '' }, 1072: { limit: 10 },
        1031: { rid: rid('ws-draw'), poolId: 1, count: 1 },
        1041: { rid: rid('ws-idle') }, 1042: { rid: rid('ws-quick') },
        1021: { rid: rid('ws-task') }, 1051: { rid: rid('ws-upgrade'), cardUid: firstCard || 0 },
        1061: { rid: rid('ws-sweep'), stageId: STAGE_ID, times: 1 },
        1080: { rid: rid('ws-form'), type: 'MAIN', slots },
        1091: { guideId: firstGuide || 0 },
        1102: { itemKey: 'silver', limit: 20 }, 1103: { rid: rid('ws-init') },
        1100: { token, events: [] },
      }[cmd] || {};
      try {
        const frame = await wsClient.request(ws, cmd, reqBody, 1000 + (++n), rid(`ws-${cmd}`));
        let body = {};
        if (frame.code === 0) {
          try { body = proto.decodeBody(cmd, frame.body); } catch (e) { body = { decodeError: String(e.message) }; }
        } else {
          body = { errorText: new TextDecoder().decode(frame.body || new Uint8Array()) };
        }
        const entry = {
          cmd, name: CMD_TABLE.commands.find((c) => c.cmd === cmd).name,
          code: frame.code, traceId: frame.traceId, rid: frame.rid, body,
        };
        fs.writeFileSync(path.join(OUT, 'ws', `${cmd}.json`), JSON.stringify(entry, null, 2));
        meta.commands.push({ cmd, name: entry.name, channel: 'WS', code: frame.code, ok: frame.code === 0 });
        if (frame.code !== 0) meta.errors.push({ cmd, name: entry.name, code: frame.code, channel: 'WS' });
        if (frame.code === 0 && body !== undefined) data[cmd] = body;
      } catch (e) {
        meta.errors.push({ cmd, channel: 'WS', error: String(e.message) });
      }
    }
    ws.close();
    console.log(`[录制] WS 完成，${wsCmds.length} 个 cmd`);
  } catch (e) {
    meta.errors.push({ channel: 'WS', error: String(e.message) });
    console.warn('[录制] WS 失败：' + e.message);
  }

  // 7) 汇总基线（只取 data，去掉动态 traceId/token）
  const clean = (obj) => {
    if (!obj || typeof obj !== 'object') return obj;
    const c = JSON.parse(JSON.stringify(obj));
    delete c.traceId; delete c.token; delete c.rid;
    return c;
  };
  const baseline = {
    source: 'REAL_SERVER_RECORDING',
    recordedAt: meta.recordedAt,
    base: BASE,
    configVersion: version && version.configVersion,
    clientVersion: version && version.clientVersion,
    sqlVersion: version && version.sqlVersion,
    realBattleId: meta.realBattleId,
    note: '真实服务端录制基线。动态字段（traceId/token/rid）已剔除；副作用接口为单次真实执行结果。',
    commands: {},
  };
  for (const [cmd, val] of Object.entries(data)) {
    if (val === null || val === undefined) continue;
    // 失败响应（业务门槛/参数错误）不是合法 proto 响应体，不进基线；
    // 原始错误已存 rest/*.json 与 ws/*.json，并在 record-meta.json 汇总。
    if (val && typeof val === 'object' && (val.errorText || val.decodeError)) continue;
    baseline.commands[cmd] = clean(val);
  }
  fs.writeFileSync(path.join(OUT, 'contract-fixtures.json'), JSON.stringify(baseline, null, 2));

  // 8) 词条对齐：真实响应里的 term id 是否都能在 term.json 找到
  const termRows = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/term.json'), 'utf8')).rows;
  const termMap = new Map(termRows.map((r) => [r.id, r.zh]));
  const used = new Set();
  const walk = (v) => {
    if (!v || typeof v !== 'object') return;
    if (Array.isArray(v)) { v.forEach(walk); return; }
    for (const [k, val] of Object.entries(v)) {
      if (/^(nameTerm|descTerm|term|nameText)$/.test(k) && typeof val === 'number') used.add(val);
      walk(val);
    }
  };
  walk(data);
  const alignment = {
    recordedAt: meta.recordedAt,
    totalTerms: termRows.length,
    usedInResponses: [...used].sort((a, b) => a - b),
    resolved: Object.fromEntries([...used].sort((a, b) => a - b).map((id) => [id, termMap.get(id) || null])),
    missing: [...used].filter((id) => !termMap.has(id)),
    conclusion: [...used].every((id) => termMap.has(id))
      ? '所有响应引用的词条 id 均能在 term.json 解析到中文，无 [词条N] 占位'
      : '存在未解析词条 id，见 missing',
  };
  fs.writeFileSync(path.join(OUT, 'term-alignment.json'), JSON.stringify(alignment, null, 2));

  fs.writeFileSync(path.join(OUT, 'record-meta.json'), JSON.stringify(meta, null, 2));

  const ok = meta.commands.filter((c) => c.ok).length;
  console.log(`[录制] 完成：${ok}/${meta.commands.length} 接口成功，${meta.errors.length} 个错误`);
  console.log(`[录制] 词条：${alignment.usedInResponses.length} 个 id，missing=${alignment.missing.length}`);
  console.log(`[录制] 输出目录 ${OUT}`);
  if (!token || meta.commands.filter((c) => !c.ok).length > meta.commands.length / 2) process.exit(1);
}

main().catch((e) => { console.error('[录制] FAIL', e); process.exit(1); });
