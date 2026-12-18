import { heroWeaponName } from '../domain/weaponRules';
/**
 * 武将名册的筛选与页面会话状态。
 *
 * <p>这里不依赖 cc：筛选结果可在 Node 下单测。页面状态按 GameSession 弱引用保存，
 * 进详情再返回还在，重开会话自然失效，不写存档也不参与战斗结算。
 */
import type { DomainConfig, DomainHero } from '../domain/config';
import { heroJobs, jobIds } from '../contract/heroJobs';
import type { GameSession, GameState } from '../domain';

export function rosterMatch(row: DomainHero, input: string, config?: DomainConfig): boolean {
    const job = heroJobs[row.jobId];
    return [row.name, row.weaponForm, job.name, job.job, config ? heroWeaponName(config, row) : row.weaponTitle ?? ''].some(t => t.includes(input.trim()));
}

/** 每页 8 人：两列四行，与现有名册卡面一致。 */
export const ROSTER_PAGE_SIZE = 8;

export interface RosterFilter {
    /** 武将姓名（包含匹配；空串表示不过滤）。 */
    name: string;
    /** 阵营 id；空串表示全部。 */
    camp: string;
    /** 职业 id；空串表示全部。 */
    classId: string;
    /** 资质档位 1～5；0 表示全部。 */
    aptitude: number;
    /** 出战状态。 */
    onField: 'all' | 'yes' | 'no';
}

export interface RosterEntry {
    uid: string;
    heroId: string;
    name: string;
    level: number;
    aptitudeTier: number;
    onField: boolean;
}

export interface RosterUiState {
    /** 已应用的筛选。 */
    filter: RosterFilter;
    /** 输入框里的草稿；点「查找」才写入 filter.name，避免逐字重画打断输入法。 */
    nameDraft: string;
    pageIndex: number;
}

export function emptyRosterFilter(): RosterFilter {
    return { name: '', camp: '', classId: '', aptitude: 0, onField: 'all' };
}

/**
 * 按筛选条件返回已拥有武将，顺序沿用名册原口径：已出战者按站位排前，同级按等级降序。
 * 配置缺行的武将不显示，避免页面上出现没有姓名和画像的空格。
 */
export function filterRosterHeroes(config: DomainConfig, state: GameState, filter: RosterFilter): RosterEntry[] {
    const name = filter.name.trim();
    const entries: RosterEntry[] = [];
    for (const hero of Object.values(state.heroes) as Array<{ uid: string; heroId: string; level: number; aptitudeTier?: number }>) {
        const row = config.heroes.find((h) => h.id === hero.heroId);
        if (!row) continue;
        const onField = state.formation.indexOf(hero.uid) >= 0;
        if (name && !rosterMatch(row, name, config)) continue;
        if (filter.camp && row.camp !== filter.camp) continue;
        if (filter.classId && row.jobId !== filter.classId) continue;
        if (filter.aptitude && (hero.aptitudeTier ?? 1) !== filter.aptitude) continue;
        if (filter.onField === 'yes' && !onField) continue;
        if (filter.onField === 'no' && onField) continue;
        entries.push({
            uid: hero.uid,
            heroId: hero.heroId,
            name: row.name,
            level: hero.level,
            aptitudeTier: hero.aptitudeTier ?? 1,
            onField,
        });
    }
    entries.sort((a, b) => {
        const first = state.formation.indexOf(a.uid);
        const second = state.formation.indexOf(b.uid);
        return (first < 0 ? Infinity : first) - (second < 0 ? Infinity : second) || b.level - a.level;
    });
    return entries;
}

/** 名册可选阵营：来自配置去重，空串表示「全部」。 */
export function rosterCampOptions(config: DomainConfig): string[] {
    const camps = new Set<string>();
    for (const hero of config.heroes) {
        if (hero.camp) camps.add(hero.camp);
    }
    return ['', ...Array.from(camps).sort()];
}

/** 名册可选职业：按兵器职业排列，空串表示「全部」。 */
export function rosterClassOptions(config: DomainConfig): string[] {
    return ['', ...jobIds.filter(id => config.heroes.some(h => h.jobId === id))];
}

const states = new WeakMap<GameSession, RosterUiState>();

/** 取（必要时初始化）某个会话的名册页面状态。 */
export function rosterUiState(session: GameSession): RosterUiState {
    let state = states.get(session);
    if (!state) {
        state = { filter: emptyRosterFilter(), nameDraft: '', pageIndex: 0 };
        states.set(session, state);
    }
    return state;
}

/** 「重置筛选」：姓名草稿、四项筛选和页码一起回到初始值。 */
export function resetRosterUi(session: GameSession): void {
    states.set(session, { filter: emptyRosterFilter(), nameDraft: '', pageIndex: 0 });
}

/** 详情切人后同步名册页码，返回时当前武将就在可见页。 */
export function syncRosterPageToUid(session: GameSession, uid: string, uids: readonly string[]): void {
    const index = uids.indexOf(uid);
    if (index < 0) return;
    rosterUiState(session).pageIndex = Math.floor(index / ROSTER_PAGE_SIZE);
}

/** 页码夹在合法区间；筛选后条目变少时不会停在空白页。 */
export function clampRosterPage(state: RosterUiState, total: number): number {
    const count = Math.max(1, Math.ceil(total / ROSTER_PAGE_SIZE));
    state.pageIndex = Math.min(Math.max(0, state.pageIndex), count - 1);
    return state.pageIndex;
}
