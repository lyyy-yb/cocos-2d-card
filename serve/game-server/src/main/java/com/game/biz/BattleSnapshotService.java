package com.game.biz;

import com.game.config.CampDef;
import com.game.config.RoleDef;
import com.game.config.SharedConfig;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.springframework.stereotype.Service;

/**
 * 开战前的单位快照构造：把玩家阵容折算成模拟器的输入。
 *
 * <p><b>阵营加成在这里生效，而且只在这里生效</b>（02 §4.2）。模拟器
 * （{@code sim-core}）完全不判断阵营——它收到的每一份属性都已经是最终值。
 * 这样做的理由很实在：把"我这队有几个蜀将"这种<b>全局</b>信息塞进单次伤害结算，
 * 既难测（要构造整个战场才能验一次减伤），又难解释（伤害日志里混进阵营计数）。
 *
 * <p><b>每个单位只算一个阵营人头</b>：普通卡取 {@code role.camp}，
 * 魂卡取 {@code player_card.chosen_camp}，君主卡取 {@code player_lord.camp}。
 * 一张卡同时算进两个阵营，凑阵营就变成了纯数学游戏，玩家一眼就能看出最优解。
 */
@Service
public class BattleSnapshotService {

    private final SharedConfig config;

    public BattleSnapshotService(SharedConfig config) {
        this.config = config;
    }

    /**
     * 一个待上阵单位的原始数据（还没算阵营加成）。
     *
     * @param camp 该单位归属的阵营；必须是五阵营之一，不接受 {@code ANY}
     */
    public record RawUnit(int slot, int cardId, long maxHp, long atk,
                           long pdef, long mdef, long spd,
                           long crit, long critDmg, String damageType,
                           String camp) {
    }

    /**
     * 按阵营人数折算出每个单位最终属性。
     *
     * <p>输入的单位必须已经带上自己的阵营（{@link RawUnit#camp()}），
     * 这里按「同阵营人数」查档，再把加成乘进 hp / atk。
     *
     * @return 单位快照，键是 slot；顺序沿用入参顺序
     */
    public List<UnitSnapshot> build(List<RawUnit> units) {
        Map<String, Integer> counts = countByCamp(units);
        List<UnitSnapshot> out = new ArrayList<>();
        for (RawUnit u : units) {
            int sameCamp = counts.getOrDefault(u.camp(), 0);
            CampDef bonus = config.campBonus(u.camp(), sameCamp);
            out.add(applyBonus(u, sameCamp, bonus));
        }
        return out;
    }

    /** 各阵营上阵人数。只统计能参与加成的阵营。 */
    public Map<String, Integer> countByCamp(List<RawUnit> units) {
        Map<String, Integer> counts = new LinkedHashMap<>();
        for (RawUnit u : units) {
            if (u.camp() == null || !CampDef.BONUS_CAMPS.contains(u.camp())) {
                throw new IllegalArgumentException(
                        "阵营必须是 " + CampDef.BONUS_CAMPS + " 之一，实际 " + u.camp()
                                + "（ANY 需要先换成玩家实际选的阵营才能统计人头）");
            }
            counts.merge(u.camp(), 1, Integer::sum);
        }
        return counts;
    }

    /**
     * 折算后的单位快照。
     *
     * <p>{@code sameCampCount} 与 {@code bonusTier} 一并带上：战斗结束后复盘时
     * 要能说清"这一刀为什么是这个数"，只回一个最终属性是查不出原因的。
     */
    public record UnitSnapshot(int slot, int cardId, String camp,
                               int sameCampCount, int bonusTier,
                               long maxHp, long atk, long pdef, long mdef, long spd,
                               long crit, long critDmg, String damageType) {
    }

    private UnitSnapshot applyBonus(RawUnit u, int sameCamp, CampDef bonus) {
        return new UnitSnapshot(
                u.slot(), u.cardId(), u.camp(), sameCamp,
                bonus.hits(sameCamp) ? bonus.minCount() : 0,
                CampDef.apply(u.maxHp(), bonus.hpPct()),
                CampDef.apply(u.atk(), bonus.atkPct()),
                u.pdef(), u.mdef(), u.spd(),
                u.crit(), u.critDmg(), u.damageType());
    }

    /** 折算某张卡的属性到指定等级，供客户端做"上阵后战力预览"。 */
    public long previewAtk(int roleId, int level, String camp, int sameCampCount) {
        RoleDef r = config.roles().get(roleId);
        if (r == null) {
            throw new IllegalArgumentException("role 不存在: " + roleId);
        }
        RoleDef.Stats stats = config.statsAt(r, level);
        return CampDef.apply(stats.atk(), config.campBonus(camp, sameCampCount).atkPct());
    }
}