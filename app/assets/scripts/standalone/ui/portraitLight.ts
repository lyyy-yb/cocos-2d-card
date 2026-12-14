import { Color, Node, tween, Vec3 } from 'cc';
import { roundRect } from '../../ui/Ui';

/** 尘光只在画幅两边起落，保留面部和衣饰原画。节点随画幅销毁。 */
export function portraitLight(parent: Node, w: number, h: number, reduceMotion: boolean): void {
    if (reduceMotion) return;
    for (let i = 0; i < 10; i++) {
        const x = (i % 2 ? 1 : -1) * w * (0.31 + (i * 7 % 5) * 0.033);
        const y = h * ((i * 3 % 10) / 13 - 0.43);
        const r = i % 3 + 2;
        const mote = roundRect(parent, r * 2, r * 2, r, new Color(255, 219, 138, 158), x, y, 'portrait-light');
        roundRect(mote, r * 4, r * 4, r * 2, new Color(255, 193, 86, 44));
        const drift = new Vec3(i % 2 ? -12 : 12, h * 0.12, 0);
        const seconds = 2.4 + i * 0.28;
        tween(mote).by(seconds, { position: drift }, { easing: 'sineInOut' })
            .by(seconds, { position: new Vec3(-drift.x, -drift.y, 0) }, { easing: 'sineInOut' })
            .union().repeatForever().start();
    }
}
