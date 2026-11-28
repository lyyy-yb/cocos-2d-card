#!/usr/bin/env node
/**
 * 灰模占位图生成器。
 *
 * 用法：
 *   node tools/asset-pipeline/gen-placeholders.cjs [--force]
 *
 * <p><b>产出</b>：
 * <pre>
 *   app/assets/bundles/role/{roleId}/icon.png    128x128
 *   app/assets/bundles/role/{roleId}/card.png    256x340
 *   app/assets/bundles/role/{roleId}/battle.png  256x256
 *   app/assets/bundles/skill/{skillId}/icon.png 96x96
 *   app/assets/bundles/skill/{skillId}/effect.png 256x256
 *   app/assets/bundles/role/_fallback/*.png
 *   app/assets/bundles/skill/_fallback/*.png
 * </pre>
 *
 * <p><b>确定性</b>：同样的输入 → 同样的字节（zlib 定级、无时间戳、不含随机数）。
 * 所以「跑一次生成器，git diff 应该是空的」——这条是占位图能进仓库的前提：
 * 否则每次生成都是一堆假 diff，评审时根本看不出哪张图真的变了。
 *
 * <p><b>版权</b>：全部由代码画出来的几何图形，**不含任何外部素材**。
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { FALLBACK, readTables, buildContract, loadContract } = require('./lib/contract.cjs');
const art = require('./lib/placeholder-art.cjs');

const repoRoot = path.resolve(__dirname, '..', '..');
const bundleRoot = path.join(repoRoot, 'app', 'assets', 'bundles');
const force = process.argv.includes('--force');

/** 写一张图（已存在且未加 --force 时跳过，保证增量可复现）。 */
function writePng(relPath, bmp, written) {
    const abs = path.join(bundleRoot, relPath);
    if (!force && fs.existsSync(abs)) {
        return false;
    }
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, bmp.toPng());
    written.push(relPath);
    return true;
}

function main() {
    const loaded = loadContract(repoRoot);
    let contract = loaded ? loaded.contract : null;
    if (loaded) {
        console.log('[占位图] 契约来源：' + path.relative(repoRoot, loaded.file)
            + (contract.status === 'provisional' ? '（临时）' : '（正式）'));
    }
    if (!contract) {
        contract = buildContract(readTables(repoRoot));
        console.log('[占位图][WARN] 找不到契约，先按 shared-config 临时生成一份。');
    }

    const written = [];

    // fallback 先出：任何一张图缺失时，客户端至少有东西可显示。
    for (const [slot, rel] of Object.entries(FALLBACK)) {
        const spec = contract.spec ? contract.spec[slot] : null;
        if (!spec || !spec.width) {
            continue;
        }
        writePng(rel, art.fallbackImage(spec, rel.startsWith('role/') ? 'role' : 'skill'), written);
    }

    for (const role of contract.roles) {
        writePng(role.assets.icon, art.roleIcon(role), written);
        writePng(role.assets.card, art.roleCard(role), written);
        writePng(role.assets.battle, art.roleBattle(role), written);
    }

    for (const skill of contract.skills) {
        if (!skill.stage1) {
            continue;
        }
        writePng(skill.assets.icon, art.skillIcon(skill), written);
        writePng(skill.assets.effect, art.skillEffect(skill), written);
    }

    console.log(`[占位图][OK] 新生成 ${written.length} 张`
        + (force ? '（--force：全部重写）' : '（已存在的跳过）'));
    console.log(`         武将 ${contract.roles.length} 个 / 阶段 1 技能 `
        + `${contract.skills.filter((s) => s.stage1).length} 条`);
    return 0;
}

process.exit(main());
