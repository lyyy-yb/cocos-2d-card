#!/usr/bin/env node
/* 波 3c Spine 样品：分层立绘生成（本地 H3 通道，白底/无阴影/正交/单体件）。
 *
 * 用法：node tools/asset-pipeline/spine/gen-pieces.cjs [10001|10004|all]
 * 输出：doc/assets/spine/pieces/<roleId>/<piece>.png
 *
 * 件清单由 bodyParts 定义（神将体型 13 件 / 谋士体型 14 件）；
 * 提示词 = 风格锚（与 art-prompts 同源的国漫动画质感）+ 单件描述 + 白底约束。
 * 已存在的件跳过（幂等），失败保留已出图并按 gen-ai-art-local 同口径退出。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '../../..');
const OUT_ROOT = path.join(ROOT, 'doc/assets/spine/pieces');
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STEPS = 3;
const RETRIES = 2;
const JOB_TIMEOUT_MS = 10 * 60 * 1000;
const POLL_MS = 1500;

const STYLE_ANCHOR = '中国三国题材国漫动画电影级画风。细腻清晰的描线，平涂上色配柔和渐变阴影，高光克制；不要粗描边的漫画感、不要照片级写实。饱和度中等偏高的明快色彩。';
const PIECE_CONSTRAINT = '纯白背景（#FFFFFF），无阴影、无投影、无地面，正交视角（无透视），单体物件居中占满画面，物件边缘干净完整，不要文字、不要水印、不要边框、不要任何汉字字母数字。';

const CHARACTERS = {
    10001: {
        name: '关羽',
        anchor: '人物是《三国演义》「关羽」：面如重枣的枣红脸膛、丹凤眼微眯、二尺长髯修整飘逸、卧蚕眉；头裹青巾，墨绿战袍配金龙纹护心甲。主色墨绿、辅色枣红金。',
        weapon: '青龙偃月刀（刀身狭长带青龙纹、刀柄长、刀头有月牙刃，竖直摆放）',
        robe: null,
        parts: ['head', 'torso', 'upper_arm_l', 'upper_arm_r', 'forearm_l', 'forearm_r',
            'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r', 'weapon'],
        pieceDesc: {
            head: '头部（含青巾头盔、枣红面部、长髯下颌），无脖子以下身体',
            torso: '躯干上半身（墨绿金龙纹护心甲胸甲+双肩甲），无头、无双臂、无腰部以下',
            upper_arm_l: '左上臂段（墨绿铠甲护臂圆筒形，上端肩甲口、下端肘口，两端开口断面干净）',
            upper_arm_r: '右上臂段（墨绿铠甲护臂圆筒形，上端肩甲口、下端肘口，两端开口断面干净）',
            forearm_l: '左前臂段（墨绿铠甲护腕圆筒形，上端肘口、下端腕口，两端开口断面干净）',
            forearm_r: '右前臂段（墨绿铠甲护腕圆筒形，上端肘口、下端腕口，两端开口断面干净）',
            thigh_l: '左大腿段（墨绿战袍甲裙下露出的铠甲圆筒形，上端开口、下端膝口）',
            thigh_r: '右大腿段（墨绿战袍甲裙下露出的铠甲圆筒形，上端开口、下端膝口）',
            shin_l: '左小腿段（墨绿绑腿圆筒形，上端膝口、下端踝口）',
            shin_r: '右小腿段（墨绿绑腿圆筒形，上端膝口、下端踝口）',
            foot_l: '左脚（墨绿战靴，侧面朝左）',
            foot_r: '右脚（墨绿战靴，侧面朝右）',
            weapon: '青龙偃月刀（刀身狭长带青龙纹、刀柄长、刀头有月牙刃，竖直摆放）',
        },
    },
    10004: {
        name: '诸葛亮',
        anchor: '人物是《三国演义》「诸葛亮」：面如冠玉、眉目温润含笑、三缕清须；头戴纶巾、鹤氅飘逸。主色月白、辅色青碧。',
        weapon: '白羽扇（扇面为一束白色羽毛、扇柄浅木色，竖直摆放）',
        robe: '月白鹤氅袍摆（垂坠的宽袍下摆，无腿、无鞋，顶部开口断面干净）',
        parts: ['head', 'torso', 'upper_arm_l', 'upper_arm_r', 'forearm_l', 'forearm_r',
            'thigh_l', 'thigh_r', 'shin_l', 'shin_r', 'foot_l', 'foot_r', 'weapon', 'robe'],
        pieceDesc: {
            head: '头部（含月白纶巾、冠玉面部、三缕清须），无脖子以下身体',
            torso: '躯干上半身（月白鹤氅+青碧缘边宽袖上衣），无头、无双臂、无腰部以下',
            upper_arm_l: '左上臂段（月白宽袖布料圆筒形，上端肩口、下端肘口，两端开口断面干净）',
            upper_arm_r: '右上臂段（月白宽袖布料圆筒形，上端肩口、下端肘口，两端开口断面干净）',
            forearm_l: '左前臂段（月白袖口布料圆筒形，袖口略宽，两端开口断面干净）',
            forearm_r: '右前臂段（月白袖口布料圆筒形，袖口略宽，两端开口断面干净）',
            thigh_l: '左大腿段（月白袍下露出的白色衬裤圆筒形，两端开口断面干净）',
            thigh_r: '右大腿段（月白袍下露出的白色衬裤圆筒形，两端开口断面干净）',
            shin_l: '左小腿段（白色绑腿圆筒形，两端开口断面干净）',
            shin_r: '右小腿段（白色绑腿圆筒形，两端开口断面干净）',
            foot_l: '左脚（浅色布鞋，侧面朝左）',
            foot_r: '右脚（浅色布鞋，侧面朝右）',
            weapon: '白羽扇（扇面为一束白色羽毛、扇柄浅木色，竖直摆放）',
            robe: '月白鹤氅袍摆（垂坠的宽袍下摆，无腿、无鞋，顶部开口断面干净）',
        },
    },
};

async function httpJson(url, opts) {
    const r = await fetch(url, opts);
    const text = await r.text();
    let json = null;
    try { json = JSON.parse(text); } catch (e) { json = null; }
    if (!r.ok) throw new Error('HTTP ' + r.status + ' ' + (json ? JSON.stringify(json).slice(0, 300) : text.slice(0, 300)));
    return json;
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function submitJob(body) {
    const res = await httpJson(BASE + '/api/jobs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
    if (!res || !res.id) throw new Error('服务端没返回 job id');
    return res.id;
}

async function waitJob(id) {
    const t0 = Date.now();
    for (;;) {
        const j = await httpJson(BASE + '/api/jobs/' + id);
        if (j.status === 'completed') return j;
        if (j.status === 'failed' || j.status === 'interrupted') throw new Error('job ' + j.status + ': ' + (j.error || '(无错误信息)'));
        if (Date.now() - t0 > JOB_TIMEOUT_MS) throw new Error('job 超时');
        await sleep(POLL_MS);
    }
}

async function download(url, dest) {
    const r = await fetch(BASE + url.replace(BASE, ''));
    if (!r.ok) throw new Error('下载失败 HTTP ' + r.status);
    const buf = Buffer.from(await r.arrayBuffer());
    fs.writeFileSync(dest, buf);
    return buf.length;
}

async function main() {
    const hk = await httpJson(BASE + '/api/health');
    console.log('[spine-pieces] H3 就绪：模型=' + hk.model + ' steps=' + hk.steps);

    const only = process.argv[2] || 'all';
    const jobs = [];
    for (const [roleId, ch] of Object.entries(CHARACTERS)) {
        if (only !== 'all' && only !== roleId) continue;
        const dir = path.join(OUT_ROOT, roleId);
        fs.mkdirSync(dir, { recursive: true });
        for (const part of ch.parts) {
            const out = path.join(dir, part + '.png');
            if (fs.existsSync(out) && fs.statSync(out).size > 0) continue;
            const prompt = STYLE_ANCHOR + ch.anchor
                + '本张图只画其中一件：' + (ch.pieceDesc[part] || part) + '。'
                + PIECE_CONSTRAINT;
            jobs.push({ roleId, part, out, prompt, seed: Number(roleId) * 100 + ch.parts.indexOf(part) });
        }
    }
    if (!jobs.length) { console.log('[spine-pieces] 全部已存在，跳过'); return; }
    console.log('[spine-pieces] 待生成 ' + jobs.length + ' 件');

    let ok = 0; const failed = [];
    for (const p of jobs) {
        let done = false;
        for (let attempt = 0; attempt <= RETRIES && !done; attempt++) {
            try {
                const id = await submitJob({
                    mode: 't2i', prompt: p.prompt,
                    width: 1024, height: 1024, seed: p.seed,
                    steps: STEPS, generation_area: 'requested',
                });
                const job = await waitJob(id);
                const bytes = await download(job.image_url, p.out);
                ok++; done = true;
                const secs = job.generation_seconds ? Number(job.generation_seconds).toFixed(1) : '?';
                console.log('  [' + ok + '/' + jobs.length + '] ' + p.roleId + '/' + p.part
                    + ' ' + (bytes / 1024).toFixed(0) + 'KB ' + secs + 's');
            } catch (e) {
                console.error('  [WARN] ' + p.roleId + '/' + p.part + ' 第 ' + (attempt + 1) + ' 次失败：' + e.message);
                await sleep(2000);
            }
        }
        if (!done) failed.push(p.roleId + '/' + p.part);
    }
    if (failed.length) {
        console.error('[spine-pieces] 失败 ' + failed.length + ' 件：' + failed.join(', '));
        process.exit(1);
    }
    console.log('[spine-pieces] 完成 ' + ok + ' 件');
}

main().catch((e) => { console.error('[spine-pieces] ' + e.stack); process.exit(1); });
