import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, Palette, rect } from '../../ui/Ui';

type Tab = 'resource' | 'equipment' | 'blueprint' | 'items';

/** 仓库页（P3-3）：资源 / 装备 / 蓝图 / 道具四页签，容量与来源都由领域读模型给出。 */
export class WarehouseView extends SgPage {
    private tab: Tab = 'resource';

    protected render(): void {
        const content = this.beginRender('仓库');
        const tabs: Array<[Tab, string]> = [['resource', '资源'], ['equipment', '装备'], ['blueprint', '蓝图'], ['items', '道具']];
        let x = -330;
        for (const [key, text] of tabs) {
            const btn = button(content, text, 156, 50, x, PAGE_TOP + 10, () => {
                this.tab = key;
                this.render();
            }, this.tab === key ? Palette.accent : Palette.panelLight, 22);
            this.skinNode(btn, this.tab === key ? 'btn-primary' : 'btn-normal');
            x += 166;
        }
        const y0 = PAGE_TOP - 60;
        if (this.tab === 'resource') this.renderResources(content, y0);
        else if (this.tab === 'equipment') this.renderEquipment(content, y0);
        else if (this.tab === 'blueprint') this.renderBlueprints(content, y0);
        else this.renderItems(content, y0);
    }

    private renderResources(parent: Node, y0: number): void {
        let y = y0;
        label(parent, '城池库存容量（与探索携带负重是两套概念）', 23, Palette.dim, -320, y);
        y -= 50;
        for (const row of this.params.session.getWarehouseView()) {
            rect(parent, 690, 104, Palette.panel, 0, y);
            label(parent, `${row.name}  ${row.amount}/${row.capacity}${row.overflow ? ` · 保护性超仓 +${row.overflow}` : ''}`,
                23, row.overflow ? Palette.accent : Palette.gold, -320, y + 28);
            label(parent, `来源：${row.source}`, 19, Palette.dim, -320, y);
            label(parent, `用途：${row.usage}`, 19, Palette.dim, -320, y - 28);
            y -= 116;
        }
    }

    private renderEquipment(parent: Node, y0: number): void {
        const { session } = this.params;
        const items = Object.values(session.state.items);
        let y = y0;
        if (items.length === 0) {
            label(parent, '仓库里还没有装备，去工坊打造。', 23, Palette.dim, -320, y);
            return;
        }
        for (const item of items.slice(0, 9)) {
            const row = this.params.config.equipment.find((e) => e.id === item.blueprintId);
            const wearer = Object.values(session.state.heroes).find((h) => Object.values(h.equipment).indexOf(item.uid) >= 0);
            rect(parent, 690, 76, Palette.panel, 0, y);
            label(parent, `${row?.name ?? item.blueprintId} +${item.enhanceLevel}${item.locked ? ' · 已锁' : ''}`,
                22, Palette.gold, -320, y + 18);
            label(parent, wearer ? `穿戴：${this.params.config.heroes.find((h) => h.id === wearer.heroId)?.name ?? wearer.uid}` : '未穿戴',
                19, Palette.dim, -320, y - 14);
            const btn = button(parent, '详情', 100, 42, 270, y, () => {
                this.params.nav.openEquipmentDetail({ itemUid: item.uid, from: 'warehouse' });
            }, Palette.panelLight, 20);
            this.skinNode(btn, 'btn-normal');
            y -= 86;
        }
    }

    private renderBlueprints(parent: Node, y0: number): void {
        let y = y0;
        for (const id of this.params.session.state.knownBlueprintIds) {
            const row = this.params.config.equipment.find((e) => e.id === id);
            if (!row) continue;
            const isTower = row.sourceMapId.indexOf('tower-') === 0;
            const towerFloor = isTower ? Number(row.sourceMapId.slice(6)) : 0;
            const unlocked = isTower
                ? this.params.session.state.tower.maxCleared >= towerFloor
                : !!this.params.session.state.maps[row.sourceMapId]?.firstCleared;
            rect(parent, 690, 72, Palette.panel, 0, y);
            label(parent, `${row.name} · ${unlocked ? '已解锁可打造' : '条件不足'}`, 22,
                unlocked ? Palette.heal : Palette.dim, -320, y + 16);
            const source = isTower
                ? `试炼塔第 ${towerFloor} 层首通`
                : this.params.config.maps.find((m) => m.id === row.sourceMapId)?.name ?? row.sourceMapId;
            label(parent, `来源：${source}`,
                19, Palette.dim, -320, y - 16);
            y -= 82;
        }
        if (this.params.session.state.knownBlueprintIds.length === 0) {
            label(parent, '尚未发现装备蓝图；探索首通可获得。', 22, Palette.dim, -320, y);
        }
    }

    private renderItems(parent: Node, y0: number): void {
        const s = this.params.session.state;
        const lines = [
            '回城卷轴：探索时可从底部行动条使用，带已入仓奖励回城',
            `草药：${s.resources.herb} · 重伤恢复专用，不占工人`,
            `图纸残页：${s.resources.blueprint} · 解锁装备蓝图`,
            '奇物：固定来源唯一获得，仓库与图鉴均可查看来源。',
        ];
        let y = y0;
        for (const line of lines) {
            rect(parent, 690, 64, Palette.panel, 0, y);
            label(parent, line, 21, Palette.text, -320, y);
            y -= 72;
        }
    }
}
