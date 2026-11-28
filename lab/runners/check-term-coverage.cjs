#!/usr/bin/env node
/**
 * 词条覆盖校验：所有配置表/fixtures 引用的 termId 必须能在 term.json 解析。
 * 收尾任务：主线任务 [词条100] 缺口。
 *
 * 用法：node lab/runners/check-term-coverage.cjs
 * 退出码：0 = 全覆盖；1 = 存在未解析引用。
 */
'use strict';

const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..');
const TERM = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/term.json'), 'utf8'));
const TERM_EXTRA = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/term-wave1.json'), 'utf8'));
const termIds = new Set([...TERM.rows, ...TERM_EXTRA.rows].map((r) => r.id));

// 只扫描配置表与 fixtures；跳过带 [词条N] 兜底展示的测试断言文件。
const SCAN_DIRS = [
  path.join(ROOT, 'shared-config'),
  path.join(ROOT, 'lab/fixtures'),
];
const TERM_REF_RE = /"(?:descTerm|nameTerm|titleTerm|termId|iconTerm)"\s*:\s*(\d+)/g;

const missing = [];

function walk(dir) {
  for (const name of fs.readdirSync(dir)) {
    const p = path.join(dir, name);
    const st = fs.statSync(p);
    if (st.isDirectory()) {
      walk(p);
    } else if (name.endsWith('.json')) {
      const s = fs.readFileSync(p, 'utf8');
      let m;
      while ((m = TERM_REF_RE.exec(s)) !== null) {
        const id = Number(m[1]);
        if (!termIds.has(id)) {
          missing.push({ file: path.relative(ROOT, p), termId: id });
        }
      }
    }
  }
}

SCAN_DIRS.forEach(walk);

const uniq = [...new Map(missing.map((m) => [`${m.file}:${m.termId}`, m])).values()];
if (uniq.length) {
  console.error('[词条覆盖][FAIL] 未解析引用 ' + uniq.length + ' 处：');
  uniq.forEach((m) => console.error('  ' + m.file + ' → termId=' + m.termId));
  process.exit(1);
}
console.log('[词条覆盖][OK] term.json ' + termIds.size + ' 条，配置/fixtures 全部 termId 可解析');
