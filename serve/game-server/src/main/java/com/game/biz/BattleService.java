package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.BattleSpecAssembler;
import com.game.config.DropDef;
import com.game.config.GuideDef;
import com.game.config.SharedConfig;
import com.game.config.StageDef;
import com.game.sim.BattleEngine;
import com.game.sim.BattleMode;
import com.game.sim.BattleEvent;
import com.game.sim.BattleInput;
import com.game.sim.BattleResult;
import com.game.sim.Checksum;
import com.game.sim.DeterministicRandom;
import com.game.sim.SkillExecutor;
import com.game.sim.UnitDef;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 主线推关：阵容 → 单位快照 → 模拟 → 结算（S3 战斗闭环）。
 *
 * <p>链路上每一段都只有一个实现，这里只负责把它们串起来，<b>不自己算任何数</b>：
 * <ul>
 *   <li>阵容合法性：{@link FormationService#requireBattleReady}；</li>
 *   <li>双方单位与阵营加成：{@link LineupService}（与战力同一份单位）；</li>
 *   <li>技能 / buff / 调参：{@link BattleSpecAssembler}（全部来自配置，调参取 const 表）；</li>
 *   <li>战斗：{@link BattleEngine}；资产：{@link SettleService}（铁律 5）。</li>
 * </ul>
 *
 * <p><b>种子 = (玩家, 关卡, 配置版本, 我方阵容指纹)</b>：同一阵容重打同一关，结果完全一样——
 * 失败不扣资源，若种子随请求变，玩家可以无限重试直到"刷出"一次胜利，卡关墙就失效了。
 * <b>阵容指纹必须进种子</b>：早先只用 (玩家, 关卡, 版本)，暴击时机对一个玩家永远相同，
 * 运气差的玩家从 10 级升到 37 级、重打 28 次全输（别的玩家 20 多级就过）——
 * 墙对他成了死路。指纹进种子后，升级、换站位都会得到一场新的战斗，而原地重试仍然不行。
 */
@Profile("!local")
@Service
public class BattleService {

    private final JdbcTemplate jdbc;
    private final SharedConfig config;
    private final FormationService formation;
    private final LineupService lineups;
    private final SkillAssembler assembler;
    private final SettleService settle;
    private final IdleService idle;
    private final GuideService guide;
    /** 战报落库（1a-server-battle M2）：战斗打完就把完整战报存下来，供回放与对账。 */
    private final BattleReportService reports;

    public BattleService(JdbcTemplate jdbc, SharedConfig config, FormationService formation,
                         LineupService lineups, SkillAssembler assembler, SettleService settle, IdleService idle,
                         GuideService guide, BattleReportService reports) {
        this.jdbc = jdbc;
        this.config = config;
        this.formation = formation;
        this.lineups = lineups;
        this.assembler = assembler;
        this.settle = settle;
        this.idle = idle;
        this.guide = guide;
        this.reports = reports;
    }

    /**
     * 挑战一关。胜利扣体力、发掉落、记进度；失败什么都不动（失败不扣资源）。
     *
     * @return 完整战报 + 结算结果，见 {@link #toResponse}
     */
    @Transactional
    public Map<String, Object> challenge(long playerId, int stageId, String rid) {
        StageDef stage = requireStage(stageId);
        requireUnlocked(playerId, stage);
        formation.requireBattleReady(playerId, FormationService.TYPE_MAIN);
        idle.regenStamina(playerId);
        // 体力在开打前就查：打赢了才发现扣不动，玩家会看到"胜利了却没结算"
        if (stage.stamina() > 0
                && settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L) < stage.stamina()) {
            throw new BizException(ErrorCode.BIZ_ERROR, "体力不足：本关需要 " + stage.stamina());
        }

        LineupService.Side mine = lineups.playerSide(playerId);
        LineupService.Side enemy = lineups.enemySide(stage);
        List<LineupService.Side> sides = List.of(mine, enemy);

        List<UnitDef> units = new ArrayList<>();
        for (LineupService.Side side : sides) {
            units.addAll(lineups.toUnits(side));
        }
        long seed = DeterministicRandom.deriveSeed(playerId, stageId, config.configVersion().hashCode(),
                lineupHash(lineups.toUnits(mine)));
        BattleInput input = new BattleInput("BR_" + rid, seed, config.configVersion(),
                stage.maxRounds(), units, assembler.assemble(), assembler.assembleBuffs());
        BattleResult result = BattleEngine.simulate(input, assembler.battleTuning());

        boolean firstClear = false;
        List<DropDef.Item> rewards = List.of();
        Map<String, Long> balances = Map.of();
        if (result.outcome == BattleResult.Outcome.WIN) {
            firstClear = clearCount(playerId, stageId) == 0;
            rewards = rewardsOf(stage, firstClear);
            List<SettleService.Change> changes = new ArrayList<>();
            if (stage.stamina() > 0) {
                changes.add(new SettleService.Change(SettleService.STAMINA, -stage.stamina()));
            }
            for (DropDef.Item it : rewards) {
                changes.add(new SettleService.Change(it.key(), it.count()));
            }
            if (!changes.isEmpty()) {
                balances = settle.settle(playerId, changes, SettleService.REASON_BATTLE_REWARD, rid);
            }
            recordClear(playerId, stageId);
        }
        Map<String, Object> out = toResponse(stage, input, result, sides, firstClear, rewards, balances);
        // 战报落库：**胜负都存**。输了的那场恰恰是最需要回看的——
        // 玩家问「为什么打不过」，没有战报就只能靠猜。
        @SuppressWarnings("unchecked")
        Map<String, Object> report = (Map<String, Object>) out.get("report");
        reports.save(playerId, stage.id(), BATTLE_MODE_PVE, report);
        // 双方战力一并返回：输了能立刻看出差的是战力还是站位/阵营（00 §3.1"挫败点必须立刻可归因"）
        long myPower = lineups.power(mine);
        long enemyPower = lineups.power(enemy);
        out.put("playerPower", myPower);
        out.put("enemyPower", enemyPower);
        out.put("hints", result.outcome == BattleResult.Outcome.WIN ? List.of()
                : lossHints(myPower, enemyPower, lineups.toUnits(mine), lineups.toUnits(enemy)));
        return out;
    }

    // ---------------------------------------------------------------- 波 1 玩法

    /**
     * 波 1 玩法（日常副本 / 试炼塔 / 世界 Boss）的一次开战请求。
     *
     * @param modeId        战斗模式 id（见 {@link com.game.wave1.Wave1Mode}）
     * @param battleId      战报 id 段（非主线玩法用自己的 id 段，参与种子派生）
     * @param enemies       敌方单位（slot + roleId + level，可选显式属性覆盖，见 {@link Wave1Enemy}）
     * @param mode          该玩法的战斗规则（胜负规则、回合上限、助战位等）
     * @param maxRounds     回合上限
     * @param rewards       胜利时发放的资产；失败不发
     * @param settleReason  结算来源，写进 asset_log.reason
     */
    public record Wave1BattleRequest(int modeId, int battleId, List<Wave1Enemy> enemies,
                                     BattleMode mode, int maxRounds, List<DropDef.Item> rewards,
                                     String settleReason) {
    }

    /**
     * 波 1 玩法的敌方单位。
     *
     * <p>与主线怪物（{@link StageDef.Monster}）同形：slot + roleId + level，
     * 属性按 role.json × 等级成长现算。世界 Boss 的权威表（{@code world-boss.json}）
     * 另外直接给了 {@code hp / atk / def}——那是全服共享血条与刻意调过的攻防，
     * 用 role × level 算出来的数对不上，所以允许按单位显式覆盖；{@code null} = 不覆盖。
     *
     * @param slot   九宫格站位 0~8
     * @param roleId role.json 的卡 id（阵营 / 技能 / 伤害类型 / 速度仍取自它）
     * @param level  等级（影响未覆盖的属性：速度、暴击等）
     * @param hp     显式生命上限；null = 按 role × level 现算
     * @param atk    显式攻击；null = 按 role × level 现算
     * @param def    显式防御；null = 按 role × level 现算。
     *                引擎的防御是物防 / 法防两项，项目口径是「pdef = mdef = 原 def」
     *                （见 {@link com.game.config.RoleDef} 类注释），这里照同一口径拆成两项
     */
    public record Wave1Enemy(int slot, int roleId, int level, Long hp, Long atk, Long def) {

        /** 主线怪物形状的敌人：不带任何覆盖。 */
        public static Wave1Enemy of(StageDef.Monster m) {
            return new Wave1Enemy(m.slot(), m.roleId(), m.level(), null, null, null);
        }

        /** 一批主线怪物形状的敌人：不带任何覆盖（副本 / 塔用）。 */
        public static List<Wave1Enemy> ofAll(List<StageDef.Monster> monsters) {
            List<Wave1Enemy> out = new ArrayList<>(monsters.size());
            for (StageDef.Monster m : monsters) {
                out.add(of(m));
            }
            return out;
        }

        /** 显式属性全没给 = 走主线怪物的算法。 */
        boolean hasOverride() {
            return hp != null || atk != null || def != null;
        }
    }

    /**
     * 波 1 玩法共用的开战入口。
     *
     * <p>为什么放在这里而不是各玩法各写一遍：战报外形、种子派生、结算与落库
     * 这四件事必须**只有一份实现**——两处各写一遍，早晚长出两份不一样的战报，
     * 客户端回放与 checksum 复算就会对不上。
     *
     * <p>敌方属性、站位与阵营加成全部走 {@link LineupService#enemySide}，
     * 所以副本 / 塔 / Boss 的敌人和主线敌人是同一套算法，不存在两套数值真相。
     * 只有权威表显式给了 hp / atk / def 的单位（世界 Boss）在算完之后按值覆盖，
     * 见 {@link #applyEnemyOverrides}。
     *
     * <p>战报的 stage_id 记 0（非关卡玩法没有主线关卡号），battle_mode 记玩法 id。
     *
     * @param playerId 挑战者
     * @param rid      请求 id（幂等键）
     * @param req      本次开战参数
     * @return 与主线同形的响应（result / rewards / balances / report）
     */
    @Transactional
    public Map<String, Object> challengeWave1(long playerId, String rid, Wave1BattleRequest req) {
        formation.requireBattleReady(playerId, FormationService.TYPE_MAIN);

        LineupService.Side mine = lineups.playerSide(playerId);
        // 敌方直接复用主线的属性算法：只把「这关有哪些怪」换掉，别的地方一个字都不改。
        List<StageDef.Monster> monsters = new ArrayList<>(req.enemies().size());
        for (Wave1Enemy e : req.enemies()) {
            monsters.add(new StageDef.Monster(e.slot(), e.roleId(), e.level()));
        }
        StageDef enemyStage = new StageDef(req.battleId(), 0, 0, 0, 0, 0, 0,
                req.maxRounds(), 0, 0, 0, false, monsters);
        LineupService.Side enemy = lineups.enemySide(enemyStage);
        List<LineupService.Side> sides = List.of(mine, enemy);

        List<UnitDef> units = new ArrayList<>();
        units.addAll(lineups.toUnits(mine));
        // 敌方：先按主线算法算完（含阵营加成），再把权威表显式给的 hp / atk / def 盖上去——
        // 表里的 hp 是「全服共享血条总量」，必须原样生效，不能再被阵营加成乘一次。
        units.addAll(applyEnemyOverrides(lineups.toUnits(enemy), req.enemies()));
        // 种子多带一个 modeId：同一批怪配在不同玩法里，必须是两场不同的战斗。
        long seed = DeterministicRandom.deriveSeed(playerId, req.battleId(),
                config.configVersion().hashCode(), lineupHash(lineups.toUnits(mine)), req.modeId());
        BattleInput input = new BattleInput("BR_" + rid, seed, config.configVersion(),
                req.maxRounds(), units, assembler.assemble(), assembler.assembleBuffs(), req.mode());
        BattleResult result = BattleEngine.simulate(input, assembler.battleTuning());

        boolean won = result.outcome == BattleResult.Outcome.WIN;
        List<DropDef.Item> rewards = req.rewards() == null ? List.of() : req.rewards();
        Map<String, Long> balances = Map.of();
        if (won && !rewards.isEmpty()) {
            List<SettleService.Change> changes = new ArrayList<>();
            for (DropDef.Item it : rewards) {
                changes.add(new SettleService.Change(it.key(), it.count()));
            }
            balances = settle.settle(playerId, changes, req.settleReason(), rid);
        }

        Map<String, Object> out = toResponse(enemyStage, input, result, sides, false, rewards, balances);
        @SuppressWarnings("unchecked")
        Map<String, Object> report = (Map<String, Object>) out.get("report");
        // stage_id 记 0：非关卡玩法没有主线关卡号，battle_mode 才是玩法的标识。
        reports.save(playerId, 0, req.modeId(), report);
        out.put("stageId", 0);
        out.put("battleMode", req.modeId());
        out.put("rounds", result.rounds);
        return out;
    }

    /**
     * 按权威表显式给的 hp / atk / def 覆盖敌方单位（{@code side=2}）属性（世界 Boss）。
     *
     * <p>只改 {@link UnitDef} 里的三项，其余（速度、暴击、伤害类型、阵营、技能）仍来自
     * role × level 的现算值。覆盖发生在阵营加成<b>之后</b>：表里的 hp 是「全服共享血条总量」、
     * atk / def 是刻意调过的数，必须原样生效，不能再被阵营加成乘一次
     * （实测 DEMON 阵营 1 人档就有 +8% hp，盖在前面会让 1.2 亿变成 1.296 亿）。
     * 引擎与战报单位快照读的是同一份 {@code input.units}，不存在
     * 「战报里 1.2 亿血、引擎里 1.5 万血」的分叉。
     *
     * <p>按 slot 对位而不是按下标：{@code enemySide} 的成员顺序就是入参顺序，
     * 但用 slot 对位不依赖这个巧合。
     */
    static List<UnitDef> applyEnemyOverrides(List<UnitDef> enemyUnits, List<Wave1Enemy> enemies) {
        Map<Integer, Wave1Enemy> bySlot = new LinkedHashMap<>();
        for (Wave1Enemy e : enemies) {
            if (e.hasOverride()) {
                bySlot.put(e.slot(), e);
            }
        }
        if (bySlot.isEmpty()) {
            return enemyUnits;
        }
        List<UnitDef> out = new ArrayList<>(enemyUnits.size());
        for (UnitDef u : enemyUnits) {
            Wave1Enemy e = bySlot.get(u.slot);
            if (e == null) {
                out.add(u);
                continue;
            }
            out.add(UnitDef.builder()
                    .side(u.side).slot(u.slot).cardId(u.cardId)
                    .maxHp(e.hp() == null ? u.maxHp : e.hp())
                    .atk(e.atk() == null ? u.atk : e.atk())
                    .pdef(e.def() == null ? u.pdef : e.def())
                    .mdef(e.def() == null ? u.mdef : e.def())
                    .spd(u.spd).crit(u.crit).critDmg(u.critDmg).atkCoef(u.atkCoef)
                    .damageType(u.damageType).hit(u.hit).dodge(u.dodge)
                    .unitType(u.unitType).specialPos(u.specialPos).skillIds(u.skillIds)
                    .build());
        }
        return out;
    }

    /**
     * 扫荡：已通关的关卡直接拿常规掉落 × 次数，不打、不放动画（M3）。
     *
     * <p>体力按次数一次扣齐、掉落一次发齐，同一笔 settle：不会出现"扫到一半体力不够、前几次已发奖"的半成品。
     * 扫荡不计入通关次数——通关次数表示"打过几次"，是推关与首通判定的依据，不该被扫荡刷高。
     */
    @Transactional
    public Map<String, Object> sweep(long playerId, int stageId, int times, String rid) {
        StageDef stage = requireStage(stageId);
        guide.requireOpen(playerId, GuideDef.SWEEP);
        if (clearCount(playerId, stageId) == 0) {
            throw new BizException(ErrorCode.BIZ_ERROR, "通关后才能扫荡");
        }
        int max = config.requireConstInt("sweep.max_times");
        if (times < 1 || times > max) {
            throw new BizException(ErrorCode.PARAM_INVALID, "扫荡次数必须在 1~" + max + "，实际 " + times);
        }
        idle.regenStamina(playerId);
        long cost = (long) stage.stamina() * times;
        if (cost > 0 && settle.walletOf(playerId).getOrDefault(SettleService.STAMINA, 0L) < cost) {
            throw new BizException(ErrorCode.BIZ_ERROR, "体力不足：扫荡 " + times + " 次需要 " + cost);
        }
        List<SettleService.Change> changes = new ArrayList<>();
        if (cost > 0) {
            changes.add(new SettleService.Change(SettleService.STAMINA, -cost));
        }
        List<Map<String, Object>> rewards = new ArrayList<>();
        for (DropDef.Item it : config.dropItems(stage.dropId())) {
            changes.add(new SettleService.Change(it.key(), it.count() * times));
            rewards.add(Map.of("key", it.key(), "count", it.count() * times));
        }
        Map<String, Long> balances = settle.settle(playerId, changes, SettleService.REASON_SWEEP, rid);
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stageId", stageId);
        out.put("times", times);
        out.put("rewards", rewards);
        out.put("balances", balances);
        return out;
    }

    /**
     * 关卡列表与进度：按推关顺序，带"已通关 / 可挑战"与推荐战力。
     *
     * <p><b>推荐战力 = 敌方战力</b>，现算，不在配置里手填：战力权重经模拟校准为
     * "战力相等 ≈ 胜负各半"，所以敌方战力本身就是"打平需要的战力"。手填的推荐值
     * 会在改怪物等级、改权重之后悄悄过期，而那正是卡关时玩家最依赖的一个数。
     */
    public List<Map<String, Object>> stageList(long playerId) {
        Map<Integer, Integer> cleared = new LinkedHashMap<>();
        for (Map<String, Object> row : jdbc.queryForList(
                "SELECT stage_id, clear_count FROM player_stage WHERE player_id = ?", playerId)) {
            cleared.put(((Number) row.get("stage_id")).intValue(),
                    ((Number) row.get("clear_count")).intValue());
        }
        List<Map<String, Object>> out = new ArrayList<>();
        boolean prevCleared = true;
        for (StageDef s : config.stagesInOrder()) {
            int count = cleared.getOrDefault(s.id(), 0);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("stageId", s.id());
            m.put("chapterId", s.chapterId());
            m.put("nameTerm", s.nameTerm());
            m.put("stamina", s.stamina());
            m.put("recommendPower", lineups.power(lineups.enemySide(s)));
            m.put("clearCount", count);
            m.put("cleared", count > 0);
            m.put("unlocked", prevCleared);
            out.add(m);
            prevCleared = count > 0;
        }
        return out;
    }

    /** 战斗模式 id：PVE 主线。其它模式（试炼塔 / 世界 Boss / 擂台）各自另立。 */
    public static final int BATTLE_MODE_PVE = 1;

    /** 失败提示码（客户端映射成文案）。 */
    public static final String HINT_POWER = "POWER";
    public static final String HINT_NEED_MAGIC = "NEED_MAGIC";
    public static final String HINT_NEED_PHYSICAL = "NEED_PHYSICAL";
    public static final String HINT_LINEUP = "LINEUP";

    /**
     * 失败归因（00 §3.1"挫败点必须立刻可归因"）：返回提示码，按重要性排序。
     *
     * <ul>
     *   <li>{@code POWER}：我方战力低于敌方；</li>
     *   <li>{@code NEED_MAGIC} / {@code NEED_PHYSICAL}：敌方某种防御是另一种的 2 倍以上，
     *       而我方过半单位打的正是那种被克的伤害——战力再高也砍不动（第二道墙「官渡决战」就是这一类）；</li>
     *   <li>{@code LINEUP}：以上都不是，问题在站位 / 阵营 / 技能搭配。</li>
     * </ul>
     *
     * <p>判定只用开战快照里已有的属性，不另算数值：提示与战斗吃的是同一份数据。
     */
    static List<String> lossHints(long myPower, long enemyPower, List<UnitDef> mine, List<UnitDef> enemy) {
        List<String> hints = new ArrayList<>();
        if (myPower < enemyPower) {
            hints.add(HINT_POWER);
        }
        long pdef = 0;
        long mdef = 0;
        for (UnitDef u : enemy) {
            pdef += u.pdef;
            mdef += u.mdef;
        }
        int physical = 0;
        for (UnitDef u : mine) {
            if (UnitDef.Builder.DamageType.PHYSICAL.equals(u.damageType)) {
                physical++;
            }
        }
        int magic = mine.size() - physical;
        if (pdef >= 2 * mdef && physical > magic) {
            hints.add(HINT_NEED_MAGIC);
        } else if (mdef >= 2 * pdef && magic > physical) {
            hints.add(HINT_NEED_PHYSICAL);
        }
        if (hints.isEmpty()) {
            hints.add(HINT_LINEUP);
        }
        return hints;
    }

    /** 我方阵容指纹：站位、卡、开战属性、技能。只用于派生种子，任何一项变化都换一场战斗。 */
    private static long lineupHash(List<UnitDef> units) {
        long h = 1125899906842597L;
        for (UnitDef u : units) {
            for (long v : new long[] {u.slot, u.cardId, u.maxHp, u.atk, u.pdef, u.mdef, u.spd}) {
                h = 31 * h + v;
            }
            for (int id : u.skillIds) {
                h = 31 * h + id;
            }
        }
        return h;
    }

    // ---------------------------------------------------------------- 进度与奖励

    private StageDef requireStage(int stageId) {
        StageDef s = config.stages().get(stageId);
        if (s == null) {
            throw new BizException(ErrorCode.PARAM_INVALID, "关卡不存在: " + stageId);
        }
        return s;
    }

    private void requireUnlocked(long playerId, StageDef stage) {
        StageDef prev = config.previousStage(stage.id());
        if (prev != null && clearCount(playerId, prev.id()) == 0) {
            throw new BizException(ErrorCode.BIZ_ERROR, "关卡未解锁：需要先通关上一关（stage " + prev.id() + "）");
        }
    }

    private int clearCount(long playerId, int stageId) {
        List<Integer> rows = jdbc.queryForList(
                "SELECT clear_count FROM player_stage WHERE player_id = ? AND stage_id = ?",
                Integer.class, playerId, stageId);
        return rows.isEmpty() ? 0 : rows.get(0);
    }

    /** 首通 = 首通奖励 + 常规奖励（首通奖励是额外的，不顶替常规那份）。 */
    private List<DropDef.Item> rewardsOf(StageDef stage, boolean firstClear) {
        List<DropDef.Item> out = new ArrayList<>();
        if (firstClear) {
            out.addAll(config.dropItems(stage.firstDropId()));
        }
        out.addAll(config.dropItems(stage.dropId()));
        return out;
    }

    private void recordClear(long playerId, int stageId) {
        jdbc.update("INSERT INTO player_stage (player_id, server_id, stage_id, clear_count) "
                        + "SELECT id, server_id, ?, 1 FROM player WHERE id = ? "
                        + "ON DUPLICATE KEY UPDATE clear_count = clear_count + 1",
                stageId, playerId);
    }

    // ---------------------------------------------------------------- 战报

    /**
     * 战报外形与 01 §4.1 一致。{@code seed} 与 {@code checksum} 用字符串：
     * Java long 超出 JS 安全整数范围，当 number 下发会被截断。
     */
    private Map<String, Object> toResponse(StageDef stage, BattleInput input, BattleResult r,
                                           List<LineupService.Side> sides, boolean firstClear,
                                           List<DropDef.Item> rewards, Map<String, Long> balances) {
        Map<String, Object> report = new LinkedHashMap<>();
        report.put("battleId", r.battleId);
        report.put("seed", String.valueOf(r.seed));
        report.put("configVersion", r.configVersion);
        report.put("result", r.outcome.name());
        report.put("rounds", r.rounds);
        report.put("durationMs", r.durationMs);
        report.put("units", unitSnapshots(input, sides));
        List<Map<String, Object>> events = new ArrayList<>(r.events.size());
        for (BattleEvent e : r.events) {
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("t", e.t());
            row.put("type", e.type().name());
            row.putAll(e.fields());
            events.add(row);
        }
        report.put("events", events);
        report.put("checksum", Checksum.hex(r.checksum));

        List<Map<String, Object>> rewardRows = new ArrayList<>();
        for (DropDef.Item it : rewards) {
            rewardRows.add(Map.of("key", it.key(), "count", it.count()));
        }
        Map<String, Object> out = new LinkedHashMap<>();
        out.put("stageId", stage.id());
        out.put("result", r.outcome.name());
        out.put("firstClear", firstClear);
        out.put("rewards", rewardRows);
        out.put("balances", balances);
        out.put("report", report);
        return out;
    }

    /** 开战瞬间的单位快照：客户端只靠它初始化画面（属性已含阵营加成）。 */
    private static List<Map<String, Object>> unitSnapshots(BattleInput input,
                                                           List<LineupService.Side> sides) {
        Map<String, LineupService.Member> bySideSlot = new LinkedHashMap<>();
        for (LineupService.Side side : sides) {
            for (LineupService.Member m : side.members()) {
                bySideSlot.put(side.side() + ":" + m.raw().slot(), m);
            }
        }
        List<Map<String, Object>> out = new ArrayList<>();
        for (UnitDef u : input.units) {
            LineupService.Member m = bySideSlot.get(u.side + ":" + u.slot);
            Map<String, Object> row = new LinkedHashMap<>();
            row.put("unitId", SkillExecutor.unitIdOf(u));
            row.put("cardId", u.cardId);
            row.put("side", u.side);
            row.put("slot", u.slot);
            row.put("isLord", m.lord());
            row.put("hp", u.maxHp);
            row.put("maxHp", u.maxHp);
            row.put("atk", u.atk);
            row.put("pdef", u.pdef);
            row.put("mdef", u.mdef);
            row.put("spd", u.spd);
            row.put("camp", m.raw().camp());
            row.put("skills", u.skillIds);
            row.put("icon", m.icon());
            out.add(row);
        }
        return out;
    }
}
