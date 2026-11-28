#!/usr/bin/env node
/**
 * bundle 体积报告 + 缺失清单。
 *
 * 用法：
 *   node tools/asset-pipeline/size-report.cjs
 *
 * <p><b>产出</b>：
 * <pre>
 *   doc/assets/bundle-size-report.json   （机器读）
 *   doc/assets/bundle-size-report.md     （人读）
 * </pre>
 *
 * <p><b>为什么要有</b>：bundle 体积是客户端的硬约束（首包大小 / CDN 流量）。
 * 资产管线每加一张图都���在往上加，而「加了多少」必须有个能进评审的数，
 * 否则等到客户端包超了才发现，那时再回头查是哪批图加的就很��了。
 */

'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const bundleRoot = path.join(repoRoot, 'app', 'assets', 'bundles');
const jsonOut = path.join(repoRoot, 'doc', 'assets', 'bundle-size-report.json');
const mdOut = path.join(repoRoot, 'doc', 'assets', 'bundle-size-report.md');

/** 预算（字节）。与 validate-assets.cjs 的 BUDGET 保持一致。 */
const BUDGET = {
    role: 8 * 1024 * 1024,
    skill: 8 * 1024 * 1024,
};

function fmtSize(bytes) {
    if (bytes >= 1048576) {
        return (bytes / 1048576).toFixed(2) + 'MB';
    }
    if (bytes >= 1024) {
        return (bytes / 1024).toFixed(1) + 'KB';
    }
    return bytes + 'B';
}

/** 扫一个 bundle 目录，返回逐文件明细与汇总。 */
function scanBundle(dir) {
    const files = [];
    let total = 0;
    const walk = (d) => {
        if (!fs.existsSync(d)) {
            return;
        }
        for (const name of fs.readdirSync(d).sort()) {
            const abs = path.join(d, name);
            const st = fs.statSync(abs);
            if (st.isDirectory()) {
                walk(abs);
            } else if (name.endsWith('.meta') || name === 'README.md') {
                // .meta 是 Cocos 编辑器元数据、README 是说明文档，两者都**不进包**。
                // 把它们算进 bundle 体积会虚报数字，也会让体积预算失去意义。
            } else {
                files.push({
                    path: path.relative(bundleRoot, abs).replace(/\\/g, '/'),
                    bytes: st.size,
                });
                total += st.size;
            }
        }
    };
    walk(dir);
    files.sort((a, b) => (b.bytes - a.bytes) || a.path.localeCompare(b.path));
    return { files, total };
}

function main() {
    const bundles = {};
    for (const name of Object.keys(BUDGET)) {
        const scan = scanBundle(path.join(bundleRoot, name));
        bundles[name] = {
            bytes: scan.total,
            size: fmtSize(scan.total),
            budget: BUDGET[name],
            budgetSize: fmtSize(BUDGET[name]),
            usage: Math.round((scan.total / BUDGET[name]) * 10000) / 100,
            fileCount: scan.files.length,
            largest: scan.files.slice(0, 10),
        };
    }

    // 缺失清单：以 manifest 为准（manifest 记录了哪些槽位是缺图的）。
    const manifestFile = path.join(repoRoot, 'doc', 'assets', 'asset-manifest.json');
    let missing = [];
    let placeholderCount = 0;
    let totalSlots = 0;
    if (fs.existsSync(manifestFile)) {
        const manifest = JSON.parse(fs.readFileSync(manifestFile, 'utf8').replace(/^\uFEFF/, ''));
        missing = manifest.missing || [];
        for (const entry of Object.values(manifest.roles || {})) {
            for (const slot of ['icon', 'card', 'battle']) {
                totalSlots++;
                if (entry[slot + 'Placeholder']) {
                    placeholderCount++;
                }
            }
        }
        for (const entry of Object.values(manifest.skills || {})) {
            for (const slot of ['icon', 'effect']) {
                totalSlots++;
                if (entry[slot + 'Placeholder']) {
                    placeholderCount++;
                }
            }
        }
    }

    const report = {
        // JSON 不带时间戳（稳定产物，重跑不产生假 diff）；
        // Markdown 报告里保留，看得到「这次是什么时候测的」。
        bundles,
        totalBytes: Object.values(bundles).reduce((s, b) => s + b.bytes, 0),
        totalSize: fmtSize(Object.values(bundles).reduce((s, b) => s + b.bytes, 0)),
        slots: {
            total: totalSlots,
            placeholder: placeholderCount,
            real: totalSlots - placeholderCount,
        },
        missing,
    };

    fs.mkdirSync(path.dirname(jsonOut), { recursive: true });
    fs.writeFileSync(jsonOut, JSON.stringify(report, null, 2) + '\n', 'utf8');

    const md = [];
    md.push('# bundle 体积报告');
    md.push('');
    md.push('> 由 tools/asset-pipeline/size-report.cjs 生成，勿手工编辑。');
    md.push(`> 生成时间：${report.generatedAt}`);
    md.push('');
    md.push('## 总体');
    md.push('');
    md.push('| 项 | 值 |');
    md.push('|---|---|');
    md.push(`| 资产槽位总数 | ${report.slots.total} |`);
    md.push(`| 其中占位图 | ${report.slots.placeholder} |`);
    md.push(`| 正式美术 | ${report.slots.real} |`);
    md.push(`| 缺失资源 | ${missing.length} |`);
    md.push(`| 资源总体积 | ${report.totalSize} |`);
    md.push('');
    md.push('## 分 bundle');
    md.push('');
    md.push('| bundle | 文件数 | 体积 | 预算 | 占用 |');
    md.push('|---|---|---|---|---|');
    for (const [name, b] of Object.entries(bundles)) {
        md.push(`| ${name} | ${b.fileCount} | ${b.size} | ${b.budgetSize} | ${b.usage}% |`);
    }
    md.push('');
    md.push('## 各 bundle 最大的 10 个文件');
    md.push('');
    for (const [name, b] of Object.entries(bundles)) {
        md.push(`### ${name}`);
        md.push('');
        md.push('| 文件 | 体积 |');
        md.push('|---|---|');
        for (const f of b.largest) {
            md.push(`| ${f.path} | ${fmtSize(f.bytes)} |`);
        }
        md.push('');
    }
    md.push('## 缺失清单');
    md.push('');
    if (missing.length === 0) {
        md.push('无缺失。');
    } else {
        for (const m of missing) {
            md.push(`- ${m}`);
        }
    }
    md.push('');
    md.push('## 版权声明');
    md.push('');
    md.push('当前全部资源均为**代码生成的灰模占位图**（几何图形 + 数字 ID），');
    md.push('不含任何外部素材、竞品 APK 提取图或网络下载图。');
    md.push('正式美术替换后，重跑 `build-manifest.cjs` 会把对应条目的');
    md.push('`placeholder` 置为 `false`、`source` 置为 `art`。');
    md.push('');
    fs.writeFileSync(mdOut, md.join('\n'), 'utf8');

    console.log('[体积][OK] 已写出 ' + path.relative(repoRoot, jsonOut) + ' 与 ' + path.relative(repoRoot, mdOut));
    for (const [name, b] of Object.entries(bundles)) {
        console.log('         ' + name + ': ' + b.size + '（' + b.fileCount + ' 个文件，预算占用 ' + b.usage + '%）');
    }
    console.log('         缺失 ' + missing.length + ' 项 / 占位图 ' + placeholderCount + ' / ' + report.slots.total);
    return 0;
}

process.exit(main());
