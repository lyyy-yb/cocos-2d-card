#!/usr/bin/env node
// 武将半身像（肖像研究稿）生成：本地 MiniMax-H3-Image 服务。
//
// 为什么先出半身像再出全身立绘：
//   全身立绘 512×768 里，脸只有几十像素高，模型没有余量去画眉眼，
//   于是五官糊成一团、胡须糊成黑块——用户看到的就是「关羽的脸能看吗」。
//   同一张脸放到 1024×1024 的半身像里，脸占了画面大半，
//   再用 generation_area=native（内部按 ≥4MP 渲染再缩下来），
//   眉眼、发丝、胡须根根分明；拿它当参考图出全身立绘，
//   模型会照着这张清晰的脸复制，五官就保住了。
//
// 产物落暂存区（仓库外），不进仓库、不随包分发。
//
// 用法：
//   node tools/asset-pipeline/sgcity/gen-hero-portrait.cjs --only h10001,h10003
//   node tools/asset-pipeline/sgcity/gen-hero-portrait.cjs --all --force
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

// 形象分档（职业 / 身份 / 名将专属）与文案模板只维护一份，两个出图脚本共用。
const look = require('./gen-hero-figure.cjs');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG = path.join(ROOT, 'shared-config', 'sgcity');
const STAGE = path.resolve(process.env.SGCITY_PORTRAIT_STAGE || 'E:/youxiworkspace/_tmp/sg-hero-figure/stage/portrait');
const API = process.env.SGCITY_IMAGE_API || 'http://127.0.0.1:8633';

const args = process.argv.slice(2);
const ALL = args.includes('--all');
const DRY = args.includes('--dry');
const FORCE = args.includes('--force');
const LIMIT = ALL ? Infinity : Number(argValue('--limit') || 3);
const ONLY = (argValue('--only') || '').split(',').filter(Boolean);
const STEPS = Number(argValue('--steps') || 6);
// native = 内部按 ≥4MP 渲染再缩到目标尺寸（脸最清楚）；requested = 直接按目标尺寸画（快）。
const AREA = argValue('--area') || 'native';
const W = Number(argValue('--width') || 1024);
const H = Number(argValue('--height') || 1024);

function argValue(name) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
}

/**
 * JSON 接口请求走 curl.exe。
 *
 * <p>为什么不用 node 自带的 http 客户端：服务高负载时它会把 2KB 以上的响应
 * 截断成一个字节（status 还在 202，正文没了），curl 在同样条件下 100% 正常。
 * 这个坑的表现是「任务已经进队列了，但脚本以为没提交成功」，于是反复重投，
 * 队列被重复任务塞满，越跑越糟。
 *
 * <p>multipart 上传仍走 node：http 客户端只截断响应，上传的响应体很小，不受影响。
 */
function request(method, urlPath, body) {
    const args = ['-s', '-X', method, '-w', '\n__CODE__%{http_code}', API + urlPath];
    if (body) args.push('-H', 'Content-Type: application/json', '--data-binary', '@-');
    let out = '';
    try {
        out = execFileSync('curl.exe', args, {
            input: body ? JSON.stringify(body) : '',
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        });
    } catch (e) {
        out = String(e.stdout || '') + String(e.stderr || '');
    }
    const mark = out.lastIndexOf('\n__CODE__');
    const text = mark >= 0 ? out.slice(0, mark) : out;
    const status = mark >= 0 ? Number(out.slice(mark + 8).trim()) : 0;
    try {
        return { status, json: text ? JSON.parse(text) : null, text };
    } catch (e) {
        return { status, json: null, text };
    }
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

async function uploadAsset(file) {
    const buf = fs.readFileSync(file);
    const mime = file.endsWith('.png') ? 'image/png' : (file.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    const boundary = '----sgcityportrait' + Date.now();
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
                    const json = JSON.parse(Buffer.from(chunks).toString('utf8'));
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
        req.on('timeout', () => req.destroy(new Error('请求超时')));
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

async function waitJob(id) {
    for (let i = 0; i < 1800; i += 1) {
        const r = await request('GET', '/api/jobs/' + id);
        const job = r.json;
        // 高负载时这个响应也可能被截断，解析不出来就继续轮询，别把任务判死。
        if (!job) {
            await sleep(2000);
            continue;
        }
        if (job.status === 'succeeded' || job.status === 'completed') return job;
        if (job.status === 'failed' || job.status === 'cancelled' || job.status === 'interrupted') {
            throw new Error('任务失败：' + (job.error || job.status));
        }
        await sleep(2000);
    }
    throw new Error('任务超时：' + id);
}


/**
 * 提交出图任务，必要时认领已经进了队列的任务。
 *
 * <p>为什么需要认领：服务高负载时 /api/jobs 的 202 响应偶尔只回来一个字节，
 * 解析失败——但任务其实已经进队列了。这时不能重投（会出两张一样的图），
 * 只能回头按提示词在最近的任务里找到同一条，认领它的 id。
 */
async function submitJob(body) {
    // 服务高负载时 POST /api/jobs 的 202 响应偶尔被截成一个字节，解析不了。
    // 两种可能：任务其实已经入队（认领它），或者根本没进去（重投）。
    // 重投不会出两张不同的图——种子由 heroId 派生，同一个人每次出图完全一致。
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const submitted = await request('POST', '/api/jobs', body);
        if (submitted.json && submitted.json.id) return submitted.json.id;
        if (submitted.status === 429) {
            // 队列上限 4，等前面的任务出完再投。
            await sleep(5000);
            continue;
        }
        for (let i = 0; i < 8; i += 1) {
            const list = await request('GET', '/api/jobs?limit=4');
            // 必须整段提示词一致才算同一个任务：
            // 同一个武将改过配色后，开头 80 个字是一样的，
            // 只比开头会认领到旧任务，拿回一张过期的图。
            const same = (list.json || []).filter((j) => j.request
                && j.request.prompt === body.prompt);
            if (same.length) {
                console.log('响应体被截断，认领已入队任务：' + same[0].id);
                return same[0].id;
            }
            await sleep(800);
        }
        await sleep(1500);
    }
    throw new Error('提交失败：响应体无法解析且任务未入队');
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
 * 半身像提示词。
 *
 * <p>与立绘提示词的差别：立绘画全身，脸只占画面很小一块；
 * 这里只画头肩、脸占满大半，再把「眉眼要一根一根画出来」写成硬约束。
 * 另外半身像里不放兵器——立绘阶段再加，免得模型把脸参考图里的兵器带过去。
 */
function buildPrompt(hero, seed) {
    const starr = look.STARR_LOOK[hero.id];
    const identity = look.IDENTITY[hero.id];
    const base = starr || (identity ? look.IDENTITY_LOOK[identity] : (look.CLASS_LOOK[hero.classId] || look.CLASS_LOOK.guard));
    const female = look.FEMALE.has(hero.id);
    const face = base.face || (female ? look.pick(look.FEMALE_FACES, seed, 5) : look.pick(look.FACES, seed, 5));
    const camp = look.CAMP_LOOK[hero.camp] || look.CAMP_LOOK['群'];
    // 名将专属配色优先：赵云该是白银全白，不能被「蜀＝绿」压成绿盔绿甲。
    const palette = base.palette || camp;
    // 戴盔戴冠时发式看不见：脸谱里写的是发髻/发辫那一类，
    // 不盖住它，模型就会先画发髻、再把头盔整个丢掉（护卫档实测掉了一半）。
    const coversHair = ['helmet', 'crown', 'cap', 'hat', 'headdress'].some((w) => base.head.includes(w));
    return [
        'A Chinese national style thick impasto oil painting (visible brush strokes, muted grey-green mountains, warm orange lantern light, dark ink tiled roofs, soft misty atmosphere).',
        'Paint a HEAD-AND-SHOULDERS PORTRAIT of the Three Kingdoms ' + (female ? 'heroine' : 'general') + ' ' + hero.name + ', in that thick impasto oil painting style:',
        'Subject: ' + (female ? 'a woman of the Three Kingdoms era' : 'a man of the Three Kingdoms era') + '. ' + look.genderText(female),
        'Face: ' + face + '.',
        'Headwear: ' + base.head + ' The headwear is worn properly, sits squarely on the head and is completely visible in the picture.',
        coversHair ? 'The hair is entirely hidden underneath the headwear, so no hair and no topknot are visible at all.' : '',
        'Clothing at the shoulders and chest: ' + base.body + '.',
        'The face is the heart of this picture and is painted with exquisite precision:',
        'every eyelid is drawn, the iris and its catchlight are visible, each eyebrow is a separate hair,',
        'the nose has a defined bridge and clearly shaped nostrils, the lips have a clear mouth line and a soft highlight,',
        'the skin is modelled with fine warm tonal shifts and a soft blush on the cheeks, the jaw line is clean and complete;',
        'the headwear never covers the eyes, the brows, the nose or the mouth;',
        'facial hair, if this character has any, is drawn as separate individual strands and never as a solid black mass, and it never hides the mouth or the chin;',
        'no flat blank areas anywhere on the face, every feature is modelled with fine brush detail;',
        'Framing: a head-and-shoulders bust portrait, the whole head inside the frame with a little space above the hair,',
        'the face fills about two thirds of the frame height, facing the viewer with a calm steady gaze, cropped below the shoulders;',
        'Colour scheme: ' + palette + '.',
        'Background: a misty grey-green Chinese mountain landscape at dusk with a distant dark tiled pagoda roof silhouette and a few warm orange lanterns, heavily blurred and low contrast so the face dominates.',
        'No full body, no legs, no weapon in frame, no text, no signature, no border, no frame, no watermark.',
    ].join(' ');
}

async function main() {
    const heroes = JSON.parse(fs.readFileSync(path.join(CONFIG, 'hero.json'), 'utf8'));
    let targets = heroes;
    if (ONLY.length) {
        targets = heroes.filter((h) => ONLY.indexOf(h.id) >= 0);
    }
    fs.mkdirSync(STAGE, { recursive: true });

    let todo = targets;
    if (!ALL) {
        todo = targets.filter((h) => {
            const out = path.join(STAGE, h.id + '.png');
            if (FORCE) return true;
            return !(fs.existsSync(out) && fs.statSync(out).size > 2000);
        }).slice(0, LIMIT);
    }
    console.log('半身像目标 ' + todo.length + ' / 全部 ' + targets.length
        + '，尺寸 ' + W + 'x' + H + '，步数 ' + STEPS + '，画布 ' + AREA);
    if (DRY || todo.length === 0) {
        return;
    }

    let done = 0;
    for (const hero of todo) {
        const out = path.join(STAGE, hero.id + '.png');
        if (!FORCE && fs.existsSync(out) && fs.statSync(out).size > 2000) {
            console.log('跳过 ' + hero.id + '（已有）');
            continue;
        }
        const seed = look.seedOf('portrait:' + hero.id);
        const body = {
            mode: 't2i',
            prompt: buildPrompt(hero, seed),
            width: W,
            height: H,
            steps: STEPS,
            generation_area: AREA,
            seed: seed % 2000000,
        };
        const started = Date.now();
        if (process.env.SGCITY_DEBUG_BODY) {
            fs.writeFileSync(path.join(STAGE, '_last-body.json'), JSON.stringify(body, null, 1));
        }
        let jobId;
        try {
            jobId = await submitJob(body);
        } catch (e) {
            console.log(hero.id + ' 提交失败：' + e.message);
            continue;
        }
        try {
            const job = await waitJob(jobId);
            const bytes = await download(job, out);
            done += 1;
            console.log(hero.id + ' ' + hero.name + ' → ' + bytes + 'B，'
                + Math.round((Date.now() - started) / 1000) + 's（' + done + '/' + todo.length + '）');
        } catch (e) {
            console.log(hero.id + ' ' + hero.name + ' 失败：' + e.message);
        }
    }
    console.log('本轮完成 ' + done + ' 张半身像。');
}

main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
});
