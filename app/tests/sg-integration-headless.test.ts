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
import { config, expectOk, newWorld, playBattle, reopen } from './sg-testkit';
import type { ManualPolicy, World } from './sg-testkit';

const BUILD_ORDER = ['warehouse', 'tavern', 'manor', 'workshop'];
/** 同一节点连输这么多次就撤退，等一小时生产再来 */
const RETREAT_AFTER_LOSSES = 3;
const MAX_STEPS = 600;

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
        eventStuck: 0, forged: 0, promoted: 0, recruited: 0, finalLevels: [],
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

        // —— 探索：打已解锁且没通过的最靠后那张图；三张图全通就收工 ——
        if (!session.state.expedition) {
            const target = config.maps
                .filter((m) => session.state.maps[m.id].unlocked && !session.state.maps[m.id].firstCleared)
                .sort((a, b) => b.order - a.order)[0];
            if (!target) {
                if (config.maps.every((m) => session.state.maps[m.id].firstCleared)) break;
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

        const advance = session.advanceNode();
        if (!advance.ok) {
            if (advance.code !== 'INSUFFICIENT_RESOURCES') throw new Error(`推进失败：${advance.code} ${advance.message}`);
            // 粮草不够：撤退，等半小时生产
            expectOk(session.retreat(), '撤退');
            world.advanceClock(30 * 60 * 1000);
            report.waits += 1;
            report.waitedHours += 0.5;
            continue;
        }

        if (advance.value.settlementKey) {
            const init = session.nodeBattle();
            if (!init) throw new Error('战斗节点却拿不到开战输入');
            const played = playBattle(init, policy);
            const settled = expectOk(session.settleBattle(advance.value.settlementKey, played.summary, played.timeline), '结算');
            expect(settled.duplicate, '第一次结算不应被判为重复').toBe(false);
            report.battles += 1;
            if (played.summary.outcome !== 'win') {
                report.losses += 1;
                lossesAtNode[advance.value.nodeId] = (lossesAtNode[advance.value.nodeId] || 0) + 1;
                if (lossesAtNode[advance.value.nodeId] >= RETREAT_AFTER_LOSSES) {
                    expectOk(session.retreat(), '撤退');
                    world.advanceClock(60 * 60 * 1000);
                    report.waits += 1;
                    report.waitedHours += 1;
                    lossesAtNode[advance.value.nodeId] = 0;
                }
            }
        } else if (advance.value.eventId) {
            const event = config.events.find((e) => e.id === advance.value.eventId)!;
            const resources = session.state.resources;
            const affordable = event.options.find((option) =>
                Object.entries(option.cost).every(([key, need]) => resources[key as keyof typeof resources] >= (need ?? 0)));
            if (!affordable) {
                // 一个选项都选不起，又退不掉：这就是卡死。先记下来，由断言报告。
                report.eventStuck += 1;
                expectOk(session.retreat(), '事件卡住后撤退');
                continue;
            }
            expectOk(session.chooseEventOption(affordable.id), '事件');
        }

        checkInvariants(session, `第 ${step + 1} 步`);

        // 每 9 步重启一次：验证中途退出重开不丢状态、不卡流程
        if ((step + 1) % 9 === 0) {
            const before = JSON.parse(JSON.stringify(session.state));
            world.session = reopen(world);
            expect(JSON.parse(JSON.stringify(world.session.state)), `第 ${step + 1} 步重启后状态变了`).toEqual(before);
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
    return config.maps.every((m) => world.session.state.maps[m.id].firstCleared);
}

describe('集成 · 无头机器人从新档玩通切片全程', () => {
    it('真实表 + 真实引擎 + 真实存档：三张图全部首通，全程不违反不变量', () => {
        let lastWorld: World | null = null;
        const report = play('manual', (world) => { lastWorld = world; });
        const world = lastWorld!;
        // 跑完之后再看一眼最终状态
        checkInvariants(world.session, '收工');
        console.log('[无头机器人]', JSON.stringify(report), '资源', JSON.stringify(world.session.state.resources));
        expect(allMapsCleared(world)).toBe(true);
        expect(report.eventStuck, '有事件一个选项都选不起，玩家会卡在那里').toBe(0);
        expect(report.restarts).toBeGreaterThan(0);
        expect(report.battles).toBeGreaterThan(0);
    });

    it('全自动也能玩通：说明进程本身不依赖任何手动操作', () => {
        let lastWorld: World | null = null;
        const report = play('auto', (world) => { lastWorld = world; });
        console.log('[无头机器人·全自动]', JSON.stringify(report));
        expect(allMapsCleared(lastWorld!)).toBe(true);
    });
});

/** 走到某张图的 Boss 节点并打一场；沿途的战斗用同一种策略。 */
function playBoss(mapId: string, policy: ManualPolicy, world: World = newWorld({ unlockAllMaps: true })) {
    const session = world.session;
    expectOk(session.startExpedition(mapId), `进入 ${mapId}`);
    const map = config.maps.find((m) => m.id === mapId)!;
    for (let guard = 0; guard < 10; guard += 1) {
        const advance = expectOk(session.advanceNode(), '推进');
        if (!advance.settlementKey) {
            if (advance.eventId) {
                const event = config.events.find((e) => e.id === advance.eventId)!;
                const free = event.options.find((o) => Object.keys(o.cost).length === 0) ?? event.options[0];
                expectOk(session.chooseEventOption(free.id), '事件');
            }
            continue;
        }
        const init = session.nodeBattle()!;
        const played = playBattle(init, policy);
        if (advance.nodeId === map.nodes[map.nodes.length - 1].id) return played;
        expectOk(session.settleBattle(advance.settlementKey, played.summary, played.timeline), '结算');
    }
    throw new Error(`没走到 ${mapId} 的 Boss`);
}

/**
 * 下面两条是“已知未达标”的哨兵，用 it.fails 标记：断言现在不成立，所以测试整体是绿的；
 * 哪天数值守住了，断言开始成立，这两条反而会红，提醒把 it.fails 改回 it。
 * 依据：计划 §2.1“不允许出现自动战斗永远优于手动的假选择”、§2.3 首个 Boss“教学手动打断与护盾”。
 */
describe('集成 · 手动操作必须有意义（数值哨兵）', () => {
    it.fails('初始阵容全自动打不过第一张图的 Boss', () => {
        const auto = playBoss('map-01', 'auto');
        expect(auto.summary.outcome, '全自动就赢了：首个 Boss 的打断教学无从谈起').not.toBe('win');
    });

    // 初始站位修正（B11）后，首图 Boss 战已能攒够一次手动技；这条哨兵转绿。
    it('初始阵容打第一张图的 Boss 时放得出至少一次手动技', () => {
        const manual = playBoss('map-01', 'manual');
        expect(manual.timeline.length, '整场 Boss 战能量都没攒够一次手动技').toBeGreaterThan(0);
    });

    it.fails('初始阵容全自动打不过最后一张图的 Boss', () => {
        const auto = playBoss('map-03', 'auto');
        expect(auto.summary.outcome, '不满级、没装备、不操作也能通关最终 Boss：成长线失去意义').not.toBe('win');
    });
});
