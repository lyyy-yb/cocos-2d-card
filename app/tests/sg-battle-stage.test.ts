/**
 * 敌方舞台站位门禁。
 *
 * <p>普通敌群三列均分；首领战里血量最高的那个独立居中放大、随从退到两侧——
 * 一眼能分出主次是这轮战斗改动的核心（真机「战斗武将太浮夸」）。
 */
import { describe, expect, it } from 'vitest';
import { ENEMY_STAGE_Y, stageEnemies } from '../assets/scripts/standalone/ui/layout';

const enemy = (hp: number) => ({ stats: { hp } });

describe('布局 · 敌方舞台站位', () => {
    it('普通战：三列均分，不做首领处理', () => {
        const s = stageEnemies([enemy(100), enemy(120), enemy(90)], 'battle');
        expect(s).toEqual([
            { x: -230, y: ENEMY_STAGE_Y, scale: 1 },
            { x: 0, y: ENEMY_STAGE_Y, scale: 1 },
            { x: 230, y: ENEMY_STAGE_Y, scale: 1 },
        ]);
    });

    it('普通战超过三个：第二排另起一行并居中（往后一排要站得更远）', () => {
        const s = stageEnemies([enemy(1), enemy(1), enemy(1), enemy(1)], 'battle');
        expect(s[3]).toEqual({ x: 0, y: ENEMY_STAGE_Y - 196, scale: 1 });
        expect(s[3].y).toBeLessThan(ENEMY_STAGE_Y);
    });

    it('首领战：血量最高的居中放大，随从退到两侧并收小', () => {
        const s = stageEnemies([enemy(100), enemy(9000), enemy(120)], 'boss');
        expect(s[1]).toEqual({ x: 0, y: ENEMY_STAGE_Y - 31, scale: 1.26 });
        expect(s[0].x).toBeLessThan(0);
        expect(s[2].x).toBeGreaterThan(0);
        expect(s[0].scale).toBeLessThan(1);
        expect(s[2].scale).toBeLessThan(1);
    });

    it('单独出场的首领仍保持主体比例', () => {
        expect(stageEnemies([enemy(9000)], 'boss')).toEqual([{ x: 0, y: ENEMY_STAGE_Y - 31, scale: 1.26 }]);
    });

    it('敌群踩在同一条地面线上：地面线要低于内容帧中心（站在雪路里，不压营栅）', () => {
        expect(ENEMY_STAGE_Y).toBeLessThan(0);
    });

    it('六名敌人带首领时，随从位置与卡片边缘落在 750 宽以内', () => {
        const stage = stageEnemies([enemy(9000), ...Array.from({ length: 5 }, () => enemy(100))], 'boss');
        expect(new Set(stage.map(({ x, y }) => `${x},${y}`)).size).toBe(6);
        expect(stage.every(({ x, scale }) => Math.abs(x) + 186 / 2 * scale <= 375)).toBe(true);
    });
});
