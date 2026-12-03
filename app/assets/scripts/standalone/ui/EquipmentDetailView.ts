import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, FontSize, label, labelLeft, Palette, rect } from '../../ui/Ui';
import { slotName, equipmentQualityName } from './components';
import type { EquipmentDetailPageParams } from '../contract/routes';
import type { EquipmentSlot } from '../domain/config';
import { uiManager } from '../../ui/framework/UIManager';

/** 装备详情页（P3-2）：词条范围、套装 2/4、+20 进度、来源与占用一次看全。 */
export class EquipmentDetailView extends SgPage {
    private itemUid = '';

    init(params: unknown): void {
        this.itemUid = (params as EquipmentDetailPageParams).itemUid ?? '';
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginRender('装备详情');
        const view = this.params.session.getEquipmentDetail(this.itemUid);
        if (!view) {
            label(content, '未找到该装备', 28, Palette.dim, 0, PAGE_TOP);
            return;
        }
        let y = PAGE_TOP;
        rect(content, 690, 116, Palette.panelLight, 0, y);
        label(content, `${view.name}  +${view.enhanceLevel}`, 36, Palette.gold, -280, y + 32);
        label(content, `槽位 ${slotName(view.slot)} · 品质 ${equipmentQualityName(view.quality)}${view.locked ? ' · 已锁定' : ''}`, FontSize.H3, Palette.text, -280, y - 6);
        label(content, `来源：${view.source}`, FontSize.S, Palette.dim, -280, y - 38);
        y -= 150;

        label(content, `基础属性  生命 ${view.baseStats.hp} · 攻击 ${view.baseStats.atk} · 防御 ${view.baseStats.def} · 速度 ${view.baseStats.spd}`,
            22, Palette.text, -320, y);
        y -= 56;
        label(content, `强化进度 +${view.enhanceLevel}/${view.maxEnhanceLevel} · 基础属性 +${view.enhanceBonusPercent}%`,
            22, Palette.gold, -320, y);
        y -= 56;

        label(content, '随机词条（实际值 / 取值范围）', 25, Palette.gold, -320, y);
        y -= 46;
        for (const affix of view.affixes) {
            rect(content, 690, 58, Palette.panel, 0, y);
            label(content, `${affix.stat}  ${affix.value}  ·  ${affix.range}`, 22, Palette.text, -320, y);
            y -= 66;
        }
        label(content, view.affixRangeNote, 19, Palette.dim, -320, y);
        y -= 52;

        if (view.setId) {
            label(content, `套装 ${view.setName} · ${view.setPieces}/4 件`, 25, Palette.gold, -320, y);
            y -= 44;
            for (const effect of view.setEffects) {
                label(content, effect, 21, Palette.text, -320, y);
                y -= 36;
            }
        }
        label(content, view.fixedEffect, 20, Palette.dim, -320, y);
        y -= 56;

        label(content, `穿戴者：${view.wearer ?? '未穿戴'} · 方案需要：${view.squadUsage.join('、') || '无'}`,
            21, Palette.text, -320, y);
        y -= 40;
        if (view.protection) {
            label(content, `不可分解原因：${view.protection}`, 20, Palette.accent, -320, y);
            y -= 40;
        }

        y -= 60;
        labelLeft(content, '装备操作', 690, FontSize.H3, Palette.gold, -345, y);
        y -= 50;
        const heroUid = view.wearerUid;
        const wearer = heroUid ? this.params.session.state.heroes[heroUid] : undefined;
        const wearerName = wearer ? this.params.config.heroes.find((h) => h.id === wearer.heroId)?.name ?? heroUid : '';
        labelLeft(content, wearer ? `当前穿戴者：${wearerName}` : '当前未穿戴；切换穿戴者请回仓库或编队页选择武将。',
            690, FontSize.S, Palette.dim, -345, y);
        y -= 50;
        const ops: Array<[string, () => void, string]> = [];
        if (wearer) {
            ops.push(['卸下', () => {
                const r = this.params.session.unequipItem(heroUid!, view.slot as EquipmentSlot);
                uiManager.toast(r.ok ? `已从 ${wearerName} 卸下` : `卸下失败：${r.message}`);
                this.render();
            }, 'btn-normal']);
        }
        ops.push([view.locked ? '取消锁定' : '锁定', () => {
            const r = this.params.session.setItemLocked(view.itemUid, !view.locked);
            uiManager.toast(r.ok ? (view.locked ? '已取消锁定' : '已锁定，不会被批量分解') : `锁定失败：${r.message}`);
            this.render();
        }, 'btn-normal']);
        const gap = 220;
        ops.forEach(([text, action, skin], i) => {
            const x = -((ops.length - 1) * gap) / 2 + i * gap;
            const btn = button(content, text, 200, 52, x, y, action, Palette.panelLight, FontSize.H3);
            this.skinNode(btn, skin);
        });
        y -= 70;
        const back = button(content, '返回', 220, 54, 0, y, () => this.params.nav.back(), Palette.panelLight, FontSize.H3);
        this.skinNode(back, 'btn-normal');
    }
}
