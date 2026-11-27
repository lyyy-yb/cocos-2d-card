#!/usr/bin/env node
/* Runner 公共工具：报告落盘、稳定序列化、子进程执行。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../../..');
const LATEST = path.join(ROOT, 'lab/reports/latest');
const HISTORY = path.join(ROOT, 'lab/reports/history');

function stamp() {
  return new Date().toISOString().replace(/[:.]/g, '-');
}

function saveReport(name, result) {
  const payload = JSON.stringify(result, null, 2) + '\n';
  fs.mkdirSync(LATEST, { recursive: true });
  fs.writeFileSync(path.join(LATEST, `${name}.json`), payload);
  const dir = path.join(HISTORY, stamp());
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${name}.json`), payload);
  return path.relative(ROOT, path.join(LATEST, `${name}.json`));
}

function stable(value) {
  if (Array.isArray(value)) return value.map(stable);
  if (value && typeof value === 'object') {
    const out = {};
    for (const k of Object.keys(value).sort()) out[k] = stable(value[k]);
    return out;
  }
  return value;
}

function same(a, b) {
  return JSON.stringify(stable(a)) === JSON.stringify(stable(b));
}

function execCapture(cmd, args, cwd) {
  const r = spawnSync(cmd, args, { cwd: cwd || ROOT, encoding: 'utf8', env: { ...process.env, NODE_NO_WARNINGS: '1' } });
  return { status: r.status, stdout: (r.stdout || '').trim(), stderr: (r.stderr || '').trim() };
}

module.exports = { ROOT, saveReport, stable, same, execCapture, stamp };
