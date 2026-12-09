import { BlockInputEvents, Color, EventTouch, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, clear, FontSize, label, labelLeft, Palette, rect } from '../../ui/Ui';
import { wrapText } from './layout';

/** P5 试炼塔主页 + 楼层页：固定 10 层小组、7×9 翻格与战后入口。 */
export class TowerView extends SgPage {
    private inFloor = false;
    private overlay: Node | null = null;

    protected renderContent(): void {
        const content = this.beginRender('试炼塔');
        if (this.inFloor && this.params.session.getTowerFloorView()) {
            this.renderFloor(content);
        } else {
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
            .flatMap((s) => wrapText(s, 24));

        // 遮罩：盖住整屏（含标题栏）并吞掉底下的触控。
        const mask = rect(this.root, 750, screenH, new Color(4, 6, 10, 210), 0, 0, 'tower-guide-mask');
        mask.addComponent(BlockInputEvents);
        mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.hideGuide();
        });
        this.overlay = mask;

        const bodyH = bodyLines.length * 30;
        const setH = setRows.length * 34;
        const sheetH = 150 + bodyH + 46 + setH + 84;
        const sheet = rect(mask, 690, sheetH, Palette.panel, 0, 0, 'tower-guide');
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
        const overlay = rect(this.root, 720, 620, Palette.panel, 0, 0, 'tower-prep');
        this.overlay = overlay;
        label(overlay, `${floor} 层 · 战前准备`, 34, Palette.gold, 0, 246);
        label(overlay, failed ? '上次挑战失败：可先换编队、装备与战术，再从本层开始。'
            : '入塔要求出战武将无重伤；层内生命、能量与冷却在连续遭遇间保留。',
            20, Palette.text, 0, 184);
        const start = button(overlay, '开始挑战', 260, 58, 0, 90, () => {
            const result = this.params.session.startTowerFloor(floor);
            this.hideGuide();
            if (this.failToast(result, '进入试炼塔')) return;
            this.inFloor = true;
            this.render();
        }, Palette.accent, 25);
        this.skinNode(start, 'btn-primary');
        const entries: Array<[string, () => void]> = [
            ['换编队', () => this.params.nav.openFormation()],
            ['调整战术', () => this.params.nav.openTactics()],
            ['查看装备', () => this.params.nav.openWarehouse()],
        ];
        entries.forEach(([text, action], index) => {
            const btn = button(overlay, text, 200, 54, (index - 1) * 220, 0, action, Palette.panelLight, 21);
            this.skinNode(btn, 'btn-normal');
        });
        const close = button(overlay, '返回塔页', 220, 52, 0, -230, () => this.hideGuide(), Palette.panelLight, 21);
        this.skinNode(close, 'btn-normal');
    }

    destroy(): void {
        this.hideGuide();
        super.destroy();
    }

    private renderHome(parent: Node): void {
        const view = this.params.session.getTowerView();
        // 左对齐并给固定宽度：原来用居中标签，长文本从左侧被切掉。
        labelLeft(parent, `${view.realm} · 第 ${view.realm} 重天（${view.realm}/15）`, 600, 26, Palette.gold, -320, PAGE_TOP);
        labelLeft(parent, `最高解锁 ${view.maxUnlocked} / ${view.maxFloor} 层 · 最高通关 ${view.maxCleared} 层`, 600, 22, Palette.text, -320, PAGE_TOP - 42);
        const finished = view.maxCleared >= view.maxFloor;
        labelLeft(parent, finished ? '试炼塔已通关，可回看各层战绩' : view.unlocked ? view.nextMilestoneText : view.unlockText, 390, 20,
            view.unlocked ? Palette.heal : Palette.dim, -320, PAGE_TOP - 80);
        const guide = button(parent, '玩法说明 / 红色套装', 230, 44, 200, PAGE_TOP - 78,
            () => this.showGuide(), Palette.panelLight, 18);
        this.skinNode(guide, 'btn-normal');
        const resumeFloor = view.lastFailedFloor ?? view.resumeFloor;
        const resume = finished ? '重挑战终层'
            : view.lastFailedFloor !== null ? `从第 ${view.lastFailedFloor} 层继续` : `从第 ${view.resumeFloor} 层继续`;
        const start = button(parent, resume, 220, 56, -180, PAGE_TOP - 140, () => {
            if (!view.unlocked) {
                this.showGuide();
                return;
            }
            this.showPrep(finished ? view.maxFloor : resumeFloor, !finished && view.lastFailedFloor !== null);
        }, Palette.accent, 24);
        this.skinNode(start, 'btn-primary');
        const sweep = button(parent, `扫荡第 ${view.resumeFloor} 层`, 220, 56, 40, PAGE_TOP - 140, () => {
            const result = this.params.session.sweepTower(view.resumeFloor);
            this.failToast(result, '扫荡');
            this.render();
        }, Palette.panelLight, 22);
        this.skinNode(sweep, 'btn-normal');
        const continuous = button(parent, '连续扫荡', 180, 56, 240, PAGE_TOP - 140, () => {
            if (!view.unlocked) {
                this.showGuide();
                return;
            }
            const result = this.params.session.sweepTower(view.resumeFloor, true);
            this.failToast(result, '连续扫荡');
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(continuous, 'btn-normal');

        // 用 labelLeft：居中标签放在 -320 会把文字左半截出屏（运行时体检报过这一条）。
        labelLeft(parent, `第 ${view.groupStart}—${view.groupEnd} 层`, 300, 24, Palette.gold, -320, PAGE_TOP - 210);
        let y = PAGE_TOP - 250;
        for (const row of view.floors) {
            const text = `${String(row.floor).padStart(3, '0')} 层 · ${row.kind === 'boss' ? '首领' : row.kind === 'elite' ? '精英' : '普通'}`
                + `${row.cleared ? ' · 已首通' : row.sweepable ? ' · 可扫荡' : ''}`
                + `${row.chestTaken ? ' · 宝箱已取' : ' · 宝箱未取'}`
                + `${row.bestRounds !== undefined ? ` · 最佳 ${row.bestRounds} 回合` : ''}`;
            rect(parent, 690, 54, Palette.panel, 0, y);
            labelLeft(parent, text, 520, 20, row.available ? Palette.text : Palette.dim, -320, y);
            if (row.sweepable) {
                const btn = button(parent, '扫荡', 120, 48, 260, y, () => {
                    const result = this.params.session.sweepTower(row.floor);
                    this.failToast(result, '扫荡');
                    this.render();
                }, Palette.panelLight, 19);
                this.skinNode(btn, 'btn-normal');
            } else if (!row.configured) {
                label(parent, '尚未开放', 18, Palette.dim, 260, y);
            }
            y -= 62;
        }
    }

    private renderFloor(parent: Node): void {
        const view = this.params.session.getTowerFloorView()!;
        labelLeft(parent, `第 ${view.floor} 层 · ${view.name}`, 600, 24, Palette.gold, -320, PAGE_TOP);
        labelLeft(parent, `出口 ${view.gateOpen ? '已开启' : '守门未破'} · 宝箱 ${view.chestTaken ? '已取' : '未取'} · 当前 ${view.pos.x},${view.pos.y}`,
            600, 19, Palette.text, -320, PAGE_TOP - 38);
        const size = 58;
        const startY = PAGE_TOP - 110;
        for (const cell of view.cells) {
            const x = -180 + cell.x * size;
            const y = startY - cell.y * size;
            const visible = cell.state !== 'unknown';
            const text = visible ? this.cellText(cell.type, cell.cleared) : '?';
            const color = cell.state === 'current' ? Palette.gold
                : cell.state === 'openable' ? Palette.heal
                    : visible ? Palette.text : Palette.dim;
            const btn = button(parent, text, size - 6, size - 6, x, y, () => {
                if (cell.state !== 'openable') return;
                const result = this.params.session.advanceTowerCell(`${cell.x},${cell.y}`);
                if (this.failToast(result, '翻格')) return;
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
                }
                this.render();
            }, color, 18);
            this.skinNode(btn, cell.state === 'openable' ? 'btn-primary' : 'btn-normal');
        }
        const back = button(parent, '返回塔页', 180, 52, -110, startY - 9 * size - 34, () => {
            this.inFloor = false;
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(back, 'btn-normal');
        const prep = button(parent, '战前准备', 180, 52, 110, startY - 9 * size - 34, () => {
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
