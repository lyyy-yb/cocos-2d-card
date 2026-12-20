import { Color, EventTouch, Graphics, Label, Layers, Node, UITransform, Vec3 } from 'cc';
import { registerPaletteSync, setColor, ThemeColors } from './framework/Theme';

/**
 * 明暗自适应 · 无边线色块视觉色板（v3）：
 * 浅色「月白青瓷」与深色「墨青夜瓷」随微信主题自动切换，全部以圆角色块分层，告别锯齿细边线。
 */
export const Palette = {
    ink: new Color(221, 233, 229, 255),
    silk: new Color(255, 255, 255, 255),
    silkLight: new Color(231, 240, 237, 255),
    gold: new Color(164, 108, 28, 255),
    goldDim: new Color(154, 182, 176, 255),
    vermilion: new Color(201, 74, 61, 255),
    text: new Color(28, 42, 44, 255),
    dim: new Color(84, 106, 105, 255),
    faint: new Color(128, 148, 146, 255),
    jade: new Color(36, 128, 114, 255),
    azure: new Color(40, 112, 186, 255),
    purple: new Color(126, 66, 184, 255),
    crit: new Color(196, 106, 28, 255),
    // 语义别名
    bg: new Color(227, 236, 233, 255),
    panel: new Color(255, 255, 255, 255),
    panelLight: new Color(231, 240, 237, 255),
    accent: new Color(201, 74, 61, 255),
    hp: new Color(38, 146, 98, 255),
    hpEnemy: new Color(204, 62, 54, 255),
    heal: new Color(34, 134, 92, 255),
    dead: new Color(154, 166, 164, 255),
};

/** 字号阶（设计分辨率 750 宽）；行高 = 字号 + 8，与现有 labelLeft 一致。 */
export const FontSize = { H1: 34, H2: 26, H3: 22, S: 19, XS: 17 } as const;

/** 圆角阶。 */
export const Radius = { card: 12, button: 10, chip: 6, avatar: 8, sheet: 20 } as const;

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
    new Color(98, 116, 114, 255),
    new Color(36, 138, 94, 255),
    new Color(40, 112, 186, 255),
    new Color(128, 66, 186, 255),
    new Color(186, 122, 22, 255),
];

registerPaletteSync((resolved) => {
    const dark = resolved === 'dark';
    setColor(Palette.ink, dark ? 20 : 221, dark ? 31 : 233, dark ? 35 : 229, 255);
    setColor(Palette.silk, dark ? 27 : 255, dark ? 41 : 255, dark ? 46 : 255, 255);
    setColor(Palette.silkLight, dark ? 38 : 231, dark ? 57 : 240, dark ? 63 : 237, 255);
    setColor(Palette.gold, dark ? 229 : 164, dark ? 184 : 108, dark ? 105 : 28, 255);
    setColor(Palette.goldDim, dark ? 78 : 154, dark ? 108 : 182, dark ? 110 : 176, 255);
    setColor(Palette.vermilion, dark ? 217 : 201, dark ? 85 : 74, dark ? 72 : 61, 255);
    setColor(Palette.text, dark ? 235 : 28, dark ? 243 : 42, dark ? 241 : 44, 255);
    setColor(Palette.dim, dark ? 154 : 84, dark ? 179 : 106, dark ? 176 : 105, 255);
    setColor(Palette.faint, dark ? 107 : 128, dark ? 132 : 148, dark ? 130 : 146, 255);
    setColor(Palette.jade, dark ? 92 : 36, dark ? 196 : 128, dark ? 184 : 114, 255);
    setColor(Palette.azure, dark ? 96 : 40, dark ? 176 : 112, dark ? 255 : 186, 255);
    setColor(Palette.purple, dark ? 186 : 126, dark ? 128 : 66, dark ? 255 : 184, 255);
    setColor(Palette.crit, dark ? 242 : 196, dark ? 168 : 106, dark ? 76 : 28, 255);
    setColor(Palette.bg, dark ? 15 : 227, dark ? 24 : 236, dark ? 27 : 233, 255);
    setColor(Palette.panel, dark ? 27 : 255, dark ? 41 : 255, dark ? 46 : 255, 255);
    setColor(Palette.panelLight, dark ? 38 : 231, dark ? 57 : 240, dark ? 63 : 237, 255);
    setColor(Palette.accent, dark ? 217 : 201, dark ? 85 : 74, dark ? 72 : 61, 255);
    setColor(Palette.hp, dark ? 69 : 38, dark ? 196 : 146, dark ? 141 : 98, 255);
    setColor(Palette.hpEnemy, dark ? 236 : 204, dark ? 101 : 62, dark ? 92 : 54, 255);
    setColor(Palette.heal, dark ? 69 : 34, dark ? 196 : 134, dark ? 141 : 92, 255);
    setColor(Palette.dead, dark ? 108 : 154, dark ? 124 : 166, dark ? 124 : 164, 255);

    setColor(AptitudeColor[0], dark ? 158 : 96, dark ? 178 : 114, dark ? 176 : 112, 255);
    setColor(AptitudeColor[1], dark ? 76 : 36, dark ? 199 : 138, dark ? 146 : 94, 255);
    setColor(AptitudeColor[2], dark ? 90 : 40, dark ? 174 : 112, dark ? 255 : 186, 255);
    setColor(AptitudeColor[3], dark ? 184 : 128, dark ? 124 : 66, dark ? 255 : 186, 255);
    setColor(AptitudeColor[4], dark ? 240 : 186, dark ? 185 : 122, dark ? 84 : 22, 255);
});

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

/** 纯色矩形；卡片尺寸色块自动升级为无边线圆角轻投影卡片，靠色阶区分层次。 */
export function rect(parent: Node, w: number, h: number, color: Color, x = 0, y = 0, name = 'rect'): Node {
    const n = make(name, parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    const isCard = (color === Palette.panel || color === Palette.panelLight || color === Palette.silk || color === Palette.silkLight)
        && w >= 180 && w <= 724 && h >= 44;
    if (isCard) {
        g.fillColor = ThemeColors.cardShadow;
        g.roundRect(-w / 2, -h / 2 - 2, w, h, Radius.card);
        g.fill();
        g.fillColor = color;
        g.roundRect(-w / 2, -h / 2, w, h, Radius.card);
        g.fill();
        return n;
    }
    fillRect(n, color);
    return n;
}

/** 圆角矩形。用于卡片 / 按钮 / 标签，替代直角色块。 */
export function roundRect(
    parent: Node, w: number, h: number, radius: number, color: Color, x = 0, y = 0, name = 'round-rect',
): Node {
    const n = make(name, parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    g.fillColor = color;
    g.roundRect(-w / 2, -h / 2, w, h, radius);
    g.fill();
    return n;
}

/** 无边线圆角面板：纯净卡片色块 + 轻投影，不画细边线。 */
export function panel(parent: Node, w: number, h: number, x = 0, y = 0, name = 'panel'): Node {
    const n = make(name, parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    g.fillColor = ThemeColors.cardShadow;
    g.roundRect(-w / 2, -h / 2 - 2, w, h, Radius.card);
    g.fill();
    g.fillColor = Palette.silk;
    g.roundRect(-w / 2, -h / 2, w, h, Radius.card);
    g.fill();
    return n;
}

/** 卡片左侧语义色条（4px），用于资质 / 品质 / 状态，不靠整圈描边区分。 */
export function accentBar(
    parent: Node, w: number, h: number, color: Color, x = 0, y = 0, name = 'accent-bar',
): Node {
    const bar = make(name, parent, 6, h - 16, x - w / 2 + 10, y);
    const g = bar.addComponent(Graphics);
    g.fillColor = color;
    g.roundRect(-3, -(h - 16) / 2, 6, h - 16, 3);
    g.fill();
    return bar;
}

/** 小胶囊标签：圆角 6，底色 + 文字，替代散落的灰色小 label。 */
export function chip(
    parent: Node, text: string, x: number, y: number,
    opts: { color?: Color; textColor?: Color; size?: number; width?: number } = {},
): Node {
    const size = opts.size ?? FontSize.XS;
    const w = opts.width ?? Math.max(60, text.length * size + 20);
    const box = roundRect(parent, w, 30, Radius.chip, opts.color ?? Palette.silkLight, x, y, `chip:${text}`);
    const l = label(box, text, size, opts.textColor ?? Palette.gold);
    l.node.setPosition(0, 0);
    return box;
}

/** 1px 暗金分隔线。 */
export function divider(parent: Node, w: number, x: number, y: number): Node {
    const n = make('divider', parent, w, 2, x, y);
    const g = n.addComponent(Graphics);
    g.fillColor = Palette.goldDim;
    g.rect(-w / 2, -1, w, 2);
    g.fill();
    return n;
}

/** 程序化矢量图标：不依赖美术资源，线宽统一 3px。 */
export function iconGlyph(
    parent: Node, kind: string, x: number, y: number, size = 32, color = Palette.gold,
): Node {
    const n = make(`icon:${kind}`, parent, size, size, x, y);
    const g = n.addComponent(Graphics);
    g.lineWidth = 3;
    g.strokeColor = color;
    const s = size / 2;
    switch (kind) {
        case 'silver': // 铜钱：外圆 + 方孔
            g.circle(0, 0, s - 3); g.stroke();
            g.rect(-s / 3, -s / 3, (2 * s) / 3, (2 * s) / 3); g.stroke();
            break;
        case 'food': // 麦穗：中轴 + 三对叶
            g.moveTo(0, -s + 3); g.lineTo(0, s - 3); g.stroke();
            for (let i = 0; i < 3; i += 1) {
                const yy = -s + 6 + i * (s - 6);
                g.moveTo(0, yy); g.lineTo(-s * 0.6, yy + 4); g.stroke();
                g.moveTo(0, yy); g.lineTo(s * 0.6, yy + 4); g.stroke();
            }
            break;
        case 'wood': // 木纹：竖干 + 两道年轮
            g.moveTo(-s * 0.4, -s + 3); g.lineTo(-s * 0.4, s - 3); g.stroke();
            g.moveTo(s * 0.4, -s + 3); g.lineTo(s * 0.4, s - 3); g.stroke();
            g.moveTo(-s * 0.4, -s * 0.2); g.lineTo(s * 0.4, -s * 0.2); g.stroke();
            break;
        case 'iron': // 矿块：菱形 + 内切
            g.moveTo(0, -s + 3); g.lineTo(s - 3, 0); g.lineTo(0, s - 3);
            g.lineTo(-s + 3, 0); g.close(); g.stroke();
            break;
        case 'blueprint': // 残页：缺角矩形 + 折线
            g.moveTo(-s + 4, -s + 3); g.lineTo(s - 6, -s + 3); g.lineTo(s - 3, -s + 7);
            g.lineTo(s - 3, s - 3); g.lineTo(-s + 3, s - 3); g.close(); g.stroke();
            g.moveTo(-s + 8, -s / 3); g.lineTo(s - 8, -s / 3); g.stroke();
            break;
        case 'manor': // 庄园：屋檐 + 门
            g.moveTo(-s + 2, -s * 0.1); g.lineTo(0, -s + 2); g.lineTo(s - 2, -s * 0.1);
            g.moveTo(-s + 4, -s * 0.1); g.lineTo(-s + 4, s - 3); g.lineTo(s - 4, s - 3);
            g.lineTo(s - 4, -s * 0.1); g.stroke();
            break;
        case 'tavern': // 酒馆：酒旗 + 酒碗
            g.moveTo(-s * 0.6, -s + 3); g.lineTo(-s * 0.6, s - 3); g.stroke();
            g.moveTo(-s * 0.6, -s + 3); g.lineTo(s * 0.5, -s + 6); g.lineTo(s * 0.5, s * 0.2); g.stroke();
            g.moveTo(s * 0.1, s * 0.3); g.lineTo(s * 0.8, s * 0.3);
            g.lineTo(s * 0.65, s - 3); g.lineTo(s * 0.25, s - 3); g.close(); g.stroke();
            break;
        case 'workshop': // 工坊：锤与砧
            g.moveTo(-s * 0.7, -s * 0.6); g.lineTo(s * 0.2, s * 0.1); g.stroke();
            g.moveTo(-s + 3, s * 0.4); g.lineTo(s - 3, s * 0.4);
            g.moveTo(-s * 0.5, s * 0.4); g.lineTo(-s * 0.3, s - 3);
            g.lineTo(s * 0.3, s - 3); g.lineTo(s * 0.5, s * 0.4); g.stroke();
            break;
        case 'warehouse': // 仓库：粮仓
            g.moveTo(-s + 3, -s * 0.3); g.lineTo(0, -s + 3); g.lineTo(s - 3, -s * 0.3);
            g.lineTo(s - 3, s - 3); g.lineTo(-s + 3, s - 3); g.close(); g.stroke();
            g.moveTo(-s + 3, s * 0.2); g.lineTo(s - 3, s * 0.2); g.stroke();
            break;
        case 'formation': // 编队：三列方阵
            for (let col = -1; col <= 1; col += 1) {
                for (let row = -1; row <= 1; row += 1) {
                    g.rect(col * s * 0.65 - 3, row * s * 0.65 - 3, 6, 6); g.stroke();
                }
            }
            break;
        case 'quest': // 任务：卷轴 + 勾
            g.moveTo(-s + 3, -s + 3); g.lineTo(s - 3, -s + 3);
            g.lineTo(s - 3, s - 5); g.lineTo(-s + 3, s - 5); g.close(); g.stroke();
            g.moveTo(-s * 0.4, 0); g.lineTo(-s * 0.1, s * 0.35); g.lineTo(s * 0.5, -s * 0.4); g.stroke();
            break;
        case 'recover': // 恢复：十字
            g.moveTo(-s * 0.25, -s + 3); g.lineTo(s * 0.25, -s + 3);
            g.lineTo(s * 0.25, -s * 0.25); g.lineTo(s - 3, -s * 0.25);
            g.lineTo(s - 3, s * 0.25); g.lineTo(s * 0.25, s * 0.25);
            g.lineTo(s * 0.25, s - 3); g.lineTo(-s * 0.25, s - 3);
            g.lineTo(-s * 0.25, s * 0.25); g.lineTo(-s + 3, s * 0.25);
            g.lineTo(-s + 3, -s * 0.25); g.lineTo(-s * 0.25, -s * 0.25); g.close(); g.stroke();
            break;
        case 'settings': // 设置：齿轮简化
            g.circle(0, 0, s * 0.45); g.stroke();
            for (let i = 0; i < 6; i += 1) {
                const a = (i * Math.PI) / 3;
                g.moveTo(Math.cos(a) * s * 0.5, Math.sin(a) * s * 0.5);
                g.lineTo(Math.cos(a) * (s - 2), Math.sin(a) * (s - 2)); g.stroke();
            }
            break;
        case 'explore': // 探索：指南针
            g.circle(0, 0, s - 3); g.stroke();
            g.moveTo(-s * 0.5, s * 0.5); g.lineTo(s * 0.5, -s * 0.5); g.stroke();
            g.moveTo(s * 0.5, -s * 0.5); g.lineTo(s * 0.1, -s * 0.4);
            g.lineTo(s * 0.4, -s * 0.1); g.close(); g.stroke();
            break;
        case 'tower': // 试炼塔： layered tower
            for (let i = 0; i < 3; i += 1) {
                const yy = -s + 4 + i * (s * 0.7);
                const ww = s - 2 - i * (s * 0.25);
                g.rect(-ww / 2, yy, ww, s * 0.45); g.stroke();
            }
            break;
        case 'back': // 返回箭头
            g.moveTo(s * 0.3, -s * 0.6); g.lineTo(-s * 0.3, 0); g.lineTo(s * 0.3, s * 0.6); g.stroke();
            break;
        default:
            g.circle(0, 0, s - 3); g.stroke();
    }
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

/** 右对齐文本：数值列用。x 为右边界。 */
export function labelRight(parent: Node, text: string, width: number, size: number, color: Color,
                           x: number, y: number): Label {
    const lineH = size + 8;
    const n = make('label-right', parent, width, lineH, x - width / 2, y);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = size + 6;
    l.color = color;
    l.horizontalAlign = Label.HorizontalAlign.RIGHT;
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

/**
 * 滚动手势的全局状态。
 *
 * <p>为什么放在框架层：拖动结束时手指可能正好落在按钮上。按钮的 TOUCH_END 会
 * `propagationStopped = true` 吞掉冒泡，滚动区收不到「触摸结束」，就会把这次拖动
 * 当成点击点下去（基线 §8.2：手势之间不许互相误触）。这里用一份全局状态，
 * 让按钮在真正执行前先问一句「这次触摸是不是刚拖过」。
 */
export const scrollGesture = {
    /** 正在拖动的触摸 id；-1 表示当前没有拖动。 */
    activeId: -1,
    /** 本次拖动是否已经越过阈值。 */
    moved: false,
    /** 最近一次「因为拖过而被作废」的触摸 id。 */
    suppressId: -1,
};

/**
 * 结束一次触摸：若这次触摸发生过拖动，就把这次点击作废。
 *
 * <p>幂等：按钮与滚动区可能各调一次，只有第一次生效。
 */
export function finishScrollTouch(id: number | null): void {
    if (id === null || scrollGesture.activeId !== id) {
        return;
    }
    scrollGesture.suppressId = scrollGesture.moved ? id : -1;
    scrollGesture.activeId = -1;
    scrollGesture.moved = false;
}

/** 无边线色块按钮：朱印/碧玉实心按钮配纯白字，次级按钮用青瓷色块配明暗自适应文字，彻底去除锯齿描边。 */
export function button(parent: Node, text: string, w: number, h: number, x: number, y: number,
                       onClick: () => void, color = Palette.panelLight, fontSize = 28): Node {
    const isSolid = color === Palette.vermilion || color === Palette.accent
        || color === Palette.heal || color === Palette.jade || color === Palette.hp
        || color === ThemeColors.tabActiveBg;
    const isCardButton = color === Palette.panel || color === Palette.silk;
    const fill = isSolid || isCardButton ? color : ThemeColors.btnNormalBg;
    const n = make(`btn:${text}`, parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    g.fillColor = ThemeColors.cardShadow;
    g.roundRect(-w / 2, -h / 2 - 2, w, h, isCardButton ? Radius.card : Radius.button);
    g.fill();
    g.fillColor = fill;
    g.roundRect(-w / 2, -h / 2, w, h, isCardButton ? Radius.card : Radius.button);
    g.fill();
    const textColor = isSolid ? ThemeColors.white : ThemeColors.btnNormalText;
    label(n, text, fontSize, textColor);
    // 固定页签在滚动视窗外，复用手指编号时不能继承上次拖动的点击抑制。
    n.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
        if (scrollGesture.suppressId === e.getID()) scrollGesture.suppressId = -1;
    });
    // 吞掉事件：按钮放在可点的行上（如关卡行里的「扫荡」）时，点按钮不能同时触发行本身
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        // 先结算手势状态（拖动刚结束时按钮不该被点下去），再决定要不要真的执行。
        finishScrollTouch(e.getID());
        if (scrollGesture.suppressId === e.getID()) {
            return;
        }
        onClick();
    });
    return n;
}

/**
 * 商业化轻国漫卡片壳：叠层微投影 + 可选品质描边光晕 + 顶角绶带/高光条。
 * 若传入 onClick，内置 scrollGesture 防误触，可直接作为大尺寸图卡/网格格子的交互容器。
 */
export function cardFrame(
    parent: Node,
    w: number,
    h: number,
    x = 0,
    y = 0,
    opts?: {
        fill?: Color;
        accent?: Color;
        radius?: number;
        topRibbon?: boolean;
        onClick?: () => void;
        name?: string;
    },
): Node {
    const r = opts?.radius ?? Radius.card;
    const n = make(opts?.name ?? 'card-frame', parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    g.fillColor = ThemeColors.cardShadow;
    g.roundRect(-w / 2, -h / 2 - 4, w, h, r + 1);
    g.fill();
    if (opts?.accent) {
        const ac = opts.accent;
        g.fillColor = new Color(ac.r, ac.g, ac.b, 42);
        g.roundRect(-w / 2 - 2, -h / 2 - 2, w + 4, h + 4, r + 2);
        g.fill();
    }
    g.fillColor = opts?.fill ?? ThemeColors.cardBg;
    g.roundRect(-w / 2, -h / 2, w, h, r);
    g.fill();
    if (opts?.accent) {
        const ac = opts.accent;
        g.lineWidth = 2;
        g.strokeColor = new Color(ac.r, ac.g, ac.b, 175);
        g.roundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, r);
        g.stroke();
        if (opts.topRibbon) {
            g.fillColor = new Color(ac.r, ac.g, ac.b, 225);
            g.roundRect(-w / 2 + 12, h / 2 - 6, Math.max(24, w - 24), 6, 3);
            g.fill();
        }
    }
    if (opts?.onClick) {
        const handler = opts.onClick;
        n.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            if (scrollGesture.suppressId === e.getID()) scrollGesture.suppressId = -1;
        });
        n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            finishScrollTouch(e.getID());
            if (scrollGesture.suppressId === e.getID()) return;
            handler();
        });
    }
    return n;
}

/**
 * 立绘/风景底图下方的渐隐半透明暗色铭牌区，用于衬托高对比白色标题与角标。
 */
export function bottomScrimBand(
    parent: Node,
    w: number,
    h: number,
    x = 0,
    y = 0,
    radius: number = Radius.avatar,
    name = 'bottom-scrim',
): Node {
    const n = make(name, parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    const featherH = Math.min(20, Math.floor(h * 0.45));
    g.fillColor = new Color(12, 20, 22, 88);
    g.roundRect(-w / 2, -h / 2 + Math.max(0, h - featherH - 4), w, featherH + 4, 4);
    g.fill();
    g.fillColor = new Color(12, 20, 22, 188);
    g.roundRect(-w / 2, -h / 2, w, Math.max(12, h - Math.floor(featherH * 0.45)), radius);
    g.fill();
    return n;
}

/**
 * 水平划屏手势（左滑下一页/下一位、右滑上一页/上一位），不干扰纵向滚动。
 */
export function swipeGesture(
    target: Node,
    opts: { onPrev?: () => void; onNext?: () => void; threshold?: number },
): void {
    const threshold = opts.threshold ?? 72;
    let startX = 0;
    let startY = 0;
    let activeId: number | null = null;
    target.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
        const pt = e.getUILocation();
        startX = pt.x;
        startY = pt.y;
        activeId = e.getID();
    });
    const end = (e: EventTouch) => {
        if (activeId === null || e.getID() !== activeId) return;
        activeId = null;
        const pt = e.getUILocation();
        const dx = pt.x - startX;
        const dy = pt.y - startY;
        if (Math.abs(dx) < threshold || Math.abs(dx) <= Math.abs(dy) * 1.35) return;
        if (dx < 0) opts.onNext?.();
        else opts.onPrev?.();
    };
    target.on(Node.EventType.TOUCH_END, end);
    target.on(Node.EventType.TOUCH_CANCEL, () => { activeId = null; });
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
