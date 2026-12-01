/**
 * 校验和。FNV-1a 32 位变体：按 UTF-16 码元逐个混入，先异或再乘 16777619。
 *
 * 为什么要稳定序列化：事件 data 是嵌套对象，直接 JSON.stringify 会受键插入顺序影响，
 * 同一个语义事件在不同构造顺序下会得到不同的校验和。这里先按键名排序再拼。
 *
 * 覆盖范围是整条事件流（含最后一条 end）。end 的 data 里不含 checksum，所以没有循环依赖。
 */
import type { BattleEvent } from '../../contract/battle';
import { FNV_OFFSET_BASIS, FNV_PRIME } from './constants';

/** 稳定序列化：对象键按字典序输出，数组保序。 */
export function stableStringify(value: unknown): string {
    if (value === null || value === undefined) {
        return 'null';
    }
    if (Array.isArray(value)) {
        const parts: string[] = [];
        for (const item of value) {
            parts.push(stableStringify(item));
        }
        return '[' + parts.join(',') + ']';
    }
    const t = typeof value;
    if (t === 'number') {
        return String(value);
    }
    if (t === 'boolean') {
        return value ? 'true' : 'false';
    }
    if (t === 'string') {
        return JSON.stringify(value);
    }
    if (t === 'object') {
        const obj = value as Record<string, unknown>;
        const keys = Object.keys(obj).sort();
        const parts: string[] = [];
        for (const key of keys) {
            parts.push(JSON.stringify(key) + ':' + stableStringify(obj[key]));
        }
        return '{' + parts.join(',') + '}';
    }
    return 'null';
}

/** 增量校验和器。事件流只会往后追加，所以边推边算。 */
export class ChecksumAccumulator {
    private hash: number = FNV_OFFSET_BASIS;

    push(event: BattleEvent): void {
        const text = String(event.tick) + '|' + event.type + '|' + stableStringify(event.data === undefined ? null : event.data);
        for (let i = 0; i < text.length; i++) {
            this.hash ^= text.charCodeAt(i);
            this.hash = Math.imul(this.hash, FNV_PRIME) >>> 0;
        }
        this.hash ^= 10;
        this.hash = Math.imul(this.hash, FNV_PRIME) >>> 0;
    }

    /** 32 位无符号整数 */
    value(): number {
        return this.hash >>> 0;
    }
}

/** 整条事件流的校验和。回归与基线比对用。rejected 不计入，与引擎保持一致。 */
export function computeChecksum(events: readonly BattleEvent[]): number {
    const acc = new ChecksumAccumulator();
    for (const event of events) {
        if (event.type === 'rejected') {
            continue;
        }
        acc.push(event);
    }
    return acc.value();
}
