#!/usr/bin/env node
// 武将立绘生成：本地 MiniMax-H3-Image 服务 + 主城原画作画风参考。
//
// 为什么要用 edit 而不是 t2i：主城是厚涂国风，t2i 出来是 3D 渲染风（见 12-12 探针 A）。
// 把仓库里的主城原画当参考图喂进去，提示词只描述「谁」，画风由参考图定死，
// 这样 180 张立绘和主城是同一套笔触。
//
// 产物落暂存区（仓库外），装包走 install-hero-figure.cjs，不直接改 bundle。
//
// 用法：
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --limit 6
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --all
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --only h10001,H033
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG = path.join(ROOT, 'shared-config', 'sgcity');
const STAGE = path.resolve(process.env.SGCITY_FIGURE_STAGE || 'E:/youxiworkspace/_tmp/sg-hero-figure/stage');
/** 画风参考：仓库里的主城原画（与游戏内首页同一张）。 */
const STYLE_REF = path.join(ROOT, 'app', 'assets', 'bundles', 'ui', 'atlas', 'bg-city-round4.jpg');
const API = process.env.SGCITY_IMAGE_API || 'http://127.0.0.1:8633';

const args = process.argv.slice(2);
const ALL = args.includes('--all');
const DRY = args.includes('--dry');
const LIMIT = ALL ? Infinity : Number(argValue('--limit') || 6);
const ONLY = (argValue('--only') || '').split(',').filter(Boolean);
const STEPS = Number(argValue('--steps') || 6);
const W = Number(argValue('--width') || 384);
const H = Number(argValue('--height') || 576);

function argValue(name) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
}

/** 13 名女性武将（名字逐个核过：全琮是孙权之子，男性，不在此列）。 */
const FEMALE = new Set(['H033', 'H067', 'H068', 'H069', 'h10031', 'H104', 'H105', 'H106', 'H107', 'H133', 'H175', 'H176', 'H178']);

/** 职业 → 装备与气质。三国味要落在看得见的东西上：甲、兵器、身形。 */
const CLASS_LOOK = {
    guard: 'heavy lamellar armour with a broad tower shield and a heavy straight sabre, stocky powerful build, thick stubbled beard',
    warrior: 'bronze scale armour over a short tunic, a long spear (qiang) held upright in one hand, muscular build, topknot with loose strands',
    archer: 'light leather armour with a lamellar shoulder guard, a recurve bow held at the side and a quiver of arrows on the back, lean agile build',
    strategist: 'flowing scholar robe over light armour, a feather fan in one hand and a rolled bamboo slip in the other, slender composed build, tall soft cap',
    ranger: 'light scale armour with a fur-trimmed cloak flaring behind, a single-edged dao sabre, riding boots, wiry swift build',
    healer: 'a taoist robe with wide sleeves and a hooded shawl, a paper talisman in one hand and a small medicine gourd at the waist, calm dignified build',
};

/** 阵营 → 主色。守五阵营各自的识别色，别让 180 张都一个色。 */
const CAMP_LOOK = {
    '蜀': 'predominantly jade green and dark teal robes with gold trim',
    '魏': 'predominantly deep indigo blue and steel grey with silver trim',
    '吴': 'predominantly dark crimson and warm bronze with gold trim',
    '群': 'predominantly weathered ochre, umber and dull olive with iron trim',
    '晋': 'predominantly dark violet and wine red with pale gold trim',
};

/** 资质 → 气势与装备档次。 */
const TIER_LOOK = {
    1: 'plain and worn gear, a common soldier look, humble and unassuming',
    2: 'neatly kept gear with simple ornament, a seasoned rank and file officer',
    3: 'well forged gear with a few engraved details, a proven battlefield veteran',
    4: 'elaborately engraved gilded armour and a decorated weapon, a celebrated general with presence',
    5: 'magnificent gilded armour with fine relief carving and a grand weapon, a legendary overwhelming hero, imposing presence',
};

/** 背景变体。多数用雾山远景（和主城同一片山水），少数换室内军帐。 */
const BACKDROPS = [
    'a misty grey-green Chinese mountain landscape at dusk with a distant dark tiled pagoda roof silhouette and a few warm orange lanterns, heavily blurred and low contrast so the character dominates',
    'a misty grey-green Chinese mountain landscape at dusk with a distant dark tiled pagoda roof silhouette and a few warm orange lanterns, heavily blurred and low contrast so the character dominates',
    'a misty grey-green Chinese mountain landscape at dusk with a distant dark tiled pagoda roof silhouette and a few warm orange lanterns, heavily blurred and low contrast so the character dominates',
    'the dim interior of an ancient Chinese military command tent, dark ink wooden beams and hanging oil lanterns casting warm orange light, heavy shadow, no people',
];

/** 姿势变体，避免 180 张都是同一个站姿。 */
const POSES = [
    'standing straight and square facing the viewer, weapon held at the side',
    'standing at a slight three quarter angle, weapon resting on the shoulder',
    'standing with arms crossed over the chest, calm and imposing',
    'standing with the long weapon planted point down on the ground before him',
    'standing with one hand on the hip, weight shifted to one leg',
    'standing frontally, hands folded calmly in front, head slightly raised',
];

/** 面部变体：年龄、发式、胡须。 */
const FACES = [
    'a square determined face, short cropped hair and a full dark beard',
    'a lean weathered face, hair tied in a high topknot, a thin moustache and goatee',
    'a broad round face, hair in a loose bun, a thick moustache',
    'a gaunt sharp-featured face, greying hair, a sparse long beard',
    'a strong square face, a heavy black beard reaching the chest',
    'a calm oval face, hair bound under a cloth wrap, clean shaven',
];

/** 由 heroId 派生稳定随机（同一个人每次出图提示词一样，可复现）。 */
function seedOf(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0);
}

function pick(list, seed, salt) {
    return list[(seed + salt * 2654435761) % list.length];
}

function request(method, urlPath, body) {
    return new Promise((resolve, reject) => {
        const data = body ? JSON.stringify(body) : null;
        const req = http.request(API + urlPath, {
            method,
            headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {},
            timeout: 120000,
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8');
                try {
                    resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null });
                } catch (e) {
                    resolve({ status: res.statusCode, json: null, text: text.slice(0, 200) });
                }
            });
        });
        req.on('timeout', () => req.destroy(new Error('请求超时')));
        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

async function uploadAsset(file) {
    const buf = fs.readFileSync(file);
    const boundary = '----sgcityfigure' + Date.now();
    const head = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="'
        + path.basename(file) + '"\r\nContent-Type: image/jpeg\r\n\r\n', 'utf8');
    const tail = Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8');
    const body = Buffer.concat([head, buf, tail]);
    return new Promise((resolve, reject) => {
        const req = http.request(API + '/api/assets', {
            method: 'POST',
            headers: { 'content-type': 'multipart/form-data; boundary=' + boundary, 'content-length': body.length },
            timeout: 120000,
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                try {
                    const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                    if (res.statusCode !== 201) {
                        reject(new Error('参考图上传失败 ' + res.statusCode + ' ' + JSON.stringify(json)));
                        return;
                    }
                    resolve(json.id);
                } catch (e) {
                    reject(new Error('参考图上传响应异常：' + e.message));
                }
            });
        });
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

async function waitJob(id) {
    for (let i = 0; i < 900; i += 1) {
        const r = await request('GET', '/api/jobs/' + id);
        const job = r.json;
        if (job.status === 'succeeded' || job.status === 'completed') return job;
        if (job.status === 'failed' || job.status === 'cancelled') {
            throw new Error('任务失败：' + (job.error || job.status));
        }
        await sleep(2000);
    }
    throw new Error('任务超时：' + id);
}

async function download(job, out) {
    const url = job.image_url.split('?')[0];
    const buf = await new Promise((resolve, reject) => {
        http.get(API + url, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
        }).on('error', reject);
    });
    if (buf.length < 2000 || buf.slice(0, 4).toString('hex') !== '89504e47') {
        throw new Error('下载的不是 PNG：' + buf.length + 'B');
    }
    fs.writeFileSync(out, buf);
    return buf.length;
}

/**
 * 立绘提示词。
 *
 * <p>结构：先钉死画风（引用参考图的笔触、配色、光），再钉死「谁」（性别、装备、气质、
 * 面部、姿势），最后钉死构图（全身、留边、不写字）。顺序不能换：画风放前面，
 * 人物描述放后面，模型更可能把两者都画出来。
 */
function buildPrompt(hero, seed) {
    const camp = CAMP_LOOK[hero.camp] || CAMP_LOOK['群'];
    const cls = CLASS_LOOK[hero.classId] || CLASS_LOOK.guard;
    const tier = TIER_LOOK[hero.aptitudeTier] || TIER_LOOK[1];
    const female = FEMALE.has(hero.id);
    const body = female
        ? 'a woman of the Three Kingdoms era, elegant and resolute, hair in a classical updo with a hairpin, flowing sleeves, no heavy helmet'
        : 'a man of the Three Kingdoms era, strong and weathered';
    const face = female
        ? pick(['a calm oval face, fine features, hair ornaments, clean shaven', 'a spirited round face, hair in a double coil, faint smile, clean shaven'], seed, 5)
        : pick(FACES, seed, 5);
    const pose = female
        ? pick(['standing straight facing the viewer, hands folded calmly in front', 'standing at a slight three quarter angle, sleeve resting on the hilt of a sword'], seed, 7)
        : pick(POSES, seed, 7);
    const backdrop = pick(BACKDROPS, seed, 11);

    return [
        '<Picture 1> is a Chinese national style thick impasto oil painting (visible brush strokes, muted grey-green mountains, warm orange lantern light, dark ink tiled roofs, soft misty atmosphere).',
        'Paint the Three Kingdoms ' + (female ? 'heroine' : 'general') + ' ' + hero.name + ' as a full body standing character illustration in that IDENTICAL style:',
        'thick visible oil brush strokes, same muted grey-green and warm lantern palette, same soft misty light, same rendering of skin and cloth.',
        'Subject: ' + body + ', wearing ' + camp + ', ' + cls + '.',
        'Presence: ' + tier + '.',
        'Face: ' + face + '.',
        'Pose: ' + pose + '.',
        'Background: ' + backdrop + '.',
        'Full body visible from head to toe with margins on all sides, feet near the bottom edge.',
        'No text, no signature, no border, no frame, no watermark.',
    ].join(' ');
}

async function main() {
    const heroes = JSON.parse(fs.readFileSync(path.join(CONFIG, 'hero.json'), 'utf8'));
    let targets = heroes;
    if (ONLY.length) {
        targets = heroes.filter((h) => ONLY.indexOf(h.id) >= 0);
    }
    const outDir = path.join(STAGE, 'figure');
    fs.mkdirSync(outDir, { recursive: true });

    let todo = targets;
    if (!ALL) {
        todo = targets.filter((h) => {
            const out = path.join(outDir, h.id + '.png');
            return !(fs.existsSync(out) && fs.statSync(out).size > 2000);
        }).slice(0, LIMIT);
    }
    console.log('目标 ' + todo.length + ' / 全部 ' + targets.length + '，尺寸 ' + W + 'x' + H + '，步数 ' + STEPS);
    if (DRY || todo.length === 0) {
        return;
    }

    const refId = await uploadAsset(STYLE_REF);
    console.log('画风参考图已上传：' + refId);

    let done = 0;
    for (const hero of todo) {
        const out = path.join(outDir, hero.id + '.png');
        if (fs.existsSync(out) && fs.statSync(out).size > 2000) {
            console.log('跳过 ' + hero.id + '（已有）');
            continue;
        }
        const seed = seedOf(hero.id);
        const body = {
            mode: 'edit',
            prompt: buildPrompt(hero, seed),
            width: W,
            height: H,
            steps: STEPS,
            generation_area: 'requested',
            seed: seed % 2000000,
            conditions: [{ asset_id: refId }],
        };
        const started = Date.now();
        const submitted = await request('POST', '/api/jobs', body);
        if (!submitted.json || !submitted.json.id) {
            console.log(hero.id + ' 提交失败：' + JSON.stringify(submitted.json || submitted.text));
            continue;
        }
        try {
            const job = await waitJob(submitted.json.id);
            const bytes = await download(job, out);
            done += 1;
            console.log(hero.id + ' ' + hero.name + ' → ' + bytes + 'B，'
                + Math.round((Date.now() - started) / 1000) + 's（' + done + '/' + todo.length + '）');
        } catch (e) {
            console.log(hero.id + ' ' + hero.name + ' 失败：' + e.message);
        }
    }
    console.log('本轮完成 ' + done + ' 张。');
}

main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
});
