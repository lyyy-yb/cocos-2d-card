import { EventTouch, Graphics, Label, Node } from 'cc';
import { redDotTree } from '../../reddot/RedDotTree';
import { button, fillRect, label, Palette, rect } from '../Ui';
import { UIBase } from '../framework/UIBase';
import { uiManager, ViewDef } from '../framework/UIManager';
import { GCountDown, GList, gimage, GProgressBar, grichText, GTab, GToggle, RedDotView } from '../widgets/index';

/**
 * 0b-5 浏览器/Android 共用的灰模验收页：地址栏带 `?demo=ui` 时 Boot 直接进这里，
 * 不走登录/服务端。这样验收不依赖 0a 服务端进度，真机包也能用同一入口。
 *
 * 演示项：打开/关闭、main 互斥、full/popup 栈、模态遮罩、toast、红点、
 * 虚拟列表滚动、Tab/Toggle/Progress/CountDown/RichText/Image。
 */

class DemoMainView extends UIBase {
    private status!: Label;
    private dotValue = 2;

    init(): void {
        const root = this.root;
        rect(root, 750, 1334, Palette.bg);
        label(root, '0b-5 UI 框架验收', 38, Palette.gold, 0, 600);
        this.status = label(root, '状态：就绪', 24, Palette.dim, 0, 540);

        // 红点：绑定即回放；本地 +1 与服务端快照两种来源都演示
        const dotBox = rect(root, 200, 72, Palette.panelLight, 250, 460);
        label(dotBox, '邮件', 24, Palette.text, -30, 0);
        const dot = RedDotView.create(dotBox, 38, 80, 0);
        this.bindRedDot(dot, 'main.mail');
        button(root, '红点+1', 150, 64, -190, 460, () => {
            this.dotValue += 1;
            redDotTree.set('main.mail', this.dotValue);
        });
        button(root, '服务端快照=1', 200, 64, -20, 460, () => {
            redDotTree.applyServerState({ 'main.mail': 1 });
            this.dotValue = 1;
        });

        this.status.string = '状态：页签切换';
        grichText(root, '<color=#deae54>灰模</color> · 色块 + 文字，Prefab 化后接口不变', 660, 0, 395);

        const tab = GTab.create(root, ['邮件', '任务', '活动'], 640, 64, (i) => {
            this.status.string = `状态：页签 ${i + 1}`;
        });
        void tab;

        GToggle.create(root, '声音', -250, 275, (on) => {
            this.status.string = `状态：声音 ${on ? '开' : '关'}`;
        });

        const bar = GProgressBar.create(root, 300, 36, 180, 275);
        let progress = 0.66;
        bar.setProgress(progress);
        button(root, '+10%', 120, 56, 180, 215, () => {
            progress = Math.min(1, progress + 0.1);
            bar.setProgress(progress);
        });

        const cd = GCountDown.create(root, 0, 275, 24);
        cd.start(30, () => uiManager.toast('倒计时结束'));
        this.onCleanup(() => cd.stop());

        const list = new GList({
            width: 620,
            height: 330,
            itemHeight: 92,
            total: 60,
            render: (item, index) => renderItem(item, index),
        });
        list.node.setPosition(0, -45);
        root.addChild(list.node);
        list.node.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            const dy = e.getDelta().y;
            if (dy !== 0) {
                list.onScroll(-dy);
            }
        });
        button(root, '▲', 90, 60, -255, -280, () => list.onScroll(-92));
        button(root, '▼', 90, 60, -145, -280, () => list.onScroll(92));
        button(root, '跳到第40项', 180, 60, -10, -280, () => {
            list.showIndex(39);
            this.status.string = `状态：offset=${list.scrollOffset}`;
        });

        gimage(root, 120, 90, Palette.panelLight, 260, -280, 'IMG');

        button(root, '打开功能页', 210, 72, -230, -410, () => {
            uiManager.open('demo/full');
        });
        button(root, '打开弹窗', 210, 72, 0, -410, () => {
            uiManager.open('demo/popup');
        });
        button(root, 'Toast', 160, 72, 210, -410, () => uiManager.toast('这是一条 Tip 层 Toast'));
        button(root, '关闭本页(2s后重开)', 400, 72, 0, -520, () => {
            this.status.string = '状态：已关闭，2s 后复显';
            uiManager.close('demo/main');
            this.delay(2000, () => uiManager.open('demo/main'));
        }, Palette.accent);
    }
}

class DemoFullView extends UIBase {
    init(): void {
        rect(this.root, 750, 1334, Palette.panel);
        label(this.root, 'Full 层（按返回键/点按钮回退）', 30, Palette.gold, 0, 440);
        button(this.root, '关闭功能页', 320, 90, 0, 300, () => uiManager.closeTop(), Palette.accent);
        button(this.root, '再压一层', 320, 90, 0, 160, () => uiManager.open('demo/full2'));
    }
}

class DemoFull2View extends UIBase {
    init(): void {
        rect(this.root, 750, 1334, Palette.panelLight);
        label(this.root, 'Full 层第二页', 34, Palette.gold, 0, 420);
        button(this.root, 'closeTop 回退', 320, 90, 0, 260, () => uiManager.closeTop(), Palette.accent);
    }
}

class DemoPopupView extends UIBase {
    init(): void {
        rect(this.root, 620, 420, Palette.panel, 0, 0, 'popup-body');
        label(this.root, 'Popup 层（模态）', 32, Palette.gold, 0, 120);
        label(this.root, '点遮罩或下面按钮关闭', 24, Palette.text, 0, 30);
        button(this.root, '关闭弹窗', 280, 80, 0, -90, () => uiManager.closeTop(), Palette.accent);
    }
}

const DEFS: Record<string, ViewDef> = {
    'demo/main': { layer: 'main', cache: 'visible', build: (root) => newView(DemoMainView, root) },
    'demo/full': { layer: 'full', cache: 'none', build: (root) => newView(DemoFullView, root) },
    'demo/full2': { layer: 'full', cache: 'none', build: (root) => newView(DemoFull2View, root) },
    'demo/popup': { layer: 'popup', cache: 'none', modal: true, build: (root) => newView(DemoPopupView, root) },
};

type ViewCtor = new () => UIBase;

function newView(Ctor: ViewCtor, root: Node): UIBase {
    const view = new Ctor();
    view.attachRoot(root);
    return view;
}

function renderItem(item: Node, index: number): void {
    let text = item.getComponentInChildren(Label);
    if (!text) {
        const bg = rect(item, 620, 88, Palette.panelLight);
        bg.name = 'item-bg';
        text = label(item, '', 26);
    }
    text.string = `第 ${index + 1} 项`;
    const bgNode = item.children.find((c) => c.getComponent(Graphics));
    if (bgNode) {
        fillRect(bgNode, index % 2 === 0 ? Palette.panelLight : Palette.panel);
    }
}

/** Boot 检测到 ?demo=ui 时调用。重复调用会抛错（路由重复注册），正常启动只调一次。 */
export function installUiDemo(root: Node): void {
    redDotTree.applyServerState({ 'main.mail': 2 });
    for (const [route, def] of Object.entries(DEFS)) {
        uiManager.register(route, def);
    }
    uiManager.init(root);
    uiManager.open('demo/main');
}
