import { showPortraitGallery } from './portraitGallery';
import { GALLERY_ART_IDS } from '../../core/RoleAssetPlan';
import { aptitudeName, campName, classNameOf, textField } from './components';
import { Color, EventTouch, Graphics, Node } from 'cc';
import { SgPage, renderResources, PAGE_TOP } from './page';
import { GUIDE_BANNER_HEIGHT } from './guide';
import { AptitudeColor, accentBar, chip, label, labelLeft, make, rect, roundRect, Radius } from '../../ui/Ui';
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
    private confirmHero = '';
    /** 招募结果提示（新武将 / 转化所得），留在本页不跳走。 */
    private lastResult: string | null = null;
    /** 当前预览弹层节点（挂在页面根节点，遮罩 100% 覆盖含标题栏）。 */
    private previewNode: Node | null = null;

    protected renderContent(): void {
        const { session } = this.params;
        this.clearPreview();
        const daily = session.refreshTavern('daily');
        if (!daily.ok) this.failToast(daily, '跨日刷新');
        const content = this.beginInkRender('酒馆', 'bg-tavern-hall');
        renderResources(content, PAGE_TOP + 54, session, 22, 116, -345);
        // 升级入口进建筑页（§4.1.2）。
        buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, session.state.buildings, 'tavern'), {
            y: PAGE_TOP - 32,
            ink: true,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = session.upgradeBuilding('tavern');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        // 精髓与刷新状态条：收进淡青瓷内框，视觉与下方招贤区清晰分层。
        const statusStrip = inkInset(content, 690, 48, 0, PAGE_TOP - 114, 'tavern-status-strip');
        labelLeft(statusStrip, `招募精髓  ${session.state.essence}`, 220, 21, Ink.gold, -322, 0);
        labelLeft(statusStrip, `今日已刷新 ${session.state.tavern.manualRefreshCount} 次 · 每日 0 点自动刷新`,
            420, 19, Ink.dim, -84, 0);

        const level = session.state.buildings.tavern;
        if (level >= 2) {
            const tavern = session.state.tavern;
            const high = level >= 4 ? ` · 绝世最多 ${30 - (tavern.highPity ?? 0)} 组` : '';
            const pityStrip = inkInset(content, 492, 52, -99, PAGE_TOP - 174, 'tavern-pity-strip');
            labelLeft(pityStrip, `一流以上最多 ${10 - (tavern.lowPity ?? 0)} 组${high}`, 464, 19, Ink.paper, -230, 0);
            inkButton(content, this.searching ? '返回候选' : '寻访武将', 184, 52, 253, PAGE_TOP - 174, () => {
                this.searching = !this.searching;
                this.confirmHero = '';
                this.previewId = null;
                this.scrollToTop();
                this.render();
            }, 'normal', 21);
            if (this.searching) {
                this.renderSearch(content);
                return;
            }
        }

        const sectionY = level >= 2 ? PAGE_TOP - 236 : PAGE_TOP - 176;
        inkSectionTitle(content, '今日招贤', -345, sectionY, 24);
        label(content, '点「详情」查属性与技能', 18, Ink.dim, 224, sectionY);

        const cardW = 220;
        const cardH = 472;
        let cardY = inkSectionContentY(sectionY, cardH);
        // 引导条挂在根节点最后画并吞掉落在其上的触摸；超短屏下保证底部换一批按钮不落入引导条。
        const layout = this.pageLayout;
        const hasGuide = !!this.params.session.getGuideStep(this.routeName);
        if (layout && hasGuide) {
            const guideTopRoot = layout.regionTop - layout.regionHeight + GUIDE_BANNER_HEIGHT;
            const guideTop = guideTopRoot - this.contentOriginY;
            const bottomY = cardY - cardH / 2 - 46 - 28;
            const maxLift = Math.max(0, (sectionY - 26) - (cardY + cardH / 2));
            const lift = Math.min(maxLift, Math.max(0, guideTop - bottomY + 12));
            cardY += lift;
        }
        const candidates = session.state.tavern.candidates;
        if (candidates.length === 0) {
            label(content, '酒馆暂无候选，明日 0 点自动刷新。', 24, Ink.dim, 0, cardY);
            return;
        }
        const colX = candidates.length === 1 ? [0] : candidates.length === 2 ? [-120, 120] : [-235, 0, 235];
        const roles: Record<string, string> = {
            H004: '半血开盾自保', h10093: '追杀残血目标', H035: '群疗多名队友',
        };
        candidates.forEach((cand, idx) => {
            const preview = session.getCandidatePreview(cand.candidateId);
            if (!preview) return;
            const cx = colX[idx] ?? 0;
            const aptitudeColor = AptitudeColor[preview.aptitudeTier - 1] ?? Ink.dim;
            const card = inkPanel(content, cardW, cardH, cx, cardY, `candidate:${cand.candidateId}`);
            // 顶部资质色飘带（覆盖默认顶金线），一眼区分三张候选卡档位。
            roundRect(card, cardW - 28, 5, 2.5, aptitudeColor, 0, cardH / 2 - 2.5, 'cand-ribbon');

            const heroRow = this.params.config.heroes.find((h) => h.id === preview.heroId);
            const artId = heroRow?.artId;
            const artBox = roundRect(card, 174, 156, Radius.avatar, ThemeColors.recessBg, 0, 142,
                `cand-art:${cand.candidateId}`);

            const initial = label(artBox, preview.name.slice(0, 1), 46, aptitudeColor);
            if (artId && heroRow) {
                void assetRepo.roleIconFrame(artId, heroRow.id).then((frame) => {
                    if (!artBox.isValid || !frame) return;
                    inkFigure(artBox, frame, 144, 144, 0, 0, 'cand-avatar');
                    initial.node.active = false;
                });
            }

            chip(card, preview.aptitudeName, 0, 42, {
                color: Ink.deep, textColor: aptitudeColor, size: 18, width: 112,
            });
            inkCenterText(card, preview.name, 196, 26, Ink.paper, 0, 6);
            inkCenterText(card, `${campName(preview.camp || '群')} · ${classNameOf(preview.classId)}`,
                196, 18, Ink.gold, 0, -24);
            inkCenterText(card, roles[cand.heroId] ?? (cand.duplicate ? '已拥有 · 可转精髓' : '点详情查成长技能'),
                196, 17, Ink.dim, 0, -52);

            const bought = session.state.tavern.recruitedCandidateIds.includes(cand.candidateId);
            const costBox = inkInset(card, 194, 52, 0, -96, 'cand-cost-box');
            if (bought) {
                inkCenterText(costBox, '本组已招募', 180, 19, Ink.jade, 0, 0);
            } else if (cand.duplicate) {
                inkCenterText(costBox, `银两 ${cand.silverCost}`, 180, 17, Ink.paper, 0, 11);
                inkCenterText(costBox, `转精髓 +${cand.essenceGain}`, 180, 17, Ink.jade, 0, -11);
            } else if (cand.essenceCost) {
                inkCenterText(costBox, `银两 ${cand.silverCost}`, 180, 17, Ink.paper, 0, 11);
                inkCenterText(costBox, `精髓 ${cand.essenceCost}`, 180, 17, Ink.gold, 0, -11);
            } else {
                inkCenterText(costBox, `银两 ${cand.silverCost}`, 180, 20, Ink.paper, 0, 0);
            }

            inkButton(card, '详情', 194, 44, 0, -154, () => {
                this.previewId = cand.candidateId;
                this.render();
            }, 'normal', 20);
            if (!bought) {
                inkButton(card, cand.duplicate ? '转化' : '招募', 194, 46, 0, -206, () => {
                    this.doRecruit(cand.candidateId);
                }, 'primary', 21);
            } else {
                const doneTag = inkInset(card, 194, 46, 0, -206, 'cand-done');
                inkCenterText(doneTag, '已领取', 180, 19, Ink.jade, 0, 0);
            }
        });

        let y = cardY - cardH / 2 - 46;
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
        const top = PAGE_TOP - 248;
        textField(content, {name:'tavern-filter', x:-95, y:top, width:465, height:54,
            placeholder:'姓名、阵营、职业、资质，空格组合', value:this.searchDraft, maxLength:24,
            onChange:value => { this.searchDraft = value; }});
        inkButton(content, '查找', 160, 54, 230, top, () => {
            this.searchFilter = this.searchDraft;
            this.searchPage = 0;
            this.confirmHero = '';
            this.render();
        });
        const keywords = this.searchFilter.trim().split(/\s+/);
        const pool = config.heroes.filter(h => {
            if (h.acquire !== 'tavern' || h.requiredTavernLevel > session.state.buildings.tavern
                || session.state.heroes['hero:' + h.id]) return false;
            const text = [h.name, campName(h.camp ?? '群'), classNameOf(h.classId), aptitudeName(h.aptitudeTier ?? 1)].join(' ');
            return keywords.every(word => text.includes(word));
        });
        const pages = Math.max(1, Math.ceil(pool.length / 6));
        this.searchPage = Math.min(pages - 1, this.searchPage);
        label(content, this.lastResult ?? '仅列可寻访的未拥有武将 · 不换组，不计保底', 20, Ink.gold, 0, top - 58);
        pool.slice(this.searchPage * 6, this.searchPage * 6 + 6).forEach((hero,i) => {
            const price = session.searchPrice(hero.id)!;
            const row = inkPanel(content, 680, 92, 0, top - 136 - i * 104, 'search-' + hero.id);
            const detail = [hero.name,campName(hero.camp ?? '群'),classNameOf(hero.classId),aptitudeName(hero.aptitudeTier ?? 1)];
            labelLeft(row, detail.join(' · '), 450, 23, Ink.paper, -316, 18);
            labelLeft(row, `共需银两 ${price.silver} · 精髓 ${price.essence}`, 450, 20, Ink.gold, -316, -18);
            inkButton(row, this.confirmHero === hero.id ? '确认寻访' : '寻访', 154, 52, 244, 0, () => {
                if (this.confirmHero === hero.id) {
                    const result = session.searchHero(hero.id);
                    if (!result.ok) this.failToast(result, '寻访');
                    else this.lastResult = `${hero.name}已加入，可在编队中上阵`;
                    this.confirmHero = '';
                } else this.confirmHero = hero.id;
                this.render();
            },'primary',21);
        });
        const y = top - 748;
        label(content, pool.length ? `${this.searchPage+1} / ${pages} 页` : '没有匹配的武将', 21, Ink.paper, 0, y);
        for (const step of [-1,1]) {
            if (this.searchPage + step < 0 || this.searchPage + step >= pages) continue;
            inkButton(content, step === 1 ? '下一页' : '上一页', 160, 52, 226 * step, y, () => {
                this.searchPage += step;
                this.confirmHero = '';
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
        if (p.aptitudeTier >= 4) {
            skillLines.push({
                text: '专属装备：可解锁唯一彩色武器与战马',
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
        labelLeft(header, `${campName(p.camp || '群')} · ${classNameOf(p.classId)}`, hasArt ? 220 : 340, 20, Ink.gold, -60, 0);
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


