/**
 * 集成测试夹具：真实配置表 + 真实战斗引擎 + 真实存档引擎，只把时间和存储换成内存实现。
 *
 * 为什么要有它：两条线各自的单测都用自己的替身（领域测试用假引擎、战斗测试用假输入），
 * “表 → 领域会话 → 战斗装配 → 引擎 → 结算 → 存档”这条链只有把两边真东西接起来才跑得到。
 */
import type { BattleCommand, BattleEngine, BattleInit, BattleSession, BattleSummary, TimedCommand } from '../assets/scripts/standalone/contract/battle';
import type { LoadOutcome, StatePersistence } from '../assets/scripts/standalone/contract/persistence';
import { createMemoryStorage } from '../assets/scripts/standalone/contract/storage';
import { loadSgcityConfig } from '../assets/scripts/standalone/data';
import type { SgcityTables } from '../assets/scripts/standalone/data';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { createSgcitySaveSchema, createSession } from '../assets/scripts/standalone/domain';
import type { DomainConfig, GameSession, GameState, Result } from '../assets/scripts/standalone/domain';
import { createSaveStore } from '../assets/scripts/standalone/save';
import classRows from '../../shared-config/sgcity/class.json';
import heroRows from '../../shared-config/sgcity/hero.json';
import buildingRows from '../../shared-config/sgcity/building.json';
import resourceRows from '../../shared-config/sgcity/resource.json';
import mapRows from '../../shared-config/sgcity/map.json';
import eventRows from '../../shared-config/sgcity/event.json';
import equipmentRows from '../../shared-config/sgcity/equipment.json';
import enemyRows from '../../shared-config/sgcity/enemy.json';
import progressionRows from '../../shared-config/sgcity/progression.json';
import balanceRows from '../../shared-config/sgcity/balance.json';
import skillRows from '../../shared-config/sgcity/skill.json';

/** 全部 11 张真表。少任何一张，测试跑的就不是玩家会玩到的那份数据。 */
export const tables = {
    class: classRows, hero: heroRows, building: buildingRows, resource: resourceRows, map: mapRows,
    event: eventRows, equipment: equipmentRows, enemy: enemyRows, progression: progressionRows,
    balance: balanceRows, skill: skillRows,
} as unknown as SgcityTables;

export const config: DomainConfig = loadSgcityConfig(tables);

export interface World {
    session: GameSession;
    /** 虚拟时钟（毫秒） */
    now(): number;
    advanceClock(ms: number): void;
    /** 底层存储，用来做掉电、损坏之类的故障注入 */
    storage: ReturnType<typeof createMemoryStorage>;
}

export interface World {
    /** 当前会话。重启后会被换成新的会话对象，所以不要长期持有旧引用。 */
    session: GameSession;
    /** 虚拟时钟（毫秒） */
    now(): number;
    advanceClock(ms: number): void;
    /** 底层存储，用来做掉电、损坏之类的故障注入 */
    storage: ReturnType<typeof createMemoryStorage>;
}

/**
 * 建一个“新游戏”：空存储、真实表、真实引擎。时钟从固定的起点开始，测试可拨。
 * unlockAllMaps 为真时三张图全部解锁，等价于“前面的图都通了”，用来直接试后面的图。
 */
export function newWorld(options: { startNow?: number; unlockAllMaps?: boolean } = {}): World {
    let timestamp = options.startNow ?? 1764547200000;
    const storage = createMemoryStorage();
    const world: World = {
        session: undefined as unknown as GameSession,
        storage,
        now: () => timestamp,
        advanceClock(ms) { timestamp += ms; },
    };
    world.session = reopen(world);
    if (options.unlockAllMaps) {
        const envelope = JSON.parse(storage.get(MAIN_KEY)!);
        for (const id of Object.keys(envelope.state.maps)) envelope.state.maps[id].unlocked = true;
        storage.set(MAIN_KEY, JSON.stringify(envelope));
        world.session = reopen(world);
    }
    return world;
}

const MAIN_KEY = 'sgcity.save.main';

/** 用已存在的存储重开（模拟玩家重启游戏）。 */
export function reopen(world: World): GameSession {
    const persistence: StatePersistence<GameState> = createSaveStore(world.storage, createSgcitySaveSchema(config));
    return createSession({ config, engine: battleEngine, persistence, now: world.now });
}

export type ManualPolicy = 'manual' | 'auto';

/**
 * 用真实引擎打一场。manual 策略模拟一个“能量够就按”的玩家：每个逻辑 tick 检查每个存活单位的
 * 手动技，试着释放，被拒绝就算了（拒绝不改变战斗状态）。auto 策略完全不发指令。
 * 返回摘要与指令时间线——领域层的 settleBattle 要的就是这两样。
 */
export function playBattle(init: BattleInit, policy: ManualPolicy): { summary: BattleSummary; timeline: TimedCommand[]; events: number } {
    const battle: BattleSession = battleEngine.createSession(init);
    const timeline: TimedCommand[] = [];
    const manualSkills = new Map<string, string[]>();
    for (const unit of init.allies) {
        manualSkills.set(unit.uid, unit.skills.filter((s) => s.manual).map((s) => s.id));
    }
    let events = 0;
    while (!battle.over) {
        if (policy === 'manual') {
            // session.tick 是“下一个要执行的 tick”，也正是引擎给此刻的指令盖的时间戳；
            // 记同一个值，simulate(init, timeline) 才能原样复现这场战斗。
            const tick = battle.tick;
            for (const unit of battle.view().units) {
                const ids = manualSkills.get(unit.uid);
                if (!ids || !unit.alive) continue;
                for (const skillId of ids) {
                    const cmd: BattleCommand = { uid: unit.uid, skillId };
                    if (battle.command(cmd).ok) timeline.push({ ...cmd, tick });
                }
            }
        }
        const batch = battle.advance(1);
        events += batch.length;
    }
    const summary = battle.summary!;
    return { summary, timeline, events };
}

/** 命令失败时把 code 和 message 带进断言信息，测试红了一眼看得出卡在哪。 */
export function expectOk<T>(result: Result<T>, what: string): T {
    if (!result.ok) throw new Error(`${what} 失败：${result.code} ${result.message} ${JSON.stringify(result.missing ?? {})}`);
    return result.value;
}

export function loadOutcomeOf(world: World): LoadOutcome<GameState> {
    return createSaveStore(world.storage, createSgcitySaveSchema(config)).load();
}
