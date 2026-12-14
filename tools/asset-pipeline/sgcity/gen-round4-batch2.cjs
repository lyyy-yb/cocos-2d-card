#!/usr/bin/env node
/**
 * 第四轮 Batch 2：基于升级版 MiniMax-H3-Image（6 步 + native 4MP 画布 1760x2368）
 * 批量精绘：
 * 1. 4 名涿郡核心敌兵与张角首领全身去底立绘（stand.png，自动边缘泛洪去白+柔边羽化）
 * 2. 12 位高人气核心名将高清头像与半身像（icon.webp + detail.webp）
 *
 * 用法：node tools/asset-pipeline/sgcity/gen-round4-batch2.cjs [--force] [--only enemies|heroes]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STAGE = path.resolve(process.env.SGCITY_ROUND4_STAGE || 'E:/youxiworkspace/_tmp/round4-art-4mp');
const ROLE_DIR = path.join(ROOT, 'app', 'assets', 'bundles', 'role');
const STEPS = Number(process.env.H3_STEPS || 6);
const GEN_AREA = process.env.H3_GENERATION_AREA || 'native';
const FORCE = process.argv.includes('--force');
const ONLY = (() => {
    const i = process.argv.indexOf('--only');
    return i >= 0 ? process.argv[i + 1] : 'all';
})();

// 严格遵循 MiniMax-H3-Image 4MP 官方提示词规范：写可见主体、接触姿态、材质纹理、光向与纯净构图
const ENEMY_STYLE = 'Full-body standing character sprite for a Late Han Dynasty Three Kingdoms tactical RPG, viewed from front three-quarter angle at eye level, entire figure from crown of head to both armored boots fully visible with generous margin around feet and weapon. Drawn in fine Chinese dark ink outlines with muted ink-and-color painting (水墨设色), cool overcast northern daylight from upper-left with subtle rim highlights on worn iron and hemp cloth. Isolated cleanly on a completely flat pure solid white (#FFFFFF) seamless background, no ground shadow, no scenery, no floor, no text, no frame.';

const HERO_STYLE = 'Upper-body bust portrait of a Late Han Dynasty Three Kingdoms historical figure, viewed from front three-quarter angle at eye level. Drawn in fine Chinese dark ink outlines with muted ink-and-color painting (水墨设色), visible woven silk/hemp cloth grain, hand-forged hammered iron lamellar plates, tarnished bronze rivets, and realistic weathered skin texture. Warm amber lantern rim light from upper-right against a dark slate-grey misty background with soft depth falloff. Centered composition with head and shoulders fully inside frame, no text, no letters, no card border, no watermark.';

const ENEMY_JOBS = [
    {
        artId: 'sgc0101', name: '黄巾义军', seed: 44101,
        desc: 'A battle-hardened Late Han Yellow Turban rebel infantryman standing in a wide combat stance, wearing a knotted ochre-yellow cloth headscarf around his brow, weathered leather-and-iron lamellar vest over coarse dark tunic, straw-bound shin guards and leather boots. His right hand grips a notched Han ring-pommel broadsword angled downward, left hand clenched near his belt.',
    },
    {
        artId: 'sgc0102', name: '黄巾弓手', seed: 44102,
        desc: 'A lean Late Han Yellow Turban rebel archer standing in a poised three-quarter combat stance, wearing a weathered yellow cloth headband, layered dark hemp tunic with leather shoulder guards, a bamboo quiver packed with feathered arrows slung over his right shoulder. His left arm extends forward holding a curved wooden recurve bow while his right fingers draw a steel-tipped arrow ready to loose.',
    },
    {
        artId: 'sgc0103', name: '黄巾力士', seed: 44103,
        desc: 'A towering muscular Late Han Yellow Turban elite heavy brute standing firmly planted, wearing a tattered yellow headband and yellow arm-wraps, heavy rusted iron pauldrons and thick studded leather waist-guard over a scarred chest and dark battle trousers. Both hands grip the long wooden shaft of a heavy double-edged iron battleaxe resting across his front.',
    },
    {
        artId: 'sgc0190', name: '张角', seed: 44190,
        desc: 'Zhang Jiao, the charismatic Late Han Yellow Turban leader and Taoist sorcerer-general, standing tall in a commanding front-facing ritual stance. He wears an ornate weathered ochre-yellow Taoist battle robe embroidered with dark bronze talisman trim, flowing dark inner skirt, yellow silk turban crown with trailing sashes, and a long grey-streaked beard. His right hand plants a gnarled ancient wooden staff topped with fluttering yellow paper talismans vertically beside him, while his left hand raises in a Taoist incantation gesture with faint pale-gold static sparks curling around his fingertips.',
    },
];

const HERO_JOBS = [
    { artId: '10024', name: '吕布', seed: 45024, desc: 'Lu Bu, the supreme warrior general, wearing an ornate bronze-and-crimson crown with two long pheasant tail feathers, heavy dark-steel and tarnished-gold beast-face lamellar armor over a dark crimson cloak, stern proud gaze, holding the bronze-engraved shaft of a halberd resting against his right shoulder' },
    { artId: '10019', name: '周瑜', seed: 45019, desc: 'Zhou Yu, handsome refined Eastern Wu grand commander, wearing a silver-bronze scholar-general coronet, polished dark-silver and teal-lacquered lamellar chest armor over a crisp white-and-vermilion inner robe, calm confident expression' },
    { artId: '10007', name: '司马懿', seed: 45007, desc: 'Sima Yi, shrewd calculating grand strategist, wearing a dark obsidian scholar-official cap, deep plum-black brocade robe layered under understated dark-iron shoulder guards, sharp narrowed eyes, trimmed grey-streaked beard, hand resting calmly on a bamboo scroll' },
    { artId: '10025', name: '马超', seed: 45025, desc: 'Ma Chao, fierce western cavalry general, wearing a bright hammered-silver lion-crest helmet and gleaming silver scale armor over a pale fur-trimmed mantle, sharp heroic facial features, intense determined eyes' },
    { artId: '10020', name: '陆逊', seed: 45020, desc: 'Lu Xun, composed young Wu strategist-general, wearing a neat bronze-pinned cloth cap, understated slate-green and ivory layered scholar-warrior robes with light bronze shoulder plates, serene perceptive gaze' },
    { artId: '10021', name: '孙策', seed: 45021, desc: 'Sun Ce, bold youthful warrior lord of Jiangdong, wearing tarnished crimson-bronze armor with a dark fur collar and wind-swept red-brown scarf, spirited fearless smile and bright eyes' },
    { artId: '10015', name: '典韦', seed: 45015, desc: 'Dian Wei, massive fierce bodyguard general, broad weathered face with short bristling beard, heavy dark-iron sleeveless plate cuirass showing muscular scarred forearms wrapped in leather bands, intense protective glare' },
    { artId: '10016', name: '郭嘉', seed: 45016, desc: 'Guo Jia, brilliant pale Wei advisor, wearing a loose dark-ink and slate-blue silk scholar robe with fur-lined collar, slightly weary yet razor-sharp intelligent eyes, holding a small dark ceramic wine cup lightly in one hand' },
    { artId: '10026', name: '张角', seed: 45026, desc: 'Zhang Jiao, venerable Yellow Turban Taoist leader, wearing a weathered ochre-yellow silk headband and bronze-trimmed Taoist robe with talisman ribbons, long grey-streaked beard, piercing visionary eyes' },
    { artId: '10028', name: '华佗', seed: 45028, desc: 'Hua Tuo, kindly elder master physician, neat silver-white beard and bound hair, layered coarse linen and pale sage-green robes, woven bamboo herb basket strap across his shoulder, warm compassionate eyes' },
    { artId: '80016', name: '貂蝉', seed: 450168, desc: 'Diaochan, graceful Late Han noblewoman in fine realistic historical ink-and-color painting, traditional coiled hair with subtle jade hairpins, layered muted crimson and ivory-silk Han ruqun robes with delicate dark embroidered trim, poised gentle melancholic expression' },
    { artId: '10027', name: '甘宁', seed: 45027, desc: 'Gan Ning, daring river-raider Wu general, wearing dark iron scale armor draped with a vivid brocade crimson sash and small bronze bells at his waist, rugged handsome face with a bold reckless grin' },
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

async function generateImage(prompt, width, height, seed, outPath) {
    if (!FORCE && fs.existsSync(outPath) && fs.statSync(outPath).size > 5000) {
        return { skipped: true };
    }
    const job = await httpJson(`${BASE}/api/jobs`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
            mode: 't2i',
            prompt,
            width,
            height,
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

function uuidFor(seedKey) {
    const hex = crypto.createHash('sha256').update(`sgcity-r4b2:${seedKey}`).digest('hex').slice(0, 32);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function writeImageMeta(metaPath, uuid, displayName, ext, hasAlpha) {
    if (fs.existsSync(metaPath)) return;
    const meta = {
        ver: '1.0.27',
        importer: 'image',
        imported: true,
        uuid,
        files: ['.json', ext],
        subMetas: {
            '6c48a': {
                importer: 'texture',
                uuid: `${uuid}@6c48a`,
                displayName,
                id: '6c48a',
                name: 'texture',
                userData: {
                    wrapModeS: 'repeat', wrapModeT: 'repeat', minfilter: 'linear',
                    magfilter: 'linear', mipfilter: 'none', anisotropy: 0, isUuid: true,
                    imageUuidOrDatabaseUri: uuid, visible: false,
                },
                ver: '1.0.22', imported: true, files: ['.json'], subMetas: {},
            },
        },
        userData: { type: 'texture', hasAlpha, fixAlphaTransparencyArtifacts: hasAlpha, redirect: `${uuid}@6c48a` },
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
}

/** 边缘泛洪去白底 + 1px 柔边羽化 + 紧裁留脚底锚点，输出高质量透明 PNG。 */
function cutoutEnemyStand(src, dst) {
    const py = `
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

im = Image.open(r'''${src}''').convert('RGBA')
# 先缩放到 768 宽加速泛洪并降噪，随后再精缩到 512 高
w, h = im.size
scale = min(1.0, 960.0 / max(w, h))
if scale < 1.0:
    im = im.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
arr = np.array(im, dtype=np.uint8)
H, W = arr.shape[:2]
rgb = arr[:, :, :3].astype(np.int16)
# 背景判定：偏白或极浅灰（min>=228 且通道差<=24）
is_bg_cand = (rgb.min(axis=2) >= 224) & ((rgb.max(axis=2) - rgb.min(axis=2)) <= 28)
visited = np.zeros((H, W), dtype=bool)
q = deque()
for x in range(W):
    if is_bg_cand[0, x]: visited[0, x] = True; q.append((0, x))
    if is_bg_cand[H-1, x]: visited[H-1, x] = True; q.append((H-1, x))
for y in range(H):
    if is_bg_cand[y, 0]: visited[y, 0] = True; q.append((y, 0))
    if is_bg_cand[y, W-1]: visited[y, W-1] = True; q.append((y, W-1))
while q:
    cy, cx = q.popleft()
    for dy, dx in ((-1,0),(1,0),(0,-1),(0,1)):
        ny, nx = cy + dy, cx + dx
        if 0 <= ny < H and 0 <= nx < W and not visited[ny, nx] and is_bg_cand[ny, nx]:
            visited[ny, nx] = True
            q.append((ny, nx))

alpha = np.where(visited, 0, 255).astype(np.uint8)
# 轻度去除 1px 亮白边：靠近透明区的浅白像素衰减 alpha
alpha_img = Image.fromarray(alpha, mode='L')
eroded = np.array(alpha_img.filter(ImageFilter.MinFilter(3)), dtype=np.uint8)
border = (alpha == 255) & (eroded == 0)
bright_border = border & (rgb.min(axis=2) >= 185)
alpha[bright_border] = np.clip((245 - rgb.mean(axis=2)[bright_border]) * 4.0, 0, 255).astype(np.uint8)
# 轻微平滑边缘
alpha_smooth = np.array(Image.fromarray(alpha, mode='L').filter(ImageFilter.GaussianBlur(0.6)), dtype=np.uint8)
alpha = np.where(visited, 0, np.minimum(alpha, alpha_smooth))
arr[:, :, 3] = alpha
out = Image.fromarray(arr, mode='RGBA')
bbox = out.getbbox()
if bbox:
    x0, y0, x1, y1 = bbox
    pad = 8
    x0 = max(0, x0 - pad); y0 = max(0, y0 - pad)
    x1 = min(W, x1 + pad); y1 = min(H, y1 + pad)
    out = out.crop((x0, y0, x1, y1))
# 统一缩放到高 560px（宽按比例），兼顾清晰度与微信包体积
target_h = 560
target_w = max(128, int(out.width * target_h / max(1, out.height)))
out = out.resize((target_w, target_h), Image.Resampling.LANCZOS)
out.save(r'''${dst}''', 'PNG', optimize=True)
`;
    execFileSync('python', ['-c', py], { stdio: 'pipe' });
}

function convertPortrait(src, detailDst, iconDst) {
    const py = `
from PIL import Image, ImageOps
im = Image.open(r'''${src}''').convert('RGB')
detail = ImageOps.fit(im, (384, 512), method=Image.Resampling.LANCZOS, centering=(0.5, 0.22))
detail.save(r'''${detailDst}''', 'WEBP', quality=84, method=6)
s = min(im.width, im.height)
left = (im.width - s) // 2
top = int((im.height - s) * 0.10)
icon = im.crop((left, top, left + s, top + s)).resize((160, 160), Image.Resampling.LANCZOS)
icon.save(r'''${iconDst}''', 'WEBP', quality=84, method=6)
`;
    execFileSync('python', ['-c', py], { stdio: 'pipe' });
}

async function main() {
    fs.mkdirSync(STAGE, { recursive: true });
    const health = await httpJson(`${BASE}/api/health`);
    if (!health?.loaded) throw new Error(`H3-Image not ready: ${JSON.stringify(health)}`);
    console.log(`[round4-b2] H3-Image ready: ${health.model} (steps=${STEPS}, area=${GEN_AREA})`);

    if (ONLY === 'all' || ONLY === 'enemies') {
        for (const e of ENEMY_JOBS) {
            const raw = path.join(STAGE, `enemy-${e.artId}.png`);
            const r = await generateImage(`${e.desc} ${ENEMY_STYLE}`, 1760, 2368, e.seed, raw);
            const dir = path.join(ROLE_DIR, e.artId);
            fs.mkdirSync(dir, { recursive: true });
            const dst = path.join(dir, 'stand.png');
            cutoutEnemyStand(raw, dst);
            writeImageMeta(`${dst}.meta`, uuidFor(`role/${e.artId}/stand.png`), 'stand', '.png', true);
            console.log(`  [enemy-stand] ${e.artId} ${e.name} (${r.skipped ? 'cached' : `${r.sec}s`}) -> ${Math.round(fs.statSync(dst).size / 1024)}KB`);
        }
    }

    if (ONLY === 'all' || ONLY === 'heroes') {
        for (const h of HERO_JOBS) {
            const raw = path.join(STAGE, `hero-${h.artId}.png`);
            const r = await generateImage(`${h.desc}. ${HERO_STYLE}`, 1760, 2368, h.seed, raw);
            const dir = path.join(ROLE_DIR, h.artId);
            fs.mkdirSync(dir, { recursive: true });
            const detailDst = path.join(dir, 'detail.webp');
            const iconDst = path.join(dir, 'icon.webp');
            convertPortrait(raw, detailDst, iconDst);
            writeImageMeta(`${detailDst}.meta`, uuidFor(`role/${h.artId}/detail.webp`), 'detail', '.webp', false);
            writeImageMeta(`${iconDst}.meta`, uuidFor(`role/${h.artId}/icon.webp`), 'icon', '.webp', false);
            console.log(`  [hero-4mp] ${h.artId} ${h.name} (${r.skipped ? 'cached' : `${r.sec}s`})`);
        }
    }
    console.log('[round4-b2] ALL DONE');
}

main().catch((err) => {
    console.error('[round4-b2][FAIL]', err);
    process.exit(1);
});
