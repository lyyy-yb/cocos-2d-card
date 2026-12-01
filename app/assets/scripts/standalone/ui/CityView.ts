import { Label, Node, UITransform } from 'cc';
import { PageParams, SgPage } from './page';
import { button, label, make, Palette, rect } from '../../ui/Ui';
import { buildFullPage, line } from './kit';
import { renderResources, PAGE_STEP } from './page';

/**
 * 城池主页（main 层）：资源行、四建筑（等级、效果、升级）、领取产出、功能区入口。
 */
export class CityView extends SgPage {
    private result: Label | null = null;

    protected render(): void {
        const ut = this.root.getComponent(UITransform);
        const w = ut?.width ?? 750;
        const h = ut?.height ?? 1334;
        // main 层没有 UIManager 托管的垫底（那是 full 层的），自己铺底
        rect(this.root, w, h, Palette.bg);
        this.applySafeArea(96, 16);

        label(this.root, '模拟城池大冒险', 40, Palette.gold, 0, 620);
        label(this.root, '城池', 30, Palette.text, 0, 560);
        renderResources(this.root, 510, this.params.session);

        this.result = label(this.root, '', 24, Palette.heal, 0, 460);

        // 功能区入口
        const nav = this.params.nav;
        const entries: Array<[string, string, () => void]> = [
            ['探索', '出兵征战', () => nav.openExpedition()],
            ['酒馆', '招募武将', () => nav.openTavern()],
            ['编队', '上阵与装备', () => nav.openFormation()],
            ['工坊', '锻造强化', () => nav.openWorkshop()],
            ['设置', '音频与存档', () => nav.openSettings()],
        ];
        entries.forEach(([name, tip, open], i) => {
            const x = i < 3 ? -230 + i * 230 : -115 + (i - 3) * 230;
            const y = i < 3 ? 380 : 290;
            rect(this.root, 200, 72, Palette.panel, x, y, `nav:${name}`);
            label(this.root, name, 30, Palette.text, x, y + 14);
            label(this.root, tip, 20, Palette.dim, x, y - 16);
            // 整块可点
            const cell = this.root.getChildByName(`nav:${name}`)!;
            cell.on(Node.EventType.TOUCH_END, (e) => {
                e.propagationStopped = true;
                this.params.audio.sfx('click');
                open();
            });
        });

        // 建筑区
        const content = make('content', this.root, w, h);
        this.content = content;
        this.renderBuildings(content);
    }

    private renderBuildings(parent: Node): void {
        const { session, config } = this.params;
        const names: Record<string, string> = { manor: '庄园', tavern: '酒馆', workshop: '工坊', warehouse: '仓库' };
        let y = 190;
        for (const b of config.buildings) {
            const level = session.state.buildings[b.id];
            const rowNode = make(`b:${b.id}`, parent, 690, 110, 0, y);
            rect(rowNode, 690, 110, Palette.panel);
            label(rowNode, `${names[b.id] ?? b.id}`, 28, Palette.gold, -240, 30);
            label(rowNode, `Lv ${level}`, 26, Palette.text, -240, -6);
            const next = b.levels[level]; // levels[level] = 下一级（level 从 1 起，levels[0] 是 1 级的数值）
            if (next) {
                const cost = Object.entries(next.cost).map(([k, v]) => `${kName(k)} ${v}`).join('  ') || '免费';
                label(rowNode, `升级：${cost}`, 22, Palette.dim, 20, 30);
                const prod = Object.entries(next.productionPerHour).map(([k, v]) => `${kName(k)} +${v}/时`).join(' ');
                const cap = Object.entries(next.capacity).map(([k, v]) => `${kName(k)} ${v}`).join(' ');
                const effect = next.productionPerHour && Object.keys(next.productionPerHour).length > 0 ? prod
                    : (Object.keys(next.capacity).length > 0 ? `容量 ${cap}` : `品质 ${next.forgeQuality} · 位 ${next.recruitSlots}`);
                label(rowNode, effect, 22, Palette.dim, 20, -6);
                button(rowNode, '升级', 120, 48, 245, -20, () => {
                    const r = this.params.session.upgradeBuilding(b.id);
                    this.params.audio.sfx(r.ok ? 'material' : 'click');
                    if (!r.ok) {
                        this.failToast(r, '升级');
                    }
                    this.refresh();
                }, Palette.accent, 26);
            } else {
                label(rowNode, '已满级', 24, Palette.heal, 200, -6);
            }
            y -= 124;
        }

        button(parent, '领取城池产出', 640, 64, 0, y - 40, () => {
            const r = this.params.session.collectProduction();
            this.params.audio.sfx(r.ok ? 'material' : 'click');
            if (r.ok) {
                if (this.result) {
                    this.result.string = r.value.elapsedSeconds > 0
                        ? `领取了 ${r.value.elapsedSeconds} 秒的产出`
                        : '暂无新产出，稍后再来';
                }
            } else {
                this.failToast(r, '领取');
            }
            this.refresh();
        }, Palette.accent);
    }

    private refresh(): void {
        if (this.content) {
            const c = this.content;
            c.removeAllChildren();
            this.renderBuildings(c);
            renderResources(this.root, 510, this.params.session);
        }
    }
}

/** 资源 id 的中文名。 */
function kName(id: string): string {
    return ({ silver: '银两', food: '粮草', wood: '木材', iron: '精铁', blueprint: '蓝图' } as Record<string, string>)[id] ?? id;
}
