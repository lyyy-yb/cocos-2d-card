/**
 * 内容-资产契约的公共口径（阶段 1）。
 *
 * <b>这份文件是「内容线」与「资产线」之间唯一的约定</b>：
 * 内容线（MiniMax）定「有哪些 ID、每个 ID 要哪些图」，
 * 资产线（本管线）按这份约定出图与校验。
 *
 * <p><b>当前状态</b>：内容线的正式契约 `doc/assets/content-asset-contract.json`
 * 还没产出（内容线与资产线并行开工，这是刻意的）。
 * 本文件提供一份**临时契约**，直接从 `shared-config` 的 roleId / skillId 反查生成，
 * 等内容线的正式契约到位后，以正式契约为准（见 build-contract.cjs 的 --prefer-existing）。
 *
 * <p><b>为什么不能各写各的</b>：约定一旦两边不一致，
 * 客户端就会出现「配置里有这个武将，图里没有」或者「图里有，配置里没有」——
 * 两种都得靠人眼比对才能发现，而资源路径在客户端是拼字符串拼出来的，
 * 拼错一个就是一张白图。
 */

'use strict';

const fs = require('fs');
const path = require('path');

/** 契约版本。与数值表版本绑定：数值表升版时契约跟着升。 */
const CONTRACT_VERSION = '0.20.0-content';

/** 资产 manifest 版本。 */
const MANIFEST_VERSION = '0.20.0-assets';

/**
 * 资产槽位规格。
 *
 * <p>尺寸来自任务书《阶段 1 内容与资产并行任务》§5「图片槽位规范」。
 * 路径里的 `{roleId}` / `{skillId}` 是占位符，落地时替换成真实 ID。
 *
 * <p>`required: false` 的槽位允许缺省——Spine 与技能特效都不是每个 ID 都需要，
 * 缺了就用 fallback，不算缺失。
 */
const SLOTS = {
    roleIcon: {
        path: 'role/{roleId}/icon.png',
        width: 128, height: 128, format: 'png', required: true,
    },
    roleCard: {
        path: 'role/{roleId}/card.png',
        width: 256, height: 340, format: 'png', required: true,
    },
    roleBattle: {
        path: 'role/{roleId}/battle.png',
        width: 256, height: 256, format: 'png', required: true,
    },
    roleSpine: {
        path: 'role/{roleId}/spine.json',
        format: 'json', required: false,
    },
    roleAtlas: {
        path: 'role/{roleId}/spine.atlas',
        format: 'atlas', required: false,
    },
    skillIcon: {
        path: 'skill/{skillId}/icon.png',
        width: 96, height: 96, format: 'png', required: true,
    },
    skillEffect: {
        path: 'skill/{skillId}/effect.png',
        width: 256, height: 256, format: 'png', required: false,
    },
};

/**
 * 缺失资产时的 fallback 文件名。
 *
 * <p>每个槽位一个 fallback，**不按 ID 分**：按 ID 分的话，
 * 缺一张图就得生成一张新图，资源目录会被撑爆；一个通用 fallback
 * 只需要生成一次，客户端拿到 manifest 里的 fallback 字段就能顶上去。
 */
const FALLBACK = {
    roleIcon: 'role/_fallback/icon.png',
    roleCard: 'role/_fallback/card.png',
    roleBattle: 'role/_fallback/battle.png',
    skillIcon: 'skill/_fallback/icon.png',
    skillEffect: 'skill/_fallback/effect.png',
};

/**
 * 阵营配色（灰模用）。
 *
 * <p>取的都是**低饱和**的颜色：占位图不是美术稿，太鲜艳会让人误以为
 * 「这就是最终效果」，评审时被当成"就这配色？"反而是噪声。
 * 低饱和 + 形状差异，足够让人一眼分出阵营。
 */
const CAMP_PALETTE = {
    SHU: [58, 96, 66],
    WEI: [56, 78, 104],
    WU: [120, 66, 62],
    GOD: [128, 110, 58],
    DEMON: [88, 66, 104],
    ANY: [88, 88, 88],
};

/** 职业对应的身体形状（占位图中央的剪影）。 */
const PROFESSION_SHAPE = {
    WARRIOR: 'rect',
    GUARD: 'wide',
    STRATEGIST: 'triangle',
    SUPPORT: 'circle',
};

/** 稀有度 → 边框亮度。数字越大越亮，让高星卡一眼可辨。 */
const RARITY_BORDER = {
    0: 70,
    4: 150,
    5: 180,
    6: 210,
};

/** 读 shared-config 的 role / skill 表。 */
function readTables(repoRoot) {
    const dir = path.join(repoRoot, 'shared-config');
    const read = (name) => {
        const file = path.join(dir, name + '.json');
        const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
        const json = JSON.parse(raw);
        return json.rows || [];
    };
    return { roles: read('role'), skills: read('skill'), buffs: read('buff') };
}

/**
 * 构造契约内容。
 *
 * @param {object} tables readTables 的结果
 * @returns {object} 契约对象
 */
function buildContract(tables) {
    // 阶段 1 的武将 = role 表里的全部行。
    // 任务书《需要用户确认的事项》第 1 条明确「先用现有 32 个 roleId，不新增太多」，
    // 所以这里按 role 表全量走，新增武将时契约自动跟着长。
    const equipped = new Set();
    for (const role of tables.roles) {
        for (const id of role.skills || []) {
            if (id) {
                equipped.add(id);
            }
        }
    }

    const roles = tables.roles.map((role) => ({
        roleId: role.id,
        nameTerm: role.nameTerm,
        camp: role.camp,
        profession: role.profession,
        rarity: role.rarity,
        roleType: role.roleType,
        assets: {
            icon: SLOTS.roleIcon.path.replace('{roleId}', String(role.id)),
            card: SLOTS.roleCard.path.replace('{roleId}', String(role.id)),
            battle: SLOTS.roleBattle.path.replace('{roleId}', String(role.id)),
            spine: SLOTS.roleSpine.path.replace('{roleId}', String(role.id)),
            atlas: SLOTS.roleAtlas.path.replace('{roleId}', String(role.id)),
        },
    }));

    const skills = tables.skills.map((skill) => ({
        skillId: skill.id,
        nameTerm: skill.nameTerm,
        type: skill.slotType,
        stage1: equipped.has(skill.id),
        assets: {
            icon: SLOTS.skillIcon.path.replace('{skillId}', String(skill.id)),
            effect: SLOTS.skillEffect.path.replace('{skillId}', String(skill.id)),
        },
    }));

    return {
        version: CONTRACT_VERSION,
        status: 'provisional',
        statusNote: '内容线正式契约尚未产出；本契约由 shared-config 反查生成，'
            + '内容线正式契约到位后以正式契约为准（ID 只能追加，不能改）。',
        source: 'shared-config',
        spec: SLOTS,
        fallback: FALLBACK,
        roles,
        skills,
    };
}

/**
 * 读契约：优先内容线的**正式契约**，没有才退回临时契约。
 *
 * <p>两条线并行时，内容线会产出 doc/assets/content-asset-contract.json。
 * 资产线不写那个文件（避免合并冲突），但要**优先消费**它——
 * 内容线是 ID 的唯一权威，它改了 ID，资产线必须跟着改。
 *
 * @param {string} repoRoot
 * @returns {{contract: object, file: string}|null}
 */
function loadContract(repoRoot) {
    const formal = path.join(repoRoot, 'doc', 'assets', 'content-asset-contract.json');
    const provisional = path.join(repoRoot, 'doc', 'assets', 'content-asset-contract.provisional.json');
    for (const file of [formal, provisional]) {
        if (!fs.existsSync(file)) {
            continue;
        }
        const c = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
        // 正式文件里如果写着 provisional，说明它是早期版本留下的临时契约
        // （临时契约现在改用 .provisional.json）。它不能再当正式契约用，
        // 否则会盖住内容线后来产出的真契约。
        if (file === formal && c.status === 'provisional') {
            continue;
        }
        return { contract: c, file };
    }
    return null;
}

module.exports = {
    CONTRACT_VERSION,
    MANIFEST_VERSION,
    SLOTS,
    FALLBACK,
    CAMP_PALETTE,
    PROFESSION_SHAPE,
    RARITY_BORDER,
    readTables,
    buildContract,
    loadContract,
};
