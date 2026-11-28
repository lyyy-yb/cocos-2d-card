#!/usr/bin/env node
/* Fake Gateway 路由：cmd -> fixture；场景注入；REST/WS 形状适配（只做契约换算，不算数值）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const proto = require('./proto.cjs');

const ROOT = path.resolve(__dirname, '../../..');
const LAB = path.join(ROOT, 'lab');
const cmdTable = JSON.parse(fs.readFileSync(path.join(LAB, 'contracts/cmd-table.json'), 'utf8'));
const errorCodes = JSON.parse(fs.readFileSync(path.join(LAB, 'contracts/error-codes.json'), 'utf8')).codes;
const pushTable = JSON.parse(fs.readFileSync(path.join(LAB, 'contracts/push-table.json'), 'utf8')).pushes;
const scenarios = JSON.parse(fs.readFileSync(path.join(LAB, 'fake-gateway/scenarios/scenarios.json'), 'utf8'));
const fixtures = JSON.parse(fs.readFileSync(path.join(LAB, 'fixtures/contract-fixtures.json'), 'utf8'));

function loadBattle(name) {
  return JSON.parse(fs.readFileSync(path.join(LAB, 'fixtures/battle', name), 'utf8'));
}

function restPathMap() {
  const map = new Map();
  for (const c of cmdTable.commands) {
    const [method, url] = c.restPath.split(' ');
    map.set(`${method} ${url}`, c.cmd);
  }
  return map;
}

function traceId() {
  return `lab-${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 8)}`;
}

function envelope(code, data, tid = traceId()) {
  return { code, msg: code === 0 ? '' : `lab error ${code}`, data: data || {}, traceId: tid };
}

function battleReportProto() {
  const f = loadBattle('win-v1.json');
  return {
    battleId: f.battleId,
    seed: f.seed,
    configVersion: f.configVersion,
    result: f.result,
    rounds: f.rounds,
    elapsedTicks: f.durationMs,
    units: f.units,
    events: proto.toProtoEvents(f.events),
    checksum: f.checksum,
  };
}

function replayResponse() {
  return { report: battleReportProto(), found: true };
}

function recentResponse() {
  const f = loadBattle('win-v1.json');
  return {
    items: [{
      battleId: f.battleId, stageId: 3, battleMode: 1, result: f.result,
      createdAt: 1764270000000, checksum: f.checksum, seed: f.seed,
      configVersion: f.configVersion, rounds: f.rounds, elapsedTicks: f.durationMs,
    }],
  };
}

function challengeResponse() {
  const f = loadBattle('win-v1.json');
  return {
    stageId: 3,
    result: f.result,
    firstClear: true,
    rewards: [{ itemKey: 'silver', amount: 3000 }],
    balances: [{ key: 'silver', value: 8000 }],
    playerPower: 740000,
    enemyPower: 610000,
    hints: [],
    report: {
      battleId: f.battleId,
      seed: f.seed,
      configVersion: f.configVersion,
      result: f.result,
      rounds: f.rounds,
      elapsedTicks: f.durationMs,
      units: f.units,
      events: proto.toProtoEvents(f.events),
      checksum: f.checksum,
    },
  };
}

/** 按 cmd 取 proto 形状的响应对象。 */
function responseFor(cmd) {
  if (cmd === 1060) return challengeResponse();
  if (cmd === 1071) return replayResponse();
  if (cmd === 1072) return recentResponse();
  const base = fixtures.commands[String(cmd)];
  if (!base) throw new Error(`fixture 缺失: cmd=${cmd}`);
  return JSON.parse(JSON.stringify(base));
}

/** 把 proto 形状换算成 REST 旧形状，供 parity runner 对比；不是业务规则。 */
function toRestShape(cmd, data) {
  const d = data || {};
  switch (cmd) {
    case 1010: return d.servers || [];
    case 1020: return {
      allDone: d.allDone,
      taskId: d.allDone || d.taskId === -1 ? null : d.taskId,
      order: d.order, total: d.total, descTerm: d.descTerm, cond: d.cond,
      target: d.target, progress: d.progress, goal: d.goal, completed: d.completed,
      rewards: (d.rewards || []).map((r) => ({ key: r.itemKey, count: r.amount })),
    };
    case 1021: return {
      taskId: d.taskId,
      rewards: (d.rewards || []).map((r) => ({ key: r.itemKey, count: r.amount })),
      balances: Object.fromEntries((d.balances || []).map((b) => [b.key, b.value])),
      next: toRestShape(1020, d.next),
    };
    case 1030: return d.pools || [];
    case 1031: return {
      poolId: d.poolId,
      results: (d.results || []).map((r) => ({ ...r, guarantee: r.guarantee || null })),
      balances: Object.fromEntries((d.balances || []).map((b) => [b.key, b.value])),
      pityCounter: d.pityCounter, pityRemaining: d.pityRemaining,
    };
    case 1040: return { ...d, rateStageId: d.rateStageId === -1 ? null : d.rateStageId };
    case 1041:
    case 1042: return {
      free: d.free, seconds: d.seconds,
      rewards: (d.rewards || []).map((r) => ({ key: r.itemKey, count: r.amount })),
      balances: Object.fromEntries((d.balances || []).map((b) => [b.key, b.value])),
    };
    case 1050:
    case 1104: return (d.cards || []).map((c) => ({
      card_uid: c.cardUid, role_id: c.roleId, level: c.level, star: c.star,
      chosen_camp: c.chosenCamp || null,
      ...(cmd === 1050 ? { upgradeCost: c.upgradeCost } : {}),
    }));
    case 1051: return { ...d, nextCost: d.nextCost === -1 ? null : d.nextCost };
    case 1060: return {
      stageId: d.stageId, result: d.result, firstClear: d.firstClear,
      rewards: (d.rewards || []).map((r) => ({ key: r.itemKey, count: r.amount })),
      balances: Object.fromEntries((d.balances || []).map((b) => [b.key, b.value])),
      playerPower: d.playerPower, enemyPower: d.enemyPower, hints: d.hints || [],
      report: {
        battleId: d.report.battleId, seed: d.report.seed, configVersion: d.report.configVersion,
        result: d.report.result, rounds: d.report.rounds, durationMs: d.report.elapsedTicks,
        units: d.report.units,
        events: (d.report.events || []).map((row) => {
          const e = { t: Number(row.t), type: row.type };
          for (const f of row.fields || []) {
            e[f.key] = f.kind === 1 ? Number(f.num) : f.kind === 3 ? f.value === 'true'
              : f.kind === 4 ? f.nums.map(Number) : f.value;
          }
          return e;
        }),
        checksum: d.report.checksum,
      },
    };
    case 1071: return {
      report: {
        battleId: d.report.battleId, seed: d.report.seed, configVersion: d.report.configVersion,
        result: d.report.result, rounds: d.report.rounds, durationMs: d.report.elapsedTicks,
        units: d.report.units,
        events: (d.report.events || []).map((row) => {
          const e = { t: Number(row.t), type: row.type };
          for (const f of row.fields || []) {
            e[f.key] = f.kind === 1 ? Number(f.num) : f.kind === 3 ? f.value === 'true'
              : f.kind === 4 ? f.nums.map(Number) : f.value;
          }
          return e;
        }),
        checksum: d.report.checksum,
      },
    };
    case 1072: return {
      items: (d.items || []).map((r) => ({
        battleId: r.battleId, stageId: r.stageId, battleMode: r.battleMode,
        result: r.result, createdAt: Number(r.createdAt), checksum: r.checksum,
        seed: r.seed, configVersion: r.configVersion, rounds: r.rounds,
        elapsedTicks: Number(r.elapsedTicks),
      })),
    };
    case 1061: return {
      stageId: d.stageId, times: d.times,
      rewards: (d.rewards || []).map((r) => ({ key: r.itemKey, count: r.amount })),
      balances: Object.fromEntries((d.balances || []).map((b) => [b.key, b.value])),
    };
    case 1080:
    case 1081: return {
      type: d.type,
      slots: (d.slots || []).map((s) => (s === '' ? null : s === 'LORD' ? 'LORD' : Number(s))),
      ...(d.power === undefined ? {} : { power: d.power }),
    };
    case 1090:
    case 1091: return { features: d.features || [], pending: (d.pending || [])[0]?.guideId ?? null };
    case 1101: return {
      wallet: d.wallet,
      items: (d.items || []).map((i) => ({ item_key: i.itemKey, count: i.count })),
    };
    case 1102: return (d.rows || []).map((r) => ({
      item_key: r.itemKey, delta: r.delta, balance_before: r.balanceBefore,
      balance: r.balance, reason: r.reason, rid: r.rid || null,
      created_at: new Date(r.createdAt).toISOString().slice(0, 19),
    }));
    case 1105: return {
      ...d, linked_profession: d.linkedProfession || null,
      linkedLevel: d.linkedLevel === -1 ? null : d.linkedLevel,
    };
    default: return d;
  }
}

function scenarioConfig(name) {
  return scenarios[name] || scenarios.default;
}

function pushBytes(cmd, scenario) {
  const info = pushTable.find((p) => p.cmd === cmd);
  const data = Object.assign({}, fixtures.pushes[String(cmd)] || { reason: '' });
  if (cmd === 10001) data.reason = scenarioConfig('kick').description;
  if (cmd === 10002) data.reason = scenarioConfig('token-expired').description;
  const msg = proto.root.net[info.message.split('.')[1]];
  return new Uint8Array(msg.encode(msg.fromObject(data)).finish());
}

/** 处理一帧请求；返回要发回的 Frame、推送、断开标记。 */
async function handleFrame(frame, ctx) {
  const scenarioName = ctx.scenario || 'default';
  const sc = scenarioConfig(scenarioName);
  const tid = traceId();
  const cmd = frame.cmd;
  if (sc.disconnect) return { close: true, tid };
  if (sc.drop) return { tid };

  let code = sc.code || 0;
  if (sc.onlyRestOnly && !cmdTable.channels.restOnly.includes(cmd)) code = 0;
  if (cmd === 1003) code = 0; // 心跳永远回，避免客户端看门狗误断
  if (scenarioName === 'version-mismatch' && cmd !== 1001) code = 0;

  if (sc.delayMs) await new Promise((r) => setTimeout(r, sc.delayMs));

  if (code !== 0) {
    const pushes = [];
    if (sc.push) pushes.push({ cmd: sc.push, body: pushBytes(sc.push, sc) });
    return {
      responseFrame: {
        seq: frame.seq, cmd, code, traceId: tid, rid: frame.rid || '',
        body: proto.errorText(code, `${scenarioName}: code=${code}`),
      },
      pushes,
      tid,
    };
  }

  let data = responseFor(cmd);
  if (scenarioName === 'version-mismatch' && cmd === 1001 && sc.override) {
    data = { ...data, ...sc.override };
  }
  const body = proto.encodeResponseBody(cmd, data);
  const pushes = [];
  if (sc.pushBalance && [1060, 1061, 1031].includes(cmd)) {
    pushes.push({ cmd: 10010, body: pushBytes(10010, sc) });
  }
  return {
    responseFrame: { seq: frame.seq, cmd, code: 0, traceId: tid, rid: frame.rid || '', body },
    pushes,
    data,
    tid,
  };
}

module.exports = {
  scenarios,
  envelope,
  traceId,
  restPathMap,
  responseFor,
  toRestShape,
  handleFrame,
  pushBytes,
  errorCodes,
};
