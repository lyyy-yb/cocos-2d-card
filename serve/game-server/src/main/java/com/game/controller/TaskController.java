package com.game.controller;

import com.game.biz.AuthService;
import com.game.biz.IdempotentService;
import com.game.biz.TaskService;
import com.game.common.ApiResponse;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import java.util.Map;
import java.util.function.Supplier;
import org.springframework.context.annotation.Profile;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RestController;

/** 任务接口：当前主线任务 / 领取主线奖励。 */
@Profile("!local")
@RestController
public class TaskController {

    private final AuthService auth;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final TaskService tasks;

    public TaskController(AuthService auth, IdempotentService idem, IdempotentCodec codec, TaskService tasks) {
        this.auth = auth;
        this.idem = idem;
        this.codec = codec;
        this.tasks = tasks;
    }

    @GetMapping("/api/task/main")
    public ApiResponse<Map<String, Object>> main(@RequestHeader(name = "X-Auth-Token", required = false) String token) {
        return ApiResponse.ok("", tasks.main(session(token).playerId()));
    }

    /** 领取当前主线任务奖励。请求体 {@code {rid}}；同 rid 重放返回同一份结果。 */
    @PostMapping("/api/task/main/claim")
    public ApiResponse<Map<String, Object>> claim(@RequestHeader(name = "X-Auth-Token", required = false) String token,
                                                 @RequestBody Map<String, Object> body) {
        AuthService.Session s = session(token);
        return idempotent(body, "task.main.claim", s, () -> tasks.claimMain(s.playerId(), rid(body)));
    }

    private ApiResponse<Map<String, Object>> idempotent(Map<String, Object> body, String endpoint,
                                                        AuthService.Session s, Supplier<Map<String, Object>> work) {
        String rid = rid(body);
        IdempotentService.Claim claim = idem.claim(rid, endpoint, s.playerId());
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return ApiResponse.ok(rid, codec.readMap(claim.cachedResponse()));
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            Map<String, Object> data = work.get();
            idem.complete(rid, endpoint, s.playerId(), codec.write(data));
            return ApiResponse.ok(rid, data);
        } catch (RuntimeException e) {
            idem.release(rid, endpoint, s.playerId());
            throw e;
        }
    }

    private static String rid(Map<String, Object> body) {
        Object v = body == null ? null : body.get("rid");
        if (v == null || String.valueOf(v).isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "缺少参数 rid");
        }
        return String.valueOf(v);
    }

    private AuthService.Session session(String token) {
        return auth.authenticate(token).orElseThrow(
                () -> new BizException(ErrorCode.UNAUTHORIZED, "登录已失效，请重新登录"));
    }
}
