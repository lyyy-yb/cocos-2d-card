#!/usr/bin/env node
/**
 * 生成内容-资产契约（临时契约）。
 *
 * 用法：
 *   node tools/asset-pipeline/build-contract.cjs [--force]
 *
 * <b>产出</b>：doc/assets/content-asset-contract.json
 *
 * <p><b>为什么不直接手写这个文件</b>：里面的 ID 清单必须与 shared-config 的
 * roleId / skillId <b>逐条一致</b>。手写的话，配置一改就不同步，
 * 而不同步的表现是「客户端按契约去加载资源，某个 ID 找不到」——
 * 要到运行时才发现。这里直接从配置反查生成，配置改了重跑一次就行。
 *
 * <p><b>与内容线正式契约的关系</b>：内容线（MiniMax）会产出自己的
 * content-asset-contract.json。两份并存时<b>以内容线的为准</b>，
 * 本脚本只在正式契约不存在（或带 --force）时写入。
 */

'use strict';

const fs = require('fs');
const path = require('path');

const { CONTRACT_VERSION, readTables, buildContract } = require('./lib/contract.cjs');

const repoRoot = path.resolve(__dirname, '..', '..');
// 临时契约写独立文件，**不与内容线的正式契约撞名**。
// 两条线并行开工，同一个路径各写各的，合并时必然冲突，而且冲突解起来很烦
// （两个内容都「对」）。文件名分开 + 读取时优先正式契约，冲突就不存在了。
const outFile = path.join(repoRoot, 'doc', 'assets', 'content-asset-contract.provisional.json');
const force = process.argv.includes('--force');

function main() {
    if (fs.existsSync(outFile) && !force) {
        let existing = null;
        try {
            existing = JSON.parse(fs.readFileSync(outFile, 'utf8').replace(/^\uFEFF/, ''));
        } catch (e) {
            existing = null;
        }
        if (existing && existing.status !== 'provisional') {
            console.log(`[契约][SKIP] 已存在正式契约（version=${existing.version}），不覆盖。`);
            console.log('           要用临时契约覆盖请加 --force。');
            return 0;
        }
        console.log('[契约][OK] 已有的是临时契约，本次重新生成。');
    }

    const tables = readTables(repoRoot);
    const contract = buildContract(tables);
    // 刻意不写生成时间戳：契约是要进仓库的产物，带时间戳的话
    // 每次重跑都产生假 diff，评审时看不出哪张图真的变了。
    // 「什么时候生成的」记在 doc/reports/1d-1-资产管线.md 里。

    fs.mkdirSync(path.dirname(outFile), { recursive: true });
    fs.writeFileSync(outFile, JSON.stringify(contract, null, 2) + '\n', 'utf8');

    const stage1Skills = contract.skills.filter((s) => s.stage1).length;
    console.log(`[契约][OK] 已写出 ${path.relative(repoRoot, outFile)}`);
    console.log(`         武将 ${contract.roles.length} 个 / 技能 ${contract.skills.length} 条`
        + `（其中阶段 1 已装备 ${stage1Skills} 条）`);
    console.log(`         槽位规格 ${Object.keys(contract.spec).length} 种，fallback `
        + `${Object.keys(contract.fallback).length} 个`);
    return 0;
}

process.exit(main());
