/**
 * 数值测量脚本（sg2c-2）：真实表 + 真实引擎，不写死具体数值，全部从表读取。
 * 输出三张测量表：节点时长、三个 Boss 各自动 12 次、全程通关画像。
 * 断言只钉住方向性性质；报告里的具体数字以 console 输出为准。
 */
import { describe, expect, it } from 'vitest';
import type { BattleCommand, BattleEvent, BattleInit } from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { asLinearExpedition, config, newWorld, playBattle, playBattleTraced, reopen } from './sg-testkit';
import type { ManualPolicy, World } from './sg-testkit';

const MAIN = 'sgcity.save.main';

interface Saved {
    state: {
        heroes: Record<string, { uid: string; heroId: string; level: number; exp: number; promotion: number; equipment: Record<string, string> }>;
        items: Record<string, { uid: string; blueprintId: string; enhanceLevel: number }>;
        maps: Record<string, { unlocked: boolean }>;
        [key: string]: unknown;
    };
    [key: string]: unknown;
}

function saved(world: World): Saved {
    return JSON.parse(world.storage.get(MAIN)!) as Saved;
}

function put(world: World, value: Saved): World {
    world.storage.set(MAIN, JSON.stringify(value));
    world.session = reopen(world);
    return world;
}

/**
 * 把队伍设到推荐状态。
 *
 * <p>开局四人按总表 §1.4 是低起点三流（周仓/廖化/王平/吴普），
 * 数值测量不该再用这四个人裸打推荐关卡。这里模拟玩家已经完成首轮招募：
 * 队伍里加入可招募的高档武将，再把全员设到推荐等级。
 */
function withProgress(mapId: string, options: { level?: number; forged?: boolean } = {}): World {
    const world = newWorld({ unlockAllMaps: true });
    const envelope = saved(world);
    // 读档对账会按解锁条件重算 unlocked，所以这里同时满足前置条件：
    // 前面的图首通 + 工坊 2 级，这样重开后三张图仍然可进。
    for (const id of Object.keys(envelope.state.maps)) envelope.state.maps[id].firstCleared = true;
    envelope.state.buildings.workshop = 2;
    const map = config.maps.find((m) => m.id === mapId)!;
    // 测量脚本用满级酒馆抽样：开局低、高档武将需要升级酒馆才能进池。
    envelope.state.buildings.tavern = 5;
    // 模拟首轮招募后的六人队：保留赠送的封神关羽（首图打断教学），
    // 其余位置用满级酒馆可招到的高档武将填满。
    const initial = config.balance.initialHeroIds
        .map((id) => config.heroes.find((h) => h.id === id))
        .filter((h) => h && (h.aptitudeTier ?? 1) >= 4)
        .map((h) => `hero:${h!.id}`);
    const recruits = config.heroes
        .filter((h) => h.acquire === 'tavern')
        .filter((h) => (h.requiredTavernLevel ?? 1) <= (envelope.state.buildings.tavern ?? 1))
        .sort((a, b) => (b.aptitudeTier ?? 1) - (a.aptitudeTier ?? 1))
        .slice(0, config.balance.maxFormation - initial.length);
    for (const hero of recruits) {
        const uid = `hero:${hero.id}`;
        envelope.state.heroes[uid] = {
            uid, heroId: hero.id, level: options.level ?? 1, exp: 0, promotion: 0, equipment: {}, injured: 0,
        };
    }
    envelope.state.formation = [...initial, ...recruits.map((h) => `hero:${h.id}`)].slice(0, config.balance.maxFormation);
    // 领域层用 formation 镜像活动方案；只改 formation 不改 squads，读档会被对账覆盖回开局四人。
    envelope.state.squads[0].slots = envelope.state.formation.slice();
    if (options.level !== undefined) {
        for (const hero of Object.values(envelope.state.heroes)) {
            hero.level = options.level;
            hero.exp = 0;
        }
    }
    if (options.forged) {
        let seq = 1;
        // 保持原测量清单（涿郡散件与白蓝套装），不让配方来源调整删掉已穿装备。
        for (const blueprint of config.equipment.filter((e) => e.sourceMapId === 'map-01' || (e.quality === 2 && e.setId))) {
            const uid = `item:measure${seq++}`;
            envelope.state.items[uid] = { uid, blueprintId: blueprint.id, enhanceLevel: 0 };
            const wearer = Object.values(envelope.state.heroes).find((h) => !h.equipment[blueprint.slot]);
            if (wearer) wearer.equipment[blueprint.slot] = uid;
        }
    }
    return put(world, envelope);
}

/** 直接把远征挪到 Boss 节点，只打 Boss，不重复前面的探索。 */
function bossBattle(mapId: string, policy: ManualPolicy, level?: number, forged = false) {
    const world = withProgress(mapId, { level, forged });
    const map = config.maps.find((m) => m.id === mapId)!;
    world.session.startExpedition(mapId);
    const envelope = saved(world);
    envelope.state.expedition.nextNodeIndex = map.nodes.length - 1;
    world.storage.set(MAIN, JSON.stringify(envelope));
    asLinearExpedition(world);
    const advance = world.session.advanceNode();
    if (!advance.ok || !advance.value.settlementKey) throw new Error(`无法进入 ${mapId} 的 Boss：${JSON.stringify(advance)}`);
    const init = world.session.nodeBattle()!;
    return playBattle(init, policy);
}

/** 每个战斗节点在推荐等级下的真实时长。 */
function nodeDurations(mapId: string) {
    const recommended = config.maps.find((m) => m.id === mapId)!.recommendedLevel;
    // 终局图的推荐口径包含第一轮锻造装备（任务书数值目标）。
    const world = withProgress(mapId, { level: recommended, forged: recommended >= 12 });
    const map = config.maps.find((m) => m.id === mapId)!;
    world.session.startExpedition(mapId);
    asLinearExpedition(world);
    const rows: Array<{ node: string; kind: string; seconds: number; outcome: string; manuals: number }> = [];
    for (let guard = 0; guard < map.nodes.length + 3; guard += 1) {
        const advance = world.session.advanceNode();
        if (!advance.ok) break;
        if (advance.value.settlementKey) {
            const init = world.session.nodeBattle()!;
            const played = playBattle(init, 'manual');
            world.session.settleBattle(advance.value.settlementKey, played.summary, played.timeline);
            rows.push({
                node: advance.value.nodeId, kind: advance.value.kind,
                seconds: Math.round(played.summary.ticks / config.balance.tickRate * 10) / 10,
                outcome: played.summary.outcome, manuals: played.timeline.length,
            });
        } else if (advance.value.eventId) {
            const event = config.events.find((e) => e.id === advance.value.eventId)!;
            const free = event.options.find((o) => Object.keys(o.cost).length === 0) ?? event.options[0];
            world.session.chooseEventOption(free.id);
        } else if (advance.value.completed) {
            continue; // 宝箱节点直接结算，继续推进
        } else break;
    }
    return rows;
}

/** Boss 机制是否真的出现：从事件流里找蓄力、打断、点名、阶段与范围技。 */
function mechanisms(mapId: string, policy: ManualPolicy) {
    const map = config.maps.find((m) => m.id === mapId)!;
    // 机制看的是推荐打法：终局 Boss 在 1 级阵容下可能还没进二阶段就把人打光了。
    const initWorld = withProgress(mapId, {
        level: map.recommendedLevel,
        forged: map.recommendedLevel >= 12,
    });
    initWorld.session.startExpedition(mapId);
    const envelope = saved(initWorld);
    envelope.state.expedition.nextNodeIndex = map.nodes.length - 1;
    initWorld.storage.set(MAIN, JSON.stringify(envelope));
    asLinearExpedition(initWorld);
    const ready = initWorld;
    ready.session.advanceNode();
    const init = ready.session.nodeBattle()!;
    // 一条实现跑两遍是同源的：ticks 与事件流必须来自同一条时间线，否则「机制出现了」
    // 和「打了多久」对不上号，读表的人会以为手动策略只改了时长。
    const played = playBattleTraced(init, policy);
    const events = played.events;
    const count = (type: BattleEvent['type']) => events.filter((e) => e.type === type).length;
    const casts = (skillId: string) => events.filter((e) => e.type === 'skill'
        && (e.data as { skillId?: string } | undefined)?.skillId === skillId).length;
    // 蓄力技发的是 chargeStart + chargeRelease，不是普通 skill 事件。
    const aoeSkillIds = new Set(['skill-e0190-charge', 'skill-e0390-phase', 'skill-e0390-fire']);
    const aoeCharges = events.filter((e) => e.type === 'chargeStart'
        && aoeSkillIds.has((e.data as { skillId?: string } | undefined)?.skillId ?? '')).length;
    return {
        ticks: played.summary.ticks,
        timeline: played.timeline.length,
        events: events.length,
        chargeStart: count('chargeStart'),
        chargeInterrupt: count('chargeInterrupt'),
        chargeRelease: count('chargeRelease'),
        phase: count('phase'),
        mark: casts('skill-e0290-mark'),
        aoe: aoeCharges,
    };
}

describe('sg2c-2 · 数值测量表', () => {
    /**
     * Q1 后伤员不再参战：路上倒地的人先用草药治（关羽优先，一次打断靠他），
     * 治不起就带伤停战——阈值如实反映涿郡一路的恢复经济。
     */
    function healBestEffort(session: ReturnType<typeof newWorld>['session'], priorityUid: string): void {
        for (const uid of [priorityUid, ...Object.keys(session.state.heroes).filter((k) => k !== priorityUid)]) {
            const layers = session.state.heroes[uid]?.injured || 0;
            for (let k = 0; k < layers; k += 1) {
                // recoverHero 成功会替换 session.state，每轮重读当前状态，别拿旧引用循环。
                if (!session.recoverHero(uid).ok) return;
            }
        }
    }

    it('涿郡网格首通：默认五将沿绕行路线一次打断拿下张角（Q1 后口径）', () => {
        // Q1 后默认五将每场仗约放倒 2 人，旧路线硬闯 (4,7)（3 敌遭遇战）的草药消耗
        // 恢复经济补不上（20/20 种子全灭）。改走绕行路线直取 (6,7) 草药格；
        // 20 种子实测 17 个能健康走到张角并完成打断，阈值留 1 种子缓冲，
        // 再往下掉说明首图恢复经济被调坏（2026-12-16 Q1 复测数据）。
        const route = [
            [0, 10], [0, 9], [1, 9], [2, 9], [3, 9], [4, 9], [4, 8], [5, 8], [5, 7],
            [6, 7], [6, 6], [6, 5], [6, 4], [7, 4], [7, 3], [7, 2], [7, 1], [8, 1], [8, 0],
        ];
        let wins = 0;
        let reached = 0;
        for (let i = 0; i < 20; i += 1) {
            const { session } = newWorld({ startNow: 1764547200000 + 1000 * i });
            expect(session.startExpedition('map-01').ok).toBe(true);
            for (const [x, y] of route) {
                const step = session.moveTo(x, y);
                expect(step.ok, `种子 ${i}，格 ${x},${y}`).toBe(true);
                if (!step.ok) break;
                if (step.value.eventId) {
                    const event = config.events.find((row) => row.id === step.value.eventId)!;
                    expect(event.options.some((option) => session.chooseEventOption(option.id).ok)).toBe(true);
                }
                if (!step.value.settlementKey) continue;
                const init = session.nodeBattle()!;
                if (step.value.kind !== 'boss') {
                    const { summary, timeline } = playBattle(init, 'manual');
                    expect(summary.outcome).toBe('win');
                    expect(session.settleBattle(step.value.settlementKey, summary, timeline).ok).toBe(true);
                    healBestEffort(session, 'hero:h10001');
                    continue;
                }
                // Boss 战只有关羽健康才测打断契约；治不起的种子如实计失败，由阈值暴露恢复经济。
                const guanyuState = session.state.heroes['hero:h10001'];
                if (!guanyuState || (guanyuState.injured || 0) > 0) break;
                reached += 1;
                const battle = battleEngine.createSession(init);
                const guanyu = init.allies.find((unit) => unit.name === '关羽')!;
                const zhangjiao = init.enemies.find((unit) => unit.name === '张角')!;
                const skill = guanyu.skills.find((row) => row.effects.some((effect) => effect.type === 'interruptCharge'))!;
                let interrupted = false;
                while (!battle.over) {
                    battle.advance(1);
                    if (interrupted || !battle.view().units.find((unit) => unit.uid === zhangjiao.uid)?.charge) continue;
                    expect(battle.command({ uid: guanyu.uid, skillId: skill.id, targetUids: [zhangjiao.uid], immediate: true }).ok)
                        .toBe(true);
                    interrupted = !battle.view().units.find((unit) => unit.uid === zhangjiao.uid)?.charge;
                    expect(interrupted).toBe(true);
                }
                expect(interrupted).toBe(true);
                if (battle.summary?.outcome === 'win') wins += 1;
            }
        }
        expect(reached).toBeGreaterThanOrEqual(16);
        expect(wins).toBeGreaterThanOrEqual(16);
    });

    it('推荐等级下每个战斗节点的时长与操作次数', () => {
        const rows = config.maps.map((map) => ({ map: map.id, level: map.recommendedLevel, nodes: nodeDurations(map.id) }));
        console.log('[测量表 1 · 节点时长]', JSON.stringify(rows));
        expect(rows.length).toBe(config.maps.length);
        expect(rows.every((r) => r.nodes.length > 0)).toBe(true);
        // 推荐等级 + 正常操作必须能打过每个节点（性质，不钉具体时长）。
        for (const row of rows) for (const node of row.nodes) expect(node.outcome, `${row.map} ${node.node}`).toBe('win');
    });

    it('三个 Boss 初始阵容全自动各打 12 次的胜场数', () => {
        const rows = config.maps.map((map) => {
            let wins = 0;
            let ticks = 0;
            for (let i = 0; i < 12; i += 1) {
                const played = bossBattle(map.id, 'auto');
                if (played.summary.outcome === 'win') wins += 1;
                ticks += played.summary.ticks;
            }
            return { boss: map.bossEnemyId, wins, of: 12, avgSeconds: Math.round(ticks / 12 / config.balance.tickRate * 10) / 10 };
        });
        console.log('[测量表 2 · Boss 自动胜场]', JSON.stringify(rows));
        expect(rows).toHaveLength(config.maps.length);
        // 这一行量的不是教学战：测量脚本把三张图都标成已首通，走的是正常数值的张角（22000/80），
        // 队伍是「关羽 + 五名满级酒馆高资质」。教学战（首发五将 vs 张角）的口径在
        // sg-first-battle-seeds.test.ts 里单独立着：那里钉的是「不打断打不过、打断稳赢」。
        // 正常难度上成长与手动操作仍要有意义，所以第二张图起的 Boss 保持「全自动 ≤1 胜」。
        for (const row of rows) {
            if (row.boss === 'e0190') continue;
            expect(row.wins, `${row.boss} 全自动胜场`).toBeLessThanOrEqual(1);
        }
        const tutorial = rows.find((row) => row.boss === 'e0190')!;
        expect(tutorial.wins, '教学队伍连首图 Boss 都赢不了，首关过不去').toBeGreaterThanOrEqual(10);
    });

    it('Boss 机制在实战里出现，手动操作能改变结果', () => {
        const rows = config.maps.map((map) => ({
            boss: map.bossEnemyId,
            auto: mechanisms(map.id, 'auto'),
            manual: mechanisms(map.id, 'manual'),
        }));
        console.log('[测量表 3 · Boss 机制]', JSON.stringify(rows));
        for (const row of rows) {
            expect(row.manual.events).toBeGreaterThan(0);
            expect(row.manual.timeline, `${row.boss} 一场手动技都没放出来`).toBeGreaterThan(0);
        }
        const byBoss = Object.fromEntries(rows.map((r) => [r.boss, r.manual]));
        expect(byBoss.e0190.chargeStart, '张角要真的进入蓄力').toBeGreaterThan(0);
        expect(byBoss.e0190.chargeInterrupt, '关羽的打断要真的命中张角蓄力').toBeGreaterThan(0);
        expect(byBoss.e0290.mark, '华雄要点名').toBeGreaterThan(0);
        expect(byBoss.e0390.phase, '周瑜要切阶段').toBeGreaterThan(0);
        expect(byBoss.e0390.aoe, '周瑜的范围技要真的释放').toBeGreaterThan(0);
        // 打断的方向性（sg4c-8）：带打断的大招只有「攒着等读条」才打得出来。
        // 全自动一次都不该有；手动必须真的打断过终局 Boss 的蓄力，否则「排入大招打断蓄力」
        // 这条策略等于没写——只是把技能从头到尾一律按掉。
        for (const row of rows) {
            expect(row.auto.chargeInterrupt, `${row.boss} 全自动也打断了蓄力`).toBe(0);
        }
        expect(byBoss.e0390.chargeInterrupt, '周瑜的蓄力一次都没被打断').toBeGreaterThan(0);
        expect(byBoss.e0390.chargeRelease, '周瑜的蓄力一次都没被打断').toBeLessThan(byBoss.e0390.chargeStart);
    });
});

