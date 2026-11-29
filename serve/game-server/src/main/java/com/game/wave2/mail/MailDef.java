package com.game.wave2.mail;

import com.game.ws.WsCmd;
import java.time.ZoneId;

/**
 * 邮件与公告的号段、形状与口径常量。
 *
 * <p><b>号段</b>：请求 1220~1224（{@link WsCmd#MAIL_BASE} 起），推送 10020/10021
 * （{@link WsCmd#PUSH_WAVE2_BASE} 起）。契约见 doc/contracts/wave2-arena-mail-rank.md §3。
 *
 * <p><b>为什么没有邮件配置表</b>：本轮邮件是「服务端 / 运营发信」——补偿、活动奖励、充值回执，
 * 内容由发信方给（标题词条 + 正文词条 + 附件 dropId），不是客户端按 id 去配置表里查一行。
 * 所以本轮**不引入** shared-config 的邮件表：多一张表就多一处「表里没有这一行」的失败面，
 * 而内容线现在还没有邮件文案与附件的需求清单。等真出现「按 id 拉一封固定邮件」的需求
 * （比如签到奖励邮件、赛季结算邮件），再补配置表，届时表结构按本文件的口径对齐即可。
 *
 * <p>附件一律走 {@code dropId} → drop.json，与副本 / 塔 / 任务同一套掉落表，
 * 不另立一套「邮件奖励表」。
 */
public final class MailDef {

    private MailDef() {
    }

    // ---------------------------------------------------------------- 请求号段 1220~1229

    /** 邮件列表 + 未读数（GET /api/mail/list）。 */
    public static final int MAIL_LIST = WsCmd.MAIL_BASE;
    /** 领附件（POST /api/mail/claim）。rid 必填。 */
    public static final int MAIL_CLAIM = WsCmd.MAIL_BASE + 1;
    /** 标记已读（POST /api/mail/read）。 */
    public static final int MAIL_READ = WsCmd.MAIL_BASE + 2;
    /** 有效公告列表（GET /api/announcement/list）。 */
    public static final int ANNOUNCEMENT_LIST = WsCmd.MAIL_BASE + 3;
    /** 发信（POST /api/mail/send，管理 / 运营）。 */
    public static final int MAIL_SEND = WsCmd.MAIL_BASE + 4;

    // ---------------------------------------------------------------- 推送号段 10020~10029

    /** 推送：新邮件（{@code net.Mail.MailPushMessage}）。 */
    public static final int PUSH_MAIL_NEW = WsCmd.PUSH_WAVE2_BASE;
    /** 推送：全服公告（{@code net.Mail.AnnouncePushMessage}）。 */
    public static final int PUSH_ANNOUNCEMENT = WsCmd.PUSH_WAVE2_BASE + 1;

    // ---------------------------------------------------------------- 业务口径

    /** 全服广播：{@code mail.player_id = 0}。 */
    public static final long BROADCAST_PLAYER_ID = 0L;

    /** 无附件（{@code mail.drop_id = 0}）。 */
    public static final int NO_DROP = 0;

    /** 结算来源，写进 asset_log.reason，便于按来源对账。 */
    public static final String REASON_CLAIM = "MAIL_CLAIM";

    /** 列表默认条数 / 上限。 */
    public static final int DEFAULT_LIMIT = 50;
    public static final int MAX_LIMIT = 200;

    /**
     * 运营时区。与数据库连接时区（{@code serverTimezone=Asia/Shanghai}）一致，
     * 不跟着机器时区漂——邮件到期时间跨时区差一天，就是玩家「邮件还没到期就没了」这类客诉。
     */
    public static final ZoneId ZONE = ZoneId.of("Asia/Shanghai");
}
