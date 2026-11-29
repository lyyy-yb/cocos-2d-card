import { Node, UITransform } from 'cc';
import { configService } from '../config/ConfigService';
import { GameApi, MainTask } from '../net/GameApi';
import { ClaimResult, Reward, TaskLike, wave1Api } from '../net/Wave1Api';
import { UIBase } from './framework/UIBase';
import { skinBackground, skinNode } from './framework/UISkin';
import { button, clear, fillRect, label, make, Palette, rect } from './Ui';
import { rewardText } from './LobbyView';

type Sub = 'main' | 'daily' | 'achv' | 'signin';

/**
 * 任务中心（full 层）：主线任务 / 每日任务 / 成就 / 签到 四个子页。
 * 数据全部来自服务端（1020/1021 主线；波 1 REST：daily-task / achievement / signin）。
 */
export class TaskView extends UIBase {
    private onClose: () => void = () => undefined;
    private body!: Node;
    private sub: Sub = 'main';
    private busy = false;

    bindSkeleton(): void {
        skinBackground(this.root, 'bg-citygate', 750, 1334);
        const panel = make('panel', this.root, 680, 980, 0, -40);
        skinNode(panel, 'panel-main');
        panel.getComponent(UITransform)?.setContentSize(680, 980);
        label(this.root, '任务中心', 36, Palette.gold, 0, 560);
        button(this.root, '关闭', 120, 60, 250, 590, () => this.onClose(), Palette.panelLight, 24);
        this.body = make('body', this.root, 660, 820, 0, -60);
    }

    public init(params: unknown): void {
        const p = (params ?? {}) as { onExit?: () => void; sub?: Sub };
        this.onClose = p.onExit ?? (() => undefined);
        this.sub = p.sub ?? 'main';
        this.render();
    }

    private async render(): Promise<void> {
        if (this.busy) { return; }
        this.busy = true;
        try {
            await this.renderInner();
        } finally {
            this.busy = false;
        }
    }

    private async renderInner(): Promise<void> {
        clear(this.body);
        const subs: [Sub, string][] = [['main', '主线'], ['daily', '每日'], ['achv', '成就'], ['signin', '签到']];
        subs.forEach(([code, name], i) => {
            const chip = rect(this.body, 150, 64, this.sub === code ? Palette.gold : Palette.panelLight, -240 + i * 160, 370, 'chip:' + code);
            label(chip, name, 26, this.sub === code ? Palette.bg : Palette.text);
            chip.on(Node.EventType.TOUCH_END, () => { this.sub = code; this.busy = false; this.render(); });
        });
        const box = make('list', this.body, 640, 700, 0, -60);
        try {
            if (this.sub === 'main') { await this.renderMain(box); }
            else if (this.sub === 'daily') { await this.renderTaskList(box, (await wave1Api.dailyTaskList()).tasks, wave1Api.dailyTaskClaim); }
            else if (this.sub === 'achv') { await this.renderTaskList(box, (await wave1Api.achievementList()).achievements, wave1Api.achievementClaim); }
            else { await this.renderSignin(box); }
        } catch (e) {
            label(box, '读取失败：' + (e as Error).message, 24, Palette.accent, 0, 0);
        }
    }

    // ---------- 主线（1020/1021）
    private async renderMain(box: Node): Promise<void> {
        const t: MainTask = await GameApi.mainTask();
        if (t.allDone) {
            label(box, '主线任务已全部完成', 30, Palette.gold, 0, 120);
            return;
        }
        label(box, '任务链 ' + t.order + ' / ' + t.total, 22, Palette.dim, 0, 300);
        this.taskCard(box, configService.term(t.descTerm), t.cond + '  ' + t.progress + ' / ' + t.goal,
            t.progress / Math.max(1, t.goal), t.rewards, t.completed, async () => {
                const r = await GameApi.claimMainTask();
                this.toast('已领取：' + rewardText(r.rewards));
                this.busy = false;
                this.render();
            });
    }

    // ---------- 每日 / 成就（同形列表）
    private async renderTaskList(box: Node, tasks: TaskLike[], claim: (id: number) => Promise<ClaimResult>): Promise<void> {
        if (tasks.length === 0) { label(box, '暂无', 26, Palette.dim, 0, 0); return; }
        let y = 300;
        for (const t of tasks.slice(0, 8)) {
            const card = rect(box, 620, 84, Palette.panelLight, 0, y);
            skinNode(card, 'panel-dialog');
            card.getComponent(UITransform)?.setContentSize(620, 84);
            label(card, configService.term(t.descTerm ?? t.nameTerm ?? 0), 22, Palette.text, -200, 20);
            const act = t.activity ? '  活跃 +' + t.activity : '';
            label(card, t.progress + ' / ' + t.goal + act, 18, Palette.dim, -200, -16);
            label(card, rewardText(t.rewards), 18, Palette.gold, 100, 20);
            if (t.claimed) {
                label(card, '已领', 20, Palette.dim, 240, 0);
            } else if (t.claimable) {
                const b = button(card, '领取', 110, 56, 240, -8, async () => {
                    try {
                        await claim(t.id);
                        this.busy = false;
                        this.render();
                    } catch (e) {
                        this.toast((e as Error).message);
                    }
                }, Palette.accent, 22);
                b.getComponent(UITransform)?.setContentSize(110, 56);
            } else {
                label(card, '进行中', 18, Palette.dim, 240, 0);
            }
            y -= 96;
        }
    }

    // ---------- 签到
    private async renderSignin(box: Node): Promise<void> {
        const s = await wave1Api.signinState();
        label(box, '本月已签 ' + s.signDays + ' 天 · 连续 ' + s.streak, 24, Palette.text, 0, 300);
        for (let d = 1; d <= s.cycleDays; d++) {
            const row = (d - 1) % 2;
            const col = Math.floor((d - 1) / 2);
            const done = d <= s.cycleProgress;
            const cell = rect(box, 190, 110, done ? Palette.hp : Palette.panelLight, -210 + col * 210, 200 - row * 130);
            label(cell, '第' + d + '天', 22, done ? Palette.bg : Palette.text, 0, 30);
            const st = (d === s.cycleDay && s.canSign) ? '今日可签' : (done ? '已签' : '');
            label(cell, st, 18, done ? Palette.bg : Palette.gold, 0, -10);
        }
        const b = button(box, s.canSign ? '立即签到' : '今日已签', 300, 84, 0, -300, async () => {
            if (!s.canSign) { return; }
            try {
                const r = await wave1Api.signinClaim();
                this.toast('签到成功：' + rewardText(r.rewards));
                this.busy = false;
                this.render();
            } catch (e) {
                this.toast((e as Error).message);
            }
        }, s.canSign ? Palette.accent : Palette.panel, 28);
        b.getComponent(UITransform)?.setContentSize(300, 84);
    }

    // ---------- 公共卡片
    private taskCard(parent: Node, title: string, progressText: string, ratio: number, rewards: Reward[],
                     completed: boolean, onClaim: () => Promise<void>): void {
        const card = rect(parent, 600, 240, Palette.panelLight, 0, 60);
        skinNode(card, 'panel-dialog');
        card.getComponent(UITransform)?.setContentSize(600, 240);
        label(card, title, 30, Palette.gold, 0, 80);
        label(card, progressText, 24, Palette.text, 0, 34);
        const barBg = rect(card, 440, 16, Palette.dead, 0, 0);
        fillRect(barBg, completed ? Palette.hp : Palette.gold, 440 * Math.max(0, Math.min(1, ratio)));
        label(card, rewardText(rewards), 22, Palette.gold, 0, -40);
        if (completed) {
            const b = button(card, '领取奖励', 240, 76, 0, -130, onClaim, Palette.accent, 26);
            b.getComponent(UITransform)?.setContentSize(240, 76);
        } else {
            label(card, '条件未达成', 22, Palette.dim, 0, -130);
        }
    }

    private toast(msg: string): void {
        const n = make('toast', this.root, 460, 80, 0, -480);
        rect(n, 460, 80, Palette.panel, 0, 0);
        label(n, msg, 22, Palette.gold);
        setTimeout(() => n.isValid && n.destroy(), 2200);
    }
}
