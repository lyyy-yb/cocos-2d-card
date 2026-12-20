import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { ThemeColors } from '../../ui/framework/Theme';
import { button, labelLeft, Palette, panel, Radius, roundRect } from '../../ui/Ui';
import { inkTab } from './inkstyle';
import { ROUTE } from '../contract/routes';
import { emptyState, equipmentCard, equipmentIconName, equipmentQualityColor, equipmentQualityName, slotName } from './components';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { sourceLabelFor } from '../domain/unlock';

type Tab = 'resource' | 'equipment' | 'blueprint' | 'items';

/** 仓库页（P3-3）：资源 / 装备 / 蓝图 / 道具四页签，容量与来源都由领域读模型给出。 */
export class WarehouseView extends SgPage {
    private tab: Tab = 'resource';

    protected renderContent(): void {
        const content = this.beginInkRender('仓库', 'bg-warehouse-interior');
        const tabs: Array<[Tab, string]> = [['resource', '资源'], ['equipment', '装备'], ['blueprint', '蓝图'], ['items', '道具']];
        // 四个页签居中排：原来从 -330 起排，第一个页签左缘到 -408，超出 750 设计宽 33 像素（左侧被切）。
        let x = -249;
        for (const [key, text] of tabs) {
            inkTab(content, text, this.tab === key, 156, 50, x, PAGE_TOP + 10, () => {
                this.tab = key;
                this.render();
            }, 22);
            x += 166;
        }
        // 升级条紧接页签下方，内容列表从升级条之下起排，避免银两/食物卡盖住升级条。
        const upgradeH = buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, this.params.session.state.buildings, 'warehouse'), {
            y: PAGE_TOP - 78,
            ink: true,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = this.params.session.upgradeBuilding('warehouse');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        const y0 = PAGE_TOP - 78 - Math.round(upgradeH / 2) - 52;
        if (this.tab === 'resource') this.renderResources(content, y0);
        else if (this.tab === 'equipment') this.renderEquipment(content, y0);
        else if (this.tab === 'blueprint') this.renderBlueprints(content, y0);
        else this.renderItems(content, y0);
    }

    private renderResources(parent: Node, y0: number): void {
        let y = y0;
        labelLeft(parent, '城池库存容量（与探索携带负重是两套概念）', 640, 21, Palette.dim, -320, y);
        y -= 76;
        for (const row of this.params.session.getWarehouseView()) {
            panel(parent, 690, 104, 0, y);
            labelLeft(parent, `${row.name}  ${row.amount}/${row.capacity}${row.overflow ? ` · 保护性超仓 +${row.overflow}` : ''}`,
                600, 23, row.overflow ? Palette.accent : Palette.gold, -320, y + 28);
            labelLeft(parent, `来源：${row.source}`, 600, 19, Palette.dim, -320, y);
            labelLeft(parent, `用途：${row.usage}`, 600, 19, Palette.dim, -320, y - 28);
            y -= 116;
        }
    }

    private renderEquipment(parent: Node, y0: number): void {
        const { session } = this.params;
        const items = Object.values(session.state.items);
        let y = y0;
        if (items.length === 0) {
            emptyState(parent, '仓库里还没有装备，去工坊用银两和精铁打造一件。', {
                y: y - 56,
                action: '前往工坊打造',
                onAction: () => this.params.nav.openWorkshop(),
                actionSkin: 'btn-primary',
                skin: (n, name) => this.skinNode(n, name),
            });
            return;
        }
        for (const item of items) {
            const detail = session.getEquipmentDetail(item.uid);
            const row = this.params.config.equipment.find((e) => e.id === item.blueprintId);
            const wearer = Object.values(session.state.heroes).find((h) => Object.values(h.equipment).indexOf(item.uid) >= 0);
            // 装备卡走共享组件：品质、词条、锁定、穿戴状态全站一个口径（§3.5.6）。
            equipmentCard(parent, {
                itemUid: item.uid,
                name: row?.name ?? item.blueprintId,
                slot: row?.slot ?? '',
                slotName: slotName(row?.slot ?? ''),
                quality: row?.quality ?? 1,
                qualityName: equipmentQualityName(row?.quality ?? 1),
                enhanceLevel: detail?.enhanceLevel ?? 0,
                affixes: (item.affixes ?? []).map((a) => ({ stat: a.stat, value: a.value })),
                setId: detail?.setName,
                setPieces: detail?.setPieces,
                locked: item.locked,
                wearer: wearer ? this.params.config.heroes.find((h) => h.id === wearer.heroId)?.name ?? wearer.uid : undefined,
            }, { y, width: 690, skin: (n, name) => this.skinNode(n, name) });
            button(parent, '详情', 100, 48, 270, y, () => {
                this.params.nav.openEquipmentDetail({ itemUid: item.uid, from: 'warehouse' });
            }, Palette.panelLight, 20);
            y -= row?.setId ? 164 : 128;
        }
    }

    private renderBlueprints(parent: Node, y0: number): void {
        let y = y0 - 32;
        const towerUnlocked = this.params.session.getTowerView().unlocked;
        for (const id of this.params.session.state.knownBlueprintIds) {
            const row = this.params.config.equipment.find((e) => e.id === id);
            if (!row) continue;
            const isTower = row.sourceMapId.indexOf('tower-') === 0;
            const towerFloor = isTower ? Number(row.sourceMapId.slice(6)) : 0;
            const canGoTower = isTower && towerFloor > 0 && towerUnlocked;
            const cost = this.params.session.costOf('forge', id);
            const unlocked = cost.ok && !Object.keys(cost.value.missing).length;
            const status = unlocked ? '可打造' : cost.ok && cost.value.missing.qualityLocked ? '工坊等级不足' : '条件不足';
            panel(parent, 690, 82, 0, y);
            const iconBox = roundRect(parent, 62, 62, Radius.avatar, ThemeColors.recessBg, -298, y, `wh-bp:${id}`);
            this.skinNode(iconBox, equipmentIconName(row.slot, row.name));
            labelLeft(parent, `${row.name} · ${status}`, canGoTower ? 410 : 520, 22,
                unlocked ? Palette.heal : Palette.dim, -254, y + 16);
            const source = isTower
                ? `试炼塔第 ${towerFloor} 层首通`
                : sourceLabelFor(this.params.config, row);
            labelLeft(parent, `来源：${source}`,
                canGoTower ? 410 : 520, 19, Palette.dim, -254, y - 16);
            if (canGoTower) {
                button(parent, '看塔层', 112, 48, 270, y, () => {
                    this.params.nav.openTower(towerFloor, { route: ROUTE.warehouse, objectId: id });
                }, Palette.panelLight, 19);
            }
            y -= 92;
        }
        if (this.params.session.state.knownBlueprintIds.length === 0) {
            emptyState(parent, '尚未发现装备蓝图：探索首通与试炼塔首通会掉落图纸残页。', { y });
        }
    }

    private renderItems(parent: Node, y0: number): void {
        const s = this.params.session.state;
        const lines = [
            '回城卷轴：探索时可从右上角行动条「回卷」使用，保留携带与已入仓物资回城',
            `草药：${s.resources.herb} · 重伤恢复专用，不占工人`,
            `图纸残页：${s.resources.blueprint} · 解锁装备蓝图`,
            '奇物：固定来源唯一获得，仓库与图鉴均可查看来源。',
        ];
        let y = y0;
        for (const line of lines) {
            panel(parent, 690, 64, 0, y);
            labelLeft(parent, line, 600, 21, Palette.text, -320, y);
            y -= 72;
        }
    }
}
