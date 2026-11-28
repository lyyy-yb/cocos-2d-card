#!/usr/bin/env node
/* negative runner：篡改样本必须失败；原样本必须通过（防止校验器空跑）。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { ROOT, saveReport } = require('../lib/runner-utils.cjs');

const BATTLE = path.join(ROOT, 'lab/fixtures/battle');

async function main() {
  const { checksumHex } = await import(pathToFileURL(path.join(ROOT, 'app/assets/scripts/battle/BattleChecksum.ts')).href);
  const base = JSON.parse(fs.readFileSync(path.join(BATTLE, 'win-v1.json'), 'utf8'));
  const cases = [];

  const tamperedFiles = fs.readdirSync(BATTLE).filter((f) => f.startsWith('tampered-') && f.endsWith('.json')).sort();
  for (const name of tamperedFiles) {
    const f = JSON.parse(fs.readFileSync(path.join(BATTLE, name), 'utf8'));
    const actual = checksumHex(f.events);
    cases.push({ name, kind: 'fixture', mustFail: true, expected: f.checksum, actual, ok: actual !== f.checksum });
  }

  const mutations = [
    { name: '伤害 +1', apply: (r) => { r.events.find((e) => e.type === 'DAMAGE').value += 1; } },
    { name: '删掉一条事件', apply: (r) => { r.events.splice(4, 1); } },
    { name: '交换事件顺序', apply: (r) => { [r.events[2], r.events[3]] = [r.events[3], r.events[2]]; } },
    { name: '字段顺序反转', apply: (r) => {
      const e = r.events[3];
      const copy = {};
      for (const k of Object.keys(e).reverse()) copy[k] = e[k];
      r.events[3] = copy;
    } },
  ];
  for (const m of mutations) {
    const copy = JSON.parse(JSON.stringify(base));
    m.apply(copy);
    const actual = checksumHex(copy.events);
    cases.push({ name: m.name, kind: 'in-memory', mustFail: true, expected: base.checksum, actual, ok: actual !== base.checksum });
  }
  cases.push({
    name: '原样本仍然通过', kind: 'control', mustFail: false,
    expected: base.checksum, actual: checksumHex(base.events),
    ok: checksumHex(base.events) === base.checksum,
  });

  const result = {
    checkedAt: new Date().toISOString(),
    ok: cases.every((c) => c.ok),
    cases,
    reproduce: 'node lab/runners/negative/negative-runner.cjs',
  };
  const file = saveReport('negative', result);
  for (const c of cases) console.log(`[negative] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
  console.log(`[negative] 报告 ${file}`);
  if (!result.ok) process.exit(1);
}

main().catch((e) => { console.error('[negative] FAIL', e); process.exit(1); });
