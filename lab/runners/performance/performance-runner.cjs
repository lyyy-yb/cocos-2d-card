#!/usr/bin/env node
/* 性能采样：实验室可测部分（checksum 计算）+ 外部性能数据模板校验。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { ROOT, saveReport } = require('../lib/runner-utils.cjs');

const BATTLE = path.join(ROOT, 'lab/fixtures/battle');
const CLIENT_DATA = path.join(ROOT, 'lab/fixtures/performance/client-perf.json');
const BUDGET = { fps: 60, p95FrameMs: 16.7, drawCalls: 80, jsHeapMb: 128 };

function percentile(values, p) {
  const a = [...values].sort((x, y) => x - y);
  return a[Math.min(a.length - 1, Math.floor(a.length * p))];
}

async function main() {
  const { checksumHex } = await import(pathToFileURL(path.join(ROOT, 'app/assets/scripts/battle/BattleChecksum.ts')).href);
  const names = fs.readdirSync(BATTLE).filter((f) => f.endsWith('.json')
    && (f.startsWith('win-v1') || f.startsWith('lose-v1') || f.startsWith('multi-target') || f.endsWith('-v2.json')));
  const v1Names = names.filter((f) => !f.endsWith('-v2.json'));
  const v2Names = names.filter((f) => f.endsWith('-v2.json'));
  const files = names.map((f) => JSON.parse(fs.readFileSync(path.join(BATTLE, f), 'utf8')));
  const samples = [];
  for (let round = 0; round < 50; round++) {
    for (const f of files) {
      const t0 = performance.now();
      checksumHex(f.events);
      samples.push(performance.now() - t0);
    }
  }
  const sum = samples.reduce((a, b) => a + b, 0);
  const labPerf = {
    scene: 'checksumHex over battle fixtures（v1 + v2 扩展事件）',
    fixtures: names,
    v1Count: v1Names.length,
    v2Count: v2Names.length,
    iterations: samples.length,
    avgMs: Number((sum / samples.length).toFixed(4)),
    p95Ms: Number(percentile(samples, 0.95).toFixed(4)),
    maxMs: Number(Math.max(...samples).toFixed(4)),
    note: 'v2 样例当前为契约合成（synthetic=true）；真实战报到位后自动纳入，不改动 runner。',
  };

  let client = null;
  let clientVerdict = 'NO_DATA';
  if (fs.existsSync(CLIENT_DATA)) {
    client = JSON.parse(fs.readFileSync(CLIENT_DATA, 'utf8'));
    const violations = [];
    if (client.fps < BUDGET.fps) violations.push('fps');
    if (client.p95FrameMs > BUDGET.p95FrameMs) violations.push('p95FrameMs');
    if (client.drawCalls > BUDGET.drawCalls) violations.push('drawCalls');
    if (client.jsHeapMb > BUDGET.jsHeapMb) violations.push('jsHeapMb');
    clientVerdict = violations.length ? `FAIL:${violations.join(',')}` : 'PASS';
  }

  const serverBenchDir = path.join(ROOT, 'serve/build');
  const serverFiles = fs.existsSync(serverBenchDir)
    ? fs.readdirSync(serverBenchDir).filter((f) => /bench|perf/i.test(f) && f.endsWith('.json'))
    : [];
  const result = {
    checkedAt: new Date().toISOString(),
    ok: true,
    note: 'ok=true 表示演练与采样完成，不代表游戏性能达标；客户端数据未到位时 verdict=NO_DATA。',
    labPerf,
    clientPerf: { data: client, budget: BUDGET, verdict: clientVerdict, expectedPath: 'lab/fixtures/performance/client-perf.json' },
    serverPerf: { files: serverFiles, note: '读取 MiniMax 的 benchmark 产物；当前未发现则留空，不伪造数据。' },
    reproduce: 'node lab/runners/performance/performance-runner.cjs',
  };
  const file = saveReport('performance', result);
  console.log(`[performance] checksum avg=${labPerf.avgMs}ms p95=${labPerf.p95Ms}ms n=${labPerf.iterations}`);
  console.log(`[performance] 客户端数据 verdict=${clientVerdict}；服务端 bench 文件=${serverFiles.length}`);
  console.log(`[performance] 报告 ${file}`);
}

main().catch((e) => { console.error('[performance] FAIL', e); process.exit(1); });
