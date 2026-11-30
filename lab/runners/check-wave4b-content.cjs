#!/usr/bin/env node
/**
 * 波 4b 内容门禁：C1~C5 + 装备属性/套装/强化/分解草案。
 * 静态校验，不需要服务端。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const cases = [];
const check = (name, ok, detail) => cases.push({ name, ok: !!ok, detail });
const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

const constRows = read('shared-config/const.json').rows;
const constOf = (key) => constRows.find((r) => r.key === key);
const terms = read('shared-config/term.json').rows;
const termIds = new Set(terms.map((r) => r.id));
const roles = read('shared-config/role.json').rows;
const heroes = roles.filter((r) => r.roleType === 'HERO').map((r) => r.id);
const itemRows = read('shared-config/item-proposal.json').rows;
const items = new Map(itemRows.map((r) => [r.key, r]));
const growth = read('shared-config/card-growth.json').rows;
const sets = read('shared-config/equip-set.json').rows;
const enhance = read('shared-config/equip-enhance.json').rows;
const attrs = read('shared-config/equip-attr-proposal.json').rows;
const decompose = read('shared-config/equip-decompose-proposal.json').rows;
const draft = read('shared-config/equip-drop-proposal.json').rows;
const drop = read('shared-config/drop.json').rows;
const version = read('shared-config/version.json');

const maxStar = Number(constOf('card.max_star')?.value);
const starPct = Number(constOf('growth.star_attr_pct')?.value);
const btDesc = String(constOf('card.max_breakthrough')?.desc || '');

check('C1 星级上限为 6', maxStar === 6, `max_star=${maxStar}`);
check('C1 星属性曲线上限 72%', maxStar * starPct === 7200, `${maxStar}×${starPct}`);
check('C2 突破描述不再承诺解锁等级段', !btDesc.includes('解锁新的等级段'), btDesc);
check('C2 突破上限仍为 5', Number(constOf('card.max_breakthrough')?.value) === 5,
  String(constOf('card.max_breakthrough')?.value));

const growthIds = growth.map((r) => r.roleId);
check('card-growth 覆盖全部 40 张武将卡', growthIds.length === heroes.length
  && heroes.every((id) => growthIds.includes(id)), `${growthIds.length}/${heroes.length}`);
check('starCost 长度等于 max_star', growth.every((r) => r.starCost.length === maxStar),
  growth.map((r) => r.starCost.length).join(','));
check('breakthroughCost 长度等于 5', growth.every((r) => r.breakthroughCost.length === 5),
  growth.map((r) => r.breakthroughCost.length).join(','));
const keyPattern = /^[a-z][a-z0-9_]*(\.[a-z][a-z0-9_]*)+$/;
const shardKeys = growth.map((r) => r.shardKey);
check('碎片 key 段首字母且全表唯一', shardKeys.every((k) => keyPattern.test(k))
  && new Set(shardKeys).size === shardKeys.length,
  shardKeys.filter((k) => !keyPattern.test(k)).join(',') || '全部合法');
check('碎片与突破道具均已注册', growth.every((r) => items.has(r.shardKey)
  && r.breakthroughCost.every((c) => items.has(c.itemKey))), '逐行检查');
check('碎片词条全部存在', growth.every((r) => termIds.has(r.shardNameTerm)),
  growth.map((r) => r.shardNameTerm).join(','));
const termRefs = read('shared-config/wave4b-term-refs.json').rows;
check('词条引用台账覆盖 18901~18944', termRefs.length === 44
  && Array.from({ length: 44 }, (_, i) => 18901 + i).every((id) => termRefs.some((r) => r.nameTerm === id)),
  `${termRefs.length} 行`);

// 行数读 version.json 的登记值，不写死：波 4b 是 58 行，波 6 追加 30 张碎片后是 88 行。
// 写死行数的断言一到下一波就变假红，反而会掩盖真问题。
const itemRegistered = read('shared-config/version.json').tables.item.rows;
check('item 表行数与 version.json 登记一致', itemRows.length === itemRegistered,
  `${itemRows.length} / 登记 ${itemRegistered}`);
check('item 表不少于波 4b 基线（58 行）', itemRows.length >= 58, String(itemRows.length));
check('HELMET 四档齐全', [1, 2, 3, 4].every((t) => items.has(`equip.helmet.t${t}`)),
  [1, 2, 3, 4].map((t) => `equip.helmet.t${t}`).join(','));
check('全部武将卡碎片逐张登记', heroes.slice(10).every((id) => items.has(`shard.card${id}`)),
  `${heroes.slice(10).length} 张`);
check('突破石/强化石已登记', items.has('item.breakthrough.stone') && items.has('item.enhance.stone'), '2/2');
check('道具 nameTerm 全部存在', itemRows.every((r) => termIds.has(r.nameTerm)), '逐行检查');
const equipRows = itemRows.filter((r) => ['WEAPON', 'ARMOR', 'HELMET', 'ACCESSORY'].includes(r.slot));
check('装备行主副属性之和 > 0', equipRows.length === 16
  && equipRows.every((r) => r.hp + r.atk + r.pdef + r.mdef + r.spd > 0),
  `${equipRows.length} 行`);
check('装备 setId 均能解析', equipRows.every((r) => sets.some((s) => s.setId === r.setId)), '逐行检查');
check('装备 enhanceMax 不超过强化表最大等级', equipRows.every((r) => r.enhanceMax <= enhance.length),
  `max=${Math.max(...equipRows.map((r) => r.enhanceMax))}`);

check('equip-set 一套覆盖 4 部位', sets.length === 1
  && new Set(equipRows.filter((r) => r.setId === sets[0].setId).map((r) => r.slot)).size === 4,
  sets.map((s) => s.setId).join(','));
check('套装名词条存在', sets.every((s) => termIds.has(s.nameTerm)), sets.map((s) => s.nameTerm).join(','));
check('强化等级 1~3 连续且 attrPct 递增', enhance.length === 3
  && enhance.every((e, i) => e.level === i + 1 && (i === 0 || e.attrPct > enhance[i - 1].attrPct)),
  enhance.map((e) => `${e.level}:${e.attrPct}`).join(','));
check('强化石 key 已注册', enhance.every((e) => items.has(e.stoneItemKey)),
  enhance.map((e) => e.stoneItemKey).join(','));

const attrSlots = new Set(attrs.map((r) => r.slot));
const attrTiers = new Set(attrs.map((r) => r.tier));
check('属性表覆盖 4 部位 × 4 档', attrs.length === 16 && attrSlots.size === 4 && attrTiers.size === 4,
  `${attrs.length} 行 / ${attrSlots.size} 部位 / ${attrTiers.size} 档`);
check('t1~t3 主属性与装备行一致', attrs.filter((r) => r.tier < 4).every((r) => {
  const it = items.get(r.itemKey);
  return it && it[r.mainAttr] === r.mainValue;
}), '逐行检查');
check('分解草案按档位递增', decompose.length === 4
  && decompose.every((r, i) => i === 0 || (r.stoneCount > decompose[i - 1].stoneCount
    && r.silver > decompose[i - 1].silver)),
  decompose.map((r) => `${r.tier}:${r.stoneCount}/${r.silver}`).join(','));
check('分解产出强化石已注册', decompose.every((r) => items.has(r.stoneItemKey)), '4/4');

const byId = new Map(drop.map((r) => [r.id, r]));
const helmetDrops = [[9214, 'equip.helmet.t1'], [9216, 'equip.helmet.t2'], [9218, 'equip.helmet.t3']];
check('首通档追加头盔掉落', helmetDrops.every(([id, key]) => byId.get(id)?.items
  .some((it) => it.key === key && it.count === 1)), helmetDrops.map((x) => x.join('→')).join(','));
check('草案与正式 drop 逐行一致', draft.every((r) =>
  JSON.stringify(byId.get(r.id)) === JSON.stringify(r)), `${draft.length} 行`);

const v = version.tables;
check('version.json 行数登记一致', v.term.rows === terms.length && v.item.rows === itemRows.length
  && v['card-growth'].rows === growth.length && v['equip-set'].rows === sets.length
  && v['equip-enhance'].rows === enhance.length,
  JSON.stringify({ term: v.term.rows, item: v.item.rows, cg: v['card-growth'].rows,
    es: v['equip-set'].rows, ee: v['equip-enhance'].rows }));

const ok = cases.every((c) => c.ok);
saveReport('check-wave4b-content', {
  checkedAt: new Date().toISOString(), kind: 'wave4b-content', ok, cases,
  reproduce: 'node lab/runners/check-wave4b-content.cjs',
});
for (const c of cases) {
  console.log(`[wave4b] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}${c.detail ? ' — ' + c.detail : ''}`);
}
if (!ok) process.exit(1);
console.log(`[wave4b] 全部通过（${cases.length} 项）`);
