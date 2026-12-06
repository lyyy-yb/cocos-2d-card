import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, labelLeft, outline, Palette, rect, roundRect, Radius } from '../../ui/Ui';
import { classNameOf, confirmOverlay, heroPower, statGrid, textField } from './components';
import { AssetRepo, attachSprite } from '../../core/AssetRepo';
import type { HeroState, SquadPreset } from '../domain';

/**
 * 编队页（第四轮）：按六个初始职业分组。
 *
 * <p>上一版把六个位置写成「前排 3 + 后排 3」，玩家要靠数格子猜职业，
 * 换个职业的人还得先看位置。改成按 class.json 的六个初始职业分区后，
 * 一眼能读到「长枪兵 2 人、护卫 1 人、谋士 0 人」。
 *
 * <p>跨职业换人只差一步：满队时先在分组里点一位要被换下的队员，
 * 再从候选里挑替补，确认前显示「关羽 → 张飞」，确认后写回原方案槽位与 UID，
 * 展示顺序不重排已有存档。
 */
export class FormationView extends SgPage {
    /** 当前查看的方案（未应用时可切到别套查看，不改 activeSquadId）。 */
    private squadId = '';
    /** 展开的职业分组 id；空表示没展开。 */
    private openClassId = '';
    /** 当前选中的队员 uid。 */
    private pickedUid = '';
    /** 候选栏筛选：'all' 或某个职业 id。 */
    private filterClassId = 'all';
    /** 满队换人时，被换下的队员 uid。 */
    private swapUid = '';
    /** 重命名编辑态。 */
    private renaming = false;
    private renameText = '';
    /** 自动/手动编辑态。 */
    private autoEditing = false;

    private readonly assets = new AssetRepo();

    protected renderContent(): void {
        const content = this.beginRender('编队', 'bg-formation-tent');
        const state = this.params.session.state;
        if (!state.squads.some((s) => s.id === this.squadId)) this.squadId = state.activeSquadId;
        const squad = state.squads.find((s) => s.id === this.squadId)!;
        // 军帐底图上半屏是帐篷内景，内容整体下移一点露出场景；
        // 下移量不能太大：底部动作按钮会掉出安全区、被引导条压住。
        let y = PAGE_TOP - 120;
        this.renderTabs(content, y);
        y -= 64;
        this.renderSummary(content, squad, y);
        y -= 92;
        y = this.renderClassGrid(content, squad, y);
        y = this.renderMembers(content, squad, y);
        y = this.renderFilterRow(content, y);
        y = this.renderCandidates(content, squad, y);
        this.renderActions(content, squad, y);
    }

    // ---------------------------------------------------------------- 方案页签

    private renderTabs(parent: Node, y: number): void {
        const state = this.params.session.state;
        // 三套方案页签居中排：三张 208 宽加间距共 660，两端都留在屏内。
        let x = -220;
        for (const squad of state.squads) {
            const isActive = squad.id === state.activeSquadId;
            const isViewing = squad.id === this.squadId;
            const text = squad.name + (isActive ? '（出征）' : '');
            const btn = button(parent, text, 208, 52, x, y, () => {
                this.squadId = squad.id;
                this.openClassId = '';
                this.pickedUid = '';
                this.swapUid = '';
                this.render();
            }, isViewing ? Palette.accent : Palette.panelLight, 20);
            this.skinNode(btn, isViewing ? 'btn-primary' : 'btn-normal');
            x += 220;
        }
    }

    // ---------------------------------------------------------------- 队伍概览

    /** 顶部一行：队伍战力 / 上阵人数 / 上阵伤兵。 */
    private renderSummary(parent: Node, squad: SquadPreset, y: number): void {
        const state = this.params.session.state;
        const members = squad.slots.filter((uid): uid is string => !!uid);
        let power = 0;
        let wounded = 0;
        for (const uid of members) {
            const hero = state.heroes[uid];
            if (!hero) continue;
            power += heroPower(this.params.config, hero);
            if ((hero.injured ?? 0) > 0) wounded += 1;
        }
        const max = this.params.config.balance.maxFormation;
        statGrid(parent, [
            { value: power, label: '队伍战力', color: Palette.gold },
            { value: members.length + '/' + max, label: '上阵人数', color: Palette.text },
            { value: wounded, label: '上阵伤兵', color: wounded > 0 ? Palette.hpEnemy : Palette.dim },
        ], { y, width: 690, columns: 3, cellHeight: 72 });
    }

    // ---------------------------------------------------------------- 职业分组

    /**
     * 六个初始职业分区（两行三列）：职业名、上阵人数与组内成员头像。
     * @returns 分区区底部 y，调用方接着往下排。
     */
    private renderClassGrid(parent: Node, squad: SquadPreset, topY: number): number {
        const cellW = 218;
        const cellH = 140;
        const rowGap = 20;
        this.params.config.classes.forEach((cls, index) => {
            const col = index % 3;
            const row = Math.floor(index / 3);
            const x = -228 + col * 228;
            const y = topY - cellH / 2 - row * (cellH + rowGap);
            const members = this.membersOf(squad, cls.id);
            const open = this.openClassId === cls.id;
            const cell = roundRect(parent, cellW, cellH, Radius.card,
                open ? Palette.silkLight : Palette.silk, x, y, 'class-cell:' + cls.id);
            this.skinNode(cell, 'panel-main');
            if (open) outline(parent, cellW + 4, cellH + 4, Palette.gold, 3, x, y, 'class-open');
            labelLeft(cell, cls.name, cellW - 40, 24, Palette.gold, -cellW / 2 + 16, cellH / 2 - 32);
            const countText = members.length > 0 ? '上阵 ' + members.length + ' 人' : '本队 0 人';
            labelLeft(cell, countText, cellW - 40, 19,
                members.length > 0 ? Palette.text : Palette.dim, -cellW / 2 + 16, cellH / 2 - 60);
            // 组内成员头像：最多三张，多出来的用 +N 收口。
            const shown = members.slice(0, 3);
            shown.forEach((member, i) => {
                const avatar = roundRect(cell, 44, 44, Radius.avatar, Palette.silkLight,
                    -cellW / 2 + 34 + i * 52, -cellH / 2 + 34, 'avatar');
                this.mountAvatar(avatar, member.heroId, 44);
            });
            if (members.length > shown.length) {
                label(cell, '+' + (members.length - shown.length), 19, Palette.dim,
                    -cellW / 2 + 34 + shown.length * 52, -cellH / 2 + 34);
            }
            cell.on(Node.EventType.TOUCH_END, () => {
                this.openClassId = open ? '' : cls.id;
                this.pickedUid = '';
                this.swapUid = '';
                this.render();
            });
        });
        return topY - cellH * 2 - rowGap - 20;
    }

    /** 该职业在当前方案里的成员（按存档槽位顺序，不重排）。 */
    private membersOf(squad: SquadPreset, classId: string): Array<{ uid: string; heroId: string; hero: HeroState }> {
        const out: Array<{ uid: string; heroId: string; hero: HeroState }> = [];
        squad.slots.forEach((uid) => {
            if (!uid) return;
            const hero = this.params.session.state.heroes[uid];
            if (!hero) return;
            const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
            if (!row || row.classId !== classId) return;
            out.push({ uid, heroId: hero.heroId, hero });
        });
        return out;
    }

    // ---------------------------------------------------------------- 队员条

    /**
     * 展开职业的队员条 + 选中队员的操作行。
     * @returns 下一段的起始 y。
     */
    private renderMembers(parent: Node, squad: SquadPreset, y: number): number {
        const full = squad.slots.filter((uid) => !!uid).length >= this.params.config.balance.maxFormation;
        if (!this.openClassId) {
            label(parent, '点上方职业分组看队员，再从下方候选里选人补位或换人。', 19, Palette.dim, 0, y);
            return y - 56;
        }
        const members = this.membersOf(squad, this.openClassId);
        const cls = this.params.config.classes.find((c) => c.id === this.openClassId);
        if (members.length === 0) {
            label(parent, (cls?.name ?? '') + '：本队 0 人，可从下方候选里补员。', 20, Palette.dim, 0, y);
            return y - 60;
        }
        const chipW = 108;
        const startX = -((members.length - 1) * chipW) / 2;
        members.forEach((member, index) => {
            const x = startX + index * chipW;
            const picked = this.pickedUid === member.uid;
            const chip = roundRect(parent, chipW - 8, 96, Radius.avatar,
                picked ? Palette.silkLight : Palette.panel, x, y, 'member-chip');
            this.skinNode(chip, 'panel-main');
            if (picked) outline(parent, chipW - 4, 100, Palette.gold, 3, x, y, 'member-picked');
            const avatar = roundRect(chip, 46, 46, Radius.avatar, Palette.silkLight, 0, 18, 'avatar');
            this.mountAvatar(avatar, member.heroId, 46);
            label(chip, this.heroName(member.heroId), 19, Palette.text, 0, -16);
            label(chip, 'Lv ' + member.hero.level, 17, Palette.dim, 0, -34);
            chip.on(Node.EventType.TOUCH_END, () => {
                if (picked) {
                    this.pickedUid = '';
                    this.swapUid = '';
                } else {
                    this.pickedUid = member.uid;
                    // 满队时选中的队员就是要被换下的那位：满队换人、未满补员。
                    this.swapUid = full ? member.uid : '';
                }
                this.render();
            });
        });
        let nextY = y - 68;
        const picked = members.find((m) => m.uid === this.pickedUid);
        if (picked) {
            const row = this.params.config.heroes.find((h) => h.id === picked.heroId);
            const power = heroPower(this.params.config, picked.hero);
            const isSwap = this.swapUid === picked.uid;
            const prefix = isSwap ? '待换下：' : '当前选中：';
            const info = prefix + this.heroName(picked.heroId) + ' · '
                + classNameOf(row?.classId ?? '') + ' · 战力 ' + power;
            label(parent, info, 21, isSwap ? Palette.gold : Palette.text, 0, nextY);
            nextY -= 58;
            const detailBtn = button(parent, '详情', 210, 48, -225, nextY, () => {
                this.params.nav.openHeroDetail({ heroUid: picked.uid });
            }, Palette.panelLight, 21);
            this.skinNode(detailBtn, 'btn-normal');
            const cancelBtn = button(parent, '取消选择', 210, 48, 0, nextY, () => {
                this.pickedUid = '';
                this.swapUid = '';
                this.render();
            }, Palette.panelLight, 21);
            this.skinNode(cancelBtn, 'btn-normal');
            const offBtn = button(parent, '下阵', 210, 48, 225, nextY, () => {
                const index = squad.slots.indexOf(picked.uid);
                if (index < 0) return;
                const r = this.params.session.replaceFormationSlot(squad.id, index, null);
                this.failToast(r, '下阵');
                if (r.ok) {
                    this.params.session.ackGuide('formation');
                    this.pickedUid = '';
                    this.swapUid = '';
                }
                this.render();
            }, Palette.panelLight, 21);
            this.skinNode(offBtn, 'btn-normal');
            nextY -= 62;
        }
        return nextY;
    }

    // ---------------------------------------------------------------- 候选筛选

    /** 候选栏筛选页签：全部 + 六个初始职业。 */
    private renderFilterRow(parent: Node, y: number): number {
        const tabs: Array<[string, string]> = [['all', '全部']];
        this.params.config.classes.forEach((c) => tabs.push([c.id, c.name]));
        const tabW = 94;
        const gap = 2;
        const total = tabs.length * tabW + (tabs.length - 1) * gap;
        let x = -total / 2 + tabW / 2;
        for (const entry of tabs) {
            const id = entry[0];
            const text = entry[1];
            const active = this.filterClassId === id;
            const btn = button(parent, text, tabW, 44, x, y, () => {
                this.filterClassId = id;
                this.render();
            }, active ? Palette.accent : Palette.panelLight, 19);
            this.skinNode(btn, active ? 'btn-primary' : 'btn-normal');
            x += tabW + gap;
        }
        return y - 58;
    }

    // ---------------------------------------------------------------- 候选列表

    /**
     * 候选栏：已拥有武将，按职业筛选；标出重伤、已上阵与可用状态。
     * @returns 下一段的起始 y。
     */
    private renderCandidates(parent: Node, squad: SquadPreset, y: number): number {
        const state = this.params.session.state;
        const max = this.params.config.balance.maxFormation;
        const onField = squad.slots.filter((uid): uid is string => !!uid);
        const full = onField.length >= max;
        const candidates = Object.values(state.heroes)
            .filter((hero) => this.filterClassId === 'all'
                || (this.params.config.heroes.find((h) => h.id === hero.heroId)?.classId ?? '') === this.filterClassId)
            .sort((a, b) => heroPower(this.params.config, b) - heroPower(this.params.config, a));
        if (candidates.length === 0) {
            label(parent, '没有符合筛选的候选武将。', 20, Palette.dim, 0, y);
            return y - 56;
        }
        let rowY = y;
        for (const hero of candidates) {
            const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
            const already = onField.includes(hero.uid);
            const injured = (hero.injured ?? 0) > 0;
            const strip = rect(parent, 690, 62, Palette.panel, 0, rowY, 'candidate');
            this.skinNode(strip, 'panel-main');
            const avatar = roundRect(strip, 44, 44, Radius.avatar, Palette.silkLight, -300, 0, 'avatar');
            this.mountAvatar(avatar, hero.heroId, 44);
            labelLeft(strip, this.heroName(hero.heroId), 150, 22, Palette.text, -268, 14);
            labelLeft(strip, classNameOf(row?.classId ?? ''), 150, 18, Palette.dim, -268, -14);
            labelLeft(strip, '战力 ' + heroPower(this.params.config, hero), 120, 19, Palette.gold, -110, 14);
            const flags: string[] = [];
            if (injured) flags.push('重伤 ' + (hero.injured ?? 0) + ' 层');
            if (already) flags.push('已上阵');
            // 宽度给够：「重伤 1 层 · 已上阵」挤在 150 里会被 SHRINK 缩到 16 号，手机上看不清。
            labelLeft(strip, flags.join(' · '), 185, 18,
                injured ? Palette.hpEnemy : Palette.dim, -110, -14);
            if (already) {
                label(strip, '在阵', 19, Palette.dim, 250, 0);
            } else if (injured) {
                label(strip, '重伤', 19, Palette.hpEnemy, 250, 0);
            } else if (!full) {
                const addBtn = button(strip, '上阵', 110, 44, 250, 0, () => {
                    this.addToSquad(squad, hero.uid);
                }, Palette.accent, 21);
                this.skinNode(addBtn, 'btn-primary');
            } else {
                const swapBtn = button(strip, '替换', 110, 44, 250, 0, () => {
                    this.requestSwap(squad, hero.uid);
                }, Palette.panelLight, 21);
                this.skinNode(swapBtn, 'btn-normal');
            }
            rowY -= 66;
        }
        if (full) {
            if (this.swapUid) {
                const from = state.heroes[this.swapUid];
                const fromName = from ? this.heroName(from.heroId) : '';
                label(parent, '待换下：' + fromName + ' · 再点候选里的「替换」确认换人', 19, Palette.gold, 0, rowY);
            } else {
                label(parent, '全队已满：先在上方职业分组里点一位要被换下的队员。', 19, Palette.dim, 0, rowY);
            }
            rowY -= 54;
        }
        return rowY;
    }

    // ---------------------------------------------------------------- 写入

    /** 队伍未满时直接补员：按职业的前后排偏好找空位。 */
    private addToSquad(squad: SquadPreset, heroUid: string): void {
        const hero = this.params.session.state.heroes[heroUid];
        if (!hero) return;
        const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
        const cls = this.params.config.classes.find((c) => c.id === row?.classId);
        const index = this.emptySlotFor(squad, cls?.defaultSlot ?? 'back');
        if (index < 0) {
            this.failToast({ ok: false, message: '没有空位' }, '上阵');
            return;
        }
        const r = this.params.session.replaceFormationSlot(squad.id, index, heroUid);
        this.failToast(r, '上阵');
        if (r.ok) {
            this.params.session.ackGuide('formation');
            this.pickedUid = heroUid;
        }
        this.render();
    }

    /** 满队时的跨职业换人：先确认「被换下 → 替补」，再写回原槽位。 */
    private requestSwap(squad: SquadPreset, candidateUid: string): void {
        const state = this.params.session.state;
        if (!this.swapUid) {
            this.failToast({ ok: false, message: '先在职业分组里点一位要被换下的队员' }, '替换');
            return;
        }
        const from = state.heroes[this.swapUid];
        const to = state.heroes[candidateUid];
        if (!from || !to) return;
        const fromRow = this.params.config.heroes.find((h) => h.id === from.heroId);
        const toRow = this.params.config.heroes.find((h) => h.id === to.heroId);
        const fromClass = fromRow?.classId ?? '';
        const toClass = toRow?.classId ?? '';
        const fromCount = this.membersOf(squad, fromClass).length;
        const toCount = this.membersOf(squad, toClass).length;
        const index = squad.slots.indexOf(this.swapUid);
        const onField = squad.slots.filter((uid) => !!uid).length;
        const max = this.params.config.balance.maxFormation;
        confirmOverlay(this.root, {
            title: '确认换人',
            message: this.heroName(from.heroId) + ' → ' + this.heroName(to.heroId),
            detail: [
                ...(fromClass === toClass
                    ? [classNameOf(fromClass) + '仍为 ' + fromCount + ' 人']
                    : [
                        classNameOf(fromClass) + '：' + fromCount + ' 人 → ' + (fromCount - 1) + ' 人',
                        classNameOf(toClass) + '：' + toCount + ' 人 → ' + (toCount + 1) + ' 人',
                    ]),
                '全队仍为 ' + onField + '/' + max,
            ],
            confirmText: '确认换人',
            cancelText: '取消',
            onConfirm: () => {
                const r = this.params.session.replaceFormationSlot(squad.id, index, candidateUid);
                this.failToast(r, '换人');
                if (r.ok) {
                    this.params.session.ackGuide('formation');
                    this.pickedUid = candidateUid;
                }
                this.swapUid = '';
                this.render();
            },
            onCancel: () => {
                this.swapUid = '';
                this.render();
            },
        });
    }

    /** 按职业的前后排偏好找空槽位；没有偏好空位时退回任意空位。 */
    private emptySlotFor(squad: SquadPreset, prefer: 'front' | 'back'): number {
        const size = squad.slots.length;
        const frontCount = Math.min(3, Math.ceil(size / 2));
        const preferred: number[] = [];
        if (prefer === 'front') {
            for (let i = 0; i < frontCount; i += 1) preferred.push(i);
        } else {
            for (let i = frontCount; i < size; i += 1) preferred.push(i);
        }
        for (const i of preferred) if (!squad.slots[i]) return i;
        for (let i = 0; i < size; i += 1) if (!squad.slots[i]) return i;
        return -1;
    }

    // ---------------------------------------------------------------- 方案操作

    private renderActions(parent: Node, squad: SquadPreset, y: number): void {
        const state = this.params.session.state;
        const isActive = squad.id === state.activeSquadId;
        const preview = this.params.session.getSquadPreview(squad.id);
        if (preview && !isActive) {
            const diff: string[] = [];
            if (preview.slotDifferences.length > 0) diff.push(preview.slotDifferences.length + ' 个站位不同');
            if (preview.autoDifferences.length > 0) diff.push(preview.autoDifferences.length + ' 名武将自动模式不同');
            if (preview.tacticsCount > 0) diff.push(preview.tacticsCount + ' 条战术');
            const equipment = Object.keys(preview.expectedEquipment).length;
            if (equipment > 0) diff.push(equipment + ' 名武将期望装备');
            const diffText = diff.length > 0 ? '与出征队差异：' + diff.join(' · ') : '与出征队配置一致';
            label(parent, diffText, 20, Palette.dim, 0, y);
        }
        const applyBtn = button(parent, isActive ? '当前出征编队' : '设为出征编队', 640, 56, 0, y - 56, () => {
            if (isActive) return;
            const r = this.params.session.applySquad(squad.id);
            this.failToast(r, '切换编队');
            if (r.ok && squad.id !== state.squads[0].id) {
                this.params.session.ackGuide('secondSquad');
            }
            this.render();
        }, isActive ? Palette.panelLight : Palette.accent, 24);
        this.skinNode(applyBtn, isActive ? 'btn-normal' : 'btn-primary');

        const renameBtn = button(parent, '重命名', 210, 48, -225, y - 124, () => {
            this.renaming = true;
            this.renameText = squad.name;
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(renameBtn, 'btn-normal');

        const tacticsBtn = button(parent, '编辑战术', 210, 48, 0, y - 124, () => {
            const r = this.params.session.applySquad(squad.id);
            this.failToast(r, '切换编队');
            if (r.ok) this.params.nav.openTactics();
        }, Palette.panelLight, 21);
        this.skinNode(tacticsBtn, 'btn-normal');

        const autoBtn = button(parent, '按战力排布', 210, 48, 225, y - 124, () => {
            const ranked = Object.values(this.params.session.state.heroes)
                .filter((h) => (h.injured ?? 0) === 0)
                .sort((a, b) => heroPower(this.params.config, b) - heroPower(this.params.config, a));
            let slot = 0;
            for (const hero of ranked) {
                if (slot >= squad.slots.length) break;
                const r = this.params.session.replaceFormationSlot(squad.id, slot, hero.uid);
                if (!r.ok) continue;
                slot += 1;
            }
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(autoBtn, 'btn-normal');

        const autoModeBtn = button(parent, '默认自动/手动', 320, 48, 0, y - 186, () => {
            this.autoEditing = !this.autoEditing;
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(autoModeBtn, 'btn-normal');

        if (this.autoEditing) {
            let ax = -260;
            for (const uid of squad.slots.filter((u): u is string => !!u)) {
                const hero = state.heroes[uid];
                if (!hero) continue;
                const auto = squad.autoMode[uid] !== false;
                const btn = button(parent, this.heroName(hero.heroId) + '：' + (auto ? '自动' : '手动'),
                    160, 46, ax, y - 246, () => {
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
                name: 'squad-rename', y: y - 302,
                placeholder: '输入编队名称（最多 12 字）',
                value: this.renameText, maxLength: 12,
                onChange: (value) => { this.renameText = value; },
            });
            const confirm = button(parent, '保存名称', 180, 48, -100, y - 362, () => {
                const value = field.value().trim();
                const r = value ? this.params.session.renameSquad(squad.id, value)
                    : { ok: false as const, message: '名称不能为空' };
                this.failToast(r, '重命名');
                if (r.ok) {
                    this.renaming = false;
                    this.render();
                }
            }, Palette.accent, 22);
            this.skinNode(confirm, 'btn-primary');
            const cancel = button(parent, '取消', 180, 48, 100, y - 362, () => {
                this.renaming = false;
                this.render();
            }, Palette.panelLight, 22);
            this.skinNode(cancel, 'btn-normal');
        }

        label(parent, '点职业分组看队员；点「上阵」补员；满队时先点被换下的队员再点「替换」。',
            19, Palette.dim, 0, y - 332);
    }

    // ---------------------------------------------------------------- 辅助

    /** 武将中文名。 */
    private heroName(heroId: string): string {
        return this.params.config.heroes.find((h) => h.id === heroId)?.name ?? heroId;
    }

    /** 把武将头像贴到格子里；素材缺失时保留占位色块。 */
    private mountAvatar(node: Node, heroId: string, size: number): void {
        const row = this.params.config.heroes.find((h) => h.id === heroId);
        if (!row) return;
        const seal = label(node, row.name.slice(0, 1), 24, Palette.goldDim);
        void this.assets.roleIconFrame(row.artId, heroId).then((frame) => {
            if (!frame || !node.isValid) return;
            seal.node.active = false;
            attachSprite(node, frame, size, size, 'avatar-icon');
        });
    }
}
