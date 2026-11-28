#!/usr/bin/env node
/**
 * 资产 manifest 生成器。
 *
 * 用法：
 *   node tools/asset-pipeline/build-manifest.cjs
 *
 * <p><b>产出</b>：doc/assets/asset-manifest.json
 *
 * <p><b>manifest 是客户端找资源的唯一入口</b>：客户端不拼路径、不猜文件名，
 * 只按 manifest 里的 roleId / skillId 取路径。这样「路径规则改了」只需要改这一份文件，
 * 客户端不用跟着改。
 *
 * <p><b>placeholder 怎么判定</b>：把占位图<b>重算一遍</b>，
 * 字节与磁盘上的一致 ⇒ 还是占位图；不一致 ⇒ 已经被正式美术替换。
 * 不靠文件名也不靠标记文件——那两种都会骗人（正式美术也可能叫 icon.png；
 * 别人直接放了张图、没写标记就骗过去了）。
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { readPngHeader } = require('./lib/png.cjs');
const { MANIFEST_VERSION, FALLBACK, readTables, buildContract, loadContract } = require('./lib/contract.cjs');
const art = require('./lib/placeholder-art.cjs');

const repoRoot = path.resolve(__dirname, '..', '..');
const bundleRoot = path.join(repoRoot, 'app', 'assets', 'bundles');
const outFile = path.join(repoRoot, 'doc', 'assets', 'asset-manifest.json');

const md5 = (buf) => crypto.createHash('md5').update(buf).digest('hex');

/** 读一张图的信息；不存在时返回 null。 */
function probe(relPath) {
    const abs = path.join(bundleRoot, relPath);
    if (!fs.existsSync(abs)) {
        return null;
    }
    const buf = fs.readFileSync(abs);
    const info = { path: relPath, bytes: buf.length, md5: md5(buf) };
    try {
        const h = readPngHeader(buf);
        info.width = h.width;
        info.height = h.height;
    } catch (e) {
        info.error = e.message;
    }
    return info;
}

/**
 * 判断某张图是不是「我们生成的占位图」。
 *
 * @param {Buffer|null} onDisk 磁盘上的字节
 * @param {Buffer} expected 重新算出来的占位图字节
 */
function isPlaceholder(onDisk, expected) {
    return onDisk !== null && onDisk.equals(expected);
}

function main() {
    const loaded = loadContract(repoRoot);
    let contract = loaded ? loaded.contract : null;
    if (loaded) {
        console.log('[manifest] 契约来源：' + path.relative(repoRoot, loaded.file)
            + (loaded.contract.status === 'provisional' ? '（临时）' : '（正式）'));
    }
    if (!contract) {
        contract = buildContract(readTables(repoRoot));
        console.log('[manifest][WARN] 找不到契约，先按 shared-config 临时生成一份。');
    }

    const missing = [];
    const roles = {};
    const skills = {};

    for (const role of contract.roles) {
        const entry = {};
        const expected = {
            icon: art.roleIcon(role).toPng(),
            card: art.roleCard(role).toPng(),
            battle: art.roleBattle(role).toPng(),
        };
        for (const slot of ['icon', 'card', 'battle']) {
            const rel = role.assets[slot];
            const info = probe(rel);
            if (!info) {
                missing.push(rel);
                entry[slot] = contract.fallback[slot] || null;
                entry[slot + 'Missing'] = true;
                continue;
            }
            entry[slot] = rel;
            entry[slot + 'Bytes'] = info.bytes;
            entry[slot + 'Placeholder'] = isPlaceholder(
                fs.readFileSync(path.join(bundleRoot, rel)), expected[slot]);
        }
        // Spine / Atlas 是正式美术的活，占位图给不了（JSON / atlas 不是图片）。
        entry.spine = role.assets.spine;
        entry.atlas = role.assets.atlas;
        entry.placeholder = entry.iconPlaceholder !== false;
        entry.source = entry.iconPlaceholder ? 'generated' : 'art';
        roles[String(role.roleId)] = entry;
    }

    for (const skill of contract.skills) {
        if (!skill.stage1) {
            continue;
        }
        const entry = {};
        const expected = {
            icon: art.skillIcon(skill).toPng(),
            effect: art.skillEffect(skill).toPng(),
        };
        for (const slot of ['icon', 'effect']) {
            const rel = skill.assets[slot];
            const info = probe(rel);
            if (!info) {
                missing.push(rel);
                entry[slot] = contract.fallback[slot] || null;
                entry[slot + 'Missing'] = true;
                continue;
            }
            entry[slot] = rel;
            entry[slot + 'Bytes'] = info.bytes;
            entry[slot + 'Placeholder'] = isPlaceholder(
                fs.readFileSync(path.join(bundleRoot, rel)), expected[slot]);
        }
        entry.placeholder = entry.iconPlaceholder !== false;
        entry.source = entry.iconPlaceholder ? 'generated' : 'art';
        skills[String(skill.skillId)] = entry;
    }

    const manifest = {
        version: MANIFEST_VERSION,
        // 刻意**不写**生成时间戳：manifest 是客户端消费的机器产物，
        // 带上时间戳的话，每次重跑管线都会产生一份假 diff，
        // 评审时根本看不出哪张图真的变了。要看时间看 bundle-size-report.md。
        contractVersion: contract.version,
        contractStatus: contract.status || 'unknown',
        bundleRoot: 'app/assets/bundles',
        fallback: contract.fallback || FALLBACK,
        roles,
        skills,
        missing: missing.sort(),
    };

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    const roleCount = Object.keys(roles).length;
    const skillCount = Object.keys(skills).length;
    console.log(`[manifest][OK] 已写出 ${path.relative(repoRoot, outFile)}`);
    console.log(`          武将 ${roleCount} / 技能 ${skillCount} / 缺失 ${missing.length}`);
    return 0;
}

process.exit(main());
