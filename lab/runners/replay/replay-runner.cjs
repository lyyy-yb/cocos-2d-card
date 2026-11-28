#!/usr/bin/env node
/* replay runner：按事件顺序驱动战报，判定 checksum 与播放收尾状态。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { ROOT, saveReport } = require('../lib/runner-utils.cjs');

const BATTLE = path.join(ROOT, 'lab/fixtures/battle');

function trace(events) {
  const out = { skillCasts: 0, damages: 0, deaths: 0, lastHp: {}, end: false, ordered: true, beatOrder: [] };
  let lastT = -1;
  for (const e of events) {
    if (Number(e.t) < lastT) out.ordered = false;
    lastT = Number(e.t);
    if (e.type === 'SKILL_CAST') {
      out.skillCasts++;
      if (out.beatOrder.length === 0 || out.beatOrder[out.beatOrder.length - 1] !== 'SKILL_CAST') out.beatOrder.push('SKILL_CAST');
    }
    if (e.type === 'DAMAGE') {
      out.damages++;
      out.lastHp[e.dst] = e.hpAfter;
    }
    if (e.type === 'UNIT_DEAD') out.deaths++;
    if (e.type === 'BATTLE_END') out.end = true;
  }
  return out;
}

async function main() {
  const { checksumHex } = await import(pathToFileURL(path.join(ROOT, 'app/assets/scripts/battle/BattleChecksum.ts')).href);
  const files = fs.readdirSync(BATTLE)
    .filter((f) => f.endsWith('.json') && f !== 'source-info.json' && !f.includes('tampered-checksum'))
    .sort();
  const cases = [];
  for (const name of files) {
    const f = JSON.parse(fs.readFileSync(path.join(BATTLE, name), 'utf8'));
    const mustPass = !name.startsWith('tampered-');
    const local = checksumHex(f.events);
    const checksumOk = local === f.checksum;
    const t = trace(f.events);
    const ok = checksumOk === mustPass && t.ordered && t.end && t.skillCasts > 0;
    cases.push({
      fixture: name, battleId: f.battleId, version: f.version, result: f.result,
      events: f.events.length, checksumOk, expectedChecksumOk: mustPass,
      play: t, ok,
      note: f.version === 'v2' ? 'v2 adapter 尚未提供；当前按 v1 动态事件播放' : undefined,
    });
  }
  const result = {
    checkedAt: new Date().toISOString(),
    ok: cases.every((c) => c.ok),
    cases,
    adapter: '直接使用 app/assets/scripts/battle/BattleChecksum.ts 的 checksumHex（与 BattleReportPlayer.verifyChecksum 同一实现）',
    limitation: '当前不加载 Cocos BattleReportPlayer（其参数属性语法需 TS transform + 扩展名解析）；M4 接入 TS loader 后改为直接驱动播放器 skip()。',
    reproduce: 'node lab/runners/replay/replay-runner.cjs',
  };
  const file = saveReport('replay', result);
  for (const c of cases) console.log(`[replay] ${c.ok ? 'OK  ' : 'FAIL'} ${c.fixture} checksumOk=${c.checksumOk} skillCasts=${c.play.skillCasts} end=${c.play.end}`);
  console.log(`[replay] 报告 ${file}`);
  if (!result.ok) process.exit(1);
}

main().catch((e) => { console.error('[replay] FAIL', e); process.exit(1); });
