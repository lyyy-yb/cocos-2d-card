import type { Decree, EstateDraft, EstatePlan, EstatePriority, GameSession, Result, ProductionResult } from '../domain';

export const buildings = ['workshop', 'manor', 'warehouse', 'tavern'] as const;
export const resources = ['silver', 'wood', 'iron', 'food'] as const;
export const priorityNames = {
    workshop: '工坊', manor: '庄园', warehouse: '仓库', tavern: '酒馆',
    silver: '银两', wood: '木材', iron: '精铁', food: '备战粮食', balanced: '全城均衡', tracked: '追踪装备',
};

export function entryPriority(session: GameSession, requested?: string): EstatePriority {
    if (requested && Object.prototype.hasOwnProperty.call(priorityNames, requested)) return requested as EstatePriority;
    const tracked = session.getTrackedGoalView();
    if (tracked && !tracked.done) return 'tracked';
    if (session.state.maps['map-02']?.firstCleared && session.state.buildings.workshop < 2) return 'workshop';
    return 'balanced';
}

// 只比较会影响这笔决策的内容，避免与目标无关的自然增长阻止颁行。
function decision(plan: EstatePlan): string {
    const { preview, draft, priority, name, blocked, shortage } = plan;
    return JSON.stringify([priority, name, blocked, plan.needsCollection, shortage, draft, preview.supply,
        preview.cities.map(c => [c.cleared, c.decree]), preview.lines.map(l => [l.before, l.after])]);
}

/** 生命周期限于本次进入分城；自动方案可以撤回到上一份手动草案。 */
export class EstatePlanner {
    draft: EstateDraft = {};
    private previous?: EstateDraft;
    private suggested?: string;
    private priority: EstatePriority;
    hours: 1 | 8 = 8;

    constructor(private session: GameSession, priority: EstatePriority) {
        this.priority = priority;
    }

    get focus(): EstatePriority { return this.priority; }
    get automatic(): boolean { return !!this.suggested; }

    select(priority: EstatePriority): void {
        if (priority === this.priority) return;
        if (this.automatic) this.undo();
        else this.previous = undefined;
        this.priority = priority;
    }

    preview() { return this.session.planEstates(this.focus, this.hours, this.draft); }

    edit(id: string, mode: Decree): void {
        this.suggested = undefined;
        if ((this.session.state.maps[id]?.decree ?? 'balanced') === mode) delete this.draft[id];
        else this.draft[id] = mode;
    }

    undo(): void {
        this.draft = this.previous ?? {};
        this.previous = undefined;
        this.suggested = undefined;
    }

    recommend(): string {
        const result = this.session.planEstates(this.focus, this.hours);
        if (!result.ok) return result.message;
        const plan = result.value;
        if (plan.blocked) return plan.blocked;
        if (!plan.preview.changes) {
            const wait = plan.preview.supply?.current;
            if (wait === 0) return '材料已备齐，无需调配';
            if (wait === 'source') return '缺少可生产的来源，请先通过探索补齐';
            if (wait === 'capacity') return '仓容不足，请先升级仓库';
            if (wait === 'limit') return '一次离线无法备齐，请分次收取或升级仓库';
            return this.focus === 'balanced' ? '已收复的分城均为均衡' : '维持当前政令即可，调配不能再加快';
        }
        this.previous ??= { ...this.draft };
        this.draft = plan.draft;
        this.suggested = decision(plan);
        return '';
    }

    apply(shown: EstatePlan): Result<ProductionResult> {
        const fresh = this.automatic ? this.session.planEstates(this.focus, this.hours) : this.preview();
        if (!fresh.ok) return fresh;
        const next = decision(fresh.value);
        if (!fresh.value.preview.changes || next !== decision(shown) || (this.suggested && next !== this.suggested)) {
            if (this.automatic) this.undo();
            return { ok: false, code: 'INVALID_STATE', message: '备料或政令有变化，请重新查看后确认' };
        }
        const result = this.session.issueDecrees(fresh.value.draft);
        if (result.ok) { this.previous = undefined; this.undo(); }
        return result;
    }
}
