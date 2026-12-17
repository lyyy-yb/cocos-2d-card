import { BlockInputEvents, Color, EventTouch, Node, UITransform } from 'cc';
import { label, make, Palette, Radius, rect, roundRect } from '../Ui';
import { ThemeColors } from './Theme';
import { UIBase } from './UIBase';

/**
 * UI 层级与管理器（0b-5）。
 *
 * 层级（自下而上）：scene < main < full < popup < tip < guide < net
 * - main 同时只显示一个（打开新的关旧的）——主界面是"一页 + 常驻 HUD"的形态；
 * - full（功能页）是栈：closeTop 逐层回退，对应安卓返回键；
 * - popup 弹模态遮罩，点遮罩 = closeTop；
 * - tip 自动消失；guide/net 常驻最高层。
 *
 * 缓存策略：none（关即毁）/ visible（隐藏保活，复显走 onShow）/ always（常驻不卸）。
 *
 * 灰模阶段视图全部代码构建（ViewDef.build 直接建根节点）；Prefab 化后 build 里 load，
 * 本管理器不感知差异。
 */

export type UILayer = 'scene' | 'main' | 'full' | 'popup' | 'tip' | 'guide' | 'net';

const LAYER_ORDER: UILayer[] = ['scene', 'main', 'full', 'popup', 'tip', 'guide', 'net'];

export interface ViewDef {
    layer: UILayer;
    /** none 关即毁；visible 隐藏保活；always 常驻 */
    cache?: 'none' | 'visible' | 'always';
    /** popup 层专用：模态遮罩，点遮罩关本页 */
    modal?: boolean;
    /** 构建页面：建根节点（建议铺满层）、挂到 root 上、返回 UIBase 实例（attachRoot 已调）。 */
    build(root: Node, params: unknown): UIBase;
}

interface ViewInst {
    route: string;
    def: ViewDef;
    view: UIBase;
    hidden: boolean;
}

class UIManagerImpl {
    private root: Node | null = null;
    private layers = new Map<UILayer, Node>();
    private defs = new Map<string, ViewDef>();
    private opened = new Map<string, ViewInst>();
    /** full/popup 的打开顺序栈（route），closeTop 用 */
    private stack: string[] = [];
    private currentMain: string | null = null;
    private masks = new Map<string, Node>();
    /** full 层每页的不透明底（bg:<route>，托管在层节点上，close 时销毁）。 */
    private bgs = new Map<string, Node>();

    /** 引导/网络等全局层的可见性开关（演示/调试用）。 */
    setLayerVisible(layer: UILayer, v: boolean): void {
        const node = this.layers.get(layer);
        if (node) {
            node.active = v;
        }
    }

    init(root: Node): void {
        // 铁律：init 之后**任何人不得 clear/destroy root 或 root 的其它子节点**。
        // 层容器（uiroot）挂在 root 下；谁把 root 清了，整棵 UI 层树一起死，
        // 之后任何 open 挂层都会在引擎 setParent→reattach 沿父链 getComponent 时
        // 撞到已销毁节点（_components=null）崩 'reading length'——带剧情的败局曾因此必崩
        // （PlotScreen 清了 root）。覆盖类表现（剧情/过场）一律自建 overlay 节点，只销毁自己。
        this.root = root;
        const h = root.getComponent(UITransform)?.contentSize.height ?? 1334;
        const w = root.getComponent(UITransform)?.contentSize.width ?? 750;
        for (const layer of LAYER_ORDER) {
            const n = make(`layer:${layer}`, root, w, h);
            this.layers.set(layer, n);
        }
    }

    register(route: string, def: ViewDef): void {
        if (this.defs.has(route)) {
            throw new Error(`UI 路由重复注册: ${route}`);
        }
        this.defs.set(route, def);
    }

    has(route: string): boolean {
        return this.defs.has(route);
    }

    async open(route: string, params?: unknown): Promise<UIBase> {
        const def = this.defs.get(route);
        if (!def) {
            throw new Error(`UI 路由未注册: ${route}`);
        }
        // 已打开：缓存复显或原样返回
        const existing = this.opened.get(route);
        if (existing && !existing.hidden) {
            if (def.cache === 'visible' || def.cache === 'always') {
                existing.view.onShow(params ?? null);
            }
            return existing.view;
        }
        if (existing && existing.hidden) {
            existing.hidden = false;
            const view = existing.view;
            const layer = this.layers.get(def.layer)!;
            view.root.setSiblingIndex(layer.children.length - 1);
            this.mountBackdrop(route, def, view.root);
            this.trackVisible(route, def);
            view.openParams = params ?? view.openParams;
            view.root.active = true;
            view.onShow(view.openParams);
            return existing.view;
        }

        // main 层互斥：开新的关旧的
        if (def.layer === 'main' && this.currentMain && this.currentMain !== route) {
            this.close(this.currentMain);
        }

        const layerNode = this.layers.get(def.layer)!;
        const viewRoot = make(`ui:${route}`, layerNode);
        const t = viewRoot.getComponent(UITransform) ?? viewRoot.addComponent(UITransform);
        const lt = layerNode.getComponent(UITransform)!;
        t.setContentSize(lt.contentSize.width, lt.contentSize.height);

        // full 层垫不透明底（2026-12-01 模拟器实测：整层页面的行/卡多是透明面板，
        // 叠两层时下层页面内容直接从行间透出来，观感等同花屏）。
        // 「压暗下层」是遮罩（150 黑）的职责，「遮住下层」是这层底的职责，两者缺一不可。
        // 放在层节点上而不是 viewRoot 里：不少页面 render 时会 clear(this.root)，
        // 垫底若是 viewRoot 的子节点会被顺手删掉（bg 托管在 UIManager，随 close 销毁）。
        this.mountBackdrop(route, def, viewRoot);

        const view = def.build(viewRoot, params ?? null);
        if (!view.root) {
            view.attachRoot(viewRoot);
        }
        view.openParams = params ?? null;
        view.init(params ?? null);

        const inst: ViewInst = { route, def, view, hidden: false };
        this.opened.set(route, inst);
        this.trackVisible(route, def);
        return view;
    }

    private trackVisible(route: string, def: ViewDef): void {
        if (def.layer === 'main') {
            this.currentMain = route;
        }
        if (def.layer === 'full' || def.layer === 'popup') {
            this.stack.push(route);
        }
    }

    private mountBackdrop(route: string, def: ViewDef, viewRoot: Node): void {
        const layer = this.layers.get(def.layer)!;
        if (def.layer === 'full') {
            const size = layer.getComponent(UITransform)!.contentSize;
            const bg = rect(layer, size.width, size.height, Palette.bg, 0, 0, `bg:${route}`);
            bg.setSiblingIndex(viewRoot.getSiblingIndex());
            bg.addComponent(BlockInputEvents);
            this.bgs.set(route, bg);
        }
        if (def.modal) this.showMask(route, layer, viewRoot.getSiblingIndex());
    }

    close(route: string): void {
        const inst = this.opened.get(route);
        if (!inst) {
            return;
        }
        const cache = inst.def.cache ?? 'none';
        this.opened.delete(route);
        this.stack = this.stack.filter((r) => r !== route);
        this.hideMask(route);
        const bg = this.bgs.get(route);
        if (bg && bg.isValid) {
            bg.destroy();
        }
        this.bgs.delete(route);

        if (inst.def.layer === 'main' && this.currentMain === route) {
            this.currentMain = null;
        }
        if (cache === 'visible') {
            inst.hidden = true;
            inst.view.onHide();
            inst.view.root.active = false;
            this.opened.set(route, inst); // 留在表里等复显
        } else if (cache === 'always') {
            inst.hidden = true;
            inst.view.onHide();
            inst.view.root.active = false;
            this.opened.set(route, inst);
        } else {
            inst.view.destroy();
        }
    }

    /** 关闭最上层功能页/弹窗（安卓返回键）。返回是否消费了（还有可关的）。 */
    closeTop(): boolean {
        const top = this.stack[this.stack.length - 1];
        if (!top) {
            return false;
        }
        this.close(top);
        const route = this.stack[this.stack.length - 1] ?? this.currentMain;
        const revealed = route ? this.getOpened(route) : undefined;
        revealed?.onShow(revealed.openParams);
        return true;
    }

    getOpened(route: string): UIBase | undefined {
        const inst = this.opened.get(route);
        return inst && !inst.hidden ? inst.view : undefined;
    }

    /** Toast：tip 层自动 2s 销毁（对象池 P1 再做）。 */
    toast(msg: string): void {
        const layer = this.layers.get('tip');
        if (!layer) {
            console.warn('[UI] toast 需要先 init：', msg);
            return;
        }
        const n = roundRect(layer, 520, 76, Radius.button, ThemeColors.toastBg, 0, 180, `toast:${msg}`);
        n.addComponent(BlockInputEvents);
        label(n, msg, 24, ThemeColors.white);
        setTimeout(() => {
            if (n.isValid) {
                n.destroy();
            }
        }, 2000);
    }

    private showMask(route: string, layerNode: Node, belowSibling: number): void {
        const mask = make(`mask:${route}`, layerNode);
        mask.setSiblingIndex(belowSibling);
        const t = mask.getComponent(UITransform) ?? mask.addComponent(UITransform);
        const lt = layerNode.getComponent(UITransform)!;
        const maskH = Math.max(lt.contentSize.height, 2400);
        t.setContentSize(lt.contentSize.width, maskH);
        rect(mask, lt.contentSize.width, maskH, ThemeColors.modalMask);
        mask.addComponent(BlockInputEvents);
        mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.closeTop();
        });
        this.masks.set(route, mask);
    }

    private hideMask(route: string): void {
        const mask = this.masks.get(route);
        if (mask && mask.isValid) {
            mask.destroy();
        }
        this.masks.delete(route);
    }
}

export const uiManager = new UIManagerImpl();
