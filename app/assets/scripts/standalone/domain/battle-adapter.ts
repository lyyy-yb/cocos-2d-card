import type { BattleInit, BattleSkillSpec, BattleUnitSpec } from '../contract/battle';
import type { DomainConfig } from './config';
import type { GameState } from './types';
import { heroStats } from './state';
import { hash32 } from './utils';

function skill(config: DomainConfig, id: string, manual: boolean): BattleSkillSpec {
    const row = config.skills.find((s) => s.id === id);
    if (row) {
        return {
            id: row.id,
            name: row.name,
            manual: row.manual,
            energyCost: row.energyCost,
            cooldownTicks: row.cooldownTicks,
            effects: row.effects.map((effect) => ({ ...effect })),
        };
    }
    // sg1a-1 与 sg1c-4 尚未合并时仅供接缝测试；正式数值验收不得使用空效果。
    return { id, name: id, manual, energyCost: manual ? 1000 : 0, cooldownTicks: 0, effects: [] };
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
            skills: [skill(config, row.basicSkillId, false), skill(config, row.manualSkillId, true)],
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
            skills: [skill(config, row.basicSkillId, false), ...row.skillIds.map((id) => skill(config, id, false))],
        };
    });
    return {
        seed: hash32(`${expedition.seed}:${node.id}:${expedition.attempt}`),
        tickRate: config.balance.tickRate,
        maxTicks: config.balance.battleMaxTicks,
        allies,
        enemies,
    };
}
