package com.game.wave1.exp;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.wave2.rank.RankService;
import java.util.List;
import java.util.Map;
import org.springframework.context.annotation.Profile;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 玩家经验的<b>唯一</b>入口：加经验 + 推进等级 + 写等级榜，三件事在同一事务里做完。
 *
 * <p><b>为什么要有这一层</b>：升级口径只能有一份。曾经 {@code DungeonService} 私藏一个
 * {@code grantExp} 只做 {@code UPDATE player SET exp = exp + ?}，全仓没有任何一处推进
 * {@code player.level}——玩家攒了一万点经验还是 1 级，等级榜整张是 1 分。
 * 口径散在两处（这里算升级、副本再算一遍）迟早会对不上，所以升级只在本类里算一次。
 *
 * <p><b>事务边界（关键）</b>：经验累加、等级推进、经验扣减是同一条
 * {@code UPDATE player SET exp = ?, level = ?}，写在同一个事务里，
 * 不存在「经验加了但没升级」或「升级了但经验没扣」的中间态：
 * <ul>
 *   <li>先 {@code SELECT ... FOR UPDATE} 锁住玩家行——同一玩家的并发发经验不会各读各的旧值
 *       然后互相覆盖（一次升级的经验被另一次覆盖掉，等级就永远上不去）；</li>
 *   <li>升级循环与经验扣减在同一条 UPDATE 里落库：要么一起成，要么一起回滚；</li>
 *   <li>调用方（副本挑战 / 扫荡）本身也是事务，两边合成一个事务。</li>
 * </ul>
 *
 * <p><b>等级榜写点</b>：每升一级写一次 {@link RankService#putLevel}。
 * 榜单是 Redis 热榜、真相在 MySQL（{@code player.level}），所以写榜失败不影响结算
 * （{@code RankService} 自己吞异常）；写榜发生在库更新之后，事务回滚时热榜可能短暂偏高一档，
 * 靠重建榜纠正——这是热榜的固有代价，比把 Redis 写放进业务事务更可控。
 *
 * <p><b>满级行为</b>：满级（{@code player.level == player.max_level}）后<b>不再吃经验</b>：
 * 多余经验直接丢弃（不写库），等级与经验条都不再变。这样客户端的「还差多少经验」
 * 在满级时天然是 0，也不会出现「满级了还显示经验条在涨」的怪事。
 *
 * <p><b>不走结算</b>：{@code SettleService} 只认 coin/silver/stamina/diamond 与道具 id，
 * 把经验塞进去会被当成道具落进 {@code player_item}——玩家背包里凭空多出一个 "exp" 道具。
 * 代价是经验没有 {@code asset_log} 流水，来源只能看战报与接口响应里的 {@code expGained}。
 */
@Service
@Profile("!local")
public class PlayerExpService {

    private final JdbcTemplate jdbc;
    private final ExpCurve curve;
    private final RankService ranks;

    public PlayerExpService(JdbcTemplate jdbc, ExpCurve curve, RankService ranks) {
        this.jdbc = jdbc;
        this.curve = curve;
        this.ranks = ranks;
    }

    /**
     * 一次发经验的结算结果。
     *
     * @param expGained    本次<b>实际入账</b>的经验（满级截断后真正生效的部分）
     * @param expDiscarded 因满级被丢弃的经验（满级不再吃经验）
     * @param expRemaining 结算后经验条剩余（升级扣完之后的余量）
     * @param levelBefore  结算前等级
     * @param levelAfter   结算后等级
     * @param levelsGained 本次升了几级
     * @param maxLevel     结算后是否已满级
     */
    public record GrantResult(long expGained, long expDiscarded, long expRemaining,
                              int levelBefore, int levelAfter, int levelsGained, boolean maxLevel) {
    }

    /**
     * 发经验：加经验 → 循环升级（每级扣掉该级所需经验）→ 每升一级写一次等级榜。
     *
     * <p><b>口径</b>：
     * <ul>
     *   <li>{@code expGained} = 本次实际入账的经验 = {@code min(发放量, 距满级的余量)}。
     *       离满级还远时它就等于发放量（与旧口径一致）；一次发太多时多出来的部分被丢弃；</li>
     *   <li>已满级再发：{@code expGained = 0}、等级与经验条都不变（满级不再吃经验）；</li>
     *   <li>{@code exp <= 0}：什么都不做（不写库、不写榜），返回当前等级。</li>
     * </ul>
     *
     * @param playerId 玩家
     * @param exp      本次发放的经验
     * @return 结算结果（入账经验 / 丢弃经验 / 剩余经验 / 升级前后等级 / 升了几级 / 是否满级）
     */
    @Transactional
    public GrantResult grantExp(long playerId, long exp) {
        PlayerRow row = lockPlayer(playerId);
        // 兜底脏数据：等级/经验列是 NOT NULL DEFAULT 1/0，正常不会出现 0 或负数。
        // 但真出现了也不该让整个副本流程炸在一行坏数据上——夹到合法区间，本次 UPDATE 会顺手把它修正。
        int levelBefore = Math.max(1, row.level());
        long expBefore = Math.max(0L, row.exp());
        int maxLevel = curve.maxLevel();

        if (exp <= 0) {
            return new GrantResult(0L, 0L, expBefore, levelBefore, levelBefore, 0, levelBefore >= maxLevel);
        }

        if (levelBefore >= maxLevel) {
            // 满级：不再吃经验，多余的直接丢弃（不写库），等级与经验条都不动。
            return new GrantResult(0L, exp, expBefore, levelBefore, levelBefore, 0, true);
        }

        // 距满级还差多少经验：满级所需的累计经验 − 当前等级已累计的 − 当前经验条上的余量。
        long room = curve.totalExpTo(maxLevel) - curve.totalExpTo(levelBefore) - expBefore;
        if (room < 0) {
            // 兜底：库里出现过「等级没跟上但经验已经攒够」的脏数据时 room 会为负，
            // 这时不再补发新经验（余下的旧经验仍会在下面的升级循环里被消耗掉、把等级补齐）。
            room = 0L;
        }
        long credited = Math.min(exp, room);
        long discarded = exp - credited;

        long expAfter = expBefore + credited;
        int levelAfter = levelBefore;
        while (levelAfter < maxLevel) {
            long need = curve.expToNext(levelAfter);
            if (expAfter < need) {
                break;
            }
            expAfter -= need;
            levelAfter++;
        }
        if (levelAfter >= maxLevel) {
            // 满级后经验条没有意义（多余的已按 room 截断，这里再兜一次底，保证不留半截经验）。
            expAfter = 0L;
        }

        // 经验与等级一条 UPDATE 落库：不存在「加了经验没升级」或「升级了没扣经验」的中间态。
        jdbc.update("UPDATE player SET exp = ?, level = ? WHERE id = ?", expAfter, levelAfter, playerId);

        // 每升一级写一次等级榜：Redis 是热榜，最后一次写入的是最终等级。
        for (int lv = levelBefore + 1; lv <= levelAfter; lv++) {
            ranks.putLevel(playerId, lv);
        }

        return new GrantResult(credited, discarded, expAfter,
                levelBefore, levelAfter, levelAfter - levelBefore, levelAfter >= maxLevel);
    }

    /**
     * 锁住玩家行并读出等级与经验。
     *
     * <p><b>必须加锁读</b>：普通读走的是事务快照，两个并发请求会各自读到同一个旧经验，
     * 然后各自「加经验 + 升级」，后写的把先写的覆盖掉——经验凭空少一截、等级还上不去。
     * {@code FOR UPDATE} 让同一玩家的并发发经验排队，第二个拿到的是第一个提交后的值。
     */
    private PlayerRow lockPlayer(long playerId) {
        List<Map<String, Object>> rows = jdbc.queryForList(
                "SELECT level, exp FROM player WHERE id = ? FOR UPDATE", playerId);
        if (rows.isEmpty()) {
            throw new BizException(ErrorCode.NOT_FOUND, "玩家不存在：" + playerId);
        }
        Map<String, Object> row = rows.get(0);
        int level = ((Number) row.get("level")).intValue();
        long exp = ((Number) row.get("exp")).longValue();
        return new PlayerRow(level, exp);
    }

    /** 玩家行里的等级与经验。 */
    private record PlayerRow(int level, long exp) {
    }
}
