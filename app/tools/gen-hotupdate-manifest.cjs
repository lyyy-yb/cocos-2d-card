#!/usr/bin/env node
/**
 * 热更清单生成器（0b-2）。
 *
 * 用法：
 *   node tools/gen-hotupdate-manifest.cjs <buildDir> <outDir> [version] [remoteBase]
 *
 * 对构建产物逐文件算 md5，生成 <outDir>/hotupdate-manifest.json：
 * {
 *   "version": "1",            // 任意单调递增的版本串（建议用 clientVersion）
 *   "generatedAt": 0,
 *   "remoteBase": "https://cdn/...", // 供客户端拼下载地址
 *   "totalSize": 0,
 *   "files": { "web-mobile/index.html": "md5", ... }
 * }
 *
 * 客户端 HotUpdater 用它做版本比对与差集计算；原生端另有 jsb_hotupdate
 * 的 project.manifest（由本脚本加 --jsb 参数生成，见下）。
 *
 * 排除规则：源码 sourcemap、编辑器中间物不进清单。
 */
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const SKIP_EXT = new Set(['.map', '.tmp']);
const SKIP_DIR = new Set(['.DS_Store']);

function walk(dir, base, out) {
    for (const name of fs.readdirSync(dir)) {
        if (SKIP_DIR.has(name)) {
            continue;
        }
        const full = path.join(dir, name);
        const stat = fs.statSync(full);
        if (stat.isDirectory()) {
            walk(full, base, out);
            continue;
        }
        const ext = path.extname(name).toLowerCase();
        if (SKIP_EXT.has(ext)) {
            continue;
        }
        const rel = path.relative(base, full).replace(/\\/g, '/');
        out.push(rel);
    }
}

function main() {
    const [, , buildDir, outDir, versionArg, remoteBaseArg, jsbArg] = process.argv;
    if (!buildDir || !outDir) {
        console.error('用法: node tools/gen-hotupdate-manifest.cjs <buildDir> <outDir> [version] [remoteBase] [--jsb <projectName>]');
        process.exit(2);
    }
    const files = [];
    walk(buildDir, buildDir, files);
    const manifest = {
        version: versionArg || String(Date.now()),
        generatedAt: Date.now(),
        remoteBase: remoteBaseArg || '',
        totalSize: 0,
        files: {},
    };
    for (const rel of files) {
        const md5 = crypto.createHash('md5').update(fs.readFileSync(path.join(buildDir, rel))).digest('hex');
        manifest.files[rel] = md5;
        manifest.totalSize += fs.statSync(path.join(buildDir, rel)).size;
    }
    fs.mkdirSync(outDir, { recursive: true });
    const outPath = path.join(outDir, 'hotupdate-manifest.json');
    fs.writeFileSync(outPath, JSON.stringify(manifest, null, 2));
    console.log(`[manifest] ${Object.keys(manifest.files).length} 个文件, ${(manifest.totalSize / 1048576).toFixed(2)} MB -> ${outPath}`);

    // 原生 jsb_hotupdate 需要 Cocos 官方格式的 project.manifest / version.manifest
    if (jsbArg) {
        const projectName = jsbArg;
        const packageUrl = (remoteBaseArg || '') + '/';
        const jsbManifest = {
            version: manifest.version,
            packageUrl,
            remoteManifestUrl: packageUrl + 'project.manifest',
            remoteVersionUrl: packageUrl + 'version.manifest',
            searchPaths: [],
        };
        const projectManifest = { ...jsbManifest, contents: {} };
        for (const [rel, md5] of Object.entries(manifest.files)) {
            projectManifest.contents[rel] = { md5, size: fs.statSync(path.join(buildDir, rel)).size };
        }
        fs.writeFileSync(path.join(outDir, 'project.manifest'), JSON.stringify(projectManifest));
        fs.writeFileSync(path.join(outDir, 'version.manifest'), JSON.stringify(jsbManifest));
        console.log(`[manifest] jsb project.manifest / version.manifest -> ${outDir}`);
    }
}

main();
