import { Node } from 'cc';
import { make, Palette, rect } from '../Ui';

/**
 * 灰模虚拟列表（0b-5）。只渲染可视区 ± 缓冲行的节点，滚动时回收复用。
 *
 * 用法：create(parent, { width, height, itemHeight, total, render });
 * - onScroll(delta) 由外部输入层调用（web 滚轮 / 原生触摸），delta > 0 = 向下滚动；
 * - setTotal(n) 数据变更后重置滚动位置并刷新；
 * - showIndex(i) 供测试/引导跳转指定项。
 *
 * 每个 item 节点由 render(itemNode, index) 填充（灰模阶段就是色块 + 文字），
 * 列表本身不持有业务数据、不解析内容。
 */

const BUFFER = 1;

export interface GListOptions {
    width: number;
    height: number;
    itemHeight: number;
    total: number;
    render: (item: Node, index: number) => void;
}

export class GList {
    readonly node: Node;
    private readonly items: Node[] = [];
    private readonly viewport: Node;
    private total: number;
    private offset = 0;
    private readonly opts: GListOptions;

    constructor(opts: GListOptions) {
        this.opts = opts;
        this.total = Math.max(0, Math.floor(opts.total));
        this.node = make('glist', undefined, opts.width, opts.height);
        rect(this.node, opts.width, opts.height, Palette.panel);
        this.viewport = make('viewport', this.node, opts.width, opts.height);
        const visible = Math.ceil(opts.height / opts.itemHeight) + BUFFER * 2;
        for (let i = 0; i < visible; i++) {
            const item = make(`item:${i}`, this.viewport, opts.width, opts.itemHeight);
            this.items.push(item);
            opts.render(item, i);
        }
        this.refresh();
    }

    /** 滚动 delta 像素；正=向下。返回是否真的移动了。 */
    onScroll(delta: number): boolean {
        const max = Math.max(0, this.total * this.opts.itemHeight - this.opts.height);
        const next = Math.min(max, Math.max(0, this.offset + delta));
        if (next === this.offset) {
            return false;
        }
        this.offset = next;
        this.refresh();
        return true;
    }

    /** 数据条数变化：重置到顶部。需要保留滚动位置时自己记 offset 后 showIndex。 */
    setTotal(total: number): void {
        this.total = Math.max(0, Math.floor(total));
        this.offset = 0;
        this.refresh();
    }

    /** 把第 index 项滚到顶部（测试/引导用）。 */
    showIndex(index: number): void {
        const max = Math.max(0, this.total * this.opts.itemHeight - this.opts.height);
        this.offset = Math.min(max, Math.max(0, index * this.opts.itemHeight));
        this.refresh();
    }

    get scrollOffset(): number {
        return this.offset;
    }

    private refresh(): void {
        const first = Math.floor(this.offset / this.opts.itemHeight);
        for (let i = 0; i < this.items.length; i++) {
            const index = first - BUFFER + i;
            const item = this.items[i];
            const valid = index >= 0 && index < this.total;
            item.active = valid;
            if (valid) {
                item.setPosition(0, this.opts.height / 2 - (index * this.opts.itemHeight - this.offset) - this.opts.itemHeight / 2);
                this.opts.render(item, index);
            }
        }
    }
}
