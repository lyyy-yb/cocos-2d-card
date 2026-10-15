package com.game.config;

import com.game.sim.UnitDef;
import java.util.List;

/**
 * 战力（02 §2.4）：{@code Σ 属性 × 权重 + 技能数 × 技能权重}，权重全部取自 {@code const.json} 的 {@code power.*}。
 *
 * <p><b>输入是开战用的同一份 {@link UnitDef}</b>（已含等级、阵营加成）——战力和战斗吃同一份属性，
 * 才不会出现"战力涨了打不过、战力没涨反而打过了"。这里是全项目唯一的战力实现：
 * 服务端展示、推荐战力、校准工具都调它，客户端只展示服务端给的数。
 *
 * <p>权重是万分比（10000 = ×1），由 {@code tools/PowerCalibrationMain} 用模拟对战反推：
 * 让"战力高的一方赢"的比例尽量高，这样战力才是真实的强度标尺，卡关时玩家能自我诊断。
 */
public final class PowerCalculator {

    private static final long SCALE = 10000L;

    private final long wAtk;
    private final long wPdef;
    private final long wMdef;
    private final long wHp;
    private final long wSpd;
    private final long wSkill;

    public PowerCalculator(SharedConfig config) {
        this(config.requireConst("power.w_atk"), config.requireConst("power.w_pdef"),
                config.requireConst("power.w_mdef"), config.requireConst("power.w_hp"),
                config.requireConst("power.w_spd"), config.requireConst("power.w_skill"));
    }

    /** 校准工具用：直接给一组权重。 */
    public PowerCalculator(long wAtk, long wPdef, long wMdef, long wHp, long wSpd, long wSkill) {
        this.wAtk = wAtk;
        this.wPdef = wPdef;
        this.wMdef = wMdef;
        this.wHp = wHp;
        this.wSpd = wSpd;
        this.wSkill = wSkill;
    }

    /**
     * 单个单位的战力。暴击目前是全员同值的常量（role 表还没有暴击属性），
     * 对所有单位贡献相同、不影响比较，所以暂不入式；role 表加暴击后再补权重。
     */
    public long unitPower(UnitDef u) {
        int skills = u.skillIds == null ? 0 : u.skillIds.length;
        return (u.atk * wAtk + u.pdef * wPdef + u.mdef * wMdef + u.maxHp * wHp
                + u.spd * wSpd + skills * wSkill) / SCALE;
    }

    public long teamPower(List<UnitDef> units) {
        long sum = 0L;
        for (UnitDef u : units) {
            sum += unitPower(u);
        }
        return sum;
    }
}
