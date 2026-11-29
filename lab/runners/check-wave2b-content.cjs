#!/usr/bin/env node
/**
 * 波 2b 内容缺口门禁（纯 lab，不依赖 serve 业务实现）。
 *
 * 覆盖：经验来源 / 等级经验曲线 / enemyPower 口径 / Boss 伤害分档 /
 * 装备道具草案 / 擂台档位词条。用法：node lab/runners/check-wave2b-content.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', f), 'utf8'));
const dungeon = load('dungeon.json');
const boss = load('world-boss.json');
const arena = load('arena.json');
const constRows = load('const.json').rows;
const termIds = new Set(load('term.json').rows.map((r) => r.id));
const dropRows = load('drop.json').rows;
const items = load('item-proposal.json');
const equipDrops = load('equip-drop-proposal.json');
const equipRollout = load('equip-rollout.json');
const CURRENCY_KEYS = ['coin', 'silver', 'stamina', 'diamond'];

const cases = [];
const check = (name, ok, detail) => cases.push({ name, ok: !!ok, detail });

// 服务端 lineups.power(enemySide(monsters)) 于 2026-11-29 实测值；
// 复算：lab/tools/PowerProbe.java（报告 §5 给命令）。改敌人/等级/权重必须同步重算。
const EXPECTED_POWER = {
  101: 186296, 102: 627886, 103: 1283076,
  201: 204464, 202: 1017597, 203: 1334652,
  301: 1533773, 302: 2021411, 303: 2080543,
};
const EXPECTED_EXP = {
  101: 300, 102: 1200, 103: 3600,
  201: 60, 202: 240, 203: 720,
  301: 80, 302: 320, 303: 960,
};

// --- 经验来源：服务端 DungeonDef.Row.exp 已在 main 支持，配了就发、不会再 WARN
for (const r of dungeon.rows) {
  check(`dungeon ${r.id} 配 exp`, Number.isInteger(r.exp) && r.exp > 0, `exp=${r.exp}`);
  check(`dungeon ${r.id} exp 与定稿一致`, r.exp === EXPECTED_EXP[r.id],
    `表值=${r.exp} 期望=${EXPECTED_EXP[r.id]}`);
  check(`dungeon ${r.id} enemyPower 现算口径`, r.enemyPower === EXPECTED_POWER[r.id],
    `表值=${r.enemyPower} 现算=${EXPECTED_POWER[r.id]}`);
}
for (const type of ['EXP', 'COIN', 'EQUIP']) {
  const rows = dungeon.rows.filter((r) => r.type === type).sort((a, b) => a.id - b.id);
  check(`${type} exp 逐档递增`, rows.every((r, i) => i === 0 || r.exp > rows[i - 1].exp),
    rows.map((r) => r.exp).join(','));
  check(`${type} enemyPower 逐档递增`, rows.every((r, i) => i === 0 || r.enemyPower > rows[i - 1].enemyPower),
    rows.map((r) => r.enemyPower).join(','));
}

// --- 等级经验曲线：const 四项 + 单调性与关键锚点
const kv = new Map(constRows.map((r) => [r.key, Number(r.value)]));
for (const k of ['player.max_level', 'player.exp_base', 'player.exp_step', 'player.exp_quad_pct']) {
  check(`const 存在 ${k}`, Number.isFinite(kv.get(k)) && kv.get(k) > 0, `value=${kv.get(k)}`);
}
const expToNext = (lv) => kv.get('player.exp_base') + kv.get('player.exp_step') * (lv - 1)
  + Math.floor(kv.get('player.exp_quad_pct') * (lv - 1) ** 2 / 10000);
check('经验曲线 1→2 = 200', expToNext(1) === 200, `expToNext(1)=${expToNext(1)}`);
check('经验曲线 40→41 = 1415', expToNext(40) === 1415, `expToNext(40)=${expToNext(40)}`);
check('经验曲线等级上限 100', kv.get('player.max_level') === 100, `max=${kv.get('player.max_level')}`);
let cumulative = 0;
for (let lv = 1; lv < 40; lv++) cumulative += expToNext(lv);
check('到 40 级累计 30582', cumulative === 30582, `cum=${cumulative}`);
check('经验曲线严格递增', Array.from({ length: 99 }, (_, i) => expToNext(i + 1))
  .every((v, i, a) => i === 0 || v > a[i - 1]), '1..99');

// --- Boss 伤害分档：与 rankDropIds 一一对应，万分比递减
for (const b of boss.rows) {
  const t = b.damageTierThresholds;
  check(`Boss ${b.id} 分档数对齐 rankDropIds`, Array.isArray(t) && t.length === b.rankDropIds.length,
    `tiers=${t && t.length} drops=${b.rankDropIds.length}`);
  check(`Boss ${b.id} 分档万分比合法`, Array.isArray(t) && t.every((v) => v > 0 && v <= 10000),
    JSON.stringify(t));
  check(`Boss ${b.id} 分档严格递减`, Array.isArray(t) && t.every((v, i) => i === 0 || v < t[i - 1]),
    JSON.stringify(t));
}

// --- 装备道具：草案自身永远校验；正式 drop.json 的判据随 equip-rollout.status 切换
// PENDING_SERVER_REGISTRY：正式表只认货币（服务端还没放开 key，写进去会挂导表）
// ENABLE_EQUIP_DROPS     ：正式表 9213~9218 必须逐行等于草案（服务端已放开注册）
const keys = items.rows.map((r) => r.key);
const keySet = new Set(keys);
const draftIds = equipDrops.rows.map((r) => r.id);
const formalById = new Map(dropRows.map((r) => [r.id, r]));
check('道具 key 唯一', new Set(keys).size === keys.length, `rows=${keys.length}`);
check('道具 nameTerm 可解析', items.rows.every((r) => termIds.has(r.nameTerm)),
  items.rows.map((r) => r.nameTerm).join(','));
check('草案 drop 引用已注册道具', equipDrops.rows.every((r) => r.items
  .filter((it) => !CURRENCY_KEYS.includes(it.key))
  .every((it) => keySet.has(it.key))), '未注册 key 会被拦下');
check('草案 drop id 与装备副本引用一致', (() => {
  const equipRefs = dungeon.rows.filter((r) => r.type === 'EQUIP')
    .flatMap((r) => [r.dropId, r.firstDropId]).sort((a, b) => a - b);
  return JSON.stringify(equipRefs) === JSON.stringify([...draftIds].sort((a, b) => a - b));
})(), `草案=${draftIds}`);

const equipEnabled = equipRollout.status === 'ENABLE_EQUIP_DROPS';
check('装备启用状态合法', ['PENDING_SERVER_REGISTRY', 'ENABLE_EQUIP_DROPS'].includes(equipRollout.status),
  `status=${equipRollout.status}`);
if (!equipEnabled) {
  check('正式 drop.json 未启用品道具键（PENDING）', dropRows.every((d) => d.items
    .every((it) => CURRENCY_KEYS.includes(it.key))),
    '启用前 ConfigValidator 只认货币');
} else {
  check('正式 drop 9213~9218 逐行等于草案（ENABLED）', equipDrops.rows.every((r) =>
    JSON.stringify(formalById.get(r.id)) === JSON.stringify(r)),
  '切换前必须经 config-excel/drop.xlsx → ExportMain 写回');
  check('启用后非装备行仍只含货币', dropRows.filter((d) => !draftIds.includes(d.id))
    .every((d) => d.items.every((it) => CURRENCY_KEYS.includes(it.key))), '防止误放开其他行');
}

// --- 擂台配套：机器人分档覆盖 0..botCount-1，赛季档位与 drop 对齐
const a = arena.rows[0];
check('机器人档位覆盖全部 botTier', (() => {
  const covered = new Set();
  for (const b of a.botTierBands || []) {
    for (let t = b.minTier; t <= b.maxTier; t++) covered.add(t);
  }
  return Array.from({ length: a.botCount }, (_, i) => covered.has(i)).every(Boolean);
})(), `botCount=${a.botCount}`);
check('机器人档位词条可解析', (a.botTierBands || []).every((b) => termIds.has(b.nameTerm)),
  (a.botTierBands || []).map((b) => b.nameTerm).join(','));
check('赛季奖励档位 drop 对齐', (a.seasonRewardTiers || []).length === a.seasonRewardDropIds.length
  && (a.seasonRewardTiers || []).every((t, i) => t.dropId === a.seasonRewardDropIds[i]),
  JSON.stringify(a.seasonRewardTiers));
check('赛季奖励档位词条可解析', (a.seasonRewardTiers || []).every((t) => termIds.has(t.nameTerm)),
  (a.seasonRewardTiers || []).map((t) => t.nameTerm).join(','));

const ok = cases.every((c) => c.ok);
const result = {
  checkedAt: new Date().toISOString(),
  kind: 'wave2b-content-gaps',
  ok,
  cases,
  reproduce: 'node lab/runners/check-wave2b-content.cjs',
};
const file = saveReport('check-wave2b-content', result);
for (const c of cases) console.log(`[波2b] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
console.log(`[波2b] 报告 ${file}`);
if (!ok) process.exit(1);
