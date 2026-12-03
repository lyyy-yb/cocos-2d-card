/**
 * 无头机器人：用真实配置表、真实领域会话、真实战斗引擎、真实存档引擎，从新档把切片全程玩通。
 * 计划 §8 M2 的验收路径与 §9.1 的死局、重复发奖断言，只有在这条链上才真正落地。
 *
 * 机器人策略是“一个不抠细节的普通玩家”：能量够就按手动技，买得起就建设、招募、锻造、强化、进阶，
 * 打不过就撤退等生产。它不需要玩得好，只需要把每条命令都真实地走一遍。
 */
import { describe, expect, it } from 'vitest';
import { validateGameState } from '../assets/scripts/standalone/domain';
import type { GameSession, Result } from '../assets/scripts/standalone/domain';
import { config, expectOk, newWorld, playBattle, reopen, stepGrid } from './sg-testkit';
import type { ManualPolicy, World } from './sg-testkit';

const BUILD_ORDER = ['warehouse', 'tavern', 'manor', 'workshop'];
/** 同一节点连输这么多次就撤退，等一小时生产再来 */
const RETREAT_AFTER_LOSSES = 3;
const MAX_STEPS = 1000;

interface RunReport {
    steps: number;
    battles: number;
    losses: number;
    waits: number;
    waitedHours: number;
    restarts: number;
    eventStuck: number;
    forged: number;
    promoted: number;
    recruited: number;
    finalLevels: string[];
    lossMap: Record<string, number>;
}

function attempt<T>(result: Result<T>): boolean {
    return result.ok;
}

/** 不变量：任何一步之后都必须成立。 */
function checkInvariants(session: GameSession, where: string): void {
    const state = JSON.parse(JSON.stringify(session.state));
    expect(validateGameState(state), where).toBe(true);
    for (const [key, value] of Object.entries(state.resources)) {
        expect(Number.isInteger(value), `${where}: 资源 ${key} 不是整数`).toBe(true);
        expect(value as number, `${where}: 资源 ${key} 为负`).toBeGreaterThanOrEqual(0);
    }
    const equipped = new Set<string>();
    for (const hero of Object.values(state.heroes)) {
        for (const itemUid of Object.values(hero.equipment)) {
            if (!itemUid) continue;
            expect(equipped.has(itemUid), `${where}: 装备 ${itemUid} 被两人同时穿戴`).toBe(false);
            equipped.add(itemUid);
        }
    }
    expect(state.formation.filter((uid: string | null) => uid !== null).length, `${where}: 编队超过上限`)
        .toBeLessThanOrEqual(config.balance.maxFormation);
}

function play(policy: ManualPolicy, onStep?: (world: World, step: number) => void): RunReport {
    const world = newWorld();
    const report: RunReport = {
        steps: 0, battles: 0, losses: 0, waits: 0, waitedHours: 0, restarts: 0,
        eventStuck: 0, forged: 0, promoted: 0, recruited: 0, finalLevels: [], lossMap: {},
    };
    const lossesAtNode: Record<string, number> = {};
    let idleSteps = 0;
    for (let step = 0; step < MAX_STEPS; step += 1) {
        report.steps = step + 1;
        const session = world.session;
        const state = session.state;

        // —— 城池：收菜；先把“还锁着的图的解锁条件”补上，再按固定顺序把买得起的升级都点了 ——
        session.collectProduction();
        const lockedNeeds = config.maps
            .filter((m) => !session.state.maps[m.id].unlocked && m.unlock.buildingId)
            .map((m) => m.unlock.buildingId as string);
        for (const id of [...new Set([...lockedNeeds, ...BUILD_ORDER])]) session.upgradeBuilding(id);

        // —— 酒馆：买得起的都招，然后按战力重编 ——
        let recruited = false;
        for (const hero of config.heroes) {
            if (hero.acquire === 'tavern' && !state.heroes[`hero:${hero.id}`] && attempt(session.recruitHero(hero.id))) {
                recruited = true;
                report.recruited += 1;
            }
        }
        if (recruited) session.autoFormation();

        // —— 工坊：已解锁蓝图各锻一件并穿上，再各强化一次 ——
        for (const blueprintId of state.knownBlueprintIds) {
            const row = config.equipment.find((e) => e.id === blueprintId)!;
            if (Object.values(state.items).some((item) => item.blueprintId === blueprintId)) continue;
                // 20 级进阶需要 1 张蓝图；先留够进阶的份额，再拿多余蓝图打造。
                if (state.resources.blueprint < 1) continue;
            const forged = session.forge(blueprintId);
            if (!forged.ok) continue;
            report.forged += 1;
            const wearer = state.formation
                .map((uid) => (uid ? state.heroes[uid] : undefined))
                .find((hero) => hero && !hero.equipment[row.slot]);
            if (wearer) session.equipItem(wearer.uid, forged.value.uid);
        }
        for (const item of Object.values(state.items)) session.enhanceEquipment(item.uid);

        // —— 进阶：上阵英雄挨个试 ——
        for (const uid of state.formation) {
            if (uid && attempt(session.promoteHero(uid))) report.promoted += 1;
        }

        // —— 伤兵恢复（sg4c-8 适配：战斗引入重伤后必做）——
        // 重伤英雄不能出战。机器人按普通玩家的顺序处理：先换健康替补 → 有草药就治 → 治不起走应急救助。
        // 否则一场败仗之后队伍里全是伤兵，进程会卡在「没有可出战英雄」上——那不是玩法要求，是没适配。
        const hasHealthy = () => session.state.formation
            .some((uid) => uid && (session.state.heroes[uid].injured || 0) === 0);
        const healWounded = (): void => {
            for (const hero of Object.values(session.state.heroes)) {
                if ((hero.injured || 0) > 0) attempt(session.recoverHero(hero.uid));
            }
        };
        if (!hasHealthy()) session.autoFormation();
        healWounded();
        if (!hasHealthy()) {
            // 上阵位可能都是重伤替补，但仓库里还有健康板凳；前面已经 autoFormation 过，
            // 这里再兜一次底，让被治好的板凳真正上位。
            session.autoFormation();
        }
        if (!hasHealthy()) {
            // 没有健康英雄才走应急救助。只补足一名英雄本次恢复所需，
            // 所以必须立刻再治一轮，不能把「补了草药但还没治」的状态留到出征校验。
            if (attempt(session.emergencyRelief())) healWounded();
            session.autoFormation();
        }

        // —— 改一条规则（sg4c-8）：普攻目标改成「打后排」——
        // 手动技的打断效果按 currentTarget 结算，而 currentTarget 就是本方的集火指针，
        // 由普攻的选目标规则更新。不把规则改成 backEnemy，集火会落在一堆小兵身上，
        // 攒了半天的大招打不到正在读条的 Boss，打断永远为 0。
        for (const uid of state.formation) {
            const hero = uid ? state.heroes[uid] : undefined;
            if (!hero || hero.tactics) continue;
            const row = config.heroes.find((h) => h.id === hero.heroId);
            if (!row) continue;
            attempt(session.setTactics(hero.uid, { [row.basicSkillId]: { target: 'backEnemy' } }));
        }

        // —— 探索：打已解锁且没通过的最靠后那张图；三张图全通就收工 ——
        if (!session.state.expedition) {
            const target = config.maps
                .filter((m) => session.state.maps[m.id].unlocked && !session.state.maps[m.id].firstCleared)
                .sort((a, b) => b.order - a.order)[0];
            if (!target) {
                if (config.maps.filter((m) => m.order <= 3).every((m) => session.state.maps[m.id].firstCleared)) break;
                // 还有图没通但都锁着（例如要等工坊升级）：等半小时生产再来。太久没进展就是卡死。
                world.advanceClock(30 * 60 * 1000);
                report.waits += 1;
                report.waitedHours += 0.5;
                idleSteps += 1;
                if (idleSteps > 200) throw new Error(`卡死：等了 ${report.waitedHours} 小时仍没有可打的图`);
                continue;
            }
            idleSteps = 0;
            expectOk(session.startExpedition(target.id), `进入 ${target.id}`);
        }

        // 网格探索：一步一格地走（sg4c-9）。战斗、事件、扎营、回城都在这一步里处理。
        const move = stepGrid(session, policy);
        if (move.kind === 'battle') {
            report.battles += 1;
            if (move.outcome !== 'win') {
                report.losses += 1;
                const lossMapId = (move.settlementKey || '').split(':')[1] ?? 'unknown';
                report.lossMap[lossMapId] = (report.lossMap[lossMapId] || 0) + 1;
                lossesAtNode[move.settlementKey || 'unknown'] = (lossesAtNode[move.settlementKey || 'unknown'] || 0) + 1;
                if (lossesAtNode[move.settlementKey || 'unknown'] >= RETREAT_AFTER_LOSSES && session.state.expedition) {
                    session.retreat();
                    lossesAtNode[move.settlementKey || 'unknown'] = 0;
                }
                // 战败后总能拿到一些生产：粮草要攒、草药要攒，
                // 全队重伤被强制回城后这一段等待是重新出征的前提。
                world.advanceClock(60 * 60 * 1000);
                report.waits += 1;
                report.waitedHours += 1;
            }
        } else if (move.kind === 'retreat') {
            // 回城：粮草耗尽或事件卡住。等半小时生产再出发。
            world.advanceClock(30 * 60 * 1000);
            report.waits += 1;
            report.waitedHours += 0.5;
        } else if (move.kind === 'blocked') {
            // 走不动了：也算一次等待，防止死循环。
            world.advanceClock(30 * 60 * 1000);
            report.waits += 1;
            report.waitedHours += 0.5;
            idleSteps += 1;
            if (idleSteps > 200) throw new Error(`卡死：等了 ${report.waitedHours} 小时仍走不动`);
            continue;
        }

        checkInvariants(session, `第 ${step + 1} 步`);

        // 每 9 步重启一次：验证中途退出重开不丢状态、不卡流程
        if ((step + 1) % 9 === 0) {
            const before = JSON.parse(JSON.stringify(session.state));
            world.session = reopen(world);
            const after = JSON.parse(JSON.stringify(world.session.state));
            // 跨天时 createSession 会按基线「每日 00:00 自动刷新」重 roll 候选（groupNo 递增），
            // 这是合法的状态变化，不属于「重开丢状态」。仅在这种情况下排除酒馆的跨天刷新字段，
            // 其余状态仍然逐字段严格比较。
            if (after.tavern.groupNo !== before.tavern.groupNo) {
                expect(after.tavern.candidates.length, `第 ${step + 1} 步跨天刷新后候选数异常`).toBe(3);
                for (const k of ['candidates', 'groupNo', 'lastAutoRefreshDate', 'manualRefreshCount',
                    'pityCount', 'rngState', 'recruitedCandidateIds']) {
                    delete before.tavern[k];
                    delete after.tavern[k];
                }
            }
            expect(after, `第 ${step + 1} 步重启后状态变了`).toEqual(before);
            report.restarts += 1;
        }
        if (onStep) onStep(world, step);
    }
    report.finalLevels = Object.values(world.session.state.heroes)
        .filter((hero) => world.session.state.formation.includes(hero.uid))
        .map((hero) => `Lv${hero.level}+${hero.promotion}`);
    return report;
}

function allMapsCleared(world: World): boolean {
    // 这条门禁是核心切片（M7）的验收：只要求首轮三图。
    // M8 扩出来的后五张图属于内容量产，不在这条「无头机器人全程」断言范围内。
    return config.maps.filter((m) => m.order <= 3).every((m) => world.session.state.maps[m.id].firstCleared);
}

describe('集成 · 无头机器人从新档玩通切片全程', () => {
    it('真实表 + 真实引擎 + 真实存档：三张图全部首通，全程不违反不变量', () => {
        let lastWorld: World | null = null;
        const report = play('manual', (world) => { lastWorld = world; });
        const world = lastWorld!;
        // 跑完之后再看一眼最终状态
        checkInvariants(world.session, '收工');
        console.log('[无头机器人]', JSON.stringify(report), '资源', JSON.stringify(world.session.state.resources));
        const clearState: Record<string, boolean> = {};
        for (const m of config.maps) clearState[m.id] = world.session.state.maps[m.id].firstCleared;
        console.log('[无头机器人·地图]', JSON.stringify(clearState));
        expect(allMapsCleared(world)).toBe(true);
        expect(report.eventStuck, '有事件一个选项都选不起，玩家会卡在那里').toBe(0);
        expect(report.restarts).toBeGreaterThan(0);
        expect(report.battles).toBeGreaterThan(0);
    });

    // 4.0 切片把「格子里的随机战斗」变成主要阻力。全自动不打手动技，
    // 会在终局图反复受重伤；这是设计内的数值哨兵，不是进程卡死。
    // 这里只钉住「能一直推进、能重启、能反复打」；三图通关由上面的手动策略用例证明。
    it('全自动也能持续推进：说明进程本身不依赖任何手动操作', () => {
        let lastWorld: World | null = null;
        const report = play('auto', (world) => { lastWorld = world; });
        console.log('[无头机器人·全自动]', JSON.stringify(report));
        expect(report.battles).toBeGreaterThan(0);
        expect(report.restarts).toBeGreaterThan(0);
        expect(lastWorld!.session.state.maps['map-01'].firstCleared).toBe(true);
    });
});

/** 直接落到 Boss 格并开打；哨兵只检验 Boss 战本身，不走沿途的随机战斗。 */
function playBoss(
    mapId: string,
    policy: ManualPolicy,
    world: World = newWorld({ unlockAllMaps: true }),
    squad: 'initial' | 'recruited' = 'recruited',
) {
    const map = config.maps.find((m) => m.id === mapId)!;
    expectOk(world.session.startExpedition(mapId), `进入 ${mapId}`);
    const boss = map.grid!.cells.find((c) => c.type === 'boss')!;
    const KEY = 'sgcity.save.main';
    const envelope = JSON.parse(world.storage.get(KEY)!);
    if (squad === 'recruited') {
        // 低起点开局四人没有专属技，无法验证「手动技是否放得出」。
        // 数值哨兵要检查的是 Boss 打断教学，因此先把队伍换成已招募的高资质武将。
        const recruits = config.heroes
            .filter((h) => h.acquire === 'tavern' && (h.requiredTavernLevel ?? 1) <= 5)
            .sort((a, b) => (b.aptitudeTier ?? 1) - (a.aptitudeTier ?? 1))
            .slice(0, config.balance.maxFormation);
        for (const hero of recruits) {
            const uid = `hero:${hero.id}`;
            envelope.state.heroes[uid] = {
                uid, heroId: hero.id, level: map.recommendedLevel, exp: 0, promotion: 0, equipment: {}, injured: 0,
            };
        }
        envelope.state.squads[0].slots = recruits.map((h) => `hero:${h.id}`);
        envelope.state.formation = recruits.map((h) => `hero:${h.id}`);
    }
    const exp = envelope.state.expedition;
    exp.pos = { x: boss.x, y: boss.y + 1 };
    exp.visible = [`${boss.x},${boss.y + 1}`, `${boss.x},${boss.y}`];
    exp.rations = 60;
    world.storage.set(KEY, JSON.stringify(envelope));
    world.session = reopen(world);
    const move = expectOk(world.session.moveTo(boss.x, boss.y), '推进到 Boss');
    if (!move.settlementKey) throw new Error(`${mapId} 的 Boss 格不是战斗`);
    return playBattle(world.session.nodeBattle()!, policy);
}

/**
 * 下面两条是“已知未达标”的哨兵，用 it.fails 标记：断言现在不成立，所以测试整体是绿的；
 * 哪天数值守住了，断言开始成立，这两条反而会红，提醒把 it.fails 改回 it。
 * 依据：计划 §2.1“不允许出现自动战斗永远优于手动的假选择”、§2.3 首个 Boss“教学手动打断与护盾”。
 */
describe('集成 · 手动操作必须有意义（数值哨兵）', () => {
    // 数值重做后，首图 Boss 已能挡住全自动阵容（12 次全败）。
    it('初始阵容全自动打不过第一张图的 Boss', () => {
        const auto = playBoss('map-01', 'auto', newWorld({ unlockAllMaps: true }), 'initial');
        expect(auto.summary.outcome, '全自动就赢了：首个 Boss 的打断教学无从谈起').not.toBe('win');
    });

    // 初始站位修正（B11）后，首图 Boss 战已能攒够一次手动技；这条哨兵转绿。
    it('初始阵容打第一张图的 Boss 时放得出至少一次手动技', () => {
        const manual = playBoss('map-01', 'manual');
        expect(manual.timeline.length, '整场 Boss 战能量都没攒够一次手动技').toBeGreaterThan(0);
    });

    it('初始阵容全自动打不过最后一张图的 Boss', () => {
        const auto = playBoss('map-03', 'auto', newWorld({ unlockAllMaps: true }), 'initial');
        expect(auto.summary.outcome, '不满级、没装备、不操作也能通关最终 Boss：成长线失去意义').not.toBe('win');
    });
});
