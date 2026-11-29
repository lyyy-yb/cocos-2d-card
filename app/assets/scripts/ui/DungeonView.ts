import { Node, UITransform } from 'cc';
import { DungeonLevel, DungeonList, wave1Api } from '../net/Wave1Api';
import { ChallengeResult, GameApi } from '../net/GameApi';
import { uiManager } from './framework/UIManager';
import { skinNode } from './framework/UISkin';
import { button, clear, label, Palette, rect } from './Ui';

/** 波 1 挑战结果 → BattleView 需要的 ChallengeResult（report 形状与主线一致，直接透传）。 */
export function toChallengeResult(r: { stageId: number; result: string; firstClear?: boolean;
    rewards: { key: string; count: number }[]; firstRewards?: { key: string; count: number }[];
    balances: Record<string, number>; report: unknown }): ChallengeResult {
    return {
        stageId: r.stageId, result: r.result as ChallengeResult['result'], firstClear: !!r.firstClear,
        rewards: [...r.rewards, ...(r.firstClear ? (r.firstRewards ?? []) : [])],
        balances: r.balances, playerPower: 0, enemyPower: 0, hints: [], report: r.report as ChallengeResult['report'],
    };
}

export function shortNum(n: number): string {
    return n >= 1e8 ? `${(n / 1e8).toFixed(1)}亿` : n >= 1e4 ? `${(n / 1e4).toFixed(0)}万` : String(n);
}

/**
 * 日常副本页（征战 → 副本）。数据全部来自 /api/dungeon/*；挑战走 BattleView 复用。
 */
export class DungeonView {
    constructor(private readonly root: Node,
                private readonly onChallenge: (r: ChallengeResult) => void) {}

    async render(): Promise<void> {
        clear(this.root);
        let data: DungeonList;
        let playerLevel = 1;
        try {
            [data] = await Promise.all([wave1Api.dungeonList(), GameApi.profile().then((p) => { playerLevel = p.level ?? 1; })]);
        } catch (e) {
            label(this.root, `读取副本失败：${(e as Error).message}`, 24, Palette.accent, 0, 0);
            return;
        }
        const typeName: Record<string, string> = { EXP: '经验副本', COIN: '金币副本', EQUIP: '装备副本' };
        data.modes.forEach((m, i) => {
            const row = rect(this.root, 660, 130, Palette.panelLight, 0, 310 - i * 160);
            skinNode(row, 'panel-dialog');
            row.getComponent(UITransform)?.setContentSize(660, 130);
            label(row, typeName[m.type] ?? m.type, 28, Palette.gold, -250, 36);
            label(row, `今日 ${m.attempts}/${m.dailyLimit}`, 20, Palette.dim, -250, -8);
            label(row, `已通关 ${m.clears}`, 18, Palette.dim, -250, -38);
            m.levels.forEach((lv: DungeonLevel, j: number) => {
                const locked = playerLevel < lv.unlockLevel;
                const x = -40 + j * 160;
                const b = button(row, `第${lv.level}档`, 140, 64, x, 20, async () => {
                    if (locked) { uiManager.toast(`Lv${lv.unlockLevel} 解锁`); return; }
                    if (m.remaining <= 0) { uiManager.toast('今日次数已用完'); return; }
                    await this.challenge(m.modeId, lv);
                }, locked ? Palette.panel : Palette.accent, 22);
                b.getComponent(UITransform)?.setContentSize(140, 64);
                label(row, locked ? `Lv${lv.unlockLevel} 解锁` : `敌 ${shortNum(lv.enemyPowerCalc)}${lv.firstClear ? ' ✓' : ''}`, 16,
                    locked ? Palette.dim : Palette.text, x, -30);
            });
        });
        label(this.root, '首通额外奖励 · 次数每日重置 · 结算以服务端为准', 18, Palette.dim, 0, -220);
    }

    private async challenge(modeId: number, lv: DungeonLevel): Promise<void> {
        try {
            this.onChallenge(toChallengeResult(await wave1Api.dungeonChallenge(modeId, lv.level)));
        } catch (e) {
            uiManager.toast((e as Error).message);
        }
    }
}
