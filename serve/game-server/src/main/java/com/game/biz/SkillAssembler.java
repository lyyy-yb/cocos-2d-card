package com.game.biz;

import com.game.config.BattleSpecAssembler;
import com.game.config.SharedConfig;
import org.springframework.stereotype.Component;

/**
 * 技能 / buff 配置 → 模拟器输入的适配层（Spring 入口）。
 *
 * <p>转换与装配期校验全部在 {@link BattleSpecAssembler}（config-loader），这里只负责注入。
 * 战斗发起处一律经由它装配 {@code BattleInput}，不要自己 new {@code SkillSpec}。
 */
@Component
public class SkillAssembler extends BattleSpecAssembler {

    public SkillAssembler(SharedConfig config) {
        super(config);
    }
}
