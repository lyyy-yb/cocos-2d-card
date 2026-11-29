#!/usr/bin/env node
/**
 * atlas 文本格式校验（Spine 3.8 官方格式）。
 *
 * Creator 3.8.8 内置的 spine 3.8 运行时（emscripten 编译的 spine-c 3.8）按
 * 位置式固定顺序解析，不按键名匹配：
 *   page:  名字行 → size(2值) → format(1值) → filter(2值) → repeat(1值)
 *   region: 名字行 → rotate(1值) → xy(2值) → size(2值) → orig(2值) → offset(2值) → index(1值)
 *   页属性后直接跟 region 名；region 之间、页之间用空行分隔。
 * （bounds/offsets 是 spine 4.x 格式，3.8 运行时会解析中止——这正是本检查防住的回归。）
 */
'use strict';

function parseAtlas38(text) {
    const lines = text.split(/\r\n|\r|\n/);
    let i = 0;
    const pages = [];
    const regions = [];
    const problems = [];
    const blank = () => {
        while (i < lines.length && lines[i].trim().length === 0) i++;
    };
    const tuple = (n) => {
        // 读一行 `key: v1, v2...`，校验值个数
        if (i >= lines.length) return null;
        const line = lines[i];
        const c = line.indexOf(':');
        if (c === -1) return null;
        const key = line.slice(0, c).trim();
        const values = line.slice(c + 1).trim().split(/\s*,\s*/).filter((v) => v.length > 0);
        i++;
        if (n !== null && values.length !== n) {
            problems.push(`第 ${i} 行 ${key} 期望 ${n} 个值，实际 ${values.length}`);
        }
        return { key, values };
    };

    while (i < lines.length) {
        blank();
        if (i >= lines.length) break;
        const name = lines[i++].trim();
        const isPage = name.endsWith('.png') || name.endsWith('.jpg');
        if (!isPage) {
            problems.push(`意外行（既非页名也非 region 名的上下文）：${name}`);
            break;
        }
        const page = { name, type: 'page' };
        // 页属性（固定顺序 4 行）
        for (const [k, n] of [['size', 2], ['format', 1], ['filter', 2], ['repeat', 1]]) {
            const e = tuple(n);
            if (!e) { problems.push(`page ${name} 缺属性 ${k}`); return { pages, regions, problems }; }
            if (e.key !== k) problems.push(`page ${name} 属性顺序错：期望 ${k}，实际 ${e.key}`);
            page[k] = e.values;
        }
        pages.push(page);
        // 该页下的 region 们（直到空行/EOF；空行后的页名回外层）
        const isPageName = (s) => s.trim().endsWith('.png') || s.trim().endsWith('.jpg');
        while (i < lines.length && lines[i].trim().length > 0 && !isPageName(lines[i])) {
            const rName = lines[i++].trim();
            const region = { name: rName, page: page.name, type: 'region' };
            for (const [k, n] of [['rotate', 1], ['xy', 2], ['size', 2], ['orig', 2], ['offset', 2], ['index', 1]]) {
                const e = tuple(n);
                if (!e) { problems.push(`region ${rName} 缺属性 ${k}`); return { pages, regions, problems }; }
                if (e.key !== k) problems.push(`region ${rName} 属性顺序错：期望 ${k}，实际 ${e.key}`);
                region[k] = e.values;
            }
            regions.push(region);
            // region 之间允许空行（可选）
            blank();
            // 页间必须有且只有空行分隔：空行后的页名交回外层。
            if (i < lines.length && lines[i].trim().length > 0 && isPageName(lines[i])) break;
        }
    }
    return { pages, regions, problems };
}

module.exports = { parseAtlas38 };

if (require.main === module) {
    const fs = require('fs');
    let failed = false;
    for (const file of process.argv.slice(2)) {
        const r = parseAtlas38(fs.readFileSync(file, 'utf8'));
        console.log(`[atlas] ${file}: pages=${r.pages.map((p) => p.name).join(',')}`
            + ` regions=${r.regions.map((g) => `${g.name}@${g.page}`).join(',')}`);
        for (const p of r.problems) { failed = true; console.log(`  [FAIL] ${p}`); }
        if (r.problems.length === 0) console.log('  [OK] Spine 3.8 位置式格式合规');
    }
    process.exit(failed ? 1 : 0);
}
