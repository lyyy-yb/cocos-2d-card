#!/usr/bin/env node
/**
 * sg1c-5 装包：把仓库外暂存区的量化件、Spine 骨架、图标装入 bundle，
 * 写客户端资源清单与独立美术登记。不触碰 doc/assets/art-registry.json
 * （那份清单属于旧联网资产线，内容线无权修改）。
 *
 * 用法：node tools/asset-pipeline/sgcity/install-sgcity.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..', '..');
const STAGE = path.resolve(process.env.SGCITY_ART_STAGE || 'E:/youxiworkspace/.workbuddy/art-review/sg1c-5');
const QUANT_PIECES = path.join(STAGE, 'quantized-pieces');
const QUANT_ICONS = path.join(STAGE, 'quantized-icons');
const SPINE = path.join(STAGE, 'spine');
const BUNDLE = path.join(ROOT, 'app', 'assets', 'bundles');
const SPINE_DEST = path.join(BUNDLE, 'spine-demo');
const ICON_DEST = path.join(SPINE_DEST, 'sgcity-icons');
const MANIFEST = path.join(BUNDLE, 'config', 'sgcity-assets.json');
const REGISTRY = path.join(HERE, 'registry.json');
const PIECES = ['head', 'torso', 'lower', 'weapon'];

function uuidFor(artId, file) {
    const hex = crypto.createHash('sha256')
        .update(`sgcity-v1:${artId}:${file}`).digest('hex').slice(0, 32);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function writeJson(file, object) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, JSON.stringify(object, null, 2) + '\n', 'utf8');
}

function sha256(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function dirMeta(dirName, uuid) {
    return {
        ver: '1.2.0', importer: 'directory', imported: true, uuid,
        files: [], subMetas: {}, userData: {},
    };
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
        userData: {
            type: 'texture', fixAlphaTransparencyArtifacts: false,
            hasAlpha: true, redirect: uuid + '@6c48a',
        },
    };
}

function installUnit(artId, registry) {
    const srcDir = path.join(QUANT_PIECES, artId);
    const skelDir = path.join(SPINE, artId);
    const destDir = path.join(SPINE_DEST, artId);
    for (const file of ['head.png', 'torso.png', 'lower.png', 'weapon.png',
        'skeleton.json', 'skeleton.atlas']) {
        const src = file.endsWith('.png') ? path.join(srcDir, file) : path.join(skelDir, file);
        if (!fs.existsSync(src)) throw new Error(`缺资产：${src}`);
    }
    fs.mkdirSync(destDir, { recursive: true });
    const dirMetaFile = path.join(SPINE_DEST, `${artId}.meta`);
    if (!fs.existsSync(dirMetaFile)) writeJson(dirMetaFile, dirMeta(artId, uuidFor(artId, '.dir')));

    for (const piece of PIECES) {
        const name = piece + '.png';
        const rel = `spine-demo/${artId}/${name}`;
        fs.copyFileSync(path.join(srcDir, name), path.join(destDir, name));
        const uuid = uuidFor(artId, name);
        const meta = path.join(destDir, name + '.meta');
        if (!fs.existsSync(meta)) writeJson(meta, imageMeta(uuid, piece));
        registry.files[rel] = sha256(path.join(destDir, name));
        registry.fileSources[rel] = 'ai';
    }
    const jsonUuid = uuidFor(artId, 'skeleton.json.meta');
    const atlasUuid = uuidFor(artId, 'skeleton.atlas.meta');
    for (const ext of ['json', 'atlas']) {
        const name = `skeleton.${ext}`;
        fs.copyFileSync(path.join(skelDir, name), path.join(destDir, name));
        const rel = `spine-demo/${artId}/${name}`;
        registry.files[rel] = sha256(path.join(destDir, name));
        registry.fileSources[rel] = 'ai';
    }
    const jsonMeta = path.join(destDir, 'skeleton.json.meta');
    if (!fs.existsSync(jsonMeta)) {
        writeJson(jsonMeta, {
            ver: '1.2.7', importer: 'spine-data', imported: true, uuid: jsonUuid,
            files: ['.json'], subMetas: {}, userData: { atlasUuid },
        });
    }
    const metaObject = JSON.parse(fs.readFileSync(jsonMeta, 'utf8'));
    if (!metaObject.userData || metaObject.userData.atlasUuid !== atlasUuid) {
        metaObject.userData = Object.assign({}, metaObject.userData, { atlasUuid });
        writeJson(jsonMeta, metaObject);
    }
    const atlasMeta = path.join(destDir, 'skeleton.atlas.meta');
    if (!fs.existsSync(atlasMeta)) {
        writeJson(atlasMeta, {
            ver: '1.0.0', importer: '*', imported: true, uuid: atlasUuid,
            files: ['.atlas', '.json'], subMetas: {}, userData: {},
        });
    }
    const bytes = PIECES.reduce((sum, piece) => sum + fs.statSync(path.join(destDir, piece + '.png')).size, 0);
    console.log(`[install] ${artId} 6 资产 + 7 meta，四件合计 ${(bytes / 1024).toFixed(0)}KB`);
    return bytes;
}

function installIcons(registry) {
    fs.mkdirSync(ICON_DEST, { recursive: true });
    const dirMetaFile = path.join(SPINE_DEST, 'sgcity-icons.meta');
    if (!fs.existsSync(dirMetaFile)) {
        writeJson(dirMetaFile, dirMeta('sgcity-icons', uuidFor('sgcity-icons', '.dir')));
    }
    const names = fs.readdirSync(QUANT_ICONS).filter((n) => /^icon-city-\d+\.png$/.test(n)).sort();
    for (const name of names) {
        const rel = `spine-demo/sgcity-icons/${name}`;
        fs.copyFileSync(path.join(QUANT_ICONS, name), path.join(ICON_DEST, name));
        const uuid = uuidFor('sgcity-icons', name);
        const meta = path.join(ICON_DEST, name + '.meta');
        if (!fs.existsSync(meta)) writeJson(meta, imageMeta(uuid, name));
        registry.files[rel] = sha256(path.join(ICON_DEST, name));
        registry.fileSources[rel] = 'ai';
    }
    console.log(`[install] 图标 ${names.length} 张`);
    return names;
}

function main() {
    const enemies = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/sgcity/enemy.json'), 'utf8'));
    const generation = fs.existsSync(path.join(HERE, 'generation-log.json'))
        ? JSON.parse(fs.readFileSync(path.join(HERE, 'generation-log.json'), 'utf8'))
        : { outputs: {} };
    const registry = fs.existsSync(REGISTRY)
        ? JSON.parse(fs.readFileSync(REGISTRY, 'utf8'))
        : {
            game: '三国模拟城池',
            version: 1,
            policy: { allowedSources: ['ai', 'procedural'], note: 'AI 图来自本地 H3-Image；兵器件为原创程序化绘制' },
            files: {}, fileSources: {}, generation: {},
        };
    const units = {};
    for (const enemy of enemies) {
        const bytes = installUnit(enemy.artId, registry);
        const output = generation.outputs[`${enemy.artId}-full.png`] || {};
        units[enemy.artId] = {
            enemyId: enemy.id,
            name: enemy.name,
            kind: enemy.kind,
            spine: `spine-demo/${enemy.artId}/skeleton.json`,
            atlas: `spine-demo/${enemy.artId}/skeleton.atlas`,
            pieces: PIECES.map((piece) => `spine-demo/${enemy.artId}/${piece}.png`),
            spineBytes: bytes,
            seed: output.seed === undefined ? null : output.seed,
            promptSha256: output.promptSha256 || null,
        };
        registry.generation[enemy.artId] = output;
    }
    const icons = installIcons(registry);
    const audioDir = path.join(BUNDLE, 'audio', 'sgcity');
    const audio = fs.existsSync(audioDir)
        ? fs.readdirSync(audioDir).filter((n) => n.endsWith('.mp3')).sort()
        : [];
    writeJson(MANIFEST, {
        game: '三国模拟城池',
        version: 1,
        source: 'sg1c-5 本地出图 + 程序化音频',
        units,
        icons: icons.map((name) => `spine-demo/sgcity-icons/${name}`),
        audio: audio.map((name) => `audio/sgcity/${name}`),
        fallback: '缺图时退回程序化灰模；spine 缺骨架时退回 battle.png 静态图',
    });
    writeJson(REGISTRY, registry);
    console.log(`[install] 清单 ${path.relative(ROOT, MANIFEST)}，登记 ${Object.keys(registry.files).length} 项`);
}

main();
