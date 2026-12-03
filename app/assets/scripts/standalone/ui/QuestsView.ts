import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, Palette, rect } from '../../ui/Ui';

type Group = 'quest' | 'collection';
const CATEGORIES = ['hero', 'skill', 'equipment', 'enemy', 'map'] as const;

/** 任务与图鉴页（P3-5）：主线目标、一次性任务、五类图鉴，无日常打卡。 */
export class QuestsView extends SgPage {
    private group: Group = 'quest';
    private category: (typeof CATEGORIES)[number] = 'hero';
    private notice = '';

    protected renderContent(): void {
        const content = this.beginRender('任务与图鉴');
        const quest = button(content, '任务', 200, 50, -110, PAGE_TOP + 10, () => {
            this.group = 'quest'; this.render();
        }, this.group === 'quest' ? Palette.accent : Palette.panelLight, 22);
        const collection = button(content, '图鉴', 200, 50, 110, PAGE_TOP + 10, () => {
            this.group = 'collection'; this.render();
        }, this.group === 'collection' ? Palette.accent : Palette.panelLight, 22);
        this.skinNode(quest, 'btn-normal');
        this.skinNode(collection, 'btn-normal');
        let y = PAGE_TOP - 60;
        if (this.notice) { label(content, this.notice, 20, Palette.heal, -320, y); y -= 42; }
        if (this.group === 'quest') this.renderQuests(content, y);
        else this.renderCollection(content, y);
    }

    private renderQuests(parent: Node, y0: number): void {
        const { session } = this.params;
        const state = session.state;
        const mainDone = !!state.maps['map-01']?.firstCleared;
        const goals = [
            { id: 'quest-recruit', name: '招募一名武将', done: Object.keys(state.heroes).length > 4 },
            { id: 'quest-forge', name: '打造一件装备', done: Object.keys(state.items).length > 0 },
            { id: 'quest-boss', name: '击败张角', done: mainDone },
            { id: 'quest-tower', name: '挑战试炼塔第 1 层', done: state.tower.maxCleared > 0 },
        ];
        label(parent, `当前主目标：${goals.find((g) => !g.done)?.name ?? '全部完成，继续探索与养成'}`, 24, Palette.gold, -320, y0);
        let y = y0 - 56;
        for (const goal of goals) {
            rect(parent, 690, 92, Palette.panel, 0, y);
            const completed = state.quests.completed.includes(goal.id);
            const claimed = state.quests.claimed.includes(goal.id);
            label(parent, `${goal.name} · ${claimed ? '已领取' : completed ? '可领取' : goal.done ? '可完成' : '进行中'}`,
                22, completed ? Palette.heal : Palette.text, -320, y + 22);
            label(parent, '一次性任务 · 完成奖励：银两 100 / 精铁 10（可补领）', 19, Palette.dim, -320, y - 10);
            const btn = button(parent, claimed ? '已领取' : completed ? '领奖' : goal.done ? '完成' : '未完成', 120, 42, 270, y,
                () => {
                    const r = !completed ? session.completeQuest(goal.id) : session.claimQuest(goal.id);
                    this.notice = r.ok ? '任务状态已更新' : `操作失败：${r.message}`;
                    this.render();
                }, completed && !claimed ? Palette.accent : Palette.panelLight, 19);
            this.skinNode(btn, 'btn-normal');
            y -= 102;
        }
    }

    private renderCollection(parent: Node, y0: number): void {
        let y = y0;
        let x = -330;
        for (const cat of CATEGORIES) {
            const btn = button(parent, cat, 124, 44, x, y, () => { this.category = cat; this.render(); },
                this.category === cat ? Palette.accent : Palette.panelLight, 19);
            this.skinNode(btn, 'btn-normal');
            x += 134;
        }
        y -= 64;
        const { session, config } = this.params;
        const entries: Array<{ id: string; name: string; source: string }> = [];
        if (this.category === 'hero') {
            for (const hero of config.heroes.slice(0, 12)) {
                entries.push({ id: hero.id, name: hero.name, source: hero.acquire === 'initial' ? '初始武将' : `${hero.requiredTavernLevel} 级酒馆` });
            }
        } else if (this.category === 'equipment') {
            for (const row of config.equipment.slice(0, 12)) {
                entries.push({ id: row.id, name: row.name, source: config.maps.find((m) => m.id === row.sourceMapId)?.name ?? row.sourceMapId });
            }
        } else if (this.category === 'enemy') {
            for (const row of config.enemies.slice(0, 12)) entries.push({ id: row.id, name: row.name, source: '探索遭遇' });
        } else if (this.category === 'map') {
            for (const row of config.maps) entries.push({ id: row.id, name: row.name, source: '探索地图' });
        } else {
            for (const row of config.skills.slice(0, 12)) entries.push({ id: row.id, name: row.name, source: '武将技能 / 职业分支' });
        }
        for (const entry of entries.slice(0, 9)) {
            const key = `${this.category}:${entry.id}`;
            const found = session.state.collection.discovered.includes(key);
            rect(parent, 690, 62, Palette.panel, 0, y);
            label(parent, found ? `${entry.name} · 已发现` : `${entry.name} · 未发现（线索：${entry.source}）`,
                20, found ? Palette.heal : Palette.dim, -320, y);
            y -= 70;
        }
    }
}
