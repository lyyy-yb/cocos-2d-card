#!/usr/bin/env node
/**
 * 墙位结构门禁（波 3c 新增）。
 *
 * 背景：墙位由 stage.json 的 wall:true 显式声明（服务端 AcceptanceTest 显式声明完全覆盖旧公式）。
 * 内容线漏标一道墙不会报错——那道墙会静默退出验收基线。中期验收实测出过一次：
 * stage.xlsx 没有 wall 列，验收一直走旧公式回退，603/803 被当成墙跑绿。
 *
 * 本门禁做纯结构检查（不跑战斗）：
 *   1. stage.json 的 wall=true 集合 == {203,403,703,1003,1203,1503}（波 3c 四墙 + 波 6 两墙）；
 *   2. 每行 wall 字段显式存在（不许靠缺省 false 混过去——Excel 往返时缺列会静默丢字段）；
 *   3. config-excel/stage.xlsx 有 wall 列且四行真值、其余假值（Excel 才是策划的输入源）；
 *   4. 每道墙都是本章最后一关（与服务端 ConfigValidator.validateStages 同口径）。
 *
 * 用法：node lab/runners/check-walls.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

// 墙位清单显式维护（波 3c：203/403/703/1003；波 6 追加 1203/1503）。
// 加墙必须同步改这里、check-wave3b-mainline.cjs 与服务端 AcceptanceTest 的 wall-index 枚举。
const EXPECTED_WALLS = [203, 403, 703, 1003, 1203, 1503];

const cases = [];
const check = (name, ok, detail) => cases.push({ name, ok: !!ok, detail });

const stage = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/stage.json'), 'utf8'));
const rows = stage.rows;

// --- 1. wall=true 集合 ----------------------------------------------------
const declared = rows.filter((r) => r.wall === true).map((r) => r.id).sort((a, b) => a - b);
check('wall=true 集合与显式清单一致',
  JSON.stringify(declared) === JSON.stringify(EXPECTED_WALLS),
  `实际 ${declared.join(',') || '（空）'}`);

// --- 2. 每行 wall 字段显式存在且为布尔 -------------------------------------
const missing = rows.filter((r) => typeof r.wall !== 'boolean').map((r) => r.id);
check(`全部 ${rows.length} 行 wall 字段显式为布尔`, missing.length === 0,
  missing.length ? `缺字段行 ${missing.join(',')}` : '显式声明是完全覆盖，缺省=false 会静默漏墙');

// --- 3. stage.xlsx 有 wall 列 ----------------------------------------------
// Excel 是策划的输入源：列不在 xlsx 里，改 json 也会在下次导表时被抹掉。
const XLSX = path.join(ROOT, 'config-excel', 'stage.xlsx');
check('config-excel/stage.xlsx 存在', fs.existsSync(XLSX), XLSX);
if (fs.existsSync(XLSX)) {
  const zip = fs.readFileSync(XLSX);
  const zlib = require('zlib');
  const entries = [];
  let eocd = -1;
  for (let i = zip.length - 22; i >= 0 && i >= zip.length - 22 - 65536; i--) {
    if (zip.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  check('stage.xlsx zip 中央目录可定位', eocd >= 0, 'EOCD 签名');
  if (eocd >= 0) {
    const count = zip.readUInt16LE(eocd + 10);
    let p = zip.readUInt32LE(eocd + 16);
    for (let n = 0; n < count; n++) {
      if (zip.readUInt32LE(p) !== 0x02014b50) break;
      const method = zip.readUInt16LE(p + 10);
      const sizeC = zip.readUInt32LE(p + 20);
      const sizeU = zip.readUInt32LE(p + 24);
      const nameLen = zip.readUInt16LE(p + 28);
      const extraLen = zip.readUInt16LE(p + 30);
      const commentLen = zip.readUInt16LE(p + 32);
      const localOff = zip.readUInt32LE(p + 42);
      const name = zip.slice(p + 46, p + 46 + nameLen).toString('utf8');
      // 本地头：名字长度/额外字段长度可能与中央目录不同，需按本地头重算数据起点
      const localNameLen = zip.readUInt16LE(localOff + 26);
      const localExtraLen = zip.readUInt16LE(localOff + 28);
      entries.push({ name, method, sizeC, sizeU,
        dataStart: localOff + 30 + localNameLen + localExtraLen });
      p += 46 + nameLen + extraLen + commentLen;
    }
  }
  const readEntry = (name) => {
    const e = entries.find((x) => x.name === name);
    if (!e) return null;
    const raw = zip.slice(e.dataStart, e.dataStart + (e.method === 0 ? e.sizeU : e.sizeC));
    return e.method === 0 ? raw : zlib.inflateRawSync(raw);
  };
  const shared = [];
  const ss = readEntry('xl/sharedStrings.xml');
  if (ss) {
    const text = ss.toString('utf8');
    for (const m of text.matchAll(/<si>(?:.*?)<\/si>/gs)) {
      const ts = [...m[0].matchAll(/<t[^>]*>(.*?)<\/t>/gs)].map((x) => x[1]).join('');
      shared.push(ts);
    }
  }
  const sheet = readEntry('xl/worksheets/sheet1.xml');
  check('stage.xlsx 可读出 sheet1', !!sheet, 'zip 条目 xl/worksheets/sheet1.xml');
  if (sheet) {
    const text = sheet.toString('utf8');
    const firstRow = text.match(/<row[^>]*r="1"[^>]*>([\s\S]*?)<\/row>/);
    check('stage.xlsx 表头行可解析', !!firstRow, '');
    if (firstRow) {
      // 逐个 <c ...> 标签解析：先取完整属性串再拆 r / t，避免属性顺序与 s="n" 干扰
      const headers = [];
      // 兼容两种 xlsx 写法：Excel 原表用 sharedStrings(t="s")，
      // openpyxl 回写后表头变 inlineStr(<is><t>…)，两种都要能读。
      for (const m of firstRow[1].matchAll(/<c\s+([^>]+)>[\s\S]*?<\/c>/g)) {
        const attrs = Object.fromEntries([...m[1].matchAll(/(\w+)="([^"]*)"/g)].map((x) => [x[1], x[2]]));
        const col = attrs.r.replace(/\d+$/, '');
        const v = /<v>([\s\S]*?)<\/v>/.exec(m[0]);
        let value = attrs.t === 's' && v ? shared[Number(v[1])] : (v ? v[1] : '');
        if (attrs.t === 'inlineStr') {
          const is = /<is>([\s\S]*?)<\/is>/.exec(m[0]);
          value = is ? [...is[1].matchAll(/<t[^>]*>([\s\S]*?)<\/t>/gs)].map((x) => x[1]).join('') : '';
        }
        headers.push({ col, value });
      }
      const headerNames = headers.map((h) => h.value);
      check('stage.xlsx 含 wall 列', headerNames.includes('wall'),
        `表头 ${headerNames.join('/')}`);
      // 找到 wall 列号，校验四行真值
      if (headerNames.includes('wall')) {
        const colLetter = headers[headerNames.indexOf('wall')].col;
        // 单列字母足够（表不到 26 列）
        const boolByCell = new Map();
        for (const m of text.matchAll(new RegExp(`<c r="${colLetter}(\\d+)"[^>]*?t="b"[^>]*?>(?:<v>(\\d))<\\/v>`, 'g'))) {
          boolByCell.set(Number(m[1]), m[2] === '1');
        }
        // 行号：表头占第 1 行，数据从第 2 行起； stage.json 行序 == xlsx 行序
        const mismatches = [];
        rows.forEach((r, i) => {
          const excelTrue = boolByCell.get(i + 2);
          if (excelTrue !== r.wall) mismatches.push(`${r.id}(json=${r.wall},xlsx=${excelTrue})`);
        });
        check('stage.xlsx wall 列逐行与 stage.json 一致', mismatches.length === 0,
          mismatches.length ? mismatches.join(', ') : 'wall 列为布尔类型且逐行一致');
        const trueRows = rows.map((r, i) => [r, i]).filter(([r]) => r.wall).map(([, i]) => i + 2);
        check(`stage.xlsx 恰有 ${EXPECTED_WALLS.length} 个 wall=true 单元格`, boolByCell.size === rows.length
          && trueRows.every((rowNo) => boolByCell.get(rowNo) === true),
          `布尔单元格 ${boolByCell.size} 个，真值行 ${trueRows.join(',')}`);
      }
    }
  }
}

// --- 4. 墙都是章末关（与服务端 ConfigValidator 同口径） ----------------------
const lastOrderOfChapter = new Map();
for (const r of rows) {
  lastOrderOfChapter.set(r.chapterId, Math.max(lastOrderOfChapter.get(r.chapterId) ?? 0, r.order));
}
for (const id of declared) {
  const r = rows.find((x) => x.id === id);
  check(`墙 ${id} 是第 ${r.chapterId} 章最后一关`,
    lastOrderOfChapter.get(r.chapterId) === r.order, `order=${r.order}`);
}

const ok = cases.every((c) => c.ok);
saveReport('check-walls', { checkedAt: new Date().toISOString(), kind: 'walls', ok, walls: declared, cases,
  reproduce: 'node lab/runners/check-walls.cjs' });
for (const c of cases) console.log(`[墙位] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
console.log(`[墙位] 报告 ${path.join(ROOT, 'lab/reports/latest/check-walls.json')}`);
if (!ok) process.exit(1);
console.log('[墙位] 全部通过');
