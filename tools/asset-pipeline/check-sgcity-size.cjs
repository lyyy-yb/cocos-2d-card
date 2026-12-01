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
/** 供 --report 输出的实测数据；两种口径分开存，便于和预算逐项对照。 */
const measured = { source: null, build: null };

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
    measured.source = { subpackageBytes: subTotal, perBundle, fileCount: Object.values(perBundle).reduce((s, b) => s + b.files, 0) };
    // 源口径没有“主包”概念（脚本在 assets/scripts，不算 bundle），只查分包合计。
    if (subTotal > BUDGET.totalBytes) {
        problems.push(`分包合计（源）${fmt(subTotal)} 超预算 ${fmt(BUDGET.totalBytes)}`);
    }
    console.log(`[体积][源口径] 分包含量 ${fmt(subTotal)} / 预算 ${fmt(BUDGET.totalBytes)}：`);
    for (const [name, b] of Object.entries(perBundle)) {
        console.log(`  ${name.padEnd(12)} ${fmt(b.bytes).padStart(8)}  ${String(b.files).padStart(4)} 个文件`);
    }
}

/**
 * 产物口径。两种目录布局：
 * - 分包布局（微信包，项目设置里把小游戏平台的 Bundle 压缩类型配成“小游戏分包”后）：
 *   微信口径的“主包”= subpackages/ 之外的一切（引擎、适配层、入口脚本）；其余每个目录是一个分包。
 * - 平铺布局（web 包或不分包的微信包）：assets/main|internal|resources 与引擎都算主包。
 *
 * 三个数各有各的约束：
 * - 主包（微信口径）：平台硬上限 4MB，超了微信不让上传；
 * - 启动包：主包 + 启动必需的分包（main / internal / resources / start-scene）。计划 §5.6 的“主包 ≤ 3MB”说的是它；
 * - 整包：主包 + 全部分包，计划预算 20MB，平台硬上限 30MB。
 */
function checkBuildOutput(buildDir) {
    const dirBytes = (dir) => walkFiles(dir, []).reduce((s, f) => s + f.bytes, 0);
    const rootFileBytes = fs.readdirSync(buildDir)
        .map((name) => path.join(buildDir, name))
        .filter((abs) => fs.statSync(abs).isFile())
        .reduce((s, abs) => s + fs.statSync(abs).size, 0);
    const subRoot = path.join(buildDir, 'subpackages');
    const hasSubpackages = fs.existsSync(subRoot) && fs.statSync(subRoot).isDirectory();
    const LAUNCH_BUNDLES = ['main', 'internal', 'resources', 'start-scene'];

    let mainBytes;      // 微信口径的主包
    let launchBytes;    // 启动必需
    let totalBytes;     // 整包
    const packages = {};
    if (hasSubpackages) {
        mainBytes = rootFileBytes;
        for (const name of fs.readdirSync(buildDir)) {
            if (name !== 'subpackages' && fs.statSync(path.join(buildDir, name)).isDirectory()) {
                mainBytes += dirBytes(path.join(buildDir, name));
            }
        }
        launchBytes = mainBytes;
        for (const name of fs.readdirSync(subRoot).sort()) {
            const abs = path.join(subRoot, name);
            const bytes = dirBytes(abs);
            packages[name] = { bytes, files: walkFiles(abs, []).length };
            if (LAUNCH_BUNDLES.includes(name)) launchBytes += bytes;
        }
        totalBytes = mainBytes + Object.values(packages).reduce((s, p) => s + p.bytes, 0);
    } else {
        mainBytes = rootFileBytes;
        for (const name of ['src', 'cocos-js', 'assets/main', 'assets/internal', 'assets/resources']) {
            mainBytes += dirBytes(path.join(buildDir, name));
        }
        launchBytes = mainBytes;
        const assetsDir = path.join(buildDir, 'assets');
        if (fs.existsSync(assetsDir)) {
            for (const name of fs.readdirSync(assetsDir).sort()) {
                const abs = path.join(assetsDir, name);
                if (fs.statSync(abs).isDirectory() && !['main', 'internal', 'resources'].includes(name)) {
                    packages[name] = { bytes: dirBytes(abs), files: walkFiles(abs, []).length };
                }
            }
        }
        totalBytes = mainBytes + Object.values(packages).reduce((s, p) => s + p.bytes, 0);
    }

    measured.build = {
        layout: hasSubpackages ? 'subpackages' : 'flat',
        mainBytes,
        launchBytes,
        totalBytes,
        packages,
    };
    if (launchBytes > BUDGET.mainPackageBytes) {
        problems.push(`启动包 ${fmt(launchBytes)} 超预算 ${fmt(BUDGET.mainPackageBytes)}（计划 §5.6 的“主包”）`);
    }
    if (mainBytes > BUDGET.platformMainBytes) {
        problems.push(`主包 ${fmt(mainBytes)} 超平台硬上限 ${fmt(BUDGET.platformMainBytes)}——微信不让上传`);
    }
    if (totalBytes > BUDGET.totalBytes) {
        problems.push(`整包（主包+分包）${fmt(totalBytes)} 超预算 ${fmt(BUDGET.totalBytes)}（计划 §5.6）`);
    }
    if (totalBytes > BUDGET.platformTotalBytes) {
        warns.push(`整包 ${fmt(totalBytes)} 超平台硬上限 ${fmt(BUDGET.platformTotalBytes)}——微信不让上传`);
    }
    console.log(`[体积][产物口径] ${hasSubpackages ? '分包布局' : '平铺布局'}：主包 ${fmt(mainBytes)}（平台上限 ${fmt(BUDGET.platformMainBytes)}）；`
        + `启动包 ${fmt(launchBytes)} / 预算 ${fmt(BUDGET.mainPackageBytes)}；整包 ${fmt(totalBytes)} / 预算 ${fmt(BUDGET.totalBytes)}`);
    for (const [name, p] of Object.entries(packages)) {
        const tag = hasSubpackages && LAUNCH_BUNDLES.includes(name) ? ' 启动必需' : '';
        console.log(`  ${name.padEnd(14)} ${fmt(p.bytes).padStart(9)}  ${String(p.files).padStart(4)} 个文件${tag}`);
    }
}
function parseArgs(argv) {
    let buildDir = null;
    let reportFile = null;
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i] === '--report') {
            reportFile = argv[++i];
        } else if (argv[i].startsWith('--')) {
            throw new Error(`未知参数：${argv[i]}`);
        } else if (buildDir === null) {
            buildDir = argv[i];
        } else {
            throw new Error(`只能指定一个构建产物目录：${argv[i]}`);
        }
    }
    if (reportFile && !path.isAbsolute(reportFile)) {
        reportFile = path.resolve(reportFile);
    }
    return { buildDir, reportFile };
}

function main() {
    const { buildDir, reportFile } = parseArgs(process.argv.slice(2));
    if (buildDir) {
        if (!fs.existsSync(buildDir)) {
            console.error(`构建产物目录不存在：${buildDir}`);
            return 2;
        }
        checkBuildOutput(buildDir);
    } else {
        checkSources();
    }
    for (const w of warns) {
        console.warn(`[体积][警告] ${w}`);
    }
    const report = {
        game: '三国模拟城池',
        mode: buildDir ? 'build' : 'source',
        budget: BUDGET,
        measured,
        problems,
        warns,
        ok: problems.length === 0,
    };
    if (reportFile) {
        fs.mkdirSync(path.dirname(reportFile), { recursive: true });
        fs.writeFileSync(reportFile, JSON.stringify(report, null, 2) + '\n', 'utf8');
    }
    if (problems.length > 0) {
        console.error(`[体积][FAIL] ${problems.length} 项超预算：`);
        for (const p of problems) {
            console.error(`  - ${p}`);
        }
        return 1;
    }
    console.log('[体积][OK] 全部在预算内');
    return 0;
}

process.exit(main());
