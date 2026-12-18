// M8 武将内容生成器：按《三国模拟城池-武将配置总表 v2.1》把武将总池补到 180 名、专属技补到 100 个。
//
// 为什么用生成器而不是手写 180 行：
// - 总表 §6.2 给了机器可校验的硬指标（总数/阵营分布/资质分布/专属技数量），
//   手写很容易在第三次改表时破掉；生成器每次都按总表重新生成并自检。
// - 数值（基础属性、成长、招募费用、能量/冷却）由「资质 × 职业」确定性推导，
//   保证同档同职业是同一套手感，不会出现 180 个各自为政的数值。
//
// 幂等：同一个总表 + 同一份旧配置 → 同一份输出。可反复运行。
//
// 用法：node tools/asset-pipeline/sgcity/gen-m8-heroes.cjs [--dry]
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG_DIR = path.join(ROOT, 'shared-config', 'sgcity');
const TABLE = path.join(ROOT, 'docs', '三国模拟城池-武将配置总表-v1.md');
const DRY = process.argv.includes('--dry');

const TIER_OF = { 三流: 1, 二流: 2, 一流: 3, 绝世: 4, 封神: 5 };
const CLASS_OF = { 护卫: 'guard', 长枪兵: 'warrior', 弓箭手: 'archer', 谋士: 'strategist', 骑兵: 'ranger', 方士: 'healer' };

/** 总表 §6.2 的硬指标：五档人数必须精确对上。 */
const EXPECTED_TIER_COUNT = { 1: 35, 2: 45, 3: 40, 4: 35, 5: 25 };
const EXPECTED_CAMP_COUNT = 36;
const EXPECTED_PER_CAMP_CLASS = 6;
const EXPECTED_WITH_SKILL = 100;
const EXPECTED_WITHOUT_SKILL = 80;

/**
 * 开局阵容（武将总表 v2.1 §1.4 + 用户后续拍板）：
 * 周仓、廖化、王平、吴普四名三流打底，另赠一名封神关羽负责首个 Boss 的打断教学。
 *
 * <p>顺序固定为前排护卫、前排长枪、前排长枪(关羽)、后排弓手、后排方士，
 * 与六位置编队「前 3 后 3」一致。关羽是唯一的高档初始武将，
 * 他的青龙偃月带打断，正是首图张角蓄力机制的解题手段。
 */
const INITIAL_HEROES = ['周仓', '廖化', '关羽', '王平', '吴普'];

/** 职业基础模板（沿用现有 15 名武将为同档手感的量级）。 */
const CLASS_PROFILE = {
    guard: { hp: 1250, atk: 82, def: 46, spd: 92, growth: { hp: 105, atk: 7, def: 4, spd: 1 } },
    warrior: { hp: 1040, atk: 128, def: 32, spd: 104, growth: { hp: 88, atk: 11, def: 3, spd: 1 } },
    archer: { hp: 820, atk: 122, def: 22, spd: 112, growth: { hp: 68, atk: 11, def: 2, spd: 2 } },
    strategist: { hp: 790, atk: 132, def: 20, spd: 106, growth: { hp: 64, atk: 12, def: 2, spd: 1 } },
    ranger: { hp: 900, atk: 116, def: 26, spd: 126, growth: { hp: 74, atk: 10, def: 2, spd: 2 } },
    healer: { hp: 960, atk: 70, def: 28, spd: 102, growth: { hp: 82, atk: 6, def: 3, spd: 1 } },
};
/** 资质对基础属性的倍率（1 档最低，5 档最高）。 */
const TIER_BASE_MUL = { 1: 0.62, 2: 0.74, 3: 0.86, 4: 0.94, 5: 1 };
/** 资质对成长系数的倍率。 */
const TIER_GROWTH_MUL = { 1: 0.45, 2: 0.6, 3: 0.75, 4: 0.88, 5: 1 };
/** 同一档内的个体差异，避免同档同职业数值完全一致。 */
const VARIANTS = [-0.04, -0.02, 0, 0.02, 0.04];
/** 招募费用（银两）。绝世/封神另加精髓。 */
const RECRUIT_SILVER = { 1: 120, 2: 180, 3: 240, 4: 540, 5: 760 };
const RECRUIT_ESSENCE = { 1: 0, 2: 0, 3: 0, 4: 12, 5: 24 };

/**
 * 前期池的酒馆开放等级。
 *
 * <p>总表按资质定最低酒馆（三流 1、二流 2、一流 3…），
 * 但初期升级酒馆只给 2 个招募位，玩家按池子顺序先招到的全是三流，
 * 打不过首图的第二个精英，导致「招人→升级→推进」的正反馈断掉。
 *
 * <p>这里只把每档里最靠前的若干个「招牌武将」提前到低一级酒馆，
 * 让玩家在 1 级池就能看到二流候选、2 级池能看到一流候选；
 * 五档总人数、专属技数量与初始四人不改变。
 */
const EARLY_UNLOCK = [
    ['h10093', 1], // 韩当：二流弓手，1 级池的前期远程补强
    ['h10091', 2], // 关平：一流长枪，2 级池的前期爆发补强
    ['h10092', 2], // 马岱：一流长枪，2 级池的第二个补强
];
/** 专属技的能量与冷却。 */
const SKILL_ENERGY = { 3: 240, 4: 380, 5: 480 };
const SKILL_COOLDOWN = { 3: 300, 4: 360, 5: 420 };

/** 每个职业一个基础普攻（新武将共用；老武将保留自己原有的普攻行）。 */
const CLASS_BASIC_SKILL = {
    guard: { id: 'skill-basic-guard', name: '固守反击', target: 'frontEnemy', power: 900 },
    warrior: { id: 'skill-basic-warrior', name: '长驱突刺', target: 'currentTarget', power: 1000 },
    archer: { id: 'skill-basic-archer', name: '穿云一箭', target: 'frontEnemy', power: 950 },
    strategist: { id: 'skill-basic-strategist', name: '策算一击', target: 'currentTarget', power: 920 },
    ranger: { id: 'skill-basic-ranger', name: '疾驰连斩', target: 'lowestHpEnemy', power: 880 },
    healer: { id: 'skill-basic-healer', name: '符水拂拭', target: 'frontEnemy', power: 700 },
};

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
}

/** 从老配置里找姓名对应的武将 id（新武将直接用总表主键）。 */
function idFromName(name, oldByName) {
    const old = oldByName.get(name);
    return old ? old.id : undefined;
}

function writeJson(file, value) {
    const text = `${JSON.stringify(value, null, 2)}\n`;
    if (DRY) {
        console.log(`[dry] ${path.relative(ROOT, file)} → ${text.length} 字节`);
        return;
    }
    fs.writeFileSync(file, text);
    console.log(`写入 ${path.relative(ROOT, file)}（${value.length} 行）`);
}

/** 解析总表第 2 章：180 名武将。 */
function parseHeroTable() {
    const lines = fs.readFileSync(TABLE, 'utf8').split(/\r?\n/);
    const rows = [];
    let camp = null;
    for (const line of lines) {
        const head = line.match(/^### 2\.\d (蜀|魏|吴|群|晋)：36 名/);
        if (head) {
            camp = head[1];
            continue;
        }
        const m = line.match(/^\|\s*(H\d{3})\s*\|\s*([^|]+?)\s*\|\s*(三流|二流|一流|绝世|封神)\s*\|\s*([^|]+?)\s*\|\s*(初始|\d+)\s*\|\s*([^|]*?)\s*\|/);
        if (!m || !camp) {
            continue;
        }
        const skillCell = m[6].trim();
        const skillMatch = skillCell.match(/^\*\*(.+?)\*\*：(.+)$/);
        rows.push({
            key: m[1],
            name: m[2].trim(),
            tier: TIER_OF[m[3].trim()],
            classId: CLASS_OF[m[4].trim()],
            camp,
            tavern: m[5].trim() === '初始' ? 'initial' : Number(m[5].trim()),
            skillName: skillMatch ? skillMatch[1] : null,
            skillDesc: skillMatch ? skillMatch[2].trim() : null,
        });
    }
    return rows;
}

/**
 * 从专属技描述推导战斗效果。
 *
 * <p>描述是设计口径，落到引擎时只映射到引擎真正支持的效果类型
 * （战斗契约里的 14 种），不为了「词都写上」而发明不存在的效果。
 */
function deriveEffects(desc, classId, tier) {
    const effects = [];
    const has = (...words) => words.some((w) => desc.indexOf(w) >= 0);
    const power = 900 + tier * 120;
    // 全部取整：契约里的 power 必须是整数，浮点乘法会带出 693.0000000000001 这种值。
    const scale = (v) => Math.round(v);

    // 伤害形态：群体 > 多段 > 单体。
    if (has('全体', '所有敌人', '范围')) {
        effects.push({ type: 'aoeDamage', power: scale(power * 0.7), target: 'allEnemies' });
    } else if (has('连续攻击', '连续突击', '多段', '连击', '三段')) {
        effects.push({ type: 'multiHit', power: scale(power * 0.55), hits: 3, target: 'currentTarget' });
    } else if (has('溅射', '横扫', '连锁攻击四个目标')) {
        effects.push({ type: 'damage', power: scale(power * 0.8), target: 'currentTarget' });
        effects.push({ type: 'aoeDamage', power: scale(power * 0.35), target: 'allEnemies' });
    } else {
        effects.push({ type: 'damage', power, target: 'currentTarget' });
    }

    if (has('打断', '可打断')) {
        effects.push({ type: 'interruptCharge', target: 'currentTarget' });
    }
    if (has('护盾')) {
        const all = has('全队', '所有队友');
        effects.push({ type: 'shield', power: all ? 160 : 220, durationTicks: 180, target: all ? 'allAllies' : 'self' });
    }
    if (has('治疗')) {
        const all = has('全队');
        const lowest = has('最低生命');
        effects.push({
            type: 'heal',
            power: all ? 420 : 520,
            target: all ? 'allAllies' : lowest ? 'lowestHpAlly' : 'self',
        });
    }
    if (has('持续治疗', '恢复', '续航')) {
        effects.push({ type: 'hot', power: 120, durationTicks: 180, target: 'allAllies' });
    }
    if (has('嘲讽')) {
        effects.push({ type: 'taunt', durationTicks: 150, target: 'currentTarget' });
    }
    if (has('减防', '削弱其防御', '降低防御')) {
        effects.push({ type: 'defDown', value: 120, durationTicks: 180, target: 'currentTarget' });
    }
    if (has('中毒', '灼烧')) {
        effects.push({ type: 'dot', power: 260, durationTicks: 180, target: 'currentTarget' });
    }
    if (has('净化', '驱散')) {
        effects.push({ type: 'dispel', target: 'allAllies' });
    }
    if (has('标记')) {
        effects.push({ type: 'mark', durationTicks: 180, target: 'currentTarget' });
    }
    if (has('提高全队攻击', '提高攻击', '强化自身攻击', '提高自身攻击')) {
        const all = has('全队');
        effects.push({ type: 'buff', stat: 'atk', value: all ? 180 : 260, durationTicks: 180, target: all ? 'allAllies' : 'self' });
    }
    if (has('提高自身防御', '提高防御', '强化自身防御')) {
        effects.push({ type: 'buff', stat: 'def', value: 160, durationTicks: 180, target: 'self' });
    }
    if (has('提高攻速', '提高自身攻速', '提高速度')) {
        effects.push({ type: 'buff', stat: 'spd', value: 150, durationTicks: 180, target: 'self' });
    }
    if (has('闪避')) {
        effects.push({ type: 'buff', stat: 'dodge', value: 150, durationTicks: 180, target: 'self' });
    }
    if (has('击杀后', '参与击杀', '收割')) {
        effects.push({ type: 'energyRefund', value: 200, onKillOnly: true, target: 'self' });
    }
    if (has('吸血', '生命偷取')) {
        effects.push({ type: 'lifesteal', value: 300, target: 'currentTarget' });
    }
    // 保底：任何专属技都至少有一处效果。
    if (effects.length === 0) {
        effects.push({ type: 'damage', power, target: 'currentTarget' });
    }
    return effects;
}

/** 专属技的目标规则（决定玩家点谁）。 */
function deriveTarget(desc, effects) {
    if (effects.some((e) => e.target === 'allEnemies')) return 'allEnemies';
    if (effects.some((e) => e.target === 'allAllies')) return 'allAllies';
    if (desc.indexOf('自身') >= 0 && desc.indexOf('敌方') < 0) return 'self';
    if (desc.indexOf('后排') >= 0) return 'backEnemy';
    return 'currentTarget';
}

function main() {
    const rows = parseHeroTable();
    if (rows.length !== 180) {
        throw new Error(`总表解析出 ${rows.length} 行，应为 180`);
    }
    const oldHeroes = readJson(path.join(CONFIG_DIR, 'hero.json'));
    const oldSkills = readJson(path.join(CONFIG_DIR, 'skill.json'));
    const oldByName = new Map(oldHeroes.map((h) => [h.name, h]));

    // 老武将的专属技归属统计：只有自己独占的专属技才沿用，
    // 被多人共用的（早期配置里关平/马岱/韩当借用了别人的技能行）
    // 要按总表重新生成一份属于本人的。
    const manualUse = new Map();
    for (const h of oldHeroes) {
        if (!h.manualSkillId) continue;
        manualUse.set(h.manualSkillId, (manualUse.get(h.manualSkillId) || 0) + 1);
    }

    // 美术资源只有 62 份：先给初始四人，再按资质从高到低分配，其余用占位。
    const manifest = readJson(path.join(ROOT, 'doc', 'assets', 'asset-manifest.json'));
    const freeArt = Object.keys(manifest.roles).filter((id) => !oldHeroes.some((h) => h.artId === id));

    const priority = rows.slice().sort((a, b) => {
        const ai = a.tavern === 'initial' ? 0 : 1;
        const bi = b.tavern === 'initial' ? 0 : 1;
        if (ai !== bi) return ai - bi;
        return b.tier - a.tier;
    });
    const artOf = new Map();
    let artCursor = 0;
    for (const row of priority) {
        const old = oldByName.get(row.name);
        if (old) {
            artOf.set(row.name, old.artId);
            continue;
        }
        if (artCursor < freeArt.length) {
            artOf.set(row.name, freeArt[artCursor]);
            artCursor += 1;
        } else {
            artOf.set(row.name, '');
        }
    }

    // 幂等：生成器自己产出的行（专属技与职业普攻）先清掉再重生成，
    // 否则第二次运行会沿用上一轮的旧行，改了推导逻辑也不生效。
    const skills = oldSkills.filter((s) => !s.id.startsWith('skill-sig-') && !s.id.startsWith('skill-basic-'));
    const skillIds = new Set(skills.map((s) => s.id));
    const heroes = [];

        rows.forEach((row, index) => {
        const old = oldByName.get(row.name);
        // id：老武将保留旧 id（存档与美术都指着它），新武将用总表主键。
        const id = old ? old.id : row.key;
        if (!old?.jobId || !old.weaponForm) throw new Error(row.name + ' 缺少兵器职业或外形');
        const profile = CLASS_PROFILE[row.classId];
        const mul = TIER_BASE_MUL[row.tier];
        const growthMul = TIER_GROWTH_MUL[row.tier];
        const variant = VARIANTS[index % VARIANTS.length];
        const round = (v) => Math.round(v);
        const base = old ? old.base : {
            hp: round(profile.hp * mul * (1 + variant)),
            atk: round(profile.atk * mul * (1 + variant)),
            def: round(profile.def * mul * (1 + variant)),
            spd: round(profile.spd * mul * (1 + variant)),
        };
        const growth = old ? old.growth : {
            hp: round(profile.growth.hp * growthMul),
            atk: round(profile.growth.atk * growthMul),
            def: round(profile.growth.def * growthMul),
            spd: round(profile.growth.spd * growthMul),
        };

        // 基础普攻：老武将沿用自己的，新武将用职业共用普攻。
        const basicSkillId = old ? old.basicSkillId : CLASS_BASIC_SKILL[row.classId].id;
        if (!skillIds.has(basicSkillId)) {
            const basic = CLASS_BASIC_SKILL[row.classId];
            skills.push({
                id: basic.id,
                name: basic.name,
                manual: false,
                energyCost: 0,
                cooldownTicks: 0,
                auto: 'basicAttack',
                target: basic.target,
                intervalTicks: 30,
                effects: [{ type: 'damage', power: basic.power }],
            });
            skillIds.add(basic.id);
        }

        // 专属技：三流/二流必须为 null（总表 §6.1）。
        // 老武将如果已经有一份只属于本人的专属技，就沿用它——
        // 数值门禁（张角蓄力→关羽打断、各节点胜率）都是在这批技能上量出来的，
        // 换掉它们等于把已经调好的战斗重新打散。
        const ownManual = old && old.manualSkillId
            && old.manualSkillId.indexOf('skill-sig-') !== 0
            && (manualUse.get(old.manualSkillId) || 0) === 1
            ? old.manualSkillId
            : null;
        let manualSkillId = ownManual;
        if (!manualSkillId && row.tier >= 3 && row.skillName) {
            const skillId = `skill-sig-${id}`;
            const effects = deriveEffects(row.skillDesc || '', row.classId, row.tier);
            manualSkillId = skillId;
            if (!skillIds.has(skillId)) {
                skills.push({
                    id: skillId,
                    name: row.skillName,
                    manual: true,
                    energyCost: SKILL_ENERGY[row.tier],
                    cooldownTicks: SKILL_COOLDOWN[row.tier],
                    target: deriveTarget(row.skillDesc || '', effects),
                    effects,
                });
                skillIds.add(skillId);
            }
        }

        // 初始四人：总表 §1.4 明确为周仓/廖化/王平/吴普，均无专属技。
        const isInitial = INITIAL_HEROES.indexOf(row.name) >= 0;
        const earlyLevel = EARLY_UNLOCK.find(([id]) => id === idFromName(row.name, oldByName));
        const requiredTavernLevel = isInitial ? 1
            : earlyLevel ? earlyLevel[1]
                : row.tavern;

        // 新武将的稳定 artId 用总表主键数字（H004 → 4），
        // 与 gen-m8-art 的暂存文件名和安装器的 role/{artId}/icon.png 对齐。
        const artId = old && old.artId ? old.artId : String(Number(row.key.slice(1)));
        heroes.push({
            id,
            name: row.name,
            artId: artId || artOf.get(row.name) || '',
            camp: row.camp,
            classId: row.classId,
            jobId: old.jobId, weaponForm: old.weaponForm, basicName: old.basicName, weaponTitle: old.weaponTitle,
            acquire: isInitial ? 'initial' : 'tavern',
            requiredTavernLevel,
            recruitCost: {
                silver: RECRUIT_SILVER[row.tier],
            },
            base,
            growth,
            basicSkillId,
            manualSkillId,
            aptitudeTier: row.tier,
            essenceCost: RECRUIT_ESSENCE[row.tier],
        });
    });

    validate(heroes, skills);
    writeJson(path.join(CONFIG_DIR, 'hero.json'), heroes);
    writeJson(path.join(CONFIG_DIR, 'skill.json'), skills);

    // 初始四人顺序按总表 §1.4：周仓(护卫)、廖化(长枪)、王平(弓手)、吴普(方士)。
    // 槽位 0～2 为前排、3～5 为后排，所以前两人承伤/输出，后两人远程/治疗。
    const balance = readJson(path.join(CONFIG_DIR, 'balance.json'));
    const initialIds = INITIAL_HEROES.map((name) => heroes.find((h) => h.name === name)?.id).filter(Boolean);
    if (initialIds.length !== 5) {
        throw new Error(`初始阵容应为 5 名（四名三流 + 一名封神关羽），实际 ${initialIds.length}`);
    }
    balance[0].initialHeroIds = initialIds;
    writeJson(path.join(CONFIG_DIR, 'balance.json'), balance);
}

/** 总表 §6.2 的自动校验：任何一条不满足都直接失败，不写文件。 */
function validate(heroes, skills) {
    const problems = [];
    if (heroes.length !== 180) problems.push(`武将总数 ${heroes.length} ≠ 180`);
    const byCamp = {};
    for (const h of heroes) byCamp[h.camp] = (byCamp[h.camp] || 0) + 1;
    for (const [camp, n] of Object.entries(byCamp)) {
        if (n !== EXPECTED_CAMP_COUNT) problems.push(`${camp} 阵营 ${n} 人 ≠ ${EXPECTED_CAMP_COUNT}`);
    }
    if (Object.keys(byCamp).length !== 5) problems.push(`阵营数 ${Object.keys(byCamp).length} ≠ 5`);
    const byCampClass = {};
    for (const h of heroes) {
        const key = `${h.camp}/${h.classId}`;
        byCampClass[key] = (byCampClass[key] || 0) + 1;
    }
    for (const [key, n] of Object.entries(byCampClass)) {
        if (n !== EXPECTED_PER_CAMP_CLASS) problems.push(`${key} ${n} 人 ≠ ${EXPECTED_PER_CAMP_CLASS}`);
    }
    const byTier = {};
    for (const h of heroes) byTier[h.aptitudeTier] = (byTier[h.aptitudeTier] || 0) + 1;
    for (const [tier, n] of Object.entries(EXPECTED_TIER_COUNT)) {
        if ((byTier[tier] || 0) !== n) problems.push(`${tier} 档 ${byTier[tier] || 0} 人 ≠ ${n}`);
    }
    const ids = heroes.map((h) => h.id);
    if (new Set(ids).size !== ids.length) problems.push('heroId 有重复');
    const names = heroes.map((h) => h.name);
    if (new Set(names).size !== names.length) problems.push('武将姓名有重复');
    const withSkill = heroes.filter((h) => h.manualSkillId);
    if (withSkill.length !== EXPECTED_WITH_SKILL) problems.push(`有专属技的 ${withSkill.length} 人 ≠ ${EXPECTED_WITH_SKILL}`);
    const without = heroes.filter((h) => !h.manualSkillId);
    if (without.length !== EXPECTED_WITHOUT_SKILL) problems.push(`无专属技的 ${without.length} 人 ≠ ${EXPECTED_WITHOUT_SKILL}`);
    for (const h of without) {
        if (h.aptitudeTier >= 3) problems.push(`${h.name} 是一流及以上却没有专属技`);
    }
    for (const h of withSkill) {
        if (h.aptitudeTier < 3) problems.push(`${h.name} 低于一流却有专属技`);
        if (!skills.some((s) => s.id === h.manualSkillId)) problems.push(`${h.name} 的专属技 ${h.manualSkillId} 不存在`);
    }
    const initial = heroes.filter((h) => h.acquire === 'initial');
    if (initial.length !== 5) problems.push(`初始 ${initial.length} 人 ≠ 5`);
    const highInitial = initial.filter((h) => h.aptitudeTier >= 4);
    if (highInitial.length !== 1) problems.push(`高档初始武将 ${highInitial.length} 人 ≠ 1`);
    const skillIds = skills.map((s) => s.id);
    if (new Set(skillIds).size !== skillIds.length) problems.push('技能 id 有重复');
    const sigNames = skills.filter((s) => s.id.startsWith('skill-sig-')).map((s) => s.name);
    if (new Set(sigNames).size !== sigNames.length) problems.push('专属技名称有重复');
    if (problems.length > 0) {
        throw new Error(`武将总表校验失败：\n  - ${problems.join('\n  - ')}`);
    }
    console.log(`武将总表校验通过：180 人 / 五档 ${JSON.stringify(byTier)} / 专属技 ${withSkill.length} 个 / 初始 ${initial.map((h) => h.name).join('、')}`);
}

main();
