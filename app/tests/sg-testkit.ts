/**
 * 集成测试夹具：真实配置表 + 真实战斗引擎 + 真实存档引擎，只把时间和存储换成内存实现。
 *
 * 为什么要有它：两条线各自的单测都用自己的替身（领域测试用假引擎、战斗测试用假输入），
 * “表 → 领域会话 → 战斗装配 → 引擎 → 结算 → 存档”这条链只有把两边真东西接起来才跑得到。
 */
import type { BattleCommand, BattleEngine, BattleEvent, BattleInit, BattleSession, BattleSummary, TimedCommand } from '../assets/scripts/standalone/contract/battle';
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
 * 打断窗口：蓄力剩余这么久以内才把带打断的手动技排进去。
 * 战斗是「排入大招」语义（BattleInit.manualQueue），排进去的技能要等该单位下一次行动才释放，
 * 所以排早了只是白打一发，排晚了赶不上——一个行动间隔（balance 里 30 tick）刚好是计量单位。
 */
const INTERRUPT_WINDOW_TICKS = 30;

/**
 * 用真实引擎打一场。
 *
 * manual 策略模拟一个「看得懂 Boss 在读条」的玩家（sg4c-8 按新规则重定义）：
 * 带打断的手动技攒着，等敌人蓄力快放出来时才排入，好让它在读条结束前落地；
 * 其余手动技能量够就按。被拒绝就算了（拒绝不改变战斗状态）。auto 策略完全不发指令。
 *
 * 旧策略是「能量够就按」，在死亡语义下勉强能蒙中断，改成排入语义之后就只是浪费大招。
 * 返回摘要与指令时间线——领域层的 settleBattle 要的就是这两样。
 */
export function playBattle(init: BattleInit, policy: ManualPolicy): { summary: BattleSummary; timeline: TimedCommand[]; events: number } {
    const run = runBattle(init, policy, false);
    return { summary: run.summary, timeline: run.timeline, events: run.events.length };
}

/** 同一条命令时间线，但把事件流也交出来：核机制是否真的出现时用。 */
export function playBattleTraced(init: BattleInit, policy: ManualPolicy): { summary: BattleSummary; timeline: TimedCommand[]; events: BattleEvent[] } {
    const run = runBattle(init, policy, true);
    return { summary: run.summary, timeline: run.timeline, events: run.events };
}

function runBattle(init: BattleInit, policy: ManualPolicy, keepEvents: boolean): {
    summary: BattleSummary; timeline: TimedCommand[]; events: BattleEvent[];
} {
    const battle: BattleSession = battleEngine.createSession(init);
    const timeline: TimedCommand[] = [];
    const manualSkills = new Map<string, string[]>();
    const interruptSkills = new Map<string, string[]>();
    for (const unit of init.allies) {
        const manual = unit.skills.filter((s) => s.manual);
        manualSkills.set(unit.uid, manual.map((s) => s.id));
        const interrupt = manual
            .filter((s) => s.effects.some((e) => e.type === 'interruptCharge'))
            .map((s) => s.id);
        if (interrupt.length > 0) interruptSkills.set(unit.uid, interrupt);
    }
    /** 正在蓄力的单位：uid → 计划释放 tick。只用来决定「现在该不该排大招」。 */
    const charging = new Map<string, number>();
    const all: BattleEvent[] = [];
    while (!battle.over) {
        if (policy === 'manual') {
            // session.tick 是“下一个要执行的 tick”，也正是引擎给此刻的指令盖的时间戳；
            // 记同一个值，simulate(init, timeline) 才能原样复现这场战斗。
            const tick = battle.tick;
            for (const [uid, releaseTick] of [...charging]) {
                if (releaseTick <= tick) charging.delete(uid);
            }
            const chargeNear = [...charging.values()].some((releaseTick) => releaseTick - tick <= INTERRUPT_WINDOW_TICKS);
            for (const unit of battle.view().units) {
                const ids = manualSkills.get(unit.uid);
                if (!ids || !unit.alive || unit.downed) continue;
                for (const skillId of ids) {
                    // 带打断的大招攒着：没有「马上要放出来」的蓄力就不排。
                    const holdsForCharge = (interruptSkills.get(unit.uid)?.indexOf(skillId) ?? -1) >= 0;
                    if (holdsForCharge && !chargeNear) continue;
                    const cmd: BattleCommand = { uid: unit.uid, skillId };
                    if (battle.command(cmd).ok) timeline.push({ ...cmd, tick });
                }
            }
        }
        const batch = battle.advance(1);
        if (keepEvents) all.push(...batch);
        for (const ev of batch) {
            if (ev.type === 'chargeStart') {
                const data = ev.data as { actor: string; releaseTick: number };
                charging.set(data.actor, data.releaseTick);
            } else if (ev.type === 'chargeRelease' || ev.type === 'chargeInterrupt') {
                const data = ev.data as { actor?: string; target?: string };
                // chargeRelease 的 actor 是蓄力者本人；chargeInterrupt 记在 target 上。
                charging.delete(data.actor ?? data.target ?? '');
            }
        }
    }
    return { summary: battle.summary!, timeline, events: all };
}

/** 命令失败时把 code 和 message 带进断言信息，测试红了一眼看得出卡在哪。 */
export function expectOk<T>(result: Result<T>, what: string): T {
    if (!result.ok) throw new Error(`${what} 失败：${result.code} ${result.message} ${JSON.stringify(result.missing ?? {})}`);
    return result.value;
}

export function loadOutcomeOf(world: World): LoadOutcome<GameState> {
    return createSaveStore(world.storage, createSgcitySaveSchema(config)).load();
}
