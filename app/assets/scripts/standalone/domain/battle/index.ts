/**
 * 战斗核心导出面。领域层通过构造注入拿到 BattleEngine，不直接 import 实现。
 */
import type { BattleAttackPreference, BattleEngine, BattleInit, BattleRun, TimedCommand } from '../../contract/battle';
import { BattleSessionImpl, simulateBattle } from './engine';

export const battleEngine: BattleEngine = {
    createSession(init: BattleInit) {
        return new BattleSessionImpl(init);
    },
    simulate(init: BattleInit, commands?: readonly TimedCommand[]): BattleRun {
        return simulateBattle(init, commands);
    },
};

export { computeChecksum } from './checksum';
export { simulateBattle } from './engine';

/** 只接受值对象。演练没有经济、存档、计时和正式战斗会话的引用。 */
export function rehearse(init: BattleInit, commands: readonly TimedCommand[],
    change?: {uid: string; target: BattleAttackPreference}): BattleRun {
    if (!change) return simulateBattle(init, commands);
    const allies = init.allies.map(u => u.uid === change.uid
        ? {...u, tactics: {...u.tactics, attackPreference: change.target}} : u);
    return simulateBattle({...init, allies}, commands);
}

export function battleReview(init: BattleInit, run: BattleRun) {
    const team = new Map(init.allies.map(u => [u.uid, u]));
    let first = '', biggest = 0, victim = '', threat = '', absorbed = 0;
    let interrupts = 0, shields = 0, follow = 0, missed = 0;
    for (const e of run.events) {
        const d = e.data as {target?: string; actor?: string; amount?: number; shieldAbsorbed?: number;
            skillId?: string; source?: string} | undefined;
        if (!d) continue;
        if (e.type === 'chargeInterrupt' && team.has(d.actor ?? '')) interrupts++;
        if (e.type === 'chargeRelease' && !team.has(d.actor ?? '')) missed++;
        if (e.type === 'damage' && team.has(d.source ?? '') &&
            (d.skillId === 'role-pursue' || d.skillId?.startsWith('set-'))) follow++;
        const ally = team.get(d.target ?? '');
        if (!ally) continue;
        if (e.type === 'shield') shields++;
        if (!first && (e.type === 'downed' || e.type === 'death')) first = ally.name;
        if (e.type !== 'damage') continue;
        absorbed += d.shieldAbsorbed ?? 0;
        if ((d.amount ?? 0) > biggest) {
            biggest = d.amount!;
            victim = ally.name;
            const foe = init.enemies.find(u => u.uid === d.source);
            threat = foe?.skills.find(s => s.id === d.skillId)?.name ?? foe?.name ?? '敌方攻击';
        }
    }
    const stats = (run.summary.unitStats ?? []).filter(u => u.side === 'ally');
    return {first, biggest, victim, threat, absorbed, interrupts, shields, follow, missed,
        healing: stats.reduce((n,u) => n + u.healingDone, 0),
        downs: stats.reduce((n,u) => n + u.downedCount, 0),
        damage: stats.reduce((n,u) => n + u.damageDealt, 0)};
}
