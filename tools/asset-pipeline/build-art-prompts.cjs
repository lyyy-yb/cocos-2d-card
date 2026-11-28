/**
 * 阶段 1 正式美术的提示词构建器（AI 生成图）。
 *
 * 用法：
 *   node tools/asset-pipeline/build-art-prompts.cjs <输出目录>
 *
 * 产出：
 *   <输出目录>/roles/batch-01.json ...   每个文件是一次 generate_image 调用的入参（requests 数组）
 *   <输出目录>/skills/batch-01.json ...
 *   <输出目录>/art-plan.json             槽位 -> 生成项的对应关系（供合成脚本用）
 *
 * <p><b>默认落在 doc/assets/art-prompts/（入库）而不是构建目录</b>：
 * 这批提示词是交给「任意生图通道」的交付物——不只有 matrix 一条路。
 * 放在 gitignore 的构建目录里，等于只存在本机；别的线（WorkBuddy）、别的机器、
 * 额度到位以后的人，都拿不到同一批提示词。入库后风格锁是可审计的，
 * 配置变了重跑一次就会在 git diff 里显出来。
 *
 * <p><b>风格必须锁死</b>：109 张图分批生成，模型每次调用之间没有记忆，
 * 风格一漂就是「一套拼贴」。所以风格段落（STYLE）是**逐字复用**的常量，
 * 每张图只替换「画什么」那一句。
 */

'use strict';

const fs = require('fs');
const path = require('path');

const repoRoot = path.resolve(__dirname, '..', '..');
const outDir = process.argv[2] || path.join(repoRoot, 'doc', 'assets', 'art-prompts');

/**
 * 统一风格段（逐字复用，不允许改写）。
 *
 * <p>为什么要这么严：AI 生成图最常见的失败不是画得难看，而是**每张画得像不同的人做的**。
 * 109 张图跨 11 次调用，模型之间没有记忆，风格只能靠这段文字锁。
 */
const { ROLE_SIGNATURE, SKILL_SIGNATURE, SKILL_FALLBACK } = require('./art-signatures.cjs');

const STYLE = [
    '中国三国题材国漫动画电影级角色立绘，精致国漫长篇动画质感。',
    '细腻清晰的描线，平涂上色配柔和渐变阴影，肤色与布料有细腻的层次过渡，高光克制；不要粗描边的漫画感、不要年画感、不要照片级写实。',
    '头身比约七，五官比例写实基础上适度美化：面部结构精致，眼神有戏，表情内敛有张力而非夸张变形。',
    '饱和度中等偏高的明快色彩，主体亮面加一道冷色边光。',
    '单人主体居中构图，上半身取景，视线朝向观者。',
    '背景为深色纯净渐变，不要道具、不要文字、不要水印、不要 logo、不要边框、不要 UI 元素。',
].join('');

/**
 * 技能图标专用的风格段（同样逐字复用）。
 *
 * <p>为什么不能复用上面的 STYLE：那段写的是「角色立绘」——
 * 上半身取景、视线朝向观者。模型读到它就会画人，
 * 于是技能图标会全变成人物肖像，而技能图标要的是
 * ART-STYLE §4 那些可辨认的形状（刀锋 / 治疗环 / 符印 / 护盾）。
 * 客户端会把技能图标裁成 96x96，人物脸裁进去就废了。
 */
const STYLE_ICON = [
    '中国三国题材国漫风手游技能图标，图形化设计。',
    '清晰描线，平涂上色加两层利落阴影，少量高光点缀；饱和度中等偏高的明快色彩。',
    '画面里只有主体物，居中构图，主体占画面约七成。',
    '不要人物，不要人脸，不要场景陈设，不要文字、不要水印、不要 logo、不要边框、不要 UI 元素。',
    '背景为深色纯净渐变。',
].join('');

/** 职业 -> 外观与武器。 */
const PROFESSION = {
    WARRIOR: '重甲武将，手持长柄兵器，气势凌厉',
    GUARD: '重甲盾卫，身形厚重，举盾防御姿态',
    STRATEGIST: '羽纶巾谋士，手持折扇或竹简，神情睿智',
    SUPPORT: '道袍或僧衣的辅助角色，手持药囊、符纸或法器，气质柔和',
    LORD: '君主装束，头戴冠冕，气度沉稳',
};

/** 阵营 -> 主色调（与占位图的色板一致，客户端两套资源观感统一）。 */
const CAMP_TINT = {
    SHU: '整体色调偏青绿',
    WEI: '整体色调偏靛蓝',
    WU: '整体色调偏赤红',
    GOD: '整体色调偏金白，带柔和光晕',
    DEMON: '整体色调偏紫黑，带冷冽邪气',
    ANY: '整体色调中性',
};

/** 稀有度 -> 画面精细度与气势。 */
const RARITY_DESC = {
    6: '六星顶级武将，画面最为精细考究，装备华贵，神态强势',
    5: '五星武将，装备精良，神态自信',
    4: '四星武将，装备朴实，神态稳健',
    0: '普通战场角色或小兵，装备朴素，面部特征弱化，重点在剪影与姿态',
};

/** 技能效果类型 -> 画面主体与意象。 */
const SKILL_ICON = {
    DAMAGE: '一道凌厉的攻击意象，主体是一柄兵器或冲击的锋芒',
    HEAL: '柔和的治愈意象，主体是青碧色的药气与柔和光晕',
    BUFF: '金色符文与护体罡气，主体是一枚发光的符印',
    DEBUFF: '暗紫侵蚀与缠绕的黑气，主体是一枚黯淡的邪印',
    DISPEL: '净化的光圈与消散的暗雾，主体是一圈金色净化环',
    REVIVE: '复生的金色灵魂之光自地面升起，主体是一团上升的光',
    SHIELD: '半透明的能量护盾，主体是一面发光的盾形屏障',
    ENERGY: '汇聚的能量核心，主体是一团流动的蓝金色能量',
    SWAP_POS: '位置置换的空间扭曲，主体是两道交错的空间裂隙',
    PUSH_BAR: '推动气流的力场，主体是一道横向推进的风压波',
    ALTERNATE: '替补入场的气势，主体是一道自天而降的光柱',
};

/** 主动 / 被动的色调区分。 */
const SKILL_TONE = {
    ACTIVE: '暖色调，锐利有攻击性',
    PASSIVE: '冷色调，柔和有守护感',
    ATTACK: '暖色调，朴素直接',
};

const readJson = (rel) => JSON.parse(
    fs.readFileSync(path.join(repoRoot, rel), 'utf8').replace(/^\uFEFF/, ''));

const names = JSON.parse(
    fs.readFileSync(path.join(repoRoot, 'serve', 'build', 'art-names.json'), 'utf8'));
// 正式契约已冻结，优先读它；临时契约只作为尚未冻结时的兜底。
const contractPath = fs.existsSync(path.join(repoRoot, 'doc/assets/content-asset-contract.json'))
    ? 'doc/assets/content-asset-contract.json'
    : 'doc/assets/content-asset-contract.provisional.json';
const contract = readJson(contractPath);

fs.mkdirSync(path.join(outDir, 'roles'), { recursive: true });
fs.mkdirSync(path.join(outDir, 'skills'), { recursive: true });

const plan = { roles: {}, skills: {} };

// ---------------------------------------------------------------- 武将立绘
const roleRequests = [];
for (const role of contract.roles) {
    const info = names.roles.find((r) => r.id === role.roleId);
    const name = info ? info.name : ('角色' + role.roleId);
    const profession = PROFESSION[info ? info.profession : 'WARRIOR'] || PROFESSION.WARRIOR;
    const tint = CAMP_TINT[info ? info.camp : 'ANY'] || CAMP_TINT.ANY;
    const rarity = RARITY_DESC[info ? info.rarity : 0] || RARITY_DESC[0];
    const isLord = info && info.roleType === 'LORD';
    // 视觉签名（ART-STYLE §5.2）是辨识度的核心：先签名（脸/发/标志物/主辅色），再体态与气势
    const signature = ROLE_SIGNATURE[role.roleId] || '';
    const prompt = [
        STYLE,
        `画的是《三国演义》人物「${name}」，${isLord ? '以君主身份示人' : '以武将身份示人'}。`,
        // 签名已含体态与装束时不再拼通用职业句（否则「轻纱舞衣」会撞上「道袍僧衣」）
        signature ? signature + '。' : profession + '。',
        rarity + '。',
        tint + '。',
        '不要出现任何汉字、字母或数字。',
    ].join('');
    roleRequests.push({
        prompt,
        aspect_ratio: '3:4',
        area: '1K',
        output_format: 'png',
        output_file: `role-${role.roleId}.png`,
    });
    plan.roles[role.roleId] = { name, prompt };
}

// ---------------------------------------------------------------- 技能图标
const skillRequests = [];
for (const skill of contract.skills) {
    if (!skill.stage1) {
        continue;
    }
    const info = names.skills.find((s) => s.id === skill.skillId);
    const name = info ? info.name : ('技能' + skill.skillId);
    const effectType = (info && info.effects ? info.effects.split('+')[0] : 'DAMAGE');
    // 按技能名取视觉签名（ART-STYLE §5.3，同名共用）；表外技能按效果类型兜底
    const subject = SKILL_SIGNATURE[name] || (SKILL_ICON[effectType] || SKILL_ICON.DAMAGE) + '。' + SKILL_FALLBACK;
    const tone = SKILL_TONE[info ? info.type : 'ACTIVE'] || SKILL_TONE.ACTIVE;
    // 技能名不进提示词：写「技能『七进七出』」模型会把名字当题字画上去（实测 25/77 中招）。
    // 名字由 art-render.py 后期排版，提示词只给图形签名。
    const prompt = [
        STYLE_ICON,
        '画的是一枚三国题材技能图标。',
        subject + '。',
        tone + '。',
        '画面中绝对不要出现任何汉字、书法、题字、字母或数字，也不要类似文字的笔画。',
    ].join('');
    skillRequests.push({
        prompt,
        aspect_ratio: '1:1',
        area: '1K',
        output_format: 'png',
        output_file: `skill-${skill.skillId}.png`,
    });
    plan.skills[skill.skillId] = { name, prompt };
}

// ---------------------------------------------------------------- 分批（每次调用最多 10 个）
const BATCH = 10;
function writeBatches(dir, requests) {
    const files = [];
    for (let i = 0; i < requests.length; i += BATCH) {
        const chunk = requests.slice(i, i + BATCH);
        const file = path.join(dir, `batch-${String(i / BATCH + 1).padStart(2, '0')}.json`);
        fs.writeFileSync(file, JSON.stringify({ requests: chunk }, null, 2));
        files.push(file);
    }
    return files;
}
const roleBatches = writeBatches(path.join(outDir, 'roles'), roleRequests);
const skillBatches = writeBatches(path.join(outDir, 'skills'), skillRequests);

fs.writeFileSync(path.join(outDir, 'art-plan.json'), JSON.stringify(plan, null, 2));

console.log('[提示词][OK] 武将 ' + roleRequests.length + ' 个 / 技能 ' + skillRequests.length + ' 个');
console.log('[提示词]     批次：roles ' + roleBatches.length + ' / skills ' + skillBatches.length
    + '（每次调用 10 个）');
console.log('[提示词]     输出目录：' + outDir);
