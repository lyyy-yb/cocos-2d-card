import { Color, Label, Node, UITransform } from 'cc';
import { ROUTE, PageNav } from '../contract/routes';
import type { BattlePageParams, RouteOrigin } from '../contract/routes';
import type { DomainConfig, GameSession } from '../domain';
import { UIBase } from '../../ui/framework/UIBase';
import type { AudioService } from '../platform/audio';
import { uiManager } from '../../ui/framework/UIManager';
import { button, clear, fillRect, label, Palette, rect } from '../../ui/Ui';
import { onThemeChanged, ThemeColors } from '../../ui/framework/Theme';
import { buildFullPage, FullPage, pageSize } from './kit';
import type { PageLayout } from './layout';
import { Skin } from './skin';
import { AssetRepo, assetRepo, attachSprite } from '../../core/AssetRepo';
import { guideBanner, GUIDE_BANNER_HEIGHT } from './guide';
import { auditNodeTree, latestAudit } from './audit';
import type { GuideStep } from '../domain';
import { resourceBar } from './components';
import { Ink, inkBackButton } from './inkstyle';

/** ROUTE 常量重导出，页面统一从这里拿。 */
export { ROUTE };

/** 页面导航与战斗页参数的类型重导出。 */
export type { PageNav, BattlePageParams };

/** 每个页面 open 时拿到的参数。页面不认识编排器，也不互相 import。 */
export interface PageParams {
    session: GameSession;
    config: DomainConfig;
    audio: AudioService;
    nav: PageNav;
    /** 工坊定位用：从结算/奖励入口跳入时高亮这件蓝图的打造行。 */
    focusBlueprintId?: string;
    workshopTab?: 'equip' | 'enhance';
    forgeHeroUid?: string;
    estateMapId?: string;
    focusMapId?: string;
    focusFloor?: number;
    from?: RouteOrigin | 'workshop' | 'warehouse' | 'heroDetail';
}

/**
 * 页面基类：持有参数；渲染模式是「clear 后重画」。
 *
 * <p>{@link render} 在 init（首次打开）与 onShow（缓存复显，比如从战斗页返回探索页）时各跑一遍。
 * 骨架（底、背景、标题栏、返回、内容容器）只建一次；换肤素材异步叠在骨架的色块上。
 */
export abstract class SgPage extends UIBase {
    protected params!: PageParams;
    /** 内容容器，页面在 render 里用 beginRender 创建。 */
    protected content: Node | null = null;
    /** 路由名：引导按页取步骤（由编排器在建页时写入）。 */
    routeName = '';
    /** 换肤助手：每个页面一个实例，销毁时停掉未完成的叠图。 */
    protected readonly skin = new Skin(new AssetRepo());
    private chromeBuilt = false;
    private page: FullPage | null = null;
    /** 供底图随章节变化的页面使用，标题、列表和遮罩仍由骨架管理。 */
    protected get pageBackground(): Node | undefined { return this.page?.background; }
    /** 当前页的引导条节点（没有引导时为 null）。 */
    private guideNode: Node | null = null;
    private guideInContent = false;
    /** 没有引导时内容区的原始高度，用来在引导出现/消失时复原。 */
    private baseViewportHeight = 0;
    /** 本页是不是暖墨主题（引导条要跟着换色）。 */
    private inkThemed = false;
    private inkBackNode: Node | null = null;
    private unsubTheme: (() => void) | null = null;

    init(params: unknown): void {
        this.params = params as PageParams;
        this.unsubTheme = onThemeChanged(() => {
            if (this.isDestroyed || !this.root?.isValid) return;
            this.paintInkChrome();
            if (this.root.activeInHierarchy) {
                this.render();
            }
        });
        this.render();
    }

    onShow(params?: unknown): void {
        if (params) this.params = params as PageParams;
        if (this.chromeBuilt) {
            this.paintInkChrome();
        }
        if (this.content) {
            this.render();
        }
    }

    /**
     * 子类实现：整页重画内容。先 beginRender 拿内容容器（骨架只建一次），clear 后重画内容。
     *
     * <p>内容画完必须走 {@link render}（它会顺带同步滚动范围），
     * 所以子类内部刷新一律调 {@link render}，不要直接调本方法。
     */
    protected abstract renderContent(): void;

    /**
     * 重画入口：画内容 + 同步滚动范围。
     *
     * <p>滚动范围必须在内容画完后重算——内容高度变了，能滚多远就变了。
     * 偏移会被夹在合法区间内，所以重绘不会跳回顶部（基线 §3.5.3）。
     */
    protected render(): void {
        this.guideInContent = false;
        this.renderContent();
        this.applyGuide();
        this.syncScroll();
        this.runAudit();
    }

    /**
     * 跑一次界面体检（F-05）：文字边界、字号、可点区、重叠、安全区。
     *
     * <p>结果写进 {@link latestAudit} 并挂到 `globalThis.__sgAudit`——浏览器里能直接读，
     * 真机上从设置页的体检入口看。静态门禁查不到这些（它只看源码里的声明值）。
     */
    private runAudit(): void {
        // 体检是诊断工具，不能把页面拖崩：任何异常都只记录，不往上抛。
        // （2026-12-05 的教训：一次模块级改动就让整包启动失败，诊断代码必须 fail-safe。）
        try {
            const size = pageSize(this.root);
            const started = Date.now();
            const issues = auditNodeTree(this.root, { width: size.w, height: size.h });
            latestAudit.issues = issues;
            latestAudit.at = Date.now();
            latestAudit.page = this.routeName;
            latestAudit.ms = Date.now() - started;
            latestAudit.error = '';
            (globalThis as unknown as { __sgAudit?: unknown }).__sgAudit = latestAudit;
            // 同一页反复重画时只在数量变化时喊一次，避免刷屏。
            if (issues.length > 0 && issues.length !== latestAudit.lastCount) {
                latestAudit.lastCount = issues.length;
                console.warn('[SgAudit]', this.routeName, issues.length, '处', JSON.stringify(issues.slice(0, 6)));
            } else if (issues.length === 0) {
                latestAudit.lastCount = 0;
            }
        } catch (e) {
            latestAudit.error = (e as Error)?.message ?? String(e);
            latestAudit.at = Date.now();
        }
    }

    /**
     * 按当前页取引导步骤并挂出引导条（基线 §6）。
     *
     * <p>普通页收矮内容区，为底部引导留出空间。已经在滚动区排过引导的页面不重复挂载。
     */
    private applyGuide(): void {
        if (this.guideInContent) {
            this.removeGuide();
            return;
        }
        const step = this.routeName ? this.params.session.getGuideStep(this.routeName) : null;
        if (!step) {
            this.removeGuide();
            return;
        }
        this.mountGuide(step);
    }

    /** 表单长页把引导放在对应操作旁，随内容滚动，不遮住短屏按钮。返回占用高度。 */
    protected inlineGuide(parent: Node, top: number): number {
        this.guideInContent = true;
        const step = this.params.session.getGuideStep(this.routeName);
        if (!step) return 0;
        const guide = guideBanner(parent, step, {
            theme: this.inkThemed ? 'ink' : 'default',
            onDismiss: () => {
                this.params.session.ackGuide(step.id);
                this.render();
            },
        });
        guide.setPosition(0, top - GUIDE_BANNER_HEIGHT / 2);
        return GUIDE_BANNER_HEIGHT + 20;
    }

    /** 挂出（或更新）引导条。 */
    private mountGuide(step: GuideStep): void {
        const scroll = this.page?.scroll;
        if (!this.page) {
            return;
        }
        if (!this.baseViewportHeight) {
            this.baseViewportHeight = scroll?.viewportHeight ?? 0;
        }
        scroll?.setViewportHeight(this.baseViewportHeight - GUIDE_BANNER_HEIGHT);
        if (this.guideNode && this.guideNode.isValid) {
            this.guideNode.destroy();
            this.guideNode = null;
        }
        const height = this.baseViewportHeight;
        const y = this.page.contentTop - height + GUIDE_BANNER_HEIGHT / 2;
        this.guideNode = guideBanner(this.root, step, {
            theme: this.inkThemed ? 'ink' : 'default',
            skin: (node, name) => this.skinNode(node, name),
            onDismiss: () => {
                this.params.session.ackGuide(step.id);
                this.guideNode?.destroy();
                this.guideNode = null;
                scroll?.setViewportHeight(this.baseViewportHeight);
                this.render();
            },
        });
        this.guideNode.setPosition(0, y);
    }

    /**
     * 引导条上沿在内容帧里的 y；没有引导条时返回 null。
     *
     * <p>内容里的底部弹层要避开它：引导条挂在根节点、最后画，会盖住弹层按钮
     * （「开始移动」点不到就是这条引起的）。
     */
    protected guideTopY(): number | null {
        if (!this.guideNode || !this.guideNode.isValid) {
            return null;
        }
        const viewportHeight = this.page?.viewport.getComponent(UITransform)?.height ?? 0;
        const top = (this.page?.contentTop ?? 0) - viewportHeight + GUIDE_BANNER_HEIGHT;
        return top - this.contentOriginY;
    }

    /** 撤掉引导条并把内容区高度复原。 */
    private removeGuide(): void {
        if (this.guideNode && this.guideNode.isValid) {
            this.guideNode.destroy();
            this.guideNode = null;
        }
        if (this.baseViewportHeight) {
            this.page?.scroll.setViewportHeight(this.baseViewportHeight);
        }
    }

    /** 切换内容分区时归顶，普通重绘保留偏移。 */
    protected scrollToTop(): void {
        this.page?.scroll.setOffset(0);
    }

    protected scrollToOffset(offset: number): void {
        this.page?.scroll.setOffset(offset);
    }

    /** 内容重画后重新量一次可滚动范围。 */
    protected syncScroll(): void {
        this.page?.scroll.refresh();
    }

    /**
     * 开关本页滚动。
     *
     * <p>整页自己管镜头、不走列表滚动的页面（探索页的网格模式）要关掉：
     * 遮罩会把越界的悬浮 HUD 裁掉，那种页面用整页坐标。
     */
    protected setScrollEnabled(enabled: boolean): void {
        this.page?.scroll.setEnabled(enabled);
    }

    /**
     * 页面骨架只建一次；之后每次调用只清空内容容器。
     * 之前每帧重画都叠一层骨架，重复渲染后旧标题栏越叠越多（浏览器实测）。
     *
     * @param background 素材名。缺省铺暗色野地底；整层功能页用暗色，不抢内容。
     */
    protected beginRender(title: string, background = '', fixedTop = 0): Node {
        if (!this.chromeBuilt) {
            this.page = buildFullPage(this, title, () => this.params.nav.back(), fixedTop);
            this.content = this.page.content;
            this.chromeBuilt = true;
            this.inkThemed = true;
            // 全站统一暖墨描金骨架与等比 cover 底图，消除冷蓝黑皮肤割裂与背景拉伸。
            this.paintInkChrome();
            if (background) void this.mountInkBackground(background);
        } else if (this.content) {
            clear(this.content);
        }
        return this.content!;
    }

    /**
     * 暖墨主题页面骨架：与主城首页同一套观感（暖墨底 + 描金 + 厚涂原画）。
     *
     * <p>与 {@link beginRender} 并存，后者是冷蓝灰旧色板，供其余 20+ 页面使用；
     * 武将、编队、武将详情三页走这里。
     *
     * <p>标题栏与返回键自绘：ui bundle 的 title-bar / btn-normal 是冷蓝黑底，
     * 叠上去就把暖墨盖住了。底图按 cover 铺满——页面与原画比例不同，
     * 拉伸会把画里的人物拉变形，裁掉一点边比拉变形好。
     */
    protected beginInkRender(title: string, backgroundName: string, fixedTop = 0): Node {
        if (!this.chromeBuilt) {
            this.page = buildFullPage(this, title, () => this.params.nav.back(), fixedTop);
            this.content = this.page.content;
            this.chromeBuilt = true;
            this.inkThemed = true;
            this.paintInkChrome();
            if (backgroundName) void this.mountInkBackground(backgroundName);
        } else if (this.content) {
            clear(this.content);
        }
        return this.content!;
    }

    /** 无边线色块骨架：明暗自适应磨砂顶栏 + 云雾底纱 + 色块返回胶囊，不画底边线。 */
    private paintInkChrome(): void {
        const page = this.page;
        if (!page) {
            return;
        }
        fillRect(page.background, Palette.bg);
        fillRect(page.titleBar, ThemeColors.titleBarBg);
        const titleComp = page.titleLabel.getComponent(Label);
        if (titleComp) {
            titleComp.color = Ink.paper;
        }
        fillRect(page.contentShade, ThemeColors.scrimBg);
        if (page.backButton.isValid) {
            page.backButton.removeFromParent();
            page.backButton.destroy();
        }
        if (this.inkBackNode?.isValid) {
            this.inkBackNode.destroy();
        }
        this.inkBackNode = inkBackButton(this.root, -318, page.layout.titleY, () => this.params.nav.back());
    }

    /** 页面底图：等比铺满（cover），铺不满处留色块底。 */
    private async mountInkBackground(name: string): Promise<void> {
        const page = this.page;
        if (!page) {
            return;
        }
        const frame = await assetRepo.uiFrame(name);
        if (!frame || this.isDestroyed || !page.background.isValid) {
            return;
        }
        const ut = page.background.getComponent(UITransform);
        const w = ut?.width ?? 750;
        const h = ut?.height ?? 1334;
        const size = frame.originalSize;
        const scale = Math.max(w / Math.max(1, size.width), h / Math.max(1, size.height));
        const dw = Math.round(size.width * scale);
        const dh = Math.round(size.height * scale);
        attachSprite(page.background, frame, dw, dh, 'ink-bg');
    }
    /** 全屏页面（如网格探索）隐藏标题栏/返回/标题，让内容铺满整屏。 */
    protected hideChrome(): void {
        if (!this.page) return;
        this.page.contentShade.active = false;
        this.page.titleBar.active = false;
        this.page.backButton.active = false;
        if (this.inkBackNode?.isValid) this.inkBackNode.active = false;
        this.page.titleLabel.active = false;
        this.page.background.active = true;
        // 骨架的滚动视窗一起退场：网格模式自己铺全屏层，视窗留着会盖住悬浮按钮
        // （视窗上还有滚动用的触摸监听，按钮会被当成点视窗）。
        this.page.viewport.active = false;
    }

    /** 需要标题栏时恢复（同一页面在地图选择与网格之间切换）。 */
    protected showChrome(): void {
        if (!this.page) return;
        this.page.contentShade.active = true;
        this.page.titleBar.active = true;
        if (this.inkBackNode?.isValid) {
            this.inkBackNode.active = true;
        } else {
            this.page.backButton.active = true;
        }
        this.page.titleLabel.active = true;
        this.page.viewport.active = true;
    }

    /** 本页布局（标题位置、内容区上下沿、内容帧基点）。 */
    protected get pageLayout(): PageLayout | null {
        return this.page?.layout ?? null;
    }

    /** 骨架只建一次，标题需要在同一页切换内容时同步更新。 */
    protected setTitle(title: string): void {
        const label = this.page?.titleLabel.getComponent(Label);
        if (label) label.string = title;
    }

    /**
     * 内容帧原点在页面根坐标系里的 y。
     *
     * <p>长屏上内容帧整体上移（见 layout.contentBaseY），需要按屏幕定位的元素
     * （探索页的地图窗口）必须换算到这个坐标，不能直接用内容帧里的常量。
     */
    protected get contentOriginY(): number {
        if (!this.page || !this.content) {
            return 0;
        }
        return this.page.viewport.position.y + this.content.position.y;
    }

    /** 给一个刚建的色块节点叠素材（失败保留色块）。 */
    protected skinNode(node: Node | null, name: string): void {
        this.skin.onto(node, name);
    }

    /** 给格子节点叠 config bundle 的图标（失败保留色块与文字）。 */
    protected skinGridIcon(node: Node | null, name: string): void {
        this.skin.ontoGridIcon(node, name);
    }

    /** 命令失败统一提示，返回是否失败。 */
    protected failToast(result: { ok: boolean; message?: string }, what: string): boolean {
        if (result.ok) {
            return false;
        }
        uiManager.toast(`${what}失败：${result.message ?? ''}`);
        return true;
    }

    destroy(): void {
        this.unsubTheme?.();
        this.unsubTheme = null;
        this.skin.dispose();
        super.destroy();
    }
}

/**
 * 内容区第一行的 y（内容帧中心往上 470）。
 *
 * <p>唯一来源是 layout.ts：内容帧是中心锚点、半高固定 567，首行恒在
 * 内容区上沿下方 97（与 750×1334 参考屏一致，屏高变化不影响）。
 */
export { PAGE_TOP } from './layout';
export const PAGE_STEP = 64;

/**
 * 资源行：五种资源的「名称 数量」横排。
 * @param size 字号；默认 23
 * @param step 每项间距；默认 122
 * @param x0 第一项的 x；默认 -345（整条居中，右端不出屏）
 */
export function renderResources(
    parent: Node, y: number, session: GameSession, size = 23, step = 122, x0 = -345,
): void {
    // 统一走新资源条：图标 + 名称 + 右对齐数值 + 分隔线。旧参数兼容保留。
    const width = Math.max(690, (step * 5));
    resourceBar(parent, session, { y, width, x: x0 + width / 2 });
}

/** 列表行：背景条 + 若干列文字 + 可选右侧操作按钮。招募、蓝图、装备等列表共用。 */
export function listRow(
    parent: Node,
    y: number,
    columns: Array<{ text: string; x: number; size?: number; color?: Color }>,
    action?: { text: string; onTap: () => void; color?: Color },
): void {
    rect(parent, 690, 64, Palette.panel, 0, y);
    for (const c of columns) {
        label(parent, c.text, c.size ?? 24, c.color ?? Palette.text, c.x, y);
    }
    if (action) {
        button(parent, action.text, 130, 48, 250, y, action.onTap, action.color ?? Palette.accent, 24);
    }
}

export type { Label, Node, Color };
