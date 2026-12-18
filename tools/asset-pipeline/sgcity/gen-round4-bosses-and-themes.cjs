#!/usr/bin/env node
/**
 * 第四轮 Batch 3：本地 MiniMax-H3-Image（steps=6 + native 4MP）
 * 1. 生成第 2-8 章全部 8 位章节 Boss 透明全身立绘（stand.png，含边缘泛洪 + 封闭白洞清理）
 * 2. 生成 3 套分章战斗背景（火城/水寨/毒林星台，与现有寒雪共 4 套）
 * 3. 生成 3 套分章探索俯视地表（水寨湿地/焦土火城/南中苔石，与现有泥石共 4 套）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STAGE = path.resolve(process.env.SGCITY_ROUND4_STAGE || 'E:/youxiworkspace/_tmp/round4-batch3');
const ROLE_DIR = path.join(ROOT, 'app', 'assets', 'bundles', 'role');
const ATLAS_DIR = path.join(ROOT, 'app', 'assets', 'bundles', 'ui', 'atlas');
const STEPS = Number(process.env.H3_STEPS || 6);
const GEN_AREA = process.env.H3_GENERATION_AREA || 'native';
const FORCE = process.argv.includes('--force');

const BOSS_STYLE = 'Full-body standing boss character sprite for a dark Late Han Dynasty Three Kingdoms tactical RPG, viewed from front three-quarter angle at eye level, entire figure from crown of head to both armored boots fully visible with generous white margin around head, feet and weapon. Drawn in fine Chinese dark ink outlines with muted ink-and-color painting (水墨设色), cool overcast northern daylight from upper-left with subtle tarnished-gold rim highlights on hammered iron armor and silk robes. Isolated cleanly on a completely flat pure solid white (#FFFFFF) seamless background, no ground shadow, no scenery, no floor, no text, no watermark, no frame.';

const BOSS_JOBS = [
    {
        artId: 'sgc0290', name: '华雄', seed: 46290,
        desc: 'Hua Xiong, towering fierce Xiliang vanguard warlord of Dong Zhuo army, broad-shouldered muscular build standing in an intimidating battle stance, wearing heavy blackened-iron lamellar armor with spiked bronze pauldrons, wolf-fur collar cloak, iron headband over wild dark hair and thick bristling beard. Both hands wield a massive curved Han long-handled executioner broadsword (大砍刀) angled diagonally across his front.',
    },
    {
        artId: 'sgc0390', name: '周瑜', seed: 46390,
        desc: 'Zhou Yu, handsome refined Eastern Wu grand navy commander at Red Cliffs, standing upright in a poised commanding stance. He wears a tarnished silver-bronze scholar-general coronet, polished dark-silver and teal-lacquered lamellar chest armor over flowing ivory and muted-vermilion inner robes, crimson waist sash, armored boots. His right hand rests on the bronze hilt of a sheathed Han jian sword while his left hand holds a rolled military scroll.',
    },
    {
        artId: 'sgc0490', name: '董卓', seed: 46490,
        desc: 'Dong Zhuo, corpulent ruthless tyrannical Late Han warlord chancellor, standing heavy and dominant in a wide stance. He wears extravagant dark-crimson and obsidian-gold brocade robes layered under heavy gilded iron breastplate, thick sable fur mantle draped over broad shoulders, cruel scowling bearded face with gold-pinned topknot. His right hand grips a heavy gilded iron war-mace resting downward.',
    },
    {
        artId: 'sgc0590', name: '袁绍', seed: 46590,
        desc: 'Yuan Shao, aristocratic northern warlord noble standing with regal arrogance. He wears an ornate gilded-bronze ceremonial helmet-crown, refined silver-and-amber lamellar armor over deep navy-and-gold brocade battle skirt, long crimson commander cape draped behind, neatly trimmed beard and proud stern gaze. His right hand holds an unsheathed gilded Han command sword pointed slightly downward.',
    },
    {
        artId: 'sgc0690', name: '诸葛亮', seed: 46690,
        desc: 'Zhuge Liang, serene master strategist standing tall in a composed scholarly-commander stance. He wears a traditional dark gauze Daoist-scholar cap (纶巾), layered pale crane-white and slate-ink silk robes with subtle bronze-embroidered cloud trim, dark pleated skirt and cloth boots, neat black goatee and calm piercing eyes. His right hand holds a white goose-feather fan gracefully near his chest.',
    },
    {
        artId: 'sgc0790', name: '孟获', seed: 46790,
        desc: 'Meng Huo, colossal fierce Nanman southern tribal king standing in a powerful wide stance. He wears wild tribal bronze-and-bone shoulder armor, dark-bronze beast-head waist guard, leopard-pelt mantle over scarred muscular bronze-skinned chest and arms, braided hair with bronze beads and heavy iron wrist-guards. His right hand grips a brutal spiked bronze war-club resting by his side.',
    },
    {
        artId: 'sgc0791', name: '祝融', seed: 46791,
        desc: 'Lady Zhurong, fierce agile Nanman warrior queen standing in a poised dynamic combat stance. She wears ornate dark-crimson and tarnished-bronze tribal lamellar bodice and pleated battle skirt, feather-trimmed shoulder guards, bronze bangles and tall leather war-boots, dark hair tied high with bronze ornaments. Her right hand holds a curved throwing-dagger blade while a fiery-crimson sash trails cleanly behind her.',
    },
    {
        artId: 'sgc0890', name: '司马懿', seed: 46890,
        desc: 'Sima Yi, calculating dark Wei grand strategist-general standing upright in an ominous composed stance. He wears a dark obsidian-iron scholar-official coronet, deep plum-black and charcoal silk robes layered under understated dark-iron lamellar shoulder guards and bronze waist plates, sharp narrowed eyes and grey-streaked beard. One hand clasps a dark bronze-cased war-scroll behind his back while the other gestures subtly forward.',
    },
];

const BATTLE_BG_JOBS = [
    {
        name: 'bg-battle-fire', seed: 47001,
        prompt: 'Vertical 9:16 mobile tactical RPG battlefield background painting in fine Chinese dark ink-and-color style (暗黑水墨设色), Luoyang burning city ruins and Guandu scorched battlefield at dusk. Upper third shows distant smoldering Han wooden watchtowers, tattered dark war-banners, drifting ash and muted crimson-amber firelight under a smoky dark charcoal sky. Lower two-thirds is a wide, open, flat, uncluttered dark scorched-earth and cracked grey-stone battleground with subtle ember glow at edges, completely empty of people or soldiers so character sprites can stand cleanly on the lower middle road. No text, no UI, no frame, no characters.',
    },
    {
        name: 'bg-battle-water', seed: 47002,
        prompt: 'Vertical 9:16 mobile tactical RPG battlefield background painting in fine Chinese dark ink-and-color style (暗黑水墨设色), Red Cliffs misty river fortress and Jingzhou wooden naval stockade at night. Upper third shows dark ink river mist, silhouetted Han war-junks with hanging dim amber lanterns and distant wooden river palisades under a pale overcast moon. Lower two-thirds is a wide, open, flat, uncluttered weathered dark timber dock deck and damp slate-stone pier ground, completely empty of people or soldiers so character sprites can stand cleanly in the foreground. No text, no UI, no frame, no characters.',
    },
    {
        name: 'bg-battle-jungle', seed: 47003,
        prompt: 'Vertical 9:16 mobile tactical RPG battlefield background painting in fine Chinese dark ink-and-color style (暗黑水墨设色), Nanman dark misty ancient forest and Wuzhangyuan star-altar stone ruins at twilight. Upper third shows gnarled dark banyan trees, hanging vines, faint teal-green forest mist and weathered ancient stone pillars beneath a deep indigo starlit sky. Lower two-thirds is a wide, open, flat, uncluttered mossy dark slate-stone ritual courtyard and forest path, completely empty of people or soldiers so character sprites can stand cleanly on the ground. No text, no UI, no frame, no characters.',
    },
];

const GROUND_JOBS = [
    {
        name: 'bg-grid-ground-fire', seed: 47101,
        prompt: 'Seamless tileable top-down 90-degree overhead game map ground texture in dark muted Chinese ink-and-color dungeon crawler style (Darkest Dungeon / Underground Castle 2 aesthetic). Dark scorched earth, cracked charcoal-grey Han stone paving slabs, faint ash dust and tiny dull cooled ember cracks in crevices. Uniform flat lighting with low-to-medium contrast so map icons stand out clearly on top, completely flat overhead orthographic view, no perspective, no characters, no buildings, no text.',
    },
    {
        name: 'bg-grid-ground-water', seed: 47102,
        prompt: 'Seamless tileable top-down 90-degree overhead game map ground texture in dark muted Chinese ink-and-color dungeon crawler style (Underground Castle 2 aesthetic). Damp dark-slate flagstones and weathered dark wet timber planks with subtle shallow dark teal-grey puddles and moss seams. Uniform flat overcast lighting with restrained contrast so map icons stand out clearly on top, completely flat overhead orthographic view, no perspective, no characters, no boats, no text.',
    },
    {
        name: 'bg-grid-ground-jungle', seed: 47103,
        prompt: 'Seamless tileable top-down 90-degree overhead game map ground texture in dark muted Chinese ink-and-color dungeon crawler style (Underground Castle 2 aesthetic). Dark mossy ancient flagstones overgrown with subtle dark-jade creeping vines, damp forest humus and fallen muted leaves. Uniform flat twilight lighting with restrained contrast so map icons stand out clearly on top, completely flat overhead orthographic view, no perspective, no characters, no trees blocking view, no text.',
    },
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
    const hex = crypto.createHash('sha256').update(`sgcity-r4b3:${seedKey}`).digest('hex').slice(0, 32);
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

/** 边缘泛洪去白底 + 内部封闭纯白洞清理 + 柔边羽化 + 紧裁留脚底锚点。 */
function cutoutBossStand(src, dst) {
    const py = `
from collections import deque
import numpy as np
from PIL import Image, ImageFilter

im = Image.open(r'''${src}''').convert('RGBA')
w, h = im.size
scale = min(1.0, 960.0 / max(w, h))
if scale < 1.0:
    im = im.resize((int(w * scale), int(h * scale)), Image.Resampling.LANCZOS)
arr = np.array(im, dtype=np.uint8)
H, W = arr.shape[:2]

r = arr[:, :, 0].astype(np.int16)
g = arr[:, :, 1].astype(np.int16)
b = arr[:, :, 2].astype(np.int16)
maxc = np.maximum(np.maximum(r, g), b)
minc = np.minimum(np.minimum(r, g), b)
sat = maxc - minc
near_white = (minc >= 232) & (sat <= 24)

bg = np.zeros((H, W), dtype=bool)
q = deque()
for x in range(W):
    if near_white[0, x]: bg[0, x] = True; q.append((0, x))
    if near_white[H - 1, x]: bg[H - 1, x] = True; q.append((H - 1, x))
for y in range(H):
    if near_white[y, 0] and not bg[y, 0]: bg[y, 0] = True; q.append((y, 0))
    if near_white[y, W - 1] and not bg[y, W - 1]: bg[y, W - 1] = True; q.append((y, W - 1))

while q:
    y, x = q.popleft()
    for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        ny, nx = y + dy, x + dx
        if 0 <= ny < H and 0 <= nx < W and not bg[ny, nx] and near_white[ny, nx]:
            bg[ny, nx] = True
            q.append((ny, nx))

# 清理武器/手臂围成的封闭纯白洞（minc >= 246 且极低饱和）
pure_white = (minc >= 246) & (sat <= 10) & (~bg)
visited = np.zeros((H, W), dtype=bool)
for sy in range(H):
    for sx in range(W):
        if pure_white[sy, sx] and not visited[sy, sx]:
            comp = []
            cq = deque([(sy, sx)])
            visited[sy, sx] = True
            while cq:
                cy, cx = cq.popleft()
                comp.append((cy, cx))
                for dy, dx in ((-1, 0), (1, 0), (0, -1), (0, 1)):
                    ny, nx = cy + dy, cx + dx
                    if 0 <= ny < H and 0 <= nx < W and pure_white[ny, nx] and not visited[ny, nx]:
                        visited[ny, nx] = True
                        cq.append((ny, nx))
            # 面积 >= 80px 的纯白封闭块视为背景洞（保留人物高光小点）
            if len(comp) >= 80:
                for cy, cx in comp:
                    bg[cy, cx] = True

alpha = np.where(bg, 0, 255).astype(np.uint8)
# 轻度去除紧贴背景的 1px 亮白边
fringe = (~bg) & (minc >= 220) & (sat <= 26)
bg_pad = np.pad(bg, 1, mode='constant', constant_values=True)
touch_bg = bg_pad[:-2, 1:-1] | bg_pad[2:, 1:-1] | bg_pad[1:-1, :-2] | bg_pad[1:-1, 2:]
alpha[fringe & touch_bg] = 96

alpha_img = Image.fromarray(alpha, mode='L').filter(ImageFilter.GaussianBlur(radius=0.6))
arr[:, :, 3] = np.array(alpha_img, dtype=np.uint8)
out = Image.fromarray(arr, mode='RGBA')

bbox = out.getbbox()
if bbox:
    x0, y0, x1, y1 = bbox
    pad = 8
    out = out.crop((max(0, x0 - pad), max(0, y0 - pad), min(W, x1 + pad), min(H, y1 + pad)))

tw, th = out.size
target_h = 540
if th > target_h:
    out = out.resize((max(1, int(tw * target_h / th)), target_h), Image.Resampling.LANCZOS)
out.save(r'''${dst}''', format='PNG', optimize=True)
print(f'cutout -> {out.size[0]}x{out.size[1]}')
`;
    execFileSync('python', ['-c', py], { stdio: 'inherit' });
}

function resizeJpg(src, dst, width, height, quality = 86) {
    const py = `
from PIL import Image
im = Image.open(r'''${src}''').convert('RGB')
im = im.resize((${width}, ${height}), Image.Resampling.LANCZOS)
im.save(r'''${dst}''', format='JPEG', quality=${quality}, optimize=True)
print(f'jpg -> ${width}x${height}')
`;
    execFileSync('python', ['-c', py], { stdio: 'inherit' });
}

async function main() {
    fs.mkdirSync(STAGE, { recursive: true });
    console.log(`[batch3] BASE=${BASE} STEPS=${STEPS} AREA=${GEN_AREA}`);

    for (const job of BOSS_JOBS) {
        const raw = path.join(STAGE, `${job.artId}-stand-raw.png`);
        const dir = path.join(ROLE_DIR, job.artId);
        fs.mkdirSync(dir, { recursive: true });
        const dst = path.join(dir, 'stand.png');
        const prompt = `${job.desc} ${BOSS_STYLE}`;
        const r = await generateImage(prompt, 768, 1024, job.seed, raw);
        console.log(`[boss] ${job.artId} ${job.name}: ${r.skipped ? 'cached' : `${r.sec}s`}`);
        cutoutBossStand(raw, dst);
        writeImageMeta(`${dst}.meta`, uuidFor(`${job.artId}/stand.png`), 'stand', '.png', true);
    }

    for (const job of BATTLE_BG_JOBS) {
        const raw = path.join(STAGE, `${job.name}-raw.png`);
        const dst = path.join(ATLAS_DIR, `${job.name}.jpg`);
        const r = await generateImage(job.prompt, 768, 1344, job.seed, raw);
        console.log(`[battle-bg] ${job.name}: ${r.skipped ? 'cached' : `${r.sec}s`}`);
        resizeJpg(raw, dst, 750, 1334, 85);
        writeImageMeta(`${dst}.meta`, uuidFor(`atlas/${job.name}.jpg`), job.name, '.jpg', false);
    }

    // 旧探索地表只存草稿区，不影响战斗背景的生成路径。
    for (const job of GROUND_JOBS) {
        const raw = path.join(STAGE, `${job.name}-raw.png`);
        const dst = path.join(STAGE, `${job.name}.jpg`);
        const r = await generateImage(job.prompt, 1024, 1024, job.seed, raw);
        console.log(`[ground] ${job.name}: ${r.skipped ? 'cached' : `${r.sec}s`}`);
        resizeJpg(raw, dst, 512, 512, 84);
        writeImageMeta(`${dst}.meta`, uuidFor(`atlas/${job.name}.jpg`), job.name, '.jpg', false);
    }

    // 清理已被 4MP stand.png 替代的 sgc0290 / sgc0390 旧 Spine 文件夹
    for (const id of ['sgc0290', 'sgc0390']) {
        const spDir = path.join(ROOT, 'app', 'assets', 'bundles', 'spine-demo', id);
        if (fs.existsSync(spDir)) {
            fs.rmSync(spDir, { recursive: true, force: true });
            if (fs.existsSync(`${spDir}.meta`)) fs.rmSync(`${spDir}.meta`, { force: true });
            console.log(`[cleanup] removed superseded spine-demo/${id}`);
        }
    }
    console.log('[batch3] ALL DONE');
}

main().catch((err) => {
    console.error('[batch3] FAILED:', err);
    process.exit(1);
});
