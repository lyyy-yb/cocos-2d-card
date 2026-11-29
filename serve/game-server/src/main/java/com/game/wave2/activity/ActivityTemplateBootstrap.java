package com.game.wave2.activity;

import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.boot.context.event.ApplicationReadyEvent;
import org.springframework.context.ApplicationListener;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;

/**
 * 活动模板的<b>实例注册</b>（把模板参数变成 activity_registry 里的活动实例）。
 *
 * <p><b>enabled 的语义（内容线冻结口径）</b>：
 * <ul>
 *   <li>{@code enabled = 1} → 用模板行的时间窗与参数注册一个活动实例（每个区服一行）；</li>
 *   <li>{@code enabled = 0} → <b>只登记参数、不注册实例</b>。
 *       三类模板现在都是 0，所以库里<b>没有</b>这三类实例——这是<b>预期</b>，不是 bug。</li>
 * </ul>
 *
 * <p><b>为什么用 {@code enabled} 而不是「表里有这行就注册」</b>：
 * 模板表是内容线的<b>参数</b>表，服务端的领奖逻辑先落地、运营再择日开活动。
 * 两件事的节奏不一样，用一个开关分开，才不会出现「服务端刚上线活动就自动开了」。
 *
 * <p><b>区服从哪来</b>：不发明区服表，直接用 {@code player} 表里出现过的 server_id。
 * 没有玩家就没有实例——没有玩家可服务的服，开一个实例也没有意义。
 *
 * <p><b>注册失败不许拖垮服务</b>：注册只是「多一个活动」，失败最坏是活动没开起来，
 * 不是服务不可用。所以全部兜住并打日志。
 */
@Profile("!local")
@Component
public class ActivityTemplateBootstrap implements ApplicationListener<ApplicationReadyEvent> {

    private static final Logger log = LoggerFactory.getLogger(ActivityTemplateBootstrap.class);

    private final ActivityTemplateConfig templates;
    private final ActivityRegistry registry;
    private final JdbcTemplate jdbc;

    public ActivityTemplateBootstrap(ActivityTemplateConfig templates, ActivityRegistry registry,
                                     JdbcTemplate jdbc) {
        this.templates = templates;
        this.registry = registry;
        this.jdbc = jdbc;
    }

    /**
     * 启动完成后给所有有玩家的区服预注册模板实例。
     *
     * <p>用 {@link ApplicationReadyEvent} 而不是构造器 / {@code @PostConstruct}：
     * Flyway 的迁移在 bean 初始化阶段跑，{@code @PostConstruct} 时表还没建好，
     * 注册会撞「表不存在」。
     */
    @Override
    public void onApplicationEvent(ApplicationReadyEvent event) {
        try {
            registerAllServers();
        } catch (RuntimeException e) {
            // 注册失败不能拖垮服务：活动没开起来只是少一个活动，不是服务不可用
            log.warn("活动模板实例注册失败（服务继续启动）", e);
        }
    }

    /** 给所有有玩家的区服注册模板实例。返回注册条数。 */
    public int registerAllServers() {
        List<Long> servers = jdbc.queryForList("SELECT DISTINCT server_id FROM player", Long.class);
        int n = 0;
        for (Long serverId : servers) {
            n += ensureRegistered(serverId);
        }
        if (n > 0) {
            log.info("活动模板实例注册完成：{} 条", n);
        }
        return n;
    }

    /**
     * 补注册某个区服的模板实例（幂等：同一个 activity_id 重复注册 = 更新）。
     *
     * <p>玩家所在服缺实例时由 {@code ActivityService.list} 调一次这个方法——
     * 开服之后新开的服、或玩家跨服进来时，实例不会因为「启动时还没这个服」而永远缺。
     *
     * @return 注册条数（enabled=0 的模板不计入）
     */
    public int ensureRegistered(long serverId) {
        int n = 0;
        for (ActivityTemplateConfig.Row row : templates.rows()) {
            if (!row.enabled()) {
                // enabled=0 = 只登记参数、不注册实例
                continue;
            }
            try {
                registry.register(row.activityId(), serverId, row.type(), row.configId(),
                        row.startAt(), row.endAt(), row.paramsJson());
                n++;
            } catch (RuntimeException e) {
                log.warn("注册活动模板实例失败 activityId={} serverId={}：{}",
                        row.activityId(), serverId, e.getMessage());
            }
        }
        return n;
    }
}
