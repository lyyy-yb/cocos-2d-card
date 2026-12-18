import type { ArrayStyle } from '../contract/battle';
import { columnLink, heroTroop, links, squadStyle, styleIds, styles, troopName } from '../domain/fieldTactics';
import { uiManager } from '../../ui/framework/UIManager';
import { BlockInputEvents, Node } from 'cc';
import { label, rect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import type { GameSession } from '../domain';
import type { BattleInit } from '../contract/battle';
import { cardLines } from './layout';
import { candidateTrial, professionTrial, positionTrial, formationTrials } from '../domain/lineupTrial';
import { battleReview, rehearse } from '../domain/battle';
import { contributions } from '../domain/battle/contribution';
import { Ink, inkButton, inkCenterText, inkInset, inkPanel, inkTab } from './inkstyle';
import { pageSize } from './kit';

/** 试演只提供返回。玩家关掉比较后，才能在酒馆另行决定是否招募。 */
export function openCandidateTrial(root: Node, game: GameSession, candidateId: string): Node {
    const state = game.state;
    const preview = game.getCandidatePreview(candidateId)!;
    const heroes = state.formation.filter((id): id is string => !!id && !!state.heroes[id] && !state.heroes[id].injured);
    const { w, h } = pageSize(root);
    const mask = rect(root, w, h, ThemeColors.modalMask, 0, 0, 'candidate-trial-mask');
    mask.addComponent(BlockInputEvents);
    const panel = inkPanel(mask, 694, 882, 0, 0, 'candidate-trial');
    const map = game.config.maps.find(row => row.id === state.lastEncounter?.mapId);
    const close = () => mask.destroy();
    label(panel, preview.name + ' · 同级试演', 31, Ink.paper, 0, 388);
    label(panel, '只演练，不发奖、不耗粮，也不改变原有编队', 20, Ink.dim, 0, 338);
    inkButton(panel, '返回酒馆', 310, 64, 0, -374, close);
    if (!state.lastEncounter || !heroes.length || !map) {
        label(panel, !heroes.length ? '请先安排一名健康武将上阵' : '完成一场主线战斗后，即可在相同敌情下试演', 23, Ink.gold);
        return mask;
    }
    label(panel, map.name + ' · 最近一战的敌军', 23, Ink.gold, 0, 278);
    const choice = inkInset(panel, 636, 184, 0, 151);
    const result = inkInset(panel, 636, 292, 0, -110);
    label(panel, '借用普通装备 · 初始职业 · 正式招募后从 1 级入队', 20, Ink.dim, 0, -298);
    let selected = '';
    let comparison: Node | undefined;
    const render = (uid: string) => {
        if (uid === selected) return;
        selected = uid;
        comparison?.destroy();
        const holder = inkInset(result, 636, 292, 0, 0);
        comparison = holder;
        const pair = candidateTrial(state, game.config, candidateId, uid);
        if (!pair) {
            label(holder, '当前无法试演，请返回酒馆重新选择', 22, Ink.dim);
            return;
        }
        const enemy = pair.original.enemies[0]?.name ?? '敌军';
        label(holder, enemy + (pair.original.enemies.length > 1 ? '等' + pair.original.enemies.length + '人' : '')
            + '  ·  双方均不下指令', 20, Ink.dim, 0, 118);
        const side = (battle: BattleInit, who: string, x: number, title: string) => {
            const run = rehearse(battle, []);
            const unit = battle.allies.find(a => a.uid === who)!;
            const stats = run.summary.unitStats?.find(row => row.uid === who);
            const outcome = run.summary.outcome === 'win' ? '胜' : run.summary.outcome === 'lose' ? '败' : '超时';
            const box = inkPanel(holder, 298, 184, x, 0);
            inkCenterText(box, title + ' · ' + unit.name + '  ' + state.heroes[uid].level + '级', 278, 23, Ink.paper, 0, 60);
            inkCenterText(box, outcome + ' · 全队余血 ' + run.summary.allyHpPermille / 10 + '%', 278, 21, Ink.gold, 0, 20);
            inkCenterText(box, '输出 ' + (stats?.damageDealt ?? 0) + '  治疗 ' + (stats?.healingDone ?? 0), 278, 19, Ink.paper, 0, -20);
            inkCenterText(box, '最先倒地 · ' + (battleReview(battle, run).first || '无人'), 278, 19, Ink.dim, 0, -58);
            return contributions(battle, run).find(c => c.uid === who)?.text;
        };
        side(pair.original, uid, -156, '原阵');
        const note = side(pair.trial, pair.uid, 156, '试阵');
        inkCenterText(holder, note ?? '可换另一个位置再试，留意全队余血和最先倒地的人', 608, 20, Ink.jade, 0, -116);
    };
    label(choice, '选一位健康首发，暂时换成' + preview.name, 21, Ink.paper, 0, 64);
    heroes.forEach((uid, i) => {
        inkButton(choice, game.getHeroDetail(uid)!.name, 188, 52, (i % 3 - 1) * 206, 12 - Math.floor(i / 3) * 62,
            () => render(uid), 'normal', 21);
    });
    comparison = inkInset(result, 636, 292, 0, 0);
    label(comparison, '选择站位后，左右对照同一战的结果', 23, Ink.dim);
    return mask;
}

/** 同时给两条路线下达一次指令，实际出手时刻取自战斗日志。 */
export function openProfessionTrial(root: Node, game: GameSession, uid: string): void {
    if (root.getChildByName('profession-trial-mask')) return;
    const state = game.state;
    const { w, h } = pageSize(root);
    const mask = rect(root, w, h, ThemeColors.modalMask, 0, 0, 'profession-trial-mask');
    mask.addComponent(BlockInputEvents);
    const hero = state.heroes[uid];
    const map = game.config.maps.find(m => m.id === state.lastEncounter?.mapId);
    const reason = !map ? '先完成一场主线战斗，试演将沿用那一战的敌军。'
        : hero?.injured ? '这位武将正在养伤，恢复后可参加试演。'
        : !hero || !state.formation.includes(uid) ? '先在队伍编辑中安排这位武将上阵。' : '';
    const panel = inkPanel(mask, 690, reason ? 356 : 934, 0, 0, 'profession-trial');
    label(panel, game.getHeroDetail(uid)?.name + ' · 两路试演', 32, Ink.paper, 0, reason ? 110 : 414);
    inkButton(panel, '返回转职', 300, 66, 0, reason ? -100 : -398, () => mask.destroy());
    if (reason) {
        inkCenterText(panel, reason, 626, 23, Ink.gold, 0, 10);
        return;
    }
    let current: Node | undefined;
    const compare = (delay: 0 | 3) => {
        const pair = professionTrial(state, game.config, uid, delay);
        if (!pair) {
            label(panel, '战例已失效，请完成一场新的主线战斗。', 22, Ink.dim);
            return;
        }
        current?.destroy();
        const body = inkInset(panel, 650, 696, 0, 4);
        current = body;
        inkCenterText(body, map?.name + ' · ' + pair.enemy + (pair.count > 1 ? '等 ' + pair.count + ' 人' : '')
            + '  /  最近一战', 614, 23, Ink.gold, 0, 311);
        inkTab(body, '开场下令', delay === 0, 290, 60, -156, 242, () => { if (delay) compare(0); });
        inkTab(body, '3 秒后下令', delay === 3, 290, 60, 156, 242, () => { if (!delay) compare(3); });
        pair.results.forEach((side, i) => {
            const card = inkPanel(body, 300, 464, i ? 156 : -156, -42);
            const line = (text: string, y: number, size = 21, color = Ink.paper) =>
                inkCenterText(card, text, 274, size, color, 0, y);
            line(side.branch + ' · 一阶', 191, 26, Ink.gold);
            line(side.skill, 149, 24);
            cardLines(side.description, 268, 20).forEach((text, j) => line(text, 108 - j * 27, 20, Ink.dim));
            line(side.castSeconds === null ? '本场未能出招' : side.castSeconds + ' 秒出招', 13, 22,
                side.castSeconds === null ? Ink.loss : Ink.jade);
            const outcome = side.outcome === 'win' ? '胜' : side.outcome === 'lose' ? '败' : '超时';
            line(outcome + ' · 全队余血 ' + side.hp + '%', -38, 22, Ink.gold);
            line('个人输出 ' + side.damage + '  治疗 ' + side.healing, -82, 20);
            line('全队吸收 ' + side.absorbed + '  打断 ' + side.interrupts, -124, 20);
            line('最先倒地 · ' + (side.first || '无人'), -179, 20, Ink.dim);
        });
        label(body, '同阵容、同敌军，各下令一次。试演不耗材料，不改变转职。', 20, Ink.dim, 0, -309);
    };
    label(panel, '保持当前等级与装备，临时一阶，初始能量 600', 21, Ink.dim, 0, 373);
    compare(0);
}

/** 只预演当前出征队，玩家明确采用后再提交一次换位。 */
export function openPositionTrial(root: Node, game: GameSession, refresh: () => void): void {
    if (root.getChildByName('position-trial-mask')) return;
    const state = game.state;
    const { w, h } = pageSize(root);
    const mask = rect(root, w, h, ThemeColors.modalMask, 0, 0, 'position-trial-mask');
    mask.addComponent(BlockInputEvents);
    const panel = inkPanel(mask, 690, 902, 0, 0, 'position-trial');
    label(panel, '出征队 · 换位试阵', 32, Ink.paper, 0, 395);
    label(panel, '依次点两个位置，预演最近一战。伤员不参战。', 22, Ink.dim, 0, 342);
    inkButton(panel, '返回编队', 278, 66, -155, -372, () => mask.destroy());
    const slots = state.formation;
    const names = slots.map(uid => uid ? game.getHeroDetail(uid)?.name + (state.heroes[uid].injured ? '（伤）' : '') : '空位');
    const encounter = game.config.maps.find(m => m.id === state.lastEncounter?.mapId);
    let current: Node | undefined;
    const render = (from: number, to: number) => {
        current?.destroy();
        const body = inkInset(panel, 644, 606, 0, 0);
        current = body;
        const ready = from >= 0 && to >= 0;
        ['前排','后排'].forEach((title, i) => label(body, title, 21, Ink.gold, -269, 238 - i * 86));
        names.forEach((name, index) => {
            const selected = index === from || index === to;
            const text = ready && selected ? names[index === from ? to : from] : name;
            inkTab(body, text, selected, 168, 68, -130 + index % 3 * 178, 238 - Math.floor(index / 3) * 86, () => {
                if (ready || from < 0) render(index, -1);
                else if (index === from) render(-1, -1);
                else if (!slots[index] && !slots[from]) uiManager.toast('请选择一名上阵武将');
                else render(from, index);
            });
        });
        const summary = ready ? names[from] + ' 与 ' + names[to] + ' 互换 · 上方为新站位'
            : from >= 0 ? '已选' + names[from] + '，再点要交换的位置' : '上方为当前站位，也可与空位交换';
        label(body, summary, 21, Ink.gold, 0, 66);
        const pair = ready && positionTrial(state, game.config, from, to);
        if (pair) {
            label(body, encounter?.name + ' · ' + pair.enemy + '  /  沿用战术，不下指令', 21, Ink.dim, 0, 15);
            [pair.before, pair.after].forEach((s, i) => {
                const card = inkPanel(body, 292, 238, i ? 152 : -152, -141);
                const result = s.outcome === 'win' ? '胜' : s.outcome === 'lose' ? '败' : '超时';
                label(card, (i ? '换位后' : '原阵') + ' · ' + result, 25, Ink.gold, 0, 79);
                label(card, '先受击 · ' + (s.hit || '无人'), 21, Ink.paper, 0, 30);
                label(card, '先倒地 · ' + (s.first || '无人'), 21, Ink.paper, 0, -13);
                inkCenterText(card, '余血 ' + s.hp + '%   倒地 ' + s.downs + ' 次', 268, 21, Ink.jade, 0, -70);
            });
        } else {
            label(body, !encounter ? '完成首场主线战斗后，可用敌情比较站位。'
                : ready ? '战例不可用，仍可调整站位。' : '换位后可对照谁先受击、谁先倒地和全队余血。', 22, Ink.dim, 0, -109);
        }
        if (ready) inkButton(body, '采用站位', 278, 66, 155, -372, () => {
            const now = game.state;
            if (now.tower.pendingSettlementKey || now.expedition?.pendingSettlementKey) return uiManager.toast('请先完成战斗');
            if (state.activeSquadId !== now.activeSquadId || slots.some((id,i) => id !== now.formation[i])) {
                mask.destroy();
                refresh();
                return uiManager.toast('队伍已变化，请重新试阵');
            }
            const result = game.swapFormationSlots(state.activeSquadId, from, to);
            if (!result.ok) return uiManager.toast(result.message);
            mask.destroy();
            refresh();
            uiManager.toast('出征队站位已更新');
        }, 'primary');
        else inkButton(body, '重选位置', 278, 66, 155, -372, () => render(-1, -1));
    };
    render(-1, -1);
}

export function openArrayTrial(root: Node, game: GameSession, id: string, refresh: () => void): void {
    const state = game.state;
    const squad = state.squads.find(s => s.id === id);
    if (!squad || root.getChildByName('army-mask')) return;
    const { w, h } = pageSize(root);
    const mask = rect(root, w, h, ThemeColors.modalMask, 0, 0, 'army-mask');
    mask.addComponent(BlockInputEvents);
    const panel = inkPanel(mask, 690, 1010, 0, 0, 'army-panel');
    const current = squadStyle(state, id);
    label(panel, '阵法与协同  ·  ' + styles[current].name, 32, Ink.paper, 0, 450);
    label(panel, '步克骑，骑克弓，弓克步  ·  普攻增伤 12%  ·  策军中立', 22, Ink.gold, 0, 391);
    const units = squad.slots.map(uid => {
        const hero = uid && state.heroes[uid];
        const row = hero && game.config.heroes.find(h => h.id === hero.heroId);
        if (!hero || !row) return { name: '空位' };
        const troop = heroTroop(row);
        return { name: (hero.injured ? '伤' : troopName[troop]) + ' · ' + row.name,
            troop: hero.injured ? undefined : troop };
    });
    for (let i = 0; i < 3; i++) {
        const front = units[i], rear = units[i+3];
        const link = columnLink(front.troop, rear.troop);
        const card = inkInset(panel, 207, 204, (i-1)*218, 249);
        inkCenterText(card, front.name, 190, 23, Ink.paper, 0, 66);
        inkCenterText(card, rear.name, 190, 23, Ink.paper, 0, 23);
        label(card, link ? links[link].name : '未协同', 23, link ? Ink.jade : Ink.dim, 0, -23);
        inkCenterText(card, link ? links[link].desc : '步骑在前可协同', 194, 20, Ink.dim, 0, -67);
    }
    label(panel, '同列前后排均在场才协同，只影响普攻，半血及以下算残血。', 20, Ink.dim, 0, 108);
    const trial = formationTrials(state, game.config, id, squad.slots);
    const enemy = trial?.enemies.map(e => e.name + '·' + (e.troop ? troopName[e.troop] : '')).join('  ');
    let body: Node | undefined;
    const show = (style: ArrayStyle) => {
        body?.destroy();
        const area = inkInset(panel, 652, 454, 0, -156);
        body = area;
        styleIds.forEach((key,i) => inkTab(area, styles[key].name, key === style,
            143, 58, (i - 1.5)*154, 178, () => { if (style !== key) show(key); }, 23));
        label(area, styles[style].desc, 23, Ink.gold, 0, 104);
        if (trial) {
            inkCenterText(area, '最近一战  ·  ' + enemy, 602, 21, Ink.dim, 0, 47);
            const same = current === style;
            if (same) label(area, '切换上方阵法，与当前结果对照', 21, Ink.jade, 0, -58);
            (same ? [current] : [current,style]).forEach((key,i) => {
                const item = trial.results.find(t => t.style === key)!;
                const result = item.outcome === 'win' ? '胜' : item.outcome === 'lose' ? '败' : '超时';
                const title = i ? '试演' : '当前';
                const line = `${title}  ${styles[key].name}  ·  ${result}  ·  余血 ${item.hp/10}%  ·  倒地 ${item.downs} 次`;
                label(area, line, 23, i ? Ink.jade : Ink.paper, 0, -10-i*48);
            });
            const { report } = trial.results.find(t => t.style === style)!;
            const hits = Array.from(report.activity, ([k,n]) => links[k].name + ' ' + n).join('  ');
            inkCenterText(area, `克敌 ${report.dealt}  受克 ${report.taken}  ·  ${hits || '未触发协同'}`, 614, 21, Ink.paper, 0, -121);
            label(area, '同场自动试演，沿用战术，伤员缺席，不消耗资源。', 20, Ink.dim, 0, -177);
        } else {
            label(area, '完成主线战斗后，可在这里对照胜负与余血。', 22, Ink.dim, 0, 9);
            label(area, '一键布阵能自动排位选阵，保留当前武将。', 22, Ink.jade, 0, -64);
            label(area, '试炼塔在开层时确定阵法。', 21, Ink.dim, 0, -143);
        }
        inkButton(area, style === current ? '一键布阵' : '采用' + styles[style].name, 278, 66, 155, -282, () => {
            const result = current === style ? game.autoDeploy(id) : game.setSquadStyle(id, style);
            if (!result.ok) return uiManager.toast(result.message);
            mask.destroy();
            refresh();
            uiManager.toast('已采用' + styles[result.value.arrayStyle ?? 'plain'].name);
        }, 'primary');
    };
    inkButton(panel, '返回编队', 278, 66, -155, -438, () => mask.destroy());
    show(current);
}
