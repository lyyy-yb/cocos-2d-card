package com.game.biz;

import com.game.config.BattleSpecAssembler;
import com.game.config.SharedConfig;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.stereotype.Component;

/**
 * 技能 / buff 配置 → 模拟器输入的适配层（Spring 入口）。
 *
 * <p>转换与装配期校验全部在 {@link BattleSpecAssembler}（config-loader），这里只负责注入。
 * 战斗发起处一律经由它装配 {@code BattleInput}，不要自己 new {@link com.game.sim.SkillSpec}。
 *
 * <p><b>{@code allow-energy} 为什么是配置项而不是写死</b>：
 * 能量制是 {@link com.game.sim.BattleMode} 的开关，而战斗模式在阶段 1 是
 * 「主线一种、其它玩法以后再说」。开关写死成 false 时，将来开启能量制的玩法
 * 要改代码才能装配带耗能的技能——那时线上可能已经跑着老版本。
 * 做成配置项，玩法上线时只改配置、不动代码。
 *
 * <p>默认 false = 兼容模式，与 v1 行为逐位一致。
 */
@Component
public class SkillAssembler extends BattleSpecAssembler {

    public SkillAssembler(SharedConfig config,
                          @Value("${game.battle.allow-energy:false}") boolean allowEnergy) {
        super(config, allowEnergy);
    }
}
