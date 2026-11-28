import { Node } from 'cc';
import { BattleReportMeta, GameApi } from '../net/GameApi';
import { BattleScreen } from './BattleScreen';
import { button, clear, label, make, Palette, rect } from './Ui';

/**
 * 战报回放列表（阶段 1 B 线 1b-2）。
 *
 * 数据只来自 `1072 BATTLE_RECENT` / REST `/api/battle/reports`；
 * 点击后用 `1071 BATTLE_REPLAY` / REST `/api/battle/report` 拉完整战报，
 * 交给既有 `BattleScreen` 播放并复核 checksum。客户端不保存、不推算战斗结果。
 */
export class ReplayScreen {
    private readonly panel: Node;

    constructor(private readonly root: Node, private readonly onClose: () => void) {
        // 作为覆盖层挂在 Lobby root 上；关闭时只销毁本面板，大厅仍然可用。
        this.panel = make('ReplayPanel', root, 750, 1334, 0, 0);
        this.build();
    }

    async show(): Promise<void> {
        clear(this.panel);
        rect(this.panel, 750, 1334, Palette.bg);
        label(this.panel, '战报回放', 40, Palette.gold, 0, 570);
        button(this.panel, '关闭', 180, 70, -270, 480, () => this.close(), Palette.panelLight);
        button(this.panel, '刷新', 180, 70, -70, 480, () => this.show(), Palette.panelLight);
        const body = make('ReplayBody', this.panel, 750, 900, 0, -80);
        const loading = label(body, '读取战报…', 28, Palette.dim, 0, 0);

        try {
            const items = await GameApi.battleReports(20);
            clear(body);
            if (items.length === 0) {
                label(body, '暂无战报', 30, Palette.dim, 0, 0);
                return;
            }

            label(body, `最近 ${items.length} 场`, 26, Palette.dim, 0, 430);
            let y = 340;
            for (const item of items) {
                this.createRow(body, item, y, () => this.openReport(item));
                y -= 135;
            }
        } catch (e) {
            clear(body);
            label(body, `读取失败：${String((e as Error).message)}`, 26, Palette.accent, 0, 0);
            button(body, '重试', 220, 72, 0, -100, () => this.show(), Palette.panelLight);
        } finally {
            if (loading.node.isValid) {
                loading.node.destroy();
            }
        }
    }

    close(): void {
        if (this.panel.isValid) {
            this.panel.destroy();
        }
    }

    private build(): void {
        rect(this.panel, 750, 1334, Palette.bg);
        label(this.panel, '战报回放', 40, Palette.gold, 0, 570);
        button(this.panel, '关闭', 180, 70, -270, 480, () => this.close(), Palette.panelLight);
        button(this.panel, '刷新', 180, 70, -70, 480, () => this.show(), Palette.panelLight);
    }

    private createRow(parent: Node, item: BattleReportMeta, y: number, onOpen: () => void): void {
        const row = rect(parent, 660, 110, item.result === 'WIN' ? Palette.panelLight : Palette.panel, 0, y);
        const win = item.result === 'WIN';
        label(row, `#${item.stageId}`, 30, Palette.gold, -190, 14);
        label(row, win ? '胜利' : item.result === 'DRAW' ? '平局' : '失败', 26,
            win ? Palette.hp : item.result === 'DRAW' ? Palette.text : Palette.accent, 210, 14);
        label(row, `第 ${item.rounds} 回合 · ${new Date(item.createdAt).toLocaleString()}`, 20,
            Palette.dim, -90, -26);
        button(row, '播放', 130, 68, 245, 0, onOpen, Palette.accent, 24);
    }

    private async openReport(item: BattleReportMeta): Promise<void> {
        clear(this.panel);
        const loading = label(this.panel, '加载战报…', 30, Palette.dim, 0, 0);
        try {
            const report = await GameApi.battleReport(item.battleId);
            clear(this.panel);
            new BattleScreen(this.panel, {
                stageId: item.stageId,
                result: item.result,
                firstClear: false,
                rewards: [],
                balances: {},
                playerPower: 0,
                enemyPower: 0,
                hints: [],
                report,
            }, () => this.close()).play();
        } catch (e) {
            clear(this.panel);
            label(this.panel, `战报加载失败：${String((e as Error).message)}`, 26, Palette.accent, 0, 0);
            button(this.panel, '返回列表', 280, 84, 0, -140, () => this.show(), Palette.panelLight);
        } finally {
            if (loading.node.isValid) {
                loading.node.destroy();
            }
        }
    }
}
