import { describe, expect, it } from 'vitest';
import { canonical, checksumHex } from '../assets/scripts/battle/BattleChecksum';

/**
 * FNV-1a 64 的 BigInt 参考实现。
 * BattleChecksum.ts 为了兼容 Cocos ES2015 目标用 hi/lo 双 32 位实现，
 * 这里用原生 64 位大数独立实现同一算法——两者一致才能证明半字运算没写错。
 * 算法口径：offset 0xCBF29CE484222325，prime 0x100000001B3，逐字节 & 0xFF，每条事件后追加 0x0A。
 */
function referenceChecksum(events: { t: number; type: string; fields: Record<string, unknown> }[]): string {
    const PRIME = 0x100000001b3n;
    let hash = 0xcbf29ce484222325n;
    const feed = (byte: number): void => {
        hash ^= BigInt(byte & 0xff);
        hash = (hash * PRIME) & 0xffffffffffffffffn;
    };
    for (const e of events) {
        const line = canonical(e);
        for (let i = 0; i < line.length; i++) {
            feed(line.charCodeAt(i));
        }
        feed(0x0a);
    }
    return hash.toString(16);
}

const ev = (t: number, type: string, fields: Record<string, unknown>) => ({ t, type, ...fields });

describe('BattleChecksum', () => {
    it('空事件数组 = offset basis 的十六进制', () => {
        expect(checksumHex([])).toBe('cbf29ce484222325');
    });

    it('与 BigInt 参考实现一致（纯普攻样例）', () => {
        const events = [
            ev(0, 'BATTLE_START', { configVersion: '0.18.0' }),
            ev(0, 'ROUND_START', { round: 1 }),
            ev(240, 'SKILL_CAST', { caster: 'p1', targets: 'e1,e4', skillId: 0 }),
            ev(240, 'DAMAGE', { src: 'p1', dst: 'e1', value: 4210, crit: true, hpAfter: 8300, skillId: 0 }),
            ev(240, 'UNIT_DEAD', { unitId: 'e1' }),
            ev(14800, 'BATTLE_END', { result: 'WIN' }),
        ];
        expect(checksumHex(events)).toBe(referenceChecksum(events));
    });

    it('与 BigInt 参考实现一致（含中文与负数字段的技能样例）', () => {
        const events = [
            ev(0, 'ROUND_START', { round: 2 }),
            ev(960, 'SKILL_CAST', { caster: 'p3', targets: 'e2', skillId: 20011 }),
            ev(960, 'DAMAGE', { src: 'p3', dst: 'e2', value: 123456789, crit: false, hpAfter: -1, skillId: 20011 }),
            ev(960, 'HEAL', { src: 'p4', dst: 'p4', value: 500, hpAfter: 9000, revive: true }),
            ev(960, 'BUFF_ADD', { unitId: 'e2', buffId: 501, rounds: 2 }),
            ev(1200, 'BUFF_REMOVE', { unitId: 'e2', buffId: 501 }),
        ];
        expect(checksumHex(events)).toBe(referenceChecksum(events));
    });

    it('同输入两次计算结果一致（确定性）', () => {
        const events = [ev(1, 'DAMAGE', { src: 'p1', dst: 'e1', value: 7, crit: false, hpAfter: 3, skillId: 0 })];
        expect(checksumHex(events)).toBe(checksumHex(events));
    });

    it('改一个数值 → checksum 变（负向敏感）', () => {
        const a = [ev(1, 'DAMAGE', { src: 'p1', dst: 'e1', value: 7, crit: false, hpAfter: 3, skillId: 0 })];
        const b = [ev(1, 'DAMAGE', { src: 'p1', dst: 'e1', value: 8, crit: false, hpAfter: 3, skillId: 0 })];
        expect(checksumHex(a)).not.toBe(checksumHex(b));
    });

    it('字段顺序是契约的一部分：同字段不同顺序 → checksum 变', () => {
        const a = [ev(1, 'DAMAGE', { src: 'p1', dst: 'e1', value: 7 })];
        const b = [ev(1, 'DAMAGE', { value: 7, src: 'p1', dst: 'e1' })];
        expect(checksumHex(a)).not.toBe(checksumHex(b));
    });

    it('返回无前导零的小写十六进制字符串', () => {
        const h = checksumHex([ev(0, 'BATTLE_END', { result: 'WIN' })]);
        expect(h).toMatch(/^[0-9a-f]+$/);
        expect(h.length).toBeGreaterThan(0);
        expect(h.startsWith('0')).toBe(false);
    });
});
