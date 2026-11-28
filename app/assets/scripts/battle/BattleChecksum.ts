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
    | 'BATTLE_END'
    /** 战斗 v2 新增；checksum canonical 仍按扁平字段原样处理。 */
    | 'ENERGY_CHANGE';

export interface BattleEvent {
    t: number;
    type: BattleEventType;
    /** t 与 type 之外的字段平铺在这里。字段顺序即校验顺序。 */
    [key: string]: unknown;
}

/**
 * FNV-1a 64 用两个 32 位无符号半字（hi / lo）实现，**不用 BigInt**：
 * Cocos 的编译目标低于 ES2020（BigInt 字面量直接编译失败），部分移动端 JS 引擎也不支持 BigInt。
 *
 * 乘法能化简是因为 FNV 64 位质数 = 2^40 + 0x1B3：
 *   h × prime = (h << 40) + h × 0x1B3   (mod 2^64)
 * 其中 h × 0x1B3 的每个 32 位半字乘积 < 2^41，在 double 的 53 位精度内精确；
 * (h << 40) 只把 lo 的低 24 位移进 hi 的高位。全程没有精度损失。
 */
const OFFSET_HI = 0xcbf29ce4;
const OFFSET_LO = 0x84222325;
const PRIME_LOW = 0x1b3;
const TWO_32 = 4294967296;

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

/** 与 Java `Checksum#of()` 逐字节对应；返回值与 Java `Long.toHexString` 同格式（无前导零）。 */
export function checksumHex(events: BattleEvent[]): string {
    let hi = OFFSET_HI;
    let lo = OFFSET_LO;
    const mix = (byte: number): void => {
        lo = (lo ^ byte) >>> 0;
        const loProd = lo * PRIME_LOW;
        const carry = Math.floor(loProd / TWO_32);
        const newLo = loProd % TWO_32;
        // hi × 0x1B3 + 进位 + (lo << 40 落进 hi 的部分 = lo 低 24 位左移 8)
        const newHi = (hi * PRIME_LOW + carry + ((lo & 0xffffff) * 256)) % TWO_32;
        hi = newHi;
        lo = newLo;
    };
    for (const e of events) {
        const s = canonical(e);
        for (let i = 0; i < s.length; i++) {
            mix(s.charCodeAt(i) & 0xff);
        }
        mix(0x0a);
    }
    if (hi === 0) {
        return lo.toString(16);
    }
    const loHex = lo.toString(16);
    return hi.toString(16) + '00000000'.slice(loHex.length) + loHex;
}

/** 战报外壳（校验所需的最小字段集）。完整可播放结构见 BattleReport.ts。 */
export interface BattleReport {
    battleId: string;
    result: 'WIN' | 'LOSE' | 'DRAW';
    /** 十六进制字符串：Java long 超出 JS 安全整数范围，不能当 number 传 */
    checksum: string;
    units: unknown[];
    events: BattleEvent[];
}
