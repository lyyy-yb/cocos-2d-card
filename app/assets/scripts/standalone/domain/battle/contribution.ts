import type { BattleDamageEventData, BattleHealEventData, BattleInit, BattleRun, BattleSkillEventData,
    BattleChargeInterruptEventData, BattleShieldEventData } from '../../contract/battle';

export interface Contribution {
    uid: string;
    text: string;
}

/** 只从实际命中与实际恢复取值。相同技能在同一刻造成的群疗按不同受益者合并。 */
export function contributions(init: BattleInit, run: BattleRun): Contribution[] {
    const allies = new Map(init.allies.map(u => [u.uid, u]));
    const enemies = new Map(init.enemies.map(u => [u.uid, u]));
    const moments = new Map<string, Contribution>();
    // 同一刻可能连续施放多次技能，只关联本次施法后紧随的恢复或护盾。
    let cast = '';
    const treatment = new Map<string, { targets: Set<string>; hp: number }>();
    const breaks = new Map<string, string>();
    const note = (uid: string, text: string) => {
        const ally = allies.get(uid);
        if (ally) moments.set(uid, { uid, text: ally.name + text });
    };
    for (const event of run.events) {
        if (!event.data) continue;
        if (event.type === 'attack' || event.type === 'chargeRelease') cast = '';
        if (event.type === 'chargeInterrupt') {
            const d = event.data as BattleChargeInterruptEventData;
            if (!allies.has(d.actor)) continue;
            breaks.set(event.tick + '/' + d.target, d.actor);
            note(d.actor, '打断了' + (enemies.get(d.target)?.name ?? '敌军') + '的蓄力');
        } else if (event.type === 'skill') {
            const d = event.data as BattleSkillEventData;
            cast = event.tick + '/' + d.actor + '/' + d.skillId;
        } else if (event.type === 'shield') {
            const d = event.data as BattleShieldEventData;
            if (d.source === d.target && d.amount > 0 && cast === event.tick + '/' + d.source + '/role-guard') {
                note(d.source, '半血以下坚守，获得 ' + d.amount + ' 护盾');
            }
        } else if (event.type === 'heal') {
            const d = event.data as BattleHealEventData;
            if (!d.source || !allies.has(d.target) || d.amount <= 0) continue;
            const key = event.tick + '/' + d.source;
            const aid = cast === key + '/role-aid';
            if (!aid && cast !== key + '/role-recover') continue;
            const batch = treatment.get(key) ?? { targets: new Set<string>(), hp: 0 };
            batch.targets.add(d.target);
            batch.hp += d.amount;
            treatment.set(key, batch);
            if (aid) note(d.source, '急救' + allies.get(d.target)!.name + '，恢复 ' + d.amount + ' 生命');
            if (!aid && batch.targets.size >= 2) {
                note(d.source, '抚军救治 ' + batch.targets.size + ' 人，共恢复 ' + batch.hp + ' 生命');
            }
        } else if (event.type === 'damage') {
            const d = event.data as BattleDamageEventData;
            if (d.dodged) continue;
            if (d.skillId === 'role-cover' && d.amount + d.shieldAbsorbed > 0) {
                note(d.target, '替队友分担追魂斩 ' + (d.amount + d.shieldAbsorbed) + ' 点');
            }
            const foe = enemies.get(d.target);
            if (!d.source || !foe || d.amount <= d.overkill) continue;
            const role = allies.get(d.source)?.roleAction;
            const partner = breaks.get(event.tick + '/' + d.target);
            if (d.skillId === 'role-pursue' && partner) {
                note(d.source, '接' + allies.get(partner)!.name + '破招，追击造成 ' + (d.amount - d.overkill) + ' 伤害');
            }
            if (d.kind !== 'attack') continue;
            if (role === 'suppress' && foe.ranged) note(d.source, '命中远程敌军' + foe.name);
            if (role === 'finish' && (d.hpAfter + d.amount - d.overkill) * 2 < foe.stats.hp) {
                note(d.source, '追打半血以下的' + foe.name);
            }
        }
    }
    return Array.from(moments.values());
}

/** 每场只点出一人。优先展示本关特有的配合，没触发就回退到其他真实贡献。 */
export function spotlight(init: BattleInit, run: BattleRun, mapId?: string): Contribution | undefined {
    const moments = contributions(init, run);
    const order = mapId === 'map-01' ? ['pursue', 'interrupt'] : mapId === 'map-02' ? ['cover', 'guard']
        : mapId === 'map-03' ? ['suppress', 'finish'] : ['recover', 'aid'];
    for (const action of order) {
        const result = moments.find(m => (init.allies.find(a => a.uid === m.uid)?.roleAction ?? 'interrupt') === action);
        if (result) return result;
    }
    return moments[0];
}
