import { Graphics, Node } from 'cc';
import { configService } from '../config/ConfigService';
import { GameApi, MainTask } from '../net/GameApi';
import { rewardText } from './LobbyView';
import { UIBase } from './framework/UIBase';
import { skinBackground, skinNode } from './framework/UISkin';
import { button, clear, fillRect, label, make, Palette, rect } from './Ui';

/**
 * 主线任务页（full 层，§2.6 框架层素材直接搭正式版）。
 *
 * <p>数据全部来自服务端（1020 TASK_MAIN / 1021 TASK_MAIN_CLAIM）：当前任务、进度、奖励；
 * 客户端只展示与领取，不做任何进度推算（铁律 1/4）。
 */
export class TaskView extends UIBase {
    private onClose: () => void = () => undefined;
    private body!: Node;

    bindSkeleton(): void {
        skinBackground(this.root, 'bg-citygate', 750, 1334);
        const panel = make('panel', this.root, 620, 760);
        panel.addComponent(Graphics);
        fillRect(panel, Palette.panel);
        this.root.insertChild(panel, 0);
        const skinPanel = make('skinpanel', this.root, 620, 760);
        skinNode(skinPanel, 'panel-dialog');
        this.root.insertChild(skinPanel, 0);

        label(this.root, '主线任务', 36, Palette.gold, 0, 560);
        button(this.root, '关闭', 120, 60, 250, 590, () => { this.onClose(); }, Palette.panelLight, 24);
        this.body = make('body', this.root, 620, 620, 0, -40);
    }

    public init(params: unknown): void {
        const p = (params ?? {}) as { onExit?: () => void };
        this.onClose = p.onExit ?? (() => undefined);
        this.render().catch((e) => this.error(String((e as Error).message)));
    }

    private error(msg: string): void {
        clear(this.body);
        label(this.body, msg, 26, Palette.accent, 0, 0);
    }

    private async render(): Promise<void> {
        clear(this.body);
        const t: MainTask = await GameApi.mainTask();
        if (t.allDone) {
            label(this.body, '主线任务已全部完成', 30, Palette.gold, 0, 120);
            label(this.body, '更多任务随版本开放', 24, Palette.dim, 0, 60);
            return;
        }
        const name = configService.term(t.descTerm);

        // 任务链：order/total 状态点
        const chain = make('chain', this.body, 560, 60, 0, 250);
        for (let i = 1; i <= t.total; i++) {
            const dot = rect(chain, 34, 34, i < t.order ? Palette.hp : (i === t.order ? Palette.gold : Palette.dead), -270 + (i - 1) * (520 / Math.max(1, t.total - 1 || 1)), 0);
            void dot;
            label(dot, i < t.order ? '✓' : String(i), 18, Palette.text);
        }
        label(this.body, `任务链进度 ${t.order - 1} / ${t.total}`, 22, Palette.dim, 0, 200);

        // 当前任务卡
        const card = rect(this.body, 560, 240, Palette.panelLight, 0, 40);
        label(card, name, 30, Palette.gold, 0, 80);
        label(card, `${t.cond}  ${t.progress} / ${t.goal}`, 26, Palette.text, 0, 30);
        const barBg = rect(card, 400, 18, Palette.dead, 0, -6);
        fillRect(barBg, t.completed ? Palette.hp : Palette.gold, 400 * Math.min(1, t.progress / Math.max(1, t.goal)));
        label(card, rewardText(t.rewards), 24, Palette.gold, 0, -60);

        if (t.completed) {
            button(card, '领取奖励', 240, 80, 0, -110, async () => {
                try {
                    const r = await GameApi.claimMainTask();
                    this.toast(`已领取：${rewardText(r.rewards)}`);
                    await this.render();
                } catch (e) {
                    this.toast(String((e as Error).message));
                }
            }, Palette.accent, 28);
        } else {
            label(card, '条件未达成', 24, Palette.dim, 0, -110);
        }

        label(this.body, '领取后自动接取下一环；进度以服务端为准', 20, Palette.dim, 0, -220);
    }

    private toast(msg: string): void {
        const n = make('toast', this.root, 460, 80, 0, -420);
        rect(n, 460, 80, Palette.panel, 0, 0);
        label(n, msg, 24, Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}
