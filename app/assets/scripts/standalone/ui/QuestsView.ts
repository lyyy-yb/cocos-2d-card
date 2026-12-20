import { showPortraitGallery } from './portraitGallery';
import { campaignAction, sourceLabelFor } from '../domain/unlock';
import { Node } from 'cc';
import { SgPage, PAGE_TOP, ROUTE } from './page';
import { openCampaignAction } from './actionHints';
import { button, cardFrame, label, labelLeft, Palette, Radius, roundRect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import { inkTab } from './inkstyle';
import { quickJumpBar, sectionTitle } from './components';

type Group = 'quest' | 'collection';
const CATEGORIES = ['hero', 'skill', 'equipment', 'enemy', 'map'] as const;

/** 任务与图鉴页（v4）：2×2 任务卡（参考商业手游任务面板）+ 3 列图鉴宫格。 */
export class QuestsView extends SgPage {
    private group: Group = 'quest';
    private category: (typeof CATEGORIES)[number] = 'hero';
    private notice = '';

    protected renderContent(): void {
        const content = this.beginInkRender('任务与图鉴', 'bg-quests-desk');
        const { nav } = this.params;
        quickJumpBar(content, [
            { label: '任务·图鉴', active: true, onTap: () => undefined },
            { label: '出征', onTap: () => nav.openExpedition() },
            { label: '名册', onTap: () => nav.openHeroRoster() },
            { label: '工坊', onTap: () => nav.openWorkshop() },
        ], { y: PAGE_TOP + 46 });

        inkTab(content, '主线任务', this.group === 'quest', 332, 48, -174, PAGE_TOP - 10, () => {
            this.group = 'quest'; this.render();
        }, 21);
        inkTab(content, '群雄图鉴', this.group === 'collection', 332, 48, 174, PAGE_TOP - 10, () => {
            this.group = 'collection'; this.render();
        }, 21);
        let y = PAGE_TOP - 76;
        if (this.notice) { labelLeft(content, this.notice, 640, 20, Palette.heal, -320, y); y -= 40; }
        if (this.group === 'quest') this.renderQuests(content, y);
        else this.renderCollection(content, y);
    }

    private renderQuests(parent: Node, y0: number): void {
        const { session, nav } = this.params;
        const state = session.state;
        const mainDone = !!state.maps['map-01']?.firstCleared;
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
        const heroBanner = cardFrame(parent, 694, 96, 0, y0 - 24, {
            accent: Palette.gold,
            topRibbon: true,
            name: 'quest-main-goal',
        });
        const goalHint = mainGoal.target === 'workshop'
            ? '前往工坊打造高阶装备，推升主线战力'
            : mainGoal.target === 'tower'
                ? '挑战试炼塔更高层数，检验当前编队强度'
                : '整军备粮出征前沿关卡，推进群雄战役';
        labelLeft(heroBanner, `当前战役主目标 · ${mainGoal.title}`, 480, 23, Palette.gold, -322, 16);
        labelLeft(heroBanner, goalHint, 480, 18, Palette.dim, -322, -18);
        button(heroBanner, '立即前往', 148, 50, 250, 0, () =>
            openCampaignAction(nav, mainGoal, { route: ROUTE.quests }), Palette.accent, 21);

        // 2×2 任务里程碑格
        const startY = y0 - 178;
        const cardW = 338;
        const cardH = 160;
        goals.forEach((goal, i) => {
            const cx = i % 2 === 0 ? -174 : 174;
            const cy = startY - Math.floor(i / 2) * (cardH + 16);
            const completed = state.quests.completed.includes(goal.id);
            const claimed = state.quests.claimed.includes(goal.id);
            const ready = completed || goal.done;
            const card = cardFrame(parent, cardW, cardH, cx, cy, {
                accent: claimed ? Palette.jade : ready ? Palette.heal : Palette.goldDim,
                topRibbon: true,
                name: `quest:${goal.id}`,
            });
            labelLeft(card, `${goal.name}${goal.optional ? ' · 可选' : ''}`, 296, 22,
                ready ? Palette.heal : Palette.text, -148, 42);
            const rewardChip = roundRect(card, 264, 30, Radius.chip, ThemeColors.recessBg, -16, 4, 'quest-reward');
            label(rewardChip, '奖励 · 银两 100  精铁 10', 17, Palette.gold);
            if (claimed) {
                const doneTag = roundRect(card, 296, 46, Radius.button, ThemeColors.insetBg, 0, -44);
                label(doneTag, '✓ 已领取奖励', 19, Palette.jade);
            } else if (!ready) {
                button(card, '前往达成', 296, 46, 0, -44, () => goal.go(), Palette.panelLight, 20);
            } else {
                button(card, '领取奖励', 296, 46, 0, -44, () => {
                    if (!completed) {
                        const c = session.completeQuest(goal.id);
                        if (!c.ok) { this.notice = `操作失败：${c.message}`; this.render(); return; }
                    }
                    const r = session.claimQuest(goal.id);
                    this.notice = r.ok ? `已领取「${goal.name}」奖励` : `操作失败：${r.message}`;
                    this.render();
                }, Palette.accent, 21);
            }
        });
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
            button(parent, '展开名将画卷长廊', 340, 50, 0, y, () =>
                showPortraitGallery(this.root, config, undefined, this.params.session.state.settings.reduceMotion), Palette.accent, 22);
            y -= 66;
            for (const hero of config.heroes) {
                entries.push({ id: hero.id, name: hero.name, source: hero.acquire === 'initial' ? '初始武将' : `${hero.requiredTavernLevel} 级酒馆` });
            }
        } else if (this.category === 'equipment') {
            for (const row of config.equipment) {
                entries.push({ id: row.id, name: row.name, source: sourceLabelFor(config, row) });
            }
        } else if (this.category === 'enemy') {
            for (const row of config.enemies) entries.push({ id: row.id, name: row.name, source: '探索遭遇' });
        } else {
            for (const row of config.skills) entries.push({ id: row.id, name: row.name, source: '武将/职业技' });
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
        const startY = y - 82;
        const tileW = 222;
        const tileH = 98;
        entries.forEach((entry, i) => {
            const found = isDiscovered(entry.id);
            const cx = ((i % 3) - 1) * 234;
            const cy = startY - Math.floor(i / 3) * (tileH + 12);
            const card = cardFrame(parent, tileW, tileH, cx, cy, {
                fill: found ? ThemeColors.cardBg : ThemeColors.insetBg,
                accent: found ? Palette.heal : undefined,
                topRibbon: found,
                name: `col:${entry.id}`,
            });
            const nameTxt = entry.name.length > 7 ? entry.name.slice(0, 7) + '…' : entry.name;
            labelLeft(card, nameTxt, 194, 20, found ? Palette.text : Palette.dim, -96, 18);
            const sub = found ? '✓ 已收录' : entry.source;
            labelLeft(card, sub.length > 10 ? sub.slice(0, 10) + '…' : sub, 194, 17, found ? Palette.heal : Palette.dim, -96, -18);
        });
    }

    private renderCampaign(parent: Node, y: number): void {
        const { session, config, nav } = this.params;
        const progress = session.state.maps;
        const maps = config.maps.slice().sort((a, b) => a.order - b.order);
        const cleared = maps.filter((map) => progress[map.id]?.firstCleared).length;
        sectionTitle(parent, cleared === maps.length ? '战役全部通关' : `战役进度 ${cleared}/${maps.length}`, { y });
        const startY = y - 86;
        const cardW = 338;
        const cardH = 114;
        maps.forEach((map, i) => {
            const record = progress[map.id];
            const status = record?.firstCleared ? '已通关' : record?.unlocked ? '可出征' : '未解锁';
            const knownRelics = config.equipment.filter((item) => item.unique && item.sourceMapId === map.id
                && Object.values(session.state.items).some((owned) => owned.blueprintId === item.id));
            const cx = i % 2 === 0 ? -174 : 174;
            const cy = startY - Math.floor(i / 2) * (cardH + 14);
            const card = cardFrame(parent, cardW, cardH, cx, cy, {
                accent: record?.firstCleared ? Palette.heal : record?.unlocked ? Palette.gold : undefined,
                topRibbon: !!record?.unlocked,
                name: `camp:${map.id}`,
            });
            labelLeft(card, `${map.name} · ${status}`, 296, 21, record?.firstCleared ? Palette.heal : Palette.text, -148, 28);
            const sub = knownRelics.length > 0
                ? knownRelics.map((item) => item.name).join(' · ')
                : (record?.bestRounds ? `最佳 ${record.bestRounds} 回合` : '等待首次突破');
            labelLeft(card, sub, 296, 17, Palette.dim, -148, -14);
        });
        const bottomY = startY - Math.ceil(maps.length / 2) * (cardH + 14) - 10;
        if (cleared === maps.length && maps.length > 0) {
            button(parent, '出征记', 220, 50, -125, bottomY, () => nav.openChronicle(), Palette.accent, 22);
            button(parent, '打开探索', 220, 50, 125, bottomY, () => nav.openExpedition(), Palette.panelLight, 22);
        } else {
            button(parent, '前往出征战场', 320, 50, 0, bottomY, () => nav.openExpedition(), Palette.accent, 22);
        }
    }
}
