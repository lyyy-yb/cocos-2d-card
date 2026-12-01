import type { BattleInit, BattleSkillSpec, BattleUnitSpec } from '../contract/battle';
import type { DomainConfig } from './config';
import type { GameState } from './types';
import { heroStats } from './state';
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

export function buildNodeBattle(state: GameState, config: DomainConfig): BattleInit | null {
    const expedition = state.expedition;
    if (!expedition || !expedition.pendingNodeId || !expedition.pendingSettlementKey) return null;
    const map = config.maps.find((m) => m.id === expedition.mapId);
    const node = map?.nodes.find((n) => n.id === expedition.pendingNodeId);
    if (!map || !node || ['battle', 'elite', 'boss'].indexOf(node.kind) < 0) return null;
    const allies: BattleUnitSpec[] = [];
    for (let slot = 0; slot < state.formation.length; slot += 1) {
        const uid = state.formation[slot];
        if (!uid) continue;
        const hero = state.heroes[uid];
        const row = config.heroes.find((h) => h.id === hero.heroId);
        if (!row) continue;
        allies.push({
            uid,
            side: 'ally',
            slot,
            name: row.name,
            art: row.artId,
            stats: heroStats(state, config, hero),
            skills: [skill(config, row.basicSkillId), skill(config, row.manualSkillId)],
            // 单位级能量参数（sg2a-3）：表里配了才传，缺省时引擎行为不变
            ...(row.startEnergy !== undefined ? { startEnergy: row.startEnergy } : {}),
            ...(row.energyGainPermille !== undefined ? { energyGainPermille: row.energyGainPermille } : {}),
        });
    }
    const enemies: BattleUnitSpec[] = node.enemyIds.map((enemyId, index) => {
        const row = config.enemies.find((e) => e.id === enemyId)!;
        return {
            uid: `${enemyId}:${index}`,
            side: 'enemy',
            slot: index,
            name: row.name,
            art: row.artId,
            stats: { ...row.stats },
            skills: [skill(config, row.basicSkillId), ...row.skillIds.map((id) => skill(config, id))],
            ...(row.startEnergy !== undefined ? { startEnergy: row.startEnergy } : {}),
            ...(row.energyGainPermille !== undefined ? { energyGainPermille: row.energyGainPermille } : {}),
        };
    });
    const init: BattleInit = {
        seed: hash32(`${expedition.seed}:${node.id}:${expedition.attempt}`),
        tickRate: config.balance.tickRate,
        maxTicks: config.balance.battleMaxTicks,
        allies,
        enemies,
    };
    // sg4c-3：战术配置与行动间隔基准。战斗轨 sg4a-0 在 contract/battle.ts 定义字段后才生效；
    // 这里用可选扩展注入，类型未定义时不写字段，引擎按现状行为（缺省兼容）。
    const extended = init as BattleInit & {
        tactics?: Record<string, unknown>;
        baseActionIntervalTicks?: number;
    };
    const tactics: Record<string, unknown> = {};
    let hasTactics = false;
    for (const uid of state.formation) {
        if (!uid) continue;
        const hero = state.heroes[uid];
        if (hero.tactics && Object.keys(hero.tactics).length > 0) {
            tactics[uid] = hero.tactics;
            hasTactics = true;
        }
    }
    if (hasTactics) extended.tactics = tactics;
    if (config.balance.baseActionIntervalTicks !== undefined) {
        extended.baseActionIntervalTicks = config.balance.baseActionIntervalTicks;
    }
    return init;
}
