#!/usr/bin/env node
// 体积预算门禁（改造计划 §5.6）。
//
// 用法：
//   node tools/asset-pipeline/check-sgcity-size.cjs            # 检查源 bundle（量化后预估）
//   node tools/asset-pipeline/check-sgcity-size.cjs <构建产物目录>   # 检查构建产物
//
// 两种口径：
// - 源 bundle：app/assets/bundles 下每个 bundle 的非 .meta 文件总和。开发期每次加资源跑它。
// - 构建产物：微信开发者工具 / Creator 构建出的目录。主包与分包预算只有产物口径能算准——
//   Creator 会把主包资源打进主包、按 bundle 拆分包，还有引擎与脚本。提审前必须跑产物口径。
//
// 预算出处《三国模拟城池-微信单机版改造计划》§5.6（2026-12-01 用户拍板定稿）：
//   主包 ≤ 3MB，主包+分包 ≤ 20MB，单体 Spine ≤ 400KB，单张全屏背景 ≤ 300KB，音频合计 ≤ 3MB。
// 平台硬上限：主包 4MB、主包+分包 30MB（微信官方口径）。
// 调整预算先改计划文档，再改这里的 BUDGET，两处一起改。
'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const MB = 1024 * 1024;

const BUDGET = {
    mainPackageBytes: 3 * MB,
    totalBytes: 20 * MB,
    perSpineBytes: 400 * 1024,
    perBackgroundBytes: 300 * 1024,
    audioBytes: 3 * MB,
    // 平台硬上限，只告警不拦（拦的是自家预算）；产物口径下平台超限微信自己也会拒。
    platformMainBytes: 4 * MB,
    platformTotalBytes: 30 * MB,
};

/** 源 bundle 口径下的分包含量：bundle 目录就是分包（stage/preload/common 是空骨架，忽略）。 */
const SUBPACKAGE_BUNDLES = ['ui', 'role', 'skill', 'spine-demo', 'audio'];

function fmt(bytes) {
    if (bytes >= MB) {
        return (bytes / MB).toFixed(2) + 'MB';
    }
    if (bytes >= 1024) {
        return (bytes / 1024).toFixed(1) + 'KB';
    }
    return bytes + 'B';
}

const problems = [];
const warns = [];

function walkFiles(dir, out) {
    // base 在入口固定一次：f.path 必须始终相对扫描起点，否则递归子目录会把
    // path 缩成纯文件名，构建口径的“根文件”过滤就会把整棵树都算进主包（实测差 62MB）。
    return walkIn(dir, dir, out);
}

function walkIn(base, dir, out) {
    if (!fs.existsSync(dir)) {
        return out;
    }
    for (const name of fs.readdirSync(dir).sort()) {
        const abs = path.join(dir, name);
        const st = fs.statSync(abs);
        if (st.isDirectory()) {
            walkIn(base, abs, out);
        } else if (!name.endsWith('.meta') && name !== 'README.md') {
            out.push({ path: path.relative(base, abs).replace(/\\/g, '/'), dir, bytes: st.size });
        }
    }
    return out;
}

/** 已知的大尺寸背景图名单：ui bundle 的整屏背景与页签图标（2x）。新增大图放这里登记。 */
const KNOWN_BACKGROUNDS = /^(atlas\/(bg-|tabicon-))/;

function checkSources() {
    const bundleRoot = path.join(repoRoot, 'app', 'assets', 'bundles');
    const perBundle = {};
    let subTotal = 0;
    for (const name of SUBPACKAGE_BUNDLES) {
        const files = walkFiles(path.join(bundleRoot, name), []);
        const bytes = files.reduce((s, f) => s + f.bytes, 0);
        perBundle[name] = { bytes, files: files.length };
        subTotal += bytes;
        for (const f of files) {
            const rel = `${name}/${f.path}`;
            if (/\/skeleton\.json$/.test('/' + rel) || f.path.endsWith('/skeleton.json')) {
                // skeleton.json 不压，跳过单文件检查
            }
            if (f.path.endsWith('.png') && !KNOWN_BACKGROUNDS.test(f.path) && f.bytes > BUDGET.perSpineBytes) {
                problems.push(`源 ${rel} ${fmt(f.bytes)} 超单体 Spine 预算 ${fmt(BUDGET.perSpineBytes)}（若是大图请登记进 KNOWN_BACKGROUNDS 并核对背景预算）`);
            }
            if (f.path.endsWith('.png') && KNOWN_BACKGROUNDS.test(f.path) && f.bytes > BUDGET.perBackgroundBytes) {
                problems.push(`源 ${rel} ${fmt(f.bytes)} 超背景预算 ${fmt(BUDGET.perBackgroundBytes)}（先量化，量化后仍超再提预算变更）`);
            }
        }
    }
    const audio = perBundle.audio ? perBundle.audio.bytes : 0;
    if (audio > BUDGET.audioBytes) {
        problems.push(`音频合计 ${fmt(audio)} 超预算 ${fmt(BUDGET.audioBytes)}`);
    }
    // 源口径没有“主包”概念（脚本在 assets/scripts，不算 bundle），只查分包合计。
    if (subTotal > BUDGET.totalBytes) {
        problems.push(`分包合计（源）${fmt(subTotal)} 超预算 ${fmt(BUDGET.totalBytes)}`);
    }
    console.log(`[体积][源口径] 分包含量 ${fmt(subTotal)} / 预算 ${fmt(BUDGET.totalBytes)}：`);
    for (const [name, b] of Object.entries(perBundle)) {
        console.log(`  ${name.padEnd(12)} ${fmt(b.bytes).padStart(8)}  ${String(b.files).padStart(4)} 个文件`);
    }
}

/** 产物口径：主包 = 根文件 + src/cocos-js（引擎与脚本）+ assets/main|internal|resources；分包 = assets/<bundle>。 */
function checkBuildOutput(buildDir) {
    const rootFiles = fs.readdirSync(buildDir)
        .map((name) => path.join(buildDir, name))
        .filter((abs) => fs.statSync(abs).isFile())
        .map((abs) => ({ path: path.basename(abs), bytes: fs.statSync(abs).size }));
    const mainDirs = ['assets/main', 'assets/internal', 'assets/resources', 'src', 'cocos-js'];
    const mainFiles = [];
    for (const d of mainDirs) {
        mainFiles.push(...walkFiles(path.join(buildDir, d), []));
    }
    // js 千字节级文件也要防重：rootFiles 只取直接子文件，mainDirs 是目录，天然不重叠
    const mainBytes = [...rootFiles, ...mainFiles].reduce((s, f) => s + f.bytes, 0);
    const assetsDir = path.join(buildDir, 'assets');
    const packages = {};
    let totalBytes = mainBytes;
    for (const name of fs.readdirSync(assetsDir)) {
        const abs = path.join(assetsDir, name);
        if (!fs.statSync(abs).isDirectory() || ['main', 'internal', 'resources'].includes(name)) {
            continue;
        }
        const files = walkFiles(abs, []);
        const bytes = files.reduce((s, f) => s + f.bytes, 0);
        packages[name] = { bytes, files: files.length };
        totalBytes += bytes;
    }
    if (mainBytes > BUDGET.mainPackageBytes) {
        problems.push(`主包 ${fmt(mainBytes)} 超预算 ${fmt(BUDGET.mainPackageBytes)}（计划 §5.6）`);
    }
    if (mainBytes > BUDGET.platformMainBytes) {
        warns.push(`主包 ${fmt(mainBytes)} 超平台硬上限 ${fmt(BUDGET.platformMainBytes)}——微信不会让这个包过审`);
    }
    if (totalBytes > BUDGET.totalBytes) {
        problems.push(`主包+分包 ${fmt(totalBytes)} 超预算 ${fmt(BUDGET.totalBytes)}（计划 §5.6）`);
    }
    if (totalBytes > BUDGET.platformTotalBytes) {
        warns.push(`主包+分包 ${fmt(totalBytes)} 超平台硬上限 ${fmt(BUDGET.platformTotalBytes)}`);
    }
    console.log(`[体积][产物口径] 主包 ${fmt(mainBytes)} / 预算 ${fmt(BUDGET.mainPackageBytes)}；主包+分包 ${fmt(totalBytes)} / 预算 ${fmt(BUDGET.totalBytes)}`);
    for (const [name, p] of Object.entries(packages)) {
        console.log(`  ${name.padEnd(12)} ${fmt(p.bytes).padStart(8)}  ${String(p.files).padStart(4)} 个文件`);
    }
}

function main() {
    const buildDir = process.argv[2];
    if (buildDir) {
        if (!fs.existsSync(buildDir)) {
            console.error(`构建产物目录不存在：${buildDir}`);
            process.exit(2);
        }
        checkBuildOutput(buildDir);
    } else {
        checkSources();
    }
    for (const w of warns) {
        console.warn(`[体积][警告] ${w}`);
    }
    if (problems.length > 0) {
        console.error(`[体积][FAIL] ${problems.length} 项超预算：`);
        for (const p of problems) {
            console.error(`  - ${p}`);
        }
        process.exit(1);
    }
    console.log('[体积][OK] 全部在预算内');
}

main();
