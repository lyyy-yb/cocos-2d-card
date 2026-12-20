import type { DomainConfig, DomainProfession, DomainProfessionStage } from './config';
import type { HeroState } from './types';

/** 分支的某一阶。 */
export function stageOf(branch: DomainProfession, rank: 1 | 2 | 3): DomainProfessionStage | undefined {
    return branch.stages.find((s) => s.rank === rank);
}

/**
 * 60 级分支被动给的属性加成（千分比）。
 * 装配最终属性时叠加；未到 60 级或还没选分支时为 0。
 */
export function professionStatBonus(
    config: DomainConfig,
    hero: HeroState,
): { hp: number; atk: number; def: number; spd: number } {
    const zero = { hp: 0, atk: 0, def: 0, spd: 0 };
    if (!hero.branchId || (hero.professionRank ?? 0) < 2) return zero;
    const branch = config.professions.find((p) => p.id === hero.branchId);
    const stage = branch ? stageOf(branch, 2) : undefined;
    const bonus = stage?.statBonus;
    if (!bonus) return zero;
    return {
        hp: bonus.hp ?? 0,
        atk: bonus.atk ?? 0,
        def: bonus.def ?? 0,
        spd: bonus.spd ?? 0,
    };
}
