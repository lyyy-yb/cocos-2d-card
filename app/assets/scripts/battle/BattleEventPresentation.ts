import { BattleEvent } from './BattleChecksum';

/**
 * 战斗事件的纯展示解释层（1b-3）。
 *
 * 目标：
 * - checksum 仍然只依赖 {@link BattleEvent} 的扁平字段与字段顺序；
 * - UI 只消费这里解释出的表现动作，不在界面里散落 `hurtType / update / params` 判断；
 * - v1 事件没有 v2 字段时，结果为空/0，表现层自动退回旧行为。
 */

export interface BattleHpUpdate {
    unitId: string;
    hpAfter: number;
}

export interface BattleShieldUpdate {
    unitId: string;
    /** 本事件新增加的护盾值；不是当前总盾。 */
    gained: number;
}

export interface BattleEnergyUpdate {
    unitId: string;
    energy: number;
    delta: number;
}

export interface BattleActionBarUpdate {
    unitId: string;
    before: number;
    after: number;
    /** 0~1；max 未给时按数值范围推测兼容 1000 / v2 1,000,000。 */
    ratio: number;
}

export interface BattleSwapUpdate {
    unitId: string;
    swappedWith: string;
    /** unitId 的新 slot。 */
    slot: number;
}

function num(value: unknown): number {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
}

function text(value: unknown): string | undefined {
    if (value === null || value === undefined || value === '') {
        return undefined;
    }
    return String(value);
}

/** HP 变更目标由 `update` 决定：缺省=dst；2=src（吸血等）。 */
export function battleHpUpdates(e: BattleEvent): BattleHpUpdate[] {
    if (e.type !== 'DAMAGE' && e.type !== 'HEAL') {
        return [];
    }
    const hpAfter = num(e.hpAfter);
    const update = num(e.update) || 1;
    const out: BattleHpUpdate[] = [];
    if (update === 1 && typeof e.dst === 'string') {
        out.push({ unitId: e.dst, hpAfter });
    }
    if (update === 2 && typeof e.src === 'string') {
        out.push({ unitId: e.src, hpAfter });
    }
    return out;
}

export function battleShield(e: BattleEvent): BattleShieldUpdate | null {
    if (e.type !== 'BUFF_ADD' || e.shield === undefined) {
        return null;
    }
    if (typeof e.unitId !== 'string') {
        return null;
    }
    return { unitId: e.unitId, gained: num(e.shield) };
}

export function battleEnergy(e: BattleEvent): BattleEnergyUpdate | null {
    if (e.type !== 'ENERGY_CHANGE' || typeof e.unitId !== 'string') {
        return null;
    }
    return { unitId: e.unitId, energy: num(e.energy), delta: num(e.energyDelta) };
}

/** 行动条满值：兼容模式 1000；v2 是 1,000,000。事件没有 mode 字段，用数值范围兜底。 */
export function battleActionBar(e: BattleEvent): BattleActionBarUpdate | null {
    if (e.type !== 'POSITION_SHIFT'
        || e.barBefore === undefined
        || e.barAfter === undefined
        || typeof e.unitId !== 'string') {
        return null;
    }
    const before = num(e.barBefore);
    const after = num(e.barAfter);
    const max = Math.max(before, after) > 1000 ? 1_000_000 : 1000;
    return {
        unitId: e.unitId,
        before,
        after,
        ratio: Math.max(0, Math.min(1, after / max)),
    };
}

export function battleSwap(e: BattleEvent): BattleSwapUpdate | null {
    if (e.type !== 'POSITION_SHIFT'
        || typeof e.unitId !== 'string'
        || typeof e.swappedWith !== 'string') {
        return null;
    }
    return { unitId: e.unitId, swappedWith: e.swappedWith, slot: num(e.slot) };
}

/** BUFF_ADD 层数；缺省就是 1。 */
export function battleStacks(e: BattleEvent): number {
    if (e.type !== 'BUFF_ADD') {
        return 1;
    }
    return Math.max(1, num(e.stacks) || 1);
}

export function battleWarn(e: BattleEvent): string | undefined {
    return text(e.warn);
}

/** 把 hurtType/params 中玩家可读的短标签提取出来；不参与 checksum。 */
export function battleEventTag(e: BattleEvent): string | undefined {
    const hurtType = num(e.hurtType);
    const params = text(e.params);
    if (hurtType === 1) return '闪避';
    if (hurtType === 4) return '真实';
    if (hurtType === 7) return '吸血';
    if (hurtType === 9) return '格挡';
    if (hurtType === 10) return '吞噬';
    if (hurtType === 11) return '流血';
    if (hurtType === 12 && typeof e.guardFor === 'string') return '守护';
    if (hurtType === 13) return '中毒';
    if (hurtType === 14) return '结界';
    if (hurtType === 15) return '复活';
    if (hurtType === 17) return '灼烧';
    if (hurtType === 22) return '暴击抵抗';
    if (hurtType === 25) return '神圣';
    if (hurtType === 24) return '换位';
    if (hurtType === 18) return '替补';
    if (params) return params;
    return undefined;
}

/** `guardFor` 的守护目标；客户端只画提示，不自己分摊伤害。 */
export function battleGuardFor(e: BattleEvent): string | undefined {
    if (e.type !== 'DAMAGE') {
        return undefined;
    }
    return typeof e.guardFor === 'string' && e.guardFor !== '' ? e.guardFor : undefined;
}
