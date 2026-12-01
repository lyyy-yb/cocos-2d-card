#!/usr/bin/env node
/**
 * 《三国模拟城池》sg1c-5 本地出图入口。
 *
 * 只调用本机 H3-Image（127.0.0.1:8633），不接付费通道、不上传素材。
 * 中间产物写仓库外暂存目录，合格后再由 install-sgcity.cjs 量化装包。
 *
 * 用法：node tools/asset-pipeline/sgcity/gen-local.cjs [--dry-run] [--limit N] [--force]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HERE = __dirname;
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STAGE = path.resolve(process.env.SGCITY_ART_STAGE || 'E:/youxiworkspace/.workbuddy/art-review/sg1c-5');
const RAW = path.join(STAGE, 'raw');
const LOG = path.join(HERE, 'generation-log.json');
const STEPS = Number(process.env.H3_STEPS || 3);
const POLL_MS = Number(process.env.H3_POLL_MS || 1000);
const TIMEOUT_MS = Number(process.env.H3_JOB_TIMEOUT_MS || 600000);

const argv = process.argv.slice(2);
const opt = (name, fallback) => {
    const i = argv.indexOf(name);
    return i >= 0 && argv[i + 1] ? argv[i + 1] : fallback;
};
const dryRun = argv.includes('--dry-run');
const force = argv.includes('--force');
const limit = Number(opt('--limit', '0')) || 0;

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function httpJson(url, options) {
    const response = await fetch(url, options);
    const text = await response.text();
    let json = null;
    try { json = JSON.parse(text); } catch (_) { json = null; }
    if (!response.ok) {
        throw new Error(`HTTP ${response.status} ${json ? JSON.stringify(json) : text.slice(0, 200)}`);
    }
    return json;
}

function sizeOf(aspect, area) {
    const long = area === '2K' ? 2048 : 1024;
    const [rw, rh] = String(aspect || '1:1').split(':').map(Number);
    let w = long;
    let h = long;
    if (rw >= rh) h = Math.round((long * rh) / rw);
    else w = Math.round((long * rw) / rh);
    return [Math.max(256, Math.round(w / 16) * 16), Math.max(256, Math.round(h / 16) * 16)];
}

/** 同一张图重跑要出同一张：种子从文件名里的数字推导。 */
function seedOf(fileName) {
    const match = /(\d+)/.exec(String(fileName));
    return match ? Number(match[1]) : null;
}

function sha256(buf) {
    return crypto.createHash('sha256').update(buf).digest('hex');
}

async function generateOne(req) {
    const dest = path.join(RAW, req.output_file);
    if (!force && fs.existsSync(dest) && fs.statSync(dest).size > 0) {
        return { status: 'skipped', bytes: fs.statSync(dest).size };
    }
    const [width, height] = sizeOf(req.aspect_ratio, req.area);
    const seed = seedOf(req.output_file);
    const submitted = await httpJson(`${BASE}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            mode: 't2i',
            prompt: req.prompt,
            width,
            height,
            seed,
            steps: STEPS,
            generation_area: 'requested',
        }),
    });
    if (!submitted || !submitted.id) throw new Error('服务端没返回 job id');
    const started = Date.now();
    for (;;) {
        const job = await httpJson(`${BASE}/api/jobs/${submitted.id}`);
        if (job.status === 'completed') {
            if (!job.image_url) throw new Error('任务完成但没有图片');
            const response = await fetch(`${BASE}${job.image_url}`);
            if (!response.ok) throw new Error(`下载 HTTP ${response.status}`);
            const buf = Buffer.from(await response.arrayBuffer());
            fs.writeFileSync(dest, buf);
            return {
                status: 'generated',
                bytes: buf.length,
                sha256: sha256(buf),
                jobId: submitted.id,
                seconds: job.generation_seconds || null,
                peakVramGb: job.peak_vram_gb || null,
                stepsUsed: job.steps_used || null,
                elapsedSeconds: Math.round((Date.now() - started) / 1000),
            };
        }
        if (job.status === 'failed' || job.status === 'interrupted') {
            throw new Error(`job ${job.status}: ${job.error || '(无错误信息)'}`);
        }
        if (Date.now() - started > TIMEOUT_MS) throw new Error('任务超时');
        await sleep(POLL_MS);
    }
}

async function main() {
    const batch = JSON.parse(fs.readFileSync(path.join(HERE, 'prompts.json'), 'utf8'));
    fs.mkdirSync(RAW, { recursive: true });
    const plan = limit ? batch.requests.slice(0, limit) : batch.requests;
    console.log(`[sg1c-5] 本地出图 ${plan.length} 张，服务 ${BASE}，暂存 ${RAW}`);
    if (dryRun) {
        for (const req of plan) {
            const [w, h] = sizeOf(req.aspect_ratio, req.area);
            console.log(`  ${req.output_file} ${w}x${h} seed=${seedOf(req.output_file)} ${req.name}`);
        }
        return 0;
    }
    const health = await httpJson(`${BASE}/api/health`);
    if (!health || health.status !== 'ok' || !health.loaded) {
        throw new Error(`本地出图服务未就绪：${JSON.stringify(health)}`);
    }
    const log = fs.existsSync(LOG) ? JSON.parse(fs.readFileSync(LOG, 'utf8')) : { model: health.model, steps: STEPS, outputs: {} };
    log.model = health.model;
    log.steps = STEPS;
    let ok = 0;
    let skipped = 0;
    const failed = [];
    for (const req of plan) {
        try {
            const result = await generateOne(req);
            if (result.status === 'skipped') {
                skipped++;
                console.log(`  [skip] ${req.output_file} ${Math.round(result.bytes / 1024)}KB`);
            } else {
                ok++;
                console.log(`  [ok] ${req.output_file} ${Math.round(result.bytes / 1024)}KB `
                    + `${result.seconds ?? '?'}s seed=${seedOf(req.output_file)}`);
            }
            const dest = path.join(RAW, req.output_file);
            const bytes = fs.existsSync(dest) ? fs.readFileSync(dest) : null;
            log.outputs[req.output_file] = {
                artId: req.artId,
                kind: req.kind,
                prompt: req.prompt,
                promptSha256: sha256(Buffer.from(req.prompt, 'utf8')),
                width: sizeOf(req.aspect_ratio, req.area)[0],
                height: sizeOf(req.aspect_ratio, req.area)[1],
                seed: seedOf(req.output_file),
                steps: STEPS,
                source: 'local-h3-image',
                model: health.model,
                sha256: bytes ? sha256(bytes) : null,
            };
        } catch (error) {
            failed.push({ file: req.output_file, error: String(error.message || error) });
            console.error(`  [WARN] ${req.output_file}：${error.message || error}`);
        }
    }
    fs.writeFileSync(LOG, JSON.stringify(log, null, 2) + '\n', 'utf8');
    console.log(`[sg1c-5] 完成 ${ok} 张，跳过 ${skipped} 张，失败 ${failed.length} 张`);
    if (failed.length) {
        for (const f of failed) console.error(`  ${f.file} —— ${f.error}`);
        return 2;
    }
    return 0;
}

main().then((code) => process.exit(code)).catch((error) => {
    console.error('[sg1c-5][FAIL] ' + (error && error.stack ? error.stack : error));
    process.exit(1);
});
