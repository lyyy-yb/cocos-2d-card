import { Node } from 'cc';
import { RankList, wave2Api } from '../net/Wave2Api';
import { UIBase } from './framework/UIBase';
import { label, Palette, rect } from './Ui';
import { ArenaSettleView } from './ArenaSettleView';

/** 排行榜页（波 2）：四榜切换（战力/等级/塔/Boss 伤害），榜单 top10 + 我的排名。 */
export class RankView extends UIBase {
    private static TYPES: [string, string][] = [
        ['POWER', '战力'], ['LEVEL', '等级'], ['TOWER', '塔'], ['BOSS_DAMAGE', 'Boss伤害'],
    ];

    constructor(private readonly onSettle: () => void) {
        super();
    }

    init(_params: unknown): void {
        void this.render();
    }

    async render(): Promise<void> {
        let picked = RankView.TYPES[0][0];
        let dirty = true;
        // 简单 tab 循环：点击由外层节点处理；这里只负责拉数据渲染
        const draw = async (): Promise<void> => {
            for (const c of this.root.children.slice()) { c.destroy(); }
            label(this.root, '排行榜', 40, Palette.gold, 0, 400);
            RankView.TYPES.forEach(([type, name], i) => {
                const chip = rect(this.root, 140, 60, picked === type ? Palette.gold : Palette.panelLight,
                    -270 + i * 135, 330, `ranktab:${type}`);
                label(chip, name, 24, picked === type ? Palette.bg : Palette.text);
                chip.on(Node.EventType.TOUCH_END, () => { picked = type; dirty = true; });
            });
            if (!dirty) { return; }
            dirty = false;
            const list = await wave2Api.rankList(picked, 10);
            const rows = list.entries ?? [];
            rows.forEach((e, i) => {
                const y = 240 - i * 60;
                const color = i === 0 ? Palette.gold : (i === 1 ? Palette.text : (i === 2 ? Palette.text : Palette.dim));
                label(this.root, `${i + 1}`, 26, i === 0 ? Palette.gold : Palette.dim, -300, y, `rk:${i}`);
                label(this.root, `玩家 ${e.playerId}`, 24, Palette.text, -180, y, `pl:${i}`);
                label(this.root, shortName(picked, e.score), 24, Palette.dim, 150, y, `sc:${i}`);
            });
            label(this.root, list.myRank != null
                ? `我的排名 ${list.myRank} · 分数 ${list.myScore ?? 0}`
                : '暂未上榜', 22, Palette.dim, 0, -420, 'my');
            // 赛季结算（运营面板入口，弱化）：结算接口默认关闭，仅 ops 测试用
            const settle = rect(this.root, 200, 44, Palette.panel, 0, -470, 'settle-entry');
            label(settle, '赛季结算（运营）', 16, Palette.dim);
            settle.on(Node.EventType.TOUCH_END, () => this.onSettle());
        };
        await draw();
    }
}

function shortName(type: string, score: number | null): string {
    const n = score ?? 0;
    if (type === 'BOSS_DAMAGE') { return n >= 1e8 ? `${(n / 1e8).toFixed(1)}亿` : `${(n / 1e4).toFixed(0)}万`; }
    return String(n);
}
