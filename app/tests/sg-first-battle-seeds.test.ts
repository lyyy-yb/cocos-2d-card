/**
 * F04：首关教学的定量验收（合并版计划 §四 F04）。
 *
 * <p>口径：默认五将（balance.initialHeroIds）在同一条固定路线（涿郡 Boss 格 = 张角）
 * 上换 20 个固定种子各打一场，四组对照：
 *
 * - 手动：攒着带打断的大招，等蓄力快放出来时排进去 —— 相当于玩家「一次有效打断」。
 *   计划目标：20 场里至少 18 场胜。
 * - 全自动：一发指令都不发 —— 验证无需手点也能通关。
 * - 改动阵容：默认五将里换两名酒馆高资质（保留关羽，他是唯一的打断源）。
 * - 强队无打断：纯酒馆高资质六人（没有打断技），用来确认首关不堵成长线。
 *
 * <p>另外量一条真实路线：默认五将从新档一路打到 boss，记录 boss 战结果与到战时的等级。
 * 固定路线 + 换种子 = 换一次抽签，阵容、敌人、路线都固定。
 *
 * <p>测量结果写进 docs/evidence/testable-v1/first-battle-measurement.json，
 * 数字不留在对话里。
 *
 * <p>口径（2026-12-07 拍板）：教学战（首发五将 vs 张角）的蓄力技「太平道·呼风」额外加
 * 60 点固定伤害，「不打断就过不了首关教学战」，打断则稳赢；换过人的队伍打的是正常数值的
 * 张角（22000/80），蓄力威力不变，成长线不受影响。口径、数值、实测与回退值见
 * docs/2026-12-07-F04-首关打断口径定案-plan.md。
 *
 * <p>另记一档「无打断源的成长线队伍」（把关羽换成没有打断技的酒馆武将）：它打的是正常张角，
 * 实测 0/20 胜——已登记的死墙，本轮不修（同一份计划 §七），这里只把数字记进测量文件。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { bossBattleInit, config, newWorld, playBattleTraced, reopen, stepGrid } from './sg-testkit';
import type { ManualPolicy, World } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const OUT_PATH = join(ROOT, 'docs', 'evidence', 'testable-v1', 'first-battle-measurement.json');

/** 20 个固定种子：改一个就换一批抽签，报告里的数字别漂。 */
const SEEDS = Array.from({ length: 20 }, (_, i) => 1000 + i * 37);

interface Trial {
    seed: number;
    outcome: string;
    interrupts: number;
    /** Boss 蓄力技真正放出去的次数：蓄力没被打断就会开火，是「打断有没有牙齿」的直接指标 */
    releases: number;
    /** 战斗结束时的我方剩余总血量（千分比） */
    hpPermille: number;
    manualCasts: number;
    /** 战斗结束时的场景：回合数、剩余血量，用来判断是打不死还是活不下来 */
    detail: string;
}

type Squad = 'initial' | 'recruited' | 'initialLeveled' | 'mixed';

function sweep(policy: ManualPolicy, squad: Squad, level?: number): Trial[] {
    return SEEDS.map((seed) => {
        const init = bossBattleInit('map-01', newWorld({ unlockAllMaps: true }), squad, level);
        init.seed = seed;
        const played = playBattleTraced(init, policy);
        return {
            seed,
            outcome: played.summary.outcome,
            interrupts: played.events.filter((e) => e.type === 'chargeInterrupt').length,
            releases: played.events.filter((e) => e.type === 'chargeRelease').length,
            hpPermille: played.summary.allyHpPermille,
            manualCasts: played.timeline.length,
            detail: `回合${played.summary.rounds} 我方存活${played.summary.allyAlive} 我方血量${played.summary.allyHpPermille}‰`,
        };
    });
}

/**
 * 用默认五将（不招募、不升级城池）从新档走完涿郡，记录每一场战斗与 boss 战结果。
 *
 * <p>这是「玩家实际会遇到什么」的测量：默认五将打的每一场普通战都会给经验，
 * 到 boss 时等级已经不是开局那一档，所以先量这条路线，再谈首关难度。
 */
function playMapWithDefaults(mapId = 'map-01', maxSteps = 600): {
    steps: number;
    battles: number;
    losses: number;
    cleared: boolean;
    boss: string | null;
    bossLevel: number;
    settlementKeys: string[];
} {
    const world: World = newWorld();
    let steps = 0;
    let battles = 0;
    let losses = 0;
    let boss: string | null = null;
    let bossLevel = 0;
    const settlementKeys: string[] = [];
    while (steps < maxSteps) {
        steps += 1;
        const session = world.session;
        if (!session.state.expedition) {
            if (session.state.maps[mapId].firstCleared) break;
            if (!session.state.maps[mapId].unlocked) break;
            const started = session.startExpedition(mapId);
            if (!started.ok) {
                world.advanceClock(30 * 60 * 1000);
                continue;
            }
        }
        const move = stepGrid(session, 'auto');
        if (move.kind === 'battle') {
            battles += 1;
            if (move.settlementKey) settlementKeys.push(move.settlementKey);
            if (move.outcome !== 'win') losses += 1;
            const levels = Object.values(session.state.heroes)
                .filter((h) => session.state.formation.includes(h.uid))
                .map((h) => h.level);
            if (move.battleInit?.enemies.some(e => e.uid.startsWith('e0190:'))) {
                boss = move.outcome ?? 'unknown';
                bossLevel = levels.length > 0 ? Math.max(...levels) : 0;
            }
        } else if (move.kind === 'retreat' || move.kind === 'blocked') {
            world.advanceClock(30 * 60 * 1000);
        }
    }
    return {
        steps,
        battles,
        losses,
        cleared: world.session.state.maps[mapId].firstCleared,
        boss,
        bossLevel,
        settlementKeys: settlementKeys.slice(-8),
    };
}

function summarize(trials: Trial[]): {
    wins: number;
    total: number;
    withInterrupt: number;
    chargeReleases: number;
    hpAvg: number;
    withCast: number;
    lossSeeds: number[];
    outcomes: Record<string, number>;
    sampleDetail: string;
} {
    const outcomes: Record<string, number> = {};
    for (const t of trials) outcomes[t.outcome] = (outcomes[t.outcome] ?? 0) + 1;
    return {
        wins: trials.filter((t) => t.outcome === 'win').length,
        total: trials.length,
        withInterrupt: trials.filter((t) => t.interrupts > 0).length,
        chargeReleases: trials.reduce((sum, t) => sum + t.releases, 0),
        hpAvg: trials.length === 0 ? 0
            : Math.round(trials.reduce((sum, t) => sum + t.hpPermille, 0) / trials.length),
        withCast: trials.filter((t) => t.manualCasts > 0).length,
        lossSeeds: trials.filter((t) => t.outcome !== 'win').map((t) => t.seed),
        outcomes,
        sampleDetail: trials[0] ? trials[0].detail : '',
    };
}

describe('F04 · 首关教学测量', () => {
    it('写出测量结果（默认五将 / 全自动 / 推荐等级 / 改阵容 / 强队 / 真实路线）', () => {
        const payload = {
            map: 'map-01',
            boss: '张角',
            seeds: SEEDS,
            target: '默认五将零指令 20/20 胜',
            bossHpInConfig: config.enemies.find((e) => e.id === 'e0190')?.stats.hp ?? 0,
            bossInBattle: bossBattleInit('map-01', newWorld({ unlockAllMaps: true }), 'initial')
                .enemies.map((u) => `${u.name}:hp${u.stats.hp}:atk${u.stats.atk}`),
            defaultFiveManual: summarize(sweep('manual', 'initial')),
            defaultFiveAuto: summarize(sweep('auto', 'initial')),
            defaultFiveAtRecommendedLevel: summarize(sweep('manual', 'initialLeveled')),
            defaultFiveAtRecommendedLevelAuto: summarize(sweep('auto', 'initialLeveled')),
            defaultFiveLv3Manual: summarize(sweep('manual', 'initial', 3)),
            defaultFiveLv3Auto: summarize(sweep('auto', 'initial', 3)),
            mixedSquadManual: summarize(sweep('manual', 'mixed')),
            recruitedSquadManual: summarize(sweep('manual', 'recruited')),
            // 死墙档：队伍里没有打断源时打首图 boss。此前是 0/20（教学特判只对「正好是首发五人」
            // 生效，换了阵容就撞上给成型队伍调的 22000 血张角），教学范围放宽后必须能过。
            noInterruptSquadManual: summarize(sweep('manual', 'noInterrupt')),
            noInterruptSquadManualLv1: summarize(sweep('manual', 'noInterrupt', 1)),
            routeWithDefaults: playMapWithDefaults(),
        };
        mkdirSync(dirname(OUT_PATH), { recursive: true });
        writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
        expect(existsSync(OUT_PATH)).toBe(true);
        expect(payload.defaultFiveManual.total).toBe(20);
        expect(payload.routeWithDefaults).toMatchObject({cleared:true, boss:'win', losses:0});
    });

    it('首发五人零指令过关，关闭技能也不要求破招', () => {
        const auto = sweep('auto', 'initial');
        expect(auto.every(t => t.outcome === 'win' && !t.manualCasts && t.interrupts > 0)).toBe(true);
        for (const seed of SEEDS) {
            const init = bossBattleInit('map-01', newWorld(), 'initial');
            init.seed = seed;
            for (const a of init.allies) a.autoModeDefault = false;
            const run = playBattleTraced(init, 'auto');
            expect(run.events.some(e => e.type === 'chargeInterrupt')).toBe(false);
            expect(run.summary.outcome).toBe('win');
        }
    });

    it('强队不打断也能过：首关不堵成长线', () => {
        const trials = sweep('manual', 'recruited');
        const wins = trials.filter((t) => t.outcome === 'win').length;
        expect(wins, '换成更强的队伍后连张角都打不动，成长线被首关堵死').toBeGreaterThanOrEqual(18);
    });

    // 2026-12-05：首图 boss 格只带张角（教学战一对一），默认五将一次有效打断后 20/20 胜。
    it('默认五将一次有效打断后至少 18 场胜', () => {
        const trials = sweep('manual', 'initial');
        const wins = trials.filter((t) => t.outcome === 'win').length;
        expect(wins, '默认五将一次有效打断后仍不足 18/20 胜，首关教学数值没守住').toBeGreaterThanOrEqual(18);
    });

    it('改动阵容（保留关羽，换两名酒馆高资质）后是正常难度：应当稳赢', () => {
        const trials = sweep('manual', 'mixed');
        const wins = trials.filter((t) => t.outcome === 'win').length;
        expect(wins, '改动阵容后打首关还不能稳赢').toBeGreaterThanOrEqual(18);
    });

    // 教学专属的蓄力威力必须只落在教学战上：首通后（首图标成已首通）张角是配置里的
    // 22000/80，它的蓄力技不该带 flat。这条直接查装配出来的技能，不靠血量之类的间接指标。
    it('张角首通前后均无教学额外群伤', () => {
        const teaching = bossBattleInit('map-01', newWorld({ unlockAllMaps: true }), 'initial');
        const cleared = newWorld({ unlockAllMaps: true });
        const envelope = JSON.parse(cleared.storage.get('sgcity.save.main')!);
        envelope.state.maps['map-01'].firstCleared = true;
        cleared.storage.set('sgcity.save.main', JSON.stringify(envelope));
        // 必须重开会话：startExpedition 会把会话里的旧状态写回存档，把 firstCleared 覆盖掉。
        cleared.session = reopen(cleared);
        const afterClear = bossBattleInit('map-01', cleared, 'initial');
        const flatOf = (init: ReturnType<typeof bossBattleInit>): number => {
            const spec = init.enemies[0].skills.find((s) => s.charge);
            const effect = spec?.effects.find((e) => e.type === 'aoeDamage');
            return effect && 'flat' in effect ? (effect.flat ?? 0) : 0;
        };
        expect(flatOf(teaching)).toBe(0);
        expect(flatOf(afterClear), '教学专属的蓄力威力漏到了首通后的张角身上，成长线被堵死').toBe(0);
    });

    // 死墙回归：队伍里没有打断源时，打首图 boss 也必须打得过。
    // 之前这一档是 0/20 —— 教学战的特判只对「正好是首发五人」生效，换了阵容就撞上
    // 22000 血的张角（那是给成型队伍调的数值），第一关变成死墙。
    // 根因与修法见 docs/2026-12-07-首图boss教学范围与死墙修复-plan.md。
    it('没有打断源的队伍打首图 Boss 也能赢：首关不能因为换阵容变成死墙', () => {
        const trials = sweep('manual', 'noInterrupt');
        const wins = trials.filter((t) => t.outcome === 'win').length;
        expect(wins, '没有打断源的队伍打不过首图 Boss，首关成了死墙').toBeGreaterThanOrEqual(18);
    });

    // 最弱的组合（换掉主力输出 + 一点进度都没有）也必须能过：这一档在致命蓄力生效时会被打死。
    it('最弱队伍在零进度时也打得过首图 Boss', () => {
        const trials = sweep('manual', 'noInterrupt', 1);
        const wins = trials.filter((t) => t.outcome === 'win').length;
        expect(wins, '最弱队伍零进度就打不过首关，首关成了死墙').toBeGreaterThanOrEqual(18);
    });

    it('推荐等级也可零指令通过', () => {
        expect(sweep('auto', 'initialLeveled').filter(t => t.outcome === 'win')).toHaveLength(20);
    });

    it('三级自动应对张角蓄力，保留与手动相当的生命', () => {
        const manual = summarize(sweep('manual', 'initial', 3));
        const auto = summarize(sweep('auto', 'initial', 3));
        expect(auto.hpAvg).toBeGreaterThanOrEqual(manual.hpAvg);
    });
});
