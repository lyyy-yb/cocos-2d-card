package com.game.wave1.tower;

import com.game.biz.BattleService;
import com.game.biz.LineupService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.ItemKeys;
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
 * 试炼塔：层配置解析、进度读写、开战编排。
 *
 * <p><b>它不自己算战斗</b>：敌方属性、站位、阵营加成全部走
 * {@link LineupService#enemySide}，战斗与战报落库走
 * {@link BattleService#challengeWave1}。这样塔的敌人与主线敌人是同一套算法，
 * 「战力算得高却打不过」这种问题不会在塔上单独冒出来。
 *
 * <p><b>当前层与历史最高层分开记</b>：{@code cur_floor} 是下一次能打的层，
 * {@code max_floor} 是历史最高层（成就与奖励的依据）。两者在塔里恰好相等，
 * 但口径不同——将来加「回退层」或「重置奖励」时，只有分开记才接得住。
 *
 * <p><b>每日次数按 Asia/Shanghai 归零</b>：口径统一在 {@link Wave1Time}，
 * 不跟着机器时区漂。玩家 0 点刷新不了次数，是这类玩法最常见的客诉。
 */
@Profile("!local")
@Service
public class TowerService {

    /**
     * 塔的场次 id 段。参与战斗种子派生，所以必须与主线关卡 id（101~403）不重叠，
     * 否则同一层和某个主线关卡会派生出一模一样的随机序列。
     */
    private static final int BATTLE_ID_BASE = 900_000;

    /**
     * 结算来源，写进 {@code asset_log.reason}。
     *
     * <p>刻意用字面量而不是往 {@code SettleService} 加常量：那是公共类，
     * 本工作包不碰它；而日报与客诉要按玩法聚塔的流水，没有独立来源就只能和主线混在一起。
     */
    private static final String SETTLE_REASON = "TOWER_REWARD";

    /** 我方上场人数的默认值（与 const.formation.max_warriors 同口径：君主另占 1 格）。 */
    private static final int DEFAULT_TEAM_SIZE = 5;

    private final JdbcTemplate jdbc;
    private final Wave1Config config;
    private final BattleService battle;
    private final LineupService lineups;

    /** 解析后的塔配置。缓存住是因为每次读都要走一次文件 IO，而配置在一次运行期内不变。 */
    private volatile TowerDef cached;

    public TowerService(JdbcTemplate jdbc, Wave1Config config, BattleService battle, LineupService lineups) {
        this.jdbc = jdbc;
        this.config = config;
        this.battle = battle;
        this.lineups = lineups;
    }

    /** 一层的完整定义：敌人 + 奖励。 */
    public record FloorDef(int floor, List<StageDef.Monster> enemies, List<DropDef.Item> rewards) {
    }

    /** 塔进度（{@code tower_record} 一行）。 */
    public record TowerProgress(int maxFloor, int curFloor, int todayCleared, int todayAttempts) {
    }

    // ---------------------------------------------------------------- 配置

    /**
     * 塔配置。shared-config 优先，其次 jar 内 provisional。
     *
     * @return 塔配置
     */
    public TowerDef def() {
        TowerDef d = cached;
        if (d == null) {
            synchronized (this) {
                d = cached;
                if (d == null) {
                    d = config.read("tower", TowerDef.class);
                    cached = d;
                }
            }
        }
        return d;
    }

    /**
     * 取某一层的定义：显式层优先，没列出的层按 {@code pattern} 推导。
     *
     * @param floor 层号
     * @return 层定义；这一层既没显式配、也没法推导时返回 null
     */
    public FloorDef floorOf(int floor) {
        TowerDef def = def();
        if (def.floors() != null) {
            for (TowerDef.Floor f : def.floors()) {
                if (f != null && f.floor() == floor) {
                    return new FloorDef(floor,
                            f.enemies() == null ? List.of() : f.enemies(),
                            f.rewards() == null ? List.of() : f.rewards());
                }
            }
        }
        return derivedFloor(def, floor);
    }

    /**
     * 按公式推导一层（显式表里没列的层走这条）。
     *
     * <p>推导不出来就返回 null——不要瞎编一层敌人出来。塔层是内容线的内容，
     * 服务端自己造层意味着数值真相分叉了。
     */
    private FloorDef derivedFloor(TowerDef def, int floor) {
        TowerDef.Pattern p = def.pattern();
        if (p == null || p.enemySlots() == null || p.enemySlots().isEmpty()
                || p.roleIds() == null || p.roleIds().isEmpty()) {
            return null;
        }
        int level = p.baseLevel() + (floor - 1) * p.levelStep();
        List<StageDef.Monster> enemies = new ArrayList<>();
        List<Integer> slots = p.enemySlots();
        List<Integer> roleIds = p.roleIds();
        for (int i = 0; i < slots.size(); i++) {
            enemies.add(new StageDef.Monster(slots.get(i), roleIds.get(i % roleIds.size()), level));
        }
        List<DropDef.Item> rewards = new ArrayList<>();
        long silver = p.rewardSilverBase() + (floor - 1) * p.rewardSilverStep();
        if (silver > 0) {
            rewards.add(new DropDef.Item(ItemKeys.SILVER, silver));
        }
        return new FloorDef(floor, enemies, rewards);
    }

    // ---------------------------------------------------------------- 进度

    /**
     * 读塔进度。没有记录行时按「刚开始」返回（最高 0 层、当前第 1 层）。
     *
     * <p>今日计数按 period 判断：period 不是今天就当作 0（跨天自动归零）。
     * 这里只读不写，归零动作发生在真正消耗次数的那条 UPDATE 里。
     *
     * @param playerId 玩家
     * @return 进度
     */
    public TowerProgress progressOf(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT max_floor, cur_floor, period, today_cleared, today_attempts "
                        + "FROM tower_record WHERE player_id = ?", playerId);
        if (rows.isEmpty()) {
            return new TowerProgress(0, 1, 0, 0);
        }
        Map<String, Object> row = rows.get(0);
        boolean today = Wave1Time.todayPeriod().equals(String.valueOf(row.get("period")));
        return new TowerProgress(
                intOf(row.get("max_floor")),
                intOf(row.get("cur_floor")),
                today ? intOf(row.get("today_cleared")) : 0,
                today ? intOf(row.get("today_attempts")) : 0);
    }

    /** 没有进度行就建一行（首次进塔的玩家）。 */
    private void ensureRow(long playerId) {
        jdbc.update("INSERT INTO tower_record "
                        + "(player_id, server_id, max_floor, cur_floor, period, today_cleared, today_attempts) "
                        + "SELECT id, server_id, 0, 1, ?, 0, 0 FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE player_id = player_id",
                Wave1Time.todayPeriod(), playerId);
    }

    // ---------------------------------------------------------------- 信息

    /**
     * 塔信息：当前层、历史最高层、今日次数、当前层敌方战力、已通关层数。
     *
     * <p><b>敌方战力是现算的</b>（{@code lineups.power(lineups.enemySide(...))}），
     * 不是配置里手填的「推荐战力」。手填值在改怪物等级、改权重之后会悄悄过期，
     * 而那正是卡关时玩家最依赖的一个数。
     *
     * @param playerId 玩家
     * @return 塔信息
     */
    public Map<String, Object> info(long playerId) {
        TowerDef def = def();
        TowerProgress p = progressOf(playerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("maxFloor", def.maxFloor());
        out.put("currentFloor", p.curFloor());
        out.put("bestFloor", p.maxFloor());
        out.put("clearedFloors", p.maxFloor());
        out.put("dailyAttemptLimit", def.dailyAttemptLimit());
        out.put("todayAttempts", p.todayAttempts());
        out.put("todayCleared", p.todayCleared());
        out.put("maxRounds", def.maxRounds());
        out.put("allCleared", p.maxFloor() >= def.maxFloor());
        FloorDef cur = floorOf(p.curFloor());
        out.put("enemies", cur == null ? List.of() : enemyPreview(cur.enemies()));
        out.put("enemyPower", cur == null ? 0L : enemyPower(cur.enemies(), def.maxRounds()));
        out.put("playerPower", playerPower(playerId));
        return out;
    }

    // ---------------------------------------------------------------- 挑战

    /**
     * 挑战当前层。
     *
     * <p>整个动作在一个事务里：次数扣减、战斗结算、层数推进、层记录一起成或一起败。
     * 分开做的话，「发奖成功但层数没推进」会让玩家卡在已经打过的层上再来一遍。
     *
     * <p>幂等由调用方（{@code TowerController}）用 {@code IdempotentService} 在外层包住，
     * 失败必须 release，否则这个 rid 会被永久占住、客户端再也重试不了。
     *
     * @param playerId 玩家
     * @param floor    要挑战的层
     * @param rid      请求 id（同时是战报 id 段）
     * @return 战斗结果 + 塔进度
     */
    @Transactional
    public Map<String, Object> challenge(long playerId, int floor, String rid) {
        TowerDef def = def();
        ensureRow(playerId);
        TowerProgress before = progressOf(playerId);
        FloorDef fd = floorOf(floor);
        requireChallengeable(before, floor, fd, def);

        // 次数扣减与跨天归零合成一条条件 UPDATE：
        // 「今天打过几次」和「今天能不能再打」必须是同一个原子判断，
        // 先查再扣的话，两个并发请求会一起看到还有次数。
        int limit = def.dailyAttemptLimit();
        String today = Wave1Time.todayPeriod();
        int rows = jdbc.update(
                "UPDATE tower_record SET "
                        + "today_attempts = IF(period = ?, today_attempts + 1, 1), "
                        + "today_cleared = IF(period = ?, today_cleared, 0), "
                        + "period = ? "
                        + "WHERE player_id = ? AND (period <> ? OR today_attempts < ?)",
                today, today, today, playerId, today, limit);
        if (rows == 0) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "今日试炼塔挑战次数已用完（每日上限 " + limit + " 次），明天再来");
        }

        BattleMode mode = new BattleMode(
                Wave1Mode.TOWER,
                def.maxRounds(),
                teamSize(def),
                enemySize(def, fd),
                false,   // 替补位：塔里没有
                false,   // 能量条：未接入
                false,   // 助战位：未接入
                BattleMode.WIN_ANNIHILATE,
                true,    // 平局判防守方胜：平局不算通关
                0,
                0,
                0L,
                List.of(),
                List.of());
        BattleService.Wave1BattleRequest req = new BattleService.Wave1BattleRequest(
                Wave1Mode.TOWER,
                BATTLE_ID_BASE + floor,
                fd.enemies(),
                mode,
                def.maxRounds(),
                fd.rewards(),
                SETTLE_REASON);
        Map<String, Object> result = battle.challengeWave1(playerId, rid, req);

        String outcome = String.valueOf(result.get("result"));
        boolean won = "WIN".equals(outcome);
        if (won) {
            advance(playerId, floor, before, today);
        }
        writeFloorLog(playerId, floor, outcome, battleIdOf(result));

        TowerProgress after = progressOf(playerId);
        Map<String, Object> out = new LinkedHashMap<>(result);
        out.put("floor", floor);
        out.put("result", outcome);
        out.put("won", won);
        // 塔里每层只能通一次（通了就往上走），所以「通关」必然就是「首通」。
        out.put("firstClear", won);
        if (!won) {
            // 输了没发奖：把「本该发的」原样返回会让客户端弹出发奖飘字。
            out.put("rewards", List.of());
        }
        out.put("currentFloor", after.curFloor());
        out.put("bestFloor", after.maxFloor());
        out.put("todayAttempts", after.todayAttempts());
        out.put("todayCleared", after.todayCleared());
        out.put("dailyAttemptLimit", limit);
        out.put("stageId", 0);
        out.put("battleMode", Wave1Mode.TOWER);
        return out;
    }

    /**
     * 通关后推进层数。
     *
     * <p>{@code cur_floor} 可以超过配置的总层数：那是「已经全通」的表示，
     * 比再塞一个「已通关」标志位更省事，也不用改表。
     */
    private void advance(long playerId, int floor, TowerProgress before, String today) {
        int newCur = floor + 1;
        int newBest = Math.max(before.maxFloor(), floor);
        jdbc.update("UPDATE tower_record SET cur_floor = ?, max_floor = GREATEST(max_floor, ?), "
                        + "today_cleared = today_cleared + 1 WHERE player_id = ? AND period = ?",
                newCur, newBest, playerId, today);
    }

    /**
     * 写层记录。
     *
     * <p>失败也要写：玩家问「我第 37 层卡了多久」，答案就在这张表的 LOSE 行与
     * {@code today_attempts} 里。表的主键是 (player_id, floor)，所以同一层只留最近一次结果。
     */
    private void writeFloorLog(long playerId, int floor, String outcome, String battleId) {
        jdbc.update("INSERT INTO tower_floor_log (player_id, server_id, floor, result, battle_id) "
                        + "SELECT id, server_id, ?, ?, ? FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE result = VALUES(result), battle_id = VALUES(battle_id), "
                        + "created_at = NOW()",
                floor, outcome, battleId, playerId);
    }

    // ---------------------------------------------------------------- 校验

    /**
     * 这一层现在能不能打。
     *
     * <p>顺序有讲究：先判层号是否合法（客户端传错），再判是不是当前层（玩家状态不对）。
     * 反过来的话，玩家打第 101 层会看到「你只能打第 1 层」，完全看不懂自己错在哪。
     */
    private void requireChallengeable(TowerProgress p, int floor, FloorDef fd, TowerDef def) {
        if (floor < 1) {
            throw new BizException(ErrorCode.PARAM_INVALID, "楼层必须是正整数，实际 " + floor);
        }
        if (p.maxFloor() >= def.maxFloor() && p.curFloor() > def.maxFloor()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "已通关试炼塔全部层数（共 " + def.maxFloor() + " 层）");
        }
        if (floor > def.maxFloor()) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "楼层超出上限：试炼塔最高 " + def.maxFloor() + " 层");
        }
        if (fd == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "该层没有配置：第 " + floor + " 层");
        }
        if (floor != p.curFloor()) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "只能挑战当前层（第 " + p.curFloor() + " 层），第 " + floor + " 层要先打通前面的层");
        }
    }

    // ---------------------------------------------------------------- 辅助

    /** 战报 id（{@code BR_} + rid），写进层记录用来回看那一场。 */
    private static String battleIdOf(Map<String, Object> result) {
        Object report = result.get("report");
        if (report instanceof Map<?, ?> m && m.get("battleId") != null) {
            return String.valueOf(m.get("battleId"));
        }
        return "";
    }

    /** 敌方战力：与战斗同一份单位（含阵营加成），所以「凑阵营 → 战力上涨」在塔上也可见。 */
    private long enemyPower(List<StageDef.Monster> enemies, int maxRounds) {
        if (enemies == null || enemies.isEmpty()) {
            return 0L;
        }
        StageDef stage = new StageDef(0, 0, 0, 0, 0, 0, 0, maxRounds, 0, 0, 0, enemies);
        return lineups.power(lineups.enemySide(stage));
    }

    /**
     * 我方战力。
     *
     * <p>没初始化君主 / 没上阵时按 0 记：这只是塔信息里的一个参考值，
     * 不该让玩家「看一眼塔」就报错。
     */
    private long playerPower(long playerId) {
        try {
            return lineups.power(lineups.playerSide(playerId));
        } catch (BizException e) {
            return 0L;
        }
    }

    /** 当前层敌人预览（客户端摆位用）。 */
    private static List<Map<String, Object>> enemyPreview(List<StageDef.Monster> enemies) {
        List<Map<String, Object>> out = new ArrayList<>();
        for (StageDef.Monster m : enemies) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("slot", m.slot());
            row.put("roleId", m.roleId());
            row.put("level", m.level());
            out.add(row);
        }
        return out;
    }

    /** 我方上场人数上限：配置优先，没有就取默认 5。 */
    private static int teamSize(TowerDef def) {
        return def.teamSize() != null && def.teamSize() > 0 ? def.teamSize() : DEFAULT_TEAM_SIZE;
    }

    /** 敌方上场人数上限：配置优先，没有就取该层实际敌人个数。 */
    private static int enemySize(TowerDef def, FloorDef fd) {
        if (def.enemySize() != null && def.enemySize() > 0) {
            return def.enemySize();
        }
        return fd.enemies() == null ? 0 : fd.enemies().size();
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
}
