#!/usr/bin/env node
/* 生成契约快照指纹。只读取业务目录，不修改任何业务文件。 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '../..');
const OUT = path.join(__dirname, 'manifest.json');

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function listProto() {
  return fs.readdirSync(path.join(ROOT, 'protocol'))
    .filter((f) => f.endsWith('.proto'))
    .sort();
}

const sourceFiles = [
  ...listProto().map((f) => ({ kind: 'proto', path: `protocol/${f}` })),
  { kind: 'generated-ts', path: 'protocol/ts/net.js' },
  { kind: 'generated-ts', path: 'protocol/ts/net.d.ts' },
  { kind: 'client-contract', path: 'app/assets/scripts/net/codec/Codec.ts' },
  { kind: 'client-contract', path: 'app/assets/scripts/net/protocol/Cmd.ts' },
  { kind: 'client-contract', path: 'app/assets/scripts/battle/BattleChecksum.ts' },
  { kind: 'contract-table', path: 'doc/reports/0a-5-cmd-分配表.md' },
  { kind: 'version', path: 'shared-config/version.json' },
];

const files = sourceFiles.map(({ kind, path: rel }) => {
  const abs = path.join(ROOT, rel);
  if (!fs.existsSync(abs)) {
    throw new Error(`契约源文件缺失: ${rel}`);
  }
  const snapshotRel = kind === 'proto' ? `lab/contracts/proto-snapshot/${path.basename(rel)}`
    : kind === 'generated-ts' ? `lab/contracts/generated/ts/${path.basename(rel)}`
    : null;
  const entry = { kind, path: rel, sha256: sha256(abs), bytes: fs.statSync(abs).size };
  if (snapshotRel && fs.existsSync(path.join(ROOT, snapshotRel))) {
    entry.snapshot = snapshotRel;
    entry.snapshotSha256 = sha256(path.join(ROOT, snapshotRel));
    entry.snapshotMatches = entry.sha256 === entry.snapshotSha256;
  }
  return entry;
});

const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, 'baseline.json'), 'utf8'));
const version = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/version.json'), 'utf8'));

const manifest = {
  generatedAt: new Date().toISOString(),
  generator: 'lab/contracts/generate-manifest.cjs',
  baselineCommit: baseline.lab.baselineCommit,
  baselineRef: baseline.lab.baselineRef,
  configVersion: version.configVersion,
  files,
};
fs.writeFileSync(OUT, JSON.stringify(manifest, null, 2) + '\n');
console.log(`[manifest] 写入 ${path.relative(ROOT, OUT)}：${files.length} 项契约指纹`);
const drift = files.filter((f) => f.snapshot && !f.snapshotMatches);
if (drift.length) {
  console.error(`[manifest] 快照与源不一致：${drift.map((f) => f.path).join(', ')}`);
  process.exit(1);
}
