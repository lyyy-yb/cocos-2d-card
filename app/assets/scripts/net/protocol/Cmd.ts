/**
 * cmd 方法号分配表（0b-4 临时版）。
 *
 * ⚠️ 单一来源约定：MiniMax 在 `protocol/*.proto` 的注释里分配 cmd 号后，以那份为准；
 * 本表是 WS 客户端先行开发的占位（proto 产物落地后逐条对齐，不一致以 proto 为准改这里）。
 * 区段：< 10000 请求/响应；>= 10000 服务端推送（对应百龙 SC_ 前缀消息的推送类）。
 */
export const Cmd = {
    // ── 元 / 账号（HTTP 保留期不经过 WS；号段预留） ──
    AUTH_LOGIN: 100,
    AUTH_LOGOUT: 101,
    SERVER_LIST: 102,
    VERSION_INFO: 110,
    SYS_PING: 111,
    SYS_PONG: 112,

    // ── 玩家 / 君主 / 卡牌 / 阵容 ──
    PLAYER_PROFILE: 200,
    PLAYER_LORD: 201,
    PLAYER_INIT: 202,
    CARD_LIST: 210,
    CARD_UPGRADE: 211,
    FORMATION_GET: 220,
    FORMATION_SAVE: 221,

    // ── 关卡 / 战斗 ──
    STAGE_LIST: 240,
    BATTLE_CHALLENGE: 241,
    BATTLE_SWEEP: 242,

    // ── 挂机 ──
    IDLE_INFO: 260,
    IDLE_CLAIM: 261,
    IDLE_QUICK: 262,

    // ── 抽卡 ──
    GACHA_POOLS: 280,
    GACHA_DRAW: 281,

    // ── 任务 / 引导 ──
    TASK_MAIN: 300,
    TASK_MAIN_CLAIM: 301,
    GUIDE_STATE: 310,
    GUIDE_STEP: 311,

    // ── 服务端推送 ──
    PUSH_SESSION_KICKED: 10001,
    PUSH_SESSION_EXPIRED: 10002,
    PUSH_BALANCE_CHANGED: 10010,
    PUSH_RED_DOT_CHANGED: 10011,
    PUSH_MAIL_ARRIVED: 10012,
    PUSH_NOTICE: 10013,
    PUSH_ACTIVITY_CHANGED: 10020,
} as const;

/** 推送判定：>= 10000。 */
export function isPush(cmd: number): boolean {
    return cmd >= 10000;
}
