#!/usr/bin/env node
/**
 * 探索网格与火炬手绘图标重绘脚本（6 步 + native 4MP 2048x2048 -> 128x128 透明 WebP）。
 * 直接覆盖 app/assets/bundles/config/grid/sgcity-*.webp（保留已有 .meta UUID）。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STAGE = path.resolve(process.env.SGCITY_GRID_ICON_STAGE || 'E:/youxiworkspace/_tmp/round4-grid-icons-4mp');
const GRID_DIR = path.join(ROOT, 'app', 'assets', 'bundles', 'config', 'grid');
const STEPS = Number(process.env.H3_STEPS || 6);
const GEN_AREA = process.env.H3_GENERATION_AREA || 'native';
const FORCE = process.argv.includes('--force');

const ICON_STYLE = 'Single centered tactical map icon for a Late Han Dynasty Three Kingdoms strategy game, drawn in crisp fine Chinese dark ink outlines with rich muted ink-and-color painting (水墨设色), bold readable silhouette at small mobile size, subtle warm amber highlight on weathered metal/wood/cloth. Isolated cleanly on a completely flat pure solid white (#FFFFFF) seamless background, generous white margin on all sides, no drop shadow, no frame, no border, no text, no letters.';

const ICONS = [
    { key: 'sgcity-item-torch', seed: 46001, desc: 'A blazing ancient Han wooden marching torch wrapped with oiled hemp cloth and iron bands, bright warm golden-amber flame rising vertically from the top' },
    { key: 'sgcity-grid-battle', seed: 46002, desc: 'A weathered dark-crimson iron-rimmed Han wooden war shield crossed behind a notched steel ring-pommel broadsword with a knotted ochre-yellow turban cloth tied around the hilt' },
    { key: 'sgcity-grid-elite', seed: 46003, desc: 'A menacing heavy dark-iron horned war helmet mounted over crossed double-edged steel battleaxes with tarnished bronze spikes and tattered crimson tassel' },
    { key: 'sgcity-grid-boss', seed: 46004, desc: 'An imposing ornate crimson-and-gold Three Kingdoms warlord battle standard banner mounted on a bronze dragon-finial pole with crossed halberds behind it' },
    { key: 'sgcity-grid-chest', seed: 46095, desc: 'A closed heavy antique wooden treasure box chest reinforced with dark iron straps, bronze corner brackets, and a tarnished brass padlock in the center, three-quarter front view' },
    { key: 'sgcity-grid-herb', seed: 46006, desc: 'A fresh bundle of vibrant jade-green medicinal herbs and mountain ginseng roots tied neatly with coarse hemp twine' },
    { key: 'sgcity-grid-forage', seed: 46007, desc: 'A plump coarse burlap grain sack tied with rope beside two golden-ochre sheaves of harvested wheat stalks' },
    { key: 'sgcity-grid-mine', seed: 46008, desc: 'A jagged cluster of dark slate-blue raw iron ore crystals with metallic silver-grey veins resting beside a wooden-handled iron miner pickaxe' },
    { key: 'sgcity-grid-event', seed: 46009, desc: 'A mysterious weathered stone roadside shrine lantern with a warm glowing amber oil flame inside its carved wooden lattice window' },
    { key: 'sgcity-grid-entry', seed: 46010, desc: 'A miniature sturdy Han Dynasty grey-brick city gatehouse arch with dark timber roof eaves and two small crimson banners flanking the gate' },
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
            mode: 't2i',
            prompt,
            width: 2048,
            height: 2048,
            seed,
            steps: STEPS,
            generation_area: GEN_AREA,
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
        if (st.status === 'failed' || st.status === 'interrupted') {
            throw new Error(`Job ${st.status}: ${st.error || 'unknown'}`);
        }
        if (Date.now() - t0 > 360000) throw new Error('Job timeout');
        await sleep(1000);
    }
}

function cutoutIconToWebp(src, dst) {
    const py = `
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

im = Image.open(r'''${src}''').convert('RGBA').resize((512, 512), Image.Resampling.LANCZOS)
arr = np.array(im, dtype=np.uint8)
H, W = arr.shape[:2]
rgb = arr[:, :, :3].astype(np.int16)
is_bg = (rgb.min(axis=2) >= 224) & ((rgb.max(axis=2) - rgb.min(axis=2)) <= 28)
visited = np.zeros((H, W), dtype=bool)
q = deque()
for x in range(W):
    if is_bg[0, x]: visited[0, x] = True; q.append((0, x))
    if is_bg[H-1, x]: visited[H-1, x] = True; q.append((H-1, x))
for y in range(H):
    if is_bg[y, 0]: visited[y, 0] = True; q.append((y, 0))
    if is_bg[y, W-1]: visited[y, W-1] = True; q.append((y, W-1))
while q:
    cy, cx = q.popleft()
    for dy, dx in ((-1,0),(1,0),(0,-1),(0,1)):
        ny, nx = cy + dy, cx + dx
        if 0 <= ny < H and 0 <= nx < W and not visited[ny, nx] and is_bg[ny, nx]:
            visited[ny, nx] = True
            q.append((ny, nx))

alpha = np.where(visited, 0, 255).astype(np.uint8)
eroded = np.array(Image.fromarray(alpha, mode='L').filter(ImageFilter.MinFilter(3)), dtype=np.uint8)
border = (alpha == 255) & (eroded == 0)
bright = border & (rgb.min(axis=2) >= 185)
alpha[bright] = np.clip((245 - rgb.mean(axis=2)[bright]) * 4.0, 0, 255).astype(np.uint8)
alpha_s = np.array(Image.fromarray(alpha, mode='L').filter(ImageFilter.GaussianBlur(0.5)), dtype=np.uint8)
alpha = np.where(visited, 0, np.minimum(alpha, alpha_s))
arr[:, :, 3] = alpha
out = Image.fromarray(arr, mode='RGBA')
bbox = out.getbbox()
if bbox:
    x0, y0, x1, y1 = bbox
    out = out.crop((x0, y0, x1, y1))
# 居中等比放进 128x128 透明画布（四周留 6px 呼吸边距）
canvas = Image.new('RGBA', (128, 128), (0, 0, 0, 0))
out.thumbnail((116, 116), Image.Resampling.LANCZOS)
canvas.paste(out, ((128 - out.width) // 2, (128 - out.height) // 2), out)
canvas.save(r'''${dst}''', 'WEBP', quality=88, method=6)
`;
    execFileSync('python', ['-c', py], { stdio: 'pipe' });
}

async function main() {
    fs.mkdirSync(STAGE, { recursive: true });
    const health = await httpJson(`${BASE}/api/health`);
    if (!health?.loaded) throw new Error(`H3-Image not ready: ${JSON.stringify(health)}`);
    console.log(`[grid-icons] H3-Image ready: ${health.model} (steps=${STEPS}, area=${GEN_AREA})`);
    for (const item of ICONS) {
        const raw = path.join(STAGE, `${item.key}.png`);
        const r = await generateImage(`${item.desc}. ${ICON_STYLE}`, item.seed, raw);
        const dst = path.join(GRID_DIR, `${item.key}.webp`);
        cutoutIconToWebp(raw, dst);
        console.log(`  [icon] ${item.key}.webp (${r.skipped ? 'cached' : `${r.sec}s`}) -> ${Math.round(fs.statSync(dst).size / 1024)}KB`);
    }
    console.log('[grid-icons] ALL DONE');
}

main().catch((err) => {
    console.error('[grid-icons][FAIL]', err);
    process.exit(1);
});
