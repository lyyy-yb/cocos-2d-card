#!/usr/bin/env node
/* 发布演练：热更/整包分类、回滚步骤、候选版本质量快照。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, saveReport, execCapture } = require('../lib/runner-utils.cjs');

const MAIN_PREFIXES = [
  'app/assets/scripts/net/',
  'app/assets/scripts/core/',
  'app/assets/scripts/battle/',
  'app/assets/scripts/config/',
  'app/scripts/',
  'app/tools/',
];
const BUNDLE_PREFIXES = ['app/assets/scripts/ui/', 'app/assets/bundles/'];
const GATES = ['snapshot-check', 'checksum', 'negative', 'parity', 'replay', 'gateway-smoke'];

function classify(paths) {
  const blocked = paths.filter((p) => MAIN_PREFIXES.some((prefix) => p.startsWith(prefix)));
  const hot = paths.filter((p) => BUNDLE_PREFIXES.some((prefix) => p.startsWith(prefix)));
  return {
    changed: paths,
    blockedFiles: blocked,
    hotupdatableFiles: hot,
    decision: blocked.length ? 'FULL_PACKAGE_UPDATE' : hot.length ? 'HOT_UPDATE' : 'NO_CHANGE',
  };
}

async function main() {
  const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/version.json'), 'utf8'));
  const head = execCapture('git', ['rev-parse', 'HEAD'], ROOT);
  const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'lab/contracts/manifest.json'), 'utf8'));
  const gateSummary = GATES.map((name) => {
    const p = path.join(ROOT, 'lab/reports/latest', `${name}.json`);
    if (!fs.existsSync(p)) return { name, ok: false, missing: true };
    const j = JSON.parse(fs.readFileSync(p, 'utf8'));
    return { name, ok: !!j.ok, checkedAt: j.checkedAt, missing: false };
  });

  const scenarios = [
    { name: '仅 ui bundle 改动', input: ['app/assets/scripts/ui/LobbyScreen.ts'], expect: 'HOT_UPDATE' },
    { name: '网络主包改动', input: ['app/assets/scripts/net/WebSocketClient.ts'], expect: 'FULL_PACKAGE_UPDATE' },
    { name: '混合改动', input: ['app/assets/scripts/ui/LobbyScreen.ts', 'app/assets/scripts/core/EventBus.ts'], expect: 'FULL_PACKAGE_UPDATE' },
  ].map((s) => ({ ...s, actual: classify(s.input).decision, ok: classify(s.input).decision === s.expect }));

  const toolExists = fs.existsSync(path.join(ROOT, 'app/tools/gen-hotupdate-manifest.cjs'));

  // 归档的 CDN E2E 证据：由 2c 实测后落盘，runner 只消费、不重新联网。
  const e2ePath = path.join(ROOT, 'lab/fixtures/release/cdn-hotupdate-e2e.json');
  const cdnManifestPath = path.join(ROOT, 'lab/fixtures/release/cdn-hotupdate-manifest.json');
  let cdnE2E = { status: 'NO_DATA' };
  if (fs.existsSync(e2ePath) && fs.existsSync(cdnManifestPath)) {
    const j = JSON.parse(fs.readFileSync(e2ePath, 'utf8'));
    const m = JSON.parse(fs.readFileSync(cdnManifestPath, 'utf8'));
    cdnE2E = {
      status: j.numFailedTests === 0 && j.numPassedTests === j.numTotalTests ? 'PASS' : 'FAIL',
      passed: j.numPassedTests, total: j.numTotalTests,
      manifestVersion: m.version, manifestFiles: Object.keys(m.files || {}).length,
      totalSize: m.totalSize,
      reproduce: 'cd app && CDN_E2E=1 npx vitest run tests/hotupdater-cdn.e2e.test.ts --reporter=json --outputFile=/tmp/hot-e2e.json',
      evidence: 'lab/fixtures/release/cdn-hotupdate-e2e.json',
    };
  }

  const infraCandidates = [
    path.join(ROOT, 'docs/infra/服务器.md'),
    path.join(ROOT, '..', 'docs/infra/服务器.md'),
  ];
  const infraPath = infraCandidates.find((p) => fs.existsSync(p));
  const infra = infraPath ? fs.readFileSync(infraPath, 'utf8') : '';
  const cdn = infra.includes('8090') ? 'http://8.145.55.171:8090（文档口径）' : '未在服务器文档中定位';
  const rollbackSteps = [
    '保留上一版本 bundle 目录（0b-2 口径）',
    '回滚时把 CDN manifest 指回上一 version.manifest',
    '客户端校验失败则清缓存重下；主包变化必须整包更新',
  ];

  const result = {
    checkedAt: new Date().toISOString(),
    ok: scenarios.every((s) => s.ok) && toolExists,
    candidate: {
      commit: head.status === 0 ? head.stdout.trim() : 'UNKNOWN',
      branch: head.status === 0 ? execCapture('git', ['rev-parse', '--abbrev-ref', 'HEAD'], ROOT).stdout.trim() : 'UNKNOWN',
      configVersion: version.configVersion,
      clientVersion: version.clientVersion,
      sqlVersion: version.sqlVersion,
    },
    contractFingerprints: manifest.files.length,
    gateSummary,
    hotupdateDrill: { scenarios, mainPrefixes: MAIN_PREFIXES, bundlePrefixes: BUNDLE_PREFIXES, manifestToolExists: toolExists },
    cdnE2E,
    cdn,
    rollbackSteps,
    knownIssues: [
      '客户端 web-mobile / Android 实际构建未在本演练中执行（Cocos 3.8.8 CLI 需编辑器环境）。',
      '路径分类演练不上传 CDN；cdnE2E 是实验室对已发布 manifest 的独立验收，真正写入由 Claude W2 负责。',
      '客户端 12 单位 60FPS 数据仍为 NO_DATA，等 Claude B4 采样回传。',
    ],
    reproduce: 'node lab/runners/release/release-runner.cjs',
  };
  const file = saveReport('release-snapshot', result);
  for (const s of scenarios) console.log(`[release] ${s.ok ? 'OK  ' : 'FAIL'} ${s.name} -> ${s.actual}`);
  console.log(`[release] manifestTool=${toolExists} CDN=${cdn}`);
  console.log(`[release] 报告 ${file}`);
  if (!result.ok) process.exit(1);
}

main().catch((e) => { console.error('[release] FAIL', e); process.exit(1); });
