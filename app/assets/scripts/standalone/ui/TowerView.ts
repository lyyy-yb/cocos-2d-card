import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, Palette, rect } from '../../ui/Ui';

/** P5 试炼塔主页 + 楼层页：固定 10 层小组、7×9 翻格与战后入口。 */
export class TowerView extends SgPage {
    private inFloor = false;

    protected render(): void {
        const content = this.beginRender('试炼塔');
        if (this.inFloor && this.params.session.getTowerFloorView()) {
            this.renderFloor(content);
        } else {
            this.renderHome(content);
        }
    }

    private renderHome(parent: Node): void {
        const view = this.params.session.getTowerView();
        label(parent, `${view.realm} · 第 ${view.realm} 重天（${view.realm}/15）`, 26, Palette.gold, -320, PAGE_TOP);
        label(parent, `最高解锁 ${view.maxUnlocked} / ${view.maxFloor} 层 · 最高通关 ${view.maxCleared} 层`, 22, Palette.text, -320, PAGE_TOP - 42);
        label(parent, view.unlocked ? view.nextMilestoneText : view.unlockText, 20,
            view.unlocked ? Palette.heal : Palette.dim, -320, PAGE_TOP - 80);
        const resume = view.lastFailedFloor !== null ? `从第 ${view.lastFailedFloor} 层继续` : `从第 ${view.resumeFloor} 层继续`;
        const start = button(parent, resume, 220, 56, -180, PAGE_TOP - 140, () => {
            const result = this.params.session.startTowerFloor(view.lastFailedFloor ?? view.resumeFloor);
            if (this.failToast(result, '进入试炼塔')) return;
            this.inFloor = true;
            this.render();
        }, Palette.accent, 24);
        this.skinNode(start, 'btn-primary');
        const sweep = button(parent, `扫荡第 ${view.resumeFloor} 层`, 220, 56, 80, PAGE_TOP - 140, () => {
            const result = this.params.session.sweepTower(view.resumeFloor);
            this.failToast(result, '扫荡');
            this.render();
        }, Palette.panelLight, 22);
        this.skinNode(sweep, 'btn-normal');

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
                        kind: view.kind,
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
        const back = button(parent, '返回塔页', 180, 52, 0, startY - 9 * size - 34, () => {
            this.inFloor = false;
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(back, 'btn-normal');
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
