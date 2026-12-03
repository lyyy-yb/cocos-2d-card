import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, make, Palette, rect } from '../../ui/Ui';
import { classNameOf, textField } from './components';
import type { SquadPreset } from '../domain';

/**
 * 编队页（M0-2 / M0-3）：
 * - 三套完整方案可切换、重命名；
 * - 前排 3 + 后排 3 的 2×3 六位置布局，按当前方案槽位数渲染；
 * - 点位置进入选择：指定替换、交换、下阵三个明确动作，绝不自动替玩家换人；
 * - 详情走独立路由，不再把详情节点叠在本页内容上。
 */
export class FormationView extends SgPage {
    /** 当前正在编辑的方案（未应用时可切到别套查看，不改 activeSquadId）。 */
    private squadId = '';
    /** 当前选中的位置索引；null 表示未选位置。 */
    private selectedSlot: number | null = null;
    /** 是否显示待上阵武将列表（点空位或“换人”后打开）。 */
    private picking = false;
    /** 交换源位置；再次点另一有人的位置即交换。 */
    private swapFrom: number | null = null;
    private renaming = false;
    private renameText = '';
    private autoEditing = false;

    protected renderContent(): void {
        const content = this.beginRender('编队');
        const state = this.params.session.state;
        if (!state.squads.some((s) => s.id === this.squadId)) this.squadId = state.activeSquadId;
        this.renderTabs(content, PAGE_TOP);
        const squad = state.squads.find((s) => s.id === this.squadId)!;
        this.renderSlots(content, squad, PAGE_TOP - 110);
        this.renderActions(content, squad, PAGE_TOP - 110 - 250);
    }

    private renderTabs(parent: Node, y: number): void {
        const state = this.params.session.state;
        let x = -330;
        for (const squad of state.squads) {
            const isActive = squad.id === state.activeSquadId;
            const isViewing = squad.id === this.squadId;
            const text = `${squad.name}${isActive ? '（出征）' : ''}`;
            const btn = button(parent, text, 208, 52, x, y, () => {
                this.squadId = squad.id;
                this.selectedSlot = null;
                this.picking = false;
                this.swapFrom = null;
                this.render();
            }, isViewing ? Palette.accent : Palette.panelLight, 20);
            this.skinNode(btn, isViewing ? 'btn-primary' : 'btn-normal');
            x += 220;
        }
    }

    private renderSlots(parent: Node, squad: SquadPreset, y0: number): void {
        const state = this.params.session.state;
        const heroName = (heroId: string) => this.params.config.heroes.find((h) => h.id === heroId)?.name ?? heroId;
        const size = squad.slots.length;
        const frontCount = Math.min(3, Math.ceil(size / 2));
        let y = y0;
        squad.slots.forEach((uid, slot) => {
            const hero = uid ? state.heroes[uid] : null;
            const isFront = slot < frontCount;
            const column = isFront ? slot : slot - frontCount;
            const x = -230 + column * 230;
            const row = rect(parent, 220, 104, this.selectedSlot === slot ? Palette.panelLight : Palette.panel, x, y);
            this.skinNode(row, 'panel-main');
            label(parent, `${isFront ? '前' : '后'}${column + 1}`, 22, Palette.dim, x - 82, y + 32);
            if (hero) {
                label(parent, heroName(hero.heroId), 25, Palette.gold, x, y + 30);
                const classId = this.params.config.heroes.find((h) => h.id === hero.heroId)?.classId ?? '';
                label(parent, `Lv ${hero.level} · ${classNameOf(classId)}`, 19, Palette.text, x, y + 6);
                const detailBtn = button(parent, '详情', 92, 42, x, y - 28, () => {
                    this.params.nav.openHeroDetail({ heroUid: hero.uid });
                }, Palette.panelLight, 21);
                this.skinNode(detailBtn, 'btn-normal');
                const replaceBtn = button(parent, this.swapFrom === slot ? '选交换位' : '换人', 92, 42, x + 62, y - 28, () => {
                    if (this.swapFrom !== null && this.swapFrom !== slot) {
                        const r = this.params.session.swapFormationSlots(squad.id, this.swapFrom, slot);
                        this.failToast(r, '交换');
                        this.params.session.ackGuide('formation');
                        this.swapFrom = null;
                        this.selectedSlot = null;
                        this.picking = false;
                    } else {
                        this.swapFrom = slot;
                        this.selectedSlot = slot;
                        this.picking = false;
                    }
                    this.render();
                }, Palette.panelLight, 21);
                this.skinNode(replaceBtn, 'btn-normal');
            } else {
                label(parent, '空位', 24, Palette.dim, x, y + 12);
                const pickBtn = button(parent, '上阵', 100, 42, x, y - 28, () => {
                    this.selectedSlot = slot;
                    this.swapFrom = null;
                    this.picking = true;
                    this.render();
                }, Palette.panelLight, 21);
                this.skinNode(pickBtn, 'btn-normal');
            }
            if (column === 2) y -= 118;
        });

        if (this.picking && this.selectedSlot !== null) {
            this.renderPicker(parent, squad, this.selectedSlot, y);
        }
    }

    /** 候选列表：点某武将即明确替换到 selectedSlot；下阵按钮把该位置清空。 */
    private renderPicker(parent: Node, squad: SquadPreset, slotIndex: number, y: number): void {
        const state = this.params.session.state;
        const panel = make('picker', parent, 690, 720, 0, y - 340);
        const bg = rect(panel, 690, 720, Palette.panel, 0, 0);
        this.skinNode(bg, 'panel-main');
        label(panel, `选择第 ${slotIndex + 1} 位上阵武将`, 26, Palette.gold, 0, 320);
        const current = squad.slots[slotIndex];
        if (current) {
            const off = button(panel, '下阵（清空此位）', 640, 50, 0, 270, () => {
                const r = this.params.session.replaceFormationSlot(squad.id, slotIndex, null);
                this.failToast(r, '下阵');
                this.picking = false;
                this.selectedSlot = null;
                this.render();
            }, Palette.accent, 22);
            this.skinNode(off, 'btn-primary');
        }
        let rowY = 220;
        const onField = new Set(squad.slots.filter((u): u is string => u !== null));
        for (const hero of Object.values(state.heroes)) {
            if (onField.has(hero.uid) && hero.uid !== current) continue;
            const row = configRow(this.params.config, hero.heroId);
            label(panel, `${row}  Lv ${hero.level}${(hero.injured ?? 0) > 0 ? ' · 重伤' : ''}`, 22, Palette.text, -320, rowY);
            const btn = button(panel, '替换到此位', 140, 44, 250, rowY, () => {
                const r = this.params.session.replaceFormationSlot(squad.id, slotIndex, hero.uid);
                this.failToast(r, '上阵');
                if (r.ok) {
                    this.params.session.ackGuide('formation');
                }
                this.picking = false;
                this.selectedSlot = null;
                this.swapFrom = null;
                this.render();
            }, Palette.panelLight, 20);
            this.skinNode(btn, 'btn-normal');
            rowY -= 56;
        }
        const cancel = button(panel, '取消', 200, 46, 0, -320, () => {
            this.picking = false;
            this.selectedSlot = null;
            this.swapFrom = null;
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(cancel, 'btn-normal');
    }

    private renderActions(parent: Node, squad: SquadPreset, y: number): void {
        const state = this.params.session.state;
        const isActive = squad.id === state.activeSquadId;
        const preview = this.params.session.getSquadPreview(squad.id);
        if (preview && !isActive) {
            const diff: string[] = [];
            if (preview.slotDifferences.length > 0) {
                diff.push(`${preview.slotDifferences.length} 个站位不同`);
            }
            if (preview.autoDifferences.length > 0) {
                diff.push(`${preview.autoDifferences.length} 名武将自动模式不同`);
            }
            if (preview.tacticsCount > 0) diff.push(`${preview.tacticsCount} 条战术`);
            const equipment = Object.keys(preview.expectedEquipment).length;
            if (equipment > 0) diff.push(`${equipment} 名武将期望装备`);
            label(parent, diff.length > 0 ? `与出征队差异：${diff.join(' · ')}` : '与出征队配置一致',
                20, Palette.dim, 0, y + 34);
        }
        const applyBtn = button(parent, isActive ? '当前出征编队' : '设为出征编队', 640, 56, 0, y, () => {
            if (isActive) return;
            const r = this.params.session.applySquad(squad.id);
            this.failToast(r, '切换编队');
            if (r.ok && squad.id !== state.squads[0].id) {
                // 换到第二套编队后，「第二套编队」这一步才算真的用过。
                this.params.session.ackGuide('secondSquad');
            }
            this.render();
        }, isActive ? Palette.panelLight : Palette.accent, 24);
        this.skinNode(applyBtn, isActive ? 'btn-normal' : 'btn-primary');

        const renameBtn = button(parent, '重命名', 300, 50, -170, y - 72, () => {
            this.renaming = true;
            this.renameText = squad.name;
            this.render();
        }, Palette.panelLight, 22);
        this.skinNode(renameBtn, 'btn-normal');

        const tacticsBtn = button(parent, '编辑本方案战术', 300, 50, 170, y - 72, () => {
            const r = this.params.session.applySquad(squad.id);
            this.failToast(r, '切换编队');
            if (r.ok) this.params.nav.openTactics();
        }, Palette.panelLight, 22);
        this.skinNode(tacticsBtn, 'btn-normal');

        const autoBtn = button(parent, '按战力自动排布', 300, 50, -170, y - 128, () => {
            // 自动排布只影响当前查看的方案：逐格清空再按战力填入，不踢“未指定”的他人。
            const ranked = Object.values(this.params.session.state.heroes)
                .filter((h) => (h.injured ?? 0) === 0)
                .sort((a, b) => powerOf(this.params.config, b) - powerOf(this.params.config, a));
            let slot = 0;
            for (const hero of ranked) {
                if (slot >= squad.slots.length) break;
                const r = this.params.session.replaceFormationSlot(squad.id, slot, hero.uid);
                if (!r.ok) continue;
                slot += 1;
            }
            this.render();
        }, Palette.panelLight, 22);
        this.skinNode(autoBtn, 'btn-normal');

        const autoModeBtn = button(parent, '设置默认自动/手动', 300, 50, 170, y - 128, () => {
            this.autoEditing = !this.autoEditing;
            this.render();
        }, Palette.panelLight, 22);
        this.skinNode(autoModeBtn, 'btn-normal');

        if (this.autoEditing) {
            let ax = -260;
            for (const uid of squad.slots.filter((u): u is string => !!u)) {
                const hero = state.heroes[uid];
                const name = configRow(this.params.config, hero.heroId);
                const auto = squad.autoMode[uid] !== false;
                const btn = button(parent, `${name}：${auto ? '自动' : '手动'}`, 160, 46, ax, y - 190, () => {
                    const r = this.params.session.setHeroAutoMode(uid, !auto);
                    this.failToast(r, '设置自动模式');
                    if (r.ok) this.render();
                }, auto ? Palette.heal : Palette.panelLight, 20);
                this.skinNode(btn, auto ? 'btn-primary' : 'btn-normal');
                ax += 170;
            }
        }

        if (this.renaming) {
            const field = textField(parent, {
                name: 'squad-rename', y: y - 250,
                placeholder: '输入编队名称（最多 12 字）',
                value: this.renameText, maxLength: 12,
                onChange: (value) => { this.renameText = value; },
            });
            const confirm = button(parent, '保存名称', 180, 48, -100, y - 310, () => {
                const value = field.value().trim();
                const r = value ? this.params.session.renameSquad(squad.id, value) : { ok: false as const, message: '名称不能为空' };
                this.failToast(r, '重命名');
                if (r.ok) {
                    this.renaming = false;
                    this.render();
                }
            }, Palette.accent, 22);
            this.skinNode(confirm, 'btn-primary');
            const cancel = button(parent, '取消', 180, 48, 100, y - 310, () => {
                this.renaming = false;
                this.render();
            }, Palette.panelLight, 22);
            this.skinNode(cancel, 'btn-normal');
        }

        label(parent, '点“换人”后再点另一有人位置可交换；点空位上阵；详情独立打开。',
            20, Palette.dim, 0, y - 360);
    }
}

function configRow(config: import('../domain').DomainConfig, heroId: string): string {
    return config.heroes.find((h) => h.id === heroId)?.name ?? heroId;
}

function powerOf(config: import('../domain').DomainConfig, hero: import('../domain').HeroState): number {
    const row = config.heroes.find((h) => h.id === hero.heroId);
    if (!row) return 0;
    return row.base.hp + row.base.atk * 10 + row.base.def * 8 + row.base.spd * 4 + hero.level * 100;
}
