import type { BattleEffectSpec, BattleInit, BattleSkillRule, BattleSkillSpec, BattleTactics, BattleUnitSpec } from '../contract/battle';
import type { DomainConfig } from './config';
import type { GameState, HeroState } from './types';
import { buildGrid } from './grid';
import { heroStats } from './state';
import { towerCellAt, towerSeed } from './tower';
import { clone, hash32 } from './utils';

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
    const enemyIds = (gridCell && gridCell.enemyIds && gridCell.enemyIds.length > 0)
        ? gridCell.enemyIds
        : node.enemyIds;
    if (enemyIds.length === 0) return null;
    const deployed = state.formation.flatMap((uid) => uid && state.heroes[uid] ? [state.heroes[uid].heroId] : []);
    const startingParty = config.balance.initialHeroIds;
    const firstZhangJiao = expedition.mode === 'grid' && map.id === 'map-01'
        && node.kind === 'boss' && !state.maps[map.id]?.firstCleared
        && deployed.length === startingParty.length
        && startingParty.every((id) => deployed.includes(id));
    const allies: BattleUnitSpec[] = [];
    for (let slot = 0; slot < state.formation.length; slot += 1) {
        const uid = state.formation[slot];
        if (!uid) continue;
        const hero = state.heroes[uid];
        const row = config.heroes.find((h) => h.id === hero.heroId);
        if (!row) continue;
        const tactics = tacticsOf(state, hero, row.basicSkillId);
        const manual = optionalSkill(config, row.manualSkillId);
        const startEnergy = firstZhangJiao && row.id === 'h10001'
            ? Math.max(row.startEnergy ?? 0, manual?.energyCost ?? 0)
            : row.startEnergy;
        allies.push({
            uid,
            side: 'ally',
            slot,
            name: row.name,
            art: row.artId,
            stats: heroStats(state, config, hero),
            // 职业技能：普攻带上 60 级分支被动，技能列表带上 30/90 级分支主动技。
            ...(() => {
                const prof = professionSkills(config, hero);
                const basic = skill(config, row.basicSkillId);
                if (prof.passive.length > 0) basic.effects = basic.effects.concat(prof.passive);
                return { skills: [basic, ...(manual ? [manual] : []), ...prof.active] };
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
    const enemies: BattleUnitSpec[] = enemyIds.map((enemyId, index) => {
        const row = config.enemies.find((e) => e.id === enemyId)!;
        return {
            uid: `${enemyId}:${index}`,
            side: 'enemy',
            slot: index,
            name: row.name,
            art: row.artId,
            stats: firstZhangJiao && row.id === map.bossEnemyId
                ? { ...row.stats, hp: 10000, atk: 64 }
                : { ...row.stats },
            skills: [skill(config, row.basicSkillId), ...row.skillIds.map((id) => skill(config, id))],
            ...(row.startEnergy !== undefined ? { startEnergy: row.startEnergy } : {}),
            ...(row.energyGainPermille !== undefined ? { energyGainPermille: row.energyGainPermille } : {}),
        };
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
    if (!cell || (cell.type !== 'battle' && cell.type !== 'elite' && cell.type !== 'boss')) return null;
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
            uid, side: 'ally', slot, name: row.name, art: row.artId,
            stats: heroStats(state, config, hero),
            skills: [basic, ...(manual ? [manual] : []), ...prof.active],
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
    const enemies: BattleUnitSpec[] = (cell.enemyIds || []).map((enemyId, index) => {
        const row = config.enemies.find((e) => e.id === enemyId)!;
        return {
            uid: `${enemyId}:${index}`, side: 'enemy', slot: index, name: row.name, art: row.artId,
            stats: { ...row.stats },
            skills: [skill(config, row.basicSkillId), ...row.skillIds.map((id) => skill(config, id))],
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
