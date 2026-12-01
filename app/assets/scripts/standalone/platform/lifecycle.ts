import { game, Game } from 'cc';

export type LifecycleHandler = () => void;

/** 切后台（微信 onHide、浏览器失焦）：在这里立即落盘并暂停音频。返回取消函数。 */
export function onAppHide(handler: LifecycleHandler): () => void {
    game.on(Game.EVENT_HIDE, handler);
    return () => game.off(Game.EVENT_HIDE, handler);
}

/** 回前台：恢复音频、结算离线收益。返回取消函数。 */
export function onAppShow(handler: LifecycleHandler): () => void {
    game.on(Game.EVENT_SHOW, handler);
    return () => game.off(Game.EVENT_SHOW, handler);
}
