#!/usr/bin/env node
/**
 * 《三国模拟城池》微信包体预算门禁。
 * 预算出处：docs/三国模拟城池-微信单机版改造计划.md §5.6（2026-12-01 定稿）。
 *
 * 构建产物：node check-size-budget.cjs --target <分包根> --main <主包根> --mode build
 * 源资源：  node check-size-budget.cjs [--target <已量化 bundle 根>] --mode source
 */
'use strict';
const fs = require('fs');
const path = require('path');

const MIB = 1024 * 1024;
const KIB = 1024;
const BUDGET = Object.freeze({
    mainBytes: 3 * MIB,
    subpackagesBytes: 20 * MIB,
    spinePerUnitBytes: 400 * KIB,
    fullscreenBackgroundBytes: 300 * KIB,
    audioBytes: 3 * MIB,
});
const repoRoot = path.resolve(__dirname, '..', '..');

function argsOf(argv) {
    const out = { mode: 'source', target: path.join(repoRoot, 'app', 'assets', 'bundles'), main: '', report: '' };
    for (let i = 0; i < argv.length; i += 1) {
        const key = argv[i];
        if (key === '--mode') out.mode = argv[++i];
        else if (key === '--target') out.target = path.resolve(argv[++i]);
        else if (key === '--main') out.main = path.resolve(argv[++i]);
        else if (key === '--report') out.report = path.resolve(argv[++i]);
        else if (key === '--help') out.help = true;
        else throw new Error(`未知参数：${key}`);
    }
    if (out.mode !== 'source' && out.mode !== 'build') throw new Error('--mode 只能是 source 或 build');
    return out;
}

function walk(root, out = []) {
    if (!root || !fs.existsSync(root)) return out;
    for (const name of fs.readdirSync(root).sort()) {
        const abs = path.join(root, name);
        const stat = fs.statSync(abs);
        if (stat.isDirectory()) walk(abs, out);
        else if (!name.endsWith('.meta') && name !== 'README.md') out.push({ abs, bytes: stat.size });
    }
    return out;
}

function scan(root, mainRoot) {
    const subFiles = walk(root).map((f) => ({ ...f, rel: path.relative(root, f.abs).replace(/\\/g, '/') }));
    let mainFiles;
    if (mainRoot) {
        mainFiles = walk(mainRoot).map((f) => ({ ...f, rel: path.relative(mainRoot, f.abs).replace(/\\/g, '/') }));
    } else {
        const assets = path.join(repoRoot, 'app', 'assets');
        mainFiles = [
            ...walk(path.join(assets, 'scripts')),
            ...walk(path.join(assets, 'resources')),
            ...walk(path.join(root, 'preload')),
        ].map((f) => ({ ...f, rel: path.relative(assets, f.abs).replace(/\\/g, '/') }));
    }
    const subNonPreload = mainRoot ? subFiles : subFiles.filter((f) => !f.rel.startsWith('preload/'));
    const sum = (files) => files.reduce((total, f) => total + f.bytes, 0);
    const spine = new Map();
    for (const f of subNonPreload) {
        const match = f.rel.match(/(?:^|\/)(?:spine-demo|spine)\/([^/]+)\//);
        if (match) spine.set(match[1], (spine.get(match[1]) || 0) + f.bytes);
    }
    const backgrounds = subNonPreload.filter((f) => /(?:^|\/)bg-[^/]*\.png$/i.test(f.rel));
    const audio = subNonPreload.filter((f) => f.rel.toLowerCase().endsWith('.mp3'));
    return {
        mainBytes: sum(mainFiles),
        subpackagesBytes: sum(subNonPreload),
        spine: Array.from(spine, ([unit, bytes]) => ({ unit, bytes })).sort((a, b) => b.bytes - a.bytes),
        backgrounds: backgrounds.map((f) => ({ path: f.rel, bytes: f.bytes })),
        audioBytes: sum(audio),
        fileCount: mainFiles.length + subNonPreload.length,
    };
}

function evaluate(scanResult) {
    const violations = [];
    const over = (kind, at, actual, budget) => {
        if (actual > budget) violations.push({ kind, at, actualBytes: actual, budgetBytes: budget });
    };
    over('main', '主包', scanResult.mainBytes, BUDGET.mainBytes);
    over('subpackages', '分包合计', scanResult.subpackagesBytes, BUDGET.subpackagesBytes);
    for (const row of scanResult.spine) over('spine-unit', row.unit, row.bytes, BUDGET.spinePerUnitBytes);
    for (const row of scanResult.backgrounds) over('fullscreen-background', row.path, row.bytes, BUDGET.fullscreenBackgroundBytes);
    over('audio', '音频合计', scanResult.audioBytes, BUDGET.audioBytes);
    return violations;
}

function main() {
    const args = argsOf(process.argv.slice(2));
    if (args.help) {
        console.log('用法：node check-size-budget.cjs --target <目录> [--main <目录>] [--mode source|build] [--report <json>]');
        return 0;
    }
    const result = scan(args.target, args.main);
    const violations = evaluate(result);
    const report = {
        game: '三国模拟城池',
        mode: args.mode,
        estimateLabel: args.mode === 'source' ? '量化后预估（输入目录须已完成量化）' : '构建产物实测',
        target: args.target,
        main: args.main || 'app/assets/scripts + resources + preload（源资源口径）',
        budget: BUDGET,
        measured: result,
        violations,
        ok: violations.length === 0,
    };
    const rendered = JSON.stringify(report, null, 2) + '\n';
    if (args.report) {
        fs.mkdirSync(path.dirname(args.report), { recursive: true });
        fs.writeFileSync(args.report, rendered, 'utf8');
    }
    console.log(rendered);
    if (violations.length > 0) {
        console.error(`体积预算失败：${violations.length} 项超预算`);
        return 1;
    }
    console.log(`体积预算通过：${args.mode === 'source' ? '量化后预估' : '构建产物实测'}`);
    return 0;
}

try {
    process.exit(main());
} catch (error) {
    console.error(error.message);
    process.exit(2);
}
