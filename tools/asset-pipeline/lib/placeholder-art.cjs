/**
 * 占位图的画法（阵营 / 职业 / 稀有度 → 图形）。
 *
 * <p>单独抽出来是因为**两个地方都要用**：
 * <ul>
 *   <li>gen-placeholders.cjs —— 画出这些图；</li>
 *   <li>build-manifest.cjs —— 重算一遍，算出的字节与磁盘上的一致 ⇒ 这张是占位图；
 *       不一致 ⇒ 已经被正式美术替换过了。</li>
 * </ul>
 * 靠「重算 + 比对」判断占位，而不是靠文件名或标记文件：
 * 文件名会骗人（正式美术也可能叫 icon.png），标记文件则会漏
 * （别人直接放了张图、没写标记）。只有字节比对不会骗人。
 */

'use strict';

const { Bitmap, drawNumber, numberWidth } = require('./png.cjs');
const {
    CAMP_PALETTE, PROFESSION_SHAPE, RARITY_BORDER, SLOTS,
} = require('./contract.cjs');

/** 提亮 / 压暗（保持色相）。 */
function shade(color, delta) {
    return [
        Math.max(0, Math.min(255, color[0] + delta)),
        Math.max(0, Math.min(255, color[1] + delta)),
        Math.max(0, Math.min(255, color[2] + delta)),
        color[3] === undefined ? 255 : color[3],
    ];
}

/** 半透明颜色。 */
function alpha(color, a) {
    return [color[0], color[1], color[2], a];
}

/**
 * 画职业剪影。
 *
 * <p>形状是「一眼能分出职业」的最小集合：武将方块、护卫宽块、
 * 谋士三角、辅助圆。没有美术时这已经够用了。
 */
function drawFigure(bmp, profession, cx, cy, size, color) {
    const s = size;
    switch (PROFESSION_SHAPE[profession] || 'rect') {
        case 'wide':
            bmp.fillRect(cx - s * 0.55, cy - s * 0.35, s * 1.1, s * 0.7, color);
            break;
        case 'triangle':
            bmp.fillTriangle(cx, cy - s * 0.45, cx + s * 0.5, cy + s * 0.35,
                cx - s * 0.5, cy + s * 0.35, color);
            break;
        case 'circle':
            bmp.fillCircle(cx, cy, s * 0.42, color);
            break;
        case 'rect':
        default:
            bmp.fillRect(cx - s * 0.4, cy - s * 0.4, s * 0.8, s * 0.8, color);
            break;
    }
}

/** 画 ID 数字条（右下角）。 */
function drawId(bmp, id, w, h) {
    const text = String(id);
    const dh = Math.max(6, Math.round(h * 0.13));
    const dw = Math.max(3, Math.round(dh * 0.55));
    const gap = Math.max(1, Math.round(dw * 0.3));
    const total = numberWidth(text, dw, gap);
    const x = w - total - Math.round(w * 0.05);
    const y = h - dh - Math.round(h * 0.04);
    drawNumber(bmp, text, x, y, dw, dh, [235, 235, 235, 235], gap);
}

/** 武将图标：128x128，阵营底色 + 职业剪影 + 稀有度边框。 */
function roleIcon(role) {
    const spec = SLOTS.roleIcon;
    const bmp = new Bitmap(spec.width, spec.height);
    const base = CAMP_PALETTE[role.camp] || CAMP_PALETTE.ANY;
    bmp.fillRect(0, 0, spec.width, spec.height, base);
    drawFigure(bmp, role.profession, spec.width / 2, spec.height * 0.44, spec.width * 0.42,
        shade(base, 42));
    const border = RARITY_BORDER[role.rarity] || 90;
    bmp.strokeRect(0, 0, spec.width, spec.height, [border, border, border, 255]);
    drawId(bmp, role.roleId, spec.width, spec.height);
    return bmp;
}

/** 武将卡面：256x340，顶部色带 + 剪影 + ID。 */
function roleCard(role) {
    const spec = SLOTS.roleCard;
    const bmp = new Bitmap(spec.width, spec.height);
    const base = CAMP_PALETTE[role.camp] || CAMP_PALETTE.ANY;
    bmp.fillRect(0, 0, spec.width, spec.height, shade(base, -18));
    bmp.fillRect(0, 0, spec.width, Math.round(spec.height * 0.22), base);
    drawFigure(bmp, role.profession, spec.width / 2, spec.height * 0.5, spec.width * 0.4,
        shade(base, 46));
    const border = RARITY_BORDER[role.rarity] || 90;
    bmp.strokeRect(0, 0, spec.width, spec.height, [border, border, border, 255]);
    bmp.fillRect(0, spec.height - 3, spec.width, 3, [border, border, border, 255]);
    drawId(bmp, role.roleId, spec.width, spec.height);
    return bmp;
}

/** 战斗立绘：256x256，背景透明（叠在战场上），只有剪影 + 描边。 */
function roleBattle(role) {
    const spec = SLOTS.roleBattle;
    const bmp = new Bitmap(spec.width, spec.height);
    const base = CAMP_PALETTE[role.camp] || CAMP_PALETTE.ANY;
    drawFigure(bmp, role.profession, spec.width / 2, spec.height * 0.48, spec.width * 0.46,
        alpha(shade(base, 40), 235));
    const border = RARITY_BORDER[role.rarity] || 90;
    bmp.strokeRect(1, 1, spec.width - 2, spec.height - 2,
        alpha([border, border, border], 200));
    drawId(bmp, role.roleId, spec.width, spec.height);
    return bmp;
}

/** 技能图标：96x96，主动技暖色、被动技冷色。 */
function skillIcon(skill) {
    const spec = SLOTS.skillIcon;
    const bmp = new Bitmap(spec.width, spec.height);
    const base = skill.type === 'PASSIVE' ? [64, 82, 104] : [116, 82, 52];
    bmp.fillRect(0, 0, spec.width, spec.height, base);
    // 中间放一个方块（主动=实心，被动=空心描边），区分两类。
    const m = Math.round(spec.width * 0.28);
    if (skill.type === 'PASSIVE') {
        bmp.strokeRect(m, m, spec.width - m * 2, spec.height - m * 2, shade(base, 55));
    } else {
        bmp.fillRect(m, m, spec.width - m * 2, spec.height - m * 2, shade(base, 55));
    }
    bmp.strokeRect(0, 0, spec.width, spec.height, [40, 40, 40, 255]);
    drawId(bmp, skill.skillId, spec.width, spec.height);
    return bmp;
}

/** 技能特效占位：256x256，透明背景 + 同心方块（像一记冲击波）。 */
function skillEffect(skill) {
    const spec = SLOTS.skillEffect;
    const bmp = new Bitmap(spec.width, spec.height);
    const base = skill.type === 'PASSIVE' ? [120, 150, 190] : [220, 170, 110];
    const cx = spec.width / 2;
    const cy = spec.height / 2;
    for (let i = 3; i >= 1; i--) {
        const half = Math.round(spec.width * 0.11 * i);
        const a = Math.round(200 - i * 45);
        bmp.strokeRect(Math.round(cx - half), Math.round(cy - half), half * 2, half * 2,
            alpha(base, a));
    }
    drawId(bmp, skill.skillId, spec.width, spec.height);
    return bmp;
}

/**
 * 通用 fallback 图。
 *
 * <p>用**形状**区分角色类与技能类，不写字——七段数码管只能画数字，
 * 画字母会得到一个空框，结果两类 fallback 长得一模一样。
 */
function fallbackImage(spec, kind) {
    const bmp = new Bitmap(spec.width, spec.height);
    bmp.fillRect(0, 0, spec.width, spec.height, [70, 70, 74, 255]);
    // 一条对角线，视觉上能看出「这是占位不是正式资源」。
    for (let i = 0; i < Math.min(spec.width, spec.height); i++) {
        bmp.setPixel(i, i, [120, 120, 126, 255]);
        bmp.setPixel(spec.width - 1 - i, i, [120, 120, 126, 255]);
    }
    bmp.strokeRect(0, 0, spec.width, spec.height, [150, 150, 156, 255]);
    const cx = Math.round(spec.width / 2);
    const cy = Math.round(spec.height / 2);
    const r = Math.round(Math.min(spec.width, spec.height) * 0.22);
    if (kind === 'role') {
        bmp.fillCircle(cx, cy, r, [200, 200, 205, 255]);
    } else {
        bmp.strokeRect(cx - r, cy - r, r * 2, r * 2, [200, 200, 205, 255]);
    }
    return bmp;
}

module.exports = {
    shade,
    alpha,
    drawFigure,
    drawId,
    roleIcon,
    roleCard,
    roleBattle,
    skillIcon,
    skillEffect,
    fallbackImage,
};
