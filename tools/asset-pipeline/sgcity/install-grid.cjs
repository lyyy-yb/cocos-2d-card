#!/usr/bin/env node
/**
 * 《三国模拟城池》sg4c-6 切片地图素材装包：为 grid/ 目录与 webp 生成 Cocos .meta。
 * UUID 规则与 install-sgcity.cjs 一致：sha256("sgcity-v1:<artId>:<file>") 前 32 位。
 * 幂等：已有 .meta 不覆盖。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const GRID_DEST = path.join(ROOT, 'app', 'assets', 'bundles', 'config', 'grid');
const MANIFEST = path.join(ROOT, 'app', 'assets', 'bundles', 'config', 'sgcity-grid-assets.json');

function uuidFor(artId, file) {
    const hex = crypto.createHash('sha256')
        .update(`sgcity-v1:${artId}:${file}`).digest('hex').slice(0, 32);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function writeJson(file, object) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(object, null, 2) + '\n', 'utf8');
}

function dirMeta(uuid) {
    return { ver: '1.2.0', importer: 'directory', imported: true, uuid, files: [], subMetas: {}, userData: {} };
}

function imageMeta(uuid, displayName) {
    return {
        ver: '1.0.27', importer: 'image', imported: true, uuid,
        files: ['.json', '.png'],
        subMetas: {
            '6c48a': {
                importer: 'texture', uuid: uuid + '@6c48a', displayName,
                id: '6c48a', name: 'texture',
                userData: {
                    wrapModeS: 'repeat', wrapModeT: 'repeat', minfilter: 'linear',
                    magfilter: 'linear', mipfilter: 'none', anisotropy: 0, isUuid: true,
                    imageUuidOrDatabaseUri: uuid, visible: false,
                },
                ver: '1.0.22', imported: true, files: ['.json'], subMetas: {},
            },
        },
        userData: { type: 'texture', fixAlphaTransparencyArtifacts: false, hasAlpha: true, redirect: uuid + '@6c48a' },
    };
}

function main() {
    if (!fs.existsSync(MANIFEST)) throw new Error('缺少 sgcity-grid-assets.json，请先量化');
    const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    const files = fs.readdirSync(GRID_DEST).filter((f) => f.endsWith('.webp')).sort();

    const dirMetaFile = path.join(GRID_DEST, 'grid.meta');
    if (!fs.existsSync(dirMetaFile)) writeJson(dirMetaFile, dirMeta(uuidFor('sgcity-grid', '.dir')));

    const manifestMeta = path.join(path.dirname(MANIFEST), 'sgcity-grid-assets.json.meta');
    if (!fs.existsSync(manifestMeta)) writeJson(manifestMeta, {
        ver: '1.0.0', importer: '*', imported: true,
        uuid: uuidFor('sgcity-grid-assets.json', '.meta'),
        files: [], subMetas: {}, userData: {},
    });

    for (const file of files) {
        const stem = path.basename(file, '.webp');
        const uuid = uuidFor(`sgcity-grid-${stem}`, file);
        const meta = path.join(GRID_DEST, file + '.meta');
        if (fs.existsSync(meta)) continue;
        writeJson(meta, imageMeta(uuid, stem));
    }
    console.log(`[sg4c-6] 装包完成：${files.length} 张 webp + ${files.length + 2} 个 meta`);
}

main();
