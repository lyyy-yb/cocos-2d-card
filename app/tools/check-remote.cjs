#!/usr/bin/env node
// 远程构建统一检查：包体 → 发布扫描 → 分包图校验 → 高清图校验 → 版本记录。
//
// 为什么串成一条：单独跑每一项都可能是「旧包 + 新图」的全绿组合，
// 只有一次把构建产物、两份清单、服务端图片和版本一起核对才算验收。
//
// 用法：node tools/check-remote.cjs [--record <版本记录路径>]
//   npm run check:remote                       # 默认记录写到 app/build/remote-version-record.json
//   npm run check:remote -- --record docs/evidence/<日期>-<主题>/remote-version-record.json
// 环境变量 SG_BUILD_ROOT 可指向构建根的临时副本（模拟用；正式检查不要设）。
'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { verifyRemoteImages, verifyPayloadDir, listPayloadVersions, readRemoteVersion } = require('./verify-remote-images.cjs');
const { verifyRemotePortraits } = require('./verify-remote-portraits.cjs');

const APP = path.resolve(__dirname, '..');
const ROOT = path.resolve(APP, '..');
const PORTRAIT_MANIFEST = path.join(APP, 'assets', 'bundles', 'config', 'remote-portraits.json');

function parseArgs(argv) {
    let record = null;
    for (let i = 0; i < argv.length; i++) {
        if (argv[i] === '--record') {
            record = argv[++i];
            if (!record) throw Error('--record 需要路径');
        } else {
            throw Error('未知参数：' + argv[i]);
        }
    }
    const buildDir = process.env.SG_BUILD_ROOT
        ? path.resolve(process.env.SG_BUILD_ROOT)
        : path.join(APP, 'build');
    return { buildDir, record: record ? path.resolve(record) : path.join(buildDir, 'remote-version-record.json') };
}

function step(label, file, args, cwd) {
    console.log('\n[check:remote] === ' + label + ' ===');
    const r = spawnSync(process.execPath, [file, ...args], { stdio: 'inherit', cwd });
    if (r.error) throw Error(label + ' 启动失败：' + r.error.message);
    if (r.status !== 0) throw Error(label + ' 未通过（exit=' + r.status + '）');
}

async function runRemoteCheck(options) {
    const { buildDir, record } = options;
    const full = path.join(buildDir, 'wechatgame');
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sgcity-p03-size-'));
    const reportFile = path.join(tmp, 'size.json');
    try {
        // 包体与禁止项都扫真实产物，不接受源码口径的估算。
        step('包体预算', path.join(ROOT, 'tools', 'asset-pipeline', 'check-sgcity-size.cjs'),
            [full, '--report', reportFile], APP);
        step('发布禁止项', path.join(ROOT, 'tools', 'asset-pipeline', 'check-sgcity-release.cjs'),
            [full], APP);

        console.log('\n[check:remote] === 分包图与本地载荷 ===');
        const images = await verifyRemoteImages({ buildDir });
        console.log('\n[check:remote] === 远程高清立绘 ===');
        const portraits = await verifyRemotePortraits({ manifestPath: PORTRAIT_MANIFEST });

        // 旧版本载荷逐版自检：回退时服务端要切回去的目录，缺文件就不能安全回退。
        console.log('\n[check:remote] === 版本记录（含旧版载荷） ===');
        const versions = listPayloadVersions(buildDir);
        const payloads = versions.map(v => verifyPayloadDir(buildDir, v));
        const sizeReport = JSON.parse(fs.readFileSync(reportFile, 'utf8'));
        const { version } = readRemoteVersion(buildDir);
        const portraitManifest = JSON.parse(fs.readFileSync(PORTRAIT_MANIFEST, 'utf8'));
        const recordData = {
            game: '三国模拟城池',
            generatedAt: new Date().toISOString(),
            buildDir: relRoot(buildDir),
            checks: ['size', 'release', 'verify:remote', 'verify:remote-portraits', 'payload-versions'],
            subpackage: {
                version,
                verifiedImageCount: images.count,
                verifiedBytes: images.bytes,
                preservedPayloadVersions: versions,
                payloads: payloads.map(p => ({ version: p.version, count: p.count })),
            },
            portraits: { version: portraitManifest.version, count: portraits.count, bytes: portraits.bytes },
            size: sizeReport.measured.build,
            ok: true,
        };
        fs.mkdirSync(path.dirname(record), { recursive: true });
        fs.writeFileSync(record, JSON.stringify(recordData, null, 2) + '\n', 'utf8');
        console.log('版本记录已写入 ' + record);
        console.log('[check:remote][OK] 五项检查全过，版本 ' + version + ' / ' + portraitManifest.version);
        return recordData;
    } finally {
        fs.rmSync(tmp, { recursive: true, force: true });
    }
}

function relRoot(p) {
    return path.relative(ROOT, p).split(path.sep).join('/');
}

if (require.main === module) {
    let opts;
    try {
        opts = parseArgs(process.argv.slice(2));
    } catch (err) {
        console.error('[check:remote][FAIL] ' + err.message);
        process.exit(2);
    }
    runRemoteCheck(opts).then(
        () => process.exit(0),
        err => { console.error('[check:remote][FAIL] ' + (err.message || err)); process.exit(1); },
    );
}
module.exports = { runRemoteCheck, parseArgs };
