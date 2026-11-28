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
 * <p><b>来源怎么标的</b>：读 doc/assets/art-registry.json（美术渲染器写出来的清单，
 * 带每个文件的 sha256）。registry 里的 source 是整批渲染的来源：
 * <ul>
 *   <li>`procedural`：程序化灰模（占位，placeholder=true）</li>
 *   <li>`ai`：AI 生成正式美术（placeholder=false）</li>
 * </ul>
 * 逐槽位还记下 sha256，校验脚本据此抓篡改。
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { readPngHeader } = require('./lib/png.cjs');
const {
    MANIFEST_VERSION, ART_POLICY, readTables, buildContract, loadContract,
} = require('./lib/contract.cjs');

const repoRoot = path.resolve(__dirname, '..', '..');
const bundleRoot = path.join(repoRoot, 'app', 'assets', 'bundles');
const outFile = path.join(repoRoot, 'doc', 'assets', 'asset-manifest.json');
const registryFile = path.join(repoRoot, 'doc', 'assets', 'art-registry.json');

const md5 = (buf) => crypto.createHash('md5').update(buf).digest('hex');
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

/** 读一张图的信息；不存在时返回 null。 */
function probe(relPath) {
    const abs = path.join(bundleRoot, relPath);
    if (!fs.existsSync(abs)) {
        return null;
    }
    const buf = fs.readFileSync(abs);
    const info = { path: relPath, bytes: buf.length, md5: md5(buf), sha256: sha256(buf) };
    try {
        const h = readPngHeader(buf);
        info.width = h.width;
        info.height = h.height;
    } catch (e) {
        info.error = e.message;
    }
    return info;
}

/** 读美术渲染器写出来的清单。 */
function loadRegistry() {
    if (!fs.existsSync(registryFile)) {
        return null;
    }
    return JSON.parse(fs.readFileSync(registryFile, 'utf8').replace(/^\uFEFF/, ''));
}

function main() {
    const loaded = loadContract(repoRoot);
    let contract = loaded ? loaded.contract : null;
    if (loaded) {
        console.log('[manifest] 契约来源：' + path.relative(repoRoot, loaded.file)
            + (contract.status === 'provisional' ? '（临时）' : '（正式）'));
    }
    if (!contract) {
        contract = buildContract(readTables(repoRoot));
        console.log('[manifest][WARN] 找不到契约，先按 shared-config 临时生成一份。');
    }

    const registry = loadRegistry();
    const renderSource = registry ? registry.source : 'generated';
    // 逐文件来源优先：ai 模式可能只替换了部分槽位，其余仍是灰模。
    // 旧 registry 没有 fileSources 时退回整批口径，保持向后兼容。
    const fileSources = (registry && registry.fileSources) || {};
    const sourceOf = (rel) => fileSources[rel]
        || (renderSource === 'ai' || renderSource === 'art' ? 'ai' : 'procedural');
    console.log('[manifest] 美术来源：' + renderSource
        + (registry ? '（逐文件来源 ' + Object.keys(fileSources).length + ' 项）' : '（无 registry，按未登记处理）'));

    const missing = [];
    const roles = {};
    const skills = {};

    const fill = (entry, rel, slot) => {
        const info = probe(rel);
        if (!info) {
            missing.push(rel);
            entry[slot] = contract.fallback[slot] || null;
            entry[slot + 'Missing'] = true;
            return;
        }
        const src = sourceOf(rel);
        entry[slot] = rel;
        entry[slot + 'Bytes'] = info.bytes;
        entry[slot + 'Sha256'] = info.sha256;
        entry[slot + 'Placeholder'] = src !== 'ai' && src !== 'art';
        entry[slot + 'Source'] = src;
    };

    const roleHasAi = (role) => ['icon', 'card', 'battle'].some(
        (slot) => (fileSources[role.assets[slot]] || '') === 'ai');

    for (const role of contract.roles) {
        const entry = {};
        fill(entry, role.assets.icon, 'icon');
        fill(entry, role.assets.card, 'card');
        fill(entry, role.assets.battle, 'battle');
        // Spine / Atlas 是正式美术的活，占位图给不了（JSON / atlas 不是图片）。
        entry.spine = role.assets.spine;
        entry.atlas = role.assets.atlas;
        // 角色级口径：只有三个槽位全是正式美术时才算「非占位」。
        entry.placeholder = ['icon', 'card', 'battle'].some(
            (slot) => entry[slot + 'Placeholder'] !== false);
        entry.source = entry.placeholder
            ? (roleHasAi(role) ? 'mixed' : 'procedural') : 'ai';
        roles[String(role.roleId)] = entry;
    }

    for (const skill of contract.skills) {
        if (!skill.stage1) {
            continue;
        }
        const entry = {};
        fill(entry, skill.assets.icon, 'icon');
        fill(entry, skill.assets.effect, 'effect');
        entry.placeholder = entry.iconPlaceholder !== false || entry.effectPlaceholder !== false;
        entry.source = entry.placeholder ? 'procedural' : 'ai';
        skills[String(skill.skillId)] = entry;
    }

    // UI 框架层素材（ART-STYLE §7）：不在 role/skill 契约里，但要进 manifest，
    // 否则 validate-assets 的第 6 项「未登记文件」会把它们全报出来，
    // 客户端也没有一份可查的清单知道该加载哪些图。
    const ui = {};
    const uiDir = path.join(bundleRoot, 'ui', 'atlas');
    if (fs.existsSync(uiDir)) {
        for (const name of fs.readdirSync(uiDir).filter((f) => f.endsWith('.png')).sort()) {
            const info = probe(path.join('ui', 'atlas', name).replace(/\\/g, '/'));
            if (!info) continue;
            ui[name.replace(/\.png$/, '')] = {
                path: info.path,
                bytes: info.bytes,
                sha256: info.sha256,
                width: info.width,
                height: info.height,
                source: 'ui-render',
            };
        }
    }

    const manifest = {
        version: MANIFEST_VERSION,
        contractVersion: contract.version,
        contractStatus: contract.status || 'unknown',
        artPolicy: ART_POLICY,
        bundleRoot: 'app/assets/bundles',
        fallback: contract.fallback,
        roles,
        skills,
        ui,
        missing: missing.sort(),
    };

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(manifest, null, 2) + '\n', 'utf8');

    console.log(`[manifest][OK] 已写出 ${path.relative(repoRoot, outFile)}`);
    console.log(`          武将 ${Object.keys(roles).length} / 技能 ${Object.keys(skills).length} / UI ${Object.keys(ui).length} / 缺失 ${missing.length}`);
    return 0;
}

process.exit(main());
