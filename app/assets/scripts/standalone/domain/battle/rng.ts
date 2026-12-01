/**
 * 确定性随机。xorshift32：同种子必然同序列，不依赖 Math.random。
 * 引擎目前只在 randomEnemy 目标规则上消耗它；以后新增任何随机都要走这里，
 * 否则同种子不同结果会破坏可复现性。
 */
export class DeterministicRandom {
    private state: number;

    constructor(seed: number) {
        this.state = (seed >>> 0) || 0x6d2b79f5;
    }

    /** 下一个 32 位无符号随机数 */
    next(): number {
        let x = this.state;
        x ^= x << 13;
        x >>>= 0;
        x ^= x >>> 17;
        x ^= x << 5;
        x >>>= 0;
        this.state = x;
        return x >>> 0;
    }

    /** [0, maxExclusive) 内的整数。maxExclusive 不小于 1 */
    nextInt(maxExclusive: number): number {
        if (maxExclusive <= 1) {
            return 0;
        }
        return this.next() % maxExclusive;
    }
}
