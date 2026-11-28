#!/usr/bin/env node
/**
 * AI 正式美术生成入口（本地 H3-Image 通道）。
 *
 * 用法：
 *   node tools/asset-pipeline/gen-ai-art-local.cjs [选项]
 *
 *   --dry-run             只列计划，不真出图
 *   --only roles|skills   只跑一类
 *   --limit N             只跑前 N 张（冒烟用）
 *   --force               已存在的图也重出
 *   --skip-render         出完不自动跑 art-render.py
 *
 * 与 gen-ai-art.cjs（matrix 付费通道）的关系：
 *   两个入口共享同一份提示词批次（doc/assets/art-prompts/）
 *   与同一套后处理，差别只在「谁来出图」。
 *   本地通道打的是 http://127.0.0.1:8633 上的 MiniMax-H3-Image，
 *   不消耗 matrix 付费额度，出图全在本机 GPU 上跑。
 *
 * 失败时的行为与 matrix 通道一致：
 *   已经下载好的图原样保留，不清空、不回退，最后以非 0 退出。
 *   绝不能因为生成失败就把 bundle 清空——那等于把能看的灰模换成一堆空白。
 */

'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const repoRoot = path.resolve(__dirname, '..', '..');
const promptDir = path.join(repoRoot, 'doc', 'assets', 'art-prompts');
const aiDir = path.join(repoRoot, 'serve', 'build', 'ai-art');

const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STEPS = Number(process.env.H3_STEPS || 3);
const RETRIES = Number(process.env.H3_RETRIES || 2);
const POLL_MS = Number(process.env.H3_POLL_MS || 1000);
const JOB_TIMEOUT_MS = Number(process.env.H3_JOB_TIMEOUT_MS || 600000);

const argv = process.argv.slice(2);
const has = (f) => argv.indexOf(f) >= 0;
const opt = (f, d) => {
    const i = argv.indexOf(f);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : d;
};

const dryRun = has('--dry-run');
const force = has('--force');
const skipRender = has('--skip-render');
const only = opt('--only', '');
const limit = Number(opt('--limit', '0')) || 0;

/** 「1K」= 长边 1024，与 matrix 通道的 area 口径一致。 */
const AREA_LONG = { '1K': 1024, '2K': 2048 };

function fail(msg, code) {
    console.error('[AI 本地美术][FAIL] ' + msg);
    process.exit(code === undefined ? 1 : code);
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

/** aspect_ratio + area -> 像素尺寸（VAE 要 16 的倍数）。 */
function sizeOf(aspect, area) {
    const long = AREA_LONG[area] || 1024;
    const parts = String(aspect || '1:1').split(':');
    const rw = Number(parts[0]) || 1;
    const rh = Number(parts[1]) || 1;
    let w;
    let h;
    if (rw >= rh) {
        w = long;
        h = Math.round((long * rh) / rw);
    } else {
        h = long;
        w = Math.round((long * rw) / rh);
    }
    const a = Math.max(256, Math.round(w / 16) * 16);
    const b = Math.max(256, Math.round(h / 16) * 16);
    return [a, b];
}

/** 同一张图重跑要出同一张：种子取资源 id，批次里没写死就按 id 推。 */
function seedOf(file) {
    const m = /(\d+)/.exec(String(file || ''));
    return m ? Number(m[1]) : null;
}

function batchFiles() {
    const out = [];
    for (const kind of ['roles', 'skills']) {
        if (only && only !== kind) {
            continue;
        }
        const dir = path.join(promptDir, kind);
        if (!fs.existsSync(dir)) {
            continue;
        }
        for (const name of fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort()) {
            out.push({ kind: kind, file: path.join(dir, name) });
        }
    }
    return out;
}

async function httpJson(url, opts) {
    const r = await fetch(url, opts);
    const text = await r.text();
    let json = null;
    try {
        json = JSON.parse(text);
    } catch (e) {
        json = null;
    }
    if (!r.ok) {
        const detail = json ? JSON.stringify(json) : text.slice(0, 300);
        throw new Error('HTTP ' + r.status + ' ' + detail);
    }
    return json;
}

async function submitJob(body) {
    const res = await httpJson(BASE + '/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!res || !res.id) {
        throw new Error('服务端没返回 job id: ' + JSON.stringify(res));
    }
    return res.id;
}

async function waitJob(id) {
    const t0 = Date.now();
    for (;;) {
        const j = await httpJson(BASE + '/api/jobs/' + id);
        if (j.status === 'completed') {
            return j;
        }
        if (j.status === 'failed' || j.status === 'interrupted') {
            throw new Error('job ' + j.status + ': ' + (j.error || '(无错误信息)'));
        }
        if (Date.now() - t0 > JOB_TIMEOUT_MS) {
            throw new Error('job 超时（' + JOB_TIMEOUT_MS + 'ms）');
        }
        await sleep(POLL_MS);
    }
}

async function download(url, dest) {
    const r = await fetch(BASE + url);
    if (!r.ok) {
        throw new Error('下载 HTTP ' + r.status);
    }
    const buf = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(dest, buf);
    return buf.length;
}

async function health() {
    const j = await httpJson(BASE + '/api/health');
    if (!j || j.status !== 'ok' || !j.loaded) {
        throw new Error('服务没就绪: ' + JSON.stringify(j));
    }
    return j;
}

async function main() {
    let hk = null;
    try {
        hk = await health();
    } catch (e) {
        fail('连不上本地 H3-Image（' + BASE + '）：' + e.message);
    }
    console.log('[AI 本地美术] 服务：' + BASE
        + ' 模型=' + hk.model + ' steps=' + hk.steps + ' 增强器=' + hk.prompt_enhancer);

    const batches = batchFiles();
    if (batches.length === 0) {
        fail('找不到提示词批次文件，先跑 node tools/asset-pipeline/build-art-prompts.cjs');
    }

    let total = 0;
    const plan = [];
    for (const b of batches) {
        const j = JSON.parse(fs.readFileSync(b.file, 'utf8'));
        for (const req of j.requests) {
            total++;
            const out = path.join(aiDir, req.output_file);
            const exists = fs.existsSync(out) && fs.statSync(out).size > 0;
            plan.push({ kind: b.kind, batch: path.basename(b.file), req: req, out: out, exists: exists });
        }
    }
    console.log('[AI 本地美术] 提示词批次 ' + batches.length + ' 个，共 ' + total + ' 张');

    if (dryRun) {
        for (const p of plan) {
            const sz = sizeOf(p.req.aspect_ratio, p.req.area);
            console.log('  ' + p.kind + ' ' + p.req.output_file
                + ' ' + sz[0] + 'x' + sz[1]
                + ' seed=' + seedOf(p.req.output_file)
                + (p.exists ? ' [已有]' : ''));
        }
        console.log('[AI 本地美术][dry-run] 不实际调用生成。');
        return 0;
    }

    fs.mkdirSync(aiDir, { recursive: true });

    let ok = 0;
    let skipped = 0;
    const failed = [];
    const started = Date.now();

    for (const p of plan) {
        if (limit && ok + failed.length >= limit) {
            break;
        }
        if (p.exists && !force) {
            skipped++;
            continue;
        }
        const req = p.req;
        const sz = sizeOf(req.aspect_ratio, req.area);
        const body = {
            mode: 't2i',
            prompt: req.prompt,
            width: sz[0],
            height: sz[1],
            seed: seedOf(req.output_file),
            steps: STEPS,
            generation_area: 'requested',
        };
        let lastErr = null;
        let done = false;
        for (let attempt = 0; attempt <= RETRIES && !done; attempt++) {
            try {
                const id = await submitJob(body);
                const job = await waitJob(id);
                const bytes = await download(job.image_url, p.out);
                ok++;
                done = true;
                const secs = job.generation_seconds
                    ? Number(job.generation_seconds).toFixed(1) : '?';
                console.log('  [' + (ok + skipped + failed.length) + '/' + total + '] '
                    + req.output_file + ' ' + sz[0] + 'x' + sz[1]
                    + ' ' + (bytes / 1024).toFixed(0) + 'KB'
                    + ' ' + secs + 's steps=' + job.steps_used
                    + ' peak=' + (job.peak_vram_gb ? job.peak_vram_gb.toFixed(2) : '?') + 'GB');
            } catch (e) {
                lastErr = e;
                console.error('  [WARN] ' + req.output_file + ' 第 ' + (attempt + 1)
                    + ' 次失败：' + e.message);
                await sleep(2000);
            }
        }
        if (!done) {
            failed.push({ file: req.output_file, err: String(lastErr && lastErr.message) });
        }
    }

    const mins = ((Date.now() - started) / 60000).toFixed(1);
    console.log('[AI 本地美术] 完成 ' + ok + ' 张，跳过已有 ' + skipped
        + ' 张，失败 ' + failed.length + ' 张，耗时 ' + mins + ' 分钟');

    if (failed.length) {
        console.error('[AI 本地美术] 失败清单：');
        for (const f of failed) {
            console.error('  ' + f.file + ' —— ' + f.err);
        }
        console.error('[AI 本地美术] **已出货的图保持不变**——程序化灰模继续顶着。');
    }

    if (ok === 0 && skipped === 0) {
        fail('一张都没生成出来，已出货资源保持不变。');
    }

    if (!skipRender && ok > 0) {
        const render = spawnSync('python', [
            path.join(repoRoot, 'tools', 'asset-pipeline', 'art-render.py'),
            '--mode', 'ai', '--ai-dir', aiDir, '--root', repoRoot,
        ], { stdio: 'inherit' });
        if (render.status !== 0) {
            fail('art-render.py 退出码 ' + render.status);
        }
        console.log('[AI 本地美术][OK] 正式美术已落 bundle，'
            + '接着跑 build-manifest.cjs 与 validate-assets.cjs。');
    }

    return failed.length ? 2 : 0;
}

main().then((code) => process.exit(code)).catch((e) => {
    console.error('[AI 本地美术][FAIL] ' + (e && e.stack ? e.stack : e));
    process.exit(1);
});