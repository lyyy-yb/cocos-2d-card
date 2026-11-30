#!/usr/bin/env node
/**
 * 波 3b 主线 5~10 章门禁（纯 lab）。
 *
 * 覆盖：章节/关卡连号、词条与 drop 引用、体力与等级梯度、
 * 墙位=配置显式声明（wall:true，203/403/703/1003，用户拍板）且按「考阵容」配怪，
 * 703 Boss 关 +9 级尖峰，等级曲线锚点。
 *
 * 用法：node lab/runners/check-wave3b-mainline.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', f), 'utf8'));
const chapter = load('chapter.json');
const stage = load('stage.json');
const term = load('term.json');
const drop = load('drop.json');
const constRows = load('const.json').rows;
// 波 4 数值定稿：card.max_level 由 100 提到 106，1003 尖峰同步 106 级。
// 门禁读权威 const.json，别再写死 100——否则每次定稿都要改多处、漏一处就假红。
const cardMax = Number(constRows.find((r) => r.key === 'card.max_level')?.value);
const termById = new Map(term.rows.map((r) => [r.id, r]));
const dropById = new Map(drop.rows.map((r) => [r.id, r]));
const CURRENCY = new Set(['coin', 'silver', 'stamina', 'diamond']);

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });

function resolveTerm(id, type, where) {
  const t = termById.get(id);
  check(`${where} termId=${id} 可解析`, !!t, t ? t.zh.slice(0, 24) : '不存在');
  if (t) check(`${where} termId=${id} 类型=${type}`, t.type === type, `实际 ${t.type}`);
}
function resolveDrop(id, where) {
  const d = dropById.get(id);
  check(`${where} dropId=${id} 存在且非空`, !!d && d.items.length > 0,
    d ? JSON.stringify(d.items) : '不存在');
  if (d) check(`${where} dropId=${id} 仅货币`, d.items.every((i) => CURRENCY.has(i.key) && i.count > 0),
    JSON.stringify(d.items));
}

// --- 章节 --------------------------------------------------------------
// 行数读 version.json 登记值：波 3b 是 10 章/30 关，波 6 扩到 15 章/45 关。
const ver = load('version.json').tables;
check('chapter 行数与 version.json 一致', chapter.rows.length === ver.chapter.rows,
  `rows=${chapter.rows.length} / 登记 ${ver.chapter.rows}`);
check('chapter id 1..10 连号', chapter.rows.every((r, i) => r.id === i + 1 && r.order === i + 1),
  chapter.rows.map((r) => r.id).join(','));
for (const r of chapter.rows.filter((r) => r.id >= 5)) resolveTerm(r.nameTerm, 'CHAPTER_NAME', `章节 ${r.id}`);

// --- 关卡 --------------------------------------------------------------
check('stage 行数与 version.json 一致', stage.rows.length === ver.stage.rows,
  `rows=${stage.rows.length} / 登记 ${ver.stage.rows}`);
check('stage 无 modeId 字段', stage.rows.every((r) => !Object.prototype.hasOwnProperty.call(r, 'modeId')),
  '主线走 PVE=1');
const newStages = stage.rows.filter((r) => r.id >= 501);
check('新增关卡数 = 总关数 - 前 4 章 12 关', newStages.length === stage.rows.length - 12,
  `rows=${newStages.length} / 总数 ${stage.rows.length}`);
check('新增关卡 id 连号且章内 3 关',
  [5,6,7,8,9,10].every((ch) => [1,2,3].every((o) => newStages.some((r) => r.id === ch * 100 + o && r.chapterId === ch && r.order === o))),
  newStages.map((r) => r.id).join(','));

for (const r of newStages) {
  const at = `stage ${r.id}`;
  resolveTerm(r.nameTerm, 'STAGE_NAME', at);
  if (r.plotBefore) resolveTerm(r.plotBefore, 'PLOT', `${at} plotBefore`);
  if (r.plotAfter) resolveTerm(r.plotAfter, 'PLOT', `${at} plotAfter`);
  resolveDrop(r.firstDropId, `${at} first`);
  resolveDrop(r.dropId, `${at} repeat`);
  resolveDrop(r.idleDropId, `${at} idle`);
  // 体力区间随章节推进上调（波 6 的 11~15 章到 23~24），这里守的是「在合理区间内」而不是固定值
  check(`${at} 体力 6~26`, r.stamina >= 6 && r.stamina <= 26, `stamina=${r.stamina}`);
  check(`${at} 回合上限=30`, r.maxRounds === 30, `maxRounds=${r.maxRounds}`);
  const slots = r.monsters.map((m) => m.slot);
  check(`${at} 怪物 slot 合法且唯一`,
    slots.length > 0 && slots.every((s) => Number.isInteger(s) && s >= 0 && s <= 8)
      && new Set(slots).size === slots.length, JSON.stringify(slots));
  check(`${at} 怪物等级 1..${cardMax}`, r.monsters.every((m) => m.level >= 1 && m.level <= cardMax),
    JSON.stringify(r.monsters.map((m) => m.level)));
  const roles = load('role.json').rows;
  const roleIds = new Set(roles.map((x) => x.id));
  check(`${at} 怪物 roleId 存在`, r.monsters.every((m) => roleIds.has(m.roleId)),
    JSON.stringify(r.monsters.map((m) => m.roleId)));
}

// 章内等级递增 + 换章喘口气
for (let ch = 5; ch <= 15; ch++) {
  const rows = [1,2,3].map((o) => newStages.find((r) => r.id === ch * 100 + o));
  const lv = rows.map((r) => Math.max(...r.monsters.map((m) => m.level)));
  // 不降：106 封顶后 ch15 的 1502/1503 同值（靠阵容与技能提难度，不再提等级）
  check(`第 ${ch} 章关内等级不降`, lv[0] <= lv[1] && lv[1] <= lv[2], lv.join(','));
}
// 首关等级不降即可：波 3b 的 ch5~10 是每章 +10，波 6 的 ch11~15 受 106 上限约束只能 +1~+4。
for (let ch = 6; ch <= 15; ch++) {
  const prev = newStages.find((r) => r.id === (ch - 1) * 100 + 1);
  const cur = newStages.find((r) => r.id === ch * 100 + 1);
  const pl = Math.max(...prev.monsters.map((m) => m.level));
  const cl = Math.max(...cur.monsters.map((m) => m.level));
  check(`第 ${ch} 章首关等级不低于上章首关`, cl >= pl, `${cl} - ${pl}`);
}
const wallIds = stage.rows.filter((r) => r.wall === true).map((r) => r.id);
// 墙位清单显式维护：加墙必须同步改这里 + check-walls.cjs + 服务端 wall-index 枚举。
// 波 3c 定 203/403/703/1003；波 6 追加 1203/1503（ch12、ch15 的末关）。
const EXPECTED_WALLS = [203, 403, 703, 1003, 1203, 1503];
check('墙号与显式清单一致（203/403/703/1003/1203/1503）',
  JSON.stringify(wallIds) === JSON.stringify(EXPECTED_WALLS), wallIds.join(','));
check('wall 字段逐行显式声明（非墙行必须为 false）',
  stage.rows.every((r) => r.wall === EXPECTED_WALLS.includes(r.id)),
  '显式声明是完全覆盖，漏标会静默退出验收基线');

const wallLevels = wallIds.map((id) => {
  const r = stage.rows.find((x) => x.id === id);
  return Math.max(...r.monsters.map((m) => m.level));
});
// 不降而不是严格递增：card.max_level=106 封顶后，ch12/ch15 两道墙同取 106。
check(`墙等级逐道不降且不越过 card.max_level=${cardMax}`,
  wallLevels.every((v, i) => i === 0 || v >= wallLevels[i - 1])
  && wallLevels.every((v) => v <= cardMax), wallLevels.join(','));

const wallNeed = {
  703: [80009, 80010, 80008],
  1003: [80009, 80008, 80010],
};
for (const [sid, need] of Object.entries(wallNeed)) {
  const r = stage.rows.find((x) => x.id === Number(sid));
  const got = new Set(r.monsters.map((m) => m.roleId));
  check(`墙 ${sid} 考阵容怪物齐备`, need.every((id) => got.has(id)),
    `需要 ${need.join('/')} 实际 ${[...got].join('/')}`);
  check(`墙 ${sid} 怪物数≥5`, r.monsters.length >= 5, `monsters=${r.monsters.length}`);
}
const s703 = stage.rows.find((r) => r.id === 703);
const s702 = stage.rows.find((r) => r.id === 702);
const lv702 = Math.max(...s702.monsters.map((m) => m.level));
const lv703 = Math.max(...s703.monsters.map((m) => m.level));
check('703 恢复 Boss 关并做 +9 级尖峰（403 口径：章末比前一关 +9）',
  s703.monsters.length >= 5 && lv703 - lv702 === 9,
  `702=${lv702} → 703=${lv703}，monsters=${s703.monsters.length}`);
const s1003 = stage.rows.find((r) => r.id === 1003);
const s1002 = stage.rows.find((r) => r.id === 1002);
const lv1002 = Math.max(...s1002.monsters.map((m) => m.level));
const lv1003 = Math.max(...s1003.monsters.map((m) => m.level));
check(`1003 尖峰 Boss 关（等级受 card.max_level=${cardMax} 封顶，强度由阵容承担）`,
  s1003.monsters.length >= 5 && lv1003 === cardMax && lv1003 > lv1002,
  `1002=${lv1002} → 1003=${lv1003}，monsters=${s1003.monsters.length}`);
check('603/803 保持普通章末（非墙）',
  stage.rows.filter((r) => r.id === 603 || r.id === 803).every((r) => r.wall === false),
  '603/803');

// --- 经验曲线锚点 -------------------------------------------------------
const kv = new Map(constRows.map((r) => [r.key, Number(r.value)]));
const expToNext = (lv) => kv.get('player.exp_base') + kv.get('player.exp_step') * (lv - 1)
  + Math.floor(kv.get('player.exp_quad_pct') * (lv - 1) ** 2 / 10000);
const cum = (lv) => { let s = 0; for (let i = 1; i < lv; i++) s += expToNext(i); return s; };
check('60 级累计经验 65106', cum(60) === 65106, `cum=${cum(60)}`);
check('83 级累计经验 121406', cum(83) === 121406, `cum=${cum(83)}`);
check('等级上限 100', kv.get('player.max_level') === 100, `max=${kv.get('player.max_level')}`);
check('墙等级锚点 60/83/100 均≤上限', [60,83,100].every((lv) => lv <= kv.get('player.max_level')),
  '60/83/100');

const ok = checks.every((c) => c.ok);
const result = {
  checkedAt: new Date().toISOString(),
  kind: 'wave3b-mainline',
  ok,
  walls: wallIds,
  checks,
  reproduce: 'node lab/runners/check-wave3b-mainline.cjs',
};
const file = saveReport('check-wave3b-mainline', result);
for (const c of checks) console.log(`[波3b主线] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
console.log(`[波3b主线] 报告 ${file}`);
if (!ok) process.exit(1);
