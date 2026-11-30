package com.game.wave2.mail;

import com.game.biz.AuthService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.gm.GmAuditService;
import com.game.gm.GmAuthService;
import com.game.gm.GmPermission;
import java.time.LocalDateTime;
import java.time.format.DateTimeFormatter;
import java.time.format.DateTimeParseException;
import java.util.Map;
import java.util.UUID;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

/**
 * 邮件与公告接口。
 *
 * <p>cmd 号段见 {@link MailDef}（1220~1224）。
 *
 * <p><b>幂等位置</b>：领附件的 rid 层在 {@link MailService#claim} 里面
 * （业务失败由服务层 release），控制器不再包一层——两层包 rid 会互相踩。
 *
 * <p><b>发信接口的权限</b>（波 6 起是两套，按 {@code game.gm.auth-mode} 切换）：
 * <ul>
 *   <li>{@code ROLE}：由 GM 角色接管，需要 {@code MAIL} 权限；令牌与
 *       {@code mail-send-enabled} 都不再参与（schema-gm.md §5.3）；</li>
 *   <li>{@code TOKEN}（默认，过渡期）：登录态 + 运营令牌两道门，见下方 {@code opsToken}。</li>
 * </ul>
 * 过渡方案的已知边界（只认令牌、不认角色）仍写在
 * {@code MailOpsTokenAuthIntegrationTest} 里；切到 ROLE 后那条用例的期望要反过来。
 */
@Profile("!local")
@RestController
public class MailController {

    private static final DateTimeFormatter SPACE_DATE_TIME =
            DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm:ss");

    private final AuthService auth;
    private final GmAuthService gmAuth;
    private final GmAuditService gmAudit;

    /**
     * 运营令牌（阶段 3 GM 系统前的过渡鉴权）：服务器 .env 注入 GAME_OPS_TOKEN。
     * 为空 = 发信接口完全关闭（默认安全）；非空 = 请求头 X-Ops-Token 必须完全匹配。
     * 登录态仍需校验：令牌只是"运营级"的第二道门，不替代玩家身份。
     */
    @Value("${game.ops-token:}")
    private String opsToken;
    private final MailService mail;
    private final AnnouncementService announcements;

    /**
     * 发信开关（默认关）。
     *
     * <p>发信能给全服玩家发附件——**只校验登录态等于「任意玩家可给全服发信」**。
     * 仓库里还没有 GM/运营角色体系，所以先走「显式打开才生效」的路子
     * （与 arena 赛季结算同一个思路），等运营鉴权口径定下来再收紧。
     */
    @Value("${game.ops.mail-send-enabled:false}")
    private boolean sendEnabled;

    public MailController(AuthService auth, MailService mail, AnnouncementService announcements,
                          GmAuthService gmAuth, GmAuditService gmAudit) {
        this.auth = auth;
        this.mail = mail;
        this.announcements = announcements;
        this.gmAuth = gmAuth;
        this.gmAudit = gmAudit;
    }

    /** 邮件列表 + 未读数。 */
    @GetMapping("/api/mail/list")
    public ApiResponse<Map<String, Object>> list(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestParam(name = "limit", required = false) Integer limit,
            @RequestParam(name = "offset", required = false) Integer offset) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", mail.list(s.playerId(), s.serverId(),
                limit == null ? MailDef.DEFAULT_LIMIT : limit,
                offset == null ? 0 : offset));
    }

    /**
     * 领附件。请求体 {@code {rid, mailId}}。
     *
     * <p>同一 rid 重放返回同一份结果；换 rid 再领同一封已领过的邮件不会二次发奖
     * （服务层回放同一份业务结果，{@code replayed=true}）。
     */
    @PostMapping("/api/mail/claim")
    public ApiResponse<Map<String, Object>> claim(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String rid = rid(body);
        String mailId = required(body, "mailId");
        return ApiResponse.ok(rid, mail.claim(s.playerId(), s.serverId(), mailId, rid));
    }

    /** 标记已读。请求体 {@code {mailId}}。 */
    @PostMapping("/api/mail/read")
    public ApiResponse<Map<String, Object>> read(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        String mailId = required(body, "mailId");
        return ApiResponse.ok("", mail.markRead(s.playerId(), s.serverId(), mailId));
    }

    /** 有效公告列表。 */
    @GetMapping("/api/announcement/list")
    public ApiResponse<Map<String, Object>> announcementList(
            @RequestHeader(name = "X-Auth-Token", required = false) String token) {
        AuthService.Session s = session(token);
        return ApiResponse.ok("", Map.of("items", announcements.active(s.serverId())));
    }

    /**
     * 发信（管理 / 运营）。
     *
     * <p>请求体：{@code {playerId?, serverId?, titleTerm, bodyTerm, dropId?, expireAt?, mailId?}}。
     * {@code playerId = 0} 是全服广播；{@code expireAt} 支持毫秒时间戳或
     * {@code yyyy-MM-ddTHH:mm:ss} / {@code yyyy-MM-dd HH:mm:ss}，缺省表示永久。
     */
    @PostMapping("/api/mail/send")
    public ApiResponse<Map<String, Object>> send(
            @RequestHeader(name = "X-Auth-Token", required = false) String token,
            @RequestHeader(name = "X-Ops-Token", required = false) String ops,
            @RequestBody Map<String, Object> body) {
        long started = System.currentTimeMillis();
        AuthService.Session s;
        GmAuthService.Principal gm = null;
        if (gmAuth.mode() == GmAuthService.Mode.ROLE) {
            // 波 6 起：GM 角色接管（schema-gm.md §5.3）。MAIL 权限即门，
            // 令牌与 send-enabled 开关都不再参与——"两条都过"会让令牌继续当万能钥匙。
            gm = gmAuth.authorize(token, null, GmPermission.MAIL);
            s = new AuthService.Session(gm.accountId(), gm.playerId(), gm.serverId(), token);
        } else {
            if (opsToken == null || opsToken.isBlank()) {
                // 未配置运营令牌 = 发信接口完全关闭（任何登录玩家都不能给全服发信）
                throw new BizException(ErrorCode.FORBIDDEN, "发信接口未开放（服务器未配置运营令牌）");
            }
            if (ops == null || !constantTimeEquals(ops, opsToken)) {
                throw new BizException(ErrorCode.FORBIDDEN, "运营令牌无效");
            }
            if (!sendEnabled) {
                throw new BizException(ErrorCode.FEATURE_LOCKED,
                        "发信功能未开启（game.ops.mail-send-enabled=false）");
            }
            s = session(token);
        }
        long playerId = longOf(body, "playerId", s.playerId());
        long serverId = longOf(body, "serverId", s.serverId());
        int titleTerm = intOf(body, "titleTerm", 0);
        int bodyTerm = intOf(body, "bodyTerm", 0);
        int dropId = intOf(body, "dropId", MailDef.NO_DROP);
        LocalDateTime expireAt = timeOf(body.get("expireAt"));
        String mailId = optional(body, "mailId");
        if (mailId.isBlank()) {
            mailId = "M" + UUID.randomUUID().toString().replace("-", "");
        }
        Map<String, Object> auditParams = new java.util.LinkedHashMap<>();
        auditParams.put("playerId", playerId);
        auditParams.put("serverId", serverId);
        auditParams.put("titleTerm", titleTerm);
        auditParams.put("bodyTerm", bodyTerm);
        auditParams.put("dropId", dropId);
        auditParams.put("mailId", mailId);
        try {
            Map<String, Object> data = mail.send(playerId, serverId, titleTerm, bodyTerm,
                    dropId, expireAt, mailId);
            if (gm != null) {
                gmAudit.record(gm, GmPermission.MAIL, "MAIL", mailId, auditParams,
                        GmAuditService.OK, null, System.currentTimeMillis() - started);
            }
            return ApiResponse.ok("", data);
        } catch (BizException e) {
            if (gm != null) {
                gmAudit.record(gm, GmPermission.MAIL, "MAIL", mailId, auditParams,
                        GmAuditService.REJECTED, e.getMessage(),
                        System.currentTimeMillis() - started);
            }
            throw e;
        }
    }

    // ---------------------------------------------------------------- 内部

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }

    private static String rid(Map<String, Object> body) {
        Object v = body == null ? null : body.get("rid");
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 rid");
        }
        return String.valueOf(v).trim();
    }

    private static String required(Map<String, Object> body, String key) {
        String v = optional(body, key);
        if (v.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 " + key);
        }
        return v;
    }

    private static String optional(Map<String, Object> body, String key) {
        Object v = body == null ? null : body.get(key);
        return v == null ? "" : String.valueOf(v).trim();
    }

    private static int intOf(Map<String, Object> body, String key, int fallback) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            return fallback;
        }
        try {
            return Integer.parseInt(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, key + " 必须是整数，实际 " + v);
        }
    }

    private static long longOf(Map<String, Object> body, String key, long fallback) {
        Object v = body == null ? null : body.get(key);
        if (v == null || String.valueOf(v).isBlank()) {
            return fallback;
        }
        try {
            return Long.parseLong(String.valueOf(v).trim());
        } catch (NumberFormatException e) {
            throw new BizException(ErrorCode.PARAM_INVALID, key + " 必须是整数，实际 " + v);
        }
    }

    /** 到期时间：毫秒时间戳 或 ISO 日期时间；缺省 / 空串 = 永久。 */
    private static LocalDateTime timeOf(Object v) {
        if (v == null) {
            return null;
        }
        if (v instanceof Number n) {
            return LocalDateTime.ofInstant(java.time.Instant.ofEpochMilli(n.longValue()),
                    MailDef.ZONE);
        }
        String s = String.valueOf(v).trim();
        if (s.isEmpty()) {
            return null;
        }
        if (s.matches("-?\\d+")) {
            return LocalDateTime.ofInstant(
                    java.time.Instant.ofEpochMilli(Long.parseLong(s)), MailDef.ZONE);
        }
        try {
            return LocalDateTime.parse(s);
        } catch (DateTimeParseException ignored) {
            // 继续试另一种写法
        }
        try {
            return LocalDateTime.parse(s.replace(' ', 'T'));
        } catch (DateTimeParseException ignored) {
            // 继续试另一种写法
        }
        try {
            return LocalDateTime.parse(s, SPACE_DATE_TIME);
        } catch (DateTimeParseException e) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "expireAt 格式不对，应是毫秒时间戳或 yyyy-MM-ddTHH:mm:ss，实际 " + s);
        }
    }

    /** 常量时间比较，避免按字节短路泄漏令牌长度/前缀。 */
    private static boolean constantTimeEquals(String a, String b) {
        if (a.length() != b.length()) {
            return false;
        }
        int diff = 0;
        for (int i = 0; i < a.length(); i++) {
            diff |= a.charAt(i) ^ b.charAt(i);
        }
        return diff == 0;
    }
}
