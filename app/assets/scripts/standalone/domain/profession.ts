import { heroJobs, tacticNames, techniqueName } from '../contract/heroJobs';
/**
 * 职业树领域逻辑。30 级选分支，60/90 级沿分支进阶。
 *
 * 分工：这里只算「该走哪条分支、这一阶给什么、花多少、够不够」，
 * 扣费与落档由会话层做（原子、幂等）；界面不自己算概率和费用。
 *
 * 口径来自《三国模拟城池-可玩性重构计划 v3.3》§4.11 与《武将配置总表》§3.2：
 * - 等级上限 90；30/60/90 三个固定节点，不随内容改动；
 * - 30 级是分支主动技，60 级是分支被动（并入普攻），90 级是终阶主动技；
 * - 两条分支同一基础职业，分工不同但都保留基础职业的部分职责。
 */
import type { DomainConfig, DomainProfession, DomainProfessionStage, ResourceBag } from './config';
import type { GameState, HeroState, ProfessionBranchPreview, ProfessionPreview, ProfessionStagePreview } from './types';
import { heroStats } from './state';
import { resourceSourceHints } from './resource-sources';

/** 转职费用：资源部分与精髓分开，精髓走钱包余额。 */
export interface ProfessionCostView {
    resources: ResourceBag;
    essence: number;
}

/** 某英雄的基础职业（取自武将表的 classId）。 */
export function professionIdOf(config: DomainConfig, hero: HeroState): string | null {
    const row = config.heroes.find((h) => h.id === hero.heroId);
    return row ? row.classId : null;
}

/** 某职业下的两条分支。 */
export function branchesOf(config: DomainConfig, classId: string): DomainProfession[] {
    return config.professions.filter((p) => p.classId === classId);
}

/** 分支的某一阶。 */
export function stageOf(branch: DomainProfession, rank: 1 | 2 | 3): DomainProfessionStage | undefined {
    return branch.stages.find((s) => s.rank === rank);
}

/** 把配置里的费用拆成「资源包 + 精髓」。 */
export function splitCost(cost: { silver?: number; wood?: number; iron?: number; blueprint?: number; essence?: number }): ProfessionCostView {
    return {
        resources: {
            silver: cost.silver ?? 0,
            wood: cost.wood ?? 0,
            iron: cost.iron ?? 0,
            blueprint: cost.blueprint ?? 0,
        },
        essence: cost.essence ?? 0,
    };
}

/**
 * 该武将已解锁的职业主动技 id（30/90 级）。被动不参与：它并入普攻，没有独立规则。
 */
export function professionSkillIds(config: DomainConfig, hero: HeroState): string[] {
    const rank = hero.professionRank ?? 0;
    if (!hero.branchId || rank === 0) return [];
    const branch = config.professions.find((p) => p.id === hero.branchId);
    if (!branch) return [];
    const ids: string[] = [];
    for (const stage of branch.stages) {
        if (stage.rank > rank || stage.rank === 2) continue;
        ids.push(stage.skillId);
    }
    return ids;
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

/** 这一阶现在能不能走：等级够 + 前置对得上。 */
export function stageReachable(hero: HeroState, branch: DomainProfession, stage: DomainProfessionStage): boolean {
    const rank = hero.professionRank ?? 0;
    if (stage.rank <= rank) return hero.branchId === branch.id;
    if (hero.level < stage.level) return false;
    // 30 级选分支：只能选一次，且当前还没选
    if (stage.rank === 1) return rank === 0;
    // 60/90 级只能沿当前分支
    return rank > 0 && hero.branchId === branch.id && stage.rank === rank + 1;
}

/**
 * 职业预览：两条分支的完整对比，供转职页与武将详情页共用。
 * 候选与已招募武将共用这一个视图模型，只是命令权限不同。
 */
const branchGuides: Record<string, string> = {
    'branch-ironwall': '固守保全队，群伤前开盾 · 推荐镇国',
    'branch-warrior': '反击嘲讽反伤，迎战多段攻击 · 推荐不灭',
    'branch-spear': '破锋打断破甲，集火首领 · 推荐破阵',
    'branch-firespear': '横扫群敌，残血吸血 · 推荐无双',
    'branch-hunter': '狙击打断点杀，压低首领血线 · 推荐无双',
    'branch-crossbow': '齐射全体减防，配合群攻 · 推荐疾风',
    'branch-junshi': '军略先手提速，给弱友回能 · 推荐天策',
    'branch-talisman': '火攻群体灼烧，终阶引爆 · 推荐焚天',
    'branch-lightcav': '追击残血，击杀回能 · 推荐无双',
    'branch-heavycav': '迂回四次随机突袭，进阶闪避 · 推荐幻影',
    'branch-medic': '回春群疗续航，进阶普攻净化 · 推荐神机',
    'branch-taoshi': '丹毒减疗，压制敌医 · 推荐毒巢',
};

export function buildProfessionPreview(
    state: GameState,
    config: DomainConfig,
    hero: HeroState,
): ProfessionPreview | null {
    const professionId = professionIdOf(config, hero);
    if (!professionId) return null;
    const owner = config.heroes.find(h => h.id === hero.heroId)!;
    const branches = branchesOf(config, professionId);
    const rank = hero.professionRank ?? 0;
    const previews: ProfessionBranchPreview[] = branches.map((branch) => ({
        id: branch.id,
        name: branch.name,
        slot: branch.slot,
        guide: branchGuides[branch.id] ?? '',
        stages: branch.stages.map((stage): ProfessionStagePreview => {
            const cost = splitCost(stage.cost);
            const missing: Record<string, number> = {};
            for (const key of Object.keys(cost.resources) as Array<keyof ResourceBag>) {
                const need = cost.resources[key] ?? 0;
                if (need > 0 && (state.resources[key] ?? 0) < need) missing[key] = need - (state.resources[key] ?? 0);
            }
            if (cost.essence > 0 && state.essence < cost.essence) missing.essence = cost.essence - state.essence;
            const reachable = stageReachable(hero, branch, stage);
            // 契约 §11：假想英雄（该分支该阶）过 heroStats 与当前实际相减。
            // 同一分支已完成阶段结果为全零，省略字段；非当前分支同样计算。
            const hypothetical = heroStats(state, config, { ...hero, branchId: branch.id, professionRank: stage.rank });
            const current = heroStats(state, config, hero);
            const delta = {
                hp: hypothetical.hp - current.hp,
                atk: hypothetical.atk - current.atk,
                def: hypothetical.def - current.def,
                spd: hypothetical.spd - current.spd,
            };
            const allZero = delta.hp === 0 && delta.atk === 0 && delta.def === 0 && delta.spd === 0;
            return {
                rank: stage.rank,
                level: stage.level,
                skillId: stage.skillId,
                skillName: techniqueName(owner.jobId, stage.skillId, stage.name),
                desc: stage.desc,
                cost: stage.cost,
                statBonus: stage.statBonus,
                reachable,
                missing,
                missingSources: resourceSourceHints(state, config, Object.keys(missing)),
                ...(allZero ? {} : { statDelta: delta }),
            };
        }),
    }));
    // 重修：只能在城池、没有进行中的远征或战斗时做
    const busy = !!state.expedition || !!state.tower.floorRun || !!state.tower.pendingSettlementKey;
    const otherBranch = branches.find((b) => b.id !== hero.branchId);
    const respecCost = otherBranch?.respecCost ?? { silver: 0 };
    const silverGap = (respecCost.silver ?? 0) - state.resources.silver;
    const essenceGap = (respecCost.essence ?? 0) - state.essence;
    const reason = rank < 1 ? '选定分支后才能重修' : busy ? '远征或战斗中不能重修'
        : silverGap > 0 ? `还缺银两 ${silverGap}` : essenceGap > 0 ? `还缺精髓 ${essenceGap}` : undefined;
    const respec: ProfessionPreview['respec'] = {
        cost: { silver: respecCost.silver ?? 0, essence: respecCost.essence ?? 0 },
        available: !reason,
        reason,
    };
    // 契约 §11：重修回到一阶，差值按「假设已重修到目标分支一阶」算，常为负，如实显示。
    if (otherBranch && rank >= 1) {
        const after = heroStats(state, config, { ...hero, branchId: otherBranch.id, professionRank: 1 });
        const before = heroStats(state, config, hero);
        respec.delta = {
            hp: after.hp - before.hp,
            atk: after.atk - before.atk,
            def: after.def - before.def,
            spd: after.spd - before.spd,
        };
        respec.targetBranchName = otherBranch.name;
    }
    return {
        heroUid: hero.uid,
        professionId,
        professionName: heroJobs[owner.jobId].job + ' · ' + tacticNames[professionId],
        currentRank: rank,
        currentBranchId: hero.branchId,
        level: hero.level,
        branches: previews,
        respec,
    };
}

/**
 * 重修换分支后重建该武将的战术规则。
 *
 * 旧分支的技能规则对不上新分支的技能，留着会让「设置了却没生效」。
 * 保留的规则是：普攻、个人专属技与新分支三个阶段的技能。
 */
export function resetBranchTactics(
    state: GameState,
    config: DomainConfig,
    heroUid: string,
    branchId: string,
): void {
    const hero = state.heroes[heroUid];
    if (!hero) return;
    const row = config.heroes.find((h) => h.id === hero.heroId);
    const branch = config.professions.find((p) => p.id === branchId);
    const allowed = new Set<string>();
    if (row) {
        allowed.add(row.basicSkillId);
        allowed.add(row.manualSkillId);
    }
    if (branch) {
        for (const id of professionSkillIds(config, hero)) allowed.add(id);
    }
    const keep = (rules: Record<string, unknown> | undefined): Record<string, unknown> | undefined => {
        if (!rules) return rules;
        const out: Record<string, unknown> = {};
        for (const key of Object.keys(rules)) {
            if (allowed.has(key)) out[key] = rules[key];
        }
        return out;
    };
    hero.tactics = keep(hero.tactics) as typeof hero.tactics;
    for (const squad of state.squads) {
        const rules = squad.tactics[heroUid];
        if (!rules) continue;
        const next = keep(rules) as typeof rules;
        if (next && Object.keys(next).length > 0) squad.tactics[heroUid] = next;
        else delete squad.tactics[heroUid];
    }
}
