#!/usr/bin/env node
/* 实验室全套：按依赖顺序跑所有 runner，任一失败 exit 1。 */
'use strict';
const { ROOT, saveReport, execCapture } = require('./lib/runner-utils.cjs');

const runners = [
  ['checksum', 'lab/runners/checksum/checksum-runner.cjs'],
  ['negative', 'lab/runners/negative/negative-runner.cjs'],
  ['parity', 'lab/runners/parity/parity-runner.cjs'],
  ['replay', 'lab/runners/replay/replay-runner.cjs'],
  ['performance', 'lab/runners/performance/performance-runner.cjs'],
  ['release', 'lab/runners/release/release-runner.cjs'],
  ['wave1-balance', 'lab/runners/wave1-balance/wave1-balance-runner.cjs'],
  ['check-wave2-content', 'lab/runners/check-wave2-content.cjs'],
  ['wave2-negative', 'lab/runners/wave2-negative/wave2-negative-runner.cjs'],
  ['check-wave2b-content', 'lab/runners/check-wave2b-content.cjs'],
  ['check-wave25-plan', 'lab/runners/check-wave25-plan.cjs'],
  ['check-wave3-content', 'lab/runners/check-wave3-content.cjs'],
  ['check-wave3b-mainline', 'lab/runners/check-wave3b-mainline.cjs'],
  ['check-wave3b-content', 'lab/runners/check-wave3b-content.cjs'],
  ['check-walls', 'lab/runners/check-walls.cjs'],
  ['check-descterm', 'lab/runners/check-descterm.cjs'],
  ['check-wave4b-content', 'lab/runners/check-wave4b-content.cjs'],
  ['check-chat-content', 'lab/runners/check-chat-content.cjs'],
  ['check-wave6-content', 'lab/runners/check-wave6-content.cjs'],
];

const results = [];
for (const [name, script] of runners) {
  const started = Date.now();
  const r = execCapture(process.execPath, [script], ROOT);
  const ok = r.status === 0;
  results.push({ name, script, ok, status: r.status, durationMs: Date.now() - started, tail: (r.stdout || r.stderr).split('\n').slice(-3) });
  console.log(`[run-all] ${ok ? 'OK  ' : 'FAIL'} ${name} (${Date.now() - started}ms)`);
  if (!ok) {
    console.error(`[run-all] ${name} 失败输出：\n${r.stdout}\n${r.stderr}`);
  }
}

const result = {
  checkedAt: new Date().toISOString(),
  ok: results.every((r) => r.ok),
  results,
  reproduce: 'node lab/runners/run-all.cjs',
};
saveReport('all', result);
if (!result.ok) process.exit(1);
console.log('[run-all] 全部通过；报告 lab/reports/latest/all.json');
