#!/usr/bin/env node
/**
 * 第四轮本地美术批量重绘脚本（直连本机 MiniMax-H3-Image: http://127.0.0.1:8633）。
 *
 * 统一「汉末北地行军 · 细墨线手绘写实水墨设色」画风：
 * 1. 首发四将高清半身详情像 + 八位核心名将头像与半身像（自动裁切压缩为 WebP 并补齐 Cocos .meta）
 * 2. 写实兵器/装备图标（替代 make-weapons.py 的几何占位图）
 * 3. 无静态假火把的探索行军底图（bg-field-march.jpg）
 *
 * 用法：node tools/asset-pipeline/sgcity/gen-round4-art.cjs [--force] [--only heroes|weapons|field]
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STAGE = path.resolve(process.env.SGCITY_ROUND4_STAGE || 'E:/youxiworkspace/_tmp/round4-art');
const ROLE_DIR = path.join(ROOT, 'app', 'assets', 'bundles', 'role');
const UI_ATLAS = path.join(ROOT, 'app', 'assets', 'bundles', 'ui', 'atlas');
const STEPS = Number(process.env.H3_STEPS || 6);
const GEN_AREA = process.env.H3_GENERATION_AREA || 'native';
const FORCE = process.argv.includes('--force');
const ONLY = (() => {
    const i = process.argv.indexOf('--only');
    return i >= 0 ? process.argv[i + 1] : 'all';
})();

const STYLE_PORTRAIT = 'Late Han Dynasty Three Kingdoms historical character portrait, fine Chinese ink linework with muted ink-and-color painting (水墨设色), semi-realistic adult proportions, subtle warm lantern rim light against dark slate-grey misty background, dignified weathered expression, authentic Han iron/cloth armor, NO text, NO letters, NO card frame, NO watermark, centered upper-body bust.';
const STYLE_WEAPON = 'Late Han Dynasty Three Kingdoms historical weapon/equipment icon, fine Chinese ink linework with hand-painted metallic patina and warm amber rim light, centered on clean dark slate-charcoal background (#161A20), high readability game inventory icon, NO text, NO letters, NO hands, NO frame.';

const HERO_JOBS = [
    // 首发四将补齐高清 detail.webp（已有 icon.webp）
    { artId: '10008', name: '周仓', detailOnly: true, seed: 41008, desc: 'muscular dark-bearded Han vanguard warrior wearing weathered dark iron shoulder pauldrons and coarse grey-green tunic, fierce loyal gaze, carrying heavy broadsword hilt behind shoulder' },
    { artId: '10009', name: '廖化', detailOnly: true, seed: 41009, desc: 'veteran middle-aged Han spearman officer with short beard, crimson headband, dark iron lamellar breastplate and weathered cloth scarf, steady battle-hardened expression' },
    { artId: '10010', name: '王平', detailOnly: true, seed: 41010, desc: 'lean composed Han archer commander in dark leather-and-iron scale armor, green-grey cloak, quiver of feathered arrows over shoulder, sharp focused eyes' },
    { artId: '10012', name: '吴普', detailOnly: true, seed: 41012, desc: 'calm dignified Han military physician scholar with neat grey-streaked beard, pale sage-teal layered robes, linen herb pouch strap across chest, gentle wise gaze' },
    // 八位核心名将补齐 icon.webp + detail.webp
    { artId: '10002', name: '张飞', detailOnly: false, seed: 41002, desc: 'ferocious Three Kingdoms general Zhang Fei, broad round fierce eyes, bristling black beard, heavy dark bronze and black iron heavy armor with tiger-pelt collar, commanding roar aura' },
    { artId: '10003', name: '赵云', detailOnly: false, seed: 41003, desc: 'noble heroic Three Kingdoms general Zhao Yun, handsome determined face, bright silver-steel lamellar armor over crisp white-grey battle robe, subtle wind-swept cloak' },
    { artId: '10004', name: '诸葛亮', detailOnly: false, seed: 41004, desc: 'wise serene Three Kingdoms strategist Zhuge Liang, silk scholar headdress (纶巾), dark-trimmed ivory crane robe, holding white feather fan near chest, calm piercing eyes' },
    { artId: '10005', name: '曹操', detailOnly: false, seed: 41005, desc: 'charismatic stern warlord Cao Cao, trimmed sharp beard, dark obsidian-and-tarnished-gold ceremonial war armor with crimson inner collar, calculating imperial gaze' },
    { artId: '10011', name: '刘备', detailOnly: false, seed: 41011, desc: 'benevolent dignified Han lord Liu Bei, warm resolute expression, dark vermilion and bronze-trimmed Han general armor with jade-green sash, calm leadership presence' },
    { artId: '10014', name: '张辽', detailOnly: false, seed: 41014, desc: 'stoic elite Wei cavalry general Zhang Liao, sharp angular face, dark slate-blue iron armor with bronze trim and dark fur mantle, cold tactical gaze' },
    { artId: '10022', name: '黄忠', detailOnly: false, seed: 41022, desc: 'mighty white-bearded veteran general Huang Zhong, weathered resolute face, tarnished crimson-and-bronze heavy scale armor, recurve bow slung across back' },
    { artId: '10006', name: '夏侯惇', detailOnly: false, seed: 41006, desc: 'rugged fierce one-eyed Wei general Xiahou Dun, dark iron-and-leather eyepatch over left eye, heavy black iron plate armor with scarred pauldrons, intense battlefield aura' },
];

const WEAPON_JOBS = [
    { key: 'equip-weapon', seed: 42001, desc: 'ancient Han Dynasty steel ring-pommel broadsword (环首刀) with tarnished bronze guard and dark wrapped hilt, diagonal composition' },
    { key: 'equip-armor', seed: 42002, desc: 'ancient Han Dynasty dark iron lamellar cuirass armor (玄铁札甲) with tarnished bronze trim and dark crimson cords' },
    { key: 'equip-helm', seed: 42003, desc: 'ancient Han Dynasty iron war helmet (兜鍪) with bronze crest and leather cheek guards' },
    { key: 'equip-gauntlet', seed: 42004, desc: 'pair of ancient Han Dynasty dark iron and leather war bracers (铁护腕) with bronze rivets' },
    { key: 'equip-boots', seed: 42005, desc: 'pair of sturdy ancient Han Dynasty armored leather marching boots (铁胫战靴) with bronze knee guards' },
    { key: 'equip-trinket', seed: 42006, desc: 'ancient Han Dynasty carved jade and tarnished bronze military command seal pendant (军印玉佩) with crimson tassel' },
    { key: 'equip-mount', seed: 42007, desc: 'noble dark-bay Han warhorse head and armored barding bust (玄甲战马) with bronze bridle and crimson plume' },
    { key: 'equip-guanyu-blade', seed: 42008, desc: 'legendary Green Dragon Crescent Blade halberd (青龙偃月刀) with bronze dragon engraving and faint jade-gold gleam along steel edge' },
];

const FIELD_JOB = {
    // 地图选择页已复用章节山水图，旧行军底图只存草稿区。
    dest: path.join(STAGE, 'bg-field-march.jpg'),
    seed: 43001,
    width: 1536,
    height: 2720,
    prompt: 'Top-down slightly angled Late Han Dynasty northern wilderness dirt road map background for a mobile strategy game. Winding muddy dirt track through sparse winter grass, low weathered wooden fences, dark mossy boulders, and cold grey-teal mountain mist at the edges. Fine Chinese ink linework with muted ink-and-color painting. CRITICAL: COMPLETELY EMPTY road with NO torch, NO campfire, NO firelight, NO people, NO soldiers, NO icons, NO grid lines, NO text, NO UI elements. Even dim moonlit dusk lighting.',
};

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
    if (!FORCE && fs.existsSync(outPath) && fs.statSync(outPath).size > 2000) {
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
        if (Date.now() - t0 > 300000) throw new Error('Job timeout');
        await sleep(800);
    }
}

function uuidFor(seedKey) {
    const hex = crypto.createHash('sha256').update(`sgcity-r4:${seedKey}`).digest('hex').slice(0, 32);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function writeWebpMeta(metaPath, uuid, displayName, hasAlpha = false) {
    if (fs.existsSync(metaPath)) return;
    const meta = {
        ver: '1.0.27',
        importer: 'image',
        imported: true,
        uuid,
        files: ['.json', '.webp'],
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
        userData: { type: 'texture', hasAlpha, fixAlphaTransparencyArtifacts: false, redirect: `${uuid}@6c48a` },
    };
    fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2) + '\n', 'utf8');
}

function convertImage(src, dst, w, h, cropTopSquare = false) {
    const py = `
from PIL import Image, ImageOps
im = Image.open(r'''${src}''').convert('RGB')
if ${cropTopSquare ? 'True' : 'False'}:
    s = min(im.width, im.height)
    left = (im.width - s) // 2
    top = int((im.height - s) * 0.12)
    im = im.crop((left, top, left + s, top + s)).resize((${w}, ${h}), Image.Resampling.LANCZOS)
else:
    im = ImageOps.fit(im, (${w}, ${h}), method=Image.Resampling.LANCZOS, centering=(0.5, 0.25))
ext = r'''${path.extname(dst).toLowerCase()}'''
if ext == '.webp':
    im.save(r'''${dst}''', 'WEBP', quality=82, method=6)
else:
    im.save(r'''${dst}''', 'JPEG', quality=84, optimize=True)
`;
    execFileSync('python', ['-c', py], { stdio: 'pipe' });
}

async function main() {
    fs.mkdirSync(STAGE, { recursive: true });
    const health = await httpJson(`${BASE}/api/health`);
    if (!health?.loaded) throw new Error(`H3-Image not ready: ${JSON.stringify(health)}`);
    console.log(`[round4-art] H3-Image ready: ${health.model} (steps=${STEPS})`);

    if (ONLY === 'all' || ONLY === 'heroes') {
        for (const h of HERO_JOBS) {
            const raw = path.join(STAGE, `hero-${h.artId}.png`);
            const prompt = `${h.desc}. ${STYLE_PORTRAIT}`;
            const r = await generateImage(prompt, 1760, 2368, h.seed, raw);
            const dir = path.join(ROLE_DIR, h.artId);
            fs.mkdirSync(dir, { recursive: true });
            const detailDst = path.join(dir, 'detail.webp');
            convertImage(raw, detailDst, 384, 512, false);
            writeWebpMeta(`${detailDst}.meta`, uuidFor(`role/${h.artId}/detail.webp`), 'detail', false);
            if (!h.detailOnly) {
                const iconDst = path.join(dir, 'icon.webp');
                convertImage(raw, iconDst, 160, 160, true);
                writeWebpMeta(`${iconDst}.meta`, uuidFor(`role/${h.artId}/icon.webp`), 'icon', false);
            }
            console.log(`  [hero] ${h.artId} ${h.name} (${r.skipped ? 'cached' : `${r.sec}s`})`);
        }
    }

    if (ONLY === 'all' || ONLY === 'weapons') {
        for (const w of WEAPON_JOBS) {
            const raw = path.join(STAGE, `${w.key}.png`);
            const prompt = `${w.desc}. ${STYLE_WEAPON}`;
            const r = await generateImage(prompt, 2048, 2048, w.seed, raw);
            const dst = path.join(UI_ATLAS, `${w.key}.webp`);
            convertImage(raw, dst, 128, 128, true);
            writeWebpMeta(`${dst}.meta`, uuidFor(`ui/atlas/${w.key}.webp`), w.key, false);
            console.log(`  [weapon] ${w.key} (${r.skipped ? 'cached' : `${r.sec}s`})`);
        }
    }

    if (ONLY === 'all' || ONLY === 'field') {
        const raw = path.join(STAGE, 'bg-field-march.png');
        const r = await generateImage(FIELD_JOB.prompt, FIELD_JOB.width, FIELD_JOB.height, FIELD_JOB.seed, raw);
        convertImage(raw, FIELD_JOB.dest, 750, 1334, false);
        console.log(`  [field] bg-field-march.jpg (${r.skipped ? 'cached' : `${r.sec}s`})`);
    }
    console.log('[round4-art] ALL DONE');
}

main().catch((err) => {
    console.error('[round4-art][FAIL]', err);
    process.exit(1);
});
