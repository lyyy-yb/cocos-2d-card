package com.game.wave1;

import com.game.biz.TaskService;
import com.game.common.BizException;
import com.game.common.ErrorCode;
import com.game.config.TaskDef;
import com.game.wave1.signin.SigninService;
import java.util.Set;
import java.util.TreeSet;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Component;

/**
 * 波 1「条件 → 进度」的唯一映射：每日任务（{@code daily-task.json}）与成就
 * （{@code achievement.json}）的 {@code cond} 列都从这里查进度。
 *
 * <p>内容线权威表的 {@code cond} 复用 {@link TaskDef#CONDS} 口径
 * （{@code LORD_LEVEL / POWER / CLEAR_STAGE / SWEEP / GACHA_DRAWS / LINEUP_SIZE / IDLE_CLAIM}），
 * 所以进度 SQL 也只认一份——{@link TaskService#progress(long, String, int)}，
 * 与主线任务逐字节同一条查询。这里只做两件事：校验 cond 是否认识、
 * 以及表外的 {@code SIGNIN}（今日是否已签到，真相只在 {@code signin_record}）。
 *
 * <p>内容线写了表外的条件要在调用时炸出来（{@code CONFIG_VERSION_MISMATCH}），
 * 而不是静默当 0——静默 0 的表现是「这条任务永远完不成」，上线后极难定位。
 *
 * <h3>SIGNIN 在两处的窗口不同（刻意，不是漂移）</h3>
 *
 * <p>{@link #SIGNIN} 这个条件在两处出现，判据不同：
 * <ul>
 *   <li><b>每日任务</b>：走 {@link com.game.wave1.daily.DailyTaskProgress}，
 *       按<b>周期窗口</b>判（{@code sign_date >= 周期起点}）。
 *       每日任务的每一条 cond 都是「本周期内」的语义，
 *       而每日任务的周期按 05:00 切、签到面板按自然日历，两边不对齐就会算出一个错答案。</li>
 *   <li><b>成就</b>：走本类，按<b>自然日今天</b>判（{@code signin_record.last_day}）。
 *       成就是终身累计口径，没有「本周期」这个概念。</li>
 * </ul>
 * 本类这一支<b>只服务成就</b>；当前权威表里两条都没有 SIGNIN 条件，
 * 映射先留着，内容线随时可以加。
 */
@Component
@Profile("!local")
public class Wave1Progress {

    /** 今日是否已签到（每日任务用）。 */
    public static final String SIGNIN = "SIGNIN";

    /** 支持的全部条件：TaskDef.CONDS + SIGNIN。 */
    public static final Set<String> CONDS;

    static {
        Set<String> all = new TreeSet<>(TaskDef.CONDS);
        all.add(SIGNIN);
        CONDS = Set.copyOf(all);
    }

    private final TaskService tasks;
    private final SigninService signin;

    public Wave1Progress(TaskService tasks, SigninService signin) {
        this.tasks = tasks;
        this.signin = signin;
    }

    /**
     * 某个条件的当前进度。
     *
     * @param playerId 玩家
     * @param cond     条件名，见 {@link #CONDS}
     * @param target   条件对象：{@code CLEAR_STAGE} 填关卡 id，其它条件填 0
     * @param source   报错时的来源描述（如 "achievement.json 第 7 行"），让人一眼看出是哪张表哪行写错
     * @return 当前进度值
     */
    public long of(long playerId, String cond, int target, String source) {
        if (SIGNIN.equals(cond)) {
            return signin.signedToday(playerId) ? 1L : 0L;
        }
        if (cond == null || !TaskDef.CONDS.contains(cond)) {
            throw new BizException(ErrorCode.CONFIG_VERSION_MISMATCH,
                    source + " 的进度条件不认识：" + cond + "（支持 " + CONDS + "）");
        }
        return tasks.progress(playerId, cond, target);
    }
}
