#!/usr/bin/env node
/**
 * 兼容入口：体积预算已合并到 check-sgcity-size.cjs。
 *
 * 为什么保留本文件：sg1c-2 的批量脚本与旧文档仍按 --mode/--target/--main 调它。
 * 真正的门禁只有一份实现；本文件只做参数翻译，避免两条工具再次分叉。
 *
 * 新入口：
 *   node tools/asset-pipeline/check-sgcity-size.cjs                # 源 bundle 口径
 *   node tools/asset-pipeline/check-sgcity-size.cjs <构建目录>     # 微信产物口径，认 subpackages/
 */
'use strict';

const path = require('path');
const { spawnSync } = require('child_process');

const MAIN_TOOL = path.join(__dirname, 'check-sgcity-size.cjs');

function parse(argv) {
    const out = { mode: 'source', target: '', main: '', report: '', help: false };
    for (let i = 0; i < argv.length; i += 1) {
        const key = argv[i];
        if (key === '--mode') out.mode = argv[++i];
        else if (key === '--target') out.target = argv[++i];
        else if (key === '--main') out.main = argv[++i];
        else if (key === '--report') out.report = argv[++i];
        else if (key === '--help') out.help = true;
        else throw new Error(`未知参数：${key}`);
    }
    if (out.mode !== 'source' && out.mode !== 'build') {
        throw new Error('--mode 只能是 source 或 build');
    }
    return out;
}

function main() {
    const args = parse(process.argv.slice(2));
    if (args.help) {
        console.log('已合并到 check-sgcity-size.cjs。用法：');
        console.log('  node check-sgcity-size.cjs                # 源 bundle 口径');
        console.log('  node check-sgcity-size.cjs <构建目录>     # 产物口径，认 subpackages/');
        return 0;
    }

    const forwarded = [];
    if (args.report) {
        forwarded.push('--report', path.resolve(args.report));
    }
    if (args.mode === 'build') {
        if (!args.target) {
            throw new Error('build 模式需要 --target <构建目录或构建目录下的 subpackages>');
        }
        let buildDir = path.resolve(args.target);
        if (path.basename(buildDir) === 'subpackages') {
            buildDir = path.dirname(buildDir);
        }
        forwarded.push(buildDir);
    } else if (args.target) {
        const resolved = path.resolve(args.target);
        console.warn(`[体积] 源口径固定检查 app/assets/bundles；忽略旧参数 --target ${resolved}`);
    }

    const result = spawnSync(process.execPath, [MAIN_TOOL, ...forwarded], { stdio: 'inherit' });
    if (result.error) {
        console.error(`[体积] 启动合并后的门禁失败：${result.error.message}`);
        return 2;
    }
    return result.status === null ? 1 : result.status;
}

try {
    process.exit(main());
} catch (error) {
    console.error(error.message);
    process.exit(2);
}
