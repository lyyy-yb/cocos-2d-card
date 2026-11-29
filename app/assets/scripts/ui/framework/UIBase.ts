import { Label, Node, sys, view, Widget } from 'cc';

import { configService } from '../../config/ConfigService';
import { RedDotView } from '../widgets/RedDotView';
import { redDotTree } from '../../reddot/RedDotTree';

/**
 * 页面基类（0b-5）。与 {@code UIManager} 配套：
 * - 生命周期：{@link init}（每次打开）→ {@link onShow}（缓存复显）→ {@link onHide} → {@link destroy}。
 * - 清理契约：凡是"注册了回调/定时器/监听"的地方，必须在注册的同时挂到本类
 *   （{@link onCleanup} / {@link delay} / {@link bindRedDot}），页面销毁统一回收——
 *   旧项目 View 级定时器泄漏就是靠这条纪律根治的。
 * - Prefab 装载路径留了 {@link attachRoot}：灰模阶段视图全部代码构建（build 直接把根节点交给本类），
 *   Prefab 化后 build 里 load prefab 再 attach，接口不变。
 */
export abstract class UIBase {
    /** 页面根节点（由 UIManager 创建并挂到层上）。 */
    root!: Node;
    /** 打开时透传的参数。 */
    openParams: unknown;

    private cleanupFns: (() => void)[] = [];
    private timers: ReturnType<typeof setTimeout>[] = [];
    private destroyed = false;

    /** 子类初始化：建 UI、绑事件。params 与 open(route, params) 一致。 */
    abstract init(params: unknown): void;

    /** 缓存复显（cache != none 的页面被再次 open 时）。 */
    onShow(_params: unknown): void {
        // 默认无操作
    }

    /** 缓存页面被隐藏。 */
    onHide(): void {
        // 默认无操作
    }

    /** 由 UIManager 调用；业务代码不要直接调。 */
    destroy(): void {
        if (this.destroyed) {
            return;
        }
        this.destroyed = true;
        for (const t of this.timers) {
            clearTimeout(t);
        }
        this.timers = [];
        for (const fn of this.cleanupFns) {
            try {
                fn();
            } catch (e) {
                console.error('[UIBase] cleanup 抛错（已吞掉，继续其余清理）', e);
            }
        }
        this.cleanupFns = [];
        if (this.root && this.root.isValid) {
            // 先显式从父层摘除再 destroy：destroy 是帧末生效，窗口期内节点仍挂在层上，
            // 引擎给同层新节点做事件重挂（NodeEventProcessor.reattach）时会扫到它已销毁的
            // 组件 → 'Cannot read properties of null (reading length)'（波 3c 模拟器回归实测）。
            this.root.removeFromParent();
            this.root.destroy();
        }
    }

    /** 注册销毁时的清理动作（EventBus.off、wsClient 退订、Widget 事件 disconnect…）。 */
    protected onCleanup(fn: () => void): void {
        this.cleanupFns.push(fn);
    }

    /** 视图级定时器：页面销毁自动 clear。 */
    protected delay(ms: number, fn: () => void): void {
        const t = setTimeout(() => {
            this.timers = this.timers.filter((x) => x !== t);
            if (!this.destroyed) {
                fn();
            }
        }, ms);
        this.timers.push(t);
    }

    /** 词条文本绑定：语言切换/词条热更时自动刷新（当前只 zh-CN，钩子先行）。 */
    protected bindText(label: Label, termId: number, params?: (string | number)[]): void {
        label.string = formatTerm(configService.term(termId), params);
        const onLang = (): void => {
            label.string = formatTerm(configService.term(termId), params);
        };
        // I18n 事件当前不存在（只有 zh-CN）；留接口位，接多语言时在这里挂 EventBus
        void onLang;
        this.onCleanup(() => { /* 多语言事件退订位 */ });
    }

    /** 红点绑定：节点销毁自动解绑。 */
    protected bindRedDot(dot: RedDotView, path: string): void {
        const off = redDotTree.attach(path, (_p, v) => dot.setValue(v));
        this.onCleanup(off);
    }

    /** 刘海/挖孔安全区：给根节点加 Widget 并按安全区收上下边（页面根必须铺满父层）。 */
    protected applySafeArea(topMargin = 0, bottomMargin = 0): void {
        const w = this.root.addComponent(Widget);
        w.isAlignTop = true;
        w.isAlignBottom = true;
        w.isAlignLeft = true;
        w.isAlignRight = true;
        w.top = 0;
        w.bottom = 0;
        w.left = 0;
        w.right = 0;
        w.alignMode = Widget.AlignMode.ON_WINDOW_RESIZE;
        // 安全区数值在真机才有意义；编辑器/web 预览返回全屏矩形。
        // sys.getSafeAreaRect() 以设计分辨率为单位（view.getVisibleSize()），与 screen.windowSize 的物理像素不同；
        // 用后者相减会把安全区算成整屏 inset（web 上全屏 padding，页面缩成一条）。
        const r = sys.getSafeAreaRect();
        const visible = view.getVisibleSize();
        const topInset = Math.max(0, visible.height - (r.y + r.height)) + topMargin;
        const bottomInset = Math.max(0, r.y) + bottomMargin;
        w.top = topInset;
        w.bottom = bottomInset;
    }

    get isDestroyed(): boolean {
        return this.destroyed;
    }

    /** 由具体视图在 build 里调用：把代码建的根节点交给本类。 */
    attachRoot(node: Node): void {
        this.root = node;
    }
}

/** `{0}{1}` 占位替换（与百龙 lang() 同款习惯）。 */
export function formatTerm(text: string, params?: (string | number)[]): string {
    if (!params || params.length === 0) {
        return text;
    }
    return text.replace(/\{(\d+)\}/g, (m, i) => {
        const v = params[Number(i)];
        return v === undefined ? m : String(v);
    });
}
