/**
 * F04：首关教学的定量验收（合并版计划 §四 F04）。
 *
 * <p>口径：默认五将（balance.initialHeroIds）在同一条固定路线（涿郡 Boss 格 = 张角）
 * 上换 20 个固定种子各打一场，四组对照：
 *
 * - 手动：攒着带打断的大招，等蓄力快放出来时排进去 —— 相当于玩家「一次有效打断」。
 *   计划目标：20 场里至少 18 场胜。
 * - 全自动：一发指令都不发 —— 用来证明「不打断就过不了」。
 * - 改动阵容：默认五将里换两名酒馆高资质（保留关羽，他是唯一的打断源）。
 * - 强队无打断：纯酒馆高资质六人（没有打断技），用来确认首关不堵成长线。
 *
 * <p>另外量一条真实路线：默认五将从新档一路打到 boss，记录 boss 战结果与到战时的等级。
 * 固定路线 + 换种子 = 换一次抽签，阵容、敌人、路线都固定。
 *
 * <p>测量结果写进 docs/evidence/testable-v1/first-battle-measurement.json，
 * 数字不留在对话里。
 *
 * <p>当前状态（2026-12-05）：默认五将一次有效打断 20/20 胜（首图 boss 改一对一教学战后），
 * 这条已转正为普通断言；只剩「全自动也赢」一条没达标，用 it.fails 标记——蓄力技数值定案后
 * 它会翻绿，提醒改回 it。根因与候选修法见 docs/三国模拟城池-阶段0-1-基线与问题清单.md §三。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import { bossBattleInit, config, newWorld, playBattleTraced, stepGrid } from './sg-testkit';
import type { ManualPolicy, World } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const OUT_PATH = join(ROOT, 'docs', 'evidence', 'testable-v1', 'first-battle-measurement.json');

/** 20 个固定种子：改一个就换一批抽签，报告里的数字别漂。 */
const SEEDS = Array.from({ length: 20 }, (_, i) => 1000 + i * 37);

interface Trial {
    seed: number;
    outcome: string;
    interrupts: number;
    manualCasts: number;
    /** 战斗结束时的场景：回合数、剩余血量，用来判断是打不死还是活不下来 */
    detail: string;
}

type Squad = 'initial' | 'recruited' | 'initialLeveled' | 'mixed';

function sweep(policy: ManualPolicy, squad: Squad): Trial[] {
    return SEEDS.map((seed) => {
        const init = bossBattleInit('map-01', newWorld({ unlockAllMaps: true }), squad);
        init.seed = seed;
        const played = playBattleTraced(init, policy);
        return {
            seed,
            outcome: played.summary.outcome,
            interrupts: played.events.filter((e) => e.type === 'chargeInterrupt').length,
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
        const move = stepGrid(session, 'manual');
        if (move.kind === 'battle') {
            battles += 1;
            if (move.settlementKey) settlementKeys.push(move.settlementKey);
            if (move.outcome !== 'win') losses += 1;
            const levels = Object.values(session.state.heroes)
                .filter((h) => session.state.formation.includes(h.uid))
                .map((h) => h.level);
            if (move.settlementKey && move.settlementKey.includes('boss')) {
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
            target: '默认五将一次有效打断后至少 18/20 胜',
            bossHpInConfig: config.enemies.find((e) => e.id === 'e0190')?.stats.hp ?? 0,
            bossInBattle: bossBattleInit('map-01', newWorld({ unlockAllMaps: true }), 'initial')
                .enemies.map((u) => `${u.name}:hp${u.stats.hp}:atk${u.stats.atk}`),
            defaultFiveManual: summarize(sweep('manual', 'initial')),
            defaultFiveAuto: summarize(sweep('auto', 'initial')),
            defaultFiveAtRecommendedLevel: summarize(sweep('manual', 'initialLeveled')),
            mixedSquadManual: summarize(sweep('manual', 'mixed')),
            recruitedSquadManual: summarize(sweep('manual', 'recruited')),
            routeWithDefaults: playMapWithDefaults(),
        };
        mkdirSync(dirname(OUT_PATH), { recursive: true });
        writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
        expect(existsSync(OUT_PATH)).toBe(true);
        expect(payload.defaultFiveManual.total).toBe(20);
    });

    // 已知未达标：蓄力技「太平道·呼风」现在只造成 atk×420‰≈27 点，
    // 教学队伍不打断也能赢——「打断」目前没有牙齿。
    // 用 it.fails 标记：等蓄力技数值定案（或换别的教学机制）后这条会翻绿提醒改成 it。
    it.fails('全自动打不过张角：说明打断是有意义的操作（当前蓄力技不致命，待数值定案）', () => {
        const auto = sweep('auto', 'initial');
        const wins = auto.filter((t) => t.outcome === 'win').length;
        expect(wins, '全自动就赢了，首关的打断教学形同虚设').toBe(0);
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
});
