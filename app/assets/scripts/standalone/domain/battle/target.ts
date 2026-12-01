/**
 * 目标选择。规则语义见 doc/contracts/sgcity-battle.md 第 2.1 节。
 */
import type { BattleTargetRule } from '../../contract/battle';
import type { BattleRuntime, UnitRuntime } from './state';

/** 这些规则跨出技能目标集合，需要单独解析。 */
const CROSS_RULES: readonly BattleTargetRule[] = ['allAllies', 'allEnemies', 'self', 'lowestHpAlly'];

export function isCrossRule(rule: BattleTargetRule): boolean {
    return CROSS_RULES.indexOf(rule) >= 0;
}

function aliveUnits(list: readonly UnitRuntime[]): UnitRuntime[] {
    return list.filter((u) => u.alive);
}

function hpPermille(unit: UnitRuntime): number {
    return unit.maxHp > 0 ? Math.floor((unit.hp * 1000) / unit.maxHp) : 0;
}

/** 生命百分比最低者，并列按 uid 升序。 */
function pickLowestHp(list: readonly UnitRuntime[]): UnitRuntime[] {
    const alive = aliveUnits(list);
    if (alive.length === 0) {
        return [];
    }
    let best = alive[0];
    for (let i = 1; i < alive.length; i++) {
        const cur = alive[i];
        const p = hpPermille(cur);
        const b = hpPermille(best);
        if (p < b || (p === b && cur.uid < best.uid)) {
            best = cur;
        }
    }
    return [best];
}

/** 站位最靠前（或最靠后）的单位，同 slot 按 uid 升序。 */
function pickBySlot(list: readonly UnitRuntime[], highest: boolean): UnitRuntime[] {
    const alive = aliveUnits(list);
    if (alive.length === 0) {
        return [];
    }
    let best = alive[0];
    for (let i = 1; i < alive.length; i++) {
        const cur = alive[i];
        const better = highest ? cur.slot > best.slot : cur.slot < best.slot;
        if (better || (cur.slot === best.slot && cur.uid < best.uid)) {
            best = cur;
        }
    }
    return [best];
}

function pickRandom(rt: BattleRuntime, list: readonly UnitRuntime[]): UnitRuntime[] {
    const alive = aliveUnits(list);
    if (alive.length === 0) {
        return [];
    }
    return [alive[rt.rng.nextInt(alive.length)]];
}

/**
 * 按规则解析目标集合。
 *
 * 规则一律以施法者为参照：敌方单位的「敌人」是我方，我方单位的「敌人」是敌方。
 * 早先按「我方/敌方」绝对阵营解析会让 Boss 的普攻打到自己身上，这里是硬约束。
 */
export function resolveByRule(rt: BattleRuntime, actor: UnitRuntime, rule: BattleTargetRule): UnitRuntime[] {
    const own = actor.side === 'ally' ? rt.allies : rt.enemies;
    const foes = actor.side === 'ally' ? rt.enemies : rt.allies;
    switch (rule) {
        case 'allAllies':
            return aliveUnits(own);
        case 'allEnemies':
            return aliveUnits(foes);
        case 'self':
            return actor.alive ? [actor] : [];
        case 'lowestHpAlly':
            return pickLowestHp(own);
        case 'lowestHpEnemy':
            return pickLowestHp(foes);
        case 'frontEnemy':
            return pickBySlot(foes, false);
        case 'backEnemy':
            return pickBySlot(foes, true);
        case 'randomEnemy':
            return pickRandom(rt, foes);
        case 'currentTarget':
        default: {
            const focusUid = rt.focus[actor.side];
            const focused = focusUid ? rt.byUid.get(focusUid) : undefined;
            if (focused && focused.alive) {
                return [focused];
            }
            return pickBySlot(foes, false);
        }
    }
}

/** 敌对方单位。 */
export function opponentsOf(rt: BattleRuntime, actor: UnitRuntime): UnitRuntime[] {
    return actor.side === 'ally' ? rt.enemies : rt.allies;
}

/** 选定敌方目标后更新本方的当前目标指针，供 currentTarget 规则使用。 */
export function updateFocus(rt: BattleRuntime, actor: UnitRuntime, targets: readonly UnitRuntime[]): void {
    for (const target of targets) {
        if (target.side !== actor.side) {
            rt.focus[actor.side] = target.uid;
            return;
        }
    }
}
