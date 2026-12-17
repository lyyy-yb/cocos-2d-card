import { showPortraitGallery } from './portraitGallery';
import { GALLERY_ART_IDS } from '../../core/RoleAssetPlan';
import { aptitudeName, campName, classNameOf, textField } from './components';
import { Color, EventTouch, Graphics, Node } from 'cc';
import { SgPage, renderResources, PAGE_TOP } from './page';
import { GUIDE_BANNER_HEIGHT } from './guide';
import { AptitudeColor, accentBar, chip, label, labelLeft, make, rect, roundRect, Radius } from '../../ui/Ui';
import type { CandidatePreview, RecruitCandidateResult } from '../domain';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { assetRepo } from '../../core/AssetRepo';
import { Ink, inkButton, inkFigure, inkPanel } from './inkstyle';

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
        // 升级入口进建筑页（§4.1.2）。
        buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, session.state.buildings, 'tavern'), {
            y: PAGE_TOP - 70,
            ink: true,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = session.upgradeBuilding('tavern');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        renderResources(content, PAGE_TOP + 56, session, 22, 116, -345);
        label(content, `精髓 ${session.state.essence}   今日已刷新 ${session.state.tavern.manualRefreshCount} 次`,
            22, Ink.gold, 0, PAGE_TOP + 16);

        const level = session.state.buildings.tavern;
        if (level >= 2) {
            const tavern = session.state.tavern;
            const high = level >= 4 ? ` · 绝世最多 ${30 - (tavern.highPity ?? 0)} 组` : '';
            label(content, `一流以上最多 ${10 - (tavern.lowPity ?? 0)} 组${high}`, 20, Ink.paper, -100, PAGE_TOP - 169);
            inkButton(content, this.searching ? '返回候选' : '寻访武将', 180, 54, 241, PAGE_TOP - 169, () => {
                this.searching = !this.searching;
                this.confirmHero = '';
                this.previewId = null;
                this.scrollToTop();
                this.render();
            });
            if (this.searching) {
                this.renderSearch(content);
                return;
            }
        }
        // 上半屏留给柜台场景（灯下柜台、木梁、酒坛），候选名单压到下半屏。
        let y = PAGE_TOP - 620;
        // 引导条挂在根节点最后画并吞掉落在其上的触摸。480 宽屏视口被胶囊挤矮，
        // 引导条上移到「换一批」位置，会让玩家点成「知道了」（390 屏上不冲突）。
        // 首屏 renderContent 早于 applyGuide，guideNode 还没挂，所以这里按同款公式
        // 用 pageLayout 先算出引导上沿，有引导就把列表抬到它上方。
        const layout = this.pageLayout;
        const hasGuide = !!this.params.session.getGuideStep(this.routeName);
        if (layout && hasGuide) {
            const guideTopRoot = layout.regionTop - layout.regionHeight + GUIDE_BANNER_HEIGHT;
            const guideTop = guideTopRoot - this.contentOriginY;
            // 列表最底为说明行（起始 y 依次减 3×148 卡片、76 换批、42 结果、20 说明）。
            const listBottom = y - 3 * 148 - 76 - 20;
            const lift = Math.max(0, guideTop - listBottom + 12);
            y += lift;
        }
        const candidates = session.state.tavern.candidates;
        if (candidates.length === 0) {
            label(content, '酒馆暂无候选，明日 0 点自动刷新。', 24, Ink.dim, 0, y);
            return;
        }
        for (const cand of candidates) {
            const preview = session.getCandidatePreview(cand.candidateId);
            if (!preview) continue;
            // 卡片：左侧 6px 资质色条（替代整圈霓虹描边），资质用文字胶囊双编码。
            const row = inkPanel(content, 690, 136, 0, y, `candidate:${cand.candidateId}`);
            accentBar(row, 690, 136, AptitudeColor[preview.aptitudeTier - 1] ?? AptitudeColor[0]);
            // 候选头像：用该武将本人的头像素材（缺素材才退阵营色首字）。
            // 之前这里画的是一个统一的「酒馆」图标，列表里三个人长得一模一样。
            const heroRow = this.params.config.heroes.find((h) => h.id === preview.heroId);
            const artId = heroRow?.artId;
            // 缺肖像时不能是一块灰底白字：那样三张卡里两张像空卡，分不出是谁。
            // 占位改成资质色描边 + 深底 + 资质色首字，本身也是一枚身份牌。
            const aptitudeColor = AptitudeColor[preview.aptitudeTier - 1] ?? Ink.dim;
            const artBox = roundRect(row, 76, 100, Radius.avatar, new Color(28, 25, 20, 255), -300, 14,
                `cand-art:${cand.candidateId}`);
            const ag = artBox.getComponent(Graphics)!;
            ag.lineWidth = 2;
            ag.strokeColor = aptitudeColor;
            ag.roundRect(-37, -49, 74, 98, Radius.avatar);
            ag.stroke();
            const initial = label(artBox, preview.name.slice(0, 1), 34, aptitudeColor);
            if (artId && heroRow) {
                // 候选卡是头像位：只露脸。全身立绘留给详情页大图，
                // 塞进 76×100 的小框里看不清人。
                void assetRepo.roleIconFrame(artId, heroRow.id).then((frame) => {
                    if (!artBox.isValid || !frame) return;
                    inkFigure(artBox, frame, 62, 62, 0, 0, 'cand-avatar');
                    initial.node.active = false;
                });
            }
            labelLeft(row, preview.name, 300, 28, Ink.gold, -252, 30);
            const roles: Record<string, string> = {
                H004: '半血以下给自己加盾', h10093: '优先追杀残血敌人', H035: '同时治疗多名队友',
            };
            labelLeft(row, roles[cand.heroId] ?? classNameOf(preview.classId), 258, 19, Ink.paper, -118, -8);
            // 胶囊中心 -192：宽 120 时左缘 -252，与姓名/费用两行的左边界齐平。
            // 原来中心 -216（左缘 -276）比文字栏向左探出 24，三栏看着是错位的。
            chip(row, `资质 · ${preview.aptitudeName}`, -192, -8, {
                color: Ink.deep, textColor: AptitudeColor[preview.aptitudeTier - 1] ?? Ink.dim, size: 17, width: 120,
            });
            const bought = session.state.tavern.recruitedCandidateIds.includes(cand.candidateId);
            const costText = bought ? '本组已领取' : cand.duplicate
                ? `银两 ${cand.silverCost} · 转化精髓 +${cand.essenceGain}`
                : `招募：银两 ${cand.silverCost}${cand.essenceCost ? ` + 精髓 ${cand.essenceCost}` : ''}`;
            // 宽度 460→415：右缘从 208 收到 163，与右侧按钮左缘 185 留出 22 单位间隔。
            // 绝世/封神候选费用是「银两 180 + 精髓 12」，原来会顶到按钮上。
            labelLeft(row, costText, 415, 20, cand.duplicate ? Ink.gold : Ink.paper, -252, -40);

            // 右侧竖排两个小按钮：详情 / 招募，不再横排挤占文字区。
            inkButton(row, '详情', 122, 44, 246, 26, () => {
                this.previewId = cand.candidateId;
                this.render();
            });
            if (!bought) inkButton(row, cand.duplicate ? '转化' : '招募', 122, 44, 246, -26, () => {
                this.doRecruit(cand.candidateId);
            }, 'primary', 20);
            y -= 156;
        }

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
        inkButton(content, refreshLabel, 640, 56, 0, y - 10, () => {
            const r = session.refreshTavern('manual');
            if (!r.ok) { this.failToast(r, '刷新'); return; }
            // 新手引导「先看再招」：玩家已经看过候选并主动刷新，这一步算学会。
            session.ackGuide('tavern');
            this.previewId = null;
            this.lastResult = null;
            this.render();
        }, 'normal', 22);
        y -= 76;

        if (this.lastResult) {
            label(content, this.lastResult, 22, Ink.jade, 0, y - 10);
            y -= 42;
        }
        // 固定 700 宽让超长自动缩字号：原文约 800 设计单位，居中排版会顶出 750 设计宽。
        labelLeft(content, '点「详情」看资质、属性与技能；边框颜色代表资质。每日 00:00 自动免费刷新。',
            700, 20, Ink.dim, -350, y - 20);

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

    /** 候选摘要：底部半屏，身份/属性/成长/技能/费用/对比/专属装备一次看清。 */
    private renderPreview(parent: Node, candidateId: string): void {
        this.clearPreview();
        const preview = this.params.session.getCandidatePreview(candidateId);
        if (!preview) return;
        // 遮罩挂页面根节点（不是 content），100% 覆盖含标题栏；点击空白关闭。
        const modal = make('candidate-modal', this.root, 750, 1334, 0, 0);
        this.previewNode = modal;
        const mask = rect(modal, 750, 1334, new Color(4, 6, 10, 210), 0, 0, 'candidate-mask');
        mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.previewId = null;
            this.render();
        });
        const p: CandidatePreview = preview;
        // 内容高度按实际行数算，不再写死 600；底部留按钮行与内边距。
        const lines = 5 + (p.comparable ? 1 : 0) + (p.owned ? 1 : 1);
        const sheetH = 160 + lines * 52;
        const sheet = make('candidate-sheet', modal, 690, sheetH, 0, -100);
        inkPanel(sheet, 690, sheetH, 0, 0, 'ink-candidate-sheet');
        roundRect(sheet, 80, 6, 3, Ink.goldDim, 0, sheetH / 2 - 16, 'sheet-handle');
        const header = inkPanel(sheet, 650, 92, 0, sheetH / 2 - 72, 'ink-candidate-header');
        accentBar(header, 650, 92, AptitudeColor[p.aptitudeTier - 1] ?? AptitudeColor[0]);
        // 候选详情首屏要有本人的图像位：优先卡面，其次头像，最后退阵营剪影。
        const pHeroRow = this.params.config.heroes.find((h) => h.id === p.heroId);
        const pArtId = pHeroRow?.artId;
        const pArt = roundRect(header, 68, 78, Radius.avatar, Ink.deep, -288, 0, 'cand-detail-art');
        const initial = label(pArt, p.name.slice(0, 1), 28, Ink.paper);
        if (pArtId && pHeroRow) {
            // 候选详情首屏同样是头像位：脸，与候选卡同一档。
            void assetRepo.roleIconFrame(pArtId, pHeroRow.id).then((frame) => {
                if (!pArt.isValid || !frame) return;
                inkFigure(pArt, frame, 58, 58, 0, 0, 'cand-detail-avatar');
                initial.node.active = false;
            });
        }
        const hasArt = GALLERY_ART_IDS.includes(String(pArtId));
        if (hasArt) {
            inkButton(header, '看立绘', 126, 50, 244, 0,
                () => showPortraitGallery(this.root, this.params.config, p.heroId, this.params.session.state.settings.reduceMotion), 'normal', 20);
        }
        labelLeft(header, `${p.name} · 资质·${p.aptitudeName}`, hasArt ? 400 : 540, 28, Ink.gold, -240, 22);
        labelLeft(header, `${classNameOf(p.classId)} · ${campName(p.camp || '群')} · ${p.owned ? '已拥有' : '未拥有'}`, hasArt ? 400 : 540, 20, Ink.paper, -240, -12);
        let y = sheetH / 2 - 132;

        labelLeft(sheet, `初始  生命 ${p.base.hp}  攻击 ${p.base.atk}  防御 ${p.base.def}  速度 ${p.base.spd}`,
            620, 21, Ink.paper, -310, y);
        y -= 46;
        labelLeft(sheet, `成长  生命 +${p.growth.hp}  攻击 +${p.growth.atk}  防御 +${p.growth.def}  速度 +${p.growth.spd}`,
            620, 21, Ink.paper, -310, y);
        y -= 58;

        labelLeft(sheet, `技能：${p.skillName}`, 620, 22, p.hasSignature ? Ink.gold : Ink.dim, -310, y);
        y -= 46;
        labelLeft(sheet, p.aptitudeTier >= 4
            ? '专属装备：彩色武器 + 战马（固定条件解锁，唯一）'
            : '彩色资格：无（一流及以下不可打造彩色）',
            620, 20, p.aptitudeTier >= 4 ? Ink.gold : Ink.dim, -310, y);
        y -= 52;

        if (p.comparable) {
            labelLeft(sheet, `同职业对比：${p.comparable.name} 战力 ${p.comparable.power}`, 620, 20, Ink.dim, -310, y);
            y -= 46;
        }
        if (p.owned) {
            labelLeft(sheet, `花费银两 ${p.silverCost}，转化精髓 +${p.essenceGain}，保留原有培养。`,
                620, 20, Ink.gold, -310, y);
            y -= 46;
        } else {
            labelLeft(sheet, `招募费用：银两 ${p.silverCost}${p.essenceCost ? ` + 精髓 ${p.essenceCost}` : ''}`,
                620, 22, Ink.paper, -310, y);
            y -= 52;
        }

        inkButton(sheet, '关闭', 220, 50, -120, -sheetH / 2 + 44, () => {
            this.previewId = null;
            this.render();
        }, 'normal', 22);
        if (!this.params.session.state.tavern.recruitedCandidateIds.includes(candidateId))
        inkButton(sheet, p.owned ? '转化' : '招募', 220, 50, 120, -sheetH / 2 + 44, () => {
            this.doRecruit(candidateId);
        }, 'primary', 22);
    }
}


