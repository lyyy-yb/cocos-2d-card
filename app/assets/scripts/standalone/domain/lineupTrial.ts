import { heroTroop, squadStyle, styleIds, tacticReport } from './fieldTactics';
import type { ArrayStyle } from '../contract/battle';
import { branchesOf, professionIdOf } from './profession';
import { equipProblem } from './weaponRules';
import { battleReview, rehearse } from './battle';
import type { BattleInit, BattleSkillEventData, BattleDamageEventData } from '../contract/battle';
import type { DomainConfig } from './config';
import type { GameState, HeroState } from './types';
import { guardRun } from './tower';
import { buildNodeBattle, buildTowerBattle } from './battle-adapter';

const specialties: Record<string, [string, string]> = {
    H004: ['半血以下为自己开盾', '不能替后排挡刀'],
    h10093: ['优先追打残敌', '敌人满血时难收尾'],
    H035: ['多人受伤时群疗', '单人危急时回得少'],
    H001: ['分担一次追魂斩', '自己被点名时无效'],
    H008: ['与队友破招接追击', '无人打断就不追击'],
    H014: ['优先压制远程敌人', '敌方全近战时无优势'],
    H140: ['急救一名低血队友', '全队受伤时顾不过来'],
};
const duties: Record<string, [string, string]> = {
    guard: ['前排承受伤害', '难以快速收尾'],
    warrior: ['近身持续输出', '要留意前排战损'],
    ranger: ['以速度抢先手', '久战时注意保护'],
    archer: ['后排持续输出', '前排失守时较危险'],
    healer: ['后排支援队友', '缺输出时留意时限'],
    strategist: ['在后排施展谋略', '前排缺人时难支撑'],
};

export function candidateDuty(id: string, classId: string): [string, string] {
    return specialties[id] ?? duties[classId] ?? ['查看技能选择站位', '先与当前队伍比较'];
}

/** 试演只拿到局部副本。替换战斗装配需要的字段，不接触任何正式结算或存储接口。 */
function lastField(state: Readonly<GameState>, config: DomainConfig): GameState | null {
    const enc = state.lastEncounter;
    if (!enc || !state.maps[enc.mapId] || !config.maps.some(m => m.id === enc.mapId)) return null;
    return {
        ...state,
        tower: { ...state.tower, pendingSettlementKey: null },
        maps: { ...state.maps, [enc.mapId]: { ...state.maps[enc.mapId], firstCleared: enc.cleared } },
        expedition: {
            id: 'trial', mapId: enc.mapId, seed: enc.seed, attempt: enc.attempt, nextNodeIndex: 0,
            mode: enc.grid ? 'grid' : 'linear', pendingGridCell: enc.cell, flags: enc.flags.slice(),
            pendingSettlementKey: 'trial', pendingEventId: null, pendingNodeId: enc.nodeId,
        },
    };
}

/** 固定敌军和战斗种子，保留原有准备效果。 */
function compare(field: GameState, config: DomainConfig, uid: string, replacement: HeroState) {
    const original = buildNodeBattle(field, config);
    if (!original?.allies.some(a => a.uid === uid)) return null;
    const formation = field.formation.map(id => id === uid ? replacement.uid : id);
    const modified = buildNodeBattle({ ...field, formation,
        heroes: { ...field.heroes, [replacement.uid]: replacement } }, config);
    if (!modified?.allies.some(a => a.uid === replacement.uid)) return null;
    const trial: BattleInit = { ...original, allies: modified.allies };
    return { original, trial, uid: replacement.uid };
}

export function candidateTrial(state: Readonly<GameState>, config: DomainConfig, candidateId: string, uid: string) {
    const cand = state.tavern.candidates.find(c => c.candidateId === candidateId);
    const old = state.heroes[uid];
    if (!cand || !old || old.injured || !state.formation.includes(uid) || cand.duplicate
        || state.heroes['hero:' + cand.heroId] || state.tavern.recruitedCandidateIds.includes(candidateId)) return null;
    const row = config.heroes.find(h => h.id === cand.heroId);
    const field = lastField(state, config);
    if (!field || !row) return null;
    // 两边只穿同一批普通装备。奇物、专属装和附带固定技能的装备不参与借用。
    const equipment = { ...old.equipment };
    for (const itemUid of Object.values(equipment)) {
        const item = itemUid && state.items[itemUid];
        const gear = item && config.equipment.find(e => e.id === item.blueprintId);
        if (gear && (gear.unique || gear.ownerHeroId || gear.fixedSkillId || equipProblem(config, row.id, gear, item || undefined))) delete equipment[gear.slot];
    }
    field.heroes = { ...field.heroes, [uid]: { ...old, equipment } };
    return compare(field, config, uid, {
        uid: 'hero:' + row.id, heroId: row.id, level: old.level, exp: 0, promotion: 0,
        professionId: row.classId, professionRank: 0, aptitudeTier: row.aptitudeTier, equipment,
    });
}

/** 两路共用原阵生成的敌人和种子。只替换该将的一阶分支，指令排队后是否出手以事件为准。 */
export function professionTrial(state: Readonly<GameState>, config: DomainConfig, uid: string, delay: 0 | 3) {
    const hero = state.heroes[uid];
    if (!hero || hero.injured || !state.formation.includes(uid)) return null;
    const field = lastField(state, config);
    const base = field && buildNodeBattle(field, config);
    if (!field || !base?.allies.some(a => a.uid === uid)) return null;
    const paths = branchesOf(config, professionIdOf(config, hero) ?? '');
    if (paths.length !== 2) return null;
    const tickRate = config.balance.tickRate;
    const results = [];
    for (const path of paths) {
        const stage = path.stages.find(s => s.rank === 1);
        const trialHero = { ...hero, branchId: path.id, professionRank: 1 as const };
        const trial = buildNodeBattle({ ...field, heroes: { ...field.heroes, [uid]: trialHero } }, config);
        const unit = trial?.allies.find(a => a.uid === uid);
        const skill = unit?.skills.find(s => s.id === stage?.skillId);
        if (!unit || !stage || !skill) return null;
        const allies = base.allies.map(a => a.uid === uid ? { ...unit, startEnergy: 600, autoModeDefault: false } : a);
        const init = { ...base, allies };
        const run = rehearse(init, [{ tick: delay * tickRate, uid, skillId: skill.id }]);
        const cast = run.events.find(e => {
            const data = e.data as BattleSkillEventData | undefined;
            return e.type === 'skill' && data?.actor === uid && data.skillId === skill.id && data.manual;
        });
        const stats = run.summary.unitStats?.find(s => s.uid === uid);
        const review = battleReview(init, run);
        results.push({
            branch: path.name, skill: skill.name, description: stage.desc, skillId: skill.id,
            castSeconds: cast ? Math.round(cast.tick * 10 / tickRate) / 10 : null,
            outcome: run.summary.outcome, hp: run.summary.allyHpPermille / 10,
            damage: stats?.damageDealt ?? 0, healing: stats?.healingDone ?? 0,
            absorbed: review.absorbed, interrupts: review.interrupts, first: review.first,
        });
    }
    return { enemy: base.enemies[0]?.name ?? '敌军', count: base.enemies.length, results };
}

/** 与正式换位一致，只改两个槽位。保留同一敌军、场景效果、战术和装备。 */
export function positionTrial(state: Readonly<GameState>, config: DomainConfig, from: number, to: number) {
    const field = lastField(state, config);
    if (!field || from === to || [from, to].some(i => !Number.isInteger(i) || i < 0 || i >= field.formation.length)) return null;
    const formation = field.formation.slice();
    if (!formation[from] && !formation[to]) return null;
    [formation[from], formation[to]] = [formation[to], formation[from]];
    const base = buildNodeBattle(field, config);
    const moved = buildNodeBattle({ ...field, formation }, config);
    if (!base?.allies.length || !moved?.allies.length) return null;
    const side = (battle: BattleInit) => {
        const run = rehearse(battle, []);
        const report = battleReview(battle, run);
        const hit = run.events.find(e => {
            const d = e.data as BattleDamageEventData | undefined;
            return e.type === 'damage' && d && d.amount + d.shieldAbsorbed > 0 &&
                battle.enemies.some(u => u.uid === d.source) && battle.allies.some(u => u.uid === d.target);
        })?.data as BattleDamageEventData | undefined;
        return {
            outcome: run.summary.outcome, hp: run.summary.allyHpPermille / 10, first: report.first,
            hit: battle.allies.find(u => u.uid === hit?.target)?.name, downs: report.downs,
        };
    };
    return { before: side(base), after: side({ ...base, allies: moved.allies }), enemy: base.enemies[0]?.name };
}

/** 用当前方案原有的战术和装备比较。阵法只影响普攻，不改变敌军、能量或技能装配。 */
export function formationTrials(state: Readonly<GameState>, config: DomainConfig, id: string, slots: Array<string | null>, floor?: number) {
    let init: BattleInit | null;
    if (floor !== undefined) {
        const guard = guardRun(config, floor, 0, slots, squadStyle(state, id), state.settlements);
        if (!guard) return null;
        init = buildTowerBattle({ ...state, activeSquadId: id,
            tower: { ...state.tower, floorRun: guard.run, pendingSettlementKey: guard.key } }, config);
    } else {
        const field = lastField(state, config);
        if (!field) return null;
        init = buildNodeBattle({ ...field, activeSquadId: id, formation: slots }, config);
    }
    if (!init?.allies.length) return null;
    const results = styleIds.map(style => {
        const battle = { ...init, allies: init.allies.map(a => ({ ...a, arrayStyle: style })) };
        const run = rehearse(battle, []);
        const { outcome, ticks, allyHpPermille, unitStats } = run.summary;
        const downs = (unitStats ?? []).reduce((n,u) => n + (u.side === 'ally' ? u.downedCount : 0), 0);
        return { style, outcome, ticks, hp: allyHpPermille, downs, report: tacticReport(battle, run.events) };
    });
    return { enemies: init.enemies, results };
}

/** 一键布阵只调本队。原站位也参选，避免把玩家已有的好站位换坏。 */
export function bestDeployment(state: Readonly<GameState>, config: DomainConfig, id: string, floor?: number) {
    const squad = state.squads.find(s => s.id === id);
    if (!squad) return null;
    const units = squad.slots.flatMap(uid => {
        const hero = uid && state.heroes[uid];
        const row = hero && config.heroes.find(h => h.id === hero.heroId);
        if (!uid || !hero || !row) return [];
        const troop = heroTroop(row);
        const order = row.jobId === 'shield' ? 0 : {foot:1, horse:2, plan:3, bow:4}[troop];
        return [{uid, order}];
    });
    if (!units.length) return null;
    const slots: Array<string | null> = squad.slots.map(() => null);
    for (const unit of units.sort((a,b) => a.order - b.order)) {
        const rear = slots.indexOf(null, 3);
        const pos = unit.order >= 3 && rear >= 0 && slots[0] ? rear : slots.indexOf(null);
        slots[pos] = unit.uid;
    }
    const original = squadStyle(state, id);
    const choices = slots.every((uid,i) => uid === squad.slots[i]) ? [slots] : [squad.slots, slots];
    const scores = choices.flatMap(team => (formationTrials(state, config, id, team, floor)?.results ?? [])
        .map(result => ({ ...result, slots:team })));
    if (floor !== undefined && !scores.length) return null;
    const rank = {win:0, timeout:1, lose:2};
    scores.sort((a,b) => rank[a.outcome] - rank[b.outcome] || a.downs - b.downs || b.hp - a.hp ||
        (a.outcome === 'win' ? a.ticks - b.ticks : b.ticks - a.ticks) || Number(b.style === original) - Number(a.style === original));
    const fallback: ArrayStyle = units.filter(u => u.order === 4).length >= 2 ? 'wing' : 'scale';
    // QX3-a：复用同一次评分给理由。胜优先于超时和败，再比倒地少、余血高，胜局取更快，未胜取撑得更久
    // ——与上面 sort 同一口径；无可比数据只讲站位原则。
    const styleNames: Record<ArrayStyle, string> = { plain: '平阵', scale: '鱼鳞', arrow: '锋矢', wing: '雁行' };
    const best = scores[0];
    if (!best) {
        return { slots, style: fallback, reason: '暂无比试数据，按职业站位原则排布（盾/枪在前，弓/谋在后）' };
    }
    const baseEntry = scores.find(s => s.slots === squad.slots || s.slots.every((uid, i) => uid === squad.slots[i]));
    const parts: string[] = [];
    if (best.slots.every((uid, i) => uid === squad.slots[i])) {
        parts.push('原站位保留');
    } else {
        const moved: string[] = [];
        for (let i = 0; i < best.slots.length; i += 1) {
            const uid = best.slots[i];
            if (!uid || uid === squad.slots[i]) continue;
            const name = config.heroes.find(h => h.id === state.heroes[uid]?.heroId)?.name ?? uid;
            const was = squad.slots.indexOf(uid);
            const zone = (from: number, to: number) =>
                from < 3 !== to < 3 ? (to < 3 ? `${name}移前排` : `${name}移后排`) : null;
            const text = was >= 0 ? zone(was, i) : `${name}入阵${i < 3 ? '前排' : '后排'}`;
            if (text) moved.push(text);
        }
        if (moved.length) parts.push(moved.slice(0, 2).join('、'));
        else parts.push('微调站位');
    }
    if (baseEntry && baseEntry !== best) {
        const better = rank[best.outcome] < rank[baseEntry.outcome] ? '由' + ({win:'胜',timeout:'超时',lose:'败'} as Record<string, string>)[baseEntry.outcome]
            + '转' + ({win:'胜',timeout:'超时',lose:'败'} as Record<string, string>)[best.outcome]
            : best.downs < baseEntry.downs ? `倒地 ${baseEntry.downs}→${best.downs}`
            : best.hp > baseEntry.hp ? `余血 ${Math.round(baseEntry.hp / 10)}%→${Math.round(best.hp / 10)}%`
            : best.outcome === 'win' && best.ticks < baseEntry.ticks ? `更快（${Math.round(baseEntry.ticks / config.balance.tickRate * 10) / 10}s→${Math.round(best.ticks / config.balance.tickRate * 10) / 10}s）`
            : '撑得更久';
        parts.push(`${better}`);
    }
    parts.push(`阵法 ${styleNames[best.style]}`);
    const reason = parts.join(' · ');
    return { slots: best.slots ?? slots, style: best.style ?? fallback, reason };
}
