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



    public static final int PUSH_SESSION_KICKED = 10001;
    public static final int PUSH_SESSION_EXPIRED = 10002;
    public static final int PUSH_BALANCE_CHANGED = 10010;
}
