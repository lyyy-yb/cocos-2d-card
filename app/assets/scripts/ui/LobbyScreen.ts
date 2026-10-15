import { Node } from 'cc';
import { configService } from '../config/ConfigService';
import { CardRow, GameApi } from '../net/GameApi';
import { button, CampColor, clear, label, make, Palette, rect } from './Ui';

const TABS: [string, string][] = [
    ['hero', '武将'], ['formation', '阵容'], ['bag', '背包'], ['stage', '关卡'], ['shop', '商店'],
];

/**
 * 占位大厅：五个 Tab（M0 验收：五 Tab 可点）。
 *
 * <p>这里展示的数值全部来自服务端接口或配置表，不在客户端推算任何属性（铁律 1、4）。
 */
export class LobbyScreen {
    private readonly header: Node;
    private readonly body: Node;

    constructor(private readonly root: Node, private readonly nav: { onChallenge: (stageId: number) => void }) {
        rect(root, 750, 1334, Palette.bg);
        this.header = make('header', root, 750, 120, 0, 600);
        this.body = make('body', root, 750, 1000, 0, 0);
        TABS.forEach(([code, name], i) => {
            button(root, name, 146, 100, -300 + i * 150, -610, () => this.show(code), Palette.panel, 30);
        });
    }

    show(tab: string): void {
        this.renderHeader();
        clear(this.body);
        label(this.body, TABS.find(([c]) => c === tab)?.[1] ?? tab, 40, Palette.gold, 0, 440);
        switch (tab) {
            case 'stage':
                this.renderStages();
                break;
            case 'hero':
                this.renderCards();
                break;
            case 'formation':
                this.renderFormation();
                break;
            default:
                // 背包 / 商店属于 M2、M4，入口先留着（不能点了没反应，也不能假装有内容）
                label(this.body, '暂未开放', 32, Palette.dim, 0, 0);
        }
    }

    private async renderHeader(): Promise<void> {
        clear(this.header);
        rect(this.header, 750, 120, Palette.panel);
        try {
            const p = await GameApi.profile();
            const w = (p.wallet ?? {}) as Record<string, number>;
            label(this.header, `元宝 ${w.coin ?? 0}    银两 ${w.silver ?? 0}    体力 ${w.stamina ?? 0}`,
                26, Palette.text, 0, 0);
        } catch (e) {
            label(this.header, '读取资产失败', 26, Palette.accent, 0, 0);
        }
    }

    private async renderStages(): Promise<void> {
        const { stages } = await GameApi.stages();
        let chapter = -1;
        let y = 360;
        for (const s of stages) {
            if (s.chapterId !== chapter) {
                chapter = s.chapterId;
                label(this.body, configService.chapterName(chapter), 30, Palette.dim, 0, y);
                y -= 70;
            }
            const status = s.cleared ? `已通关 ×${s.clearCount}` : (s.unlocked ? '可挑战' : '未解锁');
            const row = rect(this.body, 660, 110, s.unlocked ? Palette.panelLight : Palette.panel, 0, y);
            label(row, configService.stageName(s.stageId), 32, Palette.text, -150, 14);
            label(row, `体力 ${s.stamina}`, 22, Palette.dim, -150, -26);
            label(row, status, 26, s.cleared ? Palette.hp : Palette.gold, 200, 0);
            if (s.unlocked) {
                row.on(Node.EventType.TOUCH_END, () => this.nav.onChallenge(s.stageId));
            }
            y -= 130;
        }
    }

    private async renderCards(): Promise<void> {
        const cards = await GameApi.cards();
        cards.forEach((c, i) => {
            const role = configService.role(c.role_id);
            const color = CampColor[role?.camp ?? ''] ?? Palette.panelLight;
            const row = rect(this.body, 660, 100, color, 0, 360 - i * 120);
            label(row, `${configService.roleName(c.role_id)}  Lv.${c.level}`, 30, Palette.text, -120, 0);
            label(row, role ? `${role.profession}  ${role.historyTag}` : '', 22, Palette.text, 200, 0);
        });
    }

    private async renderFormation(): Promise<void> {
        const [{ slots }, cards] = await Promise.all([GameApi.formation(), GameApi.cards()]);
        const roleOf = new Map<number, CardRow>(cards.map((c) => [c.card_uid, c]));
        label(this.body, '前排在上，左中右 = 上中下路', 22, Palette.dim, 0, 380);
        for (let slot = 0; slot < 9; slot++) {
            const row = Math.floor(slot / 3);
            const lane = slot % 3;
            const cell = slots[slot];
            const x = (lane - 1) * 200;
            const y = 220 - row * 200;
            const box = rect(this.body, 180, 180, cell == null ? Palette.panel : Palette.panelLight, x, y);
            if (cell === 'LORD') {
                label(box, '君主', 30, Palette.gold);
            } else if (cell != null) {
                const card = roleOf.get(Number(cell));
                label(box, card ? configService.roleName(card.role_id) : `#${cell}`, 28, Palette.text);
            }
        }
        // 一键布阵：君主中排中路，其余卡从前排依次排开。完整拖拽布阵属于 M2。
        button(this.body, '一键布阵', 320, 90, 0, -420, async () => {
            const auto: (number | string | null)[] = [null, null, null, null, 'LORD', null, null, null, null];
            const order = [1, 0, 2, 3, 5];
            cards.slice(0, order.length).forEach((c, i) => { auto[order[i]] = c.card_uid; });
            await GameApi.saveFormation(auto);
            this.show('formation');
        }, Palette.accent);
    }
}
