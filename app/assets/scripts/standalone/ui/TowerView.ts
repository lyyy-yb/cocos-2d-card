import { BlockInputEvents, Color, EventTouch, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, clear, outline, FontSize, label, labelLeft, Palette, rect } from '../../ui/Ui';
import { cardLines, wrapText } from './layout';
import { inkPanel } from './inkstyle';
import { trialFor } from '../domain/tower';
import { formationHealth } from '../domain/session';

/** P5 试炼塔主页 + 楼层页：固定 10 层小组、7×9 翻格与战后入口。 */
export class TowerView extends SgPage {
    private inFloor = false;
    private overlay: Node | null = null;
    private notice = '';

    init(params: unknown): void {
        const p = params as { session: import('../domain').GameSession };
        // 若存档或当前会话已有进行中的塔层，重进试炼塔直接回到该层，避免被踢回塔外主页。
        this.inFloor = !!p?.session?.getTowerFloorView?.();
        super.init(params);
    }

    onShow(params?: unknown): void {
        // 从编队/战术/仓库/战斗返回时先清掉旧弹层，防止战前准备弹层卡在屏幕上。
        this.hideGuide();
        if (this.params?.session?.getTowerFloorView?.()) {
            this.inFloor = true;
        }
        super.onShow(params);
    }

    protected renderContent(): void {
        const content = this.beginRender('试炼塔', 'bg-tower-exterior');
        if (this.inFloor && this.params.session.getTowerFloorView()) {
            this.renderFloor(content);
        } else {
            this.inFloor = false;
            this.renderHome(content);
        }
    }

    /**
     * 玩法说明与红色套装里程碑；未解锁时也能点开，不靠 toast 一闪而过。
     *
     * <p>按段拆开：「开放条件」「楼层玩法」「红色套装」，长句按字数折行，
     * 三套红装各占一行（原来一长串横排读不出来）。弹层高度由行数决定，
     * 遮罩盖住整屏并拦住底下的触控。
     */
    private showGuide(): void {
        this.hideGuide();
        const layout = this.pageLayout;
        const screenH = layout?.height ?? 1334;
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
        const mask = rect(this.root, 750, Math.max(screenH, 2400), new Color(4, 6, 10, 210), 0, 0, 'tower-guide-mask');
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
        const close = button(sheet, '知道了', 220, 52, 0, -sheetH / 2 + 42, () => this.hideGuide(),
            Palette.accent, 22);
        this.skinNode(close, 'btn-primary');
    }

    private hideGuide(): void {
        if (this.overlay?.isValid) {
            clear(this.overlay);
            this.overlay.removeFromParent();
            this.overlay.destroy();
        }
        this.overlay = null;
    }

    /** 战前准备：进层前先给换编队/战术/装备的入口，不把玩家直接丢进 7×9。 */
    private showPrep(floor: number, failed: boolean): void {
        this.hideGuide();
        const screenH = this.pageLayout?.height ?? 1334;
        // 补齐整屏半透遮罩与 BlockInputEvents，避免点弹层外部穿透到底下棋盘或按钮。
        const mask = rect(this.root, 750, Math.max(screenH, 2400), new Color(4, 6, 10, 210), 0, 0, 'tower-prep-mask');
        mask.addComponent(BlockInputEvents);
        mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.hideGuide();
        });
        this.overlay = mask;

        const overlay = rect(mask, 700, 560, Palette.panel, 0, 0, 'tower-prep');
        this.skinNode(overlay, 'panel-dialog');
        overlay.addComponent(BlockInputEvents);
        label(overlay, `${floor} 层 · 战前准备`, 34, Palette.gold, 0, 216);
        const { config, session } = this.params;
        const run = session.state.tower.floorRun;
        const trial = trialFor(config, run?.floor === floor ? run : { floor, guardRevision: 2 });
        session.refreshInjuries();
        const health = formationHealth(session);
        const hint = health.wounded
            ? `编队重伤 ${health.wounded} 人，需草药 ${health.need} 份${health.missing ? '，缺 ' + health.missing + ' 份' : ''}。可换健康武将，或等 ${Math.ceil(health.seconds / 60)} 分钟自然恢复。`
            : failed
            ? '上次挑战失败：可先换编队、装备与战术，再从本层开始。'
            : '入塔要求出战武将无重伤；层内生命、能量与冷却在连续遭遇间保留。';
        wrapText(hint, 26).forEach((line, idx) => {
            label(overlay, line, 20, Palette.text, 0, 158 - idx * 30);
        });
        const start = button(overlay, health.wounded ? '去医帐' : '开始挑战', 280, 58, 0, 62, () => {
            if (health.wounded) {
                this.hideGuide();
                this.params.nav.openRecover();
                return;
            }
            const result = this.params.session.startTowerFloor(floor);
            this.hideGuide();
            if (this.failToast(result, '进入试炼塔')) return;
            this.inFloor = true;
            this.notice = '';
            this.render();
        }, Palette.accent, 25);
        this.skinNode(start, 'btn-primary');
        const entries: Array<[string, () => void]> = [
            ['换编队', () => { this.hideGuide(); this.params.nav.openFormation(); }],
            ['调整战术', () => { this.hideGuide(); this.params.nav.openTactics(); }],
            ['查看装备', () => { this.hideGuide(); this.params.nav.openWarehouse(); }],
        ];
        entries.forEach(([text, action], index) => {
            const btn = button(overlay, text, 196, 54, (index - 1) * 214, -36, action, Palette.panelLight, 21);
            this.skinNode(btn, 'btn-normal');
        });
        if (trial) {
            const names = trial.enemyIds.map(id => config.enemies.find(e => e.id === id)!.name);
            label(overlay, '守将  ·  ' + names.join('、'), 23, Palette.gold, 0, -96);
            labelLeft(overlay, trial.hint, 632, 21, Palette.text, -316, -134);
        }
        const close = button(overlay, '返回塔页', 220, 52, 0, -196, () => this.hideGuide(), Palette.panelLight, 21);
        this.skinNode(close, 'btn-normal');
    }

    destroy(): void {
        this.hideGuide();
        super.destroy();
    }

    private renderHome(parent: Node): void {
        const view = this.params.session.getTowerView();
        // 左对齐并给固定宽度：去掉重复的境数前缀。
        labelLeft(parent, `第 ${view.realm} 重天（${view.realm}/15）`, 600, 26, Palette.gold, -320, PAGE_TOP);
        labelLeft(parent, `最高解锁 ${view.maxUnlocked} / ${view.maxFloor} 层 · 最高通关 ${view.maxCleared} 层`, 600, 22, Palette.text, -320, PAGE_TOP - 42);
        const finished = view.maxCleared >= view.maxFloor;
        labelLeft(parent, finished ? '试炼塔已通关，可回看各层战绩' : view.unlocked ? view.nextMilestoneText : view.unlockText, 390, 20,
            view.unlocked ? Palette.heal : Palette.dim, -320, PAGE_TOP - 80);
        const guide = button(parent, '玩法说明 / 红色套装', 230, 44, 200, PAGE_TOP - 78,
            () => this.showGuide(), Palette.panelLight, 18);
        this.skinNode(guide, 'btn-normal');
        const resumeFloor = view.lastFailedFloor ?? view.resumeFloor;
        const resume = !view.unlocked ? '前往涿郡解锁 ›'
            : finished ? '重挑战终层'
            : view.lastFailedFloor !== null ? `从第 ${view.lastFailedFloor} 层继续` : `从第 ${view.resumeFloor} 层继续`;
        const start = button(parent, resume, 220, 56, -210, PAGE_TOP - 140, () => {
            if (!view.unlocked) {
                this.params.nav.back();
                this.params.nav.openExpedition();
                return;
            }
            this.showPrep(finished ? view.maxFloor : resumeFloor, !finished && view.lastFailedFloor !== null);
        }, Palette.accent, 22);
        this.skinNode(start, 'btn-primary');
        // 扫荡必须指向已首通的最高层（maxCleared），不能传尚未通关的 resumeFloor。
        const canSweep = view.unlocked && view.maxCleared >= 1;
        const sweepTarget = Math.max(1, view.maxCleared);
        const sweep = button(parent, canSweep ? `扫荡第 ${sweepTarget} 层` : '首通后可扫荡', 220, 56, 20, PAGE_TOP - 140, () => {
            if (!view.unlocked) { this.showGuide(); return; }
            if (!canSweep) return;
            const result = this.params.session.sweepTower(sweepTarget);
            if (!this.failToast(result, '扫荡')) {
                this.notice = `已扫荡第 ${sweepTarget} 层`;
            }
            this.render();
        }, canSweep ? Palette.panelLight : Palette.panel, 21);
        this.skinNode(sweep, canSweep ? 'btn-normal' : 'btn-disabled');
        const continuous = button(parent, '连续扫荡', 180, 56, 230, PAGE_TOP - 140, () => {
            if (!view.unlocked) {
                this.showGuide();
                return;
            }
            if (!canSweep) return;
            const result = this.params.session.sweepTower(1, true);
            if (!this.failToast(result, '连续扫荡') && result.ok) {
                const next = result.value.reason === 'next-uncleared' && this.params.session.getTowerFloorView();
                this.inFloor = !!next;
                this.notice = `已连续扫荡 ${result.value.floors.length} 层` + (next ? ` · 进入第 ${next.floor} 层` : '');
            }
            this.render();
        }, canSweep ? Palette.panelLight : Palette.panel, 21);
        this.skinNode(continuous, canSweep ? 'btn-normal' : 'btn-disabled');

        let listTop = PAGE_TOP - 210;
        if (this.notice) {
            labelLeft(parent, this.notice, 640, 19, Palette.heal, -320, PAGE_TOP - 188);
            listTop = PAGE_TOP - 224;
        }
        // 用 labelLeft：居中标签放在 -320 会把文字左半截出屏（运行时体检报过这一条）。
        labelLeft(parent, `第 ${view.groupStart}—${view.groupEnd} 层`, 300, 24, Palette.gold, -320, listTop);
        const state = this.params.session.state;
        const next = this.params.config.maps.find(m => state.maps[m.id]?.unlocked && !state.maps[m.id]?.firstCleared);
        if (next && !state.tower.floorRun && !state.expedition) {
            this.skinNode(button(parent, '去主线 · ' + next.name, 286, 46, 177, listTop, () => {
                this.params.nav.back();
                this.params.nav.openExpedition();
            }, Palette.panelLight, 20), 'btn-normal');
        }
        let y = listTop - 52;
        for (const row of view.floors) {
            const text = `${String(row.floor).padStart(3, '0')} 层 · ${row.kind === 'boss' ? '首领' : row.kind === 'elite' ? '精英' : '普通'}`
                + `${row.cleared ? ' · 已首通' : row.sweepable ? ' · 可扫荡' : ''}`
                + `${row.chestTaken ? ' · 宝箱已取' : ' · 宝箱未取'}`
                + `${row.bestRounds !== undefined ? ` · 最佳 ${row.bestRounds} 回合` : ''}`;
            const card = rect(parent, 690, 54, Palette.panel, 0, y);
            this.skinNode(card, 'panel-main');
            labelLeft(parent, text, 520, 20, row.available ? Palette.text : Palette.dim, -320, y);
            if (row.sweepable) {
                const btn = button(parent, '扫荡', 120, 48, 260, y, () => {
                    const result = this.params.session.sweepTower(row.floor);
                    this.failToast(result, '扫荡');
                    this.render();
                }, Palette.panelLight, 19);
                this.skinNode(btn, 'btn-normal');
            } else if (!row.cleared && row.configured) {
                const herbs = this.params.config.towerFloors.find(r => r.floor === row.floor)?.firstClearReward.herb;
                if (herbs) label(parent, '首通草药 +' + herbs, 18, Palette.heal, 260, y);
            } else if (!row.configured) {
                label(parent, '尚未开放', 18, Palette.dim, 260, y);
            }
            y -= 62;
        }
    }

    private renderFloor(parent: Node): void {
        const view = this.params.session.getTowerFloorView()!;
        const pendingKey = this.params.session.state.tower.pendingSettlementKey
            ?? this.params.session.state.tower.floorRun?.pendingCell
            ?? null;
        labelLeft(parent, view.name, 600, 24, Palette.gold, -320, PAGE_TOP);
        const goal = view.guardTargets ? '待击败 ' + view.guardTargets.filter(g=>!g.won).map(g=>g.key).join(' / ')
            : '出口 ' + (view.gateOpen ? '已开启' : '守门未破');
        labelLeft(parent, `${goal} · 宝箱 ${view.chestTaken ? '已取' : '未取'} · 当前 ${view.pos.x},${view.pos.y}`,
            640, 19, Palette.text, -320, PAGE_TOP - 36);
        const hint = this.notice || (!view.gateOpen && view.guardHint);
        if (hint) {
            labelLeft(parent, hint, 640, 19, Palette.gold, -320, PAGE_TOP - 68);
        }
        const size = 64;
        const startY = PAGE_TOP - (hint ? 132 : 102);
        const board = rect(parent, size * 7 + 24, size * 9 + 24, new Color(18, 24, 30, 230), 0, startY - 4 * size);
        outline(board, size * 7 + 24, size * 9 + 24, Palette.goldDim, 2);
        for (const cell of view.cells) {
            // 7 列（0..6）严格居中对齐，消除原硬编码 -180 造成的偏心。
            const x = (cell.x - 3) * size;
            const y = startY - cell.y * size;
            const visible = cell.state !== 'unknown';
            const text = cell.state === 'current' ? '队' : !visible ? '·'
                : cell.type === 'gate' && view.gateOpen ? '开' : this.cellText(cell.type, cell.cleared);
            const color = cell.state === 'current' ? Palette.gold
                : cell.state === 'openable' ? Palette.heal
                    : visible ? Palette.text : Palette.dim;
            const btn = button(parent, text, size - 6, size - 6, x, y, () => {
                if (pendingKey) {
                    this.notice = '本层有未完成的守关战，请先点下方「继续守关战」';
                    this.render();
                    return;
                }
                if (cell.state !== 'openable') {
                    this.notice = cell.type === 'gate' && !view.gateOpen
                        ? '请先击败本层守关敌人再开启登塔门'
                        : '只能翻开相邻高亮的格子';
                    this.render();
                    return;
                }
                const result = this.params.session.advanceTowerCell(`${cell.x},${cell.y}`);
                if (this.failToast(result, '翻格')) return;
                this.notice = '';
                if (result.ok && result.value.settlementKey) {
                    this.params.nav.openBattle({
                        settlementKey: result.value.settlementKey,
                        nodeLabel: `${view.floor} 层 · 守关战`,
                        source: 'tower',
                        floor: view.floor,
                        // 战斗页的 kind 没有 'normal'，塔里的普通层按普通战处理。
                        kind: view.kind === 'normal' ? 'battle' : view.kind,
                    });
                    return;
                }
                if (result.ok && result.value.completed && !this.params.session.getTowerFloorView()) {
                    this.inFloor = false;
                    this.notice = `第 ${view.floor} 层已通关`;
                }
                this.render();
            }, color, 20);
            this.skinNode(btn, cell.state === 'openable' ? 'btn-primary' : visible ? 'btn-normal' : 'btn-disabled');
            if (cell.state === 'current' || cell.state === 'openable') {
                outline(btn, size - 8, size - 8, cell.state === 'current' ? Palette.gold : Palette.heal, 3);
            }
        }
        const footerY = startY - 9 * size - 24;
        if (pendingKey) {
            const resumeBattle = button(parent, '继续守关战', 320, 54, 0, footerY, () => {
                this.params.nav.openBattle({
                    settlementKey: pendingKey,
                    nodeLabel: `${view.floor} 层 · 守关战`,
                    source: 'tower',
                    floor: view.floor,
                    kind: view.kind === 'normal' ? 'battle' : view.kind,
                });
            }, Palette.accent, 23);
            this.skinNode(resumeBattle, 'btn-primary');
            return;
        }
        const back = button(parent, '返回塔页', 180, 52, -110, footerY, () => {
            this.inFloor = false;
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(back, 'btn-normal');
        const prep = button(parent, '战前准备', 180, 52, 110, footerY, () => {
            this.showPrep(view.floor, false);
        }, Palette.panelLight, 21);
        this.skinNode(prep, 'btn-normal');
    }

    private cellText(type: string, cleared: boolean): string {
        if (cleared) return '·';
        switch (type) {
            case 'entry': return '入';
            case 'battle': return '敌';
            case 'elite': return '精';
            case 'boss': return '首';
            case 'chest': return '箱';
            case 'hidden': return '?';
            case 'gate': return '门';
            case 'event': return '事';
            case 'herb': return '药';
            default: return '·';
        }
    }
}
