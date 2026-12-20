import { heroWeaponName } from '../domain/weaponRules';
import { candidateDuty } from '../domain/lineupTrial';
import { openCandidateTrial } from './lineupTrial';
import { showPortraitGallery } from './portraitGallery';
import { GALLERY_ART_IDS } from '../../core/RoleAssetPlan';
import { aptitudeName, campName, classNameOf, quickJumpBar, textField } from './components';
import { Color, EventTouch, Graphics, Node } from 'cc';
import { SgPage, renderResources, PAGE_TOP } from './page';
import { AptitudeColor, accentBar, bottomScrimBand, cardFrame, chip, label, labelLeft, make, rect, roundRect, Radius, swipeGesture } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import type { CandidatePreview, RecruitCandidateResult } from '../domain';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { assetRepo } from '../../core/AssetRepo';
import { Ink, inkButton, inkCenterText, inkFigure, inkInset, inkPanel, inkSectionTitle } from './inkstyle';
import { inkSectionContentY } from './layout';

/**
 * 酒馆页（M1）：仅三个独立候选，点卡看摘要，招募按钮独立不入卡面；
 * 每日首次手动免费、之后耗精髓，跨天 0 点自动刷新；重复候选转精髓不建第二实例。
 */
export class TavernView extends SgPage {
    /** 当前展开摘要的候选 id；底部半屏，不遮挡整页导航。 */
    private previewId: string | null = null;
    private searching = false;
    private searchDraft = '';
    private searchFilter = '';
    private searchPage = 0;
    /** 招募结果提示（新武将 / 转化所得），留在本页不跳走。 */
    private lastResult: string | null = null;
    /** 当前预览弹层节点（挂在页面根节点，遮罩 100% 覆盖含标题栏）。 */
    private previewNode: Node | null = null;
    private swipeBound = false;
    private onSearchSwipe: ((delta: number) => void) | null = null;

    protected renderContent(): void {
        const { session, nav } = this.params;
        this.clearPreview();
        this.onSearchSwipe = null;
        const daily = session.refreshTavern('daily');
        if (!daily.ok) this.failToast(daily, '跨日刷新');
        const content = this.beginInkRender('酒馆', 'bg-tavern-hall');
        quickJumpBar(content, [
            { label: '名册', onTap: () => nav.openHeroRoster() },
            { label: '编队', onTap: () => nav.openFormation() },
            { label: '酒馆', active: true, onTap: () => undefined },
            { label: '医帐', onTap: () => nav.openRecover() },
        ], { y: PAGE_TOP + 46 });
        renderResources(content, PAGE_TOP - 14, session, 21, 116, -345);
        // 升级入口进建筑页（§4.1.2）。
        buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, session.state.buildings, 'tavern'), {
            y: PAGE_TOP - 88,
            ink: true,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = session.upgradeBuilding('tavern');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        // 精髓与刷新状态条：收进淡青瓷内框，视觉与下方招贤区清晰分层。
        const statusStrip = inkInset(content, 690, 44, 0, PAGE_TOP - 156, 'tavern-status-strip');
        labelLeft(statusStrip, `招募精髓  ${session.state.essence}`, 220, 21, Ink.gold, -322, 0);
        labelLeft(statusStrip, `今日已刷新 ${session.state.tavern.manualRefreshCount} 次 · 每日 0 点自动刷新`,
            420, 19, Ink.dim, -84, 0);

        const level = session.state.buildings.tavern;
        if (level >= 2) {
            const tavern = session.state.tavern;
            const high = level >= 4 ? ` · 绝世最多 ${30 - (tavern.highPity ?? 0)} 组` : '';
            const pityStrip = inkInset(content, 492, 48, -99, PAGE_TOP - 210, 'tavern-pity-strip');
            labelLeft(pityStrip, `一流以上最多 ${10 - (tavern.lowPity ?? 0)} 组${high}`, 464, 19, Ink.paper, -230, 0);
            inkButton(content, this.searching ? '返回候选' : '寻访武将', 184, 48, 253, PAGE_TOP - 210, () => {
                this.searching = !this.searching;
                this.previewId = null;
                this.scrollToTop();
                this.render();
            }, this.searching ? 'primary' : 'normal', 21);
            if (this.searching) {
                this.renderSearch(content);
                return;
            }
        }

        const sectionY = level >= 2 ? PAGE_TOP - 268 : PAGE_TOP - 212;
        inkSectionTitle(content, '今日招贤', -345, sectionY, 24);
        label(content, '点「试演」看换人战果 · 点击立绘赏鉴详情', 18, Ink.dim, 168, sectionY);

        const cardW = 222;
        const cardH = 448;
        const cardY = inkSectionContentY(sectionY, cardH);
        const candidates = session.state.tavern.candidates;
        if (candidates.length === 0) {
            label(content, '酒馆暂无候选，明日 0 点自动刷新。', 24, Ink.dim, 0, cardY);
            return;
        }
        const colX = candidates.length === 1 ? [0] : candidates.length === 2 ? [-120, 120] : [-235, 0, 235];
        candidates.forEach((cand, idx) => {
            const preview = session.getCandidatePreview(cand.candidateId);
            if (!preview) return;
            const cx = colX[idx] ?? 0;
            const aptitudeColor = AptitudeColor[preview.aptitudeTier - 1] ?? Ink.dim;
            const card = cardFrame(content, cardW, cardH, cx, cardY, {
                accent: aptitudeColor,
                topRibbon: true,
                name: `candidate:${cand.candidateId}`,
                onClick: () => {
                    this.previewId = cand.candidateId;
                    this.render();
                },
            });

            const heroRow = this.params.config.heroes.find((h) => h.id === preview.heroId);
            const artId = heroRow?.artId;
            const artBox = roundRect(card, 196, 174, Radius.avatar, ThemeColors.recessBg, 0, 120,
                `cand-art:${cand.candidateId}`);

            const initial = label(artBox, preview.name.slice(0, 1), 48, aptitudeColor);
            if (artId && heroRow) {
                void assetRepo.roleIconFrame(artId, heroRow.id).then((frame) => {
                    if (!artBox.isValid || !frame) return;
                    inkFigure(artBox, frame, 154, 154, 0, 4, 'cand-avatar');
                    initial.node.active = false;
                });
            }

            const aptBadge = roundRect(card, 72, 28, Radius.chip, aptitudeColor, 58, 190, 'cand-apt-badge');
            label(aptBadge, preview.aptitudeName, 17, ThemeColors.white);
            bottomScrimBand(card, 196, 48, 0, 56, Radius.chip, 'cand-name-scrim');
            label(card, preview.name, 23, ThemeColors.white, 0, 62);
            label(card, `${campName(preview.camp || '群')} · ${classNameOf(preview.jobId)}`,
                17, new Color(214, 238, 232, 255), 0, 40);

            const [role, limit] = candidateDuty(cand.heroId, preview.classId);
            inkCenterText(card, role, 202, 19, Ink.jade, 0, 10);
            inkCenterText(card, limit, 202, 18, Ink.dim, 0, -16);

            const bought = session.state.tavern.recruitedCandidateIds.includes(cand.candidateId);
            const costBox = inkInset(card, 198, 48, 0, -64, 'cand-cost-box');
            if (bought) {
                inkCenterText(costBox, '本组已招募', 180, 19, Ink.jade, 0, 0);
            } else if (cand.duplicate) {
                inkCenterText(costBox, `银两 ${cand.silverCost}`, 180, 17, Ink.paper, 0, 10);
                inkCenterText(costBox, `转精髓 +${cand.essenceGain}`, 180, 17, Ink.jade, 0, -10);
            } else if (cand.essenceCost) {
                inkCenterText(costBox, `银两 ${cand.silverCost}`, 180, 17, Ink.paper, 0, 10);
                inkCenterText(costBox, `精髓 ${cand.essenceCost}`, 180, 17, Ink.gold, 0, -10);
            } else {
                inkCenterText(costBox, `银两 ${cand.silverCost}`, 180, 20, Ink.paper, 0, 0);
            }

            const canTry = !bought && !cand.duplicate && !preview.owned;
            if (canTry) inkButton(card, '试演', 92, 44, 52, -124, () => {
                this.clearPreview();
                this.previewNode = openCandidateTrial(this.root, session, cand.candidateId);
            }, 'normal', 20);
            inkButton(card, '详情', canTry ? 92 : 198, 44, canTry ? -52 : 0, -124, () => {
                this.previewId = cand.candidateId;
                this.render();
            }, 'normal', 20);
            if (!bought) {
                inkButton(card, cand.duplicate ? '立即转化' : '立即招募', 198, 50, 0, -182, () => {
                    this.doRecruit(cand.candidateId);
                }, 'primary', 21);
            } else {
                const doneTag = inkInset(card, 198, 50, 0, -182, 'cand-done');
                inkCenterText(doneTag, '已入账', 180, 19, Ink.jade, 0, 0);
            }
        });

        let y = cardY - cardH / 2 - 44;
        y -= this.inlineGuide(content, y + 26);
        // 刷新按钮直接显示本次费用与余额缺口。
        const free = session.state.tavern.manualRefreshCount === 0;
        const cost = free ? 0 : 8;
        const essence = session.state.essence;
        const enough = essence >= cost;
        // 余额不足时把缺口写进文案：按钮变灰但原因不说，玩家只会反复点。
        const refreshLabel = free
            ? '换一批（今日首次免费）'
            : enough
                ? `换一批（精髓 ${cost}，余额 ${essence}）`
                : `换一批需精髓 ${cost}，尚差 ${cost - essence}（余额 ${essence}）`;
        inkButton(content, refreshLabel, 690, 56, 0, y, () => {
            const r = session.refreshTavern('manual');
            if (!r.ok) { this.failToast(r, '刷新'); return; }
            // 新手引导「先看再招」：玩家已经看过候选并主动刷新，这一步算学会。
            session.ackGuide('tavern');
            this.previewId = null;
            this.lastResult = null;
            this.render();
        }, 'normal', 22);
        y -= 48;

        if (this.lastResult) {
            const resBox = inkInset(content, 690, 46, 0, y - 10, 'tavern-last-result');
            inkCenterText(resBox, this.lastResult, 660, 20, Ink.jade, 0, 0);
            y -= 58;
        }
        label(content, '边框颜色代表资质档位 · 重复招募自动转化为精髓', 18, Ink.dim, 0, y - 12);

        if (this.previewId) this.renderPreview(content, this.previewId);
    }

    private renderSearch(content: Node): void {
        const {session, config} = this.params;
        const top = PAGE_TOP - 274;
        textField(content, {name:'tavern-filter', x:-95, y:top, width:465, height:50,
            placeholder:'姓名、阵营、职业、兵器、资质', value:this.searchDraft, maxLength:24,
            onChange:value => { this.searchDraft = value; }});
        inkButton(content, '查找', 160, 50, 230, top, () => {
            this.searchFilter = this.searchDraft;
            this.searchPage = 0;
            this.render();
        });
        const keywords = this.searchFilter.trim().split(/\s+/);
        const pool = config.heroes.filter(h => {
            if (h.acquire !== 'tavern' || h.requiredTavernLevel > session.state.buildings.tavern
                || session.state.heroes['hero:' + h.id]) return false;
            const text = [h.name, campName(h.camp ?? '群'), classNameOf(h.jobId), h.weaponForm, heroWeaponName(config, h), aptitudeName(h.aptitudeTier ?? 1)].join(' ');
            return keywords.every(word => text.includes(word));
        });
        const pageSize = 8;
        const pages = Math.max(1, Math.ceil(pool.length / pageSize));
        this.searchPage = Math.min(pages - 1, this.searchPage);
        this.onSearchSwipe = pages > 1 ? (delta: number) => {
            this.searchPage = (this.searchPage + delta + pages) % pages;
            this.render();
        } : null;
        if (!this.swipeBound) {
            this.swipeBound = true;
            swipeGesture(this.root, {
                onPrev: () => this.onSearchSwipe?.(-1),
                onNext: () => this.onSearchSwipe?.(1),
            });
        }
        label(content, this.lastResult ?? `可寻访未拥有名将 ${pool.length} 位 · 单击直接寻访（免二次确认）`,
            19, Ink.gold, 0, top - 46);
        const cardTop = top - 134;
        pool.slice(this.searchPage * pageSize, (this.searchPage + 1) * pageSize).forEach((hero, i) => {
            const price = session.searchPrice(hero.id)!;
            const tier = hero.aptitudeTier ?? 1;
            const aptColor = AptitudeColor[tier - 1] ?? Ink.gold;
            const cx = (i % 2 === 0 ? -174 : 174);
            const cy = cardTop - Math.floor(i / 2) * 144;
            const cell = cardFrame(content, 336, 132, cx, cy, {
                accent: aptColor,
                topRibbon: tier >= 3,
                name: 'search-' + hero.id,
            });
            labelLeft(cell, hero.name, 160, 23, Ink.paper, -148, 38);
            const badge = roundRect(cell, 74, 26, Radius.chip, aptColor, 114, 38);
            label(badge, aptitudeName(tier), 17, ThemeColors.white);
            labelLeft(cell, `${campName(hero.camp ?? '群')} · ${classNameOf(hero.jobId)}`, 290, 18, Ink.jade, -148, 8);
            labelLeft(cell, `银 ${price.silver}  精 ${price.essence}`, 176, 18, Ink.gold, -148, -32);
            inkButton(cell, '寻访招募', 132, 46, 86, -32, () => {
                const result = session.searchHero(hero.id);
                if (!result.ok) this.failToast(result, '寻访');
                else this.lastResult = `${hero.name} 已入帐下，可在编队中上阵`;
                this.render();
            }, 'primary', 19);
        });
        const y = cardTop - 4 * 144 + 14;
        label(content, pool.length ? `${this.searchPage + 1} / ${pages} 页 · 左右滑翻页` : '没有匹配的武将', 20, Ink.paper, 0, y);
        for (const step of [-1, 1]) {
            if (this.searchPage + step < 0 || this.searchPage + step >= pages) continue;
            inkButton(content, step === 1 ? '下页 ›' : '‹ 上页', 140, 48, 230 * step, y, () => {
                this.searchPage += step;
                this.render();
            });
        }
    }

    /** 关掉弹层：render 前先摘掉上一次的整屏节点（挂在根节点，不在 content 里）。 */
    private clearPreview(): void {
        if (this.previewNode?.isValid) {
            this.previewNode.destroy();
        }
        this.previewNode = null;
    }

    destroy(): void {
        this.clearPreview();
        super.destroy();
    }

    /** 招募结果留在酒馆：新武将给“编队/详情”引导，重复只显示精髓所得。 */
    private doRecruit(candidateId: string): void {
        const r = this.params.session.recruitCandidate(candidateId);
        if (!r.ok) { this.failToast(r, '招募'); return; }
        // 招募成功即视为完成「先看再招」。
        this.params.session.ackGuide('tavern');
        this.params.audio.sfx('victory');
        const result = r.value as RecruitCandidateResult;
        if (result.kind === 'newHero') {
            // 提示里给武将名，不给内部 id（U-09 / F-13）。
            const heroName = this.params.config.heroes.find((h) => h.id === result.hero.heroId)?.name ?? '该武将';
            this.lastResult = `招募成功：${heroName}。可前往编队或查看详情。`;
        } else {
            this.lastResult = `已拥有该武将，转化为精髓 +${result.gained}（余额 ${result.balance}），未创建新武将。`;
        }
        this.previewId = null;
        this.render();
    }

    /** 候选详情弹层：国漫赏鉴卡结构（立绘头部 + 四维成长格 + 技能/对比区 + 费用与双操作栏）。 */
    private renderPreview(_parent: Node, candidateId: string): void {
        this.clearPreview();
        const preview = this.params.session.getCandidatePreview(candidateId);
        if (!preview) return;
        // 遮罩挂页面根节点（不是 content），按真机全屏尺寸覆盖含状态栏与安全区；点击空白关闭。
        const maskW = 750;
        const maskH = Math.max(this.pageLayout?.height ?? 1334, 2400);
        const modal = make('candidate-modal', this.root, maskW, maskH, 0, 0);
        this.previewNode = modal;
        const mask = rect(modal, maskW, maskH, ThemeColors.modalMask, 0, 0, 'candidate-mask');
        mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.previewId = null;
            this.render();
        });
        const p: CandidatePreview = preview;
        const aptitudeColor = AptitudeColor[p.aptitudeTier - 1] ?? Ink.dim;
        const pHeroRow = this.params.config.heroes.find((h) => h.id === p.heroId);
        const pArtId = pHeroRow?.artId;
        const hasArt = GALLERY_ART_IDS.includes(String(pArtId));
        const bought = this.params.session.state.tavern.recruitedCandidateIds.includes(candidateId);

        const skillLines: Array<{ text: string; color: Color; size: number }> = [
            {
                text: `${p.hasSignature ? '专属技能' : '核心技能'}：${p.skillName}`,
                color: p.hasSignature ? Ink.gold : Ink.paper,
                size: 22,
            },
        ];
        if (pHeroRow) {
            const name = heroWeaponName(this.params.config, pHeroRow);
            skillLines.push({
                text: p.aptitudeTier >= 4 ? '彩色专武 · ' + name + '　另有专属战马' : '兵器题名 · ' + name + '　武器强化至 +1 解锁',
                color: Ink.gold,
                size: 19,
            });
        }
        if (p.comparable) {
            skillLines.push({
                text: `同职业参考：${p.comparable.name}（当前战力 ${p.comparable.power}）`,
                color: Ink.dim,
                size: 19,
            });
        }

        const headerH = 156;
        const statH = 116;
        const skillH = 34 + skillLines.length * 38;
        const costH = 58;
        const btnH = 54;
        const sheetH = 28 + headerH + 18 + statH + 18 + skillH + 18 + costH + 26 + btnH + 26;

        const sheet = make('candidate-sheet', modal, 690, sheetH, 0, 0);
        sheet.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
        });
        inkPanel(sheet, 690, sheetH, 0, 0, 'ink-candidate-sheet');
        roundRect(sheet, 650, 5, 2.5, aptitudeColor, 0, sheetH / 2 - 2.5, 'cand-detail-ribbon');

        // 区块 1：头部赏鉴身份栏
        let cursor = sheetH / 2 - 28;
        const headerY = cursor - headerH / 2;
        const header = inkInset(sheet, 642, headerH, 0, headerY, 'ink-candidate-header');
        accentBar(header, 642, headerH, aptitudeColor);

        const pArt = roundRect(header, 114, 126, Radius.avatar, ThemeColors.recessBg, -246, 0, 'cand-detail-art');
        const initial = label(pArt, p.name.slice(0, 1), 40, aptitudeColor);
        if (pArtId && pHeroRow) {
            void assetRepo.roleIconFrame(pArtId, pHeroRow.id).then((frame) => {
                if (!pArt.isValid || !frame) return;
                inkFigure(pArt, frame, 102, 102, 0, 0, 'cand-detail-avatar');
                initial.node.active = false;
            });
        }
        if (hasArt) {
            inkButton(header, '看立绘', 124, 52, 244, 0,
                () => showPortraitGallery(this.root, this.params.config, p.heroId, this.params.session.state.settings.reduceMotion), 'normal', 20);
        }
        const infoW = hasArt ? 320 : 450;
        labelLeft(header, p.name, infoW, 32, Ink.paper, -172, 42);
        chip(header, p.aptitudeName, -122, 0, {
            color: Ink.panel, textColor: aptitudeColor, size: 18, width: 100,
        });
        labelLeft(header, `${campName(p.camp || '群')} · ${classNameOf(p.jobId)}`, hasArt ? 220 : 340, 20, Ink.gold, -60, 0);
        const baseSum = p.base.hp + p.base.atk + p.base.def + p.base.spd;
        labelLeft(header, `${p.owned ? '已拥有 · 重复转精髓' : '未拥有'} · 初始四维 ${baseSum}`,
            infoW, 19, p.owned ? Ink.jade : Ink.dim, -172, -40);
        cursor -= headerH + 18;

        // 区块 2：四块独立无边线属性色块（生命 / 攻击 / 防御 / 速度）
        const statY = cursor - statH / 2;
        const statRow = make('cand-stat-grid', sheet, 642, statH, 0, statY);
        const stats: Array<[string, number, number]> = [
            ['生命', p.base.hp, p.growth.hp],
            ['攻击', p.base.atk, p.growth.atk],
            ['防御', p.base.def, p.growth.def],
            ['速度', p.base.spd, p.growth.spd],
        ];
        const gap = 10;
        const cellW = (642 - gap * 3) / 4;
        stats.forEach(([title, baseVal, growthVal], i) => {
            const cx = -642 / 2 + cellW / 2 + i * (cellW + gap);
            const tile = roundRect(statRow, cellW, statH, Radius.chip, Ink.deep, cx, 0, `cand-stat:${i}`);
            inkCenterText(tile, title, cellW - 14, 18, Ink.dim, 0, 34);
            inkCenterText(tile, String(baseVal), cellW - 14, 26, Ink.paper, 0, 2);
            inkCenterText(tile, `成长 +${growthVal}`, cellW - 14, 18, Ink.jade, 0, -32);
        });
        cursor -= statH + 18;

        // 区块 3：技能、专属装备与同职业参考
        const skillY = cursor - skillH / 2;
        const skillBox = inkInset(sheet, 642, skillH, 0, skillY, 'cand-skill-box');
        const firstLineY = skillH / 2 - 34;
        skillLines.forEach((item, i) => {
            labelLeft(skillBox, item.text, 600, item.size, item.color, -300, firstLineY - i * 38);
        });
        cursor -= skillH + 18;

        // 区块 4：费用高亮条
        const costY = cursor - costH / 2;
        const costBox = inkInset(sheet, 642, costH, 0, costY, 'cand-cost-strip');
        labelLeft(costBox, p.owned ? '重复转化' : '招募费用', 120, 19, Ink.dim, -300, 0);
        const costDetail = p.owned
            ? `银两 ${p.silverCost}  →  精髓 +${p.essenceGain}（保留原培养）`
            : `银两 ${p.silverCost}${p.essenceCost ? `  +  精髓 ${p.essenceCost}` : ''}`;
        labelLeft(costBox, costDetail, 470, 21, p.owned ? Ink.jade : Ink.paper, -168, 0);
        cursor -= costH + 26;

        // 区块 5：对称宽操作栏
        const btnY = cursor - btnH / 2;
        if (!bought) {
            inkButton(sheet, '关闭', 306, btnH, -165, btnY, () => {
                this.previewId = null;
                this.render();
            }, 'normal', 22);
            inkButton(sheet, p.owned ? '转化精髓' : '立即招募', 306, btnH, 165, btnY, () => {
                this.doRecruit(candidateId);
            }, 'primary', 22);
        } else {
            inkButton(sheet, '关闭', 340, btnH, 0, btnY, () => {
                this.previewId = null;
                this.render();
            }, 'normal', 22);
        }
    }
}


