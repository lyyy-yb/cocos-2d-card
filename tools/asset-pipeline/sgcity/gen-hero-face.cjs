#!/usr/bin/env node
// 武将头像（只露脸）生成：本地 MiniMax-H3-Image 服务 + 该武将自己的立绘作画参考。
//
// 为什么要用立绘当参考：直接 t2i 出的脸和立绘对不上（同一个武将两个模样），
// 把立绘当参考图喂进去，edit 模式只改构图不改人，脸与立绘必然是同一个人。
//
// 为什么要单独出一档「头像」：立绘是 2:3 的全身像，缩到 38×57 这种小尺寸里
// 只剩几个像素的脸；头像要的是方形的脸特写，两者不能是同一张图。
//
// 产物落暂存区（仓库外），装包走 install-hero-face.py，不直接改 bundle。
//
// 用法：
//   node tools/asset-pipeline/sgcity/gen-hero-face.cjs --limit 3
//   node tools/asset-pipeline/sgcity/gen-hero-face.cjs --all
//   node tools/asset-pipeline/sgcity/gen-hero-face.cjs --only H001,H003
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG = path.join(ROOT, 'shared-config', 'sgcity');
const STAGE = path.resolve(process.env.SGCITY_FACE_STAGE || 'E:/youxiworkspace/_tmp/sg-hero-figure/stage');
/** 参考图：该武将自己的立绘（脸要与立绘同一个人）。 */
const FIGURE_STAGE = path.resolve(process.env.SGCITY_FACE_REF || path.join(STAGE, 'figure'));

/**
 * 13 名女性武将（与 gen-hero-figure.cjs 同一份名单，改一处要改两处）。
 *
 * <p>为什么头像必须点名性别：2026-12-13 用户发现孙尚香与甄姬的头像画成了男的，
 * 甄姬还长出胡子——因为提示词通篇只说「同一个角色」，模型只能从参考图猜，
 * 猜错就画成男的。现在提示词第一句就写明这是女人还是男人，女性额外写「无任何胡须」。
 */
const FEMALE = new Set(['H033', 'H067', 'H068', 'H069', 'h10031', 'H104', 'H105', 'H106', 'H107', 'H133', 'H175', 'H176', 'H178']);
const API = process.env.SGCITY_IMAGE_API || 'http://127.0.0.1:8633';

const args = process.argv.slice(2);
const ALL = args.includes('--all');
const DRY = args.includes('--dry');
const LIMIT = ALL ? Infinity : Number(argValue('--limit') || 3);
const ONLY = (argValue('--only') || '').split(',').filter(Boolean);
const STEPS = Number(argValue('--steps') || 6);
// 出图画布：native = 在模型原生大画布上画完再缩下来（推荐）；
// requested = 直接按 256×256 画——脸这种细节在小画布上会糊成一团（实测过）。
const AREA = argValue('--area') || 'native';
const W = Number(argValue('--width') || 256);
const H = Number(argValue('--height') || 256);

function argValue(name) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
}

/** 由 heroId 派生稳定随机（同一个人每次出图提示词一样，可复现）。 */
function seedOf(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0);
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
    const mime = file.endsWith('.png') ? 'image/png' : 'image/jpeg';
    const boundary = '----sgcityface' + Date.now();
    const head = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="'
        + path.basename(file) + '"\r\nContent-Type: ' + mime + '\r\n\r\n', 'utf8');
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
 * 头像提示词。
 *
 * <p>结构与立绘一致：先钉画风（引用参考图的笔触、配色、光），再钉「谁」（同一张脸），
 * 最后钉构图（头肩特写、脸占满方框）。顺序不能换，画风放前面模型更可能照着画。
 */
function buildPrompt(hero) {
    const female = FEMALE.has(hero.id);
    return [
        '<Picture 1> is a Chinese national style thick impasto oil painting (visible brush strokes, muted grey-green mountains, warm orange lantern light, dark ink tiled roofs, soft misty atmosphere).',
        'Paint a CLOSE-UP PORTRAIT of the EXACTLY SAME character shown in <Picture 1>, in that IDENTICAL style:',
        female
            ? 'The character is a woman: unmistakably female, soft delicate feminine features, a gentle rounded jawline, smooth skin, long hair, and absolutely no beard, no moustache and no facial hair of any kind;'

            : 'The character is a man: a strong masculine face, a firm jawline and natural masculine facial hair such as a beard or moustache;',
        'the same face, the same hair, the same headwear and colours, thick visible oil brush strokes,',
        'same muted grey-green and warm lantern palette, same soft misty light, same rendering of skin and cloth.',
        'Framing: a head-and-shoulders bust portrait, the whole head inside the frame with space above the hair,',
        'the face fully visible and unobstructed, cropped below the shoulders,',
        'facing the viewer, calm steady gaze straight at the viewer.',
        'Background: the same blurred misty grey-green mountain and dark tiled roof backdrop, low contrast so the face dominates.',
        'No full body, no legs, no weapon in frame, no text, no signature, no border, no frame, no watermark.',
    ].join(' ');
}

async function main() {
    const heroes = JSON.parse(fs.readFileSync(path.join(CONFIG, 'hero.json'), 'utf8'));
    let targets = heroes;
    if (ONLY.length) {
        targets = heroes.filter((h) => ONLY.indexOf(h.id) >= 0);
    }
    const outDir = path.join(STAGE, 'face');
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

    let done = 0;
    for (const hero of todo) {
        const out = path.join(outDir, hero.id + '.png');
        if (fs.existsSync(out) && fs.statSync(out).size > 2000) {
            console.log('跳过 ' + hero.id + '（已有）');
            continue;
        }
        const refPath = path.join(FIGURE_STAGE, hero.id + '.png');
        if (!fs.existsSync(refPath)) {
            console.log(hero.id + ' 缺立绘参考图，跳过：' + refPath);
            continue;
        }
        const seed = seedOf('face:' + hero.id);
        let refId;
        try {
            refId = await uploadAsset(refPath);
        } catch (e) {
            console.log(hero.id + ' 参考图上传失败：' + e.message);
            continue;
        }
        const body = {
            mode: 'edit',
            prompt: buildPrompt(hero),
            width: W,
            height: H,
            steps: STEPS,
            generation_area: AREA,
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
