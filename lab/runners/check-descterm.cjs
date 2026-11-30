#!/usr/bin/env node
/**
 * 波 4 descTerm 联调门禁。
 *
 * 静态（必跑）：commercial.json 17 行的 descTerm 必须指向 term.json 里存在的词条，
 *   且 18801~18810 的文案确实不是空串——词条缺行 / 导表漏列会让客户端拿到空描述。
 * 动态（可选）：设置 LAB_WAVE4_BASE_URL 且服务端支付开关已开时，
 *   GET /api/commercial/products 的 items 必须逐行回传与配置一致的 descTerm。
 *   没带 token 时会自动游客登录；返回 40300 视为生产常态（支付未开），跳过动态断言。
 *
 * 用法：node lab/runners/check-descterm.cjs
 *      LAB_WAVE4_BASE_URL=http://127.0.0.1:8081 node lab/runners/check-descterm.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const cases = [];
const check = (name, ok, detail) => cases.push({ name, ok: !!ok, detail });

const read = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const commercial = read('shared-config/commercial.json').rows;
const terms = new Map(read('shared-config/term.json').rows.map((r) => [r.id, r]));

check('commercial.json 非空且每行带 descTerm', commercial.length > 0
  && commercial.every((r) => Number.isInteger(r.descTerm) && r.descTerm > 0),
`${commercial.length} 行，缺 descTerm ${commercial.filter((r) => !r.descTerm).map((r) => r.id).join(',') || '无'}`);

const missing = commercial.filter((r) => !terms.has(r.descTerm)).map((r) => `${r.id}→${r.descTerm}`);
check('descTerm 词条全部存在 term.json', missing.length === 0, missing.join(',') || '全部命中');

const empty = commercial.filter((r) => !(terms.get(r.descTerm)?.zh || '').trim())
  .map((r) => `${r.id}→${r.descTerm}`);
check('descTerm 文案非空', empty.length === 0, empty.join(',') || '全部非空');

const expected = new Map(commercial.map((r) => [r.id, r.descTerm]));

async function live(base) {
  const login = await (await fetch(`${base}/api/auth/login`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{"guest":true}',
  })).json();
  const res = await (await fetch(`${base}/api/commercial/products`, {
    headers: { 'X-Auth-Token': login.token },
  })).json();
  if (res.code === 40300) {
    check('live products 支付关闭时 40300（生产常态）', true, res.msg);
    return;
  }
  check('live products code=0', res.code === 0, `code=${res.code} ${res.msg || ''}`);
  const items = res.data?.items ?? [];
  check('live products 17 行', items.length === expected.size, `实际 ${items.length} 行`);
  const wrong = items.filter((i) => i.descTerm !== expected.get(i.id))
    .map((i) => `${i.id}: 期望 ${expected.get(i.id)} 实际 ${i.descTerm}`);
  check('live products descTerm 逐行一致', wrong.length === 0, wrong.join('; ') || '全部一致');
}

async function main() {
  const base = process.env.LAB_WAVE4_BASE_URL;
  if (base) {
    try { await live(base.replace(/\/+$/, '')); }
    catch (e) { check('live products 可访问', false, e.message); }
  }
  const ok = cases.every((c) => c.ok);
  saveReport('check-descterm', { checkedAt: new Date().toISOString(), kind: 'descterm', ok,
    live: base || null, cases, reproduce: 'node lab/runners/check-descterm.cjs' });
  for (const c of cases) console.log(`[descTerm] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}${c.detail ? ' — ' + c.detail : ''}`);
  if (!ok) process.exit(1);
  console.log('[descTerm] 全部通过');
}
main();
