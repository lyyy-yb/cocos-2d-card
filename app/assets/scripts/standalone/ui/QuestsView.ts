import { showPortraitGallery } from './portraitGallery';
import { campaignAction, sourceLabelFor } from '../domain/unlock';
import { Node } from 'cc';
import { SgPage, PAGE_TOP, ROUTE } from './page';
import { openCampaignAction } from './actionHints';
import { button, labelLeft, Palette, panel } from '../../ui/Ui';
import { inkTab } from './inkstyle';
import { sectionTitle } from './components';

type Group = 'quest' | 'collection';
const CATEGORIES = ['hero', 'skill', 'equipment', 'enemy', 'map'] as const;

/** 任务与图鉴页（P3-5）：主线目标、一次性任务、五类图鉴，无日常打卡。 */
export class QuestsView extends SgPage {
    private group: Group = 'quest';
    private category: (typeof CATEGORIES)[number] = 'hero';
    private notice = '';

    protected renderContent(): void {
        const content = this.beginInkRender('任务与图鉴', 'bg-quests-desk');
        inkTab(content, '任务', this.group === 'quest', 200, 50, -110, PAGE_TOP + 10, () => {
            this.group = 'quest'; this.render();
        }, 22);
        inkTab(content, '图鉴', this.group === 'collection', 200, 50, 110, PAGE_TOP + 10, () => {
            this.group = 'collection'; this.render();
        }, 22);
        let y = PAGE_TOP - 60;
        if (this.notice) { labelLeft(content, this.notice, 640, 20, Palette.heal, -320, y); y -= 42; }
        if (this.group === 'quest') this.renderQuests(content, y);
        else this.renderCollection(content, y);
    }

    private renderQuests(parent: Node, y0: number): void {
        const { session, nav } = this.params;
        const state = session.state;
        const mainDone = !!state.maps['map-01']?.firstCleared;
        // P1-2 任务资格：按真实事件判定。新档五将是初始发放（不等于招募），开局赠装不证明打造；
        // 塔层目标是可选目标，不占主目标链，名称按真实判定写「通关第 1 层」。
        const goals = [
            { id: 'quest-recruit', name: '招募一名武将', done: (state.recruitedCount ?? 0) > 0,
                optional: false, go: () => nav.openTavern() },
            { id: 'quest-forge', name: '打造一件装备', done: state.workshop.totalForged > 0,
                optional: false, go: () => nav.openWorkshop() },
            { id: 'quest-boss', name: '击败张角', done: mainDone, optional: false, go: () => nav.openExpedition() },
            { id: 'quest-tower', name: '通关试炼塔第 1 层', done: state.tower.maxCleared > 0,
                optional: true, go: () => nav.openTower() },
        ];
        const mainGoal = campaignAction(state, this.params.config);
        sectionTitle(parent, `当前主目标：${mainGoal.title}`, { x: -70, y: y0, width: 550 });
        button(parent, '前往', 120, 48, 270, y0, () =>
            openCampaignAction(nav, mainGoal, { route: ROUTE.quests }), Palette.panelLight, 19);
        let y = y0 - 82;
        for (const goal of goals) {
            panel(parent, 690, 92, 0, y);
            const completed = state.quests.completed.includes(goal.id);
            const claimed = state.quests.claimed.includes(goal.id);
            labelLeft(parent, `${goal.name}${goal.optional ? ' · 可选' : ''}`, 480, 22,
                (completed || goal.done) ? Palette.heal : Palette.text, -320, y + 20);
            labelLeft(parent, '奖励　银两 100 · 精铁 10', 480, 19, Palette.dim, -320, y - 14);
            if (claimed) {
                labelLeft(parent, '已领取', 100, 19, Palette.dim, 225, y);
                y -= 104;
                continue;
            }
            if (!completed && !goal.done) {
                button(parent, '前往', 120, 48, 270, y, () => goal.go(), Palette.panelLight, 19);
                y -= 104;
                continue;
            }
            button(parent, '领奖', 120, 48, 270, y, () => {
                if (!completed) {
                    const c = session.completeQuest(goal.id);
                    if (!c.ok) { this.notice = `操作失败：${c.message}`; this.render(); return; }
                }
                const r = session.claimQuest(goal.id);
                this.notice = r.ok ? `已领取「${goal.name}」奖励` : `操作失败：${r.message}`;
                this.render();
            }, Palette.accent, 19);
            y -= 104;
        }
    }

    private renderCollection(parent: Node, y0: number): void {
        let y = y0;
        let x = -268;
        for (const cat of CATEGORIES) {
            const active = this.category === cat;
            inkTab(parent, ({ hero: '武将', skill: '技能', equipment: '装备', enemy: '敌军', map: '舆图' })[cat],
                active, 124, 44, x, y, () => { this.category = cat; this.render(); }, 19);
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
            button(parent, '展开武将画卷', 320, 54, 0, y, () =>
                showPortraitGallery(this.root, config, undefined, this.params.session.state.settings.reduceMotion), Palette.accent, 23);
            y -= 68;
            for (const hero of config.heroes) {
                entries.push({ id: hero.id, name: hero.name, source: hero.acquire === 'initial' ? '初始武将' : `${hero.requiredTavernLevel} 级酒馆` });
            }
        } else if (this.category === 'equipment') {
            for (const row of config.equipment) {
                // DC1-a：来源统一走 unlock.ts（绑定专属给真实去处，不再直出内部键）。
                entries.push({ id: row.id, name: row.name, source: sourceLabelFor(config, row) });
            }
        } else if (this.category === 'enemy') {
            for (const row of config.enemies) entries.push({ id: row.id, name: row.name, source: '探索遭遇' });
        } else {
            for (const row of config.skills) entries.push({ id: row.id, name: row.name, source: '武将技能 / 职业分支' });
        }
        const ownedHeroIds = new Set(Object.values(session.state.heroes).map((h) => h.heroId));
        const ownedEquipIds = new Set([
            ...session.state.knownBlueprintIds,
            ...Object.values(session.state.items).map((it) => it.blueprintId),
        ]);
        const ownedSkillIds = new Set<string>();
        for (const hero of Object.values(session.state.heroes)) {
            const row = config.heroes.find((h) => h.id === hero.heroId);
            if (row?.basicSkillId) ownedSkillIds.add(row.basicSkillId);
            if (row?.manualSkillId) ownedSkillIds.add(row.manualSkillId);
        }
        const isDiscovered = (entryId: string): boolean => {
            const key = `${this.category}:${entryId}`;
            if (session.state.collection.discovered.includes(key)) return true;
            if (this.category === 'hero') return ownedHeroIds.has(entryId);
            if (this.category === 'equipment') return ownedEquipIds.has(entryId);
            if (this.category === 'skill') return ownedSkillIds.has(entryId);
            return false;
        };
        const foundCount = entries.filter((e) => isDiscovered(e.id)).length;
        sectionTitle(parent, `已收录 ${foundCount} / ${entries.length}`, { y });
        y -= 56;
        for (const entry of entries) {
            const found = isDiscovered(entry.id);
            panel(parent, 690, 62, 0, y);
            labelLeft(parent, found ? `${entry.name} · 已发现` : `${entry.name} · 未发现（线索：${entry.source}）`, 640, 20, found ? Palette.heal : Palette.dim, -320, y);
            y -= 70;
        }
    }

    private renderCampaign(parent: Node, y: number): void {
        const { session, config, nav } = this.params;
        const progress = session.state.maps;
        const maps = config.maps.slice().sort((a, b) => a.order - b.order);
        const cleared = maps.filter((map) => progress[map.id]?.firstCleared).length;
        sectionTitle(parent, cleared === maps.length ? '战役全部通关' : `战役进度 ${cleared}/${maps.length}`, { y });
        y -= 60;
        for (const map of maps) {
            const record = progress[map.id];
            const status = record?.firstCleared ? '已通关' : record?.unlocked ? '可出征' : '未解锁';
            const knownRelics = config.equipment.filter((item) => item.unique && item.sourceMapId === map.id
                && Object.values(session.state.items).some((owned) => owned.blueprintId === item.id));
            panel(parent, 690, 94, 0, y);
            labelLeft(parent, `${map.name} · ${status}`, 640, 22, record?.firstCleared ? Palette.heal : Palette.text, -320, y + 22);
            if (record?.bestRounds) {
                labelLeft(parent, `最佳 ${record.bestRounds} 回合`, 640, 19, Palette.dim, -320, y - 7);
            }
            if (knownRelics.length > 0) {
                labelLeft(parent, knownRelics.map((item) => item.name).join(' · '), 640, 19, Palette.dim, -320, y - 31);
            }
            y -= 106;
        }
        if (cleared === maps.length && maps.length > 0) {
            button(parent, '出征记', 220, 50, -125, y, () => nav.openChronicle(), Palette.accent, 22);
            button(parent, '打开探索', 220, 50, 125, y, () => nav.openExpedition(), Palette.panelLight, 22);
        } else {
            button(parent, '打开探索', 220, 50, 0, y, () => nav.openExpedition(), Palette.panelLight, 22);
        }
    }
}
