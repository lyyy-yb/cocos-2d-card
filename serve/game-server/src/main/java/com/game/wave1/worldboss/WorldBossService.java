package com.game.wave1.worldboss;

import com.game.biz.BattleService;
import com.game.biz.IdempotentService;
import com.game.biz.LineupService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.common.IdempotentCodec;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.sim.BattleMode;
import com.game.wave1.Wave1Config;
import com.game.wave1.Wave1Mode;
import java.time.LocalDate;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.PlatformTransactionManager;
import org.springframework.transaction.support.TransactionTemplate;

/**
 * 世界 Boss：每周 3 次，全服按伤害结算。
 *
 * <p><b>三件事的口径都在这里，只有一份实现</b>：
 * <ol>
 *   <li><b>次数</b>：{@code world_boss_record.attempts} 按 ISO 周（{@link WorldBossClock#weekPeriod()}）计，
 *       周期进了主键（player_id, boss_id, period），<b>跨周自动重置</b>——不靠定时任务去清零，
 *       那样跨周那一瞬间必然有一批人还卡在「次数已用完」。</li>
 *   <li><b>伤害</b>：只从战报事件流里统计（{@link #damageOf}），不另算一套。
 *       玩家在客户端看到的飘字数字就是这份事件流，榜单必须与它一致。</li>
 *   <li><b>全服排行</b>：{@code world_boss_battle} 按 (server_id, period) 聚合 SUM(damage)，
 *       同伤害按 player_id 升序——分数相同时顺序必须稳定，否则榜单名次会跳来跳去。</li>
 * </ol>
 *
 * <p><b>配置来自 {@code world-boss.json}</b>（内容线权威表）：Boss 的 hp / atk / def 是显式值
 * （hp 是全服共享血条总量），经 {@link BattleService.Wave1Enemy} 覆盖到敌方单位上；
 * {@code bossPhases} 映射成引擎的 {@link BattleMode.BossPhase}；参战奖励走
 * {@code participateDropId} → drop.json。
 *
 * <p><b>表注的三条规则现在都有实现（本工作包补齐）</b>：
 * <ol>
 *   <li><b>开放日（{@code openDays}）</b>：周内第几天能打（1=周一…7=周日）。
 *       不在开放日就拒绝挑战（{@link ErrorCode#FEATURE_LOCKED}，报错里写清开放日）。
 *       <b>开放日 ≠ 次数</b>：{@code weeklyAttempts=3} 是「每周 3 次」，
 *       跨开放日累计扣减（周一用掉一次，周三还能再打两次）；
 *       {@code openDays} 只决定「哪天能打」。两个都要查、都要扣。</li>
 *   <li><b>全服共享血条</b>：见 {@link WorldBossHp}——血条按
 *       {@code (boss_id, server_id, period)} 共享，扣血是条件更新（并发不会扣成负数），
 *       单次挑战最多计入 {@code hp/10}，血条打空即本周期已击杀。</li>
 *   <li><b>名次结算（{@code rankDropIds}）</b>：见 {@link WorldBossRankSettler}——
 *       周期结束后的首次访问惰性结算上一周期，按全服累计伤害排名发奖，结算过一次不重复发。</li>
 * </ol>
 *
 * <p><b>结算口径可切换，但默认名次</b>：表里另有一套 {@code damageTierThresholds}
 * （伤害占 boss.hp 的万分比阈值），作为<b>备选口径</b>由
 * {@link WorldBossSettleMode} 切换，默认 {@code rank}（名次）。
 * 两套口径<b>二选一，同一次结算只发一份</b>，细节见 {@link WorldBossRankSettler}。
 *
 * <p><b>为什么幂等做在服务层而不是控制器层</b>：幂等要挡住的是「同一个 rid 重复累计伤害、重复发奖」，
 * 这件事只要有一个调用方绕过控制器就失效了。而幂等的 claim/complete 又不能和业务放进同一个事务：
 * 业务失败回滚会把 idem 记录一起带走，release 就没东西可删，"失败后同一个 rid 永远重试不了"。
 * 所以这里用 {@link TransactionTemplate} 把业务包成独立事务，
 * claim/complete/release 留在事务外，与 {@code BattleController} 的时序完全一致。
 */
@Profile("!local")
@Service
public class WorldBossService {

    private static final Logger log = LoggerFactory.getLogger(WorldBossService.class);

    /** 结算来源，写进 asset_log.reason，便于日报与客诉按来源聚合。 */
    public static final String REASON_WORLD_BOSS = "WORLD_BOSS";

    /** 幂等接口名，写进 idem_record.endpoint（排障时能看出这笔 rid 当时打的哪个接口）。 */
    private static final String EP_CHALLENGE = "worldboss.challenge";

    /** 全服伤害排行条数。 */
    public static final int RANK_LIMIT = 20;

    /**
     * 世界 Boss 的战报 id 段：{@code 31 000 + bossId}（如 31001）。
     *
     * <p>为什么按 Boss 分段：种子是 (玩家, 战报 id 段, 配置版本, 阵容指纹, 模式 id)，
     * 不同 Boss 必须落在不同的段上，否则同一阵容打两个 Boss 会拿到同一串随机数——
     * 玩家会看到「换个 Boss 伤害一模一样」，像 bug。
     *
     * <p>为什么<b>不</b>把请求 id（rid）放进种子：rid 是客户端每次都新生成的，
     * 放进种子等于允许「换个 rid 重摇一次」，玩家能一直摇到高伤害为止。
     * 种子只由 (玩家, Boss, 配置版本, 阵容) 决定——想要更高伤害只能变强，与主线的卡关墙同一条原则。
     */
    private static final int BATTLE_ID_SEGMENT = Wave1Mode.WORLD_BOSS * 1000;

    /** Boss 站九宫格正中（与 provisional 一致）。 */
    private static final int BOSS_SLOT = 4;

    /** 玩家侧 side 号（与 {@link LineupService#SIDE_PLAYER} 一致；战报里我方单位 id 前缀是 p）。 */
    private static final int SIDE_PLAYER = 1;

    /** 战报事件类型：伤害。 */
    private static final String EVENT_DAMAGE = "DAMAGE";

    private final JdbcTemplate jdbc;
    private final Wave1Config config;
    private final SharedConfig sharedConfig;
    private final BattleService battle;
    private final SettleService settle;
    private final LineupService lineups;
    private final IdempotentService idem;
    private final IdempotentCodec codec;
    private final TransactionTemplate tx;
    private final WorldBossClock clock;
    private final WorldBossHp hp;
    private final WorldBossRankSettler settler;

    /** 配置缓存：与副本 / 塔同一口径，改表即重启。 */
    private volatile WorldBossDef cached;

    public WorldBossService(JdbcTemplate jdbc, Wave1Config config, SharedConfig sharedConfig,
                            BattleService battle, SettleService settle, LineupService lineups,
                            IdempotentService idem, IdempotentCodec codec,
                            PlatformTransactionManager txManager,
                            WorldBossClock clock, WorldBossHp hp, WorldBossRankSettler settler) {
        this.jdbc = jdbc;
        this.config = config;
        this.sharedConfig = sharedConfig;
        this.battle = battle;
        this.settle = settle;
        this.lineups = lineups;
        this.idem = idem;
        this.codec = codec;
        this.tx = new TransactionTemplate(txManager);
        this.clock = clock;
        this.hp = hp;
        this.settler = settler;
    }

    // ---------------------------------------------------------------- 列表 + 排行

    /**
     * 世界 Boss 列表：每个 Boss 的配置、本周剩余次数、本周累计伤害，加全服伤害排行。
     *
     * @param playerId     玩家
     * @param bossIdFilter 只看某个 Boss 时传它的 id；null = 全部 Boss 合计的全服排行
     * @return 列表响应
     */
    public Map<String, Object> list(long playerId, Integer bossIdFilter) {
        WorldBossDef def = loadDef();
        String period = clock.weekPeriod();
        int serverId = serverIdOf(playerId);

        // 结算上一周期（惰性）：玩家打开列表就是一次访问，
        // 顺带把上一个周期该发的名次奖补上——不用等定时任务准点跑。
        WorldBossRankSettler.SettleResult settled = settleQuietly(serverId, def);

        Map<Integer, Map<String, Object>> mine = myRecords(playerId, period);
        List<Map<String, Object>> bosses = new ArrayList<>();
        for (WorldBossDef.Boss b : def.rows()) {
            if (bossIdFilter != null && b.id() != bossIdFilter) {
                continue;
            }
            bosses.add(bossView(b, mine.get(b.id()), serverId, period));
        }

        Map<String, Object> data = new LinkedHashMap<>();
        data.put("period", period);
        data.put("today", clock.today().toString());
        data.put("rankSettle", Map.of("periods", settled.periods(),
                "grantedPlayers", settled.grantedPlayers()));
        data.put("bosses", bosses);
        data.put("ranking", ranking(serverId, period, bossIdFilter));
        return data;
    }

    /**
     * 触发上一周期的名次结算；结算失败<b>不</b>让玩家打不了 Boss。
     *
     * <p>结算失败时标记没写进去，下一次访问会重试——所以这里吞掉异常是安全的。
     */
    private WorldBossRankSettler.SettleResult settleQuietly(int serverId, WorldBossDef def) {
        try {
            return settler.settle(serverId, def);
        } catch (RuntimeException e) {
            log.warn("世界 Boss 名次结算失败（server={}）：{}", serverId, e.getMessage());
            return WorldBossRankSettler.SettleResult.none();
        }
    }

    /**
     * 全服伤害排行：按 (server_id, period) 聚合每个玩家的 SUM(damage)，取前 20。
     *
     * <p>聚合口径是「这个玩家在本周期在这个服上，对所有 Boss 造成的总伤害」——
     * 与 {@code world_boss_record.damage} 语义一致，只是这里从明细表现算，
     * 明细表留着才能复核「谁打了一次 500 万」这种单次明细。
     */
    private List<Map<String, Object>> ranking(int serverId, String period, Integer bossIdFilter) {
        StringBuilder sql = new StringBuilder(
                "SELECT b.player_id AS player_id, SUM(b.damage) AS damage, p.name AS name "
                        + "FROM world_boss_battle b JOIN player p ON p.id = b.player_id "
                        + "WHERE b.server_id = ? AND b.period = ?");
        List<Object> args = new ArrayList<>();
        args.add(serverId);
        args.add(period);
        if (bossIdFilter != null) {
            sql.append(" AND b.boss_id = ?");
            args.add(bossIdFilter);
        }
        // 同伤害按 player_id 升序：分数一样时名次必须稳定，
        // 否则玩家每次刷新榜单看到名次乱跳，会以为榜单坏了。
        sql.append(" GROUP BY b.player_id, p.name ORDER BY SUM(b.damage) DESC, b.player_id ASC LIMIT ")
                .append(RANK_LIMIT);

        List<Map<String, Object>> rows = jdbc.queryForList(sql.toString(), args.toArray());
        List<Map<String, Object>> out = new ArrayList<>(rows.size());
        int rank = 0;
        for (Map<String, Object> row : rows) {
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("rank", ++rank);
            m.put("playerId", longOf(row.get("player_id")));
            m.put("name", row.get("name"));
            m.put("damage", longOf(row.get("damage")));
            out.add(m);
        }
        return out;
    }

    /** 一个 Boss 的视图：配置 + 本周自己的记录 + 全服共享血条的现状。 */
    private Map<String, Object> bossView(WorldBossDef.Boss b, Map<String, Object> rec,
                                         int serverId, String period) {
        int attempts = intOf(rec == null ? null : rec.get("attempts"));
        WorldBossHp.Bar bar = hp.load(b.id(), serverId, period, b.hp());
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("bossId", b.id());
        m.put("nameTerm", b.nameTerm());
        m.put("descTerm", b.descTerm());
        m.put("roleId", b.roleId());
        m.put("level", b.level());
        m.put("hp", b.hp());
        m.put("atk", b.atk());
        m.put("def", b.def());
        m.put("openDays", b.openDays());
        m.put("openDaysText", openDaysText(b));
        m.put("open", b.openOn(clock.today()));
        m.put("modeId", b.modeId());
        m.put("maxRounds", maxRoundsOf(b));
        m.put("weeklyAttempts", b.weeklyAttempts());
        m.put("attempts", attempts);
        m.put("remainingAttempts", Math.max(0, b.weeklyAttempts() - attempts));
        // 全服共享血条：玩家看到的「这条血还剩多少、还能不能打」全在这儿
        m.put("hpTotal", bar.totalHp());
        m.put("hpLeft", bar.hpLeft());
        m.put("bossKilled", bar.killed());
        m.put("maxDamagePerChallenge", WorldBossHp.cap(bar.totalHp()));
        m.put("damage", longOf(rec == null ? null : rec.get("damage")));
        m.put("bestDamage", longOf(rec == null ? null : rec.get("best_damage")));
        m.put("bossPhases", b.bossPhases());
        List<DropDef.Item> granted = sharedConfig.dropItems(b.participateDropId());
        m.put("participateDropId", b.participateDropId());
        m.put("rewards", rewardRows(granted));
        List<Map<String, Object>> rankRewards = new ArrayList<>();
        for (int i = 0; i < b.rankDropIds().size(); i++) {
            Map<String, Object> r = new LinkedHashMap<>();
            r.put("rank", i + 1);
            r.put("dropId", b.rankDropIds().get(i));
            r.put("rewards", rewardRows(sharedConfig.dropItems(b.rankDropIds().get(i))));
            rankRewards.add(r);
        }
        m.put("rankRewards", rankRewards);
        // 结算口径与分档阈值一并下发：客户端要按「当前发的是名次奖还是分档奖」展示奖励表，
        // 不然切了口径客户端还在按名次展示，玩家看到的档位与实际到账对不上。
        m.put("settleMode", settler.mode().key());
        m.put("damageTierThresholds", b.damageTierThresholds());
        return m;
    }

    // ---------------------------------------------------------------- 挑战

    /**
     * 挑战一次世界 Boss。
     *
     * <p>幂等：同一个 rid 重放拿到的是<b>同一份结果</b>，
     * 不会重复累计伤害、不会重复发奖（同 rid 的第二次请求直接回放缓存的响应体）。
     *
     * @param playerId 挑战者
     * @param rid      客户端请求 id（幂等键）
     * @param bossId   世界 Boss id
     * @return 战报 + 结算 + 本周进度
     */
    public Map<String, Object> challenge(long playerId, String rid, int bossId) {
        IdempotentService.Claim claim = idem.claim(rid, EP_CHALLENGE, playerId);
        if (!claim.fresh()) {
            if (claim.cachedResponse() != null) {
                return codec.readMap(claim.cachedResponse());
            }
            throw new BizException(ErrorCode.BIZ_ERROR, "请求正在处理中，请稍后重试");
        }
        try {
            // 挑战也是一次访问：先把上一周期的名次奖补上（幂等，结算器自己保证）
            settleQuietly(serverIdOf(playerId), loadDef());
            Map<String, Object> data = tx.execute(status -> doChallenge(playerId, rid, bossId));
            if (data == null) {
                throw new BizException(ErrorCode.INTERNAL_ERROR, "世界 Boss 挑战没有产出结果");
            }
            idem.complete(rid, EP_CHALLENGE, playerId, codec.write(data));
            return data;
        } catch (RuntimeException e) {
            // 失败必须 release：否则这个 rid 会被永久占住，客户端再也重试不了
            idem.release(rid, EP_CHALLENGE, playerId);
            throw e;
        }
    }

    /**
     * 一次挑战的业务（独立事务）。
     *
     * <p>顺序是有讲究的：<b>先占次数再开打</b>——
     * 次数用条件更新扣（并发安全），扣成功才开打；战斗失败则整个事务回滚，
     * 次数原样退回，玩家不会因为服务端报错白白少一次机会。
     */
    private Map<String, Object> doChallenge(long playerId, String rid, int bossId) {
        WorldBossDef def = loadDef();
        WorldBossDef.Boss boss = findBoss(def, bossId);
        String period = clock.weekPeriod();
        LocalDate today = clock.today();
        int maxAttempts = boss.weeklyAttempts();
        int maxRounds = maxRoundsOf(boss);
        int serverId = serverIdOf(playerId);

        // 0) 开放日拦截：openDays 是周内第几天（1=周一…7=周日），不在就不许打。
        //    开放日只决定「哪天能打」，不决定「本周几次」——次数是另一条规则（见 reserveAttempt）。
        if (!boss.openOn(today)) {
            throw new BizException(ErrorCode.FEATURE_LOCKED,
                    "世界 Boss 今天不开放（开放日：" + openDaysText(boss) + "）");
        }

        // 1) 全服共享血条：本周第一次挑战时按配置 hp 建行；
        //    血条已被打空 = 本周期该 Boss 已被击杀，不再接受挑战（跨周自动是新的一条）。
        WorldBossHp.Bar bar = hp.ensure(boss.id(), serverId, period, boss.hp());
        if (bar.killed()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "世界 Boss 本周已被击杀（下周血条重置）");
        }

        // 2) 占次数：条件更新（attempts < 上限）保证并发挑战不会超发
        reserveAttempt(playerId, serverId, bossId, period, maxAttempts);

        // 3) 开打：胜负规则用「按伤害排名」，不打输赢只打伤害。
        //    Boss 属性用表里的显式值（hp 是全服共享血条总量），不走 role × level 成长。
        List<BattleService.Wave1Enemy> enemies = List.of(new BattleService.Wave1Enemy(
                BOSS_SLOT, boss.roleId(), boss.level(), boss.hp(), boss.atk(), boss.def()));
        // 内容线契约（world-boss.json 表注 / E4 提单 §2.4）：modeId 31 = DAMAGE_RANK / 允许替补 / 允许能量，
        // 入场 buff 由 bossPhases 挂。平局判防守方胜。
        BattleMode mode = new BattleMode(Wave1Mode.WORLD_BOSS, maxRounds,
                lineups.playerSide(playerId).members().size(), enemies.size(),
                true, true, false, BattleMode.WIN_DAMAGE_RANK, true,
                0, 0, 0L, List.of(), bossPhasesOf(boss));
        // 奖励不在这里交给 challengeWave1：那边是「赢了才发」，而世界 Boss 不论胜负都发，
        // 所以这里传空清单，奖励由本方法自己走 SettleService 发（口径只有一处）。
        BattleService.Wave1BattleRequest req = new BattleService.Wave1BattleRequest(
                Wave1Mode.WORLD_BOSS, BATTLE_ID_SEGMENT + bossId, enemies, mode, maxRounds,
                List.of(), REASON_WORLD_BOSS);
        Map<String, Object> out = battle.challengeWave1(playerId, rid, req);

        // 4) 伤害只从事件流里算（唯一口径：客户端播的就是这份事件流）
        @SuppressWarnings("unchecked")
        Map<String, Object> report = (Map<String, Object>) out.get("report");
        long rawDamage = damageOf(report);
        String battleId = String.valueOf(report.get("battleId"));
        String result = String.valueOf(report.get("result"));

        // 5) 计入全服共享血条：单次挑战最多计入 hp/10（表注「防止一人秒杀」），
        //    扣不动（血被并发扣空）就按 0 算，并在结果里说明。
        //    榜单、累计与血条用的是同一个被封顶后的数，不会出现分叉。
        long damage = hp.deduct(boss.id(), serverId, period,
                WorldBossHp.capForBar(rawDamage, bar.totalHp()));
        WorldBossHp.Bar after = hp.load(boss.id(), serverId, period, boss.hp());

        // 6) 落明细与累计
        jdbc.update("INSERT INTO world_boss_battle (battle_id, player_id, server_id, boss_id, "
                        + "period, damage, result) VALUES (?, ?, ?, ?, ?, ?, ?)",
                battleId, playerId, serverId, bossId, period, damage, result);
        jdbc.update("UPDATE world_boss_record SET damage = damage + ?, "
                        + "best_damage = GREATEST(best_damage, ?) "
                        + "WHERE player_id = ? AND boss_id = ? AND period = ?",
                damage, damage, playerId, bossId, period);

        // 7) 奖励：不论胜负都发参战那份（participateDropId）
        //    ——参战奖「打了就有」，当场发；名次奖等结算（见 WorldBossRankSettler）。
        List<DropDef.Item> granted = grantedItems(sharedConfig.dropItems(boss.participateDropId()));
        Map<String, Long> balances = grantRewards(playerId, rid, granted);

        Map<String, Object> rec = myRecord(playerId, bossId, period);
        int attempts = intOf(rec.get("attempts"));
        out.put("bossId", bossId);
        out.put("nameTerm", boss.nameTerm());
        out.put("period", period);
        // damage = 真正计入共享血条（也进榜单）的伤害；rawDamage = 事件流原始累加。
        // 两者一般相等；原始伤害超过 hp/10 时，被封顶的是 damage。
        out.put("damage", damage);
        out.put("rawDamage", rawDamage);
        out.put("totalDamage", longOf(rec.get("damage")));
        out.put("attempts", attempts);
        out.put("remainingAttempts", Math.max(0, maxAttempts - attempts));
        out.put("bestDamage", longOf(rec.get("best_damage")));
        out.put("openDays", boss.openDays());
        out.put("openDaysText", openDaysText(boss));
        // 全服共享血条的现状：剩多少血、本次扣了多少、还打不打得
        out.put("hpTotal", bar.totalHp());
        out.put("hpLeft", after.hpLeft());
        out.put("hpDeducted", damage);
        out.put("bossKilled", after.killed());
        out.put("maxDamagePerChallenge", WorldBossHp.cap(bar.totalHp()));
        out.put("rewards", rewardRows(granted));
        out.put("balances", balances);
        return out;
    }

    /**
     * 开放日的中文说明（周一/周三/周五）。
     *
     * <p>报错里必须把开放日写出来：只说「今天不开放」，玩家会以为是 bug 或者在骂客服，
     * 而「周一/周三/周五」一句话就说清了什么时候能来。
     *
     * @param boss Boss 配置
     * @return 例如「周一/周三/周五」；没配开放日 = 每天都开
     */
    static String openDaysText(WorldBossDef.Boss boss) {
        if (boss.openDays().isEmpty()) {
            return "每天";
        }
        StringBuilder sb = new StringBuilder();
        for (int day : boss.openDays()) {
            if (sb.length() > 0) {
                sb.append('/');
            }
            sb.append(weekdayName(day));
        }
        return sb.toString();
    }

    /** ISO 周几 → 中文（1=周一 … 7=周日）。 */
    private static String weekdayName(int isoDay) {
        return switch (isoDay) {
            case 1 -> "周一";
            case 2 -> "周二";
            case 3 -> "周三";
            case 4 -> "周四";
            case 5 -> "周五";
            case 6 -> "周六";
            case 7 -> "周日";
            default -> "周" + isoDay;
        };
    }

    /**
     * 占一次挑战机会。
     *
     * <p>用<b>条件更新</b>而不是「先查再改」：查和改之间会被并发插进来，
     * 两个请求都查到 attempts=2，然后都写成 3——次数就多发了一次。
     * {@code WHERE attempts < 上限} 让数据库自己判胜负，影响行数不是 1 就是次数已用完。
     */
    private void reserveAttempt(long playerId, int serverId, int bossId, String period, int maxAttempts) {
        // 先保证行存在（主键 player_id + boss_id + period），后面的条件更新才有行可改
        jdbc.update("INSERT INTO world_boss_record (player_id, server_id, boss_id, period, "
                        + "damage, attempts, best_damage) VALUES (?, ?, ?, ?, 0, 0, 0) "
                        + "ON DUPLICATE KEY UPDATE player_id = player_id",
                playerId, serverId, bossId, period);
        int updated = jdbc.update("UPDATE world_boss_record SET attempts = attempts + 1 "
                        + "WHERE player_id = ? AND boss_id = ? AND period = ? AND attempts < ?",
                playerId, bossId, period, maxAttempts);
        if (updated != 1) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "本周挑战次数已用完（每周 " + maxAttempts + " 次），下周一重置");
        }
    }

    /**
     * 实际要发的奖励项。
     *
     * <p>{@code count<=0} 的条目是「不发」，不是「发 0」——
     * 后者会被 {@link SettleService.Change} 当成无效流水拒掉（它明确禁止 delta=0）。
     */
    private static List<DropDef.Item> grantedItems(List<DropDef.Item> items) {
        List<DropDef.Item> out = new ArrayList<>();
        if (items == null) {
            return out;
        }
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null || it.key().isBlank() || it.count() <= 0) {
                continue;
            }
            out.add(it);
        }
        return out;
    }

    /** 发奖励：不论胜负都发配置里的一份。 */
    private Map<String, Long> grantRewards(long playerId, String rid, List<DropDef.Item> items) {
        if (items.isEmpty()) {
            return Map.of();
        }
        List<SettleService.Change> changes = new ArrayList<>();
        for (DropDef.Item it : items) {
            changes.add(new SettleService.Change(it.key(), it.count()));
        }
        return settle.settle(playerId, changes, REASON_WORLD_BOSS, rid);
    }

    /** 表里的 bossPhases → 引擎的 BossPhase（口径一致：hpPctBelow 万分比、buffId 引用 buff.json）。 */
    private static List<BattleMode.BossPhase> bossPhasesOf(WorldBossDef.Boss boss) {
        List<BattleMode.BossPhase> out = new ArrayList<>(boss.bossPhases().size());
        for (WorldBossDef.Phase p : boss.bossPhases()) {
            out.add(new BattleMode.BossPhase(p.hpPctBelow(), p.buffId()));
        }
        return out;
    }

    // ---------------------------------------------------------------- 伤害统计

    /**
     * 从战报事件流里统计玩家造成的伤害。
     *
     * <p><b>为什么只能从事件流里算</b>：客户端播放的就是这份事件流，
     * 玩家看到的飘字数字是这些 DAMAGE 事件累加出来的。
     * 服务端另算一套（按战力估算、或者让引擎直接吐一个总数），
     * 就会出现「玩家打了 12000，榜单只有 9800」——这种不一致一旦出现就没法解释，
     * 玩家会认为榜单在吞伤害。
     *
     * <p><b>口径与引擎的胜负判定完全一致</b>：{@code BattleEngine.damageBySide(1)} 做的也是
     * 「把 src 属于我方（side=1）的 DAMAGE 事件累加」。所以榜单分数与战报里
     * 「按伤害排名」的 WIN/LOSE 说的是同一件事，不会出现「赢的人伤害更低」。
     *
     * @param report 战报（{@code report.events} + {@code report.units}）
     * @return 我方造成的总伤害
     */
    static long damageOf(Map<String, Object> report) {
        Set<String> mine = playerUnitIds(report);
        long sum = 0L;
        for (Map<String, Object> e : eventsOf(report)) {
            if (!EVENT_DAMAGE.equals(String.valueOf(e.get("type")))) {
                continue;
            }
            Object src = e.get("src");
            if (src == null) {
                continue;
            }
            String srcId = String.valueOf(src);
            // 战报里我方单位 id 是 p{slot}（SkillExecutor.unitIdOf 的约定）。
            // 优先用单位快照判阵营；快照缺失时退回前缀规则——宁可算出一个数，也不要静默算成 0。
            boolean fromPlayer = mine.isEmpty() ? srcId.startsWith("p") : mine.contains(srcId);
            if (fromPlayer) {
                sum += longOf(e.get("value"));
            }
        }
        return sum;
    }

    /** 战报里我方（side=1）的单位 id 集合。 */
    private static Set<String> playerUnitIds(Map<String, Object> report) {
        Set<String> ids = new HashSet<>();
        Object units = report.get("units");
        if (units instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m && intOf(m.get("side")) == SIDE_PLAYER) {
                    Object uid = m.get("unitId");
                    if (uid != null) {
                        ids.add(String.valueOf(uid));
                    }
                }
            }
        }
        return ids;
    }

    /** 战报事件流。 */
    private static List<Map<String, Object>> eventsOf(Map<String, Object> report) {
        List<Map<String, Object>> out = new ArrayList<>();
        Object events = report.get("events");
        if (events instanceof List<?> list) {
            for (Object o : list) {
                if (o instanceof Map<?, ?> m) {
                    @SuppressWarnings("unchecked")
                    Map<String, Object> row = (Map<String, Object>) m;
                    out.add(row);
                }
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- 查询

    /** 本周自己在各 Boss 上的记录：bossId -> 行。 */
    private Map<Integer, Map<String, Object>> myRecords(long playerId, String period) {
        Map<Integer, Map<String, Object>> out = new LinkedHashMap<>();
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT boss_id, damage, attempts, best_damage FROM world_boss_record "
                        + "WHERE player_id = ? AND period = ?", playerId, period)) {
            out.put(intOf(row.get("boss_id")), row);
        }
        return out;
    }

    /** 本周自己在某个 Boss 上的记录。 */
    private Map<String, Object> myRecord(long playerId, int bossId, String period) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT damage, attempts, best_damage FROM world_boss_record "
                        + "WHERE player_id = ? AND boss_id = ? AND period = ?",
                playerId, bossId, period);
        return rows.isEmpty() ? Map.of() : rows.get(0);
    }

    /** 玩家所在区服。 */
    private int serverIdOf(long playerId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT server_id FROM player WHERE id = ?", Integer.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在：" + playerId);
        }
        return rows.get(0);
    }

    /** 读世界 Boss 配置（shared-config 优先，内置 provisional 兜底；读一次缓住）。 */
    private WorldBossDef loadDef() {
        WorldBossDef d = cached;
        if (d == null) {
            d = config.read("world-boss", WorldBossDef.class);
            if (d.rows().isEmpty()) {
                throw new IllegalStateException("world-boss.json 里一个 Boss 都没有");
            }
            cached = d;
        }
        return d;
    }

    /** 回合上限：表里没写（<= 0）就用 const 表的全局上限。 */
    private int maxRoundsOf(WorldBossDef.Boss boss) {
        return boss.maxRounds() > 0 ? boss.maxRounds() : sharedConfig.requireConstInt("battle.max_rounds");
    }

    /** 按 id 找 Boss；找不到直接拒，不静默挑一个近似的。 */
    private static WorldBossDef.Boss findBoss(WorldBossDef def, int bossId) {
        for (WorldBossDef.Boss b : def.rows()) {
            if (b.id() == bossId) {
                return b;
            }
        }
        throw new BizException(ErrorCode.PARAM_INVALID, "世界 Boss 不存在：" + bossId);
    }

    /** 奖励行（给客户端展示）。 */
    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> items) {
        List<Map<String, Object>> rows = new ArrayList<>();
        if (items == null) {
            return rows;
        }
        for (DropDef.Item it : items) {
            if (it == null || it.key() == null) {
                continue;
            }
            rows.add(Map.of("key", it.key(), "count", it.count()));
        }
        return rows;
    }

    private static int intOf(Object v) {
        if (v instanceof Number n) {
            return n.intValue();
        }
        if (v == null) {
            return 0;
        }
        try {
            return Integer.parseInt(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0;
        }
    }

    private static long longOf(Object v) {
        if (v instanceof Number n) {
            return n.longValue();
        }
        if (v == null) {
            return 0L;
        }
        try {
            return Long.parseLong(String.valueOf(v));
        } catch (NumberFormatException e) {
            return 0L;
        }
    }
}
