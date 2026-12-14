#!/usr/bin/env node
/**
 * 补齐 5 张缺失的建筑/功能页专属底图（6 步 + native 4MP 1536x2720 -> 750x1334 压缩 JPG + .meta）。
 * 上半屏展现清晰汉末场景与局部暖光，下半屏自然压暗留给旧铜框 UI 卡片，风格与酒馆/医帐完全统一。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STAGE = path.resolve(process.env.SGCITY_INTERIOR_STAGE || 'E:/youxiworkspace/_tmp/round4-interiors-4mp');
const UI_ATLAS = path.join(ROOT, 'app', 'assets', 'bundles', 'ui', 'atlas');
const STEPS = Number(process.env.H3_STEPS || 6);
const GEN_AREA = process.env.H3_GENERATION_AREA || 'native';
const FORCE = process.argv.includes('--force');

const STYLE = 'Full-screen vertical 9:16 mobile game background illustration in Late Han Dynasty Three Kingdoms style, fine Chinese dark ink outlines with muted ink-and-color painting (水墨设色). Upper third shows clear architectural details and localized warm amber firelight/lantern light; lower two-thirds naturally fade into deep dark slate-charcoal shadow (#10141A) for clean UI readability. Completely empty scene: NO people, NO characters, NO UI panels, NO frames, NO text, NO letters.';

const JOBS = [
    { key: 'bg-workshop-interior', seed: 47001, desc: 'Interior of a Late Han military blacksmith workshop: upper half shows a glowing brick coal forge with warm orange-amber embers, heavy iron anvil on a timber stump, racks of forged Han broadswords, spears, and tongs along dark plank walls; lower half fades smoothly into dark shadowed earthen floor' },
    { key: 'bg-manor-interior', seed: 47002, desc: 'Evening courtyard of a Late Han fortified city manor: upper half shows dark tiled timber granary eaves lit by two warm paper lanterns, stacked grain sacks, neat timber logs, and a small stone-edged herb garden under cool misty dusk sky; lower half fades smoothly into dark shadowed courtyard flagstones' },
    { key: 'bg-warehouse-interior', seed: 47003, desc: 'Interior of a Late Han military supply storehouse: upper half shows heavy dark timber shelving, iron-bound wooden supply chests, unglazed ceramic jars, and a single hanging warm bronze oil lamp casting soft amber light across wood grain; lower half fades smoothly into deep shadowed wooden floorboards' },
    { key: 'bg-tower-exterior', seed: 47004, desc: 'Exterior view of an ancient Late Han octagonal stone trial pagoda rising out of cold slate-grey mountain mist: upper half shows the towering weathered grey-stone pagoda silhouetted against misty craggy northern peaks with subtle warm brazier light glowing inside narrow upper windows; lower half fades smoothly into dark mist and shadowed stone steps' },
    { key: 'bg-quests-desk', seed: 47005, desc: 'Interior of a Late Han military command study: upper half shows a dark lacquered wooden desk with tied bamboo slips, rolled silk maps, a tarnished bronze official seal, and a warm flickering oil lamp casting amber glow on plank walls; lower half fades smoothly into deep dark shadow' },
];

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

async function httpJson(url, options) {
    const res = await fetch(url, options);
    const txt = await res.text();
    let json = null;
    try { json = JSON.parse(txt); } catch (_) {}
    if (!res.ok) throw new Error(`HTTP ${res.status} ${txt.slice(0, 200)}`);
    return json;
}

async function generateImage(prompt, seed, outPath) {
    if (!FORCE && fs.existsSync(outPath) && fs.statSync(outPath).size > 5000) {
        return { skipped: true };
    }
    const job = await httpJson(`${BASE}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            mode: 't2i', prompt, width: 1536, height: 2720, seed, steps: STEPS, generation_area: GEN_AREA,
        }),
    });
    if (!job?.id) throw new Error('No job id returned');
    const t0 = Date.now();
    for (;;) {
        const st = await httpJson(`${BASE}/api/jobs/${job.id}`);
        if (st.status === 'completed' && st.image_url) {
            const img = await fetch(`${BASE}${st.image_url}`);
            if (!img.ok) throw new Error(`Download failed ${img.status}`);
            fs.writeFileSync(outPath, Buffer.from(await img.arrayBuffer()));
            return { skipped: false, sec: st.generation_seconds ?? Math.round((Date.now() - t0) / 1000) };
        }
        if (st.status === 'failed' || st.status === 'interrupted') throw new Error(`Job ${st.status}`);
        if (Date.now() - t0 > 360000) throw new Error('Job timeout');
        await sleep(1000);
    }
}

function uuidFor(key) {
    const hex = crypto.createHash('sha256').update(`sgcity-bg:${key}`).digest('hex').slice(0, 32);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function writeJpgMeta(metaPath, uuid, displayName) {
    if (fs.existsSync(metaPath)) return;
    const meta = {
        ver: '1.0.27', importer: 'image', imported: true, uuid, files: ['.json', '.jpg'],
        subMetas: {
            '6c48a': {
                importer: 'texture', uuid: `${uuid}@6c48a`, displayName, id: '6c48a', name: 'texture',
                userData: {
                    wrapModeS: 'repeat', wrapModeT: 'repeat', minfilter: 'linear', magfilter: 'linear',
                    mipfilter: 'none', anisotropy: 0, isUuid: true, imageUuidOrDatabaseUri: uuid, visible: false,
                },
                ver: '1.0.22', imported: true, files: ['.json'], subMetas: {},
            },
        },
        userData: { type: 'texture', hasAlpha: false, fixAlphaTransparencyArtifacts: false, redirect: `${uuid}@6c48a` },
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
}

function toJpg(src, dst) {
    const py = `
from PIL import Image, ImageOps
im = ImageOps.fit(Image.open(r'''${src}''').convert('RGB'), (750, 1334), method=Image.Resampling.LANCZOS, centering=(0.5, 0.25))
im.save(r'''${dst}''', 'JPEG', quality=80, optimize=True)
`;
    execFileSync('python', ['-c', py], { stdio: 'pipe' });
}

async function main() {
    fs.mkdirSync(STAGE, { recursive: true });
    const health = await httpJson(`${BASE}/api/health`);
    if (!health?.loaded) throw new Error('H3-Image not ready');
    console.log(`[interiors] H3-Image ready: ${health.model} (steps=${STEPS}, area=${GEN_AREA})`);
    for (const j of JOBS) {
        const raw = path.join(STAGE, `${j.key}.png`);
        const r = await generateImage(`${j.desc}. ${STYLE}`, j.seed, raw);
        const dst = path.join(UI_ATLAS, `${j.key}.jpg`);
        toJpg(raw, dst);
        writeJpgMeta(`${dst}.meta`, uuidFor(j.key), j.key);
        console.log(`  [bg] ${j.key}.jpg (${r.skipped ? 'cached' : `${r.sec}s`}) -> ${Math.round(fs.statSync(dst).size / 1024)}KB`);
    }
    console.log('[interiors] ALL DONE');
}

main().catch((err) => { console.error('[interiors][FAIL]', err); process.exit(1); });
