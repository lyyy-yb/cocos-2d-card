package com.game.wave1.tower;

import com.game.biz.BattleService;
import com.game.biz.LineupService;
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
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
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
 * <p><b>层表来自 {@code tower.json}</b>（内容线权威表）：一行一层，100 行就是 100 层，
 * 没有公式推导、没有服务端内置的层数上限。表里没给的东西（每日次数、敌人站位）
 * 在这里定口径，见 {@link #DEFAULT_DAILY_ATTEMPT_LIMIT} 与 {@link #enemyPlan}。
 *
 * <p><b>敌人超过九宫格上限怎么办</b>：权威表第 91~100 层配了 10 个 {@code enemyRoles}，
 * 九宫格只有 9 个槽。口径是<b>取前 9 个</b>，而且<b>不静默丢</b>——
 * 打 WARN（层号 / 配置数量 / 上场数量 / 丢掉的 roleId）+ 接口给这一层打
 * {@code enemyTruncated} 标记。详见 {@link #enemyPlan}。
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

    /**
     * 每日挑战次数上限。
     *
     * <p>权威表 {@code tower.json} 没有这个字段，但次数要记在 {@code tower_record.today_attempts}
     * 里，总得有个数。取 5（与 provisional 时期一致）；内容线将来在表里给了，改成读表即可。
     */
    public static final int DEFAULT_DAILY_ATTEMPT_LIMIT = 5;

    /** 我方上场人数的默认值（与 const.formation.max_warriors 同口径：君主另占 1 格）。 */
    private static final int DEFAULT_TEAM_SIZE = 5;

    /**
     * 九宫格上限：引擎 {@code BattleInput} 校验 slot ∈ 0~8 且同侧不可重复。
     *
     * <p>内容线权威表 {@code tower.json} 的<b>第 91~100 层给了 10 个 {@code enemyRoles}</b>，
     * 九宫格放不下第 10 个。口径见 {@link #enemyPlan}：<b>取前 9 个</b>，
     * 同时打 WARN 并在接口里给这一层打截断标记——<b>静默丢配置是最坏的一种丢法</b>。
     */
    public static final int MAX_GRID = 9;

    /** 本包的日志。 */
    private static final Logger log = LoggerFactory.getLogger(TowerService.class);

    private final JdbcTemplate jdbc;
    private final Wave1Config config;
    private final SharedConfig sharedConfig;
    private final BattleService battle;
    private final LineupService lineups;

    /** 解析后的塔配置。缓存住是因为每次读都要走一次文件 IO，而配置在一次运行期内不变。 */
    private volatile TowerDef cached;

    public TowerService(JdbcTemplate jdbc, Wave1Config config, SharedConfig sharedConfig,
                        BattleService battle, LineupService lineups) {
        this.jdbc = jdbc;
        this.config = config;
        this.sharedConfig = sharedConfig;
        this.battle = battle;
        this.lineups = lineups;
    }

    /**
     * 一层的完整定义：敌人 + 奖励 + 该层的回合上限 + 超格截断信息。
     *
     * @param floor              层号
     * @param enemies            上场敌人（最多 {@link #MAX_GRID} 个）
     * @param rewards            通关奖励
     * @param maxRounds          回合上限
     * @param enemyPowerInTable 表里手填的敌方战力（给内容线对账用）
     * @param truncation         超格截断信息（表里配的敌人超过九宫格上限时才有内容）
     */
    public record FloorDef(int floor, List<StageDef.Monster> enemies, List<DropDef.Item> rewards,
                           int maxRounds, long enemyPowerInTable, EnemyTruncation truncation) {

        /** 表里配了几个敌人（可能大于上场数）。 */
        public int enemyCount() {
            return truncation == null ? enemies.size() : truncation.configuredCount();
        }

        /** 本层是否发生了超格截断（配置敌人超过九宫格上限）。 */
        public boolean enemyTruncated() {
            return truncation != null && truncation.truncated();
        }
    }

    /**
     * 一层的敌人编排结果：上场单位 + 超格截断信息。
     *
     * @param enemies    上场单位（按 enemyRoles 顺序落 0~8 号槽）
     * @param truncation 截断信息
     */
    public record EnemyPlan(List<StageDef.Monster> enemies, EnemyTruncation truncation) {
    }

    /**
     * 敌人超出九宫格时的截断信息。
     *
     * @param floor           层号
     * @param configuredCount 表里配了几个敌人（{@code enemyRoles} 的长度）
     * @param fieldedCount    实际上了几个（最多 {@link #MAX_GRID}）
     * @param droppedRoleIds  被丢掉的 roleId（按 enemyRoles 原顺序）
     */
    public record EnemyTruncation(int floor, int configuredCount, int fieldedCount,
                                  List<Integer> droppedRoleIds) {

        public EnemyTruncation {
            droppedRoleIds = droppedRoleIds == null ? List.of() : List.copyOf(droppedRoleIds);
        }

        /** 是否发生了截断。 */
        public boolean truncated() {
            return !droppedRoleIds.isEmpty();
        }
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
                    if (d.rows().isEmpty()) {
                        throw new IllegalStateException("tower.json 里一层都没有");
                    }
                    cached = d;
                }
            }
        }
        return d;
    }

    /** 塔的总层数 = 表里最大的层号（表里没有就 0）。 */
    public int maxFloor() {
        int max = 0;
        for (TowerDef.Floor f : def().rows()) {
            max = Math.max(max, f.id());
        }
        return max;
    }

    /**
     * 取某一层的定义。
     *
     * @param floor 层号
     * @return 层定义；表里没有这一层时返回 null——不要瞎编一层敌人出来，
     *         塔层是内容线的内容，服务端自己造层意味着数值真相分叉了
     */
    public FloorDef floorOf(int floor) {
        for (TowerDef.Floor f : def().rows()) {
            if (f.id() == floor) {
                return floorFrom(f);
            }
        }
        return null;
    }

    /**
     * 按一行表定义组装层（与 {@link #floorOf} 同一套截断/告警逻辑）。
     * 单测用它喂内联行验证截断：权威表已收敛到九宫格 9 个（内容线裁决），
     * 但截断保护必须保留——内容策划配 10 个不该炸服。
     */
    public FloorDef floorFrom(TowerDef.Floor f) {
        EnemyPlan plan = enemyPlan(f);
        warnIfTruncated(plan.truncation());
        return new FloorDef(f.id(), plan.enemies(),
                sharedConfig.dropItems(f.dropId()), maxRoundsOf(f), f.enemyPower(),
                plan.truncation());
    }

    /**
     * 一层的敌人：{@code enemyRoles} 按顺序落 0~8 号槽，等级取该层的 {@code level}。
     *
     * <p>权威表只给了角色列表没给站位，这里定一条最简单的口径：第 i 个角色站 i 号槽
     * （阅读顺序铺满九宫格）。
     *
     * <p><b>超格口径：超过九宫格上限就取前 9 个</b>（{@code enemyRoles} 的前 9 个，顺序不变）。
     * 权威表第 91~100 层配了 10 个，第 10 个没有槽位放。服务端<b>不擅自改内容线的表</b>，
     * 但也<b>不静默丢</b>：截断会打一条 WARN（见 {@link #warnIfTruncated}），
     * 并在接口里给这一层打上 {@code enemyTruncated} 标记，让客户端能提示「本层敌人过多」。
     *
     * <p><b>enemyRoles 里出现重复 roleId 是允许的</b>：同一个模板可以出多个实例
     * （第 100 层就是 90001×2、90002×2）。这是内容线的设计，<b>不是脏数据</b>，
     * 所以这里原样保留、<b>不去重</b>——去重会让这一层凭空少两个敌人。
     *
     * @param f 一层的配置
     * @return 上场敌人 + 截断信息
     */
    static EnemyPlan enemyPlan(TowerDef.Floor f) {
        List<Integer> roles = f.enemyRoles();
        List<StageDef.Monster> out = new ArrayList<>(Math.min(roles.size(), MAX_GRID));
        for (int i = 0; i < roles.size() && i < MAX_GRID; i++) {
            Integer roleId = roles.get(i);
            if (roleId == null || roleId <= 0) {
                throw new IllegalStateException("tower.json 第 " + f.id() + " 层的第 " + (i + 1)
                        + " 个 enemyRoles 非法：" + roleId);
            }
            out.add(new StageDef.Monster(i, roleId, f.level()));
        }
        List<Integer> dropped = roles.size() > MAX_GRID
                ? List.copyOf(roles.subList(MAX_GRID, roles.size()))
                : List.of();
        return new EnemyPlan(out, new EnemyTruncation(f.id(), roles.size(), out.size(), dropped));
    }

    /**
     * 超格截断的告警：层号、配置数量、实际上场数量、丢掉的 roleId 一个都不能少。
     *
     * <p><b>每碰到一次就打一条</b>，不去重：这是内容线还没改的表，
     * 玩家每打一次这类层就该被提醒一次，直到表被改成 9 个为止。
     */
    private static void warnIfTruncated(EnemyTruncation t) {
        if (t == null || !t.truncated()) {
            return;
        }
        log.warn("试炼塔第 {} 层的敌人超出九宫格上限（{} 格）：配置 {} 个，上场 {} 个，"
                        + "丢弃的 roleId={}（按 enemyRoles 顺序取前 {} 个）。"
                        + "请内容线确认：该层应砍到 {} 个，还是这层本意就是要 {} 个"
                        + "（九宫格放不下，需要另开机制）。",
                t.floor(), MAX_GRID, t.configuredCount(), t.fieldedCount(),
                t.droppedRoleIds(), MAX_GRID, MAX_GRID, t.configuredCount());
    }

    /** 回合上限：表里没写（<= 0）就用 const 表的全局上限。 */
    private int maxRoundsOf(TowerDef.Floor f) {
        return f.maxRounds() > 0 ? f.maxRounds() : sharedConfig.requireConstInt("battle.max_rounds");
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
     * <p><b>{@code enemyPower} 是现算的</b>（{@code lineups.power(lineups.enemySide(...))}），
     * 不是配置里手填的值。手填值在改怪物等级、改权重之后会悄悄过期，
     * 而那正是卡关时玩家最依赖的一个数。表里的估值另以 {@code enemyPowerInTable} 下发，
     * 给内容线对账用。
     *
     * @param playerId 玩家
     * @return 塔信息
     */
    public Map<String, Object> info(long playerId) {
        int maxFloor = maxFloor();
        TowerProgress p = progressOf(playerId);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("modeId", Wave1Mode.TOWER);
        out.put("maxFloor", maxFloor);
        out.put("currentFloor", p.curFloor());
        out.put("bestFloor", p.maxFloor());
        out.put("clearedFloors", p.maxFloor());
        out.put("dailyAttemptLimit", DEFAULT_DAILY_ATTEMPT_LIMIT);
        out.put("todayAttempts", p.todayAttempts());
        out.put("todayCleared", p.todayCleared());
        out.put("allCleared", maxFloor > 0 && p.maxFloor() >= maxFloor);
        FloorDef cur = floorOf(p.curFloor());
        out.put("maxRounds", cur == null ? sharedConfig.requireConstInt("battle.max_rounds") : cur.maxRounds());
        out.put("enemies", cur == null ? List.of() : enemyPreview(cur.enemies()));
        // 超格截断：当前层配了几个敌人、有没有被截断（客户端据此提示「本层敌人过多」）
        out.put("enemyCount", cur == null ? 0 : cur.enemyCount());
        out.put("enemyTruncated", cur != null && cur.enemyTruncated());
        out.put("floors", floorSummaries());
        out.put("enemyPower", cur == null ? 0L : enemyPower(cur.enemies()));
        out.put("enemyPowerInTable", cur == null ? 0L : cur.enemyPowerInTable());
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
        int maxFloor = maxFloor();
        ensureRow(playerId);
        TowerProgress before = progressOf(playerId);
        FloorDef fd = floorOf(floor);
        requireChallengeable(before, floor, fd, maxFloor);

        // 次数扣减与跨天归零合成一条条件 UPDATE：
        // 「今天打过几次」和「今天能不能再打」必须是同一个原子判断，
        // 先查再扣的话，两个并发请求会一起看到还有次数。
        int limit = DEFAULT_DAILY_ATTEMPT_LIMIT;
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

        // 内容线契约（tower.json 表注 / E4 提单 §2.4）：modeId 21 = SURVIVE_ROUNDS、无替补、无能量。
        // 回合耗尽时先比存活人数、再比剩余血量；平局判防守方胜——平局不算通关。
        int maxRounds = fd.maxRounds();
        BattleMode mode = new BattleMode(
                Wave1Mode.TOWER,
                maxRounds,
                DEFAULT_TEAM_SIZE,
                fd.enemies().size(),
                false,   // 替补位：塔里没有
                false,   // 能量条：契约关着
                false,   // 助战位：未接入
                BattleMode.WIN_SURVIVE_ROUNDS,
                true,
                0,
                0,
                0L,
                List.of(),
                List.of());
        BattleService.Wave1BattleRequest req = new BattleService.Wave1BattleRequest(
                Wave1Mode.TOWER,
                BATTLE_ID_BASE + floor,
                BattleService.Wave1Enemy.ofAll(fd.enemies()),
                mode,
                maxRounds,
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
        out.put("maxFloor", maxFloor);
        // 本层的敌人超格情况（配置几个、上场几个、有没有被截断）
        out.put("enemyCount", fd.enemyCount());
        out.put("enemyTruncated", fd.enemyTruncated());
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
    private static void requireChallengeable(TowerProgress p, int floor, FloorDef fd, int maxFloor) {
        if (floor < 1) {
            throw new BizException(ErrorCode.PARAM_INVALID, "楼层必须是正整数，实际 " + floor);
        }
        if (maxFloor > 0 && p.maxFloor() >= maxFloor && p.curFloor() > maxFloor) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "已通关试炼塔全部层数（共 " + maxFloor + " 层）");
        }
        if (floor > maxFloor) {
            throw new BizException(ErrorCode.PARAM_INVALID,
                    "楼层超出上限：试炼塔最高 " + maxFloor + " 层");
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
    private long enemyPower(List<StageDef.Monster> enemies) {
        if (enemies == null || enemies.isEmpty()) {
            return 0L;
        }
        StageDef stage = new StageDef(0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, false, enemies);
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

    /**
     * 每层的摘要（客户端塔列表用）。
     *
     * <p>超格的层带 {@code enemyTruncated=true} 与 {@code enemyCount}（表里配了几个），
     * 客户端据此提示「本层敌人过多」；{@code droppedRoleIds} 只在真截断时才给，
     * 那是给排查用的，正常流程用不上。
     *
     * <p>这里只算不报警：{@code /api/tower/info} 一次要过 100 层，
     * 每层都打 WARN 会把日志刷爆。当前层的告警在 {@link #floorOf} 里打。
     */
    private List<Map<String, Object>> floorSummaries() {
        List<Map<String, Object>> out = new ArrayList<>();
        for (TowerDef.Floor f : def().rows()) {
            EnemyTruncation t = enemyPlan(f).truncation();
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("floor", f.id());
            row.put("nameTerm", f.nameTerm());
            row.put("enemyCount", t.configuredCount());
            row.put("enemyTruncated", t.truncated());
            if (t.truncated()) {
                row.put("droppedRoleIds", t.droppedRoleIds());
            }
            out.add(row);
        }
        return out;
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
