import { Node, UITransform } from 'cc';
import { TowerChallenge, TowerInfo, wave1Api, WorldBoss, WorldBossChallenge, WorldBossList } from '../net/Wave1Api';
import { ChallengeResult } from '../net/GameApi';
import { configService } from '../config/ConfigService';
import { uiManager } from './framework/UIManager';
import { skinNode } from './framework/UISkin';
import { button, clear, label, Palette, rect } from './Ui';
import { shortNum, toChallengeResult } from './DungeonView';

/** 试炼塔页（征战 → 试炼塔）：当前层 / 最高层 / 今日次数，一键挑战。 */
export class TowerView {
    constructor(private readonly root: Node, private readonly onChallenge: (r: ChallengeResult) => void) {}

    async render(): Promise<void> {
        clear(this.root);
        let info: TowerInfo;
        try {
            info = await wave1Api.towerInfo();
        } catch (e) {
            label(this.root, `读取塔失败：${(e as Error).message}`, 24, Palette.accent, 0, 0);
            return;
        }
        const card = rect(this.root, 620, 340, Palette.panelLight, 0, 180);
        skinNode(card, 'panel-dialog');
        card.getComponent(UITransform)?.setContentSize(620, 340);
        label(card, `第 ${info.currentFloor} 层`, 44, Palette.gold, 0, 110);
        label(card, `历史最高 ${info.bestFloor} / ${info.maxFloor}`, 22, Palette.dim, 0, 60);
        label(card, `敌方战力 ${shortNum(info.enemyPower)}（表值 ${shortNum(info.enemyPowerInTable)}）`, 22, Palette.text, 0, 10);
        label(card, `我方战力 ${shortNum(info.playerPower)}`, 22, Palette.text, 0, -24);
        label(card, `今日 ${info.todayAttempts}/${info.dailyAttemptLimit} 次 · 已通 ${info.clearedFloors} 层`, 20, Palette.dim, 0, -70);
        const can = info.todayAttempts < info.dailyAttemptLimit && !info.allCleared;
        const b = button(card, info.allCleared ? '已全部通关' : '挑战本层', 300, 84, 0, -140, async () => {
            console.log('[TowerView] 挑战点击 can=', can);
            if (!can) { uiManager.toast(info.allCleared ? '塔已通关' : '今日次数已用完'); return; }
            console.log('[TowerView] 调 towerChallenge');
            try {
                const r: TowerChallenge = await wave1Api.towerChallenge(info.currentFloor);
                this.onChallenge(toChallengeResult(r));
            } catch (e) {
                uiManager.toast((e as Error).message);
            }
        }, can ? Palette.accent : Palette.panel, 28);
        b.getComponent(UITransform)?.setContentSize(300, 84);
        label(this.root, '胜利自动推进下一层；失败不扣次数（以服务端为准）', 18, Palette.dim, 0, -80);
    }
}

/** 世界 Boss 页（征战 → 世界Boss）：三个 Boss 卡 + 本周伤害/排名 + 全服榜。 */
export class WorldBossView {
    constructor(private readonly root: Node, private readonly onChallenge: (r: ChallengeResult) => void) {}

    async render(): Promise<void> {
        clear(this.root);
        let data: WorldBossList;
        try {
            data = await wave1Api.worldBossList();
        } catch (e) {
            label(this.root, `读取 Boss 失败：${(e as Error).message}`, 24, Palette.accent, 0, 0);
            return;
        }
        const dayNames = ['日', '一', '二', '三', '四', '五', '六'];
        data.bosses.forEach((b: WorldBoss, i) => {
            const card = rect(this.root, 660, 120, Palette.panelLight, 0, 320 - i * 140);
            skinNode(card, 'panel-dialog');
            card.getComponent(UITransform)?.setContentSize(660, 120);
            const name = this.term(b.nameTerm);
            label(card, name, 28, Palette.gold, -230, 32);
            label(card, `Lv${b.level} · HP ${shortNum(b.hp)}`, 18, Palette.text, -230, -4);
            label(card, `开放 周${b.openDays.map((d) => dayNames[d]).join('/')} · 本周 ${b.attempts}/${b.weeklyAttempts} 次`, 16,
                b.open ? Palette.dim : Palette.accent, -230, -34);
            // 未挑战过时服务端不下发 totalDamage/rank，客户端兜 0
            const dmg = b.totalDamage ?? 0;
            const rank = b.rank ?? 0;
            label(card, `我的伤害 ${shortNum(dmg)}${rank ? ` · 排名 ${rank}` : ''}`, 18, Palette.text, 80, -4);
            const btn = button(card, b.open ? (b.remainingAttempts > 0 ? '挑战' : '次数用完') : '未开放', 150, 70, 230, 0, async () => {
                if (!b.open || b.remainingAttempts <= 0) { return; }
                try {
                    const r: WorldBossChallenge = await wave1Api.worldBossChallenge(b.bossId);
                    this.onChallenge(toChallengeResult({ ...r, firstClear: false, firstRewards: [] }));
                } catch (e) {
                    uiManager.toast((e as Error).message);
                }
            }, b.open && b.remainingAttempts > 0 ? Palette.accent : Palette.panel, 24);
            btn.getComponent(UITransform)?.setContentSize(150, 70);
        });
        // 全服榜（最多 5）
        label(this.root, '本周伤害榜', 24, Palette.gold, -240, -130);
        const top = (data.ranking ?? []).slice(0, 5);
        if (top.length === 0) {
            label(this.root, '暂无上榜记录，打一场就是第一', 18, Palette.dim, 0, -180);
        }
        top.forEach((r, i) => {
            label(this.root, `${i + 1}. 玩家 ${r.playerId}   ${shortNum(r.damage)}`, 20, i === 0 ? Palette.gold : Palette.text, -100, -180 - i * 36);
        });
    }

    private term(id: number): string {
        return configService.term(id);
    }
}
