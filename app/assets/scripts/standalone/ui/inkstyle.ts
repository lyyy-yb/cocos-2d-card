import { Color, EventTouch, Graphics, Label, Node, SpriteFrame } from 'cc';
import { attachSprite } from '../../core/AssetRepo';
import { registerPaletteSync, setColor, ThemeColors } from '../../ui/framework/Theme';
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

/** 明暗自适应青瓷色板（v3）：浅色「月白青瓷」↔ 深色「墨青夜瓷」，纯色块分层，零细边线。 */
export const Ink = {
    /** 主卡片表面色块。 */
    panel: new Color(255, 255, 255, 255),
    /** 次级内嵌色块、未选页签底。 */
    deep: new Color(231, 240, 237, 255),
    /** 主正文与标题字色。 */
    paper: new Color(28, 42, 44, 255),
    /** 碧玉青强调字色。 */
    gold: new Color(31, 110, 104, 255),
    /** 低饱和分隔色块。 */
    goldDim: new Color(156, 184, 178, 255),
    /** 丹砂朱印：主操作按钮。 */
    vermilion: new Color(201, 74, 61, 255),
    /** 竹翠碧玉：正向状态。 */
    jade: new Color(34, 134, 92, 255),
    /** 缺口及警示红。 */
    loss: new Color(204, 62, 54, 255),
    /** 次要说明文字。 */
    dim: new Color(84, 106, 105, 255),
    /** 三级说明文字。 */
    faint: new Color(128, 148, 146, 255),
} as const;

registerPaletteSync((resolved) => {
    const dark = resolved === 'dark';
    setColor(Ink.panel, dark ? 27 : 255, dark ? 41 : 255, dark ? 46 : 255, 255);
    setColor(Ink.deep, dark ? 38 : 231, dark ? 57 : 240, dark ? 63 : 237, 255);
    setColor(Ink.paper, dark ? 235 : 28, dark ? 243 : 42, dark ? 241 : 44, 255);
    setColor(Ink.gold, dark ? 92 : 31, dark ? 196 : 110, dark ? 184 : 104, 255);
    setColor(Ink.goldDim, dark ? 78 : 156, dark ? 108 : 184, dark ? 110 : 178, 255);
    setColor(Ink.vermilion, dark ? 217 : 201, dark ? 85 : 74, dark ? 72 : 61, 255);
    setColor(Ink.jade, dark ? 69 : 34, dark ? 196 : 134, dark ? 141 : 92, 255);
    setColor(Ink.loss, dark ? 236 : 204, dark ? 101 : 62, dark ? 92 : 54, 255);
    setColor(Ink.dim, dark ? 154 : 84, dark ? 179 : 106, dark ? 176 : 105, 255);
    setColor(Ink.faint, dark ? 107 : 128, dark ? 132 : 148, dark ? 130 : 146, 255);
});

/**
 * 无边线青瓷卡片：纯净圆角色块 + 轻投影，彻底取消细描边。
 */
export function inkPanel(
    parent: Node,
    w: number,
    h: number,
    x = 0,
    y = 0,
    name = 'ink-panel',
): Node {
    const n = make(name, parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    g.fillColor = ThemeColors.cardShadow;
    g.roundRect(-w / 2, -h / 2 - 2, w, h, Radius.card);
    g.fill();
    g.fillColor = Ink.panel;
    g.roundRect(-w / 2, -h / 2, w, h, Radius.card);
    g.fill();
    return n;
}

/**
 * 无边线内嵌色块：以明度差区分卡片内子区域，不再画框线。
 */
export function inkInset(
    parent: Node,
    w: number,
    h: number,
    x = 0,
    y = 0,
    name = 'ink-inset',
): Node {
    return roundRect(parent, w, h, Radius.chip, Ink.deep, x, y, name);
}

/**
 * 无边线国漫色块按钮：primary 朱印红底白字；normal 青瓷柔和色块配高对比字。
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
    const n = make('ink-btn:' + text, parent, w, h, x, y);
    const g = n.addComponent(Graphics);
    g.fillColor = ThemeColors.cardShadow;
    g.roundRect(-w / 2, -h / 2 - 2, w, h, Radius.button);
    g.fill();
    g.fillColor = primary ? Ink.vermilion : ThemeColors.btnNormalBg;
    g.roundRect(-w / 2, -h / 2, w, h, Radius.button);
    g.fill();
    label(n, text, fontSize, primary ? ThemeColors.white : ThemeColors.btnNormalText);
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        inkTap(e, onClick);
    });
    return n;
}

/**
 * 无边线青瓷页签：选中态碧玉青实心色块 + 纯白字；未选态淡青色块 + 次要字。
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
    const n = roundRect(parent, w, h, Radius.button, active ? ThemeColors.tabActiveBg : ThemeColors.tabInactiveBg,
        x, y, 'ink-tab:' + text);
    label(n, text, fontSize, active ? ThemeColors.white : Ink.dim);
    n.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
        e.propagationStopped = true;
        inkTap(e, onClick);
    });
    return n;
}

/**
 * 分区标题：左侧碧玉竖胶囊色标 + 标题，告别横细线。
 */
export function inkSectionTitle(
    parent: Node,
    text: string,
    x: number,
    y: number,
    fontSize = 26,
): void {
    roundRect(parent, 6, Math.round(fontSize * 0.88), 3, Ink.gold, x + 3, y, 'ink-section-pill');
    labelLeft(parent, text, 420, fontSize, Ink.gold, x + 16, y);
}

/**
 * 名牌：竖排色块名牌，无描边。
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
 * 极淡留白分隔（仅低透明度色条，尽量少用）。
 */
export function inkDivider(parent: Node, w: number, x: number, y: number): void {
    const bar = make('ink-divider', parent, w, 2, x, y);
    const g = bar.addComponent(Graphics);
    g.fillColor = new Color(Ink.goldDim.r, Ink.goldDim.g, Ink.goldDim.b, 72);
    g.rect(-w / 2, -1, w, 2);
    g.fill();
}

/** 返回键：无边线圆角色块胶囊 + 清晰返回箭头。 */
export function inkBackButton(parent: Node, x: number, y: number, onClick: () => void): Node {
    const n = roundRect(parent, 76, 48, Radius.button, ThemeColors.btnNormalBg, x, y, 'btn:back');
    iconGlyph(n, 'back', -10, 0, 26, ThemeColors.btnNormalText);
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
 * 属性条：四块独立无边线圆角色块（生命 / 攻击 / 防御 / 速度），用间距与底色区分。
 */
export function inkStatStrip(
    parent: Node,
    names: string[],
    values: string[],
    y: number,
    width = 690,
): void {
    const gap = 10;
    const cellW = (width - gap * (names.length - 1)) / names.length;
    const row = make('ink-stats', parent, width, 78, 0, y);
    names.forEach((name, i) => {
        const cx = -width / 2 + cellW / 2 + i * (cellW + gap);
        const box = roundRect(row, cellW, 78, Radius.chip, Ink.deep, cx, 0, `ink-stat:${i}`);
        inkCenterText(box, name, cellW - 12, 18, Ink.dim, 0, 20);
        inkCenterText(box, values[i] ?? '', cellW - 12, 24, Ink.paper, 0, -14);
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
