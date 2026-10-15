/**
 * 事件总线。
 *
 * <p>唯一的模块间通信方式。业务模块之间**不允许**互相 import 调用：
 * UI 改了流程去改另一个 UI 的实现，是这类 Cocos 工程后期最常见的崩溃来源。
 * 模块之间通过事件和主界面的路由通信，改动范围天然被限制住。
 */
export class EventBus {
    private static readonly listeners = new Map<string, Array<(payload?: unknown) => void>>();

    static on(event: string, handler: (payload?: unknown) => void): void {
        const arr = EventBus.listeners.get(event);
        if (arr) {
            arr.push(handler);
        } else {
            EventBus.listeners.set(event, [handler]);
        }
    }

    static off(event: string, handler: (payload?: unknown) => void): void {
        const arr = EventBus.listeners.get(event);
        if (!arr) {
            return;
        }
        const i = arr.indexOf(handler);
        if (i >= 0) {
            arr.splice(i, 1);
        }
    }

    static emit(event: string, payload?: unknown): void {
        const arr = EventBus.listeners.get(event);
        if (!arr) {
            return;
        }
        // 复制一份再遍历：回调里 off 自己时不会打乱正在进行的遍历。
        for (const handler of arr.slice()) {
            try {
                handler(payload);
            } catch (e) {
                // 一个订阅者抛异常不该让整条事件链断掉，否则 UI 会莫名其妙卡住。
                console.error(`[EventBus] handler failed on "${event}":`, e);
            }
        }
    }

    static clear(): void {
        EventBus.listeners.clear();
    }
}

/** 全局事件名。集中定义，避免各模块各写字符串导致拼错后静默不触发。 */
export const GameEvents = {
    /** 会话失效（40100），需要重新登录 */
    AUTH_EXPIRED: 'auth:expired',
    /** 被顶号（40101）：提示后回登录页，不要自动重登（否则两台设备互踢） */
    SESSION_KICKED: 'auth:kicked',
    /** 登录成功，payload: PlayerProfile */
    LOGIN_SUCCESS: 'login:success',
    /** 配置版本不一致，需要热更，payload: { serverVersion, clientVersion } */
    CONFIG_NEED_UPDATE: 'config:need-update',
    /** 战报播放完成，payload: { battleId, result } */
    BATTLE_FINISHED: 'battle:finished',
    /** 战报校验失败，必须上报，payload: { battleId, server, client } */
    BATTLE_CHECKSUM_MISMATCH: 'battle:checksum-mismatch',
} as const;