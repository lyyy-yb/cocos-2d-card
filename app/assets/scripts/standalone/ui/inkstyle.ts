import { Color, EventTouch, Graphics, Label, Node, SpriteFrame } from 'cc';
import { attachSprite } from '../../core/AssetRepo';
import { finishScrollTouch, iconGlyph, label, labelLeft, make, Radius, roundRect, scrollGesture } from '../../ui/Ui';

/**
 * 主城视觉语言（2026-12-12）。
 *
 * <p>首页那一轮把观感定成了「暖墨描金 + 厚涂国风原画」：深墨色的底、
 * 细金描边、米白与暖金的字。这套语言此前只活在一张主城底图上，
 * 武将、编队、武将详情三页还是冷蓝灰的旧色板，两处并排看像两个游戏。
 *
 * <p>这里把这套语言抽成可复用的构件：三页共用同一份配色与同一套框线，
 * 以后再改观感只改这一处。控件都自绘，不用 ui bundle 的旧素材——
 * 那批素材是冷蓝黑底，叠上去就把暖墨盖掉了。
 *
 * <p>配色取自主城首页实跑（CityView 的 INK / PAPER 两色）：
 * 墨底 47,43,35，宣纸字 251,228,176，描金 214,178,106。
 */

/** 主城色板：暖墨底、宣纸字、描金、朱印。 */
export const Ink = {
    /** 面板墨底（与主城 INK 同色）。 */
    panel: new Color(47, 43, 35, 255),
    /** 更深一层的底：卡片内嵌区、标题栏。 */
    deep: new Color(28, 25, 20, 255),
    /** 宣纸白：正文与标题文字。 */
    paper: new Color(251, 228, 176, 255),
    /** 描金：框线、强调字。 */
    gold: new Color(214, 178, 106, 255),
    /** 暗金：次级描边、分隔线。 */
    goldDim: new Color(150, 120, 64, 255),
    /** 朱印红：主操作、警示。 */
    vermilion: new Color(143, 49, 38, 255),
    /** 青玉：正向状态。 */
    jade: new Color(111, 191, 115, 255),
    /** 深色卡片上的缺口及损失。 */
    loss: new Color(255, 146, 122, 255),
    /** 灰墨：次要说明文字。 */
    dim: new Color(184, 174, 152, 255),
    /** 更淡的灰墨：三级说明。 */
    faint: new Color(140, 132, 116, 255),
} as const;

/**
 * 描金面板：暖墨底 + 金色细描边。
 *
 * <p>用圆角而不是直角：主城的框线（牌匾、资源条）都是圆角带描金，
 * 直角矩形与首页并排看会明显跳。
 */
export function inkPanel(
    parent: Node,
    w: number,
    h: number,
    x = 0,
    y = 0,
    name = 'ink-panel',
): Node {
    const n = roundRect(parent, w, h, Radius.card, Ink.panel, x, y, name);
    const g = n.getComponent(Graphics)!;
    g.lineWidth = 2;
    g.strokeColor = Ink.goldDim;
    g.roundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, Radius.card - 1);
    g.stroke();
    return n;
}

/**
 * 描金内框：面板里的分区底。
 *
 * <p>比 {@link inkPanel} 更暗、描边更细，用来在面板里再分一层，
 * 免得整页都是同一块墨底、层级糊在一起。
 */
export function inkInset(
    parent: Node,
    w: number,
    h: number,
    x = 0,
    y = 0,
    name = 'ink-inset',
): Node {
    const n = roundRect(parent, w, h, Radius.chip, Ink.deep, x, y, name);
    const g = n.getComponent(Graphics)!;
    g.lineWidth = 1;
    g.strokeColor = Ink.goldDim;
    g.roundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, Radius.chip - 1);
    g.stroke();
    return n;
}

/**
 * 描金按钮。
 *
 * <p>两种形态：
 * - primary：朱印底 + 宣纸字，对应「确认编队」「招募」这类主动作；
 * - normal：墨底 + 金描边 + 暖金字，对应次级动作。
 *
 * <p>点击走 TOUCH_END 并吞掉冒泡，和 Ui.ts 的 button 一个口径：
 * 拖动列表时松手落在按钮上不该把按钮点下去。
 */
export function inkButton(
    parent: Node,
    text: string,
    w: number,
    h: number,
    x: number,
    y: number,
    onClick: () => void,
    variant: 'primary' | 'normal' = 'normal',
    fontSize = 22,
): Node {
    const primary = variant === 'primary';
    const n = roundRect(parent, w, h, Radius.button, primary ? Ink.vermilion : Ink.panel, x, y,
        'ink-btn:' + text);
    const g = n.getComponent(Graphics)!;
    g.lineWidth = 2;
    g.strokeColor = primary ? Ink.gold : Ink.goldDim;
    g.roundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, Radius.button - 1);
    g.stroke();
    label(n, text, fontSize, primary ? Ink.paper : Ink.gold);
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        inkTap(e, onClick);
    });
    return n;
}

/**
 * 描金页签：墨底 + 金描边，选中态换成朱印底。
 *
 * <p>选中态不靠颜色单编码：底色换朱印，字也换成宣纸，
 * 加上底部一道金条，三重区分，色弱玩家也能分辨当前在哪一页。
 */
export function inkTab(
    parent: Node,
    text: string,
    active: boolean,
    w: number,
    h: number,
    x: number,
    y: number,
    onClick: () => void,
    fontSize = 22,
): Node {
    const n = roundRect(parent, w, h, Radius.chip, active ? Ink.vermilion : Ink.deep, x, y,
        'ink-tab:' + text);
    const g = n.getComponent(Graphics)!;
    g.lineWidth = 2;
    g.strokeColor = active ? Ink.gold : Ink.goldDim;
    g.roundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, Radius.chip - 1);
    g.stroke();
    if (active) {
        // 选中态底部金条：与主城底栏「当前页」的高亮方式一致。
        const bar = make('ink-tab-bar', n, w - 40, 4, 0, -h / 2 + 5);
        const bg = bar.addComponent(Graphics);
        bg.fillColor = Ink.gold;
        bg.rect(-(w - 40) / 2, -2, w - 40, 4);
        bg.fill();
    }
    label(n, text, fontSize, active ? Ink.paper : Ink.gold);
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        inkTap(e, onClick);
    });
    return n;
}

/**
 * 分区标题：金字 + 一道短金线。
 *
 * <p>替代原来直接甩一行 label 的写法：主城的层级靠「名牌 + 描金」立起来，
 * 纯文字标题在这种底图上会显得轻飘。
 */
export function inkSectionTitle(
    parent: Node,
    text: string,
    x: number,
    y: number,
    fontSize = 26,
): void {
    labelLeft(parent, text, 420, fontSize, Ink.gold, x, y);
    const bar = make('ink-section-bar', parent, 56, 3, x + 4, y - fontSize);
    const g = bar.addComponent(Graphics);
    g.fillColor = Ink.goldDim;
    g.rect(-28, -1.5, 56, 3);
    g.fill();
}

/**
 * 名牌：竖排小字条，主城建筑牌的做法。
 *
 * <p>详情页的身份条用它：武将名竖排贴在立绘边，
 * 比横排更有「牌位」的国风感。
 */
export function inkPlaque(
    parent: Node,
    text: string,
    w: number,
    h: number,
    x = 0,
    y = 0,
    name = 'ink-plaque',
): Node {
    const n = roundRect(parent, w, h, Radius.chip, Ink.deep, x, y, name);
    const g = n.getComponent(Graphics)!;
    g.lineWidth = 2;
    g.strokeColor = Ink.gold;
    g.roundRect(-w / 2 + 1, -h / 2 + 1, w - 2, h - 2, Radius.chip - 1);
    g.stroke();
    // 竖排：逐字从上往下排，字号按牌宽定。
    const size = Math.min(30, w - 12);
    const step = size + 6;
    const startY = h / 2 - size;
    const chars = Array.from(text);
    chars.forEach((ch, i) => {
        label(n, ch, size, Ink.gold, 0, startY - i * step);
    });
    return n;
}

/**
 * 分隔线：暗金细线。
 *
 * <p>主城的分隔线是金色短线，不是整条灰线。
 */
export function inkDivider(parent: Node, w: number, x: number, y: number): void {
    const bar = make('ink-divider', parent, w, 2, x, y);
    const g = bar.addComponent(Graphics);
    g.fillColor = Ink.goldDim;
    g.rect(-w / 2, -1, w, 2);
    g.fill();
}

/**
 * 返回键：暖墨圆角方块 + 金色箭头。
 *
 * <p>不用 ui bundle 的 btn-normal（冷蓝黑底），也不沿用文字按钮——
 * 箭头是和其它功能页一致的肌肉记忆，只换底色与描边。
 */
export function inkBackButton(parent: Node, x: number, y: number, onClick: () => void): Node {
    const n = roundRect(parent, 76, 48, Radius.button, Ink.panel, x, y, 'btn:back');
    const g = n.getComponent(Graphics)!;
    g.lineWidth = 2;
    g.strokeColor = Ink.gold;
    g.roundRect(-37, -23, 74, 46, Radius.button - 1);
    g.stroke();
    iconGlyph(n, 'back', -10, 0, 28, Ink.gold);
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        inkTap(e, onClick);
    });
    return n;
}

/**
 * 居中文字：定宽 + 居中 + 超长缩字号。
 *
 * <p>数值列用它：直接用 label 的宽度是 0，长数字（「战力 12345」）
 * 会顶出格子里，体检器会报「文字顶出卡片」。
 */
export function inkCenterText(
    parent: Node,
    text: string,
    width: number,
    size: number,
    color: Color,
    x: number,
    y: number,
): Label {
    const lineH = size + 8;
    const n = make('ink-center-text', parent, width, lineH, x, y);
    const l = n.addComponent(Label);
    l.string = text;
    l.fontSize = size;
    l.lineHeight = size + 6;
    l.color = color;
    l.horizontalAlign = Label.HorizontalAlign.CENTER;
    l.verticalAlign = Label.VerticalAlign.CENTER;
    l.overflow = Label.Overflow.SHRINK;
    return l;
}

/**
 * 立绘：完整显示、比例不变形。
 *
 * <p>取 contain（整张放进框里，多余处留白），不裁切也不拉伸——
 * 玩家看到的就是画师画的那张全身像。
 */
export function inkFigure(
    parent: Node,
    frame: SpriteFrame,
    boxW: number,
    boxH: number,
    x = 0,
    y = 0,
    name = 'ink-figure',
): Node {
    const size = frame.originalSize;
    const scale = Math.min(boxW / Math.max(1, size.width), boxH / Math.max(1, size.height));
    const w = Math.round(size.width * scale);
    const h = Math.round(size.height * scale);
    return attachSprite(parent, frame, w, h, name, x, y);
}

/**
 * 属性条：四项读数（生命 / 攻击 / 防御 / 速度）。
 *
 * <p>数字与名称分行写，名字用灰墨、数字用宣纸白——
 * 数值才跳得出来。
 */
export function inkStatStrip(
    parent: Node,
    names: string[],
    values: string[],
    y: number,
    width = 690,
): void {
    const box = inkInset(parent, width, 78, 0, y, 'ink-stats');
    const cellW = width / names.length;
    names.forEach((name, i) => {
        const cx = -width / 2 + cellW * (i + 0.5);
        inkCenterText(box, name, cellW - 12, 19, Ink.dim, cx, 20);
        inkCenterText(box, values[i] ?? '', cellW - 12, 24, Ink.paper, cx, -14);
        if (i > 0) {
            const line = make('ink-stat-divider', box, 1, 40, cx - cellW / 2, 0);
            const g = line.addComponent(Graphics);
            g.fillColor = Ink.goldDim;
            g.rect(-0.5, -20, 1, 40);
            g.fill();
        }
    });
}
/**
 * 点击手势抑制：拖动列表时松手落在按钮上不该把按钮点下去。
 *
 * <p>与 Ui.ts 的 button 同一个口径：先结算全局手势状态，
 * 本次触摸刚拖过就把这次点击作废。
 */
function inkTap(e: EventTouch, onClick: () => void): void {
    finishScrollTouch(e.getID());
    if (scrollGesture.suppressId === e.getID()) {
        return;
    }
    onClick();
}
