import { Node } from 'cc';
import { configService } from '../config/ConfigService';
import { CardRow, GachaResult, GameApi } from '../net/GameApi';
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
    private teamPower = 0;

    constructor(private readonly root: Node, private readonly nav: { onChallenge: (stageId: number) => void }) {
        rect(root, 750, 1334, Palette.bg);
        this.header = make('header', root, 750, 120, 0, 600);
        this.body = make('body', root, 750, 1000, 0, 0);
        TABS.forEach(([code, name], i) => {
            button(root, name, 146, 100, -300 + i * 150, -610, () => this.show(code), Palette.panel, 30);
        });
    }

    async show(tab: string): Promise<void> {
        await this.renderHeader();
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
            case 'shop':
                // 商城（充值 / 礼包）属于 M4；M2 先在这里放招募
                this.renderGacha();
                break;
            default:
                // 背包属于 M2 后段，入口先留着（不能点了没反应，也不能假装有内容）
                label(this.body, '暂未开放', 32, Palette.dim, 0, 0);
        }
    }

    private async renderHeader(): Promise<void> {
        clear(this.header);
        rect(this.header, 750, 120, Palette.panel);
        try {
            const p = await GameApi.profile();
            const w = (p.wallet ?? {}) as Record<string, number>;
            this.teamPower = Number(p.power ?? 0);
            label(this.header, `战力 ${this.teamPower}`, 30, Palette.gold, 0, 22);
            label(this.header, `元宝 ${w.coin ?? 0}    银两 ${w.silver ?? 0}    体力 ${w.stamina ?? 0}`,
                24, Palette.text, 0, -24);
        } catch (e) {
            label(this.header, '读取资产失败', 26, Palette.accent, 0, 0);
        }
    }

    /** 当前查看的章节；未指定时停在"最新解锁的那一章"。 */
    private chapterView = 0;

    private async renderStages(): Promise<void> {
        const { stages } = await GameApi.stages();
        // 按章分页：四章十二关一屏放不下，翻页比滚动列表更不容易误触挑战
        const chapters = Array.from(new Set(stages.map((s) => s.chapterId)));
        const latest = stages.filter((s) => s.unlocked).map((s) => s.chapterId).pop() ?? chapters[0];
        if (chapters.indexOf(this.chapterView) < 0) {
            this.chapterView = latest;
        }
        const idx = chapters.indexOf(this.chapterView);
        label(this.body, configService.chapterName(this.chapterView), 30, Palette.text, 0, 360);
        if (idx > 0) {
            button(this.body, '◀', 90, 70, -280, 360, () => { this.chapterView = chapters[idx - 1]; this.show('stage'); });
        }
        if (idx < chapters.length - 1) {
            button(this.body, '▶', 90, 70, 280, 360, () => { this.chapterView = chapters[idx + 1]; this.show('stage'); });
        }
        let y = 250;
        for (const s of stages.filter((x) => x.chapterId === this.chapterView)) {
            const status = s.cleared ? `已通关 ×${s.clearCount}` : (s.unlocked ? '可挑战' : '未解锁');
            const row = rect(this.body, 660, 110, s.unlocked ? Palette.panelLight : Palette.panel, 0, y);
            label(row, configService.stageName(s.stageId), 32, Palette.text, -150, 14);
            // 推荐战力高于我方时标红：卡关时玩家第一眼就知道差的是不是战力
            const short = s.recommendPower > this.teamPower && !s.cleared;
            label(row, `体力 ${s.stamina}   推荐战力 ${s.recommendPower}`, 22,
                short ? Palette.accent : Palette.dim, -110, -26);
            label(row, status, 26, s.cleared ? Palette.hp : Palette.gold, 200, 0);
            if (s.unlocked) {
                row.on(Node.EventType.TOUCH_END, () => this.nav.onChallenge(s.stageId));
            }
            y -= 130;
        }
    }

    private async renderCards(): Promise<void> {
        const all = await GameApi.cards();
        // 卡多了一屏放不下：按稀有度、等级排序只列前 7 张（完整卡包分页属于 M2 后段）
        const cards = all.slice().sort((a, b) => rarityOf(b.role_id) - rarityOf(a.role_id) || b.level - a.level)
            .slice(0, 7);
        label(this.body, `共 ${all.length} 张`, 22, Palette.dim, 0, 400);
        cards.forEach((c, i) => {
            const role = configService.role(c.role_id);
            const color = CampColor[role?.camp ?? ''] ?? Palette.panelLight;
            const row = rect(this.body, 660, 110, color, 0, 360 - i * 130);
            label(row, `${configService.roleName(c.role_id)} ${'★'.repeat(rarityOf(c.role_id))} Lv.${c.level}`,
                28, Palette.text, -150, 14);
            label(row, role ? `${role.profession}  ${role.historyTag}` : '', 20, Palette.text, -160, -26);
            // 升级花费由服务端给；链接给君主的卡升级时君主一起变强（00 §2.3）
            button(row, `升级 ${c.upgradeCost ?? ''}银`, 220, 76, 200, 0, async () => {
                try {
                    await GameApi.upgradeCard(c.card_uid);
                    this.show('hero');
                } catch (e) {
                    label(this.body, String((e as Error).message), 26, Palette.accent, 0, -400);
                }
            }, Palette.accent, 24);
        });
    }

    /** 招募：卡池、保底进度、公示概率；抽完在本页展示结果。 */
    private async renderGacha(lastResult?: GachaResult): Promise<void> {
        const pools = await GameApi.gachaPools();
        if (pools.length === 0) {
            label(this.body, '暂无卡池', 30, Palette.dim, 0, 0);
            return;
        }
        const p = pools[0];
        label(this.body, configService.term(p.nameTerm), 34, Palette.text, 0, 370);
        label(this.body, `${p.pityRemaining} 抽内必出 ★${p.pityRarity}   十连必出 ★${p.tenRarity} 及以上`,
            22, Palette.dim, 0, 325);
        const draw = async (count: 1 | 10) => {
            try {
                const r = await GameApi.gachaDraw(p.poolId, count);
                await this.renderHeader();
                clear(this.body);
                label(this.body, '商店', 40, Palette.gold, 0, 440);
                this.renderGacha(r);
            } catch (e) {
                label(this.body, String((e as Error).message), 24, Palette.accent, 0, -480);
            }
        };
        button(this.body, `单抽 ${p.costSingle}元宝`, 300, 90, -165, 240, () => draw(1));
        button(this.body, `十连 ${p.costTen}元宝`, 300, 90, 165, 240, () => draw(10), Palette.accent);

        if (lastResult) {
            // 抽卡结果：两行各 5 张，★ 数与阵营色一眼可见
            lastResult.results.forEach((r, i) => {
                const role = configService.role(r.roleId);
                const box = rect(this.body, 130, 110, CampColor[role?.camp ?? ''] ?? Palette.panelLight,
                    -280 + (i % 5) * 140, 120 - Math.floor(i / 5) * 125);
                label(box, configService.roleName(r.roleId), 22, Palette.text, 0, 18);
                label(box, '★'.repeat(r.rarity), 20, r.rarity >= 6 ? Palette.crit : Palette.gold, 0, -20);
            });
        }

        // 概率公示（合规要求，00 §5.1）：直接用服务端给的百分比，不在客户端换算
        label(this.body, '概率公示', 26, Palette.dim, 0, -150);
        p.items.slice().sort((a, b) => b.rarity - a.rarity).forEach((it, i) => {
            label(this.body, `${configService.roleName(it.roleId)} ★${it.rarity}  ${it.percent}`, 20, Palette.text,
                i % 2 === 0 ? -170 : 170, -190 - Math.floor(i / 2) * 30);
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
        // 一键布阵：君主中排中路，其余卡按稀有度、等级挑，从前排依次排开。完整拖拽布阵属于 M2。
        // 同一人物只上一张（服务端硬约束：蜀赵云 + 神赵云不能同阵；抽到的重复卡也是同一人物）
        button(this.body, '一键布阵', 320, 90, 0, -420, async () => {
            const auto: (number | string | null)[] = [null, null, null, null, 'LORD', null, null, null, null];
            const persons = new Set<number>();
            const picked = cards.slice()
                .sort((a, b) => rarityOf(b.role_id) - rarityOf(a.role_id) || b.level - a.level)
                .filter((c) => {
                    const pid = configService.role(c.role_id)?.personId ?? -c.role_id;
                    if (persons.has(pid)) {
                        return false;
                    }
                    persons.add(pid);
                    return true;
                })
                .slice(0, 5);
            // 站位按职业：护卫 / 武将扛前排，谋士 / 辅助放后排（"前排没死后排安全"，00 §2.2）。
            // 前排满了再往中排放，后排满了同理；只是默认站位，玩家之后可以自己调
            const front = [1, 0, 2, 3, 5];
            const back = [7, 6, 8, 3, 5];
            const isFront = (c: CardRow) => {
                const prof = configService.role(c.role_id)?.profession;
                return prof === 'GUARD' || prof === 'WARRIOR';
            };
            const used = new Set<number>([4]);
            const place = (c: CardRow, prefer: number[], fallback: number[]) => {
                const slot = [...prefer, ...fallback].find((x) => !used.has(x));
                if (slot !== undefined) {
                    used.add(slot);
                    auto[slot] = c.card_uid;
                }
            };
            picked.filter(isFront).forEach((c) => place(c, front, back));
            picked.filter((c) => !isFront(c)).forEach((c) => place(c, back, front));
            try {
                await GameApi.saveFormation(auto);
            } catch (e) {
                label(this.body, String((e as Error).message), 24, Palette.accent, 0, -500);
                return;
            }
            this.show('formation');
        }, Palette.accent);
    }
}

function rarityOf(roleId: number): number {
    return configService.role(roleId)?.rarity ?? 0;
}
