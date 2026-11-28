#!/usr/bin/env node
/**
 * AI 正式美术生成入口。
 *
 * 用法：
 *   node tools/asset-pipeline/gen-ai-art.cjs [--dry-run]
 *
 * <p>做四件事：
 * <ol>
 *   <li>读 build-art-prompts.cjs 产出的批次文件；</li>
 *   <li>逐批调 matrix 的 generate_image；</li>
 *   <li>把成功生成的图按 node_id 下载到本地；</li>
 *   <li>交给 art-render.py 套画框落 bundle。</li>
 * </ol>
 *
 * <p><b>失败时的行为很重要</b>：任何一批失败（最常见的是 402 无额度），
 * 脚本**原样保留已出货的图**，打印补救办法后以非 0 退出。
 * 绝不能因为生成失败就把 bundle 清空——那等于把能看的灰模换成一堆空白。
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..', '..');
// 提示词批次以 doc/assets/art-prompts/ 为准（已入库，任何通道都能消费）；
// 旧的构建目录留作兼容。
const promptDir = fs.existsSync(path.join(repoRoot, 'doc', 'assets', 'art-prompts'))
    ? path.join(repoRoot, 'doc', 'assets', 'art-prompts')
    : path.join(repoRoot, 'serve', 'build', 'art-prompts');
const aiDir = path.join(repoRoot, 'serve', 'build', 'ai-art');
const dryRun = process.argv.includes('--dry-run');

function fail(msg, code) {
    console.error('[AI 美术][FAIL] ' + msg);
    process.exit(code === undefined ? 1 : code);
}

function batchFiles() {
    const out = [];
    for (const kind of ['roles', 'skills']) {
        const dir = path.join(promptDir, kind);
        if (!fs.existsSync(dir)) {
            continue;
        }
        for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
            out.push(path.join(dir, name));
        }
    }
    return out;
}

function callCli(args, timeoutMs) {
    const res = spawnSync('mcode-tools', args, {
        encoding: 'utf8',
        maxBuffer: 64 * 1024 * 1024,
        timeout: timeoutMs,
        shell: process.platform === 'win32',
    });
    return res;
}

function parseJsonLoose(text) {
    const t = text.replace(/^[^\{]*(\{[\s\S]*\})[^\}]*$/, '$1');
    try {
        return JSON.parse(t);
    } catch (e) {
        return null;
    }
}

async function main() {
    const batches = batchFiles();
    if (batches.length === 0) {
        fail('找不到提示词批次文件，先跑 node tools/asset-pipeline/build-art-prompts.cjs');
    }
    console.log('[AI 美术] 批次 ' + batches.length + ' 个');
    if (dryRun) {
        for (const b of batches) {
            const j = JSON.parse(fs.readFileSync(b, 'utf8'));
            console.log('  ' + path.basename(b) + ' -> ' + j.requests.length + ' 张');
        }
        console.log('[AI 美术][dry-run] 不实际调用生成。');
        return 0;
    }

    fs.mkdirSync(aiDir, { recursive: true });
    const nodeIds = [];
    for (const batch of batches) {
        const res = callCli([
            'connector', 'call', 'connector__matrix__generate_image', '--args-file', batch,
        ], 600000);
        const out = (res.stdout || '') + (res.stderr || '');
        const json = parseJsonLoose(out);
        const okCount = json && json.success_items ? json.success_items.length : 0;
        if (!json || okCount === 0) {
            const msg = json && json.message ? json.message : (out || '(无输出)');
            console.error('');
            console.error('[AI 美术][FAIL] 批次 ' + path.basename(batch) + ' 一张都没生成成功。');
            console.error('  服务端返回：' + String(msg).slice(0, 400));
            console.error('');
            console.error('  常见原因（402）：账号没有可用的**付费额度**给图像生成。');
            console.error('  充值 purchased credits 或释放 plan allowance 后重跑本脚本即可。');
            console.error('  **已出货的资源没有被动过**——程序化灰模继续顶着。');
            return 1;
        }
        console.log('[AI 美术] ' + path.basename(batch) + ' 成功 ' + okCount + ' 张');
        for (const item of json.success_items) {
            if (item.node_id) {
                nodeIds.push({ node_id: item.node_id, file_name: item.file_name });
            }
        }
    }

    console.log('[AI 美术] 共 ' + nodeIds.length + ' 张，开始下载');
    let downloaded = 0;
    for (const item of nodeIds) {
        const res = callCli(['get_asset_url', item.node_id], 120000);
        const json = parseJsonLoose((res.stdout || '') + (res.stderr || ''));
        if (!json || !json.download_url) {
            console.error('  [WARN] 取不到下载地址：' + item.node_id);
            continue;
        }
        const name = item.file_name || (item.node_id + '.png');
        const outPath = path.join(aiDir, name);
        try {
            const resp = await fetch(json.download_url);
            if (!resp.ok) {
                throw new Error('HTTP ' + resp.status);
            }
            fs.writeFileSync(outPath, Buffer.from(await resp.arrayBuffer()));
            downloaded++;
        } catch (e) {
            console.error('  [WARN] 下载失败 ' + name + '：' + e.message);
        }
    }
    console.log('[AI 美术] 下载完成 ' + downloaded + ' 张到 ' + aiDir);

    if (downloaded === 0) {
        fail('一张都没下载下来，已出货资源保持不变。');
    }

    const render = spawnSync('python', [
        path.join(repoRoot, 'tools', 'asset-pipeline', 'art-render.py'),
        '--mode', 'ai', '--ai-dir', aiDir, '--root', repoRoot,
    ], { stdio: 'inherit' });
    if (render.status !== 0) {
        fail('art-render.py 退出码 ' + render.status);
    }
    console.log('[AI 美术][OK] 正式美术已落 bundle，接着跑 build-manifest.cjs 与 validate-assets.cjs。');
    return 0;
}

main().then((code) => process.exit(code));
