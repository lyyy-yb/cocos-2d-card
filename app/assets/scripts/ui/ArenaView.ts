import { Node, UITransform } from 'cc';
import { ArenaInfo, ArenaOpponent, ArenaRecords, wave2Api } from '../net/Wave2Api';
import { ChallengeResult } from '../net/GameApi';
import { configService } from '../config/ConfigService';
import { uiManager } from './framework/UIManager';
import { skinNode } from './framework/UISkin';
import { button, clear, label, make, Palette, rect } from './Ui';
import { shortNum } from './DungeonView';

/** 擂台页（征战 → 擂台，波 2）：我的积分/排名 + 三名对手 + 挑战 + 战绩。 */
export class ArenaView {
    constructor(private readonly root: Node, private readonly onChallenge: (r: ChallengeResult) => void) {}

    async render(): Promise<void> {
        clear(this.root);
        let info: ArenaInfo;
        let records: ArenaRecords;
        try {
            [info, records] = await Promise.all([wave2Api.arenaInfo(), wave2Api.arenaRecords()]);
        } catch (e) {
            label(this.root, `读取擂台失败：${(e as Error).message}`, 24, Palette.accent, 0, 0);
            return;
        }
        const seasonFrozen = info.frozen;
        const can = info.remainingUses > 0 && !seasonFrozen;

        label(this.root, `赛季 ${info.seasonId}`, 22, Palette.dim, 0, 420);
        label(this.root, `我的积分 ${info.score} · 排名 ${info.myRank ?? '未上榜'} · ${info.wins}胜${info.losses}负`,
            24, Palette.text, 0, 380);
        label(this.root, `今日剩余 ${info.remainingUses}/${info.dailyCount} 次${seasonFrozen ? ' · 赛季结算中' : ''}`,
            20, Palette.dim, 0, 344);

        // 对手列表
        info.opponents.forEach((o: ArenaOpponent, i) => {
            const card = rect(this.root, 660, 96, Palette.panelLight, 0, 260 - i * 116);
            skinNode(card, 'panel-dialog');
            card.getComponent(UITransform)?.setContentSize(660, 96);
            const botTag = o.defenderIsBot ? ' [机器人]' : '';
            label(card, `${o.name ?? '对手 ' + (i + 1)}${botTag}`, 24, Palette.text, -260, 26);
            label(card, `战力 ${shortNum(o.power)} · 积分 ${o.score}`, 20, Palette.dim, -260, -14);
            const diff = o.power - (info as unknown as { myPower?: number }).myPower ?? 0;
            void diff;
            if (can) {
                const b = button(card, '挑战', 140, 64, 250, 0, async () => {
                    try {
                        const r = await wave2Api.arenaChallenge(o.playerId);
                        this.onChallenge(toArenaResult(r, o));
                    } catch (e) {
                        uiManager.toast((e as Error).message);
                    }
                }, Palette.accent, 24);
                b.getComponent(UITransform)?.setContentSize(140, 64);
            }
        });

        // 战绩（最近 3 条）
        label(this.root, '最近战绩', 22, Palette.dim, 0, -140);
        records.records.slice(0, 3).forEach((r, i) => {
            const tag = r.result === 'WIN' ? '胜' : '负';
            const color = r.result === 'WIN' ? Palette.hp : Palette.accent;
            label(this.root, `${tag} vs ${r.defenderName}${r.defenderIsBot ? '[机器人]' : ''}  ${r.scoreDelta >= 0 ? '+' : ''}${r.scoreDelta}`,
                20, color, -200, -180 - i * 34);
        });
        label(this.root, `获胜 +${info.winScore} 分 · 失败 ${info.loseScore} 分 · 战报可在「战报」查看`, 18, Palette.dim, 0, -320);
    }

    private toast(msg: string): void {
        uiManager.toast(msg);
    }
}

/** 擂台响应 → BattleView 的 ChallengeResult。 */
function toArenaResult(r: ArenaChallenge, o: ArenaOpponent): ChallengeResult {
    void o;
    return {
        stageId: r.stageId, result: r.result as ChallengeResult['result'], firstClear: false,
        rewards: r.rewards, balances: r.balances, playerPower: 0, enemyPower: 0, hints: [],
        report: r.report as ChallengeResult['report'],
    };
}
void make;
