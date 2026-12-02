import { Color, EventTouch, Graphics, Label, Layers, Node, UITransform, Vec3 } from 'cc';

/**
 * 占位 UI 工具（决策 #9：MVP 全占位资源——色块 + 文字）。
 *
 * <p>所有节点都挂在 UI_2D 层：代码 new 出来的节点默认在 DEFAULT 层，
 * UI 相机看不见，表现为"界面一片空白但不报错"。所以一律经由 {@link make} 创建。
 *
 * <p>美术就绪后按同名资源替换：界面结构不变，只把色块换成 Sprite。
 */
export const Palette = {
    bg: new Color(24, 26, 33, 255),
    panel: new Color(38, 42, 54, 255),
    panelLight: new Color(56, 62, 78, 255),
    accent: new Color(196, 52, 46, 255),
    gold: new Color(222, 178, 84, 255),
    text: new Color(236, 236, 236, 255),
    dim: new Color(140, 146, 160, 255),
    hp: new Color(86, 186, 98, 255),
    hpEnemy: new Color(214, 86, 74, 255),
    heal: new Color(110, 230, 120, 255),
    crit: new Color(255, 120, 60, 255),
    dead: new Color(70, 70, 76, 255),
};

/** 阵营色：占位卡面按阵营上色，玩家一眼能看出"凑没凑齐蜀"。 */
export const CampColor: Record<string, Color> = {
    WEI: new Color(52, 98, 176, 255),
    SHU: new Color(170, 58, 52, 255),
    WU: new Color(48, 140, 82, 255),
    GOD: new Color(196, 160, 58, 255),
    DEMON: new Color(110, 58, 150, 255),
};

/**
 * 五档资质边框色（下标 = tier-1）：三流灰、二流青绿、一流蓝、绝世紫、封神金。
 * 卡片用边框区分资质，文字介绍移到详情页，手机窄屏一眼可辨且不挤占文本宽度。
 */
export const AptitudeColor: Color[] = [
    new Color(150, 156, 168, 255),
    new Color(96, 196, 112, 255),
    new Color(78, 148, 226, 255),
    new Color(168, 104, 220, 255),
    new Color(238, 190, 88, 255),
];

export function make(name: string, parent?: Node, w = 0, h = 0, x = 0, y = 0): Node {
    const n = new Node(name);
    n.layer = Layers.Enum.UI_2D;
    const t = n.addComponent(UITransform);
    t.setContentSize(w, h);
    n.setPosition(new Vec3(x, y, 0));
    if (parent) {
        parent.addChild(n);
    }
    return n;
}

/** 纯色矩形。返回节点；改色用 {@link fillRect}。 */
export function rect(parent: Node, w: number, h: number, color: Color, x = 0, y = 0, name = 'rect'): Node {
    const n = make(name, parent, w, h, x, y);
    n.addComponent(Graphics);
    fillRect(n, color);
    return n;
}

export function fillRect(n: Node, color: Color, w?: number): void {
    const g = n.getComponent(Graphics);
    const t = n.getComponent(UITransform);
    if (!g || !t) {
        return;
    }
    const width = w ?? t.width;
    g.clear();
    g.fillColor = color;
    g.rect(-t.width / 2, -t.height / 2, width, t.height);
    g.fill();
}

export function label(parent: Node, text: string, size = 28, color = Palette.text, x = 0, y = 0): Label {
    const n = make('label', parent, 0, 0, x, y);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = size + 6;
    l.color = color;
    return l;
}

/**
 * 左对齐文本：给定宽度与左边界 x，文字从 x 向右排布，超出宽度自动缩字号。
 * 修复手机窄屏用负坐标模拟左对齐导致长文本溢出屏幕被裁切的问题。
 */
export function labelLeft(parent: Node, text: string, width: number, size: number, color: Color,
                          x: number, y: number): Label {
    // 高度必须给到行高：SHRINK 会把文字缩放到 contentSize 内，高度为 0 时字被缩到不可见。
    const lineH = size + 8;
    const n = make('label-left', parent, width, lineH, x + width / 2, y);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = size + 6;
    l.color = color;
    l.horizontalAlign = Label.HorizontalAlign.LEFT;
    l.verticalAlign = Label.VerticalAlign.CENTER;
    l.overflow = Label.Overflow.SHRINK;
    return l;
}

/** 描边框：给卡片按资质上色，线宽可控，色块底仍保留。 */
export function outline(parent: Node, w: number, h: number, color: Color, lineWidth = 4,
                        x = 0, y = 0, name = 'outline'): Node {
    const n = make(name, parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    g.lineWidth = lineWidth;
    g.strokeColor = color;
    g.rect(-w / 2, -h / 2, w, h);
    g.stroke();
    return n;
}

/** 色块按钮。点击用 TOUCH_END，避免拖动列表时误触发 TOUCH_START。 */
export function button(parent: Node, text: string, w: number, h: number, x: number, y: number,
                       onClick: () => void, color = Palette.panelLight, fontSize = 28): Node {
    const n = rect(parent, w, h, color, x, y, `btn:${text}`);
    label(n, text, fontSize);
    // 吞掉事件：按钮放在可点的行上（如关卡行里的「扫荡」）时，点按钮不能同时触发行本身
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        onClick();
    });
    return n;
}

/** 清空某节点下的全部子节点（切换界面 / 刷新列表用）。 */
export function clear(n: Node): void {
    for (const c of n.children.slice()) {
        // 先摘除再销毁：destroy 帧末生效，窗口期内残留节点会让引擎
        // 事件重挂（reattach）扫到半销毁组件崩 null.length（败局战斗实测）。
        c.removeFromParent();
        c.destroy();
    }
}
