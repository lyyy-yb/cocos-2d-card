#!/usr/bin/env node
/* sg1c-5 怪物建骨：复用波 3c 的体型模板 + 分层件方案，产物写仓库外暂存目录。
 *
 * 用法：node tools/asset-pipeline/sgcity/build-spine-sgcity.cjs <artId> [template]
 *   artId：sgc0101 等 enemy.artId；短兵器单位缺省 strategist，其余 general。
 * 输入：tools/asset-pipeline/spine/template-<t>.json + <stage>/pieces/<artId>/*.png
 * 输出：<stage>/spine/<artId>/skeleton.json（spine 3.8.75，bones/slots/skins/4 动作）
 *       <stage>/spine/<artId>/skeleton.atlas（多页：一件一页，尺寸按 PNG IHDR 实测）
 *
 * 动画全部脚本生成（不手 K）：idle 呼吸 2s 循环 / attack 蓄力-突刺-回位 /
 * skill 举武器-抖动-回位 / hit 后仰回弹，曲线用 ease 贝塞尔。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const STAGE = path.resolve(process.env.SGCITY_ART_STAGE || 'E:/youxiworkspace/.workbuddy/art-review/sg1c-5');
const PIECES_ROOT = path.join(STAGE, 'pieces');
const OUT_ROOT = path.join(STAGE, 'spine');
const TEMPLATE_DIR = path.join(__dirname, '..', 'spine');
const SHORT_WEAPON = new Set(['sgc0190', 'sgc0390', 'sgc0102', 'sgc0302']);

const SPINE_VERSION = '3.8.75';

function pngSize(file) {
    const buf = fs.readFileSync(file);
    if (buf.length < 24 || buf.readUInt32BE(12) !== 0x49484452) {
        throw new Error('不是合法 PNG（缺 IHDR）: ' + file);
    }
    return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function loadTemplate(roleId, templateName) {
    const file = path.join(TEMPLATE_DIR, `template-${templateName}.json`);
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function buildSkeleton(tpl, piecesDir) {
    // 件存在性检查（切片模式：head/torso/lower/weapon 四件）
    const manifest = JSON.parse(fs.readFileSync(path.join(piecesDir, 'slices-manifest.json'), 'utf8'));
    for (const piece of ['head', 'torso', 'lower', 'weapon']) {
        if (!fs.existsSync(path.join(piecesDir, piece + '.png'))) {
            throw new Error('切片件缺失：' + piece + '.png（先跑 cut-pieces.py）');
        }
    }
    if (tpl.slotMode !== 'slices') {
        throw new Error('本构建器只支持 slotMode=slices（整图切件路线）');
    }
    const P = tpl.slotModeParams;

    // 骨世界 y（骨架 y-up，无缩放）：沿父链累加
    const boneWorldY = {};
    const boneByName = Object.fromEntries(tpl.bones.map((b) => [b.name, b]));
    const worldOf = (name) => {
        if (boneWorldY[name] !== undefined) return boneWorldY[name];
        const b = boneByName[name];
        const parentY = b.parent ? worldOf(b.parent) : 0;
        boneWorldY[name] = parentY + (b.y || 0);
        return boneWorldY[name];
    };
    for (const b of tpl.bones) worldOf(b.name);

    const figH = P.figureHeightUnits; // 脚底 y=0，头顶 ≈ figH
    const bboxH = manifest.bboxPx[3] - manifest.bboxPx[1];
    const bboxW = manifest.bboxPx[2] - manifest.bboxPx[0];
    const unitPerPx = figH / bboxH;

    // 切片槽位（绘制顺序：lower 最底、torso、head、weapon 最顶）
    const sliceSlots = [
        { name: 'lower', piece: 'lower' },
        { name: 'torso', piece: 'torso' },
        { name: 'head', piece: 'head' },
        { name: 'weapon', piece: 'weapon' },
    ];
    const attachments = {};
    const slotDefs = [];
    for (const s of sliceSlots) {
        const boneName = P.sliceBones[s.name];
        const m = s.name === 'weapon' ? manifest.weapon : manifest.slices[s.name];
        let w; let h; let ay;
        if (s.name === 'weapon') {
            h = m.targetHeightUnits;
            w = h * m.aspect;
            ay = -h * (1 - 2 * P.weaponGripFrac) / 2 * -1; // 握点在顶部 gripFrac 处：中心 = 握点 - h/2
            ay = h / 2 - h * P.weaponGripFrac; // 握点（从顶往下 gripFrac）对齐骨原点 → 中心在骨原点下方 (h/2 - gripFrac*h)
        } else {
            const cropH = m.cropY[1] - m.cropY[0];
            h = cropH * unitPerPx;
            w = bboxW * unitPerPx;
            const centerY = m.centerFromBottomFrac * figH;
            ay = centerY - worldOf(boneName);
        }
        attachments[s.name] = {
            [s.piece]: { type: 'region', path: s.piece, x: 0, y: Math.round(ay * 100) / 100, width: Math.round(w), height: Math.round(h) },
        };
        slotDefs.push({ name: s.name, bone: boneName, piece: s.piece, w: Math.round(w), h: Math.round(h), ay: Math.round(ay * 100) / 100 });
    }

    const skeleton = {
        skeleton: {
            hash: '',
            spine: SPINE_VERSION,
            x: -tpl.canvas.width / 2,
            y: -40,
            width: tpl.canvas.width,
            height: tpl.canvas.height,
        },
        bones: tpl.bones.map((b) => ({
            name: b.name,
            ...(b.parent ? { parent: b.parent } : {}),
            x: b.x || 0,
            y: b.y || 0,
            rotation: b.rotation || 0,
        })),
        slots: slotDefs.map((s) => ({ name: s.name, bone: s.bone, attachment: s.piece })),
        skins: [{ name: 'default', attachments }],
        animations: buildAnimations(tpl),
    };
    return { skeleton, slotDefs };
}

const EASE_IN = [0.7, 0, 0.84, 0];
const EASE_OUT = [0.16, 0, 0.3, 1];
const EASE_BOTH = [0.42, 0, 0.58, 1];

function k(time, value, curve) {
    const key = { time, ...(typeof value === 'object' ? value : { angle: value }) };
    if (curve) key.curve = curve;
    return key;
}

function buildAnimations(tpl) {
    const A = tpl.anim;
    const has = (boneName) => tpl.bones.some((b) => b.name === boneName);
    const bones = {};

    // ---- idle（2s 呼吸循环）----
    bones.torso = {
        rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.torsoRot, EASE_BOTH), k(A.idle.duration, 0)],
        translate: [k(0, { x: 0, y: 0 }), k(A.idle.duration / 2, { x: 0, y: A.idle.torsoLift }, EASE_BOTH), k(A.idle.duration, { x: 0, y: 0 })],
    };
    bones.head = { rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.headRot, EASE_BOTH), k(A.idle.duration, 0)] };
    bones.upper_arm_l = { rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.armRot, EASE_BOTH), k(A.idle.duration, 0)] };
    bones.upper_arm_r = { rotate: [k(0, 0), k(A.idle.duration / 2, -A.idle.armRot, EASE_BOTH), k(A.idle.duration, 0)] };
    if (has('robe')) bones.robe = { rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.robeRot, EASE_BOTH), k(A.idle.duration, 0)] };

    // ---- attack（蓄力 0.2s → 突刺 0.15s → 回位 0.2s）----
    const a = A.attack;
    const attack = {
        upper_arm_r: {
            rotate: [k(0, 0), k(0.2, a.wind, EASE_IN), k(0.35, a.thrust, EASE_OUT), k(a.duration, 0)],
        },
        forearm_r: {
            rotate: [k(0, 0), k(0.2, a.forearmKick * 0.6, EASE_IN), k(0.35, -a.forearmKick, EASE_OUT), k(a.duration, 0)],
        },
        torso: {
            rotate: [k(0, 0), k(0.2, a.torsoRot, EASE_IN), k(0.35, a.torsoRot * 0.6, EASE_OUT), k(a.duration, 0)],
        },
        hip: {
            translate: [k(0, { x: 0, y: 0 }), k(0.35, { x: 8, y: 0 }, EASE_OUT), k(a.duration, { x: 0, y: 0 })],
        },
        weapon: {
            rotate: [k(0, 0), k(0.35, -12, EASE_OUT), k(a.duration, 0)],
        },
    };

    // ---- skill（举武器 0.3s → 抖动 0.25s → 回位 0.35s）----
    const s = A.skill;
    const skill = {
        upper_arm_r: {
            rotate: [k(0, 0), k(0.3, s.raise, EASE_BOTH), k(0.42, s.raise + s.shake), k(0.52, s.raise - s.shake), k(0.62, s.raise + s.shake * 0.6), k(s.duration, 0)],
        },
        forearm_r: {
            rotate: [k(0, 0), k(0.3, -18, EASE_BOTH), k(s.duration, 0)],
        },
        torso: {
            rotate: [k(0, 0), k(0.3, s.torsoRot, EASE_BOTH), k(s.duration, 0)],
        },
        head: {
            rotate: [k(0, 0), k(0.3, s.headRot, EASE_BOTH), k(s.duration, 0)],
        },
        upper_arm_l: {
            rotate: [k(0, 0), k(0.3, -14, EASE_BOTH), k(s.duration, 0)],
        },
        weapon: {
            rotate: [k(0, 0), k(0.3, 8, EASE_BOTH), k(0.42, 8 + s.shake), k(0.52, 8 - s.shake), k(s.duration, 0)],
        },
    };
    if (has('robe')) {
        skill.robe = { rotate: [k(0, 0), k(0.3, -4, EASE_BOTH), k(s.duration, 0)] };
    }

    // ---- hit（后仰 0.15s → 回弹 0.3s）----
    const h = A.hit;
    const hit = {
        torso: { rotate: [k(0, 0), k(0.15, h.torsoRot, EASE_OUT), k(h.duration, 0)] },
        head: { rotate: [k(0, 0), k(0.15, h.headRot, EASE_OUT), k(h.duration, 0)] },
        hip: { translate: [k(0, { x: 0, y: 0 }), k(0.15, { x: h.hipShift, y: 0 }, EASE_OUT), k(h.duration, { x: 0, y: 0 })] },
        upper_arm_l: { rotate: [k(0, 0), k(0.15, 12, EASE_OUT), k(h.duration, 0)] },
        upper_arm_r: { rotate: [k(0, 0), k(0.15, -12, EASE_OUT), k(h.duration, 0)] },
    };
    if (has('robe')) hit.robe = { rotate: [k(0, 0), k(0.15, -6, EASE_OUT), k(h.duration, 0)] };

    return {
        idle: { bones },
        attack: { bones: attack },
        skill: { bones: skill },
        hit: { bones: hit },
    };
}

function buildAtlas(piecesDir, outFile) {
    const pages = [];
    for (const piece of ['lower', 'torso', 'head', 'weapon']) {
        const s = { piece };
        const png = path.join(piecesDir, s.piece + '.png');
        const { width, height } = pngSize(png);
        // Spine 3.8 官方 atlas 格式：region 属性是位置式固定顺序
        // rotate → xy → size → orig → offset → index（Creator 3.8.8 内置的
        // spine 3.8 C++ 运行时只认这一种；bounds/offsets 是 spine 4.x 格式）。
        // 页属性后直接跟 region 名（不空行），region 之间与页之间用空行分隔。
        pages.push([
            s.piece + '.png',
            'size: ' + width + ', ' + height,
            'format: RGBA8888',
            'filter: Linear, Linear',
            'repeat: none',
            s.piece,
            '  rotate: false',
            '  xy: 0, 0',
            '  size: ' + width + ', ' + height,
            '  orig: ' + width + ', ' + height,
            '  offset: 0, 0',
            '  index: -1',
        ].join('\n'));
    }
    fs.writeFileSync(outFile, pages.join('\n\n') + '\n');
}

function main() {
    const roleId = process.argv[2];
    if (!roleId) {
        console.error('用法: build-spine.cjs <roleId> [template]');
        process.exit(2);
    }
    const templateName = process.argv[3] || (SHORT_WEAPON.has(roleId) ? 'strategist' : 'general');
    const tpl = loadTemplate(roleId, templateName);
    const piecesDir = path.join(PIECES_ROOT, String(roleId));
    const outDir = path.join(OUT_ROOT, String(roleId));
    fs.mkdirSync(outDir, { recursive: true });

    const { skeleton, slotDefs } = buildSkeleton(tpl, piecesDir);
    const jsonFile = path.join(outDir, 'skeleton.json');
    fs.writeFileSync(jsonFile, JSON.stringify(skeleton, null, 1) + '\n');

    const atlasFile = path.join(outDir, 'skeleton.atlas');
    buildAtlas(piecesDir, atlasFile);

    const bones = skeleton.bones.length;
    const anims = Object.keys(skeleton.animations);
    console.log(`[build-spine] ${roleId}（${tpl.template}）: 骨骼 ${bones} 根 / 切片槽位 ${slotDefs.length} / ` +
        `动作 ${anims.join(',')} → ${path.relative(STAGE, jsonFile)} + skeleton.atlas`);
    // 元信息不写时间戳：同一输入重跑应逐字节相同，评审才能看出真实变更。
    fs.writeFileSync(path.join(outDir, 'build-meta.json'), JSON.stringify({
        artId: String(roleId),
        template: templateName,
        templateLabel: tpl.label,
        bones,
        slots: slotDefs,
        animations: anims,
    }, null, 2) + '\n');
}

main();
