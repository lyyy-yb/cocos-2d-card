import { showPortraitGallery } from './portraitGallery';
import { sourceLabelFor } from '../domain/unlock';
import type { QuestLink } from '../domain/questBoard';
import type { BuildingFocus } from '../domain';
import { buildings, priorityNames } from './estatePlanner';
import { cardLines } from './layout';
import { uiManager } from '../../ui/framework/UIManager';
import { Node } from 'cc';
import { SgPage, PAGE_TOP, ROUTE } from './page';
import { openCampaignAction } from './actionHints';
import { button, cardFrame, label, labelLeft, Palette, Radius, roundRect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import { inkTab } from './inkstyle';
import { quickJumpBar, sectionTitle } from './components';

type Group = 'quest' | 'collection';
const CATEGORIES = ['hero', 'skill', 'equipment', 'enemy', 'map'] as const;

const topics = ['campaign', 'building', 'training', 'challenge'] as const;
const topicNames = ['战役推图', '经营城池', '培养武将', '试炼挑战'];
export class QuestsView extends SgPage {
    private group: Group = 'quest';
    private category: (typeof CATEGORIES)[number] = 'hero';
    private topic: typeof topics[number] = 'campaign';
    private focusBuilding: BuildingFocus = 'workshop';
    private selectedHero = '';
    private starterExpanded?: boolean;

    protected renderContent(): void {
        const content = this.beginInkRender('任务与图鉴', 'bg-quests-desk');
        const { nav } = this.params;
        quickJumpBar(content, [
            { label: '任务·图鉴', active: true, onTap: () => undefined },
            { label: '出征', onTap: () => nav.openExpedition() },
            { label: '名册', onTap: () => nav.openHeroRoster() },
            { label: '工坊', onTap: () => nav.openWorkshop() },
        ], { y: PAGE_TOP + 46 });

        inkTab(content, '任务目标', this.group === 'quest', 332, 48, -174, PAGE_TOP - 10, () => {
            this.group = 'quest'; this.render();
        }, 21);
        inkTab(content, '群雄图鉴', this.group === 'collection', 332, 48, 174, PAGE_TOP - 10, () => {
            this.group = 'collection'; this.render();
        }, 21);
        const y = PAGE_TOP - 76;
        if (this.group === 'quest') this.renderQuests(content, y);
        else this.renderCollection(content, y);
    }

    private openLink(link: QuestLink): void {
        const { nav, session } = this.params;
        const from = { route: ROUTE.quests };
        switch (link.kind) {
            case 'workshop': return nav.openWorkshop(undefined, undefined, undefined, from);
            case 'recipe': return nav.openWorkshop(link.blueprintId, undefined, undefined, from);
            case 'supply': {
                const city = session.config.maps.find(m => m.estate && session.state.maps[m.id]?.firstCleared);
                return nav.openManor(city?.id, { ...from, objectId: link.priority });
            }
            case 'manor': return nav.openManor(undefined, from);
            case 'warehouse': return nav.openWarehouse();
            case 'tavern': return nav.openTavern();
            case 'formation': return nav.openFormation();
            case 'recover': return nav.openRecover();
            case 'chronicle': return nav.openChronicle();
            case 'expedition': return nav.openExpedition(link.mapId, from);
            case 'tower': return nav.openTower(link.floor, from);
            case 'roster': return nav.openHeroRoster();
            case 'hero': return nav.openHeroDetail({ heroUid: link.heroUid, from });
            case 'equip': return nav.openEquipmentDetail({ itemUid: link.itemUid, previewHeroUid: link.heroUid, from });
        }
    }

    private renderQuests(parent: Node, y0: number): void {
        const { session, nav } = this.params;
        const state = session.state;
        const board = session.getQuestBoard(this.selectedHero, this.focusBuilding);
        const goals = board.starter;
        const claimedCount = goals.filter(g => g.claimed).length;
        const readyCount = goals.filter(g => g.ready && !g.claimed).length;
        const banner = cardFrame(parent, 694, 96, 0, y0 - 24, {
            accent: Palette.gold, topRibbon: true, name: 'quest-main-goal',
        });
        labelLeft(banner, board.main.title, 470, 25, Palette.gold, -322, 16);
        labelLeft(banner, `战役首通 ${board.cleared} / ${board.total} 地`, 470, 20, Palette.dim, -322, -18);
        button(banner, '立即前往', 148, 50, 250, 0, () =>
            openCampaignAction(nav, board.main, { route: ROUTE.quests }), Palette.accent, 21);
        topics.forEach((id, i) => inkTab(parent, topicNames[i], this.topic === id, 164, 52,
            (i - 1.5) * 174, y0 - 114, () => { this.topic = id; this.render(); }, 21));
        let y = y0 - 158;
        if (this.topic === 'building') {
            buildings.forEach((id, i) => inkTab(parent, priorityNames[id], this.focusBuilding === id, 164, 48,
                (i - 1.5) * 174, y - 18, () => { this.focusBuilding = id; this.render(); }, 21));
            y -= 60;
        }
        if (this.topic === 'training' && board.heroes.length > 1) {
            const heroes = board.heroes;
            const at = heroes.findIndex(h => h.uid === board.heroUid);
            const select = (offset: number) => {
                this.selectedHero = heroes[(at + offset + heroes.length) % heroes.length].uid;
                this.render();
            };
            button(parent, '上一位', 154, 48, -262, y - 18, () => select(-1), Palette.panelLight, 20);
            label(parent, `${heroes[at].name} · ${at + 1}/${heroes.length}`, 22, Palette.text, 0, y - 18);
            button(parent, '下一位', 154, 48, 262, y - 18, () => select(1), Palette.panelLight, 20);
            y -= 60;
        }
        const panel = board[this.topic];
        const rows = panel.lines.flatMap(s => cardLines(s, 630, 21));
        const height = 82 + rows.length * 32 + (panel.actions.length ? 76 : 0);
        const detail = cardFrame(parent, 694, height, 0, y - height / 2, {
            accent: Palette.jade, topRibbon: true, name: 'quest-' + this.topic,
        });
        labelLeft(detail, panel.title, 636, 25, Palette.gold, -316, height / 2 - 39);
        rows.forEach((text, i) => labelLeft(detail, text, 636, 21, Palette.text, -316, height / 2 - 81 - 32 * i));
        panel.actions.forEach((action, i, actions) => {
            const step = Math.floor(644 / actions.length);
            button(detail, action.label, step - 12, 54, (i - (actions.length - 1) / 2) * step,
                48 - height / 2, () => this.openLink(action), i ? Palette.panelLight : Palette.accent, 21);
        });
        y -= height + 46;
        const expanded = this.starterExpanded ?? claimedCount < goals.length;
        const note = readyCount ? ' · ' + readyCount + ' 项可领' : '';
        button(parent, `初入乱世 · 已领 ${claimedCount}/${goals.length}${note}　${expanded ? '收起' : '展开'}`,
            694, 56, 0, y, () => { this.starterExpanded = !expanded; this.render(); },
            readyCount ? Palette.accent : Palette.panelLight, 21);
        if (!expanded) return;
        const startY = y - 124;
        const cardW = 338;
        const cardH = 160;
        goals.forEach((goal, i) => {
            const cx = i % 2 === 0 ? -174 : 174;
            const cy = startY - Math.floor(i / 2) * (cardH + 16);
            const completed = state.quests.completed.includes(goal.id);
            const { claimed, ready } = goal;
            const card = cardFrame(parent, cardW, cardH, cx, cy, {
                accent: claimed ? Palette.jade : ready ? Palette.heal : Palette.goldDim,
                topRibbon: true,
                name: `quest:${goal.id}`,
            });
            labelLeft(card, goal.name, 296, 22,
                ready ? Palette.heal : Palette.text, -148, 42);
            const rewardChip = roundRect(card, 264, 30, Radius.chip, ThemeColors.recessBg, -16, 4, 'quest-reward');
            label(rewardChip, '奖励 · 银两 100  精铁 10', 17, Palette.gold);
            if (claimed) {
                const doneTag = roundRect(card, 296, 46, Radius.button, ThemeColors.insetBg, 0, -44);
                label(doneTag, '✓ 已领取奖励', 19, Palette.jade);
            } else if (!ready) {
                button(card, '前往达成', 296, 46, 0, -44, () => {
                    if (goal.route === 'tower') nav.openTower(1);
                    else if (goal.route === 'expedition') nav.openExpedition('map-01');
                    else this.openLink({ kind: goal.route, label: goal.name });
                }, Palette.panelLight, 20);
            } else {
                button(card, '领取奖励', 296, 46, 0, -44, () => {
                    if (!completed) {
                        const c = session.completeQuest(goal.id);
                        if (!c.ok) { uiManager.toast(c.message); this.render(); return; }
                    }
                    const r = session.claimQuest(goal.id);
                    uiManager.toast(r.ok ? `实际入仓 · 银两 +${r.value.reward.silver ?? 0} · 精铁 +${r.value.reward.iron ?? 0}` : r.message);
                    if (r.ok && claimedCount + 1 === goals.length) this.starterExpanded = false;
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
