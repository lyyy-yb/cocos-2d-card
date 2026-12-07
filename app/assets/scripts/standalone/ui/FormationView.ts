import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, labelLeft, outline, Palette, rect, roundRect, Radius } from '../../ui/Ui';
import { classNameOf, confirmOverlay, heroPower, textField } from './components';
import { GUIDE_BANNER_HEIGHT } from './guide';
import { AssetRepo, attachSprite } from '../../core/AssetRepo';
import type { HeroState, SquadPreset } from '../domain';

/**
 * 编队页（按真原稿重做）：前排 3 + 后排 3 的六张大人物卡。
 *
 * <p>上一版按六个初始职业分组，玩家要数格子猜站位；真原稿把「前排/后排」
 * 直接画成两排大卡：头像、姓名、兵种一眼可读，选中卡金框，伤兵卡红标加血条，
 * 空位是虚线加号。筛选也收成「全部/前排/后排」三页签，底部只留一个确认编队。
 *
 * <p>换人链路保持不变：满队时先点要被换下的队员（写入 swapUid），再从候选里挑
 * 替补点「替换」，确认框显示「关羽 → 张飞」与两侧职业人数，确认后写回原槽位。
 * 候选改为两列紧凑网格，按可用空间动态显示行数，避免长列表把底部按钮顶出安全区。
 */
export class FormationView extends SgPage {
    /** 当前查看的方案（未应用时可切到别套查看，不改 activeSquadId）。 */
    private squadId = '';
    /** 当前选中的队员 uid。 */
    private pickedUid = '';
    /** 候选筛选：'all' / 'front' / 'back'。 */
    private filterSlot: 'all' | 'front' | 'back' = 'all';
    /** 满队换人时，被换下的队员 uid。 */
    private swapUid = '';
    /** 重命名编辑态。 */
    private renaming = false;
    private renameText = '';

    private readonly assets = new AssetRepo();

    protected renderContent(): void {
        const content = this.beginRender('编队', 'bg-formation-tent');
        const state = this.params.session.state;
        if (!state.squads.some((s) => s.id === this.squadId)) this.squadId = state.activeSquadId;
        const squad = state.squads.find((s) => s.id === this.squadId)!;

        // 重命名是独占编辑态：只画方案名输入，避免输入面板与底部按钮叠在一起被体检判误触。
        if (this.renaming) {
            this.renderRename(content, squad);
            return;
        }

        let y = PAGE_TOP - 40;
        this.renderTabs(content, y);
        y -= 64;
        this.renderSummary(content, squad, y);
        // 卡区起点要给战力行留出完整行高：卡顶部 = 起点 + 78，须低于概览行底部。
        y -= 104;
        this.renderSlotGrid(content, squad, y);
        y -= 344;
        y = this.renderSelected(content, squad, y);
        y = this.renderFilterRow(content, y);

        // 底部锚点：确认按钮在引导条上方；候选夹在筛选行与管理行之间，行数自适应。
        const applyY = this.bottomAnchorY();
        const manageY = applyY + 72;
        // 候选在管理行上方：管理行高 48（上沿 manageY+24），候选卡高 60（半高 30），
        // 再留 12 呼吸 → 候选行中心最低只能到 manageY+66。方向写反会把候选压到按钮下。
        this.renderCandidates(content, squad, y, manageY + 66);
        this.renderManagement(content, squad, manageY);
        this.renderActions(content, squad, applyY);
    }

    /** 底部「确认编队」按钮中心在内容帧里的 y（有引导时抬到引导条上方）。 */
    private bottomAnchorY(): number {
        // 内容帧半高 567，按钮高 56：无引导时下沿留在帧底上方 46。
        let bottomEdge = -567 + 46;
        const layout = this.pageLayout;
        const hasGuide = !!this.params.session.getGuideStep(this.routeName);
        if (layout && hasGuide) {
            // 与酒馆页同款公式：引导条上沿（root）换算到内容帧坐标。
            const guideTopRoot = layout.regionTop - layout.regionHeight + GUIDE_BANNER_HEIGHT;
            const guideTop = guideTopRoot - this.contentOriginY;
            bottomEdge = Math.max(bottomEdge, guideTop + 34);
        }
        return bottomEdge + 28;
    }

    // ---------------------------------------------------------------- 方案页签

    private renderTabs(parent: Node, y: number): void {
        const state = this.params.session.state;
        // 三张方案页签居中排：三张 208 宽加间距共 660，两端都留在屏内。
        let x = -220;
        for (const squad of state.squads) {
            const isActive = squad.id === state.activeSquadId;
            const isViewing = squad.id === this.squadId;
            const text = squad.name + (isActive ? '（出征）' : '');
            const btn = button(parent, text, 208, 52, x, y, () => {
                this.squadId = squad.id;
                this.pickedUid = '';
                this.swapUid = '';
                this.filterSlot = 'all';
                this.render();
            }, isViewing ? Palette.accent : Palette.panelLight, 20);
            this.skinNode(btn, isViewing ? 'btn-primary' : 'btn-normal');
            x += 220;
        }
    }

    // ---------------------------------------------------------------- 队伍概览

    /** 一行式：战力 · 上阵人数 · 上阵伤兵（真原稿的写法），左右各一条短线。 */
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
        rect(parent, 120, 2, Palette.goldDim, -286, y);
        rect(parent, 120, 2, Palette.goldDim, 286, y);
        label(parent, `战力 ${power} · 上阵 ${members.length}/${max} · 伤兵 ${wounded}`,
            24, Palette.gold, 0, y);
    }

    // ---------------------------------------------------------------- 前后排大卡

    /**
     * 前排 3 + 后排 3 的人物卡（真原稿主体）：左侧竖标签，每卡头像 + 姓名 + 兵种，
     * 选中金框、伤兵红标与血条、空位加号。
     */
    private renderSlotGrid(parent: Node, squad: SquadPreset, topY: number): void {
        const frontCount = Math.min(3, Math.ceil(squad.slots.length / 2));
        const cardW = 202;
        const cardH = 156;
        const rowStep = 172;
        const rowX = [-215, 0, 215];
        const rows: Array<{ title: string; from: number; to: number; y: number }> = [
            { title: '前排', from: 0, to: frontCount, y: topY },
            { title: '后排', from: frontCount, to: squad.slots.length, y: topY - rowStep },
        ];
        for (const row of rows) {
            label(parent, row.title, 20, Palette.gold, -338, row.y + 40);
            for (let col = 0; col < 3; col += 1) {
                const index = row.from + col;
                if (index >= row.to) break;
                this.renderSlotCard(parent, squad, index, rowX[col], row.y, cardW, cardH);
            }
        }
    }

    /** 单张站位卡：空位画虚线加号，有队员画头像/姓名/兵种/伤标。 */
    private renderSlotCard(parent: Node, squad: SquadPreset, index: number, x: number, y: number, w: number, h: number): void {
        const state = this.params.session.state;
        const uid = squad.slots[index] ?? null;
        const hero = uid ? state.heroes[uid] : null;
        const picked = !!uid && this.pickedUid === uid;
        const full = squad.slots.filter((s) => !!s).length >= this.params.config.balance.maxFormation;

        const card = roundRect(parent, w, h, Radius.card, Palette.silk, x, y, 'slot-card:' + index);
        this.skinNode(card, 'panel-main');
        if (picked) outline(parent, w + 6, h + 6, Palette.gold, 4, x, y, 'slot-picked');

        if (!uid || !hero) {
            outline(parent, w - 16, h - 16, Palette.goldDim, 2, x, y, 'slot-empty');
            label(card, '＋', 52, Palette.goldDim, 0, 18);
            label(card, '空位', 20, Palette.dim, 0, -46);
            card.on(Node.EventType.TOUCH_END, () => {
                this.filterSlot = index < 3 ? 'front' : 'back';
                this.pickedUid = '';
                this.swapUid = '';
                this.render();
            });
            return;
        }

        // 走到这里 uid / hero 已非空，member 供满队换人事件使用。
        const member = { uid, hero };
        const avatar = roundRect(card, 104, 104, Radius.avatar, Palette.silkLight, 0, 14, 'avatar');
        this.mountAvatar(avatar, hero.heroId, 104);
        label(card, this.heroName(hero.heroId), 22, Palette.text, 0, -42);
        const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
        label(card, classNameOf(row?.classId ?? ''), 18, Palette.goldDim, 0, -64);

        const injured = hero.injured ?? 0;
        if (injured > 0) {
            const badge = roundRect(card, 36, 30, Radius.chip, Palette.hpEnemy, w / 2 - 26, h / 2 - 22, 'wound-badge');
            label(badge, '伤', 19, Palette.text, 0, 0);
            rect(card, 96, 8, Palette.panel, 0, -30, 'wound-bar');
            rect(card, Math.max(16, 96 - Math.min(80, injured * 16)), 8, Palette.hpEnemy,
                -48 + Math.max(16, 96 - Math.min(80, injured * 16)) / 2, -30, 'wound-fill');
        }

        card.on(Node.EventType.TOUCH_END, () => {
            if (picked) {
                this.pickedUid = '';
                this.swapUid = '';
            } else {
                this.pickedUid = uid;
                // 满队时选中的就是要被换下的那位：满队换人、未满补员。
                this.swapUid = full ? member.uid : '';
            }
            this.render();
        });
    }

    // ---------------------------------------------------------------- 当前选中

    /** 选中行：说明 + 详情/自动手动/下阵/取消（功能入口收在选中态，不占底部）。 */
    private renderSelected(parent: Node, squad: SquadPreset, y: number): number {
        const picked = this.pickedUid ? squad.slots.includes(this.pickedUid) : false;
        if (!picked || !this.pickedUid) {
            label(parent, '点卡片选队员；满队先点要换下的人再点「替换」；候选多时用前排/后排筛选。',
                19, Palette.dim, 0, y);
            return y - 48;
        }
        const hero = this.params.session.state.heroes[this.pickedUid];
        if (!hero) return y - 48;
        const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
        const power = heroPower(this.params.config, hero);
        const isSwap = this.swapUid === this.pickedUid;
        const prefix = isSwap ? '待换下：' : '当前选中：';
        label(parent, prefix + this.heroName(hero.heroId) + ' · '
            + classNameOf(row?.classId ?? '') + ' · 战力 ' + power,
        21, isSwap ? Palette.gold : Palette.text, 0, y);

        const by = y - 46;
        const detail = button(parent, '详情', 124, 46, -228, by, () => {
            this.params.nav.openHeroDetail({ heroUid: this.pickedUid });
        }, Palette.panelLight, 20);
        this.skinNode(detail, 'btn-normal');
        const auto = squad.autoMode[hero.uid] !== false;
        const autoBtn = button(parent, auto ? '自动' : '手动', 124, 46, -76, by, () => {
            const r = this.params.session.setHeroAutoMode(hero.uid, !auto);
            this.failToast(r, '设置自动模式');
            if (r.ok) this.render();
        }, auto ? Palette.heal : Palette.panelLight, 20);
        this.skinNode(autoBtn, auto ? 'btn-primary' : 'btn-normal');
        const off = button(parent, '下阵', 124, 46, 76, by, () => {
            const index = squad.slots.indexOf(this.pickedUid);
            if (index < 0) return;
            const r = this.params.session.replaceFormationSlot(squad.id, index, null);
            this.failToast(r, '下阵');
            if (r.ok) {
                this.params.session.ackGuide('formation');
                this.pickedUid = '';
                this.swapUid = '';
            }
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(off, 'btn-normal');
        const cancel = button(parent, '取消', 124, 46, 228, by, () => {
            this.pickedUid = '';
            this.swapUid = '';
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(cancel, 'btn-normal');
        // 操作行高 46（下沿 by-23），筛选页签高 44（上沿 = 返回值 + 22）；
        // 返回 by-58 让两者留出 13 单位，不再贴边。
        return by - 58;
    }

    // ---------------------------------------------------------------- 候选筛选

    /** 三页签：全部 / 前排 / 后排（按职业默认站位筛候选）。 */
    private renderFilterRow(parent: Node, y: number): number {
        const tabs: Array<[string, string]> = [['all', '全部'], ['front', '前排'], ['back', '后排']];
        const tabW = 180;
        const gap = 12;
        const total = tabs.length * tabW + (tabs.length - 1) * gap;
        let x = -total / 2 + tabW / 2;
        for (const [id, text] of tabs) {
            const active = this.filterSlot === id;
            const btn = button(parent, text, tabW, 44, x, y, () => {
                this.filterSlot = id as 'all' | 'front' | 'back';
                this.render();
            }, active ? Palette.accent : Palette.panelLight, 20);
            this.skinNode(btn, active ? 'btn-primary' : 'btn-normal');
            x += tabW + gap;
        }
        // 页签高 44（下沿 y-22），候选卡高 60（上沿 = 返回值 + 30）：
        // 返回 y-60 让两者留出 8 单位呼吸，不再贴边。
        return y - 60;
    }

    // ---------------------------------------------------------------- 候选列表

    /**
     * 两列候选网格：头像 + 姓名·兵种 + 战力 + 状态按钮；按可用空间裁行数，
     * 多出来的在末行提示用筛选查看。满队时「替换」沿用换人链路。
     */
    private renderCandidates(parent: Node, squad: SquadPreset, topY: number, bottomLimit: number): void {
        const state = this.params.session.state;
        const max = this.params.config.balance.maxFormation;
        const onField = squad.slots.filter((uid): uid is string => !!uid);
        const full = onField.length >= max;
        const candidates = Object.values(state.heroes)
            .filter((hero) => {
                if (this.filterSlot === 'all') return true;
                const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
                return this.params.config.classes.find((c) => c.id === row?.classId)?.defaultSlot === this.filterSlot;
            })
            .sort((a, b) => heroPower(this.params.config, b) - heroPower(this.params.config, a));

        if (candidates.length === 0) {
            label(parent, '没有符合筛选的候选武将。', 20, Palette.dim, 0, topY);
            return;
        }
        const rowStep = 66;
        const maxRows = Math.max(1, Math.floor((topY - bottomLimit) / rowStep) + 1);
        const shown = candidates.slice(0, maxRows * 2);
        const colX = [-172, 172];
        shown.forEach((hero, i) => {
            const col = i % 2;
            const row = Math.floor(i / 2);
            const cx = colX[col];
            const cy = topY - row * rowStep;
            this.renderCandidateCard(parent, squad, hero, cx, cy, full, onField);
        });
        // 候选按空间裁剪；「更多候选」的用法已写在候选区上方的常驻说明行里，
        // 这里不再画动态提示，避免不同屏高下提示行与管理行抢位置。
    }

    /** 单张候选卡。 */
    private renderCandidateCard(parent: Node, squad: SquadPreset, hero: HeroState,
        cx: number, cy: number, full: boolean, onField: string[]): void {
        const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
        const already = onField.includes(hero.uid);
        const injured = (hero.injured ?? 0) > 0;
        const strip = roundRect(parent, 330, 60, Radius.chip, Palette.panel, cx, cy, 'candidate');
        this.skinNode(strip, 'panel-main');
        const avatar = roundRect(strip, 44, 44, Radius.avatar, Palette.silkLight, -132, 0, 'avatar');
        this.mountAvatar(avatar, hero.heroId, 44);
        labelLeft(strip, this.heroName(hero.heroId) + ' · ' + classNameOf(row?.classId ?? ''),
            146, 18, Palette.text, -96, 14);
        labelLeft(strip, '战力 ' + heroPower(this.params.config, hero),
            146, 17, Palette.gold, -96, -14);
        if (already) {
            label(strip, '在阵', 19, Palette.dim, 112, 0);
        } else if (injured) {
            label(strip, '重伤', 19, Palette.hpEnemy, 112, 0);
        } else if (!full) {
            const addBtn = button(strip, '上阵', 104, 44, 112, 0, () => {
                this.addToSquad(squad, hero.uid);
            }, Palette.accent, 20);
            this.skinNode(addBtn, 'btn-primary');
        } else {
            const swapBtn = button(strip, '替换', 104, 44, 112, 0, () => {
                this.requestSwap(squad, hero.uid);
            }, Palette.panelLight, 20);
            this.skinNode(swapBtn, 'btn-normal');
        }
    }

    // ---------------------------------------------------------------- 管理与确认

    /** 方案级操作收在候选下方一行，不占底部视觉焦点。 */
    private renderManagement(parent: Node, squad: SquadPreset, y: number): void {
        const renameBtn = button(parent, '重命名', 200, 48, -215, y, () => {
            this.renaming = true;
            this.renameText = squad.name;
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(renameBtn, 'btn-normal');
        const tacticsBtn = button(parent, '编辑战术', 200, 48, 0, y, () => {
            const r = this.params.session.applySquad(squad.id);
            this.failToast(r, '切换编队');
            if (r.ok) this.params.nav.openTactics();
        }, Palette.panelLight, 21);
        this.skinNode(tacticsBtn, 'btn-normal');
        const rankBtn = button(parent, '按战力排布', 200, 48, 215, y, () => {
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
        this.skinNode(rankBtn, 'btn-normal');
    }

    /** 底部唯一主按钮：设为出征编队 / 当前出征编队。 */
    private renderActions(parent: Node, squad: SquadPreset, y: number): void {
        const state = this.params.session.state;
        const isActive = squad.id === state.activeSquadId;
        const applyBtn = button(parent, isActive ? '当前出征编队' : '确认编队', 640, 56, 0, y, () => {
            if (isActive) return;
            const r = this.params.session.applySquad(squad.id);
            this.failToast(r, '切换编队');
            if (r.ok && squad.id !== state.squads[0].id) {
                this.params.session.ackGuide('secondSquad');
            }
            this.render();
        }, isActive ? Palette.panelLight : Palette.accent, 24);
        this.skinNode(applyBtn, isActive ? 'btn-normal' : 'btn-primary');
    }

    /** 重命名独占编辑态：输入框 + 保存/取消，避免与其它可点区叠在一起。 */
    private renderRename(parent: Node, squad: SquadPreset): void {
        label(parent, '重命名编队', 24, Palette.gold, 0, 120);
        const field = textField(parent, {
            name: 'squad-rename', y: 40,
            placeholder: '输入编队名称（最多 12 字）',
            value: this.renameText, maxLength: 12,
            onChange: (value) => { this.renameText = value; },
        });
        const confirm = button(parent, '保存名称', 220, 48, -115, -50, () => {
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
        const cancel = button(parent, '取消', 220, 48, 115, -50, () => {
            this.renaming = false;
            this.render();
        }, Palette.panelLight, 22);
        this.skinNode(cancel, 'btn-normal');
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
            this.failToast({ ok: false, message: '先在上方卡片点一位要被换下的队员' }, '替换');
            return;
        }
        const from = state.heroes[this.swapUid];
        const to = state.heroes[candidateUid];
        if (!from || !to) return;
        const fromRow = this.params.config.heroes.find((h) => h.id === from.heroId);
        const toRow = this.params.config.heroes.find((h) => h.id === to.heroId);
        const fromClass = fromRow?.classId ?? '';
        const toClass = toRow?.classId ?? '';
        const fromCount = squad.slots.filter((uid) => {
            const h = uid ? state.heroes[uid] : null;
            return h && this.params.config.heroes.find((x) => x.id === h.heroId)?.classId === fromClass;
        }).length;
        const toCount = squad.slots.filter((uid) => {
            const h = uid ? state.heroes[uid] : null;
            return h && this.params.config.heroes.find((x) => x.id === h.heroId)?.classId === toClass;
        }).length;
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
