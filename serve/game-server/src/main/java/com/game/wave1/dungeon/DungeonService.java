package com.game.wave1.dungeon;

import com.game.biz.BattleService;
import com.game.biz.IdleService;
import com.game.biz.LineupService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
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
 * <p>三种副本共用这一份流程，差异全在 {@code dungeon.json} 里（{@code type} = EXP / COIN / EQUIP，
 * 每种 3 档）。表是扁平的 rows，这里按 {@code type} 分组：同一个 type 的行共用 modeId 与
 * 每日次数，{@code level}（档位号）= 该 type 内按 id 升序的序号（1 起）。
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
 * <p><b>奖励只认 dropId</b>：常规奖励 {@code dropId}、首通额外 {@code firstDropId}，
 * 都经 {@link SharedConfig#dropItems} 从 drop.json 解——与主线 / 任务 / 抽卡同一套。
 * 权威表没有「玩家经验」字段，所以副本不再直接加 {@code player.exp}。
 *
 * <p><b>unlockLevel 只下发不拦截</b>：服务端目前没有维护中的玩家等级
 * （{@code player.level} 从不更新，君主等级 = 链接卡等级），按哪个等级拦需要产品拍板，
 * 这里先把内容线的值原样给客户端展示。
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
    private final LineupService lineups;

    /**
     * 配置缓存。
     *
     * <p>每次请求都读一次盘太慢，读一次缓住即可：数值表是"改表即重启"的量级
     * （与 shared-config 其余表同一口径），在这里做热更只会带来"一半请求用新表、
     * 一半用旧表"的鬼故事。
     */
    private volatile List<Mode> modes;

    public DungeonService(JdbcTemplate jdbc, Wave1Config wave1Config, SharedConfig sharedConfig,
                          BattleService battle, SettleService settle, IdleService idle, LineupService lineups) {
        this.jdbc = jdbc;
        this.wave1Config = wave1Config;
        this.sharedConfig = sharedConfig;
        this.battle = battle;
        this.settle = settle;
        this.idle = idle;
        this.lineups = lineups;
    }

    /**
     * 一种副本（{@code type}）+ 它的难度档。
     *
     * @param type       EXP / COIN / EQUIP
     * @param modeId     战斗模式 id（11/12/13），同 type 各档一致
     * @param dailyCount 每日次数上限，同 type 各档一致（按副本记，不按档记）
     * @param tiers      难度档，按 id 升序；下标 + 1 就是 {@code level}
     */
    public record Mode(String type, int modeId, int dailyCount, List<DungeonDef.Row> tiers) {

        /** 第 {@code level} 档（从 1 起）；不存在返回 null，不拿"最后一档"顶替。 */
        public DungeonDef.Row tier(int level) {
            if (level < 1 || level > tiers.size()) {
                return null;
            }
            return tiers.get(level - 1);
        }
    }

    // ---------------------------------------------------------------- 查询

    /**
     * 副本面板：三种副本 + 今日已用次数 / 上限 + 每档是否已首通。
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

        List<Map<String, Object>> modeViews = new ArrayList<>();
        for (Mode mode : modes()) {
            Progress progress = progressOf(playerId, mode.modeId(), period);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("modeId", mode.modeId());
            m.put("type", mode.type());
            m.put("dailyLimit", mode.dailyCount());
            m.put("attempts", progress.attempts());
            m.put("clears", progress.clears());
            m.put("remaining", remainingOf(mode, progress));
            List<Map<String, Object>> levels = new ArrayList<>();
            for (int i = 0; i < mode.tiers().size(); i++) {
                DungeonDef.Row tier = mode.tiers().get(i);
                int level = i + 1;
                Map<String, Object> l = new LinkedHashMap<>();
                l.put("level", level);
                l.put("id", tier.id());
                l.put("nameTerm", tier.nameTerm());
                l.put("descTerm", tier.descTerm());
                l.put("unlockLevel", tier.unlockLevel());
                l.put("staminaCost", tier.stamina());
                l.put("maxRounds", maxRoundsOf(tier));
                l.put("enemyPower", tier.enemyPower());
                l.put("enemyPowerCalc", lineups.power(lineups.enemySide(enemyStageOf(tier))));
                l.put("monsters", enemyPreview(tier.monsters()));
                l.put("firstClear", floorCleared(playerId, mode.modeId(), level));
                l.put("dropId", tier.dropId());
                l.put("firstDropId", tier.firstDropId());
                l.put("rewards", rewardRows(sharedConfig.dropItems(tier.dropId())));
                l.put("firstRewards", rewardRows(sharedConfig.dropItems(tier.firstDropId())));
                levels.add(l);
            }
            m.put("levels", levels);
            modeViews.add(m);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("period", period);
        out.put("modes", modeViews);
        out.put("stamina", settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L));
        return out;
    }

    // ---------------------------------------------------------------- 挑战

    /**
     * 挑战一档副本。
     *
     * <p>幂等由调用方（控制器）用 {@code rid} 在外层包住；本方法自身不处理 rid。
     *
     * @param playerId 挑战者
     * @param modeId   副本 modeId（11 经验 / 12 金币 / 13 装备）
     * @param levelNo  档位号（该副本内从 1 起）
     * @param rid      请求 id（进战报 id 与资产流水）
     * @return 与主线同形的响应，另带副本专属字段（attempts / remaining …）
     */
    @Transactional
    public Map<String, Object> challenge(long playerId, int modeId, int levelNo, String rid) {
        Mode mode = requireMode(modeId);
        DungeonDef.Row tier = requireTier(mode, levelNo);
        String period = Wave1Time.todayPeriod();

        // 顺序：先看次数、再看体力。次数用完是"今天不用来了"，体力不够是"等一会儿再来"，
        // 客户端的引导完全不同；反过来提示，玩家会以为是自己体力出了问题。
        Progress progress = progressOf(playerId, mode.modeId(), period);
        if (mode.dailyCount() > 0 && progress.attempts() >= mode.dailyCount()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "今日「" + mode.type() + "」副本次数已用完（上限 "
                    + mode.dailyCount() + " 次），明天再来");
        }

        // 体力：先结算自然恢复再判断，否则"刚恢复的那几点"不算数。
        idle.regenStamina(playerId);
        long stamina = settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L);
        if (tier.stamina() > 0 && stamina < tier.stamina()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "体力不足：本次需要 " + tier.stamina()
                    + " 点，当前 " + stamina + " 点");
        }

        // 首通判定必须在开战前做完：奖励清单是开战的入参，打完再算就漏发首通奖励。
        // 做法是"先占位、输了再撤"：并发打同一层时第二个请求会卡在主键上，
        // 等第一个事务结束才拿到结果——首通奖励因此只会发一次。
        String battleId = "BR_" + rid;
        boolean firstClear = reserveFirstClear(playerId, mode.modeId(), levelNo, battleId);

        List<DropDef.Item> rewards = rewardsOf(tier, firstClear);
        BattleService.Wave1BattleRequest req = new BattleService.Wave1BattleRequest(
                mode.modeId(), battleIdOf(mode.modeId(), levelNo),
                BattleService.Wave1Enemy.ofAll(tier.monsters()),
                battleMode(mode, tier), maxRoundsOf(tier), rewards, REASON_DUNGEON);
        Map<String, Object> out = battle.challengeWave1(playerId, rid, req);

        boolean won = "WIN".equals(String.valueOf(out.get("result")));
        if (won) {
            // 体力与主线同一口径：赢了才扣，输了不扣（失败不扣资源）。
            if (tier.stamina() > 0) {
                settle.settle(playerId,
                        List.of(new SettleService.Change(SettleService.STAMINA, -tier.stamina())),
                        REASON_DUNGEON, rid);
            }
        } else {
            if (firstClear) {
                // 输了要撤掉刚才占的首通行：打过一次不等于首通已发。
                releaseFirstClear(playerId, mode.modeId(), levelNo, battleId);
            }
            // 打输了就把奖励清单清空：奖励是开战前算好的（首通判定要早），
            // 但输了没发。留着清单会让客户端显示"战利品 +200 银两"——
            // 主线在打输时给的是空清单，这里保持同一口径。
            out.put("rewards", List.of());
        }

        // 次数与通关数：挑战一次记一次，打赢才算通关。
        long serverId = requireServerId(playerId);
        bumpProgress(playerId, serverId, mode.modeId(), period, won);

        out.put("modeId", mode.modeId());
        out.put("type", mode.type());
        out.put("level", levelNo);
        out.put("dungeonId", tier.id());
        out.put("firstClear", won && firstClear);
        out.put("balances", balancesWith(out.get("balances"), playerId));
        Progress after = progressOf(playerId, mode.modeId(), period);
        out.put("attempts", after.attempts());
        out.put("clears", after.clears());
        out.put("remaining", remainingOf(mode, after));
        return out;
    }

    // ---------------------------------------------------------------- 内部

    /**
     * 配置（读一次缓住）：权威表的扁平 rows 按 type 分组成副本。
     *
     * <p>同 type 各档的 modeId / dailyCount 必须一致，不一致直接炸：次数是按 modeId 记的，
     * 两档写不同的 modeId 等于把一种副本拆成两种，玩家会在同一个面板里看到两份次数。
     */
    private List<Mode> modes() {
        List<Mode> m = modes;
        if (m == null) {
            m = group(wave1Config.read("dungeon", DungeonDef.class));
            modes = m;
        }
        return m;
    }

    private static List<Mode> group(DungeonDef def) {
        if (def.rows().isEmpty()) {
            throw new IllegalStateException("dungeon.json 没有配置任何副本");
        }
        Map<String, List<DungeonDef.Row>> byType = new LinkedHashMap<>();
        for (DungeonDef.Row r : def.rows()) {
            if (r.type() == null || r.type().isBlank()) {
                throw new IllegalStateException("dungeon.json 第 " + r.id() + " 行没有 type");
            }
            if (!Wave1Mode.isDungeon(r.modeId())) {
                throw new IllegalStateException("dungeon.json 第 " + r.id() + " 行的 modeId=" + r.modeId()
                        + " 不是日常副本的 modeId（" + Wave1Mode.DUNGEON_EXP + "/" + Wave1Mode.DUNGEON_COIN
                        + "/" + Wave1Mode.DUNGEON_EQUIP + "）");
            }
            if (r.monsters().isEmpty()) {
                throw new IllegalStateException("dungeon.json 第 " + r.id() + " 行没有配敌人");
            }
            byType.computeIfAbsent(r.type(), k -> new ArrayList<>()).add(r);
        }
        List<Mode> out = new ArrayList<>();
        Map<Integer, String> typeByModeId = new LinkedHashMap<>();
        for (Map.Entry<String, List<DungeonDef.Row>> e : byType.entrySet()) {
            List<DungeonDef.Row> tiers = new ArrayList<>(e.getValue());
            tiers.sort(java.util.Comparator.comparingInt(DungeonDef.Row::id));
            DungeonDef.Row first = tiers.get(0);
            for (DungeonDef.Row r : tiers) {
                if (r.modeId() != first.modeId()) {
                    throw new IllegalStateException("dungeon.json type=" + e.getKey() + " 各档的 modeId 不一致：第 "
                            + first.id() + " 行是 " + first.modeId() + "，第 " + r.id() + " 行是 " + r.modeId());
                }
                if (r.dailyCount() != first.dailyCount()) {
                    throw new IllegalStateException("dungeon.json type=" + e.getKey()
                            + " 各档的 dailyCount 不一致：第 " + first.id() + " 行是 " + first.dailyCount()
                            + "，第 " + r.id() + " 行是 " + r.dailyCount());
                }
            }
            String other = typeByModeId.put(first.modeId(), e.getKey());
            if (other != null) {
                throw new IllegalStateException("dungeon.json type=" + e.getKey() + " 与 type=" + other
                        + " 共用 modeId=" + first.modeId());
            }
            out.add(new Mode(e.getKey(), first.modeId(), first.dailyCount(), List.copyOf(tiers)));
        }
        return List.copyOf(out);
    }

    /** 副本：只认三种日常副本的 modeId，塔与 Boss 的 id 不能从这个口子进来。 */
    private Mode requireMode(int modeId) {
        if (!Wave1Mode.isDungeon(modeId)) {
            throw new BizException(ErrorCode.PARAM_INVALID, "副本不存在：modeId=" + modeId);
        }
        for (Mode mode : modes()) {
            if (mode.modeId() == modeId) {
                return mode;
            }
        }
        throw new BizException(ErrorCode.PARAM_INVALID, "副本不存在：modeId=" + modeId);
    }

    /** 档位：不存在就是不存在，别拿"最后一档"顶替。 */
    private static DungeonDef.Row requireTier(Mode mode, int levelNo) {
        DungeonDef.Row tier = mode.tier(levelNo);
        if (tier == null) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "副本档位不存在：" + mode.type() + " 第 " + levelNo + " 档");
        }
        return tier;
    }

    /**
     * 本次该发什么。
     *
     * <p>首通是<b>额外</b>的一份，不顶替常规那份（与主线首通同口径）：
     * {@code firstDropId} 配了就发 drop.json 里那份，没配（0）就只发常规——
     * 内容线已经在表里给了首通档，这里不再像 provisional 时期那样"没配就再发一份常规"。
     *
     * <p>同一 key 的多条在这里合并：合并后的每一项都是原子的，
     * 结算层再合并一次就等于没合并（客户端看到的奖励列表还会是两条）。
     */
    private List<DropDef.Item> rewardsOf(DungeonDef.Row tier, boolean firstClear) {
        Map<String, Long> merged = new LinkedHashMap<>();
        if (firstClear) {
            for (DropDef.Item item : sharedConfig.dropItems(tier.firstDropId())) {
                merged.merge(item.key(), item.count(), Long::sum);
            }
        }
        for (DropDef.Item item : sharedConfig.dropItems(tier.dropId())) {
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
     * 不带入场 buff（内容线契约：modeId 11/12/13 = ANNIHILATE / 无能量 / 无替补）。
     * {@code modeId} 用表里的值——它同时进战报表与种子派生，换个玩法就该换一场战斗；
     * 而 modeId=0 在引擎里是"兼容模式"的保留值，不能拿来用。
     *
     * <p>平局判防守方（敌方）胜：与主线一致，避免副本打出一个客户端不知道怎么显示的 DRAW。
     */
    private BattleMode battleMode(Mode mode, DungeonDef.Row tier) {
        return new BattleMode(mode.modeId(), maxRoundsOf(tier), TEAM_SIZE, tier.monsters().size(),
                false, false, false,
                BattleMode.WIN_ANNIHILATE, true, 0L, 0, 0L,
                List.of(), List.of());
    }

    /** 回合上限：配置没写就用 const 表的全局上限。 */
    private int maxRoundsOf(DungeonDef.Row tier) {
        return tier.maxRounds() > 0 ? tier.maxRounds() : sharedConfig.requireConstInt("battle.max_rounds");
    }

    /**
     * 战报 id 段。
     *
     * <p>参与种子派生，所以必须按"副本 + 档"分段：不同档是不同的一场战斗，
     * 用同一个 id 段会让两档共用同一条随机序列。
     * 11001~ / 12001~ / 13001~：与主线关卡 id（101~403）、塔（900 000+）、Boss（31 000+）都不重叠。
     */
    private static int battleIdOf(int modeId, int levelNo) {
        return modeId * 1000 + levelNo;
    }

    /** 敌方关卡壳：只为了复用 LineupService.enemySide 的属性算法（它只读 monsters）。 */
    private static StageDef enemyStageOf(DungeonDef.Row tier) {
        return new StageDef(tier.id(), 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, tier.monsters());
    }

    private static List<Map<String, Object>> enemyPreview(List<StageDef.Monster> monsters) {
        List<Map<String, Object>> out = new ArrayList<>(monsters.size());
        for (StageDef.Monster m : monsters) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("slot", m.slot());
            row.put("roleId", m.roleId());
            row.put("level", m.level());
            out.add(row);
        }
        return out;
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

    /** 这一档是否已经首通过。 */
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

    /** 剩余次数；dailyCount <= 0 表示不限次。 */
    private static int remainingOf(Mode mode, Progress progress) {
        if (mode.dailyCount() <= 0) {
            return -1;
        }
        return Math.max(0, mode.dailyCount() - progress.attempts());
    }

    private long requireServerId(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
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
