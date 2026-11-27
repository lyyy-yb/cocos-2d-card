import { Color, EventTouch, Label, Node, RichText, UITransform } from 'cc';
import { fillRect, label, make, Palette, rect } from '../Ui';

/**
 * 灰模小组件集（0b-5）。Button/Text 直接用 Ui.ts 的 button/label + UIBase.bindText；
 * 这里补齐：RichText / ProgressBar / Toggle / Tab / CountDown。
 * 全部色块 + 文字，美术替换时只换底图不动接口。
 */

/** 富文本占位：灰模阶段用 cc RichText 直排（文案自 demo 传入）。 */
export function grichText(parent: Node, text: string, w: number, x = 0, y = 0, size = 24): RichText {
    const n = make('richtext', parent, w, 0, x, y);
    const r = n.addComponent(RichText);
    r.string = text;
    r.fontSize = size;
    r.maxWidth = w;
    return r;
}

/** 双色进度条。setProgress(0~1)。 */
export class GProgressBar {
    readonly node: Node;
    private readonly fill: Node;
    private readonly text: Label;
    private readonly barW: number;

    private constructor(node: Node, fill: Node, text: Label, barW: number) {
        this.node = node;
        this.fill = fill;
        this.text = text;
        this.barW = barW;
    }

    static create(parent: Node, w: number, h: number, x = 0, y = 0): GProgressBar {
        const node = rect(parent, w, h, Palette.panel, x, y, 'progress');
        const fill = rect(node, w - 6, h - 6, Palette.hp, 0, 0, 'progress-fill');
        const text = label(node, '0%', Math.max(18, Math.floor(h * 0.5)));
        return new GProgressBar(node, fill, text, w - 6);
    }

    setProgress(p: number, text?: string): void {
        const clamped = Math.min(1, Math.max(0, p));
        const width = Math.max(1, this.barW * clamped);
        const transform = this.fill.getComponent(UITransform)!;
        transform.setContentSize(width, transform.contentSize.height);
        this.fill.setPosition(-this.barW / 2 + width / 2, 0);
        fillRect(
            this.fill,
            clamped > 0.66 ? Palette.hp : clamped > 0.33 ? Palette.gold : Palette.accent,
            width,
        );
        this.text.string = text ?? `${Math.round(clamped * 100)}%`;
    }
}

/** 开关。onChange(true/false)。 */
export class GToggle {
    readonly node: Node;
    private checked = false;
    private readonly box: Node;
    private readonly mark: Label;

    private constructor(node: Node, box: Node, mark: Label) {
        this.node = node;
        this.box = box;
        this.mark = mark;
    }

    static create(parent: Node, text: string, x: number, y: number, onChange: (checked: boolean) => void): GToggle {
        const node = make(`toggle:${text}`, parent, 220, 64, x, y);
        const box = rect(node, 44, 44, Palette.panelLight, -80, 0);
        const mark = label(box, '', 30, Palette.gold);
        label(node, text, 26, Palette.text, 50, 0);
        const t = new GToggle(node, box, mark);
        node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            t.setChecked(!t.checked, true);
            onChange(t.checked);
        });
        return t;
    }

    setChecked(v: boolean, _silent = false): void {
        this.checked = v;
        fillRect(this.box, v ? Palette.gold : Palette.panelLight);
        this.mark.string = v ? '✓' : '';
    }
}

/** 页签行。onSelect(index)。 */
export class GTab {
    readonly node: Node;
    private tabs: Node[] = [];
    private index = -1;

    private constructor(node: Node, private readonly onSelect: (index: number) => void) {
        this.node = node;
    }

    static create(parent: Node, labels: string[], w: number, h: number, onSelect: (index: number) => void): GTab {
        const node = make('tab', parent, w, h);
        const t = new GTab(node, onSelect);
        const n = labels.length;
        const itemW = w / n;
        labels.forEach((text, i) => {
            const item = rect(node, itemW - 8, h - 8, Palette.panelLight, -w / 2 + itemW * (i + 0.5), 0, `tab:${text}`);
            label(item, text, 26);
            item.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                t.select(i);
            });
            t.tabs.push(item);
        });
        t.select(0);
        return t;
    }

    select(i: number): void {
        if (i === this.index) {
            return;
        }
        this.index = i;
        this.tabs.forEach((item, j) => {
            fillRect(item, j === i ? Palette.accent : Palette.panelLight);
        });
        this.onSelect(i);
    }

    get selectedIndex(): number {
        return this.index;
    }
}

/** 倒计时文本。mm:ss；页面销毁时用 UIBase.onCleanup(() => cd.stop()) 兜底。 */
export class GCountDown {
    readonly node: Node;
    private readonly text: Label;
    private timer: ReturnType<typeof setInterval> | null = null;
    private left = 0;
    private onDone: (() => void) | null = null;

    private constructor(node: Node, text: Label) {
        this.node = node;
        this.text = text;
    }

    static create(parent: Node, x = 0, y = 0, size = 28): GCountDown {
        const node = make('countdown', parent, 0, 0, x, y);
        const text = label(node, '00:00', size, Palette.gold);
        return new GCountDown(node, text);
    }

    /** 启动/重置。秒数到 0 调 onDone。 */
    start(seconds: number, onDone?: () => void): void {
        this.stop();
        this.left = Math.max(0, Math.floor(seconds));
        this.onDone = onDone ?? null;
        this.render();
        this.timer = setInterval(() => {
            this.left -= 1;
            if (this.left <= 0) {
                this.stop();
                this.render();
                this.onDone?.();
                return;
            }
            this.render();
        }, 1000);
    }

    stop(): void {
        if (this.timer) {
            clearInterval(this.timer);
            this.timer = null;
        }
    }

    private render(): void {
        const m = Math.floor(this.left / 60);
        const s = this.left % 60;
        this.text.string = `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
    }
}

/** 灰模图片占位：纯色块 + 可选角标文字。美术替换 = 换 Sprite。 */
export function gimage(parent: Node, w: number, h: number, color: Color = Palette.panelLight, x = 0, y = 0, tag = ''): Node {
    const n = rect(parent, w, h, color, x, y, `img:${tag}`);
    if (tag) {
        label(n, tag, 22, Palette.dim);
    }
    return n;
}
