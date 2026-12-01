import { Label, Node } from 'cc';
import { SgPage, PAGE_TOP, PAGE_STEP } from './page';
import { button, label, make, Palette, rect } from '../../ui/Ui';
import type { HeroState, GameState } from '../domain';

/**
 * 编队页（full 层）：4 个上阵位、一键编队、英雄详情（等级、装备槽）。
 */
export class FormationView extends SgPage {
    private detail: Node | null = null;
    private selected: string | null = null;

    protected render(): void {
        const content = this.beginRender('编队');
        this.detail = null;
        this.renderParty(content, PAGE_TOP);
    }

    private renderParty(parent: Node, y0: number): void {
        const { session, config } = this.params;
        const state = session.state;
        const classes = config.classes;
        const heroName = (heroId: string) => config.heroes.find((h) => h.id === heroId)?.name ?? heroId;
        const className = (classId: string) => classes.find((c) => c.id === classId)?.name ?? classId;

        label(parent, '上阵（最多 4 人，同一英雄不重复）', 26, Palette.dim, 0, y0);
        let y = y0 - 70;
        state.formation.forEach((uid, slot) => {
            const hero = uid ? state.heroes[uid] : null;
            const slotRow = rect(parent, 690, 88, Palette.panel, 0, y);
            this.skinNode(slotRow, 'panel-main');
            label(parent, `${slot < 2 ? '前' : '后'}${slot % 2 + 1}`, 24, Palette.dim, -300, y);
            if (hero) {
                label(parent, heroName(hero.heroId), 28, Palette.gold, -210, y + 12);
                label(parent, `Lv ${hero.level} · ${className(config.heroes.find((h) => h.id === hero.heroId)?.classId ?? '')}`, 22, Palette.text, -210, y - 20);
                const detailBtn = button(parent, '详情', 110, 52, 240, y, () => {
                    this.selected = uid;
                    this.renderDetail(y0 - 460);
                }, Palette.panelLight, 24);
                this.skinNode(detailBtn, 'btn-normal');
            } else {
                label(parent, '空位', 26, Palette.dim, -210, y);
                const pickBtn = button(parent, '上阵', 110, 52, 240, y, () => {
                    this.selected = null;
                    this.renderDetail(y0 - 460);
                }, Palette.panelLight, 24);
                this.skinNode(pickBtn, 'btn-normal');
            }
            y -= 100;
        });

        const autoBtn = button(parent, '一键编队（按战力自动站位）', 640, 60, 0, y - 10, () => {
            const r = this.params.session.autoFormation();
            this.params.audio.sfx(r.ok ? 'click' : 'click');
            if (!r.ok) {
                this.failToast(r, '编队');
            }
            this.render();
        }, Palette.accent);
        this.skinNode(autoBtn, 'btn-primary');
    }

    /** 详情区：选中英雄显示属性与装备槽；选空位显示可上阵英雄列表。 */
    private renderDetail(y0: number): void {
        const { session, config } = this.params;
        const state = session.state;
        if (this.detail) {
            this.detail.removeFromParent();
            this.detail.destroy();
        }
        const detail = make('detail', this.content!, 690, 900, 0, y0 + 450);
        this.detail = detail;
        const heroName = (heroId: string) => config.heroes.find((h) => h.id === heroId)?.name ?? heroId;

        const selectedUid = this.selected;
        const hero = selectedUid ? state.heroes[selectedUid] : null;
        if (!hero) {
            // 空位：列出未上阵英雄
            label(detail, '未上阵英雄（点选上阵）', 26, Palette.dim, 0, PAGE_TOP);
            let y = PAGE_TOP - 60;
            const onField = new Set(state.formation.filter((u): u is string => u !== null));
            for (const h of Object.values(state.heroes)) {
                if (onField.has(h.uid)) continue;
                const benchRow = rect(detail, 690, 72, Palette.panel, 0, y);
                this.skinNode(benchRow, 'panel-main');
                label(detail, `${heroName(h.heroId)}  Lv ${h.level}`, 26, Palette.gold, -280, y);
                const benchBtn = button(detail, '上阵', 110, 48, 250, y, () => {
                    const slots = state.formation.slice();
                    const idx = slots.indexOf(null);
                    if (idx < 0) { this.replaceWeakest(slots, h.uid); } else { slots[idx] = h.uid; }
                    const r = session.setFormation(slots);
                    if (!r.ok) { this.failToast(r, '编队'); }
                    this.render();
                }, Palette.accent, 24);
                this.skinNode(benchBtn, 'btn-primary');
                y -= 84;
            }
            if (y >= PAGE_TOP - 60) {
                label(detail, '没有空闲英雄，先去酒馆招募。', 24, Palette.dim, 0, y - 10);
            }
            return;
        }

        // 英雄详情
        const row = config.heroes.find((h) => h.id === hero.heroId)!;
        const stats = heroStatsOf(state, config, hero);
        label(detail, `${heroName(hero.heroId)}  Lv ${hero.level}`, 30, Palette.gold, -280, PAGE_TOP);
        label(detail, `经验 ${hero.exp} · 进阶 ${hero.promotion} 阶`, 22, Palette.dim, -280, PAGE_TOP - 40);
        label(detail, `生命 ${stats.hp} · 攻击 ${stats.atk} · 防御 ${stats.def} · 速度 ${stats.spd}`, 24, Palette.text, -280, PAGE_TOP - 78);
        button(detail, '升级提示：英雄经验在探索胜利后获得', 640, 44, 0, PAGE_TOP - 130, () => { }, Palette.bg, 20);

        // 进阶
        const promote = session.promoteHero;
        const costView = session.costOf('promote', hero.uid);
        const promoteLabel = costView.ok
            ? `进阶（银两 ${costView.value.cost.silver ?? 0} · 精铁 ${costView.value.cost.iron ?? 0} · 蓝图 ${costView.value.cost.blueprint ?? 0}）`
            : '进阶';
        const promoteBtn = button(detail, promoteLabel, 640, 56, 0, PAGE_TOP - 190, () => {
            const r = promote(hero.uid);
            this.params.audio.sfx(r.ok ? 'victory' : 'click');
            if (!r.ok) { this.failToast(r, '进阶'); }
            this.render();
        }, Palette.panelLight, 24);
        this.skinNode(promoteBtn, 'btn-normal');

        // 装备槽
        label(detail, '装备（穿戴后立即生效）', 26, Palette.dim, -280, PAGE_TOP - 250);
        let y = PAGE_TOP - 300;
        for (const slot of ['weapon', 'armor', 'seal'] as const) {
            const slotName = { weapon: '武器', armor: '铠甲', seal: '军印' }[slot];
            const itemUid = hero.equipment[slot];
            const item = itemUid ? state.items[itemUid] : null;
            const itemRow = item
                ? `${slotName}：${config.equipment.find((e) => e.id === item.blueprintId)?.name ?? item.blueprintId} +${item.enhanceLevel}`
                : `${slotName}：空`;
            const slotRow = rect(detail, 690, 72, Palette.panel, 0, y);
            this.skinNode(slotRow, 'panel-main');
            label(detail, itemRow, 24, item ? Palette.text : Palette.dim, -280, y);
            if (item) {
                const off = button(detail, '卸下', 100, 44, 260, y, () => {
                    const r = session.unequipItem(hero.uid, slot);
                    if (!r.ok) { this.failToast(r, '卸下'); }
                    this.render();
                }, Palette.panelLight, 22);
                this.skinNode(off, 'btn-normal');
            }
            y -= 84;
        }

        // 背包：未穿戴的装备可穿到该英雄
        label(detail, '背包（点选穿戴到该英雄）', 26, Palette.dim, -280, y - 10);
        y -= 60;
        const equipped = new Set(Object.values(state.heroes).flatMap((h) => Object.values(h.equipment)));
        let found = false;
        for (const item of Object.values(state.items)) {
            if (equipped.has(item.uid)) continue;
            const row2 = config.equipment.find((e) => e.id === item.blueprintId);
            if (!row2) continue;
            found = true;
            const bagRow = rect(detail, 690, 72, Palette.panel, 0, y);
            this.skinNode(bagRow, 'panel-main');
            label(detail, `${row2.name} +${item.enhanceLevel}（${slotNameOf(row2.slot)}）`, 24, Palette.text, -280, y);
            const wear = button(detail, '穿戴', 110, 48, 250, y, () => {
                const r = session.equipItem(hero.uid, item.uid);
                this.params.audio.sfx(r.ok ? 'material' : 'click');
                if (!r.ok) { this.failToast(r, '穿戴'); }
                this.render();
            }, Palette.accent, 24);
            this.skinNode(wear, 'btn-primary');
            y -= 84;
        }
        if (!found) {
            label(detail, '背包里没有空闲装备，去工坊锻造。', 24, Palette.dim, -280, y - 10);
        }
    }

    private replaceWeakest(slots: Array<string | null>, uid: string): void {
        // 满员时替换等级最低的一位（简单代理：等级最低≈战力最低）
        let weakestIdx = -1;
        let weakestLevel = Number.MAX_SAFE_INTEGER;
        slots.forEach((slotUid, idx) => {
            if (!slotUid) return;
            const level = this.params.session.state.heroes[slotUid]?.level ?? 0;
            if (level < weakestLevel) { weakestLevel = level; weakestIdx = idx; }
        });
        if (weakestIdx >= 0) slots[weakestIdx] = uid;
    }

    /** 兜底：详情区删除后置空。 */
    protected onDestroy(): void {
        this.detail = null;
    }
}

function heroStatsOf(state: GameState, config: import('../domain').DomainConfig, hero: HeroState) {
    // 与领域层 heroStats 相同的公式（展示用）；数值以领域层为准
    const row = config.heroes.find((h) => h.id === hero.heroId)!;
    const bonus = config.progression.slice().sort((a, b) => a.level - b.level)
        .slice(0, hero.promotion).reduce((sum, p) => sum + p.statBonusPermille, 0);
    const factor = (v: number) => Math.floor(v * (1000 + bonus) / 1000);
    return {
        hp: factor(row.base.hp + row.growth.hp * (hero.level - 1)),
        atk: factor(row.base.atk + row.growth.atk * (hero.level - 1)),
        def: factor(row.base.def + row.growth.def * (hero.level - 1)),
        spd: factor(row.base.spd + row.growth.spd * (hero.level - 1)),
    };
}

function slotNameOf(slot: string): string {
    return ({ weapon: '武器', armor: '铠甲', seal: '军印' } as Record<string, string>)[slot] ?? slot;
}
