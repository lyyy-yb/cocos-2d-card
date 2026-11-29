package com.game.wave1.tower;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 试炼塔配置（{@code shared-config/tower.json} 的形状，<b>内容线权威表 schema</b>）。
 *
 * <p>表是<b>扁平的 rows</b>：一行 = 一层，{@code id} 就是层号（100 行 = 100 层）。
 * 每层自己带 {@code enemyPower}（内容线估的战力）、{@code enemyRoles}（敌人用的卡）、
 * {@code level}（敌人等级）、{@code modeId}（21）、{@code maxRounds}、{@code dropId}。
 *
 * <p><b>表里没有的，服务端不编</b>：
 * <ul>
 *   <li>层数 = rows 里最大的 id，不内置「100 层」常量；</li>
 *   <li>每日次数表里没有，取 {@link TowerService#DEFAULT_DAILY_ATTEMPT_LIMIT}；</li>
 *   <li>敌人站位表里没有（只有角色列表），按顺序落 0~8 号槽，见 {@link TowerService#enemyPlan}。</li>
 * </ul>
 * 奖励只写 {@code dropId}，由 {@code SharedConfig.dropItems} 从 drop.json 解。
 *
 * @param rows 层表，按 id 升序使用
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record TowerDef(List<Floor> rows) {

    /**
     * 归一化：配置里没写 rows 时给空列表。
     */
    public TowerDef {
        rows = rows == null ? List.of() : List.copyOf(rows);
    }

    /**
     * 一层。
     *
     * @param id         层号，从 1 开始
     * @param nameTerm   层名词条 id
     * @param enemyPower 内容线估的敌方战力（服务端另算真实战力，两值都下发）
     * @param enemyRoles 敌人用的卡（role.json 的 roleId），按顺序落槽；没有 slot 信息。
     *                   <b>允许重复 roleId</b>：同一个模板可以出多个实例
     *                   （第 100 层就有 90001×2、90002×2），那是设计不是脏数据，服务端不去重。
     *                   第 91~100 层配了 10 个，超过九宫格上限 9，服务端取前 9 个
     *                   并打截断标记，见 {@link TowerService#enemyPlan}
     * @param level      敌人等级
     * @param modeId     战斗模式 id（21）
     * @param maxRounds  回合上限；{@code <= 0} 时回落到 const.battle.max_rounds
     * @param dropId     通关奖励，引用 drop.json；0 = 这一层不发奖
     */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Floor(int id, int nameTerm, long enemyPower, List<Integer> enemyRoles, int level,
                        int modeId, int maxRounds, int dropId) {
        public Floor {
            enemyRoles = enemyRoles == null ? List.of() : List.copyOf(enemyRoles);
        }
    }
}
