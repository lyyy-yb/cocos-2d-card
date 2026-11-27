#!/usr/bin/env node
/* 从服务端现有战报 dump 生成实验室 fixtures。只读业务产物，不改业务文件。 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '../..');
const SRC = path.join(ROOT, 'serve/build/battle-report.json');
const OUT = path.join(__dirname, 'battle');

function unitsFor(report) {
  const ids = new Set();
  for (const e of report.events) {
    if (e.src) ids.add(e.src);
    if (e.dst) ids.add(e.dst);
    if (e.caster) ids.add(e.caster);
    if (typeof e.targets === 'string') e.targets.split(/[,;]/).filter(Boolean).forEach((t) => ids.add(t));
  }
  const list = [...ids].slice(0, 12);
  return list.map((id, i) => ({
    unitId: id,
    cardId: 1001 + i,
    side: id.startsWith('p') ? 0 : 1,
    slot: i % 9,
    isLord: i === 0,
    hp: 10000 + i * 100,
    maxHp: 12000 + i * 100,
    atk: 1200 + i * 13,
    pdef: 300 + i * 7,
    mdef: 280 + i * 5,
    spd: 100 + i,
    camp: id.startsWith('p') ? 'SHU' : 'WEI',
    skills: [1, 2],
    icon: `role_${1001 + i}`,
  }));
}

function writeFixture(name, report, mutate) {
  const fixture = {
    name,
    version: 'v1',
    source: 'serve/build/battle-report.json',
    battleId: report.battleId,
    seed: report.seed,
    configVersion: report.configVersion,
    result: report.result,
    rounds: report.rounds,
    durationMs: report.durationMs,
    checksum: report.checksum,
    units: unitsFor(report),
    events: report.events.map((e) => ({ ...e })),
  };
  if (mutate) mutate(fixture);
  fs.writeFileSync(path.join(OUT, `${name}.json`), JSON.stringify(fixture, null, 2) + '\n');
  return fixture;
}

if (!fs.existsSync(SRC)) {
  console.error(`[fixtures] 缺少战报源：${path.relative(ROOT, SRC)}`);
  process.exit(1);
}
const source = JSON.parse(fs.readFileSync(SRC, 'utf8')).reports;
const byId = (id) => {
  const r = source.find((x) => x.battleId === id);
  if (!r) throw new Error(`战报源缺少 ${id}`);
  return r;
};

writeFixture('win-v1', byId('BR_DUMP_0'));
writeFixture('lose-v1', byId('BR_DUMP_1'));
writeFixture('multi-target-v1', byId('BR_DUMP_4'));
writeFixture('draw-v1', byId('BR_SKILL_0'), (f) => {
  f.result = 'DRAW';
  // DRAW 不是引擎真实产出：仅用于验证"结果枚举变化不影响 checksum"的 runner 边界
});
writeFixture('tampered-value-v1', byId('BR_DUMP_0'), (f) => {
  const damage = f.events.find((e) => e.type === 'DAMAGE');
  damage.value += 1;
});
writeFixture('tampered-order-v1', byId('BR_DUMP_0'), (f) => {
  const a = f.events.findIndex((e) => e.type === 'SKILL_CAST');
  const b = f.events.findIndex((e, i) => i > a && e.type === 'DAMAGE');
  [f.events[a], f.events[b]] = [f.events[b], f.events[a]];
});
writeFixture('tampered-checksum-v1', byId('BR_DUMP_0'), (f) => {
  f.checksum = 'deadbeefdeadbeef';
});

const digest = crypto.createHash('sha256').update(fs.readFileSync(SRC)).digest('hex');
fs.writeFileSync(path.join(OUT, 'source-info.json'), JSON.stringify({
  source: 'serve/build/battle-report.json',
  sha256: digest,
  generatedAt: new Date().toISOString(),
  fixtures: fs.readdirSync(OUT).filter((f) => f.endsWith('.json') && f !== 'source-info.json').sort(),
  note: 'tampered-* 故意保留原 checksum，必须被 negative runner 判失败。',
}, null, 2) + '\n');
console.log(`[fixtures] 生成 ${fs.readdirSync(OUT).filter((f) => f.endsWith('.json')).length - 1} 个战报 fixture`);
