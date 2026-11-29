package com.game.wave2.arena;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.game.biz.BattleService;
import com.game.biz.FormationService;
import com.game.biz.LineupService;
import com.game.biz.SettleService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.DropDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import com.game.sim.BattleMode;
import com.game.sim.UnitDef;
import com.game.wave1.Wave1Time;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 擂台玩法：候选对手、挑战、记录、积分榜。
 *
 * <p><b>擂台是异步 PVP，挑战的是「对手的防守阵容快照」而不是对手本人</b>（契约 §1.1）。
 * 三条口径是这套玩法的骨架：
 *
 * <ol>
 *   <li><b>防守阵容冻结</b>：对手的阵容在<b>赛季内第一次被挑战时</b>冻结进
 *       {@code arena_defense}（九宫格 + 等级 + 冻结时的属性 + 冻结时的战力）。
 *       之后对手怎么改阵都不影响这份快照——否则对手一换阵，历史战报就复现不了，
 *       而「战报可回放」是硬要求。冻结表的主键是 {@code (player_id, season_id)}，
 *       所以<b>一个赛季一份</b>：第一次冻结说了算，后来的人读同一份。</li>
 *   <li><b>机器人填充</b>：真人不够时用机器人补上（契约 §1.1：新号期的主要对手来源）。
 *       机器人是「围绕玩家战力配平的小怪阵容」，不是镜像对手——它负责让榜单不空，
 *       真人对战才是玩法主体。<b>阶梯口径见 {@link #botLadder(long)}</b>：权威表的
 *       {@code botPowerBase} 是绝对值口径（只覆盖 10 万 ~ 48 万），中期玩家在 ±30% 区间里
 *       一个机器人都匹配不上，所以表里那三个字段当<b>形状参数</b>用（相对步长 + 档数），
 *       尺度由玩家战力决定。</li>
 *   <li><b>赛季滚动</b>：赛季从第一次开赛起算 {@code seasonDays} 天，不是自然周。
 *       积分按赛季累计，赛季末按名次发奖（见 {@link ArenaSeasonService}）。</li>
 * </ol>
 *
 * <p><b>战斗不自己算</b>：敌方属性、站位、阵营加成全部走波 1 的
 * {@link BattleService#challengeWave1}（同一个引擎、同一份战报格式、同一套种子派生），
 * 战报落 {@code battle_report}（{@code battle_mode = 41}、{@code stage_id = 0}），
 * 资产只走 {@link SettleService}。
 *
 * <p><b>幂等</b>：挑战带 rid，在 {@code ArenaController} 层用
 * {@code IdempotentService} 占用（端点标签 {@code arena.challenge}），业务失败必须 release。
 * 服务层另有一层业务幂等：每日次数靠条件 UPDATE 扣减、积分靠条件 UPDATE 累加，
 * 赛季结算靠 {@code arena_season.state} 抢状态——三处都不靠「先查再改」。
 */
@Profile("!local")
@Service
public class ArenaService {

    /** 资产流水来源（写进 {@code asset_log.reason}）。 */
    private static final String SETTLE_REASON = "ARENA_REWARD";

    /**
     * 战报 id 段（参与种子派生）。
     *
     * <p>必须与主线关卡 id（101~403）、试炼塔（900000+）都不重叠：重叠了会让
     * 「同一批怪配在不同玩法里」派生出同一串随机数，两场不同的战斗打起来一模一样。
     */
    private static final int BATTLE_ID_BASE = 950_000;

    /** 战报 id 段可用长度（够放 4 万个不同的「赛季 × 对手」组合）。 */
    private static final int BATTLE_ID_SPAN = 40_000;

    /** 真人对手最多返回几个。 */
    private static final int MAX_REAL_OPPONENTS = 20;

    /** 机器人最多返回几个。 */
    private static final int MAX_BOT_OPPONENTS = 5;

    /** 真人不足时至少补几个机器人（榜单不许空着）。 */
    private static final int MIN_BOT_OPPONENTS = 3;

    /** 机器人队伍规模（固定 5 个单位）。 */
    private static final int BOT_TEAM_SIZE = 5;

    /** 机器人 id 是负数：{@code defenderId = -(tier + 1)}。真人 id 都是正数，两边不会撞。 */
    private static final int BOT_ID_OFFSET = 1;

    private final JdbcTemplate jdbc;
    private final ArenaConfig config;
    private final ArenaSeasonService seasons;
    private final SharedConfig sharedConfig;
    private final BattleService battle;
    private final LineupService lineups;
    private final FormationService formation;
    private final SettleService settle;
    private final ObjectMapper json;

    /** 机器人阶梯缓存的条目上限（超出就整体清空：阶梯是纯函数，重算不贵）。 */
    private static final int BOT_LADDER_CACHE_MAX = 64;

    /**
     * 机器人阶梯缓存：按<b>玩家战力</b>缓存。
     *
     * <p>阶梯的<b>形状</b>只跟配置表有关（与玩家无关），<b>尺度</b>由玩家战力决定，
     * 所以缓存键是玩家战力：同一个战力算出同一批机器人（刷新列表不会跳动）。
     */
    private final Map<Long, List<BotTier>> botLadderCache = new ConcurrentHashMap<>();

    public ArenaService(JdbcTemplate jdbc, ArenaConfig config, ArenaSeasonService seasons,
                        SharedConfig sharedConfig, BattleService battle, LineupService lineups,
                        FormationService formation, SettleService settle, ObjectMapper json) {
        this.jdbc = jdbc;
        this.config = config;
        this.seasons = seasons;
        this.sharedConfig = sharedConfig;
        this.battle = battle;
        this.lineups = lineups;
        this.formation = formation;
        this.settle = settle;
        this.json = json;
    }

    // ---------------------------------------------------------------- 数据形状

    /**
     * 冻结的防守阵容快照（{@code arena_defense.formation_json}）。
     *
     * @param version 快照格式版本（以后加字段时用来区分老数据）
     * @param playerId 快照归属的玩家（机器人没有玩家行，这里是 0）
     * @param power    冻结时的战力（用快照算，不读现值）
     * @param camp     冻结时的阵营
     * @param units    冻结时的单位
     */
    public record Snapshot(int version, long playerId, long power, String camp, List<DefenseUnit> units) {

        public Snapshot {
            units = units == null ? List.of() : List.copyOf(units);
        }
    }

    /**
     * 快照里的一个单位。
     *
     * @param slot   九宫格站位 0~8
     * @param roleId role.json 的卡 id（决定技能、速度、暴击这些「按 role × 等级」的属性）
     * @param level  冻结时的等级（同样决定按等级算出来的属性）
     * @param hp     冻结时的生命上限（已含阵营加成）
     * @param atk    冻结时的攻击（已含阵营加成）
     * @param def    冻结时的防御（物防 = 法防，项目口径两者相等）
     * @param camp   冻结时的阵营
     */
    public record DefenseUnit(int slot, int roleId, int level, long hp, long atk, long def, String camp) {
    }

    /**
     * 一档机器人。
     *
     * @param tier       档号（0 起）
     * @param targetPower 目标战力（配置表算出来的名义值）
     * @param power      实际战力（按解出来的等级现算，匹配用这个）
     * @param level      机器人等级（按目标战力解出来的）
     * @param enemies    上场单位（已经算好属性）
     * @param camp       阵营
     */
    public record BotTier(int tier, long targetPower, long power, int level,
                          List<BattleService.Wave1Enemy> enemies, String camp) {
    }

    /** 玩家当天的赛季档案。{@code exists} = 库里有没有这一行（没有 = 还没打过，不在榜上）。 */
    private record RecRow(long score, int wins, int losses, int dailyUses, boolean today, boolean exists) {
    }

    /** 一次挑战的对手（真人或机器人）。 */
    private record Defender(long id, boolean bot, List<BattleService.Wave1Enemy> enemies,
                            long power, String camp, int unitCount) {
    }

    // ---------------------------------------------------------------- 信息

    /**
     * 擂台信息：当前赛季、我的积分与名次、今天还剩几次。
     *
     * @param playerId 玩家
     * @return 擂台信息
     */
    public Map<String, Object> info(long playerId) {
        ArenaDef def = config.def();
        long serverId = serverIdOf(playerId);
        ArenaSeasonService.Season season = seasons.currentSeason(serverId);
        RecRow rec = recordOf(playerId, season.seasonId());

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("modeId", def.modeId());
        out.putAll(seasons.describe(season));
        out.put("score", rec.score());
        out.put("wins", rec.wins());
        out.put("losses", rec.losses());
        out.put("rank", rankOf(serverId, season.seasonId(), rec));
        out.put("dailyCount", def.dailyCount());
        out.put("dailyUses", rec.dailyUses());
        out.put("remainingUses", Math.max(0, def.dailyCount() - rec.dailyUses()));
        out.put("winScore", def.winScore());
        out.put("loseScore", def.loseScore());
        out.put("matchRangePct", def.matchRangePct());
        out.put("playerPower", playerPower(playerId));
        return out;
    }

    // ---------------------------------------------------------------- 对手

    /**
     * 候选对手：同服战力落在自己 ±{@code matchRangePct}% 区间内的真人，不足时用机器人补。
     *
     * <p><b>匹配用 {@code player.power} 这个缓存列</b>（表上有
     * {@code idx_server_power (server_id, power DESC)} 索引，正是为这个查询建的）：
     * 升卡、换阵时都会刷新它（{@code LineupService.refreshPlayerPower}），
     * 所以它是「玩家战力的现值」，不是陈旧数据。我自己的战力用现算值——
     * 现算的一定准。
     *
     * <p><b>机器人永远不空榜，而且围绕玩家战力</b>：机器人阶梯按玩家战力现算
     * （口径见 {@link #botLadder(long)}），先取战力落在 ±{@code matchRangePct}% 区间内的档，
     * 不够再按战力差从小到大补最近的档位，补到 {@link #MIN_BOT_OPPONENTS} 个为止。
     * 新号期同服一个真人都没有，榜单不能是空的（契约 §1.1 的原话）；
     * 中期玩家也不该只配到 1 级机器人（那是绝对档位口径的老坑）。
     *
     * @param playerId 玩家
     * @return 候选对手列表
     */
    public Map<String, Object> opponents(long playerId) {
        ArenaDef def = config.def();
        long serverId = serverIdOf(playerId);
        ArenaSeasonService.Season season = seasons.currentSeason(serverId);
        formation.requireBattleReady(playerId, FormationService.TYPE_MAIN);

        long myPower = playerPower(playerId);
        long lo = (long) (myPower * (100 - def.matchRangePct()) / 100.0);
        long hi = (long) (myPower * (100 + def.matchRangePct()) / 100.0);

        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT p.id AS id, p.name AS name, p.power AS power "
                        + "FROM player p JOIN formation f ON f.player_id = p.id AND f.type = 'MAIN' "
                        + "WHERE p.server_id = ? AND p.id <> ? AND p.power BETWEEN ? AND ? "
                        + "ORDER BY ABS(p.power - ?) ASC LIMIT ?",
                serverId, playerId, lo, hi, myPower, MAX_REAL_OPPONENTS * 2);

        List<Map<String, Object>> real = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            if (real.size() >= MAX_REAL_OPPONENTS) {
                break;
            }
            long id = ((Number) row.get("id")).longValue();
            RecRow rec = recordOf(id, season.seasonId());
            Map<String, Object> rowOut = new LinkedHashMap<>();
            rowOut.put("playerId", id);
            rowOut.put("name", String.valueOf(row.get("name")));
            rowOut.put("bot", false);
            rowOut.put("power", ((Number) row.get("power")).longValue());
            rowOut.put("camp", campOf(id));
            rowOut.put("score", rec.score());
            rowOut.put("wins", rec.wins());
            rowOut.put("losses", rec.losses());
            rowOut.put("frozen", frozen(id, season.seasonId()));
            real.add(rowOut);
        }

        // 真人优先：真人已经占满列表时不再塞机器人；不够才补，补到至少 MIN_BOT_OPPONENTS 个
        int wantBots = real.size() >= MAX_REAL_OPPONENTS ? 0
                : Math.max(MIN_BOT_OPPONENTS, Math.min(MAX_BOT_OPPONENTS, MAX_BOT_OPPONENTS - real.size()));
        List<Map<String, Object>> bots = botOpponents(myPower, def, wantBots);

        List<Map<String, Object>> all = new ArrayList<>(real);
        all.addAll(bots);

        Map<String, Object> out = new LinkedHashMap<>();
        out.put("seasonId", season.seasonId());
        out.put("playerPower", myPower);
        out.put("matchRangePct", def.matchRangePct());
        out.put("realCount", real.size());
        out.put("botCount", bots.size());
        out.put("opponents", all);
        return out;
    }

    /**
     * 挑机器人：阶梯是围绕玩家战力生成的（口径见 {@link #botLadder(long)}），
     * 先取战力落在区间内的档位，不够再按战力差补最近的。
     *
     * @param myPower 我的战力
     * @param def     配置行
     * @param want    想要几个
     * @return 机器人对手行
     */
    private List<Map<String, Object>> botOpponents(long myPower, ArenaDef def, int want) {
        List<BotTier> tiers = botLadder(myPower);
        List<BotTier> picked = new ArrayList<>();
        for (BotTier t : tiers) {
            if (picked.size() >= want) {
                break;
            }
            if (inRange(t.power(), myPower, def.matchRangePct())) {
                picked.add(t);
            }
        }
        if (picked.size() < want) {
            List<BotTier> rest = new ArrayList<>(tiers);
            rest.removeAll(picked);
            rest.sort((a, b) -> Long.compare(Math.abs(a.power() - myPower), Math.abs(b.power() - myPower)));
            for (BotTier t : rest) {
                if (picked.size() >= want) {
                    break;
                }
                picked.add(t);
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (BotTier t : picked) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("playerId", botId(t.tier()));
            row.put("name", "");
            row.put("bot", true);
            row.put("botTier", t.tier());
            row.put("power", t.power());
            row.put("camp", t.camp());
            row.put("level", t.level());
            row.put("score", 0L);
            row.put("wins", 0);
            row.put("losses", 0);
            row.put("frozen", true);
            out.add(row);
        }
        return out;
    }

    // ---------------------------------------------------------------- 挑战

    /**
     * 挑战一次。
     *
     * <p>整件事在一个事务里：扣次数、跑战斗、发奖、记积分、写挑战记录一起成或一起败。
     * 分开做就会出现「发奖成功但次数没扣」这种玩家一眼看出来的账不对。
     *
     * <p><b>种子不含 rid</b>：种子由（挑战者、赛季、对手、挑战者阵容指纹）派生，
     * 所以同一套阵容打同一个对手结果一致——玩家不能靠重发请求刷出想要的胜负。
     *
     * @param playerId  挑战者
     * @param defenderId 对手 id；负数是机器人（{@code -(档号 + 1)}）
     * @param rid       请求 id（幂等键）
     * @return 战斗结果 + 积分与次数
     */
    @Transactional
    public Map<String, Object> challenge(long playerId, long defenderId, String rid) {
        ArenaDef def = config.def();
        long serverId = serverIdOf(playerId);
        ArenaSeasonService.Season season = seasons.currentSeason(serverId);
        ensureRecord(playerId, serverId, season.seasonId());

        if (defenderId == playerId) {
            throw new BizException(ErrorCode.PARAM_INVALID, "不能挑战自己");
        }
        Defender defender = resolveDefender(defenderId, serverId, playerId, season.seasonId());

        // 次数扣减：条件 UPDATE，「今天还能不能打」与「今天打了几次」是同一个原子判断。
        String today = Wave1Time.todayPeriod();
        int used = jdbc.update(
                "UPDATE arena_record SET daily_uses = IF(period = ?, daily_uses + 1, 1), period = ? "
                        + "WHERE player_id = ? AND season_id = ? AND (period <> ? OR daily_uses < ?)",
                today, today, playerId, season.seasonId(), today, def.dailyCount());
        if (used == 0) {
            throw new BizException(ErrorCode.BIZ_ERROR,
                    "今日擂台挑战次数已用完（每日上限 " + def.dailyCount() + " 次），明天再来");
        }

        List<DropDef.Item> winRewards = dropItems(def.winDropId());
        int maxRounds = sharedConfig.requireConstInt("battle.max_rounds");
        boolean drawWinnerIsDefender = sharedConfig.requireConst("battle.draw_winner_is_defender") == 1L;
        long drawMargin = sharedConfig.requireConst("battle.draw_margin");
        int mySize = lineups.playerSide(playerId).members().size();

        BattleMode mode = new BattleMode(
                def.modeId(),
                maxRounds,
                mySize,
                defender.unitCount(),
                false,   // 替补位：擂台里没有
                false,   // 能量条：契约关着
                false,   // 助战位：未接入
                BattleMode.WIN_ANNIHILATE,
                drawWinnerIsDefender,
                drawMargin,
                0,
                0L,
                List.of(),
                List.of());
        BattleService.Wave1BattleRequest req = new BattleService.Wave1BattleRequest(
                def.modeId(),
                battleIdOf(season.seasonId(), defender),
                defender.enemies(),
                mode,
                maxRounds,
                winRewards,
                SETTLE_REASON);
        Map<String, Object> result = battle.challengeWave1(playerId, rid, req);

        String outcome = String.valueOf(result.get("result"));
        boolean won = "WIN".equals(outcome);
        boolean lost = "LOSE".equals(outcome);
        int scoreDelta = won ? def.winScore() : (lost ? def.loseScore() : 0);

        // 奖励：胜利发胜者档（已在战斗里结算），失败发安慰档（这里补结算）。
        List<DropDef.Item> rewards = won ? winRewards : dropItems(def.loseDropId());
        Map<String, Long> balances = new LinkedHashMap<>();
        Object battleBalances = result.get("balances");
        if (battleBalances instanceof Map<?, ?> m) {
            for (Map.Entry<?, ?> e : m.entrySet()) {
                balances.put(String.valueOf(e.getKey()), ((Number) e.getValue()).longValue());
            }
        }
        if (!won && !rewards.isEmpty()) {
            List<SettleService.Change> changes = new ArrayList<>(rewards.size());
            for (DropDef.Item it : rewards) {
                changes.add(new SettleService.Change(it.key(), it.count()));
            }
            balances.putAll(settle.settle(playerId, changes, SETTLE_REASON, rid));
        }

        jdbc.update("UPDATE arena_record SET score = score + ?, wins = wins + ?, losses = losses + ? "
                        + "WHERE player_id = ? AND season_id = ?",
                scoreDelta, won ? 1 : 0, lost ? 1 : 0, playerId, season.seasonId());
        jdbc.update("INSERT INTO arena_battle "
                        + "(battle_id, attacker_id, defender_id, server_id, season_id, result, score_delta) "
                        + "VALUES (?, ?, ?, ?, ?, ?, ?)",
                "ARENA_" + rid, playerId, defender.bot() ? 0L : defender.id(),
                serverId, season.seasonId(), outcome, scoreDelta);

        RecRow after = recordOf(playerId, season.seasonId());
        Map<String, Object> out = new LinkedHashMap<>(result);
        out.put("result", outcome);
        out.put("won", won);
        out.put("scoreDelta", scoreDelta);
        out.put("score", after.score());
        out.put("wins", after.wins());
        out.put("losses", after.losses());
        out.put("dailyUses", after.dailyUses());
        out.put("dailyCount", def.dailyCount());
        out.put("remainingUses", Math.max(0, def.dailyCount() - after.dailyUses()));
        out.put("seasonId", season.seasonId());
        out.put("defenderId", defenderId);
        out.put("defenderIsBot", defender.bot());
        out.put("defenderPower", defender.power());
        out.put("rewards", rewardRows(rewards));
        out.put("balances", balances);
        out.put("stageId", 0);
        out.put("battleMode", def.modeId());
        out.put("battleId", "ARENA_" + rid);
        return out;
    }

    /**
     * 解析对手：机器人档位或真人玩家。
     *
     * @param defenderId 对手 id（负数 = 机器人）
     * @param serverId   挑战者所在服
     * @param playerId   挑战者
     * @param seasonId   赛季号
     * @return 对手（属性已经算好）
     */
    private Defender resolveDefender(long defenderId, long serverId, long playerId, int seasonId) {
        if (defenderId < 0) {
            int tier = (int) (-defenderId - BOT_ID_OFFSET);
            // 阶梯是围绕挑战者战力生成的，所以这里也要用挑战者的战力重建同一份阶梯
            List<BotTier> tiers = botLadder(playerPower(playerId));
            if (tier < 0 || tier >= tiers.size()) {
                throw new BizException(ErrorCode.PARAM_INVALID, "机器人不存在: " + defenderId);
            }
            BotTier t = tiers.get(tier);
            return new Defender(defenderId, true, t.enemies(), t.power(), t.camp(), t.enemies().size());
        }

        long otherServer = serverIdOf(defenderId);
        if (otherServer != serverId) {
            throw new BizException(ErrorCode.PARAM_INVALID, "只能挑战同服的对手");
        }
        Snapshot snap = frozenDefense(defenderId, seasonId);
        List<BattleService.Wave1Enemy> enemies = new ArrayList<>(snap.units().size());
        for (DefenseUnit u : snap.units()) {
            enemies.add(new BattleService.Wave1Enemy(u.slot(), u.roleId(), u.level(), u.hp(), u.atk(), u.def()));
        }
        return new Defender(defenderId, false, enemies, snap.power(), snap.camp(), enemies.size());
    }

    // ---------------------------------------------------------------- 记录与榜

    /**
     * 我的挑战记录（最近的若干场）。
     *
     * @param playerId 玩家
     * @param limit    最多几条
     * @return 记录列表
     */
    public Map<String, Object> records(long playerId, int limit) {
        long serverId = serverIdOf(playerId);
        ArenaSeasonService.Season season = seasons.currentSeason(serverId);
        int max = limit <= 0 ? 20 : Math.min(limit, 100);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT b.battle_id, b.defender_id, b.result, b.score_delta, b.created_at, p.name AS name "
                        + "FROM arena_battle b LEFT JOIN player p ON p.id = b.defender_id "
                        + "WHERE b.attacker_id = ? ORDER BY b.created_at DESC, b.battle_id DESC LIMIT ?",
                playerId, max);
        List<Map<String, Object>> list = new ArrayList<>();
        for (Map<String, Object> row : rows) {
            Map<String, Object> out = new LinkedHashMap<>();
            out.put("battleId", String.valueOf(row.get("battle_id")));
            long defenderId = ((Number) row.get("defender_id")).longValue();
            out.put("defenderId", defenderId);
            out.put("defenderName", row.get("name") == null ? "" : String.valueOf(row.get("name")));
            out.put("defenderIsBot", defenderId == 0L);
            out.put("result", String.valueOf(row.get("result")));
            out.put("scoreDelta", ((Number) row.get("score_delta")).longValue());
            out.put("createdAt", String.valueOf(row.get("created_at")));
            list.add(out);
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("seasonId", season.seasonId());
        out.put("records", list);
        return out;
    }

    /**
     * 赛季积分榜。
     *
     * <p><b>名次口径与排行榜一致</b>：分数降序、{@code player_id} 升序，
     * <b>同分共享名次</b>（1、1、3）。榜只回前 N 名 + 我的名次。
     *
     * @param playerId 玩家
     * @param topN     榜长度上限
     * @return 积分榜
     */
    public Map<String, Object> rank(long playerId, int topN) {
        ArenaDef def = config.def();
        long serverId = serverIdOf(playerId);
        ArenaSeasonService.Season season = seasons.currentSeason(serverId);
        int max = topN <= 0 ? 100 : Math.min(topN, 100);
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT r.player_id AS player_id, r.score AS score, p.name AS name "
                        + "FROM arena_record r LEFT JOIN player p ON p.id = r.player_id "
                        + "WHERE r.server_id = ? AND r.season_id = ? ORDER BY r.score DESC, r.player_id ASC LIMIT ?",
                serverId, season.seasonId(), max);

        List<Map<String, Object>> entries = new ArrayList<>();
        long prevScore = Long.MIN_VALUE;
        int rankNo = 0;
        for (int i = 0; i < rows.size(); i++) {
            Map<String, Object> row = rows.get(i);
            long score = ((Number) row.get("score")).longValue();
            if (i == 0 || score != prevScore) {
                rankNo = i + 1;
            }
            prevScore = score;
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("rank", rankNo);
            entry.put("playerId", ((Number) row.get("player_id")).longValue());
            entry.put("name", row.get("name") == null ? "" : String.valueOf(row.get("name")));
            entry.put("score", score);
            entries.add(entry);
        }

        RecRow mine = recordOf(playerId, season.seasonId());
        int myRank = rankOf(serverId, season.seasonId(), mine);
        boolean ranked = myRank > 0;
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("seasonId", season.seasonId());
        out.put("entries", entries);
        out.put("myRank", ranked ? myRank : -1);
        out.put("myScore", mine.score());
        out.put("ranked", ranked);
        out.put("topN", max);
        out.put("winScore", def.winScore());
        out.put("loseScore", def.loseScore());
        return out;
    }

    // ---------------------------------------------------------------- 冻结

    /**
     * 取对手的防守阵容快照：没有就现在冻结一次。
     *
     * <p><b>第一次冻结说了算</b>：写入用 {@code ON DUPLICATE KEY UPDATE} 的空更新，
     * 已有快照不会被后来的改阵覆盖。并发时以库里的为准（谁先写谁算），
     * 避免同一份快照出现两个版本。
     *
     * @param defenderId 对手
     * @param seasonId   赛季号
     * @return 快照
     */
    private Snapshot frozenDefense(long defenderId, int seasonId) {
        List<String> rows = jdbc.queryForList(
                "SELECT formation_json FROM arena_defense WHERE player_id = ? AND season_id = ?",
                String.class, defenderId, seasonId);
        if (!rows.isEmpty()) {
            return parseSnapshot(rows.get(0));
        }
        Snapshot snap = buildSnapshot(defenderId);
        jdbc.update("INSERT INTO arena_defense "
                        + "(player_id, server_id, season_id, formation_json, power, camp) "
                        + "SELECT id, server_id, ?, ?, ?, ? FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE player_id = player_id",
                seasonId, writeSnapshot(snap), snap.power(), snap.camp(), defenderId);
        List<String> after = jdbc.queryForList(
                "SELECT formation_json FROM arena_defense WHERE player_id = ? AND season_id = ?",
                String.class, defenderId, seasonId);
        return after.isEmpty() ? snap : parseSnapshot(after.get(0));
    }

    /**
     * 现在冻结一次：拿对手<b>此刻</b>的主阵容，算出属性与战力，存成快照。
     *
     * @param defenderId 对手
     * @return 快照
     */
    private Snapshot buildSnapshot(long defenderId) {
        LineupService.Side side;
        try {
            side = lineups.playerSide(defenderId);
        } catch (BizException e) {
            throw new BizException(ErrorCode.BIZ_ERROR, "对手的阵容不可用，暂时打不了他: " + e.getMessage());
        }
        if (side.members().isEmpty()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "对手还没布阵，暂时打不了他");
        }
        List<UnitDef> units = lineups.toUnits(side);
        Map<Integer, Integer> levels = levelsOf(defenderId);
        List<DefenseUnit> list = new ArrayList<>(units.size());
        for (int i = 0; i < units.size(); i++) {
            UnitDef u = units.get(i);
            int slot = side.members().get(i).raw().slot();
            int roleId = side.members().get(i).raw().cardId();
            Integer level = levels.get(slot);
            if (level == null) {
                throw new BizException(ErrorCode.BIZ_ERROR, "对手的阵容数据异常，无法冻结防守阵");
            }
            // 物防 = 法防（项目口径），回放时按同一个值覆盖回去
            list.add(new DefenseUnit(slot, roleId, level, u.maxHp, u.atk, u.pdef,
                    side.members().get(i).raw().camp()));
        }
        return new Snapshot(1, defenderId, lineups.power(side), campOf(defenderId), list);
    }

    /**
     * 对手阵容里每个槽位的等级。
     *
     * <p>快照必须记等级：速度、暴击这些属性是「按 role × 等级」算的，
     * 只记最终属性的话，回放时按 role 重算出来的速度会变——同一场仗复现不出来。
     *
     * @param playerId 玩家
     * @return 槽位 → 等级
     */
    private Map<Integer, Integer> levelsOf(long playerId) {
        List<Object> slots = formation.load(playerId, FormationService.TYPE_MAIN);
        Map<Long, Integer> cardLevels = new LinkedHashMap<>();
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT card_uid, level FROM player_card WHERE player_id = ?", playerId)) {
            cardLevels.put(((Number) row.get("card_uid")).longValue(),
                    ((Number) row.get("level")).intValue());
        }
        Integer lordLevel = null;
        List<Map<String, Object>> lordRows = jdbc.queryForList(
                "SELECT c.level AS level FROM player_lord l "
                        + "JOIN player_card c ON c.card_uid = l.linked_card_uid WHERE l.player_id = ?",
                playerId);
        if (!lordRows.isEmpty()) {
            lordLevel = ((Number) lordRows.get(0).get("level")).intValue();
        }
        Map<Integer, Integer> out = new LinkedHashMap<>();
        for (int i = 0; i < slots.size(); i++) {
            Object cell = slots.get(i);
            if (cell == null) {
                continue;
            }
            String text = String.valueOf(cell);
            if (FormationService.LORD_MARK.equals(text)) {
                if (lordLevel != null) {
                    out.put(i, lordLevel);
                }
                continue;
            }
            try {
                Integer lv = cardLevels.get(Long.parseLong(text));
                if (lv != null) {
                    out.put(i, lv);
                }
            } catch (NumberFormatException ignored) {
                // 坏格在 FormationService 那边已经拦过，这里不当成致命错误
            }
        }
        return out;
    }

    // ---------------------------------------------------------------- 机器人

    /**
     * <b>机器人阶梯的新口径（收口时的决定）：玩家锚定 + 表参数定形。</b>
     *
     * <p><b>为什么要改</b>：权威表的 {@code botPowerBase=100000}、{@code botPowerStep=20000}、
     * {@code botCount=20} 是一条<b>绝对档位</b>阶梯，只覆盖 10 万 ~ 48 万战力。
     * 而实测中期玩家（41 级）战力已经 373 万：<b>±30% 区间里一个机器人都匹配不上</b>，
     * 只能打 1 级新号的机器人（那条阶梯 48 万就封顶，而 1 级机器人的战力也只有几十万）。
     *
     * <p><b>新口径</b>：表的三个字段不再当绝对档位，而是当<b>形状参数</b>——
     *
     * <ol>
     *   <li>{@code botPowerStep / botPowerBase} = <b>档间相对步长 r</b>（表值 0.2 = 20%）：
     *       相邻两档的名义战力差 = 玩家战力的 20%；</li>
     *   <li>{@code botCount} = <b>档数</b>（表值 20）：阶梯一共多少档；</li>
     *   <li>阶梯<b>以玩家战力为中心</b>铺开：第 i 档的名义倍率
     *       {@code m_i = 1 + (i − (N−1)/2) · r}，名义战力 = {@code 玩家战力 × m_i}。</li>
     * </ol>
     *
     * <p>于是<b>阶梯形状与玩家无关（只由表决定），尺度由玩家战力决定</b>。
     * 表值下形状是 0.1 / 0.3 / … / 0.9 / 1.1 / 1.3 / … / 2.9
     * （名义倍率 ≤ 0 的档丢弃：不存在负战力的机器人），所以每个玩家面前都有
     * 0.9P、1.1P、0.7P、1.3P 这几档——<b>最近的一档必落在 ±30% 区间内</b>，
     * 中期玩家不再只能打 1 级机器人。
     *
     * <p><b>档号不漂移</b>：丢弃规则只跟 (r, 档数) 有关，与玩家无关，
     * 所以第 i 档对所有玩家都是同一个相对强度；机器人 id 仍是 {@code -(档号+1)}，
     * 落 {@code arena_battle.defender_id} 记 0。
     *
     * <p><b>稳定性</b>：阶梯是玩家战力的纯函数，同一玩家刷新几次拿到的都是同一批对手
     * （客户端列表不会跳动）；玩家战力变了（升级/换阵）阶梯跟着走，这是想要的行为。
     *
     * <p><b>玩家战力为 0</b>（还没布阵）时退回表的<b>绝对档位</b>口径
     * （{@code botPowerBase + 档 × botPowerStep}）——那是表原本的字面读法，
     * 留着当兜底，不让「没布阵」变成「没有对手」。
     *
     * @param playerPower 玩家现算战力
     * @return 各档机器人
     */
    private List<BotTier> botLadder(long playerPower) {
        List<BotTier> cached = botLadderCache.get(playerPower);
        if (cached != null) {
            return cached;
        }
        List<BotTier> ladder = buildBotLadder(playerPower, config.def());
        if (botLadderCache.size() >= BOT_LADDER_CACHE_MAX) {
            botLadderCache.clear();
        }
        botLadderCache.put(playerPower, ladder);
        return ladder;
    }

    /**
     * 按新口径造机器人阶梯。
     *
     * <p>每一档 = 「固定的小怪阵容 + 反解出来的等级」：名义目标战力解一个等级，
     * 让实际战力尽量贴近它。实际战力现算，匹配用它（不是名义值）。
     *
     * @param playerPower 玩家现算战力
     * @param def         配置行
     * @return 各档机器人
     */
    private List<BotTier> buildBotLadder(long playerPower, ArenaDef def) {
        List<Integer> pool = monsterPool();
        List<BotTier> out = new ArrayList<>();
        if (playerPower <= 0) {
            // 没有布阵（战力算不出来）：退回表的绝对档位口径
            int count = Math.max(0, def.botCount());
            for (int tier = 0; tier < count; tier++) {
                long target = def.botPowerBase() + (long) tier * def.botPowerStep();
                out.add(botTier(tier, target, pool));
            }
            return List.copyOf(out);
        }
        List<Double> multipliers = ladderMultipliers(def);
        for (int i = 0; i < multipliers.size(); i++) {
            long target = Math.round(playerPower * multipliers.get(i));
            out.add(botTier(i, target, pool));
        }
        return List.copyOf(out);
    }

    /** 一档机器人：反解等级 → 实际战力 + 上场单位 + 阵营。 */
    private BotTier botTier(int tier, long target, List<Integer> pool) {
        int level = solveBotLevel(pool, target);
        return new BotTier(tier, target, botPower(pool, level), level,
                botEnemies(pool, level), botCamp(pool, level));
    }

    /**
     * 阶梯形状：第 i 档的名义倍率 {@code 1 + (i − 中心) × 相对步长}。
     *
     * <p>相对步长 r = {@code botPowerStep / botPowerBase}（表值 20000/100000 = 20%）；
     * 名义倍率 ≤ 0 的档丢弃（没有负战力的机器人），丢弃后档号连续重排。
     * 形状只跟表有关 ⇒ 所有玩家看到的同一个档号是同一份相对强度。
     *
     * @param def 配置行
     * @return 各档名义倍率（升序）
     */
    private List<Double> ladderMultipliers(ArenaDef def) {
        int count = Math.max(0, def.botCount());
        if (count == 0) {
            return List.of();
        }
        double step = def.botPowerBase() > 0
                ? (double) def.botPowerStep() / def.botPowerBase()
                : 0.0;
        if (step <= 0) {
            step = 0.1;
        }
        double center = (count - 1) / 2.0;
        List<Double> out = new ArrayList<>();
        for (int i = 0; i < count; i++) {
            double m = 1.0 + (i - center) * step;
            if (m > 0) {
                out.add(m);
            }
        }
        if (out.isEmpty()) {
            out.add(1.0);
        }
        return List.copyOf(out);
    }

    /**
     * 机器人用的怪物池：role.json 里前几个怪物（按 id 升序）。
     *
     * <p>取「配置里最靠前的几个怪物」而不是写死 id：内容线换表时机器人阵容跟着变，
     * 服务端不用改代码。写死的 id 会变成内容线改表之后的隐形不一致。
     *
     * @return 怪物 roleId 列表
     */
    private List<Integer> monsterPool() {
        List<Integer> out = new ArrayList<>();
        for (RoleDef r : sharedConfig.roles().values()) {
            if (r.isMonster()) {
                out.add(r.id());
                if (out.size() >= BOT_TEAM_SIZE) {
                    break;
                }
            }
        }
        if (out.isEmpty()) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "role.json 里没有怪物，机器人凑不出来");
        }
        return out;
    }

    /** 机器人队伍（统一等级）。 */
    private List<BattleService.Wave1Enemy> botEnemies(List<Integer> pool, int level) {
        List<UnitDef> units = botUnits(pool, level);
        List<BattleService.Wave1Enemy> out = new ArrayList<>(units.size());
        for (int i = 0; i < units.size(); i++) {
            UnitDef u = units.get(i);
            out.add(new BattleService.Wave1Enemy(u.slot, pool.get(i), level, u.maxHp, u.atk, u.pdef));
        }
        return out;
    }

    /** 机器人队伍的单位属性（走主线的敌方算法，含阵营加成）。 */
    private List<UnitDef> botUnits(List<Integer> pool, int level) {
        List<StageDef.Monster> monsters = new ArrayList<>();
        for (int i = 0; i < pool.size(); i++) {
            monsters.add(new StageDef.Monster(i, pool.get(i), level));
        }
        StageDef stage = new StageDef(0, 0, 0, 0, 0, 0, 0,
                sharedConfig.requireConstInt("battle.max_rounds"), 0, 0, 0, false, monsters);
        return lineups.toUnits(lineups.enemySide(stage));
    }

    /** 机器人队伍的战力。 */
    private long botPower(List<Integer> pool, int level) {
        List<StageDef.Monster> monsters = new ArrayList<>();
        for (int i = 0; i < pool.size(); i++) {
            monsters.add(new StageDef.Monster(i, pool.get(i), level));
        }
        StageDef stage = new StageDef(0, 0, 0, 0, 0, 0, 0,
                sharedConfig.requireConstInt("battle.max_rounds"), 0, 0, 0, false, monsters);
        return lineups.power(lineups.enemySide(stage));
    }

    /** 机器人队伍的阵营。 */
    private String botCamp(List<Integer> pool, int level) {
        List<StageDef.Monster> monsters = new ArrayList<>();
        for (int i = 0; i < pool.size(); i++) {
            monsters.add(new StageDef.Monster(i, pool.get(i), level));
        }
        StageDef stage = new StageDef(0, 0, 0, 0, 0, 0, 0,
                sharedConfig.requireConstInt("battle.max_rounds"), 0, 0, 0, false, monsters);
        List<LineupService.Member> members = lineups.enemySide(stage).members();
        return members.isEmpty() ? "DEMON" : members.get(0).raw().camp();
    }

    /**
     * 反解机器人等级：让队伍战力尽量贴近目标战力。
     *
     * <p>战力随等级单调增，所以二分。目标低于 1 级战力时返回 1 级（取不到就取最近的），
     * 这时实际战力会高于名义值——<b>匹配用实际战力</b>，所以不会把玩家骗进一个
     * 「其实很强」的机器人局里。
     *
     * @param pool   怪物池
     * @param target 目标战力
     * @return 等级
     */
    private int solveBotLevel(List<Integer> pool, long target) {
        int maxLevel = sharedConfig.growthCurve().maxLevel();
        int lo = 1;
        int hi = maxLevel;
        int best = 1;
        long bestDiff = Long.MAX_VALUE;
        while (lo <= hi) {
            int mid = (lo + hi) / 2;
            long diff = Math.abs(botPower(pool, mid) - target);
            if (diff < bestDiff) {
                bestDiff = diff;
                best = mid;
            }
            if (botPower(pool, mid) < target) {
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        return best;
    }

    /** 机器人的 id（负数，档号 0 → -1）。 */
    static long botId(int tier) {
        return -(tier + BOT_ID_OFFSET);
    }

    // ---------------------------------------------------------------- 档案

    /** 没有档案行就建一行（首次进擂台的玩家）。 */
    private void ensureRecord(long playerId, long serverId, int seasonId) {
        jdbc.update("INSERT INTO arena_record "
                        + "(player_id, server_id, season_id, score, wins, losses, daily_uses, period) "
                        + "SELECT id, server_id, ?, 0, 0, 0, 0, ? FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE player_id = player_id",
                seasonId, Wave1Time.todayPeriod(), playerId);
    }

    /**
     * 读赛季档案。没有行就按「刚开始」返回（积分 0、次数 0）。
     *
     * <p>今日次数按 period 判断：period 不是今天就当 0（跨天自动归零），
     * 真正的归零动作发生在扣次数那条 UPDATE 里。
     */
    private RecRow recordOf(long playerId, int seasonId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT score, wins, losses, daily_uses, period FROM arena_record "
                        + "WHERE player_id = ? AND season_id = ?", playerId, seasonId);
        if (rows.isEmpty()) {
            return new RecRow(0L, 0, 0, 0, true, false);
        }
        Map<String, Object> row = rows.get(0);
        boolean today = Wave1Time.todayPeriod().equals(String.valueOf(row.get("period")));
        return new RecRow(
                ((Number) row.get("score")).longValue(),
                ((Number) row.get("wins")).intValue(),
                ((Number) row.get("losses")).intValue(),
                today ? ((Number) row.get("daily_uses")).intValue() : 0,
                today, true);
    }

    /** 我的赛季名次（分数比我高的人 + 1）；没有档案行返回 -1（不在榜上）。 */
    private int rankOf(long serverId, int seasonId, RecRow mine) {
        if (!mine.exists()) {
            return -1;
        }
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT COUNT(*) AS c FROM arena_record WHERE server_id = ? AND season_id = ? AND score > ?",
                serverId, seasonId, mine.score());
        if (rows.isEmpty()) {
            return -1;
        }
        long better = ((Number) rows.get(0).get("c")).longValue();
        return (int) (better + 1);
    }

    /** 对手是否已经冻结过防守阵。 */
    private boolean frozen(long playerId, int seasonId) {
        Integer n = jdbc.queryForObject(
                "SELECT COUNT(*) FROM arena_defense WHERE player_id = ? AND season_id = ?",
                Integer.class, playerId, seasonId);
        return n != null && n > 0;
    }

    // ---------------------------------------------------------------- 辅助

    /** 玩家所在服。 */
    private long serverIdOf(long playerId) {
        List<Long> rows = jdbc.queryForList("SELECT server_id FROM player WHERE id = ?", Long.class, playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在: " + playerId);
        }
        return rows.get(0);
    }

    /** 玩家的战力（现算；没布阵按 0）。 */
    private long playerPower(long playerId) {
        try {
            return lineups.power(lineups.playerSide(playerId));
        } catch (BizException e) {
            return 0L;
        }
    }

    /** 玩家的阵营（君主自选阵营优先）。 */
    private String campOf(long playerId) {
        List<String> rows = jdbc.queryForList("SELECT camp FROM player_lord WHERE player_id = ?",
                String.class, playerId);
        if (!rows.isEmpty() && rows.get(0) != null) {
            return rows.get(0);
        }
        return "DEMON";
    }

    /** 战力是否落在 ±pct% 区间内。 */
    private static boolean inRange(long other, long mine, int pct) {
        long lo = (long) (mine * (100 - pct) / 100.0);
        long hi = (long) (mine * (100 + pct) / 100.0);
        return other >= lo && other <= hi;
    }

    /**
     * 战报 id 段：按（赛季、对手）派生。
     *
     * <p>不含 rid：同一套阵容打同一个对手，种子固定，结果可复现。
     */
    private static int battleIdOf(int seasonId, Defender defender) {
        long key = (long) seasonId * 1_000_003L + defender.id();
        return BATTLE_ID_BASE + (int) Math.floorMod(key, (long) BATTLE_ID_SPAN);
    }

    /** 掉落表取项；id <= 0 表示不发。 */
    private List<DropDef.Item> dropItems(int dropId) {
        if (dropId <= 0) {
            return List.of();
        }
        return sharedConfig.dropItems(dropId);
    }

    /** 奖励行（{@code key} + {@code count}），与战报里的格式一致。 */
    private static List<Map<String, Object>> rewardRows(List<DropDef.Item> items) {
        List<Map<String, Object>> out = new ArrayList<>(items.size());
        for (DropDef.Item it : items) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("key", it.key());
            row.put("count", it.count());
            out.add(row);
        }
        return out;
    }

    private String writeSnapshot(Snapshot snap) {
        try {
            return json.writeValueAsString(snap);
        } catch (Exception e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "防守阵容快照序列化失败");
        }
    }

    private Snapshot parseSnapshot(String text) {
        try {
            return json.readValue(text, Snapshot.class);
        } catch (Exception e) {
            throw new BizException(ErrorCode.INTERNAL_ERROR, "防守阵容快照损坏，无法读取");
        }
    }
}
