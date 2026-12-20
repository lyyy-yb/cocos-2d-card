import { uiManager } from '../../ui/framework/UIManager';
import { enemyTroop, styles, squadStyle, troopName } from '../domain/fieldTactics';
import { guardArt } from './guardArt';
import { BlockInputEvents, EventTouch, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, clear, label, labelLeft, Palette, rect, roundRect, Radius } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import { assetRepo } from '../../core/AssetRepo';
import { cardLines } from './layout';
import { Ink, inkPanel, inkButton, inkFigure } from './inkstyle';
import { floorKind, towerGuard, towerCellAt, towerFloorOf, trialFor } from '../domain/tower';
import { formationTrials } from '../domain/lineupTrial';
import { formationHealth } from '../domain/session';
import { resourceName } from './components';

export class TowerView extends SgPage {
    private overlay: Node | null = null;
    private selected = 0;
    private pendingBattleReturn = false;

    onShow(params?: unknown): void {
        this.hideGuide();
        // 从战斗返回后回到续战层；从编辑队伍/战术/工坊返回则保留当前浏览层（P0-5/QX4）。
        if (this.pendingBattleReturn) {
            this.pendingBattleReturn = false;
            this.selected = 0;
        } else {
            const p = params as { focusFloor?: number } | undefined;
            if (typeof p?.focusFloor === 'number' && Number.isFinite(p.focusFloor) && p.focusFloor > 0) {
                this.selected = Math.floor(p.focusFloor);
            }
        }
        super.onShow(params);
        this.scrollToTop();
    }

    protected renderContent(): void {
        const page = this.beginInkRender('试炼塔', 'bg-tower-exterior');
        const { session, config, nav } = this.params;
        const base = session.getTowerView();
        const { floorRun: run, pendingSettlementKey: key } = session.state.tower;
        // T1：详情按所选层读取；浏览窗口跟随所选层（会话纯查询），续战进度不受影响。
        const floor = key && run ? run.floor : this.selected || base.resumeFloor;
        const view = key && run ? base : session.getTowerView(floor);
        const kind = floorKind(config, floor);
        const title = kind === 'boss' ? '首领' : kind === 'elite' ? '精英' : '守军';
        const row = towerFloorOf(config, floor);
        const record = session.state.tower.floors[floor];
        const guard = key && run ? towerCellAt(config, run, key.split(':')[2]) : towerGuard(config, floor);
        let y = PAGE_TOP + 37;
        labelLeft(page, '第 ' + floor + ' 层  ·  ' + title, 432, 34, Palette.text, -340, y);
        inkButton(page, '玩法与红装', 190, 54, 246, y, () => this.showGuide(), 'normal', 21);
        y -= 66;
        if (!view.unlocked || !guard || !row) {
            label(page, view.unlockText || '守军尚未就绪', 25, Palette.gold, 0, y - 64);
            inkButton(page, '前往探索', 300, 62, 0, y - 166, () => nav.openExpedition(), 'primary');
            return;
        }
        labelLeft(page, '最高通关 ' + view.maxCleared + ' / ' + view.maxFloor + '    ·    ' + view.nextMilestoneText, 678, 22, Palette.gold, -339, y);
        const ids = guard.enemyIds ?? [];
        // 敌方后排离我方最远。阵位索引和战斗装配相同。
        ids.forEach((id, i) => {
            const enemy = config.enemies.find(e => e.id === id);
            if (!enemy) return;
            const card = roundRect(page, 218, 166, Radius.card, Palette.panel, (i % 3 - 1) * 234,
                y - (i < 3 && ids.length > 3 ? 294 : 116), 'guard-' + i);
            const seal = label(card, enemy.name.slice(0, 1), 42, Palette.gold, 0, 17);
            void assetRepo.roleStandFrame(guardArt(enemy.artId)).then(frame => {
                if (!card.isValid || !frame) return;
                seal.node.active = false;
                inkFigure(card, frame, 138, 106, 0, 18);
            });
            label(card, i < 3 ? '前' : '后', 18, Palette.dim, -84, 58);
            label(card, troopName[enemyTroop[enemy.id]], 21, Palette.gold, 84, 58);
            label(card, enemy.name, 23, i === 0 ? Palette.gold : Palette.text, 0, -54);
        });
        y -= ids.length > 3 ? 413 : 235;
        const health = formationHealth(session);
        const squad = (key && run ? run.formation : session.state.formation).map(id =>
            id ? session.getHeroDetail(id)?.name || '空位' : '空位');
        const team = inkPanel(page, 686, 116, 0, y - 32);
        const style = key && run ? run.arrayStyle ?? 'plain' : squadStyle(session.state);
        labelLeft(team, styles[style].name + '前排    ' + squad.slice(0,3).join('   ·   '), 476, 22, Palette.text, -320, 22);
        labelLeft(team, styles[style].name + '后排    ' + squad.slice(3).join('   ·   '), 476, 22, Palette.text, -320, -22);
        if (!key && !health.wounded) inkButton(team, '一键布阵', 152, 60, 246, 0, () => {
            const result = session.autoDeploy(session.state.activeSquadId, floor);
            if (!result.ok) return uiManager.toast(result.message);
            this.render();
            // QX3-a：一键布阵带本次评分理由。
            uiManager.toast('已按第 ' + floor + ' 层守军布' + styles[result.value.arrayStyle ?? 'plain'].name
                + (result.value.deployReason ? ' · ' + result.value.deployReason : ''));
        }, 'normal', 22);
        else label(team, health.ready + '/6', 26, Palette.jade, 284, 0);
        y -= 144;
        const start = key ? '继续守关战' : health.wounded ? '前往医帐' : record?.firstCleared ? '重战本层' : '挑战第 ' + floor + ' 层';
        inkButton(page, start, 302, 72, -192, y, () => {
            if (!key && health.wounded) { nav.openRecover(); return; }
            const result = key ? { ok:true as const, value:key } : session.challengeTowerFloor(floor);
            if (!result.ok) { this.failToast(result, '挑战'); return; }
            this.pendingBattleReturn = true;
            nav.openBattle({ settlementKey: result.value, nodeLabel: '第 ' + floor + ' 层 · ' + title,
                source:'tower', floor, kind:kind === 'normal' ? 'battle' : kind });
        }, 'primary', 26);
        inkButton(page, '编辑队伍', 178, 72, 65, y, () => nav.openFormation());
        inkButton(page, '战术', 168, 72, 259, y, () => nav.openTactics());
        y -= 82;
        const rewards = Object.entries(row.firstClearReward).filter(([,n]) => n).map(([k,n]) => resourceName(k) + n);
        // QX4-a：严格按当前层 ID 展示本层首通奖励与图纸（不再混入下一里程碑蓝图），用配方 ID 校验状态。
        const floorBps = view.currentFloorBlueprints ?? [];
        const ownedBpIds = new Set(Object.values(session.state.items).map(it => it.blueprintId));
        const bpStatus = (id: string): string => {
            if (ownedBpIds.has(id) || session.state.ownedUniqueEquipment.includes(id)) return '已拥有';
            if (!session.state.knownBlueprintIds.includes(id)) return '未获图纸';
            const quote = session.costOf('forge', id);
            if (quote.ok && !Object.values(quote.value.missing).some(v => (v ?? 0) > 0)) return '已学·可打造';
            return quote.ok && quote.value.missing.qualityLocked ? '已学·工坊等级不足' : '已学·缺料';
        };
        const bpText = floorBps.length
            ? ' + 蓝图「' + floorBps.map(bp => `${bp.name}（${bpStatus(bp.id)}）`).join('」「') + '」'
            : '';
        const ownedText = floorBps.length
            ? '（' + floorBps.map(bp => `${bp.name}·${bpStatus(bp.id)}`).join('、') + '）'
            : '';
        const learnableBp = floorBps.find(bp => session.state.knownBlueprintIds.includes(bp.id));
        labelLeft(page, record?.firstCleared ? '本层已通关 · 重战不重复发放首通奖励' + ownedText
            : '本层首通  ' + (rewards.join('  ') || '无') + bpText, learnableBp ? 554 : 686, 21, Palette.gold, -343, y);
        if (learnableBp) {
            inkButton(page, '看蓝图', 120, 44, 280, y, () => nav.openWorkshop(learnableBp.id), 'normal', 19);
        }
        // QX4-b：分段目标一行。
        labelLeft(page, view.segmentHint, 686, 20, Palette.dim, -343, y - 26);
        let hasFailTip = false;
        if (view.lastFailedFloor === floor && session.state.formation.some(Boolean)) {
            const squad = session.state.squads.find(x => x.id === session.state.activeSquadId);
            const trials = formationTrials(session.state, config, session.state.activeSquadId,
                squad?.slots ?? session.state.formation, floor);
            const cur = squadStyle(session.state);
            const curResult = trials?.results.find(r => r.style === cur);
            const rankOutcome = (o: string) => o === 'win' ? 0 : o === 'timeout' ? 1 : 2;
            const betterThan = (a: NonNullable<typeof curResult>, b: NonNullable<typeof curResult>): number => {
                const diffOut = rankOutcome(a.outcome) - rankOutcome(b.outcome);
                if (diffOut !== 0) return diffOut;
                if (a.downs !== b.downs) return a.downs - b.downs;
                if (a.hp !== b.hp) return b.hp - a.hp;
                return a.outcome === 'win' ? a.ticks - b.ticks : b.ticks - a.ticks;
            };
            const better = trials && curResult
                ? trials.results.filter(r => r.style !== cur && betterThan(r, curResult) < 0).sort(betterThan)[0]
                : undefined;
            if (better && curResult) {
                const names: Record<string, string> = { plain: '平阵', scale: '鱼鳞', arrow: '锋矢', wing: '雁行' };
                const reason = better.outcome === 'win' && curResult.outcome !== 'win' ? '试演可胜'
                    : better.downs < curResult.downs ? `试演倒地更少（${curResult.downs}→${better.downs}）`
                    : better.hp > curResult.hp ? `试演余血更高（${Math.round(curResult.hp / 10)}%→${Math.round(better.hp / 10)}%）`
                    : better.outcome === 'win' ? `试演更快（${better.ticks} 帧）`
                    : `试演撑更久（${curResult.ticks}→${better.ticks} 帧）`;
                labelLeft(page, `败后可试：改${names[better.style]}（${reason}）`, 686, 20, Palette.heal, -343, y - 54);
                hasFailTip = true;
            } else if (curResult) {
                labelLeft(page, '败后可试：当前阵法四阵试演持平或最优，建议换位、补装或升战力', 686, 20, Palette.dim, -343, y - 54);
                hasFailTip = true;
            }
        }
        y -= hasFailTip ? 88 : 62;
        const hint = trialFor(config, {floor,guardRevision:2})?.hint;
        if (hint) for (const line of cardLines(hint,672,21)) {
            labelLeft(page, line, 672, 21, Palette.text, -336, y);
            y -= 34;
        }
        // E3：守关层展示上次通关所用方案与自选目标（选中即挑战时判定，达成只记一次）。
        // T2：明确标注「当前编成」，提醒玩家改名/换人后名单跟随方案变动。
        const floorRow = view.floors.find(f => f.floor === floor);
        if (floorRow?.lastSquad) {
            labelLeft(page, '上次通关所用方案：' + floorRow.lastSquad.name + ' · 当前编成：' + floorRow.lastSquad.heroes.join('、'),
                672, 20, Palette.dim, -336, y);
            y -= 34;
        }
        if (floorRow?.goals?.length) {
            if (key) {
                // T3：待结算期间目标已锁定，只展示不可点。
                const chosen = floorRow.goals.find(g => g.selected);
                labelLeft(page, '自选目标：' + (chosen ? chosen.name + '（战斗待结算，暂不可改）' : '未选（战斗待结算，暂不可改）'), 672, 20, Palette.dim, -336, y);
                y -= 34;
            } else {
                labelLeft(page, '自选目标（选一处，胜利时判定，不涉奖励）', 672, 20, Palette.gold, -336, y);
                y -= 42;
                let gx = -220;
                for (const goal of floorRow.goals) {
                    const met = goal.selected && goal.met;
                    inkButton(page, goal.name + (met ? ' · 已达成' : ''), 208, 58, gx, y, () => {
                        const result = session.setTowerGoal(floor, goal.selected ? null : goal.id);
                        if (!result.ok) { this.failToast(result, '选目标'); return; }
                        this.render();
                    }, goal.selected ? 'primary' : 'normal', 20);
                    gx += 224;
                }
                y -= 76;
            }
        }
        y -= this.inlineGuide(page, y + 10);
        if (key || !view.maxCleared) return;
        const missed = Object.values(session.state.tower.floors).filter(f => f.firstCleared && !f.chestTaken).length;
        y -= 19;
        inkButton(page, '上一层', 165, 54, -258, y, () => this.select(Math.max(1, floor - 1)));
        inkButton(page, '最高层', 165, 54, -82, y, () => this.select(view.maxUnlocked));
        inkButton(page, '下一层', 165, 54, 94, y, () => this.select(Math.min(view.maxUnlocked, floor + 1)));
        inkButton(page, '扫荡', 152, 54, 266, y, () => {
            if (!missed) { this.failToast({ok:false,message:'已通关楼层的宝箱均已领取'}, '扫荡'); return; }
            const result = session.sweepTower(1, true);
            if (!result.ok) { this.failToast(result, '扫荡'); return; }
            this.select(view.maxUnlocked);
        });
        label(page, '已通关楼层还有 ' + missed + ' 个宝箱可扫荡补领', 20, Palette.dim, 0, y - 60);
    }

    private select(floor: number): void {
        this.selected = floor;
        this.scrollToTop();
        this.render();
    }

    private showGuide(): void {
        this.hideGuide();
        const layout = this.pageLayout;
        const screenH = Math.max(layout?.height ?? 1334, 2400);
        const view = this.params.session.getTowerView();
        const sentences = view.playGuideText.split('。').map((s) => s.trim()).filter((s) => s.length > 0);
        const setSentence = sentences.find((s) => s.includes('：')) ?? '';
        const setTitle = setSentence.includes('：') ? setSentence.split('：')[0] : '红色套装';
        const setRows = setSentence.includes('：')
            ? setSentence.split('：')[1].split('、').filter((s) => s.length > 0)
            : [];
        const bodyLines = sentences
            .filter((s) => s !== setSentence)
            .flatMap((s) => cardLines(s, 600, 19));

        // 遮罩：按真机全屏尺寸盖住整屏（含标题栏与底部安全区）并吞掉底下的触控。
        const mask = rect(this.root, 750, Math.max(screenH, 2400), ThemeColors.modalMask, 0, 0, 'tower-guide-mask');
        mask.addComponent(BlockInputEvents);
        mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.hideGuide();
        });
        this.overlay = mask;

        const bodyH = bodyLines.length * 30;
        const setH = setRows.length * 34;
        const sheetH = 156 + bodyH + 46 + setH + 88;
        const sheet = inkPanel(mask, 690, sheetH, 0, 0, 'tower-guide');
        sheet.addComponent(BlockInputEvents);
        const top = sheetH / 2;
        label(sheet, '试炼塔玩法说明', 30, Palette.gold, 0, top - 34);
        labelLeft(sheet, '开放条件', 600, 20, Palette.gold, -300, top - 72);
        labelLeft(sheet, '击败涿郡近郊·张角后开放第 1 层', 600, 19, Palette.dim, -300, top - 100);
        let y = top - 138;
        labelLeft(sheet, '楼层玩法', 600, 20, Palette.gold, -300, y);
        y -= 32;
        for (const line of bodyLines) {
            labelLeft(sheet, line, 600, 19, Palette.text, -300, y);
            y -= 30;
        }
        y -= 10;
        labelLeft(sheet, setTitle, 600, 20, Palette.gold, -300, y);
        y -= 34;
        for (const row of setRows) {
            labelLeft(sheet, row, 600, 19, Palette.gold, -300, y);
            y -= 34;
        }
        inkButton(sheet, '知道了', 220, 52, 0, -sheetH / 2 + 42, () => this.hideGuide(), 'primary', 22);
    }

    private hideGuide(): void {
        if (this.overlay?.isValid) {
            clear(this.overlay);
            this.overlay.removeFromParent();
            this.overlay.destroy();
        }
        this.overlay = null;
    }

}
