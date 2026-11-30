/**
 * cmd 方法号分配表。
 *
 * 单一来源：`protocol/*.proto` 顶部注释 + `doc/reports/0a-5-cmd-分配表.md`。
 * 请求类 1xxx；服务端推送 >= 10000。改号必须先改 proto 注释并知会对方，不许单方占用。
 */
export const Cmd = {
    // ── misc ──
    VERSION_INFO: 1001,
    HEALTH: 1002,
    SYS_PING: 1003,

    // ── 账号 / 玩家 ──
    SERVER_LIST: 1010,
    AUTH_LOGIN: 1011,
    AUTH_REALNAME: 1012,
    PLAYER_PROFILE: 1013,
    AUTH_LOGOUT: 1014,
    PLAYER_INIT: 1103,
    PLAYER_CARDS: 1104,
    PLAYER_LORD: 1105,

    // ── 任务 / 引导 ──
    TASK_MAIN: 1020,
    TASK_MAIN_CLAIM: 1021,
    GUIDE_STATE: 1090,
    GUIDE_STEP: 1091,

    // ── 抽卡 / 卡牌 ──
    GACHA_POOLS: 1030,
    GACHA_DRAW: 1031,
    CARD_LIST: 1050,
    CARD_UPGRADE: 1051,

    // ── 挂机 ──
    IDLE_INFO: 1040,
    IDLE_CLAIM: 1041,
    IDLE_QUICK: 1042,

    // ── 关卡 / 战斗 / 阵容 ──
    BATTLE_CHALLENGE: 1060,
    BATTLE_SWEEP: 1061,
    STAGE_LIST: 1070,
    BATTLE_REPLAY: 1071,
    BATTLE_RECENT: 1072,
    FORMATION_SAVE: 1080,
    FORMATION_GET: 1081,

    // ── 数据 / 背包 ──
    TRACK: 1100,
    BAG_QUERY: 1101,
    ASSET_LOG: 1102,

    // ── 波 1 玩法（2a-wave2：0a-5 分配表 v2026-11-29 追加）──
    DUNGEON_LIST: 1110,
    DUNGEON_CHALLENGE: 1111,
    DUNGEON_SWEEP: 1112,
    TOWER_INFO: 1120,
    TOWER_CHALLENGE: 1121,
    WORLD_BOSS_LIST: 1130,
    WORLD_BOSS_CHALLENGE: 1131,
    DAILY_TASK_LIST: 1140,
    DAILY_TASK_CLAIM: 1141,
    ACHIEVEMENT_LIST: 1150,
    ACHIEVEMENT_CLAIM: 1151,
    SIGNIN_STATE: 1160,
    SIGNIN_CLAIM: 1161,
    SIGNIN_MAKEUP: 1162,
    ACTIVITY_BOX_LIST: 1170,
    ACTIVITY_BOX_CLAIM: 1171,

    // ── 波 2 玩法（擂台 / 排行榜 / 邮件，号段预留）──
    ARENA_INFO: 1200,
    ARENA_OPPONENTS: 1201,
    ARENA_CHALLENGE: 1202,
    ARENA_RECORDS: 1203,
    ARENA_RANK: 1204,
    RANK_LIST: 1210,
    MAIL_BASE: 1220,

    // ── 波 5b 社交（聊天 / 好友，schema-chat-friends.md §5.3；1287~1289 有意留 REST）──
    CHAT_SEND: 1270,
    CHAT_HISTORY: 1271,
    FRIEND_REQUEST: 1280,
    FRIEND_AGREE: 1281,
    FRIEND_REJECT: 1282,
    FRIEND_REMOVE: 1283,
    FRIEND_BLOCK: 1284,
    FRIEND_LIST: 1285,
    FRIEND_REQUESTS: 1286,

    // ── 服务端推送（号段预留，未定义前不得占用） ──
    PUSH_SESSION_KICKED: 10001,
    PUSH_SESSION_EXPIRED: 10002,
    PUSH_BALANCE_CHANGED: 10010,
    PUSH_RED_DOT_CHANGED: 10011,
    PUSH_MAIL_ARRIVED: 10012,
    PUSH_NOTICE: 10013,
    PUSH_ACTIVITY_CHANGED: 10020,
    PUSH_CHAT_MESSAGE: 10030,
    PUSH_CHAT_PRIVATE: 10031,
    PUSH_FRIEND_REQUEST: 10032,
    PUSH_FRIEND_RESULT: 10033,
} as const;

/** 推送判定：>= 10000。 */
export function isPush(cmd: number): boolean {
    return cmd >= 10000;
}
