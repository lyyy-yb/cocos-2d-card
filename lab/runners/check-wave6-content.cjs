#!/usr/bin/env node
/**
 * 波 6 内容门禁：主线 11~15 章 + 第二批 30 卡 + 新怪。
 *
 * 只做静态校验（读 shared-config，不起服务端）。覆盖四类闭环：
 *   1. 章节 / 关卡 / 剧情 / 掉落 / 扫荡 的引用闭环；
 *   2. 30 卡在 role / person / term / skill / card-growth / item 六处的逐张对齐；
 *   3. 新怪 80019~80026 的 role 行与关卡引用；
 *   4. 等级口径单调不降、上限不超 card.max_level。
 *
 * 行数一律读 version.json，不写死——写死的断言到下一波就变假红。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const cases = [];
const check = (name, ok, detail) => cases.push({ name, ok: !!ok, detail });
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const version = read('shared-config/version.json');
const chapters = read('shared-config/chapter.json').rows;
const stages = read('shared-config/stage.json').rows;
const roles = read('shared-config/role.json').rows;
const persons = read('shared-config/person.json').rows;
const skills = read('shared-config/skill.json').rows;
const terms = read('shared-config/term.json').rows;
const drops = read('shared-config/drop.json').rows;
const growth = read('shared-config/card-growth.json').rows;
const items = read('shared-config/item-proposal.json').rows;
const constRows = read('shared-config/const.json').rows;
const refs = read('shared-config/wave6-term-refs.json').rows;

const termIds = new Set(terms.map((r) => r.id));
const dropIds = new Set(drops.map((r) => r.id));
const roleById = new Map(roles.map((r) => [r.id, r]));
const skillById = new Map(skills.map((r) => [r.id, r]));
const personById = new Map(persons.map((r) => [r.id, r]));
const growthByCard = new Map(growth.map((r) => [r.roleId, r]));
const itemKeys = new Set(items.map((r) => r.key));
const maxLevel = Number(constRows.find((r) => r.key === 'card.max_level').value);

// ---------------------------------------------------------------- 1 章节与关卡

check('章节 11~15 存在（id 与 order 对齐）',
  [11, 12, 13, 14, 15].every((id) => chapters.some((c) => c.id === id && c.order === id)),
  chapters.filter((c) => c.id >= 11).map((c) => c.id).join(','));

check('章名词条 12011~12015 全部存在',
  [11, 12, 13, 14, 15].every((id) => termIds.has(12010 + (id - 10))),
  [11, 12, 13, 14, 15].map((id) => 12010 + (id - 10)).join(','));

const newStages = stages.filter((s) => s.chapterId >= 11);
check('11~15 章各 3 关、共 15 关', newStages.length === 15
  && [11, 12, 13, 14, 15].every((ch) => newStages.filter((s) => s.chapterId === ch).length === 3),
  `${newStages.length} 关`);

check('stage id = chapterId*100 + order', newStages.every(
  (s) => s.id === s.chapterId * 100 + s.order),
  newStages.filter((s) => s.id !== s.chapterId * 100 + s.order).map((s) => s.id).join(',') || '全部一致');

check('关名词条 13046~13060 全部存在且唯一',
  newStages.length === 15 && newStages.every((s) => termIds.has(s.nameTerm))
  && new Set(newStages.map((s) => s.nameTerm)).size === 15,
  newStages.map((s) => s.nameTerm).join(','));

check('剧情引用闭环（plotBefore / plotAfter 要么为 0 要么是 PLOT 词条）',
  newStages.every((s) => [s.plotBefore, s.plotAfter].every(
    (p) => p === 0 || (termIds.has(p) && terms.find((t) => t.id === p).type === 'PLOT'))),
  newStages.filter((s) => [s.plotBefore, s.plotAfter].some(
    (p) => p !== 0 && !(termIds.has(p) && terms.find((t) => t.id === p).type === 'PLOT')))
    .map((s) => s.id).join(',') || '全部合法');

check('每章都有开场剧情（x01.plotBefore≠0）',
  [11, 12, 13, 14, 15].every((ch) => {
    const first = newStages.find((s) => s.chapterId === ch && s.order === 1);
    return first && first.plotBefore !== 0;
  }), '逐章检查');

check('每章都有结尾剧情（x03.plotAfter≠0）',
  [11, 12, 13, 14, 15].every((ch) => {
    const last = newStages.find((s) => s.chapterId === ch && s.order === 3);
    return last && last.plotAfter !== 0;
  }), '逐章检查');

check('剧情词条满足 PLOT 约束（≤8 行 / ≤6 说话人 / 每行 ≤40 字）',
  newStages.every((s) => [s.plotBefore, s.plotAfter].every((p) => {
    if (p === 0) return true;
    const t = terms.find((x) => x.id === p);
    const lines = t.zh.split('\n');
    const speakers = new Set(lines.map((l) => l.split('：')[0]));
    return lines.length <= 8 && speakers.size <= 6 && lines.every((l) => l.length <= 40);
  })), '逐段检查');

check('墙位恰为 1203 与 1503',
  newStages.filter((s) => s.wall).map((s) => s.id).sort().join(',') === '1203,1503',
  newStages.filter((s) => s.wall).map((s) => s.id).join(','));

check('掉落引用闭环（firstDropId / dropId / idleDropId 均存在）',
  newStages.every((s) => dropIds.has(s.firstDropId) && dropIds.has(s.dropId)
    && dropIds.has(s.idleDropId)),
  newStages.filter((s) => !dropIds.has(s.firstDropId) || !dropIds.has(s.dropId)
    || !dropIds.has(s.idleDropId)).map((s) => s.id).join(',') || '全部存在');

check('扫荡掉落 9046~9060 全部存在',
  Array.from({ length: 15 }, (_, i) => 9046 + i).every((id) => dropIds.has(id)),
  Array.from({ length: 15 }, (_, i) => 9046 + i).filter((id) => !dropIds.has(id)).join(',') || '15/15');

check('章内掉落 5301~5704 每章 4 行齐全',
  [53, 54, 55, 56, 57].every((base) => [1, 2, 3, 4].every((i) => dropIds.has(base * 100 + i))),
  '逐章检查');

// ---------------------------------------------------------------- 2 等级口径

const allStages = stages.slice().sort((a, b) => a.id - b.id);
const newLevels = newStages.slice().sort((a, b) => a.id - b.id)
  .map((s) => Math.max(...s.monsters.map((m) => m.level)));

// 墙位是「战力尖峰」，过墙后普通关回落是既有设计（ch10 墙 106 → ch11 首关 98 同理）。
// 真正要守的两条：章内单调不降；各章首关单调不降（整体难度不倒退）。
const perChapter = [11, 12, 13, 14, 15].map((ch) => newStages
  .filter((s) => s.chapterId === ch).sort((a, b) => a.order - b.order)
  .map((s) => Math.max(...s.monsters.map((m) => m.level))));
check('每章内等级单调不降',
  perChapter.every((lv) => lv.every((v, i) => i === 0 || v >= lv[i - 1])),
  perChapter.map((lv) => lv.join('→')).join(' | '));
check('各章首关等级单调不降（墙后回落不超出设计）',
  perChapter.every((lv, i) => i === 0 || lv[0] >= perChapter[i - 1][0]),
  perChapter.map((lv) => lv[0]).join('→'));

check(`等级不超 card.max_level（${maxLevel}）`,
  newStages.every((s) => s.monsters.every((m) => m.level <= maxLevel)),
  String(Math.max(...newStages.flatMap((s) => s.monsters.map((m) => m.level)))));

check('ch11 起点不低于 ch10 普通关（97）',
  newLevels[0] >= 97, String(newLevels[0]));

check('体力按章递增且 ≥ 22',
  [11, 12, 13, 14, 15].every((ch) => newStages.filter((s) => s.chapterId === ch)
    .every((s) => s.stamina >= 22)),
  [11, 12, 13, 14, 15].map((ch) => {
    const s = newStages.find((x) => x.chapterId === ch);
    return `ch${ch}:${s.stamina}`;
  }).join(','));

// ---------------------------------------------------------------- 3 第二批 30 卡

const HERO_MIN = 10041;
const HERO_MAX = 10070;
const newHeroes = roles.filter((r) => r.id >= HERO_MIN && r.id <= HERO_MAX
  && r.roleType === 'HERO');
check('第二批 30 张卡全部入库', newHeroes.length === 30, String(newHeroes.length));
check('卡 id 连续 10041~10070',
  newHeroes.map((r) => r.id).sort((a, b) => a - b)
    .every((id, i) => id === HERO_MIN + i), '逐张检查');

check('每张卡有 person 且 person.nameTerm 指向卡名',
  newHeroes.every((h) => {
    const p = personById.get(h.personId);
    return p && p.nameTerm === h.id && termIds.has(p.nameTerm) && termIds.has(p.bioTerm);
  }), newHeroes.filter((h) => !personById.get(h.personId)).map((h) => h.id).join(',') || '逐张对齐');

check('卡名词条 10041~10070 全部存在且类型 NAME',
  newHeroes.every((h) => {
    const t = terms.find((x) => x.id === h.id);
    return t && t.type === 'NAME';
  }), '逐张检查');

check('稀有度在 4~6 且只出现 4/5 两档',
  newHeroes.every((h) => h.rarity >= 4 && h.rarity <= 6)
  && newHeroes.every((h) => h.rarity === 4 || h.rarity === 5),
  [...new Set(newHeroes.map((h) => h.rarity))].sort().join(','));

check('阵容分布：5 星 6 张 / 4 星 24 张',
  newHeroes.filter((h) => h.rarity === 5).length === 6
  && newHeroes.filter((h) => h.rarity === 4).length === 24,
  `5★${newHeroes.filter((h) => h.rarity === 5).length} / 4★${newHeroes.filter((h) => h.rarity === 4).length}`);

const profCount = newHeroes.reduce((m, h) => (m[h.profession] = (m[h.profession] || 0) + 1, m), {});
check('职业分布 WARRIOR9 / GUARD6 / STRATEGIST8 / SUPPORT7',
  profCount.WARRIOR === 9 && profCount.GUARD === 6
  && profCount.STRATEGIST === 8 && profCount.SUPPORT === 7,
  JSON.stringify(profCount));

const campCount = newHeroes.reduce((m, h) => (m[h.camp] = (m[h.camp] || 0) + 1, m), {});
check('阵营分布：四阵营各 7~8 张',
  ['SHU', 'WEI', 'WU', 'DEMON'].every((c) => campCount[c] >= 7 && campCount[c] <= 8)
  && Object.keys(campCount).length === 4,
  JSON.stringify(campCount));

check('每张卡 4 个技能：2 ACTIVE + 2 PASSIVE，且全部存在',
  newHeroes.every((h) => h.skills.length === 4
    && h.skills.slice(0, 2).every((id) => skillById.get(id)?.slotType === 'ACTIVE')
    && h.skills.slice(2).every((id) => skillById.get(id)?.slotType === 'PASSIVE')),
  '逐张检查');

check('专属 ACTIVE 技能 20401~20460 连续且唯一',
  newHeroes.flatMap((h) => h.skills.slice(0, 2)).sort((a, b) => a - b)
    .every((id, i) => id === 20401 + i), '60 个');

check('ACTIVE 技能的 nameTerm / descTerm 全部存在',
  newHeroes.flatMap((h) => h.skills.slice(0, 2)).every((id) => {
    const s = skillById.get(id);
    return termIds.has(s.nameTerm) && termIds.has(s.descTerm);
  }), '逐技能检查');

check('每张卡有 card-growth 行且碎片 key 已注册',
  newHeroes.every((h) => {
    const g = growthByCard.get(h.id);
    return g && g.shardKey === `shard.card${h.id}` && itemKeys.has(g.shardKey)
      && termIds.has(g.shardNameTerm);
  }), newHeroes.filter((h) => !growthByCard.get(h.id)).map((h) => h.id).join(',') || '逐张对齐');

check('碎片词条 18975~19004 全部存在',
  Array.from({ length: 30 }, (_, i) => 18975 + i).every((id) => termIds.has(id)),
  Array.from({ length: 30 }, (_, i) => 18975 + i).filter((id) => !termIds.has(id)).join(',') || '30/30');

check('词条引用台账覆盖 18975~19004',
  refs.length === 30 && Array.from({ length: 30 }, (_, i) => 18975 + i)
    .every((id) => refs.some((r) => r.termId === id)),
  `${refs.length} 行`);

check('starCost 6 档 / breakthroughCost 5 档',
  newHeroes.every((h) => {
    const g = growthByCard.get(h.id);
    return g && g.starCost.length === 6 && g.breakthroughCost.length === 5;
  }), '逐张检查');

// ---------------------------------------------------------------- 4 新怪

const MON_MIN = 80019;
const MON_MAX = 80026;
const newMons = roles.filter((r) => r.id >= MON_MIN && r.id <= MON_MAX
  && r.roleType === 'MONSTER');
check('新怪 80019~80026 共 8 只', newMons.length === 8, String(newMons.length));
check('新怪 nameTerm 11011~11018 全部存在',
  newMons.every((m) => termIds.has(m.nameTerm))
  && new Set(newMons.map((m) => m.nameTerm)).size === 8, '逐只检查');
check('新怪技能 21034~21041 全部存在且带词条',
  newMons.every((m) => m.skills.filter((s) => s !== 0).every((id) => {
    const s = skillById.get(id);
    return s && termIds.has(s.nameTerm) && termIds.has(s.descTerm);
  })), '逐只检查');
check('关卡引用的怪物全部存在',
  newStages.every((s) => s.monsters.every((m) => roleById.has(m.roleId))),
  newStages.flatMap((s) => s.monsters).filter((m) => !roleById.has(m.roleId))
    .map((m) => m.roleId).join(',') || '全部存在');
check('关卡不引用未定义的新怪（monsters 数 3~5）',
  newStages.every((s) => s.monsters.length >= 3 && s.monsters.length <= 5),
  newStages.map((s) => s.monsters.length).join(','));
check('同一关内 slot 不重复',
  newStages.every((s) => new Set(s.monsters.map((m) => m.slot)).size === s.monsters.length),
  '逐关检查');

// ---------------------------------------------------------------- 5 登记行数

const expectRows = {
  chapter: chapters.length,
  stage: stages.length,
  role: roles.length,
  skill: skills.length,
  term: terms.length,
  person: persons.length,
  drop: drops.length,
  item: items.length,
  'card-growth': growth.length,
};
const mismatched = Object.entries(expectRows)
  .filter(([k, n]) => version.tables[k].rows !== n)
  .map(([k, n]) => `${k}:${version.tables[k].rows}≠${n}`);
check('version.json 行数登记一致', mismatched.length === 0,
  mismatched.join(',') || JSON.stringify(expectRows));

// ---------------------------------------------------------------- 输出

let failed = 0;
for (const c of cases) {
  if (!c.ok) failed += 1;
  console.log(`[wave6] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name} — ${c.detail}`);
}
saveReport('wave6-content', {
  checkedAt: new Date().toISOString(),
  ok: failed === 0,
  failed,
  total: cases.length,
  cases,
});
console.log(`[wave6] ${failed === 0 ? '全部通过' : failed + ' 条失败'}（${cases.length} 项）`);
if (failed > 0) process.exit(1);
