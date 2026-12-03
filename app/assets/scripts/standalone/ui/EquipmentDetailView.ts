import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, Palette, rect } from '../../ui/Ui';
import type { EquipmentDetailPageParams } from '../contract/routes';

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
        label(content, `槽位 ${view.slot} · 品质 ${view.quality}${view.locked ? ' · 已锁定' : ''}`, 22, Palette.text, -280, y - 6);
        label(content, `来源：${view.source}`, 20, Palette.dim, -280, y - 38);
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

        const back = button(content, '返回', 220, 54, 0, y, () => this.params.nav.back(), Palette.panelLight, 24);
        this.skinNode(back, 'btn-normal');
    }
}
