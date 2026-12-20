import { uiManager } from '../../ui/framework/UIManager';
import { heroTroop, squadStyle, styles, troopName } from '../domain/fieldTactics';
import { openArrayTrial, openPositionTrial } from './lineupTrial';
import { showQuickEquip } from './quickEquip';
import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { ThemeColors } from '../../ui/framework/Theme';
import { AptitudeColor, bottomScrimBand, cardFrame, label, labelLeft, Radius, rect, roundRect } from '../../ui/Ui';
import { classNameOf, confirmOverlay, heroPower, quickJumpBar, textField } from './components';
import { assetRepo } from '../../core/AssetRepo';
import type { HeroState, SquadPreset } from '../domain';
import { Ink, inkButton, inkFigure, inkPanel, inkTab } from './inkstyle';

/**
 * 编队页（按真原稿重做）：前排 3 + 后排 3 的六张大人物卡。
 *
 * <p>上一版按六个初始职业分组，玩家要数格子猜站位；真原稿把「前排/后排」
 * 直接画成两排大卡：头像、姓名、兵种一眼可读，选中卡金框，伤兵卡红标加血条，
 * 空位是虚线加号。筛选也收成「全部/前排/后排」三页签，底部只留一个确认编队。
 *
 * <p>换人链路保持不变：满队时先点要被换下的队员（写入 swapUid），再从候选里挑
 * 替补点「替换」，确认框显示「关羽 → 张飞」与两侧职业人数，确认后写回原槽位。
 * 候选改为两列紧凑网格，每页八人，短屏沿用页面滚动。
 */
export class FormationView extends SgPage {
    /** 当前查看的方案（未应用时可切到别套查看，不改 activeSquadId）。 */
    private squadId = '';
    /** 当前选中的队员 uid。 */
    private pickedUid = '';
    private candidatePage = 0;
    /** 候选筛选：'all' / 'front' / 'back'。 */
    private filterSlot: 'all' | 'front' | 'back' = 'all';
    /** 满队换人时，被换下的队员 uid。 */
    private swapUid = '';
    /** 重命名编辑态。 */
    private renaming = false;
    private renameText = '';


    protected renderContent(): void {
        const content = this.beginInkRender('编队', 'bg-formation-yard');
        const state = this.params.session.state;
        if (!state.squads.some((s) => s.id === this.squadId)) this.squadId = state.activeSquadId;
        const squad = state.squads.find((s) => s.id === this.squadId)!;

        // 重命名是独占编辑态：只画方案名输入，避免输入面板与底部按钮叠在一起被体检判误触。
        if (this.renaming) {
            this.renderRename(content, squad);
            return;
        }

        const { nav } = this.params;
        quickJumpBar(content, [
            { label: '名册', onTap: () => nav.openHeroRoster() },
            { label: '编队', active: true, onTap: () => undefined },
            { label: '酒馆', onTap: () => nav.openTavern() },
            { label: '医帐', onTap: () => nav.openRecover() },
        ], { y: PAGE_TOP + 42 });

        const utilY = PAGE_TOP - 16;
        if (squad.id === state.activeSquadId) {
            inkButton(content, '一键装备', 222, 48, -234, utilY,
                () => showQuickEquip(this.root, this.params.session, () => this.render()), 'primary', 21);
            inkButton(content, '换位试阵', 222, 48, 0, utilY, () => {
                openPositionTrial(this.root, this.params.session, () => {
                    this.pickedUid = this.swapUid = '';
                    this.render();
                });
            }, 'normal', 21);
        } else {
            label(content, '备用编队 · 可一键布阵后确认启用', 21, Ink.gold, -118, utilY);
        }
        inkButton(content, '一键布阵', 222, 48, 234, utilY, () => {
            const result = this.params.session.autoDeploy(squad.id);
            if (!result.ok) return uiManager.toast(result.message);
            this.swapUid = this.pickedUid = '';
            this.render();
            uiManager.toast('已布' + styles[result.value.arrayStyle ?? 'plain'].name + ' · 上阵武将不变');
        }, 'primary', 21);

        let y = PAGE_TOP - 76;
        this.renderTabs(content, y);
        y -= 60;
        this.renderSummary(content, squad, y);
        // 概览条底部距前排标签留足 16px 净空，再接前排 / 后排各三张大卡。
        y -= 148;
        this.renderSlotGrid(content, squad, y);
        y -= 328;
        y = this.renderSelected(content, squad, y);
        // 让页内滚动容器量取真实高度，短屏和引导条都不能裁掉候选。
        y -= this.inlineGuide(content, y + 24);
        const manageY = this.renderCandidates(content, squad, y);
        this.renderManagement(content, squad, manageY);
        this.renderActions(content, squad, manageY - 72);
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
            inkTab(parent, text, isViewing, 208, 52, x, y, () => {
                this.scrollToTop();
                this.squadId = squad.id;
                this.pickedUid = '';
                this.swapUid = '';
                this.filterSlot = 'all';
                this.candidatePage = 0;
                this.render();
            }, 20);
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
            power += heroPower(this.params.config, hero, this.params.session.state);
            if ((hero.injured ?? 0) > 0) wounded += 1;
        }
        const max = this.params.config.balance.maxFormation;
        const bar = roundRect(parent, 448, 52, Radius.chip, Ink.panel, -118, y, 'squad-summary-bar');
        label(bar, `战力 ${power}  ·  上阵 ${members.length}/${max}  ·  伤兵 ${wounded}`, 22, Ink.gold, 0, 0);
        inkButton(parent, styles[squadStyle(state, squad.id)].name + ' · 阵法协同', 218, 52, 232, y,
            () => openArrayTrial(this.root, this.params.session, squad.id, () => this.render()), 'normal', 22);
    }

    // ---------------------------------------------------------------- 前后排大卡

    /**
     * 前排 3 + 后排 3 的人物卡：排次标签放在每排左上角，释放左右边距并放大立绘展示区。
     */
    private renderSlotGrid(parent: Node, squad: SquadPreset, topY: number): void {
        const frontCount = Math.min(3, Math.ceil(squad.slots.length / 2));
        const cardW = 218;
        const cardH = 172;
        const rowStep = 218;
        const rowX = [-228, 0, 228];
        const rows: Array<{ title: string; sub: string; from: number; to: number; y: number }> = [
            { title: '前排', sub: '承伤 · 贴身接战', from: 0, to: frontCount, y: topY },
            { title: '后排', sub: '输出 · 辅助治疗', from: frontCount, to: squad.slots.length, y: topY - rowStep },
        ];
        for (const row of rows) {
            const tagY = row.y + cardH / 2 + 16;
            const pill = roundRect(parent, 72, 26, Radius.chip, Ink.panel, -300, tagY, `row-tag:${row.title}`);
            label(pill, row.title, 18, Ink.gold, 0, 0);
            labelLeft(parent, row.sub, 260, 17, Ink.dim, -254, tagY);
            for (let col = 0; col < 3; col += 1) {
                const index = row.from + col;
                if (index >= row.to) break;
                this.renderSlotCard(parent, squad, index, rowX[col], row.y, cardW, cardH);
            }
        }
    }

    /** 单张站位卡：空位用内凹色块，有队员画资质色顶条、圆角肖像块、姓名与职业。 */
    private renderSlotCard(parent: Node, squad: SquadPreset, index: number, x: number, y: number, w: number, h: number): void {
        const state = this.params.session.state;
        const uid = squad.slots[index] ?? null;
        const hero = uid ? state.heroes[uid] : null;
        const picked = !!uid && this.pickedUid === uid;
        const full = squad.slots.filter((s) => !!s).length >= this.params.config.balance.maxFormation;

        if (!uid || !hero) {
            const emptyCard = cardFrame(parent, w, h, x, y, {
                fill: ThemeColors.insetBg,
                radius: Radius.card,
                name: 'slot-card:' + index,
            });
            label(emptyCard, '＋', 52, Ink.goldDim, 0, 18);
            label(emptyCard, '空位 · 点此筛选', 18, Ink.dim, 0, -40);
            emptyCard.on(Node.EventType.TOUCH_END, () => {
                this.candidatePage = 0;
                this.filterSlot = index < 3 ? 'front' : 'back';
                this.pickedUid = '';
                this.swapUid = '';
                this.render();
            });
            return;
        }

        // 走到这里 uid / hero 已非空，member 供满队换人事件使用。
        const member = { uid, hero };
        const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
        const aptColor = AptitudeColor[(row?.aptitudeTier ?? 1) - 1] ?? Ink.goldDim;
        const card = cardFrame(parent, w, h, x, y, {
            accent: picked ? Ink.gold : aptColor,
            topRibbon: true,
            radius: Radius.card,
            name: 'slot-card:' + index,
        });
        const frame = roundRect(card, 102, 102, Radius.avatar, Ink.deep, -46, 18, 'slot-art-frame');
        this.mountAvatar(frame, hero.heroId, 96, 96);
        bottomScrimBand(card, 102, 30, -46, -18, Radius.chip, 'slot-name-scrim');
        label(card, this.heroName(hero.heroId), 20, ThemeColors.white, -46, -18);
        label(card, 'Lv.' + hero.level, 19, Ink.gold, 56, 44);
        label(card, classNameOf(row?.jobId ?? ''), 18, Ink.dim, 56, 12);
        if (row) label(card, troopName[heroTroop(row)] + '军', 18, Ink.jade, 56, -18);
        label(card, '战' + heroPower(this.params.config, hero, state), 19, Ink.gold, 0, -60);

        const injured = hero.injured ?? 0;
        if (injured > 0) {
            const badge = roundRect(card, 36, 30, 6, Ink.vermilion, w / 2 - 26, h / 2 - 22, 'wound-badge');
            label(badge, '伤', 19, ThemeColors.white, 0, 0);
            rect(card, 96, 8, Ink.deep, -43, -34, 'wound-bar');
            rect(card, Math.max(16, 96 - Math.min(80, injured * 16)), 8, Ink.loss,
                -91 + Math.max(16, 96 - Math.min(80, injured * 16)) / 2, -34, 'wound-fill');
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
            label(parent, '点队员查看操作，点空位筛选替补。数字为个人战力。',
                19, Ink.dim, 0, y);
            return y - 60;
        }
        const hero = this.params.session.state.heroes[this.pickedUid];
        if (!hero) return y - 60;
        const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
        const power = heroPower(this.params.config, hero, this.params.session.state);
        const isSwap = this.swapUid === this.pickedUid;
        const prefix = isSwap ? '待换下：' : '当前选中：';
        label(parent, prefix + this.heroName(hero.heroId) + ' · '
            + classNameOf(row?.jobId ?? '') + ' · 战力 ' + power,
        21, isSwap ? Ink.gold : Ink.paper, 0, y);

        const by = y - 46;
        inkButton(parent, '详情', 124, 46, -228, by, () => {
            this.params.nav.openHeroDetail({ heroUid: this.pickedUid });
        });
        const auto = squad.autoMode[hero.uid] !== false;
        inkButton(parent, auto ? '自动' : '手动', 124, 46, -76, by, () => {
            const r = this.params.session.setHeroAutoMode(hero.uid, !auto, squad.id);
            this.failToast(r, '设置自动模式');
            if (r.ok) this.render();
        });
        inkButton(parent, '下阵', 124, 46, 76, by, () => {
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
        });
        inkButton(parent, '取消', 124, 46, 228, by, () => {
            this.pickedUid = '';
            this.swapUid = '';
            this.render();
        });
        // 操作行高 46（下沿 by-23），筛选页签高 44（上沿 = 返回值 + 22）；
        // 返回 by-58 让两者留出 13 单位，不再贴边。
        return by - 58;
    }

    // ---------------------------------------------------------------- 候选筛选

    private renderCandidates(parent: Node, squad: SquadPreset, y: number): number {
        const { session, config } = this.params;
        const onField = new Set(squad.slots.filter((uid): uid is string => !!uid));
        const full = onField.size >= config.balance.maxFormation;
        const candidates = Object.values(session.state.heroes)
            .filter(hero => {
                if (onField.has(hero.uid)) return false;
                if (this.filterSlot === 'all') return true;
                const row = config.heroes.find(h => h.id === hero.heroId);
                return config.classes.find(c => c.id === row?.classId)?.defaultSlot === this.filterSlot;
            })
            .map(hero => ({ hero, power: heroPower(config, hero, this.params.session.state) }))
            .sort((a, b) => Number(!!a.hero.injured) - Number(!!b.hero.injured) || b.power - a.power);
        const size = 8;
        const pages = Math.max(1, Math.ceil(candidates.length / size));
        this.candidatePage = Math.min(this.candidatePage, pages - 1);
        const tabs = [['all', '全部'], ['front', '前排'], ['back', '后排']] as const;
        tabs.forEach(([key, title], i) => {
            inkTab(parent, title, this.filterSlot === key, 104, 46, -288 + i * 114, y, () => {
                this.filterSlot = key;
                this.candidatePage = 0;
                this.render();
            }, 20);
        });
        if (pages > 1) {
            for (const delta of [-1, 1]) {
                inkButton(parent, delta < 0 ? '上一页' : '下一页', 104, 46, 176 + delta * 114, y, () => {
                    this.candidatePage = (this.candidatePage + delta + pages) % pages;
                    this.render();
                }, 'normal', 19);
            }
            label(parent, (this.candidatePage + 1) + ' / ' + pages, 20, Ink.paper, 176, y);
        } else {
            label(parent, '可选 ' + candidates.length + ' 人', 20, Ink.dim, 224, y);
        }
        const start = this.candidatePage * size;
        const top = y - 64;
        if (!candidates.length) {
            label(parent, this.filterSlot === 'all' ? '暂无候选，可去酒馆招募武将' : '该排暂无候选，试试「全部」',
                20, Ink.dim, 0, top);
        }
        candidates.slice(start, start + size).forEach(({ hero }, i) => {
            this.renderCandidateCard(parent, squad, hero, i % 2 ? 172 : -172, top - Math.floor(i / 2) * 74, full);
        });
        // 末页保持同样行高，翻页时按钮位置稳定。
        return top - (Math.max(1, Math.ceil(Math.min(size, candidates.length) / 2)) - 1) * 74 - 76;
    }

    /** 单张候选卡。 */
    private renderCandidateCard(parent: Node, squad: SquadPreset, hero: HeroState,
        cx: number, cy: number, full: boolean): void {
        const row = this.params.config.heroes.find((h) => h.id === hero.heroId);
        const injured = (hero.injured ?? 0) > 0;
        const aptColor = AptitudeColor[(row?.aptitudeTier ?? 1) - 1] ?? Ink.goldDim;
        const strip = cardFrame(parent, 334, 68, cx, cy, {
            accent: injured ? Ink.loss : aptColor,
            radius: Radius.card,
            name: 'candidate',
        });
        this.mountAvatar(strip, hero.heroId, 44, 44, -134, 0);
        labelLeft(strip, this.heroName(hero.heroId) + ' · ' + classNameOf(row?.jobId ?? ''),
            146, 18, Ink.paper, -96, 16);
        labelLeft(strip, `${hero.level}级 · 战力 ${heroPower(this.params.config, hero, this.params.session.state)}`,
            146, 17, Ink.gold, -96, -14);
        if (injured) {
            label(strip, '重伤', 19, Ink.loss, 112, 0);
        } else if (!full) {
            inkButton(strip, '上阵', 104, 44, 112, 0, () => {
                this.addToSquad(squad, hero.uid);
            }, 'primary', 20);
        } else {
            inkButton(strip, '替换', 104, 44, 112, 0, () => {
                this.requestSwap(squad, hero.uid);
            }, 'normal', 20);
        }
    }

    // ---------------------------------------------------------------- 管理与确认

    /** 方案级操作收在候选下方一行，不占底部视觉焦点。 */
    private renderManagement(parent: Node, squad: SquadPreset, y: number): void {
        inkButton(parent, '重命名', 144, 48, -249, y, () => {
            this.renaming = true;
            this.renameText = squad.name;
            this.render();
        });
        inkButton(parent, '编辑战术', 154, 48, -87, y, () => {
            const r = this.params.session.applySquad(squad.id);
            this.failToast(r, '切换编队');
            if (r.ok) this.params.nav.openTactics();
        });
        const arrange = (keepHealer: boolean) => {
            const result = this.params.session.autoFormation(squad.id, keepHealer);
            this.failToast(result, keepHealer ? '带治疗排布' : '按战力排布');
            if (result.ok) {
                this.pickedUid = '';
                this.swapUid = '';
                this.render();
            }
        };
        inkButton(parent, '按战力排布', 156, 48, 81, y, () => arrange(false));
        inkButton(parent, '带治疗排布', 156, 48, 249, y, () => arrange(true));
    }

    /** 底部状态 / 主按钮：已生效方案展示碧玉状态条，非当前方案显示「确认编队」主按钮。 */
    private renderActions(parent: Node, squad: SquadPreset, y: number): void {
        const state = this.params.session.state;
        const isActive = squad.id === state.activeSquadId;
        if (isActive) {
            const bar = roundRect(parent, 640, 52, Radius.button, Ink.panel, 0, y, 'active-squad-bar');
            label(bar, '✓ 当前出征编队（已生效）', 22, Ink.jade, 0, 0);
            return;
        }
        inkButton(parent, '确认编队', 640, 56, 0, y, () => {
            const r = this.params.session.applySquad(squad.id);
            this.failToast(r, '切换编队');
            if (r.ok && squad.id !== state.squads[0].id) {
                this.params.session.ackGuide('secondSquad');
            }
            this.render();
        }, 'primary', 24);
    }

    /** 重命名独占编辑态：输入框 + 保存/取消，避免与其它可点区叠在一起。 */
    private renderRename(parent: Node, squad: SquadPreset): void {
        label(parent, '重命名编队', 24, Ink.gold, 0, 120);
        const field = textField(parent, {
            name: 'squad-rename', y: 40,
            placeholder: '输入编队名称（最多 12 字）',
            value: this.renameText, maxLength: 12,
            onChange: (value) => { this.renameText = value; },
        });
        inkButton(parent, '保存名称', 220, 48, -115, -50, () => {
            const value = field.value().trim();
            const r = value ? this.params.session.renameSquad(squad.id, value)
                : { ok: false as const, message: '名称不能为空' };
            this.failToast(r, '重命名');
            if (r.ok) {
                this.renaming = false;
                this.render();
            }
        }, 'primary', 22);
        inkButton(parent, '取消', 220, 48, 115, -50, () => {
            this.renaming = false;
            this.render();
        }, 'normal', 22);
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
        const fromClass = fromRow?.jobId ?? '';
        const toClass = toRow?.jobId ?? '';
        const fromCount = squad.slots.filter((uid) => {
            const h = uid ? state.heroes[uid] : null;
            return h && this.params.config.heroes.find((x) => x.id === h.heroId)?.jobId === fromClass;
        }).length;
        const toCount = squad.slots.filter((uid) => {
            const h = uid ? state.heroes[uid] : null;
            return h && this.params.config.heroes.find((x) => x.id === h.heroId)?.jobId === toClass;
        }).length;
        const index = squad.slots.indexOf(this.swapUid);
        const gearCount = (hero: HeroState) => Object.values(hero.equipment).filter(Boolean).length;
        const power = (hero: HeroState) => heroPower(this.params.config, hero, state);
        const onField = squad.slots.filter((uid) => !!uid).length;
        const max = this.params.config.balance.maxFormation;
        confirmOverlay(this.root, {
            title: '确认换人',
            message: `${this.heroName(from.heroId)} ${from.level}级 → ${this.heroName(to.heroId)} ${to.level}级`,
            detail: [
                `个人战力 ${power(from)} → ${power(to)} · 穿戴 ${gearCount(from)} → ${gearCount(to)} 件`,
                to.level < from.level
                    ? `替补低 ${from.level - to.level} 级，换人不会继承等级或装备`
                    : '换人后各自保留原有等级和装备',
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

    /**
     * 把武将头像（脸）贴到格子里：完整显示、比例不变形。
     *
     * <p>候选行只有 64 高，是头像位不是立绘位：这里给脸，
     * 全身立绘留给站位卡与详情页。
     */
    private mountAvatar(node: Node, heroId: string, boxW: number, boxH: number, x = 0, y = 0): void {
        const row = this.params.config.heroes.find((h) => h.id === heroId);
        if (!row) return;
        const seal = label(node, row.name.slice(0, 1), 24, Ink.goldDim, x, y);
        void assetRepo.roleIconFrame(row.artId, heroId).then((frame) => {
            if (!frame || !node.isValid) return;
            seal.node.active = false;
            inkFigure(node, frame, boxW, boxH, x, y, 'hero-avatar');
        });
    }

}
