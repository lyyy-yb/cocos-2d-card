#!/usr/bin/env node
/*
 * v2 扩展事件 fixtures 生成器（契约合成样例）。
 *
 * ⚠️ 这些不是引擎真实战报：MiniMax 的 1f-battle-close 尚未产出 v2 战报样例。
 * 这里按 doc/contracts/battle-report-v2.md §2.5 的事件词表与字段集，
 * 构造「契约合规样例」，用与 Java/TS 相同的 FNV-1a-64 算法算 checksum，
 * 作用是让实验室的 replay / checksum / performance runner 现在就能识别并校验 v2 事件。
 *
 * 真实战报到位后，按 lab/fixtures/battle/README-v2.md 的归档规范覆盖同名文件，
 * 并把 synthetic 改为 false、source 改为真实来源；runner 无需改动。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(ROOT, 'lab/fixtures/battle');
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/version.json'), 'utf8'));
const CV = version.configVersion;

/** 5 类 v2 机制的最小契约样例；事件字段顺序即 canonical 顺序。 */
const SCENARIOS = [
  {
    name: 'shield-v2',
    covers: '护盾：BUFF_ADD 追加 shield + hurtType',
    events: [
      { t: 0, type: 'BATTLE_START', configVersion: CV },
      { t: 0, type: 'ROUND_START', round: 1 },
      { t: 1000, type: 'SKILL_CAST', caster: 'p1', targets: 'p1', skillId: 20001 },
      { t: 1000, type: 'BUFF_ADD', src: 'p1', dst: 'p1', buffId: 30001, rounds: 2, shield: 1200, hurtType: 5 },
      { t: 2000, type: 'DAMAGE', src: 'e1', dst: 'p1', value: 500, crit: false, hpAfter: 11500, hurtType: 0 },
      { t: 3000, type: 'BATTLE_END', result: 'WIN' },
    ],
  },
  {
    name: 'energy-v2',
    covers: '能量：v2 新增 ENERGY_CHANGE 事件（unitId/energy/energyDelta/hurtType）',
    events: [
      { t: 0, type: 'BATTLE_START', configVersion: CV },
      { t: 0, type: 'ROUND_START', round: 1 },
      { t: 1000, type: 'SKILL_CAST', caster: 'p1', targets: 'e1', skillId: 20002 },
      { t: 1000, type: 'ENERGY_CHANGE', unitId: 'p1', energy: 30, energyDelta: 30, hurtType: 5 },
      { t: 2000, type: 'DAMAGE', src: 'p1', dst: 'e1', value: 800, crit: false, hpAfter: 9200, hurtType: 0 },
      { t: 3000, type: 'BATTLE_END', result: 'WIN' },
    ],
  },
  {
    name: 'push-bar-v2',
    covers: '行动条：POSITION_SHIFT 追加 barBefore/barAfter/barDeltaPct',
    events: [
      { t: 0, type: 'BATTLE_START', configVersion: CV },
      { t: 0, type: 'ROUND_START', round: 1 },
      { t: 1000, type: 'SKILL_CAST', caster: 'p1', targets: 'p2', skillId: 20003 },
      { t: 1000, type: 'POSITION_SHIFT', src: 'p1', dst: 'p2', barBefore: 0, barAfter: 3000, barDeltaPct: 3000, hurtType: 9 },
      { t: 2000, type: 'BATTLE_END', result: 'WIN' },
    ],
  },
  {
    name: 'swap-pos-v2',
    covers: '换位：POSITION_SHIFT 追加 swappedWith + hurtType=24',
    events: [
      { t: 0, type: 'BATTLE_START', configVersion: CV },
      { t: 0, type: 'ROUND_START', round: 1 },
      { t: 1000, type: 'SKILL_CAST', caster: 'p1', targets: 'p2', skillId: 20004 },
      { t: 1000, type: 'POSITION_SHIFT', src: 'p1', dst: 'p2', swappedWith: 'p2', hurtType: 24 },
      { t: 2000, type: 'BATTLE_END', result: 'WIN' },
    ],
  },
  {
    name: 'stacks-v2',
    covers: '叠层：BUFF_ADD 追加 stacks（>1）',
    events: [
      { t: 0, type: 'BATTLE_START', configVersion: CV },
      { t: 0, type: 'ROUND_START', round: 1 },
      { t: 1000, type: 'SKILL_CAST', caster: 'p1', targets: 'e1', skillId: 20005 },
      { t: 1000, type: 'BUFF_ADD', src: 'p1', dst: 'e1', buffId: 30002, rounds: 3, stacks: 3, hurtType: 5 },
      { t: 2000, type: 'BATTLE_END', result: 'WIN' },
    ],
  },
];

(async () => {
  const { checksumHex } = await import(pathToFileURL(path.join(ROOT, 'app/assets/scripts/battle/BattleChecksum.ts')).href);
  const written = [];
  for (const s of SCENARIOS) {
    const fixture = {
      name: s.name,
      version: 'v2',
      synthetic: true,
      source: 'lab/contract-synthetic（依据 doc/contracts/battle-report-v2.md §2.5；非引擎真实战报）',
      covers: s.covers,
      battleId: `FX_${s.name.toUpperCase()}`,
      configVersion: CV,
      result: 'WIN',
      rounds: 1,
      durationMs: 3000,
      checksum: checksumHex(s.events),
      units: [],
      events: s.events,
    };
    fs.writeFileSync(path.join(OUT, `${s.name}.json`), JSON.stringify(fixture, null, 2) + '\n');
    written.push({ file: `${s.name}.json`, covers: s.covers, checksum: fixture.checksum });
  }
  console.log(`[v2-fixtures] 写入 ${written.length} 份契约合成样例（configVersion=${CV}）`);
  for (const w of written) console.log(`  - ${w.file} ${w.checksum} ${w.covers}`);
})();
