/**
 * 「出征记」只读派生：只列存档与配置里能核实的事实。
 *
 * 不新增存档字段、不写回、不发奖。没有记录的决定留空，不从日志推断玩家意图。
 */
import type { DomainConfig } from './config';
import type { GameState, GridLogEntry } from './types';

export interface ChronicleMapEntry {
    mapId: string;
    name: string;
    cleared: boolean;
    bestScore: number;
    bestRounds: number;
    note: string;
}

export interface ChronicleDecision {
    seq: number;
    kind: GridLogEntry['kind'];
    text: string;
}

export interface CampaignChronicleView {
    complete: boolean;
    clearedCount: number;
    totalMaps: number;
    /** 当前编队（不是历史快照）：只显示当前还在队列中的武将名。 */
    squad: string[];
    squadNote: string;
    /** 当前战术规则摘要：技能名 → 模式，只列已保存的规则。 */
    tactics: Array<{ hero: string; skill: string; mode: string }>;
    tacticsNote: string;
    maps: ChronicleMapEntry[];
    towerMaxCleared: number;
    towerNote: string;
    decisions: ChronicleDecision[];
    decisionsNote: string;
}

const MODE_NAMES: Record<string, string> = { always: '始终', off: '关闭' };

function tacticSummary(tactic: { mode?: string; healThresholdPermille?: number; healOnly?: boolean; target?: string }): string {
    const parts: string[] = [MODE_NAMES[tactic.mode ?? ''] ?? '默认'];
    if (tactic.healThresholdPermille !== undefined) parts.push(`治疗阈值 ${tactic.healThresholdPermille}‰`);
    if (tactic.healOnly) parts.push('只治疗');
    if (tactic.target) parts.push(`目标 ${tactic.target}`);
    return parts.join(' · ');
}

/** 机关、回城与战斗类记录才进「关键决定」；移动和资源流水不算决定。 */
const DECISION_KINDS = new Set<GridLogEntry['kind']>(['battle', 'return', 'config']);

export function campaignChronicleView(state: Readonly<GameState>, config: DomainConfig): CampaignChronicleView {
    const maps = config.maps.slice().sort((a, b) => a.order - b.order);
    const heroName = (uid: string | null | undefined): string => {
        if (!uid) return '';
        const hero = state.heroes[uid];
        if (!hero) return '';
        return config.heroes.find((row) => row.id === hero.heroId)?.name ?? hero.heroId;
    };
    const squad = state.formation.map(heroName).filter((name) => !!name);
    const skillName = (id: string) => config.skills.find((row) => row.id === id)?.name ?? id;
    const tactics: CampaignChronicleView['tactics'] = [];
    for (const uid of state.formation) {
        if (!uid) continue;
        const rules = state.squads.find((s) => s.id === state.activeSquadId)?.tactics?.[uid]
            ?? state.heroes[uid]?.tactics;
        if (!rules) continue;
        for (const [skillId, tactic] of Object.entries(rules)) {
            tactics.push({ hero: heroName(uid), skill: skillName(skillId), mode: tacticSummary(tactic) });
        }
    }
    const decisions = (state.gridLog ?? [])
        .filter((entry) => DECISION_KINDS.has(entry.kind))
        .slice(-12)
        .map((entry) => ({ seq: entry.seq, kind: entry.kind, text: entry.text }));
    const cleared = maps.filter((map) => state.maps[map.id]?.firstCleared).length;
    return {
        complete: !!state.maps[maps[maps.length - 1]?.id ?? '']?.firstCleared,
        clearedCount: cleared,
        totalMaps: maps.length,
        squad,
        squadNote: squad.length ? '当前编队（不是通关时的历史快照）' : '当前没有出战武将',
        tactics,
        tacticsNote: tactics.length ? '当前已保存的战术规则' : '没有已保存的战术规则',
        maps: maps.map((map) => {
            const record = state.maps[map.id];
            return {
                mapId: map.id,
                name: map.name,
                cleared: !!record?.firstCleared,
                bestScore: record?.bestScore ?? 0,
                bestRounds: record?.bestRounds ?? 0,
                note: record?.firstCleared ? `最高分 ${record.bestScore} · 最佳 ${record.bestRounds} 回合` : '未首通',
            };
        }),
        towerMaxCleared: state.tower.maxCleared,
        towerNote: state.tower.maxCleared > 0 ? `试炼塔已通到第 ${state.tower.maxCleared} 层` : '尚未通关试炼塔',
        decisions,
        decisionsNote: decisions.length ? '以下为本地验收记录中真实发生的战斗、回城与配置变化' : '没有可核实的记录',
    };
}
