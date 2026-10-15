/**
 * 战报规范化与校验和（纯模块，无任何 import）。
 *
 * ============================================================================
 * 【跨语言契约 —— 本文件是最容易出事的地方】
 * canonical() 与 checksum() 必须与 `serve/sim-core` 的 BattleEvent#canonical()
 * 和 Checksum#of() **逐字节一致**：
 *   · 同样的 `t|TYPE|key=value|...` 拼接规则
 *   · 每条事件后追加 0x0A 分隔符再乘 FNV_PRIME
 *   · 同样取字符低 8 位（Java 侧是 charAt(i) & 0xFF）
 *   · 同样 64 位无符号溢出
 * 任一端单独改动都会让所有对局校验失败。
 *
 * 之所以刻意做成零依赖的独立文件：它必须能在 Node 下被直接加载来跑对拍脚本，
 * 一旦它 import 了 EventBus 之类带运行时依赖的东西，跨语言一致性就再也验证不了了。
 * 对拍方式见 `serve/tools` 的 BattleDumpMain + `tools/verify-checksum.mjs`。
 *
 * 两个隐含前提：
 *   1. 字段遍历顺序必须与服务端构造 LinkedHashMap 的顺序一致。服务端用 Jackson
 *      按插入顺序序列化，JS 对字符串键也保持插入顺序，两条链路目前对得上；
 *      **若有人把 LinkedHashMap 换成 HashMap，就会静默错位且很难查。**
 *   2. 服务端必须把 checksum 以**字符串**下发。Java long 超出 JS 安全整数范围
 *      （2^53），当 JSON number 传输会被截断，校验必然失败。
 * ============================================================================
 */

export type BattleEventType =
    | 'BATTLE_START'
    | 'ROUND_START'
    | 'SKILL_CAST'
    | 'DAMAGE'
    | 'HEAL'
    | 'BUFF_ADD'
    | 'BUFF_REMOVE'
    | 'UNIT_DEAD'
    | 'POSITION_SHIFT'
    | 'BATTLE_END';

export interface BattleEvent {
    t: number;
    type: BattleEventType;
    /** t 与 type 之外的字段平铺在这里。字段顺序即校验顺序。 */
    [key: string]: unknown;
}

const FNV_OFFSET = 0xcbf29ce484222325n;
const FNV_PRIME = 0x100000001b3n;
const MASK64 = (1n << 64n) - 1n;

/** 与 Java `BattleEvent#canonical()` 逐字节对应。 */
export function canonical(e: BattleEvent): string {
    const parts: string[] = [String(e.t), String(e.type)];
    for (const key of Object.keys(e)) {
        if (key === 't' || key === 'type') {
            continue;
        }
        parts.push(`${key}=${e[key]}`);
    }
    return parts.join('|');
}

/** 与 Java `Checksum#of()` 逐字节对应。 */
export function checksumOf(events: BattleEvent[]): bigint {
    let h = FNV_OFFSET;
    for (const e of events) {
        const s = canonical(e);
        for (let i = 0; i < s.length; i++) {
            const byte = BigInt(s.charCodeAt(i) & 0xff);
            h = ((h ^ byte) * FNV_PRIME) & MASK64;
        }
        h = ((h ^ 0x0an) * FNV_PRIME) & MASK64;
    }
    return h;
}

export function checksumHex(events: BattleEvent[]): string {
    return checksumOf(events).toString(16);
}