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

/**
 * 攻击侧候选：优先未重伤的单位。
 *
 * 重伤单位仍在场、仍可被攻击（手动指定目标照旧有效），但不该成为自动选靶的首选——
 * 敌人都倒地了还继续打倒地的人是浪费行动，而且胜负已经按「无人能行动」判定了。
 * 对面全员重伤时才回退到可以打重伤单位（此时战斗其实已经结束，这条只是兜底）。
 */
function combatTargets(list: readonly UnitRuntime[]): UnitRuntime[] {
    const standing = list.filter((u) => u.alive && !u.downed);
    return standing.length > 0 ? standing : aliveUnits(list);
}

function hpPermille(unit: UnitRuntime): number {
    return unit.maxHp > 0 ? Math.floor((unit.hp * 1000) / unit.maxHp) : 0;
}

/** 生命百分比最低者，并列按 uid 升序。入参是已过滤的候选集。 */
function pickLowestHp(alive: readonly UnitRuntime[]): UnitRuntime[] {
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

/** 站位最靠前（或最靠后）的单位，同 slot 按 uid 升序。入参是已过滤的候选集。 */
function pickBySlot(alive: readonly UnitRuntime[], highest: boolean): UnitRuntime[] {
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

function pickRandom(rt: BattleRuntime, alive: readonly UnitRuntime[]): UnitRuntime[] {
    if (alive.length === 0) {
        return [];
    }
    return [alive[rt.rng.nextInt(alive.length)]];
}

/**
 * 嘲讽目标：敌方阵营里带 taunt 状态的存活单位。
 * 嘲讽优先于当前目标指针，但只对仍能站着（未重伤）的单位生效。
 */
function tauntingUnit(foes: readonly UnitRuntime[]): UnitRuntime | null {
    for (const unit of foes) {
        if (!unit.alive || unit.downed) {
            continue;
        }
        for (const state of unit.states) {
            if (state.kind === 'taunt') {
                return unit;
            }
        }
    }
    return null;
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
            // 己方集合保留重伤单位：他们仍可被治疗，治疗是唯一能把人救回来的手段
            return aliveUnits(own);
        case 'allEnemies':
            return combatTargets(foes);
        case 'self':
            return actor.alive ? [actor] : [];
        case 'lowestHpAlly':
            return pickLowestHp(aliveUnits(own));
        case 'lowestHpEnemy':
            return pickLowestHp(combatTargets(foes));
        case 'frontEnemy':
            return pickBySlot(combatTargets(foes), false);
        case 'backEnemy':
            return pickBySlot(combatTargets(foes), true);
        case 'randomEnemy':
            return pickRandom(rt, combatTargets(foes));
        case 'currentTarget':
        default: {
            // 嘲讽优先：被嘲讽的单位强制成为目标
            const taunted = tauntingUnit(foes);
            if (taunted) {
                return [taunted];
            }
            const focusUid = rt.focus[actor.side];
            const focused = focusUid ? rt.byUid.get(focusUid) : undefined;
            // 当前目标倒地就换人：除非对面已经没人能站着
            if (focused && focused.alive && (!focused.downed || combatTargets(foes).length <= 1)) {
                return [focused];
            }
            return pickBySlot(combatTargets(foes), false);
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
