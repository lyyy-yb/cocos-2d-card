#!/usr/bin/env node
/* 契约漂移检测：当前源 vs 冻结快照；失败输出可复现命令。 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '../..');
const MANIFEST = path.join(__dirname, 'manifest.json');
const REPORT = path.join(ROOT, 'lab/reports/latest/snapshot-check.json');

function sha256(file) {
  return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}
function reproduce() {
  return 'node lab/contracts/verify-snapshot.cjs';
}

const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
const mismatches = [];
const checked = [];
for (const entry of manifest.files) {
  const abs = path.join(ROOT, entry.path);
  if (!fs.existsSync(abs)) {
    mismatches.push({ path: entry.path, reason: '源文件缺失', expected: entry.sha256, actual: null });
    continue;
  }
  const actual = sha256(abs);
  checked.push({ path: entry.path, kind: entry.kind, sha256: actual });
  if (actual !== entry.sha256) {
    mismatches.push({ path: entry.path, reason: '源文件相对冻结基线发生变化', expected: entry.sha256, actual });
  }
  if (entry.snapshot) {
    const snapAbs = path.join(ROOT, entry.snapshot);
    if (!fs.existsSync(snapAbs) || sha256(snapAbs) !== entry.snapshotSha256) {
      mismatches.push({ path: entry.snapshot, reason: '快照被改动或缺失', expected: entry.snapshotSha256, actual: fs.existsSync(snapAbs) ? sha256(snapAbs) : null });
    }
  }
}

const result = {
  checkedAt: new Date().toISOString(),
  baselineCommit: manifest.baselineCommit,
  checkedFiles: checked.length,
  ok: mismatches.length === 0,
  mismatches,
  reproduce: reproduce(),
};
fs.writeFileSync(REPORT, JSON.stringify(result, null, 2) + '\n');
if (!result.ok) {
  console.error(`[snapshot-check] FAIL ${mismatches.length} 项漂移；报告：lab/reports/latest/snapshot-check.json`);
  for (const m of mismatches) console.error(`  - ${m.path}: ${m.reason}`);
  console.error(`  复现：${reproduce()}`);
  process.exit(1);
}
console.log(`[snapshot-check] OK ${checked.length} 项契约指纹一致`);
