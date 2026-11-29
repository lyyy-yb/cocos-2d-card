#!/usr/bin/env node
/**
 * 波 2 并发/幂等负向 runner。
 *
 * 契约级（默认，零依赖）：校验每条用例的字段、rid 唯一性、不变量声明与配置引用；
 * 实连级（LAB_WAVE2_BASE_URL=http://host:port）：对 arena/mail 重放同一 rid，
 * 两次响应必须逐字段等价（stable 序列化），否则幂等失败。
 *
 * 用法：node lab/runners/wave2-negative/wave2-negative-runner.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, saveReport, stable, same } = require('../lib/runner-utils.cjs');

const CASES = JSON.parse(fs.readFileSync(
  path.join(ROOT, 'lab/fixtures/wave2-negative/cases.json'), 'utf8')).cases;
const configCache = new Map();
const loadConfig = (file) => {
  if (!configCache.has(file)) {
    configCache.set(file, JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', file), 'utf8')));
  }
  return configCache.get(file);
};

const checks = [];
const rids = new Set();

for (const c of CASES) {
  const at = c.id;
  if (!c.endpoint || !c.method) checks.push({ at, ok: false, why: '缺 endpoint/method' });
  if (!c.expect || Object.keys(c.expect).length === 0) checks.push({ at, ok: false, why: '缺不变量声明' });
  if (c.rid) {
    if (rids.has(c.rid)) checks.push({ at, ok: false, why: `rid 重复：${c.rid}` });
    rids.add(c.rid);
    if (!(c.repeat >= 2)) checks.push({ at, ok: false, why: '幂等用例 repeat 必须 >= 2' });
  }
  const rel = c.relatedConfig;
  if (!rel || !rel.file || !Array.isArray(rel.fields) || rel.fields.length === 0) {
    checks.push({ at, ok: false, why: '缺 relatedConfig' });
    continue;
  }
  let cfg;
  try {
    cfg = loadConfig(rel.file);
  } catch {
    checks.push({ at, ok: false, why: `配置不存在：${rel.file}` });
    continue;
  }
  const keys = new Set(cfg.rows.flatMap((r) => Object.keys(r)));
  for (const field of rel.fields) {
    if (!keys.has(field)) checks.push({ at, ok: false, why: `${rel.file} 缺字段 ${field}` });
  }
  checks.push({ at, ok: true, why: '契约级用例通过' });
}

async function replayLive() {
  const base = process.env.LAB_WAVE2_BASE_URL;
  if (!base) return [];
  const live = [];
  for (const c of CASES.filter((x) => x.rid)) {
    try {
      const responses = [];
      for (let i = 0; i < c.repeat; i++) {
        const res = await fetch(base.replace(/\/$/, '') + c.endpoint, {
          method: c.method,
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ rid: c.rid }),
        });
        responses.push({ status: res.status, body: await res.json() });
      }
      const ok = responses.every((r) => same(r, responses[0]));
      live.push({ at: c.id, ok, detail: ok ? '重放逐字段等价' : '重放结果不一致' });
    } catch (e) {
      live.push({ at: c.id, ok: false, detail: '请求失败：' + e.message });
    }
  }
  return live;
}

(async () => {
  const live = await replayLive();
  const all = [...checks, ...live];
  const result = {
    checkedAt: new Date().toISOString(),
    mode: process.env.LAB_WAVE2_BASE_URL ? 'contract+live' : 'contract-only',
    ok: all.every((c) => c.ok),
    cases: CASES.map((c) => c.id),
    checks: all,
    reproduce: 'node lab/runners/wave2-negative/wave2-negative-runner.cjs',
  };
  const file = saveReport('wave2-negative', result);
  for (const c of all) console.log(`[wave2-negative] ${c.ok ? 'OK  ' : 'FAIL'} ${c.at} ${c.why || c.detail || ''}`);
  console.log(`[wave2-negative] 报告 ${file}（${result.mode}）`);
  if (!result.ok) process.exit(1);
})().catch((e) => { console.error('[wave2-negative] FAIL', e); process.exit(1); });
