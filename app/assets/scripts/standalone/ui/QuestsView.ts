import { showPortraitGallery } from './portraitGallery';
import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, labelLeft, Palette, rect } from '../../ui/Ui';

type Group = 'quest' | 'collection';
const CATEGORIES = ['hero', 'skill', 'equipment', 'enemy', 'map'] as const;

/** 任务与图鉴页（P3-5）：主线目标、一次性任务、五类图鉴，无日常打卡。 */
export class QuestsView extends SgPage {
    private group: Group = 'quest';
    private category: (typeof CATEGORIES)[number] = 'hero';
    private notice = '';

    protected renderContent(): void {
        const content = this.beginRender('任务与图鉴', 'bg-quests-desk');
        const quest = button(content, '任务', 200, 50, -110, PAGE_TOP + 10, () => {
            this.group = 'quest'; this.render();
        }, this.group === 'quest' ? Palette.accent : Palette.panelLight, 22);
        const collection = button(content, '图鉴', 200, 50, 110, PAGE_TOP + 10, () => {
            this.group = 'collection'; this.render();
        }, this.group === 'collection' ? Palette.accent : Palette.panelLight, 22);
        this.skinNode(quest, this.group === 'quest' ? 'btn-primary' : 'btn-normal');
        this.skinNode(collection, this.group === 'collection' ? 'btn-primary' : 'btn-normal');
        let y = PAGE_TOP - 60;
        if (this.notice) { labelLeft(content, this.notice, 640, 20, Palette.heal, -320, y); y -= 42; }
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
        labelLeft(parent, `当前主目标：${goals.find((g) => !g.done)?.name ?? '全部完成，继续探索与养成'}`, 640, 24, Palette.gold, -320, y0);
        let y = y0 - 56;
        for (const goal of goals) {
            const card = rect(parent, 690, 92, Palette.panel, 0, y);
            this.skinNode(card, 'panel-main');
            const completed = state.quests.completed.includes(goal.id);
            const claimed = state.quests.claimed.includes(goal.id);
            labelLeft(parent, `${goal.name}`, 500, 22, completed ? Palette.heal : Palette.text, -320, y + 22);
            labelLeft(parent, '奖励　银两 100 · 精铁 10', 500, 19, Palette.dim, -320, y - 10);
            if (claimed || (!completed && !goal.done)) {
                labelLeft(parent, claimed ? '已领取' : '进行中', 100, 19, Palette.dim, 225, y);
                y -= 102;
                continue;
            }
            const btn = button(parent, completed ? '领奖' : '完成', 120, 48, 270, y,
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
        let x = -268;
        for (const cat of CATEGORIES) {
            const btn = button(parent, ({ hero: '武将', skill: '技能', equipment: '装备', enemy: '敌军', map: '舆图' })[cat], 124, 44, x, y, () => { this.category = cat; this.render(); },
                this.category === cat ? Palette.accent : Palette.panelLight, 19);
            this.skinNode(btn, 'btn-normal');
            x += 134;
        }
        y -= 64;
        const { session, config } = this.params;
        if (this.category === 'map') {
            this.renderCampaign(parent, y);
            return;
        }
        const entries: Array<{ id: string; name: string; source: string }> = [];
        if (this.category === 'hero') {
            const gallery = button(parent, '展开武将画卷', 320, 54, 0, y, () =>
                showPortraitGallery(this.root, config, undefined, this.params.session.state.settings.reduceMotion), Palette.accent, 23);
            this.skinNode(gallery, 'btn-primary');
            y -= 68;
            for (const hero of config.heroes) {
                entries.push({ id: hero.id, name: hero.name, source: hero.acquire === 'initial' ? '初始武将' : `${hero.requiredTavernLevel} 级酒馆` });
            }
        } else if (this.category === 'equipment') {
            for (const row of config.equipment) {
                entries.push({ id: row.id, name: row.name, source: config.maps.find((m) => m.id === row.sourceMapId)?.name ?? row.sourceMapId });
            }
        } else if (this.category === 'enemy') {
            for (const row of config.enemies) entries.push({ id: row.id, name: row.name, source: '探索遭遇' });
        } else {
            for (const row of config.skills) entries.push({ id: row.id, name: row.name, source: '武将技能 / 职业分支' });
        }
        for (const entry of entries) {
            const key = `${this.category}:${entry.id}`;
            const found = session.state.collection.discovered.includes(key);
            const card = rect(parent, 690, 62, Palette.panel, 0, y);
            this.skinNode(card, 'panel-main');
            labelLeft(parent, found ? `${entry.name} · 已发现` : `${entry.name} · 未发现（线索：${entry.source}）`, 640, 20, found ? Palette.heal : Palette.dim, -320, y);
            y -= 70;
        }
    }

    private renderCampaign(parent: Node, y: number): void {
        const { session, config, nav } = this.params;
        const progress = session.state.maps;
        const maps = config.maps.slice().sort((a, b) => a.order - b.order);
        const cleared = maps.filter((map) => progress[map.id]?.firstCleared).length;
        labelLeft(parent, cleared === maps.length ? '战役全部通关' : `战役进度 ${cleared}/${maps.length}`,
            640, 24, Palette.gold, -320, y);
        y -= 52;
        for (const map of maps) {
            const record = progress[map.id];
            const status = record?.firstCleared ? '已通关' : record?.unlocked ? '可出征' : '未解锁';
            const knownRelics = config.equipment.filter((item) => item.unique && item.sourceMapId === map.id
                && Object.values(session.state.items).some((owned) => owned.blueprintId === item.id));
            rect(parent, 690, 94, Palette.panel, 0, y);
            labelLeft(parent, `${map.name} · ${status}`, 640, 22, record?.firstCleared ? Palette.heal : Palette.text, -320, y + 22);
            if (record?.bestRounds) {
                labelLeft(parent, `最佳 ${record.bestRounds} 回合`, 640, 19, Palette.dim, -320, y - 7);
            }
            if (knownRelics.length > 0) {
                labelLeft(parent, knownRelics.map((item) => item.name).join(' · '), 640, 19, Palette.dim, -320, y - 31);
            }
            y -= 106;
        }
        const explore = button(parent, '打开探索', 220, 50, 0, y, () => nav.openExpedition(), Palette.panelLight, 22);
        this.skinNode(explore, 'btn-normal');
    }
}
