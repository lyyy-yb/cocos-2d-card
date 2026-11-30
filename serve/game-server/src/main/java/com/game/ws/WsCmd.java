package com.game.ws;

/**
 * WS 的 cmd 号（与 protocol/*.proto 的注释、doc/reports/0a-5-cmd-分配表.md 同源）。
 *
 * <p>请求类 1xxx；服务端推送 &gt;= 10000。改号必须先改 proto 注释并知会客户端。
 */
public final class WsCmd {

    private WsCmd() {
    }

    public static final int VERSION_INFO = 1001;
    public static final int HEALTH = 1002;
    public static final int SYS_PING = 1003;

    public static final int SERVER_LIST = 1010;
    public static final int PLAYER_PROFILE = 1013;

    public static final int BATTLE_CHALLENGE = 1060;
    public static final int BATTLE_SWEEP = 1061;
    public static final int TASK_MAIN = 1020;
    public static final int TASK_CLAIM = 1021;
    public static final int GACHA_POOLS = 1030;
    public static final int GACHA_DRAW = 1031;
    public static final int IDLE_INFO = 1040;
    public static final int IDLE_CLAIM = 1041;
    public static final int IDLE_QUICK = 1042;
    public static final int CARD_LIST = 1050;
    public static final int CARD_UPGRADE = 1051;
    public static final int STAGE_LIST = 1070;
    /** 按 battle_id 取回完整战报（1a-server-battle M2）。 */
    public static final int BATTLE_REPLAY = 1071;
    /** 取回本玩家最近 N 场战斗列表（1a-server-battle M2）。 */
    public static final int BATTLE_RECENT = 1072;
    public static final int FORMATION_SAVE = 1080;
    public static final int FORMATION_GET = 1081;
    public static final int GUIDE_STATE = 1090;
    public static final int GUIDE_STEP = 1091;
    public static final int TRACK = 1100;
    public static final int BAG_QUERY = 1101;
    public static final int ASSET_LOG = 1102;
    public static final int PLAYER_INIT = 1103;
    public static final int PLAYER_CARDS = 1104;
    public static final int PLAYER_LORD = 1105;

    // ---------------------------------------------------------------- 波 1（阶段 2 波 1）
    // 2026-11-29 追加：波 1 的五个玩法接口此前只有 REST，本次统一编号。
    // 号段按域分，每段 10 个、域内留空位（见 doc/reports/0a-5-cmd-分配表.md）。

    /** 日常副本列表（GET /api/dungeon/list）。 */
    public static final int DUNGEON_LIST = 1110;
    /** 挑战副本（POST /api/dungeon/challenge）。 */
    public static final int DUNGEON_CHALLENGE = 1111;
    /** 扫荡副本（POST /api/dungeon/sweep）。 */
    public static final int DUNGEON_SWEEP = 1112;

    /** 试炼塔信息（GET /api/tower/info）。 */
    public static final int TOWER_INFO = 1120;
    /** 挑战塔层（POST /api/tower/challenge）。 */
    public static final int TOWER_CHALLENGE = 1121;

    /** 世界 Boss 列表（GET /api/worldboss/list）。 */
    public static final int WORLD_BOSS_LIST = 1130;
    /** 挑战世界 Boss（POST /api/worldboss/challenge）。 */
    public static final int WORLD_BOSS_CHALLENGE = 1131;

    /** 每日任务列表（GET /api/daily-task/list）。 */
    public static final int DAILY_TASK_LIST = 1140;
    /** 领取每日任务奖励（POST /api/daily-task/claim）。 */
    public static final int DAILY_TASK_CLAIM = 1141;

    /** 成就列表（GET /api/achievement/list）。 */
    public static final int ACHIEVEMENT_LIST = 1150;
    /** 领取成就奖励（POST /api/achievement/claim）。 */
    public static final int ACHIEVEMENT_CLAIM = 1151;

    /** 签到状态（GET /api/signin/state）。 */
    public static final int SIGNIN_STATE = 1160;
    /** 签到（POST /api/signin/claim）。 */
    public static final int SIGNIN_CLAIM = 1161;
    /** 补签（POST /api/signin/makeup）。 */
    public static final int SIGNIN_MAKEUP = 1162;

    /** 活跃度宝箱列表（GET /api/activity-box/list）。 */
    public static final int ACTIVITY_BOX_LIST = 1170;
    /** 领取活跃度宝箱（POST /api/activity-box/claim）。 */
    public static final int ACTIVITY_BOX_CLAIM = 1171;

    // ---------------------------------------------------------------- 波 2（阶段 2 波 2）预留
    // 只预留号段、不占号：契约冻结时再逐个落地，避免"先占后废"。

    /** 擂台信息（GET /api/arena/info）：当前赛季、我的积分与名次、剩余次数。 */
    public static final int ARENA_INFO = 1200;
    /** 候选对手（GET /api/arena/opponents）：同服真人 + 机器人填充。 */
    public static final int ARENA_OPPONENTS = 1201;
    /** 挑战（POST /api/arena/challenge）：带 rid 幂等。 */
    public static final int ARENA_CHALLENGE = 1202;
    /** 挑战记录（GET /api/arena/records）。 */
    public static final int ARENA_RECORDS = 1203;
    /** 赛季积分榜（GET /api/arena/rank）。 */
    public static final int ARENA_RANK = 1204;
    /** 赛季结算（POST /api/arena/settle）：按名次发赛季奖励；**默认关闭**（开关 game.ops.arena-settle-enabled）。 */
    public static final int ARENA_SETTLE = 1205;
    /** 排行榜列表（GET /api/rank/list）：前 N 名 + 我的名次。 */
    public static final int RANK_LIST = 1210;
    /** 我的名次（GET /api/rank/me）：只回我的名次与分数。 */
    public static final int RANK_ME = 1211;
    /** 按服重建榜（POST /api/rank/rebuild，管理）。 */
    public static final int RANK_REBUILD = 1212;
    /** 波 2 邮件与公告（mail）号段：1220~1229。 */
    public static final int MAIL_BASE = 1220;

    // ---------------------------------------------------------------- 波 3（阶段 2 波 3）
    // 2026-11-29 追加：商业化（commercial）与活动框架（activity）的号段。
    // 号段按域分，每段 10 个、域内留空位（见 doc/reports/0a-5-cmd-分配表.md）。

    /** 波 3 商业化号段：1230~1239（商品 1230 / 下单 1231 / 模拟发货 1232 / 我的订单 1233）。 */
    public static final int COMMERCIAL_BASE = 1230;
    /** 波 3 活动框架号段：1240~1249（活动列表 1240 / 领奖 1241）。 */
    public static final int ACTIVITY_BASE = 1240;

    // ---------------------------------------------------------------- 波 4（阶段 2 波 4）
    // 2026-11-30 追加：卡牌养成与装备的号段。
    // **只预留号段、不占号**：契约冻结时再逐个落地，避免"先占后废"。

    /** 波 4 卡牌养成号段：1250~1259（预览 1250 / 升星 1251 / 突破 1252 / 合成 1253 / 分解 1254 / 锁定 1255）。 */
    public static final int CARD_GROWTH_BASE = 1250;
    /** 波 4 装备号段：1260~1269（列表 1260 / 穿戴 1261 / 卸下 1262 / 强化 1263）。 */
    public static final int EQUIP_BASE = 1260;

    public static final int PUSH_SESSION_KICKED = 10001;
    public static final int PUSH_SESSION_EXPIRED = 10002;
    public static final int PUSH_BALANCE_CHANGED = 10010;

    /** 波 2 推送号段预留（10020~10029）：邮件新信 / 公告 / 排行变动。 */
    public static final int PUSH_WAVE2_BASE = 10020;

    /** 波 5 聊天号段：1270~1279。 */
    public static final int CHAT_BASE = 1270;
    /** 发消息（cmd=1270）。不带 rid：发言不是资产变动，防重发靠冷却 + 每分钟上限。 */
    public static final int CHAT_SEND = CHAT_BASE;
    /** 聊天历史（cmd=1271）。 */
    public static final int CHAT_HISTORY = CHAT_BASE + 1;
    /** 波 5 好友号段：1280~1289（编号以契约 schema-chat-friends.md §5.3 为准）。 */
    public static final int FRIEND_BASE = 1280;
    /** 申请加好友（cmd=1280）。rid 必填。 */
    public static final int FRIEND_REQUEST = FRIEND_BASE;
    /** 同意申请（cmd=1281）。rid 必填。 */
    public static final int FRIEND_AGREE = FRIEND_BASE + 1;
    /** 拒绝申请（cmd=1282）。rid 必填。 */
    public static final int FRIEND_REJECT = FRIEND_BASE + 2;
    /** 删除好友（cmd=1283）。rid 必填。 */
    public static final int FRIEND_REMOVE = FRIEND_BASE + 3;
    /** 拉黑（cmd=1284）。rid 必填。 */
    public static final int FRIEND_BLOCK = FRIEND_BASE + 4;
    /** 好友列表（cmd=1285）。 */
    public static final int FRIEND_LIST = FRIEND_BASE + 5;
    /** 收到的申请（cmd=1286，补位：契约未单列，客户端好友页需要）。 */
    public static final int FRIEND_REQUESTS = FRIEND_BASE + 6;

    /** 波 5 推送号段：世界聊天 10030 / 私聊 10031 / 好友申请 10032 / 好友结果 10033。 */
    public static final int PUSH_CHAT_MESSAGE = 10030;
    public static final int PUSH_CHAT_PRIVATE = 10031;
    public static final int PUSH_FRIEND_REQUEST = 10032;
    public static final int PUSH_FRIEND_RESULT = 10033;
}
