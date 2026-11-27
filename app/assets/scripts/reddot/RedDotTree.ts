/**
 * 红点树核心（引擎无关，可单测）。
 *
 * 口径（任务书 0b-5 / 05 报告 §8.4）：
 * - 路径树：`main.hero.upgrade`；父节点值 = 子节点 count 求和（可见性按 count>0 或显式 set）。
 * - **服务端状态优先**：服务端推送的红点状态是权威（铁律 4"客户端只做表现"）；
 *   本地即时态（打开页面即消、点击即消）是临时覆盖，下一次服务端快照到达时被校正。
 * - 脏标记 + 统一刷新：变更 markDirty 向上冒泡，flush() 由调度器在下一次时机统一执行
 *   （默认 setTimeout(0)，UI 侧可换 director 逐帧调度），避免一帧内多次全树遍历。
 *
 * 本模块不 import cc——测试与未来的服务端快照回放都直接跑在 Node 里。
 */

export type RedDotValue = number; // count；0 = 不显示

interface RedDotNode {
    path: string;
    /** 显式本地覆盖（点击即消之类）；undefined = 无覆盖 */
    localOverride: RedDotValue | null;
    /** 服务端下发的值（权威）；undefined = 服务端没下发过 */
    serverValue: RedDotValue | undefined;
    /** 是否存在子节点（有子节点的父节点值 = 子求和，自身值只在叶子生效） */
    hasChildren: boolean;
    /** 计算后的展示值（叶子 = override ?? server ?? 0；父 = Σ子） */
    computed: RedDotValue;
}

export type RedDotListener = (path: string, value: RedDotValue) => void;

export class RedDotTree {
    private nodes = new Map<string, RedDotNode>();
    private dirty = new Set<string>();
    private listeners = new Map<string, Set<RedDotListener>>(); // path 精确匹配（UI 绑定自己关心的节点）
    private flushScheduled = false;
    /** 注入的刷新调度器；默认微任务（Node 测试）或 setTimeout(0)（浏览器同效） */
    private schedule: (fn: () => void) => void;
    private flushing = false;

    constructor(schedule?: (fn: () => void) => void) {
        this.schedule = schedule ?? ((fn) => setTimeout(fn, 0));
    }

    /** 设置叶子红点值（本地即时态）。值未变化不标脏、不通知。对含子节点的路径无效（父值=子求和）。 */
    set(path: string, value: RedDotValue): void {
        const node = this.ensure(path);
        const prev = this.leafValue(node);
        node.localOverride = value;
        if (this.leafValue(node) !== prev) {
            this.markDirtyUp(path);
        }
    }

    /** 服务端快照：`{ "main.mail": 2, "activity.signin": true→1 }`。整体替换 serverValue 并清掉被覆盖的本地态。 */
    applyServerState(snapshot: Record<string, RedDotValue | boolean>): void {
        const normalize = (v: RedDotValue | boolean): RedDotValue => (typeof v === 'boolean' ? (v ? 1 : 0) : Math.max(0, Math.floor(v)));
        for (const [path, v] of Object.entries(snapshot)) {
            const node = this.ensure(path);
            const prev = this.leafValue(node);
            node.serverValue = normalize(v);
            // 服务端权威到达：清掉同一路径的本地覆盖（下次想消红点要再点/再开页面）
            node.localOverride = null;
            if (this.leafValue(node) !== prev) {
                this.markDirtyUp(path);
            }
        }
    }

    /** 清除本地覆盖（UI「打开页面即消」调用后由 UI 自己决定何时 applyServerState 校正）。 */
    clearLocal(path: string): void {
        const node = this.nodes.get(path);
        if (!node || node.localOverride === null) {
            return;
        }
        const prev = this.leafValue(node);
        node.localOverride = null;
        if (this.leafValue(node) !== prev) {
            this.markDirtyUp(path);
        }
    }

    /** 当前展示值（立即计算，不等 flush；父节点 = Σ子）。 */
    value(path: string): RedDotValue {
        return this.compute(path);
    }

    /** 绑定监听：flush 后该路径值变化则回调。返回退订函数。 */
    attach(path: string, listener: RedDotListener): () => void {
        let set = this.listeners.get(path);
        if (!set) {
            set = new Set();
            this.listeners.set(path, set);
        }
        set.add(listener);
        // 绑定即刻回放当前值，UI 不需要自己先查一次
        listener(path, this.value(path));
        return () => {
            set!.delete(listener);
        };
    }

    /** 脏节点统一刷新（调度器时机到点执行）。 */
    flush(): void {
        if (this.flushScheduled) {
            return;
        }
        this.flushScheduled = true;
        this.schedule(() => {
            this.flushScheduled = false;
            this.flushing = true;
            // 深度浅拷贝：listener 里再 set 不会在本轮被消费（下轮 flush 处理），避免遍历中改集合
            const paths = [...this.dirty];
            this.dirty.clear();
            for (const path of paths) {
                const set = this.listeners.get(path);
                if (!set) {
                    continue;
                }
                const v = this.value(path);
                for (const fn of [...set]) {
                    fn(path, v);
                }
            }
            this.flushing = false;
        });
    }

    /** 测试辅助：dirty 集合是否非空（等价"有待刷新变更"）。 */
    get dirtyCount(): number {
        return this.dirty.size;
    }

    // ── 内部 ──

    private ensure(path: string): RedDotNode {
        let node = this.nodes.get(path);
        if (!node) {
            node = { path, localOverride: null, serverValue: undefined, hasChildren: false, computed: 0 };
            this.nodes.set(path, node);
            // 给所有祖先标 hasChildren
            const parts = path.split('.');
            for (let i = 1; i < parts.length; i++) {
                this.ensure(parts.slice(0, i).join('.')).hasChildren = true;
            }
        }
        return node;
    }

    private leafValue(node: RedDotNode): RedDotValue {
        if (node.hasChildren) {
            // 父节点 = 子节点求和（叶子值不参与父聚合）
            let sum = 0;
            const prefix = node.path + '.';
            for (const other of this.nodes.values()) {
                if (other.path.startsWith(prefix) && !other.hasChildren) {
                    sum += this.compute(other.path);
                }
            }
            return sum;
        }
        return node.localOverride ?? node.serverValue ?? 0;
    }

    /** 立即计算（父递归子）。节点数小（<几百）且只在 flush 时算，不做记忆化。 */
    private compute(path: string): RedDotValue {
        const node = this.nodes.get(path);
        if (!node) {
            return 0;
        }
        const v = this.leafValue(node);
        node.computed = v;
        return v;
    }

    private markDirtyUp(path: string): void {
        const parts = path.split('.');
        for (let i = parts.length; i >= 1; i--) {
            this.dirty.add(parts.slice(0, i).join('.'));
        }
        this.flush();
    }
}

/** 全局单例。服务端快照从 WS 推送（PUSH_RED_DOT_CHANGED）到这里。 */
export const redDotTree = new RedDotTree();
