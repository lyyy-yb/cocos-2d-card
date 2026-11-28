#!/usr/bin/env node
/* replay runner：按事件顺序驱动战报，判定 checksum 与播放收尾状态。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { ROOT, saveReport } = require('../lib/runner-utils.cjs');
const v2 = require('../lib/v2-events.cjs');

const BATTLE = path.join(ROOT, 'lab/fixtures/battle');

function trace(events) {
  const out = { skillCasts: 0, damages: 0, deaths: 0, lastHp: {}, end: false, ordered: true, beatOrder: [], v2Events: 0 };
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
    if (e.type === 'ENERGY_CHANGE') out.v2Events++;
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
    const contractProblems = mustPass ? v2.validate(f.events) : [];
    const coverage = mustPass ? v2.coverage(f.events) : null;
    const ok = checksumOk === mustPass && t.ordered && t.end && t.skillCasts > 0
      && contractProblems.length === 0;
    cases.push({
      fixture: name, battleId: f.battleId, version: f.version, result: f.result,
      source: f.source || null, synthetic: f.synthetic === true, covers: f.covers || null,
      events: f.events.length, checksumOk, expectedChecksumOk: mustPass,
      play: t, contractProblems, coverage, ok,
    });
  }
  const v2Cases = cases.filter((c) => c.version === 'v2' && c.ok);
  const mechanismCoverage = {};
  for (const key of Object.keys(v2.MECHANISMS)) {
    mechanismCoverage[key] = v2Cases.reduce((n, c) => n + (c.coverage?.[key] || 0), 0);
  }

  // 负向：校验器必须真能抓出 v2 契约违规，否则覆盖度只是空跑。
  const negativeChecks = [
    { name: 'ENERGY_CHANGE hurtType 必须为 5', events: [{ t: 1, type: 'ENERGY_CHANGE', unitId: 'p1', energy: 30, energyDelta: 30, hurtType: 4 }] },
    { name: 'shield 不允许出现在 DAMAGE', events: [{ t: 1, type: 'DAMAGE', shield: 100 }] },
    { name: '未知事件类型被拒', events: [{ t: 1, type: 'MYSTERY' }] },
    { name: 't 回退被拒', events: [{ t: 5, type: 'BATTLE_START' }, { t: 3, type: 'BATTLE_END' }] },
  ].map((n) => ({ name: n.name, detected: v2.validate(n.events).length > 0, ok: v2.validate(n.events).length > 0 }));
  const controlOk = v2.validate([{ t: 1, type: 'ENERGY_CHANGE', unitId: 'p1', energy: 30, energyDelta: 30, hurtType: 5 }]).length === 0;
  negativeChecks.push({ name: '合法 v2 事件通过', ok: controlOk });

  const result = {
    checkedAt: new Date().toISOString(),
    ok: cases.every((c) => c.ok) && negativeChecks.every((n) => n.ok),
    cases,
    v2MechanismCoverage: mechanismCoverage,
    v2NegativeChecks: negativeChecks,
    v2Note: '合成样例只验证契约识别，不证明引擎正确；MiniMax 真实战报到位后按 lab/fixtures/battle/README-v2.md 归档。',
    adapter: '直接使用 app/assets/scripts/battle/BattleChecksum.ts 的 checksumHex（与 BattleReportPlayer.verifyChecksum 同一实现）；v2 事件按 doc/contracts/battle-report-v2.md §2.5 校验词表与字段集。',
    limitation: '当前不加载 Cocos BattleReportPlayer（其参数属性语法需 TS transform + 扩展名解析）；M4 接入 TS loader 后改为直接驱动播放器 skip()。',
    reproduce: 'node lab/runners/replay/replay-runner.cjs',
  };
  const file = saveReport('replay', result);
  for (const c of cases) console.log(`[replay] ${c.ok ? 'OK  ' : 'FAIL'} ${c.fixture} checksumOk=${c.checksumOk} skillCasts=${c.play.skillCasts} end=${c.play.end}${c.version === 'v2' ? ' v2' : ''}`);
  console.log(`[replay] 报告 ${file}`);
  if (!result.ok) process.exit(1);
}

main().catch((e) => { console.error('[replay] FAIL', e); process.exit(1); });
