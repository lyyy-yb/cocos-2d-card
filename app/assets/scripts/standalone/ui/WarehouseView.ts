import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { ThemeColors } from '../../ui/framework/Theme';
import { button, cardFrame, iconGlyph, label, labelLeft, make, Palette, panel, Radius, rect, roundRect } from '../../ui/Ui';
import { inkTab } from './inkstyle';
import { ROUTE } from '../contract/routes';
import {
    emptyState, equipIconTile, equipmentIconName, equipmentQualityColor, equipmentQualityName,
    quickJumpBar, sectionTitle, slotName, statName,
} from './components';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { sourceLabelFor } from '../domain/unlock';

type Tab = 'resource' | 'equipment' | 'blueprint' | 'items';

/** 仓库页（v4）：3 列资源卡 + 4 列装备格主从工作台 + 2 列蓝图宫格。 */
export class WarehouseView extends SgPage {
    private tab: Tab = 'resource';
    private selectedUid = '';

    protected renderContent(): void {
        const content = this.beginInkRender('仓库', 'bg-warehouse-interior');
        const { nav } = this.params;
        quickJumpBar(content, [
            { label: '工坊', onTap: () => nav.openWorkshop() },
            { label: '仓库', active: true, onTap: () => undefined },
            { label: '封地', onTap: () => nav.openManor() },
            { label: '出征', onTap: () => nav.openExpedition() },
        ], { y: PAGE_TOP + 46 });

        const tabs: Array<[Tab, string]> = [['resource', '资源'], ['equipment', '装备'], ['blueprint', '蓝图'], ['items', '道具']];
        let x = -249;
        for (const [key, text] of tabs) {
            inkTab(content, text, this.tab === key, 156, 48, x, PAGE_TOP - 10, () => {
                this.tab = key;
                this.render();
            }, 21);
            x += 166;
        }
        const upgradeH = buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, this.params.session.state.buildings, 'warehouse'), {
            y: PAGE_TOP - 110,
            ink: true,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = this.params.session.upgradeBuilding('warehouse');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        const y0 = PAGE_TOP - 110 - Math.round(upgradeH / 2) - 40;
        if (this.tab === 'resource') this.renderResources(content, y0);
        else if (this.tab === 'equipment') this.renderEquipment(content, y0);
        else if (this.tab === 'blueprint') this.renderBlueprints(content, y0);
        else this.renderItems(content, y0);
    }

    private renderResources(parent: Node, y0: number): void {
        sectionTitle(parent, '城池库存容量（独立于出征行囊负重）', { y: y0 + 8 });
        const rows = this.params.session.getWarehouseView();
        const cardW = 222;
        const cardH = 198;
        const startY = y0 - 122;
        const keyMap: Record<string, string> = {
            银两: 'silver', 食物: 'food', 粮草: 'food', 木材: 'wood', 精铁: 'iron', 图纸: 'blueprint', 残页: 'blueprint', 草药: 'herb',
        };
        rows.forEach((row, i) => {
            const cx = ((i % 3) - 1) * 234;
            const cy = startY - Math.floor(i / 3) * (cardH + 14);
            const card = cardFrame(parent, cardW, cardH, cx, cy, {
                accent: row.overflow ? Palette.accent : Palette.gold,
                topRibbon: true,
                name: `wh-res:${row.name}`,
            });
            const key = Object.entries(keyMap).find(([k]) => row.name.includes(k))?.[1] ?? 'silver';
            const iconBg = roundRect(card, 64, 64, Radius.avatar, ThemeColors.recessBg, 0, 52, 'res-icon-bg');
            const glyph = iconGlyph(iconBg, key === 'herb' ? 'recover' : key, 0, 0, 34, key === 'herb' ? Palette.heal : Palette.gold);
            if (key !== 'herb') {
                const slot = make(`res-sp-box:${key}`, iconBg, 58, 58, 0, 0);
                void assetRepo.uiFrame(`res-${key}`).then((frame) => {
                    if (!slot.isValid || !frame) return;
                    attachSprite(slot, frame, 58, 58);
                    if (glyph.isValid) glyph.active = false;
                });
            }
            label(card, row.name, 22, Palette.text, 0, 2);
            label(card, `${row.amount}/${row.capacity}`, 20, row.overflow ? Palette.accent : Palette.gold, 0, -24);
            // 进度条可视化库容占用
            const barW = 176;
            const ratio = row.capacity > 0 ? Math.min(1, row.amount / row.capacity) : 0;
            rect(card, barW, 8, ThemeColors.recessBg, 0, -48, 'cap-bg');
            const fillW = Math.max(8, Math.round(barW * ratio));
            rect(card, fillW, 8, row.overflow ? Palette.accent : Palette.jade, -barW / 2 + fillW / 2, -48, 'cap-fill');
            const srcShort = row.source.length > 10 ? row.source.slice(0, 10) + '…' : row.source;
            label(card, row.overflow ? `超仓保护 +${row.overflow}` : srcShort, 17, row.overflow ? Palette.accent : Palette.dim, 0, -76);
        });
    }

    private renderEquipment(parent: Node, y0: number): void {
        const { session, config } = this.params;
        const items = Object.values(session.state.items);
        if (items.length === 0) {
            emptyState(parent, '仓库里还没有装备，去工坊用银两和精铁打造一件。', {
                y: y0 - 56,
                action: '前往工坊打造',
                onAction: () => this.params.nav.openWorkshop(),
                actionSkin: 'btn-primary',
                skin: (n, name) => this.skinNode(n, name),
            });
            return;
        }
        if (!items.some((it) => it.uid === this.selectedUid)) {
            this.selectedUid = items[0].uid;
        }
        const active = items.find((it) => it.uid === this.selectedUid) ?? items[0];
        const activeRow = config.equipment.find((e) => e.id === active.blueprintId);
        const activeDetail = session.getEquipmentDetail(active.uid);
        let y = y0;
        if (activeRow) {
            const wearer = Object.values(session.state.heroes).find((h) => Object.values(h.equipment).indexOf(active.uid) >= 0);
            const wearerName = wearer ? config.heroes.find((h) => h.id === wearer.heroId)?.name ?? wearer.uid : '';
            const stageH = 166;
            const stage = cardFrame(parent, 694, stageH, 0, y - stageH / 2 + 12, {
                accent: equipmentQualityColor(activeRow.quality),
                topRibbon: true,
                name: 'wh-eq-stage',
            });
            const iconBox = roundRect(stage, 96, 96, Radius.avatar, ThemeColors.recessBg, -276, 12, 'wh-eq-icon');
            void assetRepo.uiFrame(equipmentIconName(activeRow.slot, activeRow.name)).then((frame) => {
                if (iconBox.isValid && frame) attachSprite(iconBox, frame, 90, 90);
            });
            const qColor = equipmentQualityColor(activeRow.quality);
            labelLeft(stage, `${activeRow.name}${activeDetail?.enhanceLevel ? ` +${activeDetail.enhanceLevel}` : ''}`,
                360, 24, qColor, -206, 46);
            labelLeft(stage, `${equipmentQualityName(activeRow.quality)} · ${slotName(activeRow.slot)}${wearerName ? ` · 佩戴:${wearerName}` : ''}${active.locked ? ' · 已锁' : ''}`,
                360, 19, Palette.dim, -206, 12);
            const aff = (active.affixes ?? []).map((a) => `${statName(a.stat)}+${a.value}`).join('  ') || '无随机词条';
            labelLeft(stage, `词条：${aff}`, 360, 19, Palette.text, -206, -24);
            button(stage, '装备详情', 164, 50, 238, 12, () => {
                this.params.nav.openEquipmentDetail({ itemUid: active.uid, from: 'warehouse' });
            }, Palette.accent, 20);
            button(stage, '去工坊强化', 164, 44, 238, -44, () => {
                this.params.nav.openWorkshop(undefined, 'enhance');
            }, Palette.panelLight, 19);
            y -= stageH + 14;
        }
        sectionTitle(parent, `馆藏装备 · ${items.length} 件`, { y: y - 4 });
        y -= 100;
        items.forEach((item, i) => {
            const detail = session.getEquipmentDetail(item.uid);
            const row = config.equipment.find((e) => e.id === item.blueprintId);
            const wearer = Object.values(session.state.heroes).find((h) => Object.values(h.equipment).indexOf(item.uid) >= 0);
            const wearerName = wearer ? config.heroes.find((h) => h.id === wearer.heroId)?.name : undefined;
            equipIconTile(parent, {
                itemUid: item.uid,
                slot: row?.slot ?? 'weapon',
                name: row?.name ?? item.blueprintId,
                quality: row?.quality ?? 1,
                enhanceLevel: detail?.enhanceLevel ?? 0,
                wearer: wearerName,
                locked: item.locked,
                selected: item.uid === active.uid,
                x: (i % 4 - 1.5) * 175,
                y: y - Math.floor(i / 4) * 168,
                onTap: () => {
                    this.selectedUid = item.uid;
                    this.render();
                },
            });
        });
    }

    private renderBlueprints(parent: Node, y0: number): void {
        const known = this.params.session.state.knownBlueprintIds;
        if (known.length === 0) {
            emptyState(parent, '尚未发现装备蓝图：探索首通与试炼塔首通会掉落图纸残页。', { y: y0 - 40 });
            return;
        }
        sectionTitle(parent, `已藏图纸 · ${known.length} 张`, { y: y0 + 8 });
        const towerUnlocked = this.params.session.getTowerView().unlocked;
        const startY = y0 - 94;
        known.forEach((id, i) => {
            const row = this.params.config.equipment.find((e) => e.id === id);
            if (!row) return;
            const isTower = row.sourceMapId.indexOf('tower-') === 0;
            const towerFloor = isTower ? Number(row.sourceMapId.slice(6)) : 0;
            const canGoTower = isTower && towerFloor > 0 && towerUnlocked;
            const cost = this.params.session.costOf('forge', id);
            const unlocked = cost.ok && !Object.keys(cost.value.missing).length;
            const status = unlocked ? '可打造' : cost.ok && cost.value.missing.qualityLocked ? '工坊不足' : '条件不足';
            const cx = i % 2 === 0 ? -174 : 174;
            const cy = startY - Math.floor(i / 2) * 144;
            const card = cardFrame(parent, 336, 132, cx, cy, {
                accent: equipmentQualityColor(row.quality),
                topRibbon: row.quality >= 3,
                name: `wh-bp:${id}`,
            });
            const iconBox = roundRect(card, 74, 74, Radius.avatar, ThemeColors.recessBg, -118, 12, `wh-bp-icon:${id}`);
            void assetRepo.uiFrame(equipmentIconName(row.slot, row.name)).then((frame) => {
                if (iconBox.isValid && frame) attachSprite(iconBox, frame, 68, 68);
            });
            labelLeft(card, row.name, 162, 22, equipmentQualityColor(row.quality), -72, 34);
            const source = isTower ? `试炼塔 ${towerFloor} 层` : sourceLabelFor(this.params.config, row);
            labelLeft(card, source, 226, 17, Palette.dim, -72, 2);
            labelLeft(card, status, 130, 18, unlocked ? Palette.heal : Palette.dim, -152, -40);
            button(card, canGoTower ? '看塔层' : '去打造', 132, 44, 86, -34, () => {
                if (canGoTower) this.params.nav.openTower(towerFloor, { route: ROUTE.warehouse, objectId: id });
                else this.params.nav.openWorkshop(id);
            }, unlocked ? Palette.accent : Palette.panelLight, 19);
        });
    }

    private renderItems(parent: Node, y0: number): void {
        const s = this.params.session.state;
        const cards: Array<{ title: string; count: string; hint: string; action: string; onTap: () => void }> = [
            { title: '草药储备', count: `${s.resources.herb} 份`, hint: '重伤恢复专用，不占工人', action: '去医帐', onTap: () => this.params.nav.openRecover() },
            { title: '图纸残页', count: `${s.resources.blueprint} 张`, hint: '解锁高阶装备配方', action: '去工坊', onTap: () => this.params.nav.openWorkshop() },
            { title: '回城卷轴', count: '常备', hint: '探索途中随用随回，保留行囊物资', action: '去出征', onTap: () => this.params.nav.openExpedition() },
            { title: '传世奇物', count: '唯一', hint: '首通专属掉落，收录后永久留存', action: '看出征', onTap: () => this.params.nav.openExpedition() },
        ];
        const startY = y0 - 82;
        cards.forEach((c, i) => {
            const cx = i % 2 === 0 ? -174 : 174;
            const cy = startY - Math.floor(i / 2) * 168;
            const box = cardFrame(parent, 336, 152, cx, cy, {
                accent: Palette.jade,
                topRibbon: true,
                name: `wh-item:${c.title}`,
            });
            labelLeft(box, c.title, 200, 23, Palette.gold, -148, 44);
            label(box, c.count, 21, Palette.jade, 108, 44);
            labelLeft(box, c.hint, 296, 18, Palette.dim, -148, 4);
            button(box, c.action, 296, 44, 0, -44, c.onTap, Palette.panelLight, 19);
        });
    }
}
