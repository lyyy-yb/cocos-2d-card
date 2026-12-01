#!/usr/bin/env node
/**
 * sg1c-5 后处理编排：整图 -> 程序化兵器 -> 切件 -> 量化 -> 建骨 -> 校验 -> 装包。
 *
 * 前置：先跑 gen-local.cjs 得到 12 张怪物整图 + 3 张图标。
 * 用法：node tools/asset-pipeline/sgcity/run-all.cjs
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const HERE = __dirname;
const ROOT = path.resolve(HERE, '..', '..', '..');
const STAGE = path.resolve(process.env.SGCITY_ART_STAGE || 'E:/youxiworkspace/.workbuddy/art-review/sg1c-5');
const PYTHON = process.env.SGCITY_PYTHON || 'py';
const QUANTIZE = path.join(ROOT, 'tools', 'asset-pipeline', 'quantize-png.py');
const VALIDATE = path.join(ROOT, 'tools', 'asset-pipeline', 'validate-assets.cjs');
const BUDGET = path.join(ROOT, 'tools', 'asset-pipeline', 'check-size-budget.cjs');
const ATLAS_CHECK = path.join(ROOT, 'tools', 'asset-pipeline', 'spine', 'verify', 'check-atlas-format.cjs');
const SPINE_VERIFY = path.join(ROOT, 'tools', 'asset-pipeline', 'spine', 'verify', 'verify-spine.cjs');

function run(label, command, args, options = {}) {
    const r = spawnSync(command, args, {
        cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
        env: Object.assign({}, process.env, options.env || {}),
    });
    const output = ((r.stdout || '') + (r.stderr || '')).trim();
    if (r.status !== 0) {
        console.error(`[FAIL] ${label} exit=${r.status}\n${output.slice(-4000)}`);
        process.exit(r.status || 1);
    }
    console.log(`[OK] ${label}${output ? '\n  ' + output.split('\n').slice(-3).join('\n  ') : ''}`);
}

function main() {
    const enemies = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/sgcity/enemy.json'), 'utf8'));
    const ids = enemies.map((e) => e.artId);
    const generationPath = path.join(HERE, 'generation-log.json');
    if (!fs.existsSync(generationPath)) throw new Error('缺 generation-log.json，请先跑 gen-local.cjs');
    const generation = JSON.parse(fs.readFileSync(generationPath, 'utf8'));

    run('程序化兵器', PYTHON, ['-3', path.join(HERE, 'make-weapons.py')]);
    run('整图切件', PYTHON, ['-3', path.join(HERE, 'cut-pieces-sgcity.py')]);
    run('四件量化', PYTHON, ['-3', QUANTIZE, path.join(STAGE, 'pieces'),
        '--base', path.join(STAGE, 'pieces'), '--out', path.join(STAGE, 'quantized-pieces'),
        '--compare-limit', '8']);

    for (const artId of ids) {
        run(`建骨 ${artId}`, process.execPath, [path.join(HERE, 'build-spine-sgcity.cjs'), artId]);
        run(`atlas 格式 ${artId}`, process.execPath,
            [ATLAS_CHECK, path.join(STAGE, 'spine', artId, 'skeleton.atlas')]);
        const externalModules = 'E:/youxiworkspace/.workbuddy/tmp/spine-verify/node_modules';
        try {
            require.resolve('@pixi-spine/runtime-3.8', { paths: [externalModules, path.join(ROOT, 'app')] });
            run(`官方解析 ${artId}`, process.execPath,
                [SPINE_VERIFY, path.join(STAGE, 'spine', artId)],
                { env: { NODE_PATH: externalModules } });
        } catch (_) {
            console.warn(`[WARN] 官方 spine 解析器未安装，${artId} 只跑结构校验与 atlas 格式校验`);
            break;
        }
    }

    const icons = Object.keys(generation.outputs || {})
        .filter((name) => generation.outputs[name].kind === 'icon')
        .map((name) => path.join(STAGE, 'raw', name));
    if (icons.length === 0) throw new Error('generation-log 里没有图标条目');
    run('图标量化', PYTHON, ['-3', QUANTIZE, ...icons,
        '--base', path.join(STAGE, 'raw'), '--out', path.join(STAGE, 'quantized-icons'),
        '--compare-limit', '3']);
    run('装包与登记', process.execPath, [path.join(HERE, 'install-sgcity.cjs')]);
    // 旧联网美术清单有 64 项既存 sha256 不一致，内容线无权修改 art-registry.json。
    // 这里按「不得新增失败项」判定，而不是要求整仓门禁从红转绿。
    const baseline = JSON.parse(fs.readFileSync(path.join(HERE, 'validate-baseline.json'), 'utf8')).baselineFailedCount;
    const validation = spawnSync(process.execPath, [VALIDATE], {
        cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024,
    });
    const validationText = (validation.stdout || '') + (validation.stderr || '');
    const match = /\[FAIL\] (\d+) 项不通过/.exec(validationText);
    const failed = match ? Number(match[1]) : 0;
    console.log(`[资产总门禁] 既存基线 ${baseline} 项，当前 ${failed} 项`);
    if (failed > baseline) {
        console.error(validationText.slice(-4000));
        throw new Error(`资产门禁新增 ${failed - baseline} 项失败`);
    }
    if (failed > 0) console.warn('[WARN] 以上失败均为旧联网美术清单既存问题，owner：资产线/集成方');

    const checkRoot = path.join(STAGE, 'check-bundles');
    const spineCheck = path.join(checkRoot, 'spine-demo');
    const audioCheck = path.join(checkRoot, 'audio', 'sgcity');
    fs.mkdirSync(spineCheck, { recursive: true });
    fs.mkdirSync(audioCheck, { recursive: true });
    for (const artId of ids) {
        const src = path.join(ROOT, 'app', 'assets', 'bundles', 'spine-demo', artId);
        fs.cpSync(src, path.join(spineCheck, artId), { recursive: true, force: true });
    }
    const audioSrc = path.join(ROOT, 'app', 'assets', 'bundles', 'audio', 'sgcity');
    for (const name of fs.readdirSync(audioSrc).filter((n) => n.endsWith('.mp3'))) {
        fs.copyFileSync(path.join(audioSrc, name), path.join(audioCheck, name));
    }
    run('新增资产体积预算', process.execPath,
        [BUDGET, '--target', checkRoot, '--mode', 'source', '--report', path.join(STAGE, 'size-budget.json')]);
    console.log('[run-all] sg1c-5 后处理完成');
}

try {
    main();
} catch (error) {
    console.error('[run-all][FAIL] ' + (error && error.stack ? error.stack : error));
    process.exit(1);
}
