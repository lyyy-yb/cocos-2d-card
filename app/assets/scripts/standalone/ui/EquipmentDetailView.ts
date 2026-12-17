import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, FontSize, label, labelLeft, outline, Palette, Radius, rect, roundRect } from '../../ui/Ui';
import { statName, slotName, equipmentIconName, equipmentQualityColor, equipmentQualityName } from './components';
import type { EquipmentDetailPageParams } from '../contract/routes';
import type { EquipmentSlot } from '../domain/config';
import { uiManager } from '../../ui/framework/UIManager';

/** 装备详情页（P3-2）：词条范围、套装 2/4、+20 进度、来源与占用一次看全。 */
export class EquipmentDetailView extends SgPage {
    private itemUid = '';
    private previewHeroUid = '';

    init(params: unknown): void {
        this.itemUid = (params as EquipmentDetailPageParams).itemUid ?? '';
        this.previewHeroUid = (params as EquipmentDetailPageParams).previewHeroUid ?? '';
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginRender('装备详情', 'bg-workshop-interior');
        const view = this.params.session.getEquipmentDetail(this.itemUid);
        if (!view) {
            label(content, '未找到该装备', 28, Palette.dim, 0, PAGE_TOP);
            return;
        }
        let y = PAGE_TOP;
        const head = rect(content, 690, 136, Palette.panelLight, 0, y);
        this.skinNode(head, 'panel-main');
        const showcase = roundRect(content, 108, 108, Radius.avatar, Palette.ink, -274, y, 'equip-showcase');
        outline(showcase, 108, 108, equipmentQualityColor(view.quality), 2);
        this.skinNode(showcase, equipmentIconName(view.slot, view.name));
        labelLeft(content, `${view.name}  +${view.enhanceLevel}`, 500, 34, equipmentQualityColor(view.quality), -204, y + 34);
        labelLeft(content, `槽位 ${slotName(view.slot)} · 品质 ${equipmentQualityName(view.quality)}${view.locked ? ' · 已锁定' : ''}`, 500, FontSize.H3, Palette.text, -204, y - 4);
        labelLeft(content, `来源：${view.source}`, 500, FontSize.S, Palette.dim, -204, y - 38);
        y -= 160;

        labelLeft(content, `基础属性  生命 ${view.baseStats.hp} · 攻击 ${view.baseStats.atk} · 防御 ${view.baseStats.def} · 速度 ${view.baseStats.spd}`, 640, 22, Palette.text, -320, y);
        y -= 56;
        labelLeft(content, `强化进度 +${view.enhanceLevel}/${view.maxEnhanceLevel} · 基础属性 +${view.enhanceBonusPercent}%`, 640, 22, Palette.gold, -320, y);
        y -= 56;

        labelLeft(content, '随机词条（实际值 / 取值范围）', 640, 25, Palette.gold, -320, y);
        y -= 46;
        for (const affix of view.affixes) {
            rect(content, 690, 58, Palette.panel, 0, y);
            labelLeft(content, `${statName(affix.stat)}  +${affix.value}  ·  ${affix.range.replace(affix.stat, '范围')}`, 640, 22, Palette.text, -320, y);
            y -= 66;
        }
        labelLeft(content, view.affixRangeNote, 640, 19, Palette.dim, -320, y);
        y -= 52;

        if (view.setId) {
            labelLeft(content, `套装 ${view.setName} · ${view.setPieces}/4 件`, 640, 25, Palette.gold, -320, y);
            y -= 44;
            for (const effect of view.setEffects) {
                labelLeft(content, effect, 640, 21, Palette.text, -320, y);
                y -= 36;
            }
        }
        labelLeft(content, view.fixedEffect, 640, 20, Palette.dim, -320, y);
        y -= 56;

        labelLeft(content, `穿戴者：${view.wearer ?? '未穿戴'} · 方案需要：${view.squadUsage.join('、') || '无'}`, 640, 21, Palette.text, -320, y);
        y -= 40;
        if (view.protection) {
            labelLeft(content, `不可分解原因：${view.protection}`, 640, 20, Palette.accent, -320, y);
            y -= 40;
        }

        y -= 60;
        labelLeft(content, '装备操作', 690, FontSize.H3, Palette.gold, -345, y);
        y -= 50;
        const heroUid = view.wearerUid;
        const wearer = heroUid ? this.params.session.state.heroes[heroUid] : undefined;
        const wearerName = wearer ? this.params.config.heroes.find((h) => h.id === wearer.heroId)?.name ?? heroUid : '';
        labelLeft(content, wearer ? `当前穿戴者：${wearerName}` : '当前未穿戴，可先试穿查看属性变化。',
            690, FontSize.S, Palette.dim, -345, y);
        y -= 50;
        const ops: Array<[string, () => void, string]> = [];
        {
            // 契约 session §11：试穿差值走领域读模型 previewEquipDelta——
            // 未穿戴=试穿，已穿戴=换人（原穿戴者的损失如实列出），奇物带技能变化。
            const { session, config } = this.params;
            const state = session.state;
            const item = state.items[this.itemUid];
            const row = config.equipment.find((entry) => entry.id === item?.blueprintId);
            const candidates = Object.values(state.heroes)
                .filter((hero) => !row?.ownerHeroId || row.ownerHeroId === hero.heroId)
                .filter((hero) => !heroUid || hero.uid !== heroUid);
            const chosen = candidates.find((hero) => hero.uid === this.previewHeroUid)
                ?? candidates.find((hero) => state.formation.includes(hero.uid))
                ?? candidates[0];
            if (chosen && row) {
                const preview = session.previewEquipDelta(this.itemUid, chosen.uid);
                if (preview && !preview.problem) {
                    const signed = (value: number) => value > 0 ? `+${value}` : String(value);
                    const d = preview.target.delta;
                    labelLeft(content, `${preview.target.name}试穿 · 生命 ${signed(d.hp)} · 攻击 ${signed(d.atk)} · 防御 ${signed(d.def)} · 速度 ${signed(d.spd)}`,
                        660, 18, Palette.text, -330, y);
                    y -= 44;
                    if (preview.skillChange) {
                        labelLeft(content, `奇物技能　${preview.skillChange.from ?? '无'} → ${preview.skillChange.to}`,
                            640, FontSize.S, Palette.gold, -320, y);
                        y -= 36;
                    }
                    if (preview.target.squadUsage.length > 0) {
                        labelLeft(content, `编队占用：${preview.target.squadUsage.join('、')}`,
                            640, FontSize.S, Palette.dim, -320, y);
                        y -= 36;
                    }
                    if (preview.replacedItemName) {
                        labelLeft(content, `同槽位替换：${preview.replacedItemName}`,
                            640, FontSize.S, Palette.dim, -320, y);
                        y -= 36;
                    }
                    if (preview.displaced) {
                        const dd = preview.displaced.delta;
                        labelLeft(content, `${preview.displaced.name}卸下后 · 生命 ${signed(dd.hp)} · 攻击 ${signed(dd.atk)} · 防御 ${signed(dd.def)} · 速度 ${signed(dd.spd)}`,
                            660, 18, Palette.hpEnemy, -330, y);
                        y -= 36;
                        if (preview.displaced.lostSkillName) {
                            labelLeft(content, preview.displaced.name + '失去技能 · ' + preview.displaced.lostSkillName,
                                640, FontSize.S, Palette.hpEnemy, -320, y);
                            y -= 36;
                        }
                    }
                    for (const person of [preview.target, preview.displaced]) {
                        if (!person) continue;
                        for (const line of person.setChanges ?? []) {
                            labelLeft(content, person.name + ' · ' + line, 660, 17, Palette.gold, -330, y);
                            y -= 36;
                        }
                    }
                    if (candidates.length > 1) {
                        ops.push(['换人试穿', () => {
                            const index = candidates.findIndex((hero) => hero.uid === chosen.uid);
                            this.previewHeroUid = candidates[(index + 1) % candidates.length].uid;
                            this.render();
                        }, 'btn-normal']);
                    }
                    const confirmLabel = wearer ? '确认换人' : '确认穿戴';
                    const equip = button(content, confirmLabel, 220, 52, 0, y, () => {
                        const result = wearer
                            ? session.reassignItem(this.itemUid, chosen.uid)
                            : session.equipItem(chosen.uid, this.itemUid);
                        uiManager.toast(result.ok
                            ? (wearer ? `已换给${preview.target.name}` : `已给${preview.target.name}穿戴`)
                            : result.message);
                        this.previewHeroUid = '';
                        this.render();
                    }, Palette.accent, FontSize.H3);
                    this.skinNode(equip, 'btn-primary');
                    y -= 66;
                } else if (preview?.problem) {
                    labelLeft(content, preview.problem, 640, FontSize.S, Palette.accent, -320, y);
                    y -= 48;
                }
            }
        }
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
        // P1 城门目标追踪：追踪对象是蓝图 id，未获得也可从工坊详情追踪。
        const blueprintId = this.params.session.state.items[this.itemUid]?.blueprintId;
        const tracked = this.params.session.state.trackedGoal?.blueprintId === blueprintId;
        if (blueprintId) {
            ops.push([tracked ? '取消追踪' : '追踪目标', () => {
                const r = tracked ? this.params.session.clearTrackedGoal() : this.params.session.trackGoal(blueprintId);
                uiManager.toast(r.ok ? (tracked ? '已取消城门追踪目标' : '已挂到城门，回城可看还差什么') : `追踪失败：${r.message}`);
                this.render();
            }, 'btn-normal']);
        }
        // Q4（2026-12-16 复核）：4 个操作按钮按 200 宽 + 220 间距排开共 860，超出 750 设计宽。
        // 4 个及以上收紧为 160 宽 + 172 间距（4×160+3×172=676 ≤ 750），1~3 个保持原尺寸。
        const gap = ops.length >= 4 ? 172 : 220;
        const opW = ops.length >= 4 ? 160 : 200;
        ops.forEach(([text, action, skin], i) => {
            const x = -((ops.length - 1) * gap) / 2 + i * gap;
            const btn = button(content, text, opW, 52, x, y, action, Palette.panelLight, FontSize.H3);
            this.skinNode(btn, skin);
        });
        y -= 70;
        const back = button(content, '返回', 220, 54, 0, y, () => this.params.nav.back(), Palette.panelLight, FontSize.H3);
        this.skinNode(back, 'btn-normal');
    }
}
