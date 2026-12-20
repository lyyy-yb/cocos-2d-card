import type { ResourceBag } from './config';
import type { BuildingFocus, EstatePriority, GameSession, GameState } from './types';
import { quickEquipPlan } from './quickEquip';
import { reserveCap } from './state';
import { RESOURCE_NAMES } from './resource-sources';
import { BUILDING_NAMES, campaignAction, quoteTradeOff } from './unlock';

export const starterQuests = [
    { id: 'quest-recruit', name: '招募一名武将', done: (s: Readonly<GameState>) => (s.recruitedCount ?? 0) > 0, route: 'tavern' },
    { id: 'quest-forge', name: '打造一件装备', done: (s: Readonly<GameState>) => s.workshop.totalForged > 0, route: 'workshop' },
    { id: 'quest-boss', name: '击败张角', done: (s: Readonly<GameState>) => !!s.maps['map-01']?.firstCleared, route: 'expedition' },
    { id: 'quest-tower', name: '通关试炼塔第 1 层 · 可选', done: (s: Readonly<GameState>) => s.tower.maxCleared > 0, route: 'tower' },
] as const;

export type QuestLink = { label: string } & (
    | { kind: BuildingFocus | 'roster' | 'recover' | 'chronicle' | 'formation' }
    | { kind: 'supply'; priority: EstatePriority }
    | { kind: 'recipe'; blueprintId: string }
    | { kind: 'tower'; floor: number }
    | { kind: 'expedition'; mapId?: string }
    | { kind: 'hero'; heroUid: string }
    | { kind: 'equip'; heroUid: string; itemUid: string }
);

export interface QuestPanel {
    title: string;
    lines: string[];
    actions: QuestLink[];
}
export interface QuestBoard {
    main: ReturnType<typeof campaignAction>;
    cleared: number;
    total: number;
    campaign: QuestPanel;
    building: QuestPanel;
    training: QuestPanel;
    challenge: QuestPanel;
    heroes: Array<{ uid: string; name: string }>;
    heroUid?: string;
    starter: Array<{ id: string; name: string; ready: boolean; claimed: boolean; route: typeof starterQuests[number]['route'] }>;
}

function bag(cost: ResourceBag): string {
    return Object.entries(cost).filter(([, n]) => n).map(([id, n]) => RESOURCE_NAMES[id] + n).join('、');
}

function construction(session: GameSession, building: BuildingFocus): QuestPanel {
    const level = session.state.buildings[building];
    const name = BUILDING_NAMES[building];
    const title = name + ' · ' + level + ' 级';
    const quote = session.costOf('building', building);
    const actions: QuestLink[] = [{ kind: building, label: '去' + name }];
    if (!quote.ok) return { title, lines: [name + '已满级，可查看其他建筑。'], actions };
    const { cost, missing } = quote.value;
    const lines = [`升至 ${level + 1} 级需要` + bag(cost)];
    const ready = !bag(missing);
    lines.push(ready ? '材料已齐，前往建筑确认升级。' : '库存还缺' + bag(missing));
    if (!ready && session.config.maps.some(m => m.estate && session.state.maps[m.id]?.firstCleared)) {
        const plan = session.planEstates(building, 1, {});
        const wait = plan.ok && plan.value.preview.supply?.current;
        if (wait === 0) {
            lines.push('待领产出已够补齐，先领取城池产出。');
            if (building !== 'manor') actions.unshift({ kind: 'manor', label: '去领取' });
        } else if (wait === 'capacity') {
            lines.push('当前仓容不足，请先查看仓库。');
            if (building !== 'warehouse') actions.unshift({ kind: 'warehouse', label: '查仓容' });
        } else {
            if (typeof wait === 'number') lines.push(`按当前产量，预计 ${wait} 分钟后备齐。`);
            if (wait === 'limit') lines.push('一次离线收不齐，可分次收取。');
            if (wait === 'source') lines.push('有材料无法生产，请从探索等途径获取。');
            actions.unshift({ kind: 'supply', priority: building, label: '分城备料' });
        }
    }
    return { title, lines, actions };
}

function campaignPanel(session: GameSession, main: QuestBoard['main']): QuestPanel {
    const { state, config } = session;
    if (state.tower.pendingSettlementKey) return {
        title: '守关战尚未结算', lines: ['返回入场楼层继续战斗，结算后再整备。'], actions: [],
    };
    if (state.expedition) {
        const exp = state.expedition;
        const hint = exp.pendingSettlementKey ? '先完成当前战斗，再决定继续探索或回城。'
            : exp.pendingEventId ? '先处理本次遭遇，选择前留意资源消耗。'
            : exp.objectiveDone ? '目标已完成。核对行囊和仓容后，带奖励回城。'
            : '继续当前远征。暂离可保留行囊，非入口撤退会损失未入仓物资。';
        return { title: '远征进行中', lines: [hint], actions: [] };
    }
    if (main.target === 'workshop') {
        const panel = construction(session, 'workshop');
        panel.actions = panel.actions.filter(a => a.kind !== 'workshop');
        panel.title = '备战赤壁 · 虎牢已通';
        panel.lines[0] = '工坊' + panel.lines[0];
        const up = session.costOf('building', 'workshop');
        const id = 'eq-01-shield';
        const shield = session.costOf('forge', id);
        if (up.ok && shield.ok && !Object.values(state.items).some(it => it.blueprintId === id)
            && !Object.values(shield.value.missing).some(n => n > 0)) {
            const trade = quoteTradeOff(up.value.cost, shield.value.cost, undefined, state.resources);
            if (trade.tradeOff) panel.lines.push('先升工坊，造团盾还缺' + bag(trade.forgeAfterUpgrade!));
            const gap = bag(trade.upgradeAfterForge ?? {});
            panel.lines.push(gap ? '先造团盾，升级还缺' + gap : '当前库存足够升级工坊和打造团盾。');
            panel.actions.push({ kind: 'recipe', blueprintId: id, label: '看团盾' });
        }
        return panel;
    }
    const map = config.maps.find(m => m.id === main.mapId);
    if (!map) return { title: '全境已通关', lines: ['回顾八地战绩，或到挑战页选择新的守关目标。'],
        actions: [{ kind: 'chronicle', label: '出征记' }] };
    const lines = [map.objective?.main.text ?? '击败本地守将'];
    if (map.objective?.main.hint) lines.push(map.objective.main.hint);
    if (map.estate) lines.push('首通开放' + map.estate.name + '分城，可调配' +
        RESOURCE_NAMES[map.estate.civil] + '和' + RESOURCE_NAMES[map.estate.military] + '。');
    const actions: QuestLink[] = [{ kind: 'formation', label: '调整队伍' }];
    if (state.formation.some(uid => uid && state.heroes[uid]?.injured)) actions.unshift({ kind: 'recover', label: '去医帐' });
    if (state.maps['map-01']?.firstCleared) actions.push({ kind: 'supply', priority: 'food', label: '备战粮草' });
    return { title: `第 ${map.order} 战 · ${map.name}`, lines, actions };
}

function trainingPanel(session: GameSession, uid?: string): QuestPanel {
    const { state, config } = session;
    const hero = uid && state.heroes[uid];
    if (!hero) return { title: '整备队伍', lines: ['先选择要培养的武将。'], actions: [{ kind: 'roster', label: '武将名册' }] };
    const title = (config.heroes.find(h => h.id === hero.heroId)?.name ?? '武将') + ' · ' + hero.level + ' 级';
    const count = Object.values(hero.equipment).filter(Boolean).length;
    const lines = [`已穿戴 ${count} 件 · 转职 ${hero.professionRank ?? 0} 阶`];
    const actions: QuestLink[] = [{ kind: 'hero', heroUid: hero.uid, label: '查看武将' }];
    const change = quickEquipPlan(state, config, hero.uid)[0];
    if (change) {
        const itemName = (id?: string) => config.equipment.find(e => id && e.id === state.items[id]?.blueprintId)?.name ?? '空位';
        lines.push(`${itemName(hero.equipment[change.slot])} → ${itemName(change.itemUid)} · 战力 +${change.gain}`);
        const preview = session.previewEquipDelta(change.itemUid, hero.uid);
        if (preview && !preview.problem) {
            const { hp, atk, def, spd } = preview.target.delta;
            const stats = Object.entries({ 生命: hp, 攻击: atk, 防御: def, 速度: spd })
                .filter(([, n]) => n).map(([label, n]) => label + (n > 0 ? '+' : '') + n);
            if (stats.length) lines.push(stats.join('　'));
            lines.push(...(preview.target.setChanges ?? []));
        }
        actions.unshift({ kind: 'equip', heroUid: hero.uid, itemUid: change.itemUid, label: '比较装备' });
    } else if (hero.injured) {
        lines.push('该武将正在养伤，恢复后可重新上阵。');
        actions.unshift({ kind: 'recover', label: '去医帐' });
    } else {
        const rank = hero.professionRank ?? 0;
        const need = (rank + 1) * 30;
        if (hero.level < config.balance.maxLevel) {
            const remaining = config.balance.xpPerLevel[hero.level - 1] - hero.exp;
            lines.push(`升至 ${hero.level + 1} 级还差 ${remaining} 经验`);
            if (!state.formation.includes(hero.uid)) {
                const cap = reserveCap(state, config);
                lines.push(hero.level >= cap ? '当前已达见习上限，可编入队伍出战。'
                    : (state.traineeUid === hero.uid ? '正在见习' : '可在武将详情安排见习') + `，预计可练至 ${cap} 级。`);
            }
        }
        lines.push(rank >= 3 ? '已完成三阶转职，可继续优化装备和站位。'
            : hero.level >= need ? '已达转职等级，查看分支能力和材料要求。' : `下一次转职需 ${need} 级，还差 ${need - hero.level} 级。`);
        actions.push({ kind: 'formation', label: '查看编队' });
    }
    const tracked = session.getTrackedGoalView();
    if (tracked && !tracked.done) {
        lines.push('追踪 · ' + tracked.name + ' · ' + tracked.missingText);
        const plan = session.planEstates('tracked', 1, {});
        if (plan.ok && !plan.value.blocked && plan.value.preview.supply?.current) {
            actions.push({ kind: 'supply', priority: 'tracked', label: '装备备料' });
        } else actions.push({ kind: 'recipe', blueprintId: tracked.blueprintId, label: '看配方' });
    }
    return { title, lines, actions };
}

function challengePanel(session: GameSession): QuestPanel {
    const view = session.getTowerView();
    if (!view.unlocked) return { title: '试炼塔尚未开放', lines: [view.unlockText, '试炼塔为可选挑战，不影响主线开图。'],
        actions: [{ kind: 'expedition', mapId: 'map-01', label: '前往涿郡' }] };
    const tower = session.state.tower;
    const floor = tower.pendingSettlementKey && tower.floorRun ? tower.floorRun.floor : tower.resumeFloor;
    const finished = view.maxCleared >= view.maxFloor;
    const lines = [view.nextMilestoneText];
    const reward = session.config.towerFloors.find(r => r.floor > view.maxCleared && r.firstClearBlueprintIds?.length);
    if (reward && reward.floor < view.nextMilestone) {
        const names = reward.firstClearBlueprintIds.map(id => session.config.equipment.find(e => e.id === id)?.name);
        lines.unshift(`第 ${reward.floor} 层首通图纸 · ` + names.filter(Boolean).join('、'));
    }
    const actions: QuestLink[] = [{ kind: 'tower', floor, label: tower.pendingSettlementKey ? '继续守关' : finished ? '回看终层' : '挑战第 ' + floor + ' 层' }];
    const goalFloor = Object.keys(tower.floors).map(Number).filter(f => tower.floors[f].goalId && !tower.floors[f].goalMet)
        .sort((a,b) => b - a)[0];
    if (goalFloor && !tower.pendingSettlementKey) {
        const chosen = session.getTowerView(goalFloor).floors.find(r => r.floor === goalFloor)?.goals?.find(g => g.selected);
        if (chosen) {
            lines.push(`第 ${goalFloor} 层自选目标 · ${chosen.name}`);
            if (floor !== goalFloor) actions.push({ kind: 'tower', floor: goalFloor, label: '继续自选目标' });
        }
    }
    const goals = Object.values(tower.floors).filter(r => r.goalMet).length;
    lines.push(`已达成 ${goals} 个守关目标 · 重战不重复领首通奖励`);
    return { title: `试炼塔 · 已通 ${view.maxCleared} / ${view.maxFloor} 层`, lines, actions };
}

export function questBoard(session: GameSession, heroUid?: string, building: BuildingFocus = 'workshop'): QuestBoard {
    const { state, config } = session;
    const main = campaignAction(state, config);
    const heroes = Object.values(state.heroes).map(h => ({
        uid: h.uid, name: config.heroes.find(row => row.id === h.heroId)?.name ?? '武将',
    }));
    const uid = heroUid && state.heroes[heroUid] ? heroUid : state.formation.find(h => !!h) || heroes[0]?.uid;
    return {
        main, total: config.maps.length, cleared: config.maps.filter(m => state.maps[m.id]?.firstCleared).length,
        campaign: campaignPanel(session, main), building: construction(session, building), training: trainingPanel(session, uid),
        challenge: challengePanel(session), heroes, heroUid: uid,
        starter: starterQuests.map(q => ({ id: q.id, name: q.name, route: q.route,
            ready: state.quests.completed.includes(q.id) || q.done(state), claimed: state.quests.claimed.includes(q.id) })),
    };
}
