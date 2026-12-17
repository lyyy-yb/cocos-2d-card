import type { BattleEffectSpec, BattleInit, BattleSkillRule, BattleSkillSpec, BattleTactics, BattleUnitSpec } from '../contract/battle';
import type { DomainConfig } from './config';
import type { GameState, HeroState } from './types';
import { buildGrid } from './grid';
import { armorCounts, heroStats } from './state';
import { guardScale, towerCellAt, towerSeed, validTowerFight } from './tower';
import { clone, hash32 } from './utils';
import { LIANHUAN_FLAG } from './personalStories';

/**
 * 把技能表的一行整份深拷贝成引擎技能。必须整份带过去：auto / target / intervalTicks /
 * autoEnergyThreshold / priority / phase / phaseTable / charge 任何一项丢了，
 * 职业线的自动行为和 Boss 的蓄力、阶段都会在开战时静默失效。
 * 深拷贝是因为引擎不该拿到配置表里的对象引用。
 */
function skill(config: DomainConfig, id: string): BattleSkillSpec {
    const row = config.skills.find((s) => s.id === id);
    if (!row) {
        // 表间引用由数据校验器保证。走到这里说明有人绕过了校验直接把表塞进来：
        // 立刻暴露，而不是发一个没有效果的技能让战斗悄悄变样。
        throw new Error(`技能表缺少 ${id}`);
    }
    return clone<BattleSkillSpec>(row);
}

/**
 * 可选的专属技。
 *
 * <p>三流/二流没有专属技（武将总表 §6.1：这里必须是 null，不是空壳技能），
 * 所以装配时要能跳过，而不是硬取一张表里不存在的行。
 */
function optionalSkill(config: DomainConfig, id: string | null | undefined): BattleSkillSpec | null {
    if (!id) {
        return null;
    }
    return skill(config, id);
}

/**
 * 把领域层落的战术配置转成战斗契约的 BattleTactics。
 *
 * 领域层按「技能 id → 规则」存（玩家在面板上逐技能点），契约里目标偏好是单位级的一个字段，
 * 所以偏好从普攻技能那条规则里取——面板上目标偏好的入口就在普攻那一行。
 * 没有任何有效规则时返回 undefined，让引擎走缺省的旧选择逻辑。
 *
 * 优先级（F-04 / F-05）：当前编队方案里这名武将的战术 > 武将默认战术。
 * 三套方案各自保存战术，切换方案后必须立刻用新方案的规则装配，
 * 否则玩家在编队页配的战术在战斗中不生效（面板写的就是 squad.tactics）。
 */
function tacticsOf(state: GameState, hero: HeroState, basicSkillId: string): BattleTactics | undefined {
    const squad = state.squads.find((q) => q.id === state.activeSquadId);
    // 方案里「配过这名武将」就用方案的（哪怕配成空 = 清除战术，回落普攻）；
    // 方案里没配过才用武将默认战术。
    const squadTactics = squad?.tactics;
    const hasSquadRule = !!squadTactics && Object.prototype.hasOwnProperty.call(squadTactics, hero.uid);
    const rules = hasSquadRule ? squadTactics![hero.uid] : hero.tactics;
    if (!rules) return undefined;
    const skills: Record<string, BattleSkillRule> = {};
    let count = 0;
    for (const skillId of Object.keys(rules)) {
        const tactic = rules[skillId];
        if (!tactic) continue;
        const rule: BattleSkillRule = {};
        if (tactic.mode !== undefined) rule.mode = tactic.mode;
        if (tactic.healThresholdPermille !== undefined) rule.healThresholdPermille = tactic.healThresholdPermille;
        if (tactic.healOnly !== undefined) rule.healOnly = tactic.healOnly;
        skills[skillId] = rule;
        count += 1;
    }
    if (count === 0) return undefined;
    const out: BattleTactics = { skills };
    const preference = rules[basicSkillId]?.target;
    if (preference !== undefined) out.attackPreference = preference;
    return out;
}

/**
 * 职业分支技能：30/90 级是手动主动技（进技能列表，可排队、可在战术面板写「始终释放」）；
 * 60 级是分支被动，效果并入普攻——它描述的是「攻击时」发生的事，不该占一次行动。
 */
function professionSkills(
    config: DomainConfig,
    hero: HeroState,
): { active: BattleSkillSpec[]; passive: BattleEffectSpec[] } {
    const active: BattleSkillSpec[] = [];
    const passive: BattleEffectSpec[] = [];
    const rank = hero.professionRank ?? 0;
    if (!hero.branchId || rank === 0) return { active, passive };
    const branch = config.professions.find((p) => p.id === hero.branchId);
    if (!branch) return { active, passive };
    for (const stage of branch.stages) {
        if (stage.rank > rank) continue;
        const row = config.skills.find((s) => s.id === stage.skillId);
        if (!row) continue;
        if (row.passive) {
            passive.push(...row.effects);
            continue;
        }
        const spec = clone<BattleSkillSpec>(row);
        delete (spec as unknown as { passive?: boolean }).passive;
        active.push(spec);
    }
    return { active, passive };
}

/**
 * 教学战专属的蓄力威力：张角的「太平道·呼风」在首关教学战里额外加 130 点固定伤害，
 * 于是「不打断就过不了这张图」——打断是这个 Boss 唯一要教的东西。
 *
 * <p>为什么只在这里加、而不写进 skill.json：蓄力技是张角的全档通用配置，写进配置表会连累
 * 正常数值的张角（22000/80）。实测全局 flat 130 会把「改动阵容」档从 20/20 打到 0/20，
 * 成长线被堵死。口径与实测见 docs/2026-12-07-F04-首关打断口径定案-plan.md。
 *
 * <p>130 是实测挑出来的：门槛要盖住推荐等级（首发五人在 Lv1/Lv2 不打断都 0/20 胜），
 * 又不能把「队伍里有打断源但其他配置更弱」的情况打死——见下面 withTeachingCharge 的使用条件。
 */
const TEACHING_CHARGE_FLAT = 130;

/**
 * 妖雾（契约 sgcity-grid.md §15）：未点燃烽火时张角蓄力罩一层护盾，
 * 点燃一座减半、两座全亮散去。挂在蓄力技上而不是新增行动，
 * 打断窗口不变；用 flat 固定值而非最大生命千分比，避免整体抬走教学难度。
 */
const FOG_FLAT = 300;
function withFog(skills: BattleSkillSpec[], flat: number): BattleSkillSpec[] {
    if (flat <= 0) return skills;
    return skills.map((spec) => spec.charge && !spec.effects.some((e) => e.type === 'shield') ? {
        ...spec,
        effects: [
            ...spec.effects,
            { type: 'shield' as const, power: 0, flat, durationTicks: 300, target: 'self' as const },
        ],
    } : spec);
}

/** 给蓄力技加教学战的固定伤害。非蓄力技原样返回；不改原对象。 */
function withTeachingCharge(skills: BattleSkillSpec[]): BattleSkillSpec[] {
    return skills.map((spec) => {
        if (!spec.charge) return spec;
        return {
            ...spec,
            effects: spec.effects.map((effect) => effect.type === 'aoeDamage'
                ? { ...effect, flat: (effect.flat ?? 0) + TEACHING_CHARGE_FLAT }
                : effect),
        };
    });
}

/**
 * 赤壁样板（契约 doc/contracts/sgcity-grid.md §6.5）：把探索里的战前准备映射成 Boss 战配置。
 *
 * <p>只换敌人数量与技能 id，不改 BattleInit 形状、不改战斗引擎、不改武将属性：
 * 未清的火船以「火油舟师」留在敌方阵容，清一艘少一艘；东风把焚舟换成弱化版，
 * 两艘全清则撤掉焚舟并弱化预警。所有伤害数值写在 skill.json，这里只按 id 替换。
 */
function chibiPreparation(
    mapId: string,
    nodeKind: string,
    flags: readonly string[] | undefined,
    enemyIds: string[],
): { enemyIds: string[]; skillIds: Record<string, string[]> } | null {
    if (mapId !== 'map-03' || nodeKind !== 'boss') return null;
    const taken = new Set(flags || []);
    const cleared = (['fire-ship-1', 'fire-ship-2'] as const).filter((id) => taken.has(id)).length;
    const shipsLeft = Math.max(0, 2 - cleared);
    const others = enemyIds.filter((id) => id !== 'e0303');
    const lead = others.slice(0, 1);
    const rest = others.slice(1);
    const nextEnemyIds = [...lead, ...Array.from({ length: shipsLeft }, () => 'e0303'), ...rest];
    const skillIds: Record<string, string[]> = {};
    const bossSkills = ['skill-e0390-phase', 'skill-e0390-fire'];
    if (shipsLeft === 0) {
        skillIds.e0390 = ['skill-e0390-phase-cleared'];
    } else if (taken.has('wind-east')) {
        skillIds.e0390 = ['skill-e0390-phase', 'skill-e0390-fire-east'];
    } else {
        skillIds.e0390 = bossSkills;
    }
    return { enemyIds: nextEnemyIds, skillIds };
}

const BOSS_PREPARATION: Record<string, { prefix: string; stat: 'atk' | 'def' | 'spd'; reduction: number }> = {
    'map-04': { prefix: 'luoyang-canal-', stat: 'atk', reduction: 12 },
    'map-05': { prefix: 'guandu-camp-', stat: 'def', reduction: 9 },
    'map-06': { prefix: 'jingzhou-rune-', stat: 'spd', reduction: 6 },
    'map-07': { prefix: 'nanzhong-spring-', stat: 'atk', reduction: 20 },
};

export function guanduCamps(flags: readonly string[] = []) {
    const count = Number(flags.includes('guandu-camp-west')) + Number(flags.includes('guandu-camp-east'));
    return {count, defLoss: count * BOSS_PREPARATION['map-05'].reduction, shieldRemoved: count === 2};
}

export function springCount(flags: readonly string[] = []): number {
    return Number(flags.includes('nanzhong-spring-west')) + Number(flags.includes('nanzhong-spring-east'));
}

/** 只重建双首领受药泉影响的数值，从配置原值起算，重复对照不叠乘。 */
export function southPairUnit(config: DomainConfig, unit: BattleUnitSpec, wells: number): BattleUnitSpec {
    const base = config.enemies.find(e => e.id === unit.uid.split(':')[0])!.stats;
    const stats = {...unit.stats, hp: Math.max(1, Math.floor(base.hp / 2)),
        atk: Math.max(1, Math.floor(base.atk * 70 / 100) - wells * BOSS_PREPARATION['map-07'].reduction)};
    const skills = unit.skills.map(s => {
        const original = skill(config, s.id);
        return {...s, effects:original.effects.map(f => f.type === 'dot'
            ? {...f, power:Math.floor(f.power * (100 - wells * 30) / 100)} : f)};
    });
    return {...unit, stats, skills};
}

const roles: Record<string, BattleUnitSpec['roleAction']> = {
    H001: 'cover', H008: 'pursue', H014: 'suppress', H140: 'aid',
    H004: 'guard', h10093: 'finish', H035: 'recover',
};

export function canHealTeam(state: GameState, config: DomainConfig, hero: HeroState): boolean {
    const role = roles[hero.heroId];
    if (role === 'aid' || role === 'recover') return true;
    const row = config.heroes.find(h => h.id === hero.heroId);
    if (!row) return false;
    const prof = professionSkills(config, hero);
    const skills = [skill(config, row.basicSkillId), optionalSkill(config, row.manualSkillId),
        ...prof.active, ...uniqueFixedSkills(state, config, hero)];
    return skills.some(s => s?.effects.some(f => (f.type === 'heal' || f.type === 'hot')
        && ['lowestHpAlly', 'allAllies'].includes(f.target ?? s.target ?? '')));
}

function traits(state: GameState, config: DomainConfig, hero: HeroState): Partial<BattleUnitSpec> {
    const counts = armorCounts(state, config, hero);
    const blueSet = counts['SET-POZHEN'] === 4 ? 'break' : counts['SET-JIANSHOU'] === 4 ? 'fortify'
        : counts['SET-JIFENG'] === 4 ? 'swift' : undefined;
    return {roleAction: roles[hero.heroId], blueSet, setPieces: counts, whiteSets: {
        mercy: counts['SET-RENXIN'] >= 2, cleanse: counts['SET-RENXIN'] === 4,
        shield: counts['SET-YIYONG'] === 4, follow: counts['SET-YOULIE'] === 4,
    }};
}

/** 仅实穿奇物提供固定技能，卸下时随下一次装配移除。 */
function uniqueFixedSkills(state: GameState, config: DomainConfig, hero: HeroState): BattleSkillSpec[] {
    const out: BattleSkillSpec[] = [];
    for (const itemUid of Object.values(hero.equipment)) {
        if (!itemUid) continue;
        const item = state.items[itemUid];
        if (!item) continue;
        const row = config.equipment.find((e) => e.id === item.blueprintId);
        if (!row?.fixedSkillId) continue;
        out.push(skill(config, row.fixedSkillId));
    }
    return out;
}

export function buildNodeBattle(state: GameState, config: DomainConfig): BattleInit | null {
    if (state.tower.pendingSettlementKey) {
        return buildTowerBattle(state, config);
    }
    const expedition = state.expedition;
    if (!expedition || !expedition.pendingNodeId || !expedition.pendingSettlementKey) return null;
    const map = config.maps.find((m) => m.id === expedition.mapId);
    const node = map?.nodes.find((n) => n.id === expedition.pendingNodeId);
    if (!map || !node || ['battle', 'elite', 'boss'].indexOf(node.kind) < 0) return null;
    // 网格战斗：敌人组来自格子本身（每格各有各的遭遇配置），节点只决定这是不是 Boss 战。
    const gridCell = expedition.pendingGridCell && map.grid
        ? buildGrid(map, expedition.seed).get(expedition.pendingGridCell)
        : undefined;
    const baseEnemyIds = (gridCell && gridCell.enemyIds && gridCell.enemyIds.length > 0)
        ? gridCell.enemyIds
        : node.enemyIds;
    const chibi = expedition.mode === 'grid'
        ? chibiPreparation(map.id, node.kind, expedition.flags, baseEnemyIds)
        : null;
    const enemyIds = chibi ? chibi.enemyIds : baseEnemyIds;
    if (enemyIds.length === 0) return null;
    // 教学战 = map-01 的 boss 格、而且还没首通。不再要求「队伍正好是首发五人」：
    // 队伍一改（招募第六个人、换掉某个人），张角就回到配置里的 22000/80 —— 那是给成型队伍调的数值，
    // 开局水平的队伍打不动，第一关就变成死墙（实测弱队 0/20，而教学数值下 20/20）。
    // 根因、实测与取舍见 docs/2026-12-07-首图boss教学范围与死墙修复-plan.md。
    const teachingBoss = expedition.mode === 'grid' && map.id === 'map-01'
        && node.kind === 'boss' && !state.maps[map.id]?.firstCleared;
    const allies: BattleUnitSpec[] = [];
    for (let slot = 0; slot < state.formation.length; slot += 1) {
        const uid = state.formation[slot];
        if (!uid) continue;
        const hero = state.heroes[uid];
        // sg4c-3（Q1）：重伤武将不出战。出征校验允许「带健康成员」出征（伤员留在编队占位，
        // 玩家用替补换人），但战斗装配必须把伤员摘掉——否则两层重伤的武将照样满血参战
        // （2026-12-16 复核 Q1：injured=2 的关羽进张角战还放了三轮手动技）。
        // 打断能力（squadCanInterrupt）、教学蓄力加成等都按 allies 实际参战者推导，
        // 在这里摘掉后自然跟着正确。
        if (!hero || (hero.injured || 0) > 0) continue;
        const row = config.heroes.find((h) => h.id === hero.heroId);
        if (!row) continue;
        const tactics = tacticsOf(state, hero, row.basicSkillId);
        const manual = optionalSkill(config, row.manualSkillId);
        const startEnergy = teachingBoss && row.id === 'h10001'
            ? Math.max(row.startEnergy ?? 0, manual?.energyCost ?? 0)
            : row.startEnergy;
        allies.push({
            ...traits(state, config, hero),
            uid,
            side: 'ally',
            slot,
            name: row.name,
            art: row.artId,
            stats: heroStats(state, config, hero),
            // 职业技能：普攻带上 60 级分支被动，技能列表带上 30/90 级分支主动技。
            // 奇物固定效果：穿戴中的奇物带一款专属技能（产品基线 §4.7 E）。
            // 团队类效果用 allAllies 目标，所以必须作为独立技能挂进技能表，
            // 不能拼在单体普攻的效果里。
            ...(() => {
                const prof = professionSkills(config, hero);
                const basic = skill(config, row.basicSkillId);
                if (prof.passive.length > 0) basic.effects = basic.effects.concat(prof.passive);
                const fixed = uniqueFixedSkills(state, config, hero);
                return { skills: [basic, ...(manual ? [manual] : []), ...prof.active, ...fixed] };
            })(),
            // 单位级能量参数（sg2a-3）：表里配了才传，缺省时引擎行为不变
            ...(startEnergy !== undefined ? { startEnergy } : {}),
            ...(row.energyGainPermille !== undefined ? { energyGainPermille: row.energyGainPermille } : {}),
            // sg4c-8：战前战术面板的配置。没配过就不传，引擎走缺省行为
            ...(tactics !== undefined ? { tactics } : {}),
            // CA-01：战前编队方案的自动/手动默认值；未配置时保持缺省行为。
            ...(() => {
                const squad = state.squads.find((q) => q.id === state.activeSquadId);
                const auto = squad ? squad.autoMode[uid] : undefined;
                return auto === undefined ? {} : { autoModeDefault: auto };
            })(),
        });
    }
    // 致命蓄力只加给「队伍里有打断源」的队伍：教学压力只加在玩家有对策的地方。
    // 没有打断源的队伍（比如把关羽换掉的最弱队）不吃这一击，否则它们会被惩罚成死墙——
    // 实测最弱队 Lv1 在 flat 80 以上就 0/20 了。口径见 docs/2026-12-07-首图boss教学范围与死墙修复-plan.md。
    const squadCanInterrupt = allies.some((ally) => ally.skills.some(
        (spec) => spec.effects.some((effect) => effect.type === 'interruptCharge')));
    const preparation = expedition.mode === 'grid' && node.kind === 'boss' ? BOSS_PREPARATION[map.id] : undefined;
    const flags = expedition.flags || [];
    // 貂蝉《闭月离间》：连环计离间董卓军心，带 flag 的 Boss 战只移除其焚城令蓄力群伤技。
    const lianhuaIntel = expedition.mode === 'grid' && node.kind === 'boss' && map.id === 'map-04'
        && flags.indexOf(LIANHUAN_FLAG) >= 0;
    const southPair = preparation && map.id === 'map-07' && enemyIds.includes('e0790') && enemyIds.includes('e0791');
    const camps = preparation && map.id === 'map-05' ? guanduCamps(flags) : undefined;
    const preparedCount = camps ? camps.count : map.id === 'map-07' ? springCount(flags) : preparation
        ? flags.filter((flag) => flag.startsWith(preparation.prefix)).length : 0;
    const starCount = expedition.mode === 'grid' && node.kind === 'boss' && map.id === 'map-08'
        ? flags.filter((flag) => flag.startsWith('wuzhang-star-')).length : 0;
    const beaconCount = expedition.mode === 'grid' && node.kind === 'boss' && map.id === 'map-01'
        ? flags.filter((flag) => flag.startsWith('zhuojun-beacon-')).length : 0;
    // 洛阳水渠（契约 grid §18）：每通一条渠，火势阶段阈值下移，变阵与终段更晚到来
    const canalCount = expedition.mode === 'grid' && node.kind === 'boss' && map.id === 'map-04'
        ? flags.filter((flag) => flag.startsWith('luoyang-canal-')).length : 0;
    const fogFlat = map.id === 'map-01'
        ? Math.max(0, FOG_FLAT - beaconCount * (FOG_FLAT / 2)) : 0;
    const enemies: BattleUnitSpec[] = enemyIds.map((enemyId, index) => {
        const row = config.enemies.find((e) => e.id === enemyId)!;
        const isTeachingBoss = teachingBoss && row.id === map.bossEnemyId;
        const stats = isTeachingBoss ? { ...row.stats, hp: 10000, atk: 64 } : { ...row.stats };
        // 同一敌人也会出现在塔、首领护卫和重玩中，教学减量只作用于当前节点的副本。
        if (expedition.mode === 'grid' && !state.maps[map.id]?.firstCleared
            && node.kind !== 'boss' && node.firstClearHpPermille !== undefined) {
            stats.hp = Math.max(1, Math.floor(stats.hp * node.firstClearHpPermille / 1000));
        }
        if (preparation && !southPair && (row.id === map.bossEnemyId || row.id === 'e0791')) {
            const { stat, reduction } = preparation;
            stats[stat] = Math.max(1, stats[stat] - reduction * preparedCount);
        }
        const baseSkillIds = chibi?.skillIds[row.id] ?? row.skillIds;
        // 连环计只改一处可观察变化：带 flag 时董卓不再施放焚城令（移除 taunt），其余技能与阵容不变。
        const enemySkillIds = lianhuaIntel && row.id === map.bossEnemyId
            ? baseSkillIds.filter((id) => id !== 'skill-e0490-taunt')
            : baseSkillIds;
        // 官渡粮营全破 = 断掉袁绍的援军/护盾（契约 §16）：只摘掉护盾技，
        // 普攻、蓄力与变阵照常；防御削弱仍按粮营数量叠加。
        const skillIds = camps?.shieldRemoved && row.id === map.bossEnemyId
            ? enemySkillIds.filter((id) => id !== 'skill-e0590-shield')
            : enemySkillIds;
        const skills = [
            skill(config, row.basicSkillId),
            ...skillIds.map((id) => skill(config, id)),
        ].map((spec) => starCount && row.id === map.bossEnemyId && spec.charge ? {
            ...spec,
            effects: spec.effects.map((effect) => effect.type === 'aoeDamage' ? {
                ...effect, power: Math.floor(effect.power * (100 - 10 * starCount) / 100),
            } : effect),
        } : spec).map((spec) => canalCount > 0 && row.id === map.bossEnemyId && spec.phaseTable ? {
            // 只动 index>=2 的阈值；起始条目（1000‰）语义是「从阶段 1 开始」，不能缩。
            // 0 渠时不进这个分支，技能对象不克隆，配置与基线零漂移。
            ...spec,
            phaseTable: spec.phaseTable.map((entry) => entry.index >= 2 ? {
                ...entry,
                hpPermille: Math.max(100, entry.hpPermille - 100 * canalCount),
            } : entry),
        } : spec);
        const unit: BattleUnitSpec = {
            uid: `${enemyId}:${index}`,
            ranged: row.id === 'e0102' || row.id === 'e0202' || row.id === 'e0302',
            side: 'enemy',
            slot: index,
            name: row.name,
            art: row.artId,
            stats,
            skills: withFog(
                isTeachingBoss && squadCanInterrupt ? withTeachingCharge(skills) : skills,
                row.id === map.bossEnemyId ? fogFlat : 0,
            ),
            ...(row.startEnergy !== undefined ? { startEnergy: row.startEnergy } : {}),
            ...(row.energyGainPermille !== undefined ? { energyGainPermille: row.energyGainPermille } : {}),
            // 同侧 Boss 倒下的怒吼联动（契约 §21）：配置了才传，缺省引擎行为不变
            ...(row.enrageOnBossDowned ? { enrageOnBossDowned: row.enrageOnBossDowned } : {}),
        };
        return southPair && (row.id === 'e0790' || row.id === 'e0791') ? southPairUnit(config, unit, preparedCount) : unit;
    });
    const init: BattleInit = {
        seed: hash32(`${expedition.seed}:${node.id}:${expedition.attempt}`),
        tickRate: config.balance.tickRate,
        maxTicks: config.balance.battleMaxTicks,
        // sg4c-8 接入 sg4a 的战斗语义：
        // · 重伤：英雄永远不死，生命归零倒地、回城后按击倒次数耗草药；
        // · 排队：手动技改为「排入大招」，在该单位下次行动时优先释放，不重置读条；
        // · 基准间隔：出手节奏从平衡表来，改节奏不必动引擎。
        lethalRule: 'downed',
        manualQueue: true,
        baseActionIntervalTicks: config.balance.baseActionIntervalTicks,
        allies,
        enemies,
    };
    return init;
}

/** P5 塔战装配：与主线共用单位装配和战斗语义，战斗来源由会话命令控制。 */
export function buildTowerBattle(state: GameState, config: DomainConfig): BattleInit | null {
    const run = state.tower.floorRun;
    const key = state.tower.pendingSettlementKey;
    if (!run || !key) return null;
    const cellKeyFromRun = (run.pendingCell ?? '').split(':')[2] ?? '';
    const cell = towerCellAt(config, run, cellKeyFromRun);
    if (!cell || run.pendingCell !== key || !validTowerFight(config,cell)) return null;
    const allyHp = run.hpPermilleByHero || {};
    const allyEnergy = run.energyByHero || {};
    const allyCooldowns = run.cooldownsByHero || {};
    const allies: BattleUnitSpec[] = [];
    const formation = run.formation && run.formation.length === state.formation.length
        ? run.formation : state.formation;
    for (let slot = 0; slot < formation.length; slot += 1) {
        const uid = formation[slot];
        if (!uid) continue;
        const hero = state.heroes[uid];
        if (!hero) continue;
        // 与主线同口径（Q1）：塔战装配同样排除重伤武将；入场校验（validateSlots）已挡
        // 「编队带伤员进塔」，这里是装配侧兜底，两处口径保持一致。
        if ((hero.injured || 0) > 0) continue;
        const row = config.heroes.find((h) => h.id === hero.heroId);
        if (!row) continue;
        const tactics = tacticsOf(state, hero, row.basicSkillId);
        const hp = allyHp[uid];
        const energy = allyEnergy[uid];
        const cooldowns = allyCooldowns[uid];
        const prof = professionSkills(config, hero);
        const basic = skill(config, row.basicSkillId);
        if (prof.passive.length > 0) basic.effects = basic.effects.concat(prof.passive);
        const manual = optionalSkill(config, row.manualSkillId);
        allies.push({
            ...traits(state, config, hero),
            uid, side: 'ally', slot, name: row.name, art: row.artId,
            stats: heroStats(state, config, hero),
            skills: [basic, ...(manual ? [manual] : []), ...prof.active, ...uniqueFixedSkills(state, config, hero)],
            ...(row.startEnergy !== undefined ? { startEnergy: row.startEnergy } : {}),
            ...(row.energyGainPermille !== undefined ? { energyGainPermille: row.energyGainPermille } : {}),
            ...(tactics !== undefined ? { tactics } : {}),
            ...(hp !== undefined ? { startHpPermille: hp } : {}),
            ...(energy !== undefined ? { startEnergyOverride: energy } : {}),
            ...(cooldowns !== undefined ? { startCooldowns: cooldowns } : {}),
            ...(() => {
                const squad = state.squads.find((q) => q.id === state.activeSquadId);
                const auto = squad ? squad.autoMode[uid] : undefined;
                return auto === undefined ? {} : { autoModeDefault: auto };
            })(),
        });
    }
    const scale = guardScale(config, run, cell.type);
    const linked = cell.enemyIds?.includes('e0790') && cell.enemyIds.includes('e0791');
    const enemies: BattleUnitSpec[] = (cell.enemyIds || []).map((enemyId, index) => {
        const row = config.enemies.find((e) => e.id === enemyId)!;
        return {
            uid: `${enemyId}:${index}`, side: 'enemy', slot: index, name: row.name, art: row.artId,
            ranged: row.id === 'e0102' || row.id === 'e0202' || row.id === 'e0302',
            stats: scale ? {
                ...row.stats,
                hp: Math.max(1, Math.floor(row.stats.hp * scale.hpPercent / 100)),
                atk: Math.max(1, Math.floor(row.stats.atk * scale.atkPercent / 100)),
            } : { ...row.stats },
            skills: [skill(config, row.basicSkillId), ...row.skillIds.map((id) => skill(config, id))],
            ...(linked && row.enrageOnBossDowned ? { enrageOnBossDowned: row.enrageOnBossDowned } : {}),
            ...(row.startEnergy !== undefined ? { startEnergy: row.startEnergy } : {}),
            ...(row.energyGainPermille !== undefined ? { energyGainPermille: row.energyGainPermille } : {}),
        };
    });
    return {
        seed: towerSeed(config, run.floor, run.battlesWon.length + 1),
        tickRate: config.balance.tickRate,
        maxTicks: config.balance.battleMaxTicks,
        lethalRule: 'downed',
        manualQueue: true,
        baseActionIntervalTicks: config.balance.baseActionIntervalTicks,
        allies,
        enemies,
    };
}
