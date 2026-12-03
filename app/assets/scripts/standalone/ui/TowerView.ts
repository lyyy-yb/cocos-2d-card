import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, clear, FontSize, label, Palette, rect } from '../../ui/Ui';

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

    /** 玩法说明与红色套装里程碑；未解锁时也能点开，不靠 toast 一闪而过。 */
    private showGuide(): void {
        this.hideGuide();
        const overlay = rect(this.root, 720, 700, Palette.panel, 0, 0, 'tower-guide');
        this.overlay = overlay;
        const guide = this.params.session.getTowerView().playGuideText;
        label(overlay, '试炼塔玩法说明', 34, Palette.gold, 0, 280);
        label(overlay, '击败涿郡近郊·张角后开放第 1 层', 22, Palette.dim, 0, 234);
        label(overlay, guide, 20, Palette.text, 0, 110);
        label(overlay, '焚天 150/200/250/300 · 神机 650/700/750/800 · 镇国 1150/1200/1250/1300',
            20, Palette.gold, 0, -60);
        const close = button(overlay, '知道了', 220, 56, 0, -268, () => this.hideGuide(), Palette.accent, 24);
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
        label(parent, `${view.realm} · 第 ${view.realm} 重天（${view.realm}/15）`, 26, Palette.gold, -320, PAGE_TOP);
        label(parent, `最高解锁 ${view.maxUnlocked} / ${view.maxFloor} 层 · 最高通关 ${view.maxCleared} 层`, 22, Palette.text, -320, PAGE_TOP - 42);
        label(parent, view.unlocked ? view.nextMilestoneText : view.unlockText, 20,
            view.unlocked ? Palette.heal : Palette.dim, -320, PAGE_TOP - 80);
        const guide = button(parent, '玩法说明 / 红色套装', 230, 44, 200, PAGE_TOP - 78,
            () => this.showGuide(), Palette.panelLight, 18);
        this.skinNode(guide, 'btn-normal');
        const resumeFloor = view.lastFailedFloor ?? view.resumeFloor;
        const resume = view.lastFailedFloor !== null ? `从第 ${view.lastFailedFloor} 层继续` : `从第 ${view.resumeFloor} 层继续`;
        const start = button(parent, resume, 220, 56, -180, PAGE_TOP - 140, () => {
            if (!view.unlocked) {
                this.showGuide();
                return;
            }
            this.showPrep(resumeFloor, view.lastFailedFloor !== null);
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

        label(parent, `第 ${view.groupStart}—${view.groupEnd} 层`, 24, Palette.gold, -320, PAGE_TOP - 210);
        let y = PAGE_TOP - 250;
        for (const row of view.floors) {
            const text = `${String(row.floor).padStart(3, '0')} 层 · ${row.kind === 'boss' ? '首领' : row.kind === 'elite' ? '精英' : '普通'}`
                + `${row.cleared ? ' · 已首通' : row.sweepable ? ' · 可扫荡' : ''}`
                + `${row.chestTaken ? ' · 宝箱已取' : ' · 宝箱未取'}`
                + `${row.bestRounds !== undefined ? ` · 最佳 ${row.bestRounds} 回合` : ''}`;
            rect(parent, 690, 54, Palette.panel, 0, y);
            label(parent, text, 20, row.available ? Palette.text : Palette.dim, -320, y);
            if (row.sweepable) {
                const btn = button(parent, '扫荡', 120, 42, 260, y, () => {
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
        label(parent, `第 ${view.floor} 层 · ${view.name}`, 24, Palette.gold, -320, PAGE_TOP);
        label(parent, `出口 ${view.gateOpen ? '已开启' : '守门未破'} · 宝箱 ${view.chestTaken ? '已取' : '未取'} · 当前 ${view.pos.x},${view.pos.y}`,
            19, Palette.text, -320, PAGE_TOP - 38);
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
