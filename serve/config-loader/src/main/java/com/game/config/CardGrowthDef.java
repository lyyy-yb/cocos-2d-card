package com.game.config;

import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import java.util.List;

/**
 * 卡牌养成配置（配置表 {@code card-growth} 的一行，文件 {@code shared-config/card-growth.json}）。
 *
 * <p>契约见 {@code doc/contracts/schema-card-growth.md}。
 *
 * <p><b>为什么这张表由内容线出</b>：升星、突破、合成、分解的成本与产出全是数值，
 * 服务端只负责「按表扣、按表给」——养成数值既不由客户端自算，也不由服务端现编。
 *
 * <p><b>表不存在时的行为</b>：加载器把它当<b>可选表</b>（空表），
 * 卡牌养成接口据此返回「未开放」，而不是让整个服务起不来。
 *
 * @param roleId          对应 {@code role.json} 的武将卡 id（君主模板行与怪物行不出现）
 * @param shardKey        碎片道具 key，约定 {@code shard.card.<roleId>}
 * @param shardNameTerm   碎片名称词条 id（必须在 term.json 解析）
 * @param composeCost     碎片合成整张卡的消耗
 * @param starCost        逐星消耗，第 i 项 = 从 (i-1) 星升到 i 星
 * @param breakthroughCost 逐阶消耗，第 i 项 = 从 (i-1) 阶突破到 i 阶
 * @param decompose       分解产出
 */
@JsonIgnoreProperties(ignoreUnknown = true)
public record CardGrowthDef(
        int roleId,
        String shardKey,
        int shardNameTerm,
        Cost composeCost,
        List<Cost> starCost,
        List<BreakthroughCost> breakthroughCost,
        Decompose decompose) {

    /** 银两 + 碎片消耗（升星与碎片合成共用同一形状）。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Cost(long shards, long silver) {
    }

    /** 突破消耗：一个道具 + 银两。道具 key 必须在 item 注册表登记。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record BreakthroughCost(String itemKey, long count, long silver) {
    }

    /** 分解产出：基础碎片 + 每星碎片 + 银两。 */
    @JsonIgnoreProperties(ignoreUnknown = true)
    public record Decompose(long shards, long shardsPerStar, long silver) {
    }
}