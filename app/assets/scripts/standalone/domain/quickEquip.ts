import type { DomainConfig, EquipmentSlot } from './config';
import type { GameState } from './types';
import { heroPower, armorCounts } from './state';
import { equipProblem } from './weaponRules';

export interface GearChange {
    heroUid: string;
    slot: EquipmentSlot;
    itemUid: string;
    gain: number;
}

/** 只分配本轮开始时闲置的物品。先到的出征位优先，同分按背包顺序。 */
export function quickEquipPlan(state: Readonly<GameState>, config: DomainConfig, heroUid?: string): GearChange[] {
    if (state.expedition?.pendingSettlementKey || state.tower.pendingSettlementKey) return [];
    const reserved = new Set(Object.values(state.heroes).flatMap(h => Object.values(h.equipment)));
    for (const squad of state.squads) {
        for (const expected of Object.values(squad.expectedEquipment)) {
            for (const id of Object.values(expected)) reserved.add(id);
        }
    }
    const rows = new Map(config.equipment.map(row => [row.id, row]));
    const pool = Object.values(state.items).filter(i => !i.locked && !reserved.has(i.uid));
    const changes: GearChange[] = [];
    for (const uid of heroUid ? [heroUid] : state.formation) {
        if (!uid || !state.heroes[uid]) continue;
        const hero = { ...state.heroes[uid], equipment: { ...state.heroes[uid].equipment } };
        let power = heroPower(config, hero, state);
        for (const slot of ['weapon','armor','helmet','leggings','boots','mount','trinket'] as const) {
            const old = state.items[hero.equipment[slot] ?? ''];
            const previous = old && rows.get(old.blueprintId);
            if (old && (old.locked || previous?.ownerHeroId || previous?.fixedSkillId)) continue;
            const pieces = previous?.setId ? armorCounts(state, config, hero)[previous.setId] : 0;
            let best: GearChange | undefined;
            for (const item of pool) {
                if (reserved.has(item.uid)) continue;
                const row = rows.get(item.blueprintId);
                if (!row || row.slot !== slot || equipProblem(config, hero.heroId, row, item)) continue;
                if ((pieces === 2 || pieces === 4) && row.setId !== previous?.setId) continue;
                const gain = heroPower(config, { ...hero, equipment: { ...hero.equipment, [slot]: item.uid } }, state) - power;
                if (gain > (best?.gain ?? 0)) best = {heroUid:uid, slot, itemUid:item.uid, gain};
            }
            if (!best) continue;
            hero.equipment[slot] = best.itemUid;
            reserved.add(best.itemUid);
            power += best.gain;
            changes.push(best);
        }
    }
    return changes;
}
