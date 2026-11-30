#!/usr/bin/env node
/* 波 5 Spine 四肢分层批量编排：切件 → 建骨/atlas → 官方 3.8 解析验证 → 批次报告。
 *
 * 用法：node tools/asset-pipeline/spine/batch-spine-limb.cjs --label <name> <roleId>...
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../../..');
const PYTHON = process.env.SPINE_PYTHON || 'C:/Python314/python.exe';
const CUT = path.join(__dirname, 'cut-limbs-full.py');
const BUILD = path.join(__dirname, 'build-spine-limb.cjs');
const VERIFY = path.join(__dirname, 'verify/verify-limb-spine.cjs');
const OUT_ROOT = path.join(ROOT, 'doc/assets/spine-limb');

function run(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd, encoding: 'utf8', windowsHide: true });
  if (r.status !== 0) {
    throw new Error(`${path.basename(cmd)} 失败(${r.status}): ${r.stdout || ''}${r.stderr || ''}`);
  }
  return (r.stdout || '').trim();
}

function main() {
  const argv = process.argv.slice(2);
  const labelIndex = argv.indexOf('--label');
  const label = labelIndex >= 0 ? argv[labelIndex + 1] : 'batch';
  const ids = argv.filter((a, i) => /^\d+$/.test(a) && i !== labelIndex + 1);
  if (!ids.length) {
    console.error('用法: batch-spine-limb.cjs --label <name> <roleId>...');
    process.exit(2);
  }
  const t0 = Date.now();
  const results = [];
  for (const id of ids) {
    const t1 = Date.now();
    run(PYTHON, [CUT, id], ROOT);
    run(process.execPath, [BUILD, id], ROOT);
    const verifyOut = run(process.execPath, [VERIFY, path.join(OUT_ROOT, id)], path.dirname(VERIFY));
    const cutMeta = JSON.parse(fs.readFileSync(path.join(OUT_ROOT, 'pieces', id, 'manifest.json'), 'utf8'));
    const buildMeta = JSON.parse(fs.readFileSync(path.join(OUT_ROOT, id, 'build-meta.json'), 'utf8'));
    results.push({
      roleId: Number(id),
      template: cutMeta.template,
      quality: cutMeta.quality,
      bones: buildMeta.bones,
      slots: buildMeta.slots.length,
      animations: buildMeta.animations,
      verify: verifyOut.split('\n')[0],
      elapsedMs: Date.now() - t1,
    });
  }
  const passedPieces = results.reduce((n, r) => n + r.quality.pass, 0);
  const totalPieces = results.reduce((n, r) => n + r.quality.total, 0);
  const report = {
    label,
    roles: ids.map(Number),
    generatedAt: new Date().toISOString(),
    elapsedMs: Date.now() - t0,
    pieceQuality: { pass: passedPieces, total: totalPieces, rate: passedPieces / totalPieces },
    results,
  };
  const reportFile = path.join(OUT_ROOT, `batch-${label}.json`);
  fs.mkdirSync(OUT_ROOT, { recursive: true });
  fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n', 'utf8');
  console.log(`[batch-limb] ${label}: ${ids.length} 将 / ${passedPieces}/${totalPieces} 件合格 / ${(report.elapsedMs / 1000).toFixed(1)}s`);
  console.log('[batch-limb] 报告 ' + path.relative(ROOT, reportFile));
}
main();
