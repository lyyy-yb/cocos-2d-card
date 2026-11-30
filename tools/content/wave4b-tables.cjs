#!/usr/bin/env node
'use strict';

/**
 * 波 4b 内容表生成器：C1~C5 + 装备属性/套装/强化/分解草案。
 *
 * 只写 shared-config 的新表与提案表，以及 item / equip-drop / version。
 * const / term / drop 三张已有 Excel 源表由 wave4b-xlsx.py 修改，
 * 最后统一经 ExportMain 导回 shared-config。
 */
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const CFG = path.join(ROOT, 'shared-config');

function readJson(rel) {
  return JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
}

function writeJson(rel, value) {
  const file = path.join(ROOT, rel);
  fs.writeFileSync(file, JSON.stringify(value, null, 2) + '\n', 'utf8');
  console.log('[wave4b] 写入 ' + rel);
}

const term = readJson('shared-config/term.json');
const role = readJson('shared-config/role.json');
const person = readJson('shared-config/person.json');
const oldItems = readJson('shared-config/item-proposal.json');

const termById = new Map(term.rows.map((r) => [r.id, r.zh]));
const personById = new Map(person.rows.map((r) => [r.id, r]));
const heroes = role.rows.filter((r) => r.roleType === 'HERO');

// ---------- C5 碎片 key / 名称词条 ----------
const shardTermStart = 18901;
const shardRows = heroes.map((r, i) => {
  const p = personById.get(r.personId);
  if (!p || !termById.has(p.nameTerm)) {
    throw new Error('找不到武将 ' + r.id + ' 的姓名词条');
  }
  return {
    roleId: r.id,
    shardKey: 'shard.card' + r.id,
    shardNameTerm: shardTermStart + i,
    shardName: termById.get(p.nameTerm) + '碎片',
  };
});

// ---------- C1/C2：card-growth ----------
const starCost = [
  { shards: 10, silver: 1000 },
  { shards: 20, silver: 3000 },
  { shards: 40, silver: 8000 },
  { shards: 80, silver: 20000 },
  { shards: 150, silver: 50000 },
  { shards: 250, silver: 100000 },
];
const breakthroughCost = [
  { itemKey: 'item.breakthrough.stone', count: 10, silver: 5000 },
  { itemKey: 'item.breakthrough.stone', count: 20, silver: 12000 },
  { itemKey: 'item.breakthrough.stone', count: 35, silver: 25000 },
  { itemKey: 'item.breakthrough.stone', count: 55, silver: 45000 },
  { itemKey: 'item.breakthrough.stone', count: 80, silver: 70000 },
];
const cardGrowthRows = shardRows.map((s) => ({
  roleId: s.roleId,
  shardKey: s.shardKey,
  shardNameTerm: s.shardNameTerm,
  composeCost: { shards: 50, silver: 0 },
  starCost: starCost.map((c) => ({ ...c })),
  breakthroughCost: breakthroughCost.map((c) => ({ ...c })),
  decompose: { shards: 5, shardsPerStar: 2, silver: 200 },
}));
writeJson('shared-config/card-growth.json', { table: 'card-growth', rows: cardGrowthRows });

// ---------- 装备属性：4 部位 × 4 档（t4 预留） ----------
const slotSpec = {
  WEAPON: {
    main: 'atk',
    values: [900, 1800, 3600, 7200],
    sub: { hp: [200, 400, 800, 1600], pdef: [40, 80, 160, 320], mdef: [20, 40, 80, 160] },
  },
  ARMOR: {
    main: 'hp',
    values: [2600, 5200, 10400, 20800],
    sub: { pdef: [180, 360, 720, 1440], mdef: [120, 240, 480, 960] },
  },
  HELMET: {
    main: 'pdef',
    values: [320, 640, 1280, 2560],
    sub: { hp: [1200, 2400, 4800, 9600], mdef: [160, 320, 640, 1280] },
  },
  ACCESSORY: {
    main: 'mdef',
    values: [260, 520, 1040, 2080],
    sub: { spd: [6, 12, 24, 48], hp: [800, 1600, 3200, 6400] },
  },
};
const statOrder = ['hp', 'atk', 'pdef', 'mdef', 'spd'];

function statsFor(slot, tier) {
  const spec = slotSpec[slot];
  const index = tier - 1;
  const out = { hp: 0, atk: 0, pdef: 0, mdef: 0, spd: 0 };
  out[spec.main] = spec.values[index];
  for (const [k, arr] of Object.entries(spec.sub)) out[k] += arr[index];
  return out;
}

const attrRows = [];
for (const slot of Object.keys(slotSpec)) {
  for (let tier = 1; tier <= 4; tier++) {
    const spec = slotSpec[slot];
    const subAttrs = {};
    for (const [k, arr] of Object.entries(spec.sub)) subAttrs[k] = arr[tier - 1];
    attrRows.push({
      slot,
      tier,
      mainAttr: spec.main,
      mainValue: spec.values[tier - 1],
      subAttrs,
      itemKey: 'equip.' + slot.toLowerCase() + '.t' + tier,
      note: tier === 4 ? '预留档位：主属性 = t3 × 2' : 'MVP 档位',
    });
  }
}
writeJson('shared-config/equip-attr-proposal.json', { table: 'equip-attr-proposal', rows: attrRows });

// ---------- item-proposal：老行补属性 + 头盔 + 碎片 + 石材 ----------
const nameTermOf = new Map(oldItems.rows.map((r) => [r.key, r.nameTerm]));
const itemRows = [];
for (const slot of ['WEAPON', 'ARMOR', 'HELMET', 'ACCESSORY']) {
  for (let tier = 1; tier <= 4; tier++) {
    const key = 'equip.' + slot.toLowerCase() + '.t' + tier;
    const nameTerm = slot === 'HELMET' ? 18943 : nameTermOf.get(key);
    if (!nameTerm) throw new Error('缺少装备词条映射：' + key);
    itemRows.push({
      key,
      nameTerm,
      slot,
      tier,
      ...statsFor(slot, tier),
      setId: 1,
      enhanceMax: 3,
    });
  }
}
for (const s of shardRows) {
  itemRows.push({
    key: s.shardKey,
    nameTerm: s.shardNameTerm,
    slot: 'NONE',
    tier: 1,
    hp: 0, atk: 0, pdef: 0, mdef: 0, spd: 0,
    setId: 0,
    enhanceMax: 0,
  });
}
itemRows.push(
  { key: 'item.breakthrough.stone', nameTerm: 18941, slot: 'NONE', tier: 1,
    hp: 0, atk: 0, pdef: 0, mdef: 0, spd: 0, setId: 0, enhanceMax: 0 },
  { key: 'item.enhance.stone', nameTerm: 18942, slot: 'NONE', tier: 1,
    hp: 0, atk: 0, pdef: 0, mdef: 0, spd: 0, setId: 0, enhanceMax: 0 },
);
writeJson('shared-config/item-proposal.json', {
  table: oldItems.table,
  status: 'ENABLED',
  note: '波 4b：登记第 4 部位 HELMET、40 张武将碎片、突破石/强化石；装备行补齐基础属性、套装 id 与强化上限。',
  rows: itemRows,
});

// ---------- C3 套装 / 强化 ----------
writeJson('shared-config/equip-set.json', {
  table: 'equip-set',
  rows: [{
    setId: 1,
    nameTerm: 18944,
    bonus2: { hp: 800, atk: 160, pdef: 120, mdef: 120, spd: 0 },
    bonus4: { hp: 2400, atk: 480, pdef: 360, mdef: 360, spd: 10 },
  }],
});
writeJson('shared-config/equip-enhance.json', {
  table: 'equip-enhance',
  rows: [
    { level: 1, silver: 500, stoneItemKey: 'item.enhance.stone', stoneCount: 1, attrPct: 500 },
    { level: 2, silver: 1500, stoneItemKey: 'item.enhance.stone', stoneCount: 2, attrPct: 1100 },
    { level: 3, silver: 4000, stoneItemKey: 'item.enhance.stone', stoneCount: 4, attrPct: 1800 },
  ],
});

// ---------- C4 分解草案 ----------
writeJson('shared-config/equip-decompose-proposal.json', {
  table: 'equip-decompose-proposal',
  note: '波 4b 口径草案；服务端波 5 接分解接口时按本表结算。强化投入返还均为 50%，向下取整。',
  rows: [1, 2, 3, 4].map((tier) => ({
    tier,
    stoneItemKey: 'item.enhance.stone',
    stoneCount: [1, 2, 4, 8][tier - 1],
    silver: [200, 800, 3200, 12800][tier - 1],
    enhanceSilverRefundPct: 5000,
    enhanceStoneRefundPct: 5000,
  })),
});

// ---------- C3 头盔掉落：追加到既有首通档，固定必掉 ----------
const draft = readJson('shared-config/equip-drop-proposal.json');
for (const [id, key] of [[9214, 'equip.helmet.t1'], [9216, 'equip.helmet.t2'], [9218, 'equip.helmet.t3']]) {
  const row = draft.rows.find((r) => r.id === id);
  if (!row) throw new Error('equip-drop-proposal 缺 id=' + id);
  if (!row.items.some((it) => it.key === key)) row.items.push({ key, count: 1 });
}
draft.note = '装备副本 9213/9214/9215/9216/9217/9218 目标掉落；9214/9216/9218 追加对应档位头盔（固定必掉）。formal drop.json 逐行一致。';
writeJson('shared-config/equip-drop-proposal.json', draft);

// ---------- 词条引用台账 ----------
// SharedConfigTest.noOrphanTerms 扫描时跳过文件名含 proposal 的表，
// 这里把草案表引用的新词条显式登记到一张非草案 JSON，避免被误判为孤立词条。
const termRefs = [
  ...shardRows.map((s) => ({ nameTerm: s.shardNameTerm, source: s.shardKey })),
  { nameTerm: 18941, source: 'item.breakthrough.stone' },
  { nameTerm: 18942, source: 'item.enhance.stone' },
  { nameTerm: 18943, source: 'equip.helmet.*' },
  { nameTerm: 18944, source: 'equip-set.setId=1' },
];
writeJson('shared-config/wave4b-term-refs.json', {
  table: 'wave4b-term-refs',
  note: '波 4b 内容侧词条引用台账：item-proposal / equip-drop-proposal 等草案表被 noOrphanTerms 扫描规则跳过，这里登记其 nameTerm 引用；服务端不加载本表。',
  rows: termRefs,
});

// ---------- version.json ----------
const version = readJson('shared-config/version.json');
version.tables.term.rows = 792;
version.tables.item.rows = itemRows.length;
version.tables['card-growth'] = { file: 'card-growth.json', rows: cardGrowthRows.length };
version.tables['equip-set'] = { file: 'equip-set.json', rows: 1 };
version.tables['equip-enhance'] = { file: 'equip-enhance.json', rows: 3 };
const noteMarker = ' 波 4b（内容线 2c-wave4b）：';
version.note = version.note.split(noteMarker)[0] + noteMarker
  + 'card.max_star 5→6、突破不改等级上限；新增 card-growth(40)/equip-set(1)/equip-enhance(3) 与第 4 部位 HELMET；item-proposal 登记 40 碎片+突破石+强化石（12→58 行），term 748→792，drop 首通档补头盔。';
writeJson('shared-config/version.json', version);

console.log('[wave4b] heroes=' + heroes.length + ' items=' + itemRows.length + ' attrs=' + attrRows.length);
