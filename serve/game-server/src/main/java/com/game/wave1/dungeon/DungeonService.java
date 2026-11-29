package com.game.wave1.dungeon;

import com.game.biz.BattleService;
import com.game.biz.IdleService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.sim.BattleMode;
import com.game.wave1.Wave1Config;
import com.game.wave1.Wave1Mode;
import com.game.wave1.Wave1Time;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 日常副本：经验副本 / 金币副本 / 装备副本。
 *
 * <p>三种副本共用这一份流程，差异全在配置里：
 * <ul>
 *   <li>经验副本：{@code exp} 给玩家经验，奖励里是少量银两；</li>
 *   <li>金币副本：奖励以银两为主；</li>
 *   <li>装备副本：奖励里有装备道具（{@code rewards[].key} 不是四种货币，
 *       结算会把它当道具落进 {@code player_item}）。</li>
 * </ul>
 *
 * <p>三条口径与主线（{@link BattleService#challenge}）保持一致，副本是主线的一个
 * 变体，不该有第二套规则：
 * <ol>
 *   <li><b>失败不扣体力、不发奖</b>：体力只在胜利时扣；</li>
 *   <li><b>体力在开打前就查</b>：打赢了才发现扣不动，玩家看到的是"胜利了却没结算"；</li>
 *   <li><b>开战统一走 {@link BattleService#challengeWave1}</b>：战报外形、种子派生、
 *       敌方属性算法与结算都只有一份实现。</li>
 * </ol>
 *
 * <p><b>经验不是结算资产</b>：结算只认 coin / silver / stamina / diamond 与道具 id，
 * 经验走 {@code player.exp} 直接加。它不写 asset_log——那张表记的是"钱包余额"语义
 * （变动前后各多少），经验是养成进度不是余额，硬塞进去只会让对账口径变脏。
 */
@Profile("!local")
@Service
public class DungeonService {

    /** 结算来源，写进 asset_log.reason：日报与客诉按来源聚合时能认出副本收益。 */
    public static final String REASON_DUNGEON = "DUNGEON";

    /** 我方最多上阵人数（君主 1 + 将 5）。只用于战报与战力展示，不限制实际上阵。 */
    private static final int TEAM_SIZE = 6;

    private final JdbcTemplate jdbc;
    private final Wave1Config wave1Config;
    private final SharedConfig sharedConfig;
    private final BattleService battle;
    private final SettleService settle;
    private final IdleService idle;

    /**
     * 配置缓存。
     *
     * <p>每次请求都读一次盘太慢，读一次缓住即可：数值表是"改表即重启"的量级
     * （与 shared-config 其余表同一口径），在这里做热更只会带来"一半请求用新表、
     * 一半用旧表"的鬼故事。
     */
    private volatile DungeonDef def;

    public DungeonService(JdbcTemplate jdbc, Wave1Config wave1Config, SharedConfig sharedConfig,
                          BattleService battle, SettleService settle, IdleService idle) {
        this.jdbc = jdbc;
        this.wave1Config = wave1Config;
        this.sharedConfig = sharedConfig;
        this.battle = battle;
        this.settle = settle;
        this.idle = idle;
    }

    // ---------------------------------------------------------------- 查询

    /**
     * 副本面板：三种副本 + 今日已用次数 / 上限 + 每层是否已首通。
     *
     * <p>次数与首通都<b>真读库</b>：面板是玩家决定"今天还打不打"的唯一依据，
     * 拿假数据糊弄过去，玩家打完了才发现次数没了——这是最容易出客诉的一处。
     *
     * @param playerId 玩家
     * @return 面板数据（period 为今日的日期串，跨零点自然换天）
     */
    public Map<String, Object> list(long playerId) {
        String period = Wave1Time.todayPeriod();
        // 体力先结算恢复再回：面板上的体力必须是"现在就能用"的数。
        idle.regenStamina(playerId);

        List<Map<String, Object>> modes = new ArrayList<>();
        for (DungeonDef.Mode mode : def().modes()) {
            Progress progress = progressOf(playerId, mode.modeId(), period);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("modeId", mode.modeId());
            m.put("key", mode.key());
            m.put("name", mode.name());
            m.put("dailyLimit", mode.dailyLimit());
            m.put("staminaCost", mode.staminaCost());
            m.put("attempts", progress.attempts());
            m.put("clears", progress.clears());
            m.put("remaining", remainingOf(mode, progress));
            List<Map<String, Object>> levels = new ArrayList<>();
            for (DungeonDef.Level level : mode.levels()) {
                Map<String, Object> l = new LinkedHashMap<>();
                l.put("level", level.level());
                l.put("exp", level.exp());
                l.put("firstClear", floorCleared(playerId, mode.modeId(), level.level()));
                l.put("rewards", rewardRows(level.rewards()));
                l.put("firstRewards", rewardRows(level.firstRewards()));
                levels.add(l);
            }
            m.put("levels", levels);
            modes.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", period);
        out.put("modes", modes);
        out.put("stamina", settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L));
        return out;
    }

    // ---------------------------------------------------------------- 挑战

    /**
     * 挑战一层副本。
     *
     * <p>幂等由调用方（控制器）用 {@code rid} 在外层包住；本方法自身不处理 rid。
     *
     * @param playerId 挑战者
     * @param modeId   副本 id（2 经验 / 3 金币 / 4 装备）
     * @param levelNo  层号
     * @param rid      请求 id（进战报 id 与资产流水）
     * @return 与主线同形的响应，另带副本专属字段（exp / attempts / remaining …）
     */
    @Transactional
    public Map<String, Object> challenge(long playerId, int modeId, int levelNo, String rid) {
        DungeonDef.Mode mode = requireMode(modeId);
        DungeonDef.Level level = requireLevel(mode, levelNo);
        String period = Wave1Time.todayPeriod();

        // 顺序：先看次数、再看体力。次数用完是"今天不用来了"，体力不够是"等一会儿再来"，
        // 客户端的引导完全不同；反过来提示，玩家会以为是自己体力出了问题。
        Progress progress = progressOf(playerId, mode.modeId(), period);
        if (mode.dailyLimit() > 0 && progress.attempts() >= mode.dailyLimit()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "今日「" + mode.name() + "」次数已用完（上限 "
                    + mode.dailyLimit() + " 次），明天再来");
        }

        // 体力：先结算自然恢复再判断，否则"刚恢复的那几点"不算数。
        idle.regenStamina(playerId);
        long stamina = settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L);
        if (mode.staminaCost() > 0 && stamina < mode.staminaCost()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "体力不足：本次需要 " + mode.staminaCost()
                    + " 点，当前 " + stamina + " 点");
        }

        // 首通判定必须在开战前做完：奖励清单是开战的入参，打完再算就漏发首通奖励。
        // 做法是"先占位、输了再撤"：并发打同一层时第二个请求会卡在主键上，
        // 等第一个事务结束才拿到结果——首通奖励因此只会发一次。
        String battleId = "BR_" + rid;
        boolean firstClear = reserveFirstClear(playerId, mode.modeId(), levelNo, battleId);

        List<DropDef.Item> rewards = rewardsOf(level, firstClear);
        BattleService.Wave1BattleRequest req = new BattleService.Wave1BattleRequest(
                mode.modeId(), battleIdOf(mode.modeId(), levelNo), level.enemies(),
                battleMode(mode, level), maxRoundsOf(mode), rewards, REASON_DUNGEON);
        Map<String, Object> out = battle.challengeWave1(playerId, rid, req);

        boolean won = "WIN".equals(String.valueOf(out.get("result")));
        long gainedExp = 0L;
        if (won) {
            // 体力与主线同一口径：赢了才扣，输了不扣（失败不扣资源）。
            if (mode.staminaCost() > 0) {
                settle.settle(playerId,
                        List.of(new SettleService.Change(SettleService.STAMINA, -mode.staminaCost())),
                        REASON_DUNGEON, rid);
            }
            gainedExp = level.exp();
            if (gainedExp > 0) {
                jdbc.update("UPDATE player SET exp = exp + ? WHERE id = ?", gainedExp, playerId);
            }
        } else if (firstClear) {
            // 输了要撤掉刚才占的首通行：打过一次不等于首通已发。
            releaseFirstClear(playerId, mode.modeId(), levelNo, battleId);
        }
        // 打输了就把奖励清单清空：奖励是开战前算好的（首通判定要早），
        // 但输了没发。留着清单会让客户端显示"战利品 +200 银两"——
        // 主线在打输时给的是空清单，这里保持同一口径。
        if (!won) {
            out.put("rewards", List.of());
        }

        // 次数与通关数：挑战一次记一次，打赢才算通关。
        long serverId = requireServerId(playerId);
        bumpProgress(playerId, serverId, mode.modeId(), period, won);

        out.put("modeId", mode.modeId());
        out.put("level", levelNo);
        out.put("firstClear", won && firstClear);
        out.put("expGained", gainedExp);
        out.put("exp", expOf(playerId));
        out.put("playerLevel", playerLevelOf(playerId));
        out.put("balances", balancesWith(out.get("balances"), playerId));
        Progress after = progressOf(playerId, mode.modeId(), period);
        out.put("attempts", after.attempts());
        out.put("clears", after.clears());
        out.put("remaining", remainingOf(mode, after));
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /** 配置（读一次缓住）。 */
    private DungeonDef def() {
        DungeonDef d = def;
        if (d == null) {
            d = wave1Config.read("dungeon", DungeonDef.class);
            if (d.modes().isEmpty()) {
                throw new IllegalStateException("dungeon.json 没有配置任何副本");
            }
            def = d;
        }
        return d;
    }

    /** 副本：只认三种日常副本，塔与 Boss 的 id 不能从这个口子进来。 */
    private DungeonDef.Mode requireMode(int modeId) {
        if (modeId != Wave1Mode.DUNGEON_EXP && modeId != Wave1Mode.DUNGEON_GOLD
                && modeId != Wave1Mode.DUNGEON_EQUIP) {
            throw new BizException(ErrorCode.PARAM_INVALID, "副本不存在：modeId=" + modeId);
        }
        for (DungeonDef.Mode mode : def().modes()) {
            if (mode.modeId() == modeId) {
                return mode;
            }
        }
        throw new BizException(ErrorCode.PARAM_INVALID, "副本不存在：modeId=" + modeId);
    }

    /** 层：不存在就是不存在，别拿"最后一层"顶替。 */
    private DungeonDef.Level requireLevel(DungeonDef.Mode mode, int levelNo) {
        for (DungeonDef.Level level : mode.levels()) {
            if (level.level() == levelNo) {
                return level;
            }
        }
        throw new BizException(ErrorCode.PARAM_INVALID,
                "副本层不存在：" + mode.name() + " 第 " + levelNo + " 层");
    }

    /**
     * 本次该发什么。
     *
     * <p>首通是<b>额外</b>的一份，不顶替常规那份（与主线首通同口径）：
     * 配置写了 {@code firstRewards} 就用它，没写就额外再发一份常规奖励——
     * 首通至少要比重复通关多一点，否则玩家没有理由先打新层。
     *
     * <p>同一 key 的多条在这里合并：合并后的每一项都是原子的，
     * 结算层再合并一次就等于没合并（客户端看到的奖励列表还会是两条）。
     */
    private static List<DropDef.Item> rewardsOf(DungeonDef.Level level, boolean firstClear) {
        Map<String, Long> merged = new LinkedHashMap<>();
        if (firstClear) {
            List<DropDef.Item> first = level.firstRewards().isEmpty() ? level.rewards() : level.firstRewards();
            for (DropDef.Item item : first) {
                merged.merge(item.key(), item.count(), Long::sum);
            }
        }
        for (DropDef.Item item : level.rewards()) {
            merged.merge(item.key(), item.count(), Long::sum);
        }
        List<DropDef.Item> out = new ArrayList<>(merged.size());
        for (Map.Entry<String, Long> e : merged.entrySet()) {
            out.add(new DropDef.Item(e.getKey(), e.getValue()));
        }
        return out;
    }

    /**
     * 本次战斗的战斗规则。
     *
     * <p>副本是"清场即胜"的常规玩法：不带能量条、不带替补、不带助战、不带天平、
     * 不带入场 buff。{@code modeId} 用副本自己的 id（2/3/4）——它同时进战报表与
     * 种子派生，换个玩法就该换一场战斗；而 modeId=0 在引擎里是"兼容模式"的保留值，
     * 不能拿来用。
     *
     * <p>平局判防守方（敌方）胜：与主线一致，避免副本打出一个客户端不知道怎么显示的 DRAW。
     */
    private BattleMode battleMode(DungeonDef.Mode mode, DungeonDef.Level level) {
        return new BattleMode(mode.modeId(), maxRoundsOf(mode), TEAM_SIZE, level.enemies().size(),
                false, false, false,
                BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L,
                List.of(), List.of());
    }

    /** 回合上限：配置没写就用 const 表的全局上限。 */
    private int maxRoundsOf(DungeonDef.Mode mode) {
        return mode.maxRounds() > 0 ? mode.maxRounds() : (int) sharedConfig.requireConst("battle.max_rounds");
    }

    /**
     * 战报 id 段。
     *
     * <p>参与种子派生，所以必须按"副本 + 层"分段：不同层是不同的一场战斗，
     * 用同一个 id 段会让两层共用同一条随机序列。
     */
    private static int battleIdOf(int modeId, int levelNo) {
        return modeId * 1000 + levelNo;
    }

    /**
     * 占首通：写入即首通，重复写不算。
     *
     * <p>用 INSERT IGNORE 而不是"先查有没有再插"：两步之间会被并发插进来，
     * 两个请求同时判定为首通，首通奖励就发了两份。
     *
     * @return true = 本次是首通（插入成功）
     */
    private boolean reserveFirstClear(long playerId, int modeId, int levelNo, String battleId) {
        long serverId = requireServerId(playerId);
        int inserted = jdbc.update("INSERT IGNORE INTO dungeon_floor_log "
                        + "(player_id, server_id, mode_id, level, battle_id) VALUES (?, ?, ?, ?, ?)",
                playerId, serverId, modeId, levelNo, battleId);
        return inserted == 1;
    }

    /** 输了：撤掉占位的首通行（只撤自己刚占的那一条）。 */
    private void releaseFirstClear(long playerId, int modeId, int levelNo, String battleId) {
        jdbc.update("DELETE FROM dungeon_floor_log "
                        + "WHERE player_id = ? AND mode_id = ? AND level = ? AND battle_id = ?",
                playerId, modeId, levelNo, battleId);
    }

    /** 这一层是否已经首通过。 */
    private boolean floorCleared(long playerId, int modeId, int levelNo) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM dungeon_floor_log WHERE player_id = ? AND mode_id = ? AND level = ?",
                Integer.class, playerId, modeId, levelNo);
        return n != null && n > 0;
    }

    /** 今日次数与通关数。 */
    private Progress progressOf(long playerId, int modeId, String period) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT attempts, clears FROM dungeon_record WHERE player_id = ? AND mode_id = ? AND period = ?",
                playerId, modeId, period);
        if (rows.isEmpty()) {
            return new Progress(0, 0);
        }
        Map<String, Object> row = rows.get(0);
        return new Progress(((Number) row.get("attempts")).intValue(),
                ((Number) row.get("clears")).intValue());
    }

    /**
     * 记一次挑战。
     *
     * <p>attempts 记的是"挑战次数"：打输也占一次（它是次数，不是通关数）。
     * clears 只在打赢时加。两个数分开，是因为"今天打了三次"与"今天通了几次"
     * 是两件事，合成一个就再也分不清首通判定和次数判定。
     */
    private void bumpProgress(long playerId, long serverId, int modeId, String period, boolean won) {
        int clearDelta = won ? 1 : 0;
        jdbc.update("INSERT INTO dungeon_record (player_id, server_id, mode_id, period, attempts, clears) "
                        + "VALUES (?, ?, ?, ?, 1, ?) "
                        + "ON DUPLICATE KEY UPDATE attempts = attempts + 1, clears = clears + ?",
                playerId, serverId, modeId, period, clearDelta, clearDelta);
    }

    /** 剩余次数；dailyLimit <= 0 表示不限次。 */
    private static int remainingOf(DungeonDef.Mode mode, Progress progress) {
        if (mode.dailyLimit() <= 0) {
            return -1;
        }
        return Math.max(0, mode.dailyLimit() - progress.attempts());
    }

    private long requireServerId(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /** 玩家当前总经验。 */
    private long expOf(long playerId) {
        Long exp = jdbc.queryForObject("SELECT exp FROM player WHERE id = ?", Long.class, playerId);
        return exp == null ? 0L : exp;
    }

    /** 玩家当前等级（没有等级曲线表，等级由内容线补表后再接，这里只如实回读）。 */
    private int playerLevelOf(long playerId) {
        Integer lv = jdbc.queryForObject("SELECT level FROM player WHERE id = ?", Integer.class, playerId);
        return lv == null ? 1 : lv;
    }

    /** 余额：把体力并进去（战斗结算只回奖励项，体力是另外扣的）。 */
    private Map<String, Long> balancesWith(Object raw, long playerId) {
        Map<String, Long> out = new LinkedHashMap<>();
        if (raw instanceof Map<?, ?> map) {
            for (Map.Entry<?, ?> e : map.entrySet()) {
                if (e.getValue() instanceof Number n) {
                    out.put(String.valueOf(e.getKey()), n.longValue());
                }
            }
        }
        out.put(SettleService.STAMINA, settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L));
        return out;
    }

    /** 奖励行（与主线战报里的 rewards 同形）。 */
    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>(items.size());
        for (DropDef.Item item : items) {
            out.add(Map.of("key", item.key(), "count", item.count()));
        }
        return out;
    }

    /** 今日次数与通关数。 */
    private record Progress(int attempts, int clears) {
    }
}
