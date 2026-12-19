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
import professionRows from '../../shared-config/sgcity/profession.json';
import towerConfigRows from '../../shared-config/sgcity/towerConfig.json';
import towerFloorRows from '../../shared-config/sgcity/towerFloor.json';

/** 全部 11 张真表。少任何一张，测试跑的就不是玩家会玩到的那份数据。 */
export const tables = {
    class: classRows, hero: heroRows, building: buildingRows, resource: resourceRows, map: mapRows,
    event: eventRows, equipment: equipmentRows, enemy: enemyRows, progression: progressionRows,
    balance: balanceRows, skill: skillRows, profession: professionRows,
    towerConfig: towerConfigRows, towerFloor: towerFloorRows,
} as unknown as SgcityTables;

export const config: DomainConfig = loadSgcityConfig(tables);

/**
 * 带「打断」标签的技能：只有装备了这类技能的单位才能在蓄力窗口里打断 Boss。
 * 首发五将里只有关羽有手动打断技（h10001），所以「队伍里有没有打断源」这件事
 * 直接决定首关张角的蓄力能不能被压住。
 */
const INTERRUPT_SKILL_IDS = new Set(config.skills
    .filter((s) => s.effects.some((e) => e.type === 'interruptCharge'))
    .map((s) => s.id));

export function hasInterruptSkill(skillId: string | null | undefined): boolean {
    return !!skillId && INTERRUPT_SKILL_IDS.has(skillId);
}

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
export function newWorld(options: { startNow?: number; unlockAllMaps?: boolean; herbInitial?: number } = {}): World {
    let timestamp = options.startNow ?? 1764547200000;
    const storage = createMemoryStorage();
    const world: World = {
        session: undefined as unknown as GameSession,
        storage,
        now: () => timestamp,
        advanceClock(ms) { timestamp += ms; },
    };
    // E2 单因素实验：只改新档初始草药存量（resource 表 herb 行 initial），其余配置与正式表一致。
    const worldConfig: DomainConfig = options.herbInitial === undefined ? config
        : { ...config, resources: config.resources.map(r => r.id === 'herb' ? { ...r, initial: options.herbInitial } : r) };
    world.session = reopen(world, worldConfig);
    if (options.unlockAllMaps) {
        const envelope = JSON.parse(storage.get(MAIN_KEY)!);
        for (const id of Object.keys(envelope.state.maps)) envelope.state.maps[id].unlocked = true;
        storage.set(MAIN_KEY, JSON.stringify(envelope));
        world.session = reopen(world, worldConfig);
    }
    return world;
}

const MAIN_KEY = 'sgcity.save.main';

/** 用已存在的存储重开（模拟玩家重启游戏）。 herbal 覆盖只在 newWorld 建档时生效。 */
export function reopen(world: World, worldConfig: DomainConfig = config): GameSession {
    const persistence: StatePersistence<GameState> = createSaveStore(world.storage, createSgcitySaveSchema(worldConfig));
    return createSession({ config: worldConfig, engine: battleEngine, persistence, now: world.now });
}

/**
 * 把进行中的网格远征改判为线性远征。
 *
 * 4.0 起所有新远征都走网格，但线性节点链仍是旧存档与若干单测的合法路径：
 * 测试线性语义时不该改产品代码，只需在存档里把 mode 标回 'linear'。
 */
export function asLinearExpedition(world: World): void {
    const KEY = 'sgcity.save.main';
    const envelope = JSON.parse(world.storage.get(KEY)!);
    const exp = envelope.state.expedition;
    if (!exp) throw new Error('没有进行中的远征可改判为线性');
    // 网格出征时食物已转成 rations；改回线性要把粮草还给食物，否则 advanceNode 必然缺粮。
    envelope.state.resources.food = (envelope.state.resources.food || 0) + (exp.rations || 0);
    exp.mode = 'linear';
    exp.pos = undefined;
    exp.entry = undefined;
    exp.visible = undefined;
    exp.visited = undefined;
    exp.rations = undefined;
    exp.stepsAfterEmpty = undefined;
    exp.carried = undefined;
    exp.secured = undefined;
    exp.takenCells = undefined;
    exp.clearedCells = undefined;
    exp.camps = undefined;
    exp.load = undefined;
    exp.pendingGridCell = undefined;
    world.storage.set(KEY, JSON.stringify(envelope));
    world.session = reopen(world);
}

export type ManualPolicy = 'manual' | 'auto';

/**
 * 网格探索的机器人策略（sg4c-9）。
 *
 * 网格探索不是「点前进」：玩家在迷雾里一格格走，走到战斗格就打，遇到事件就选，
 * 粮草快没了就扎营或者回城。机器人必须真的走格子，否则集成测试证明不了网格能玩。
 *
 * 策略（刻意保持简单，像一个普通玩家）：
 * 1. 有待结算的战斗 → 打；
 * 2. 有待处理的事件 → 选一个付得起的选项（优先免费的）；
 * 3. 否则朝 Boss 方向走一格：Boss 格可见就直接去，否则朝它前进一格；
 * 4. 走不动了（没有可见的下一格）→ 原地扎营；还是不行 → 回城。
 */
export interface GridStepResult {
    /** 这一步做了什么 */
    kind: 'battle' | 'event' | 'move' | 'camp' | 'retreat' | 'blocked';
    /** 战斗的结算键；只在 kind==='battle' 时有 */
    settlementKey?: string;
    mapId?: string;
    encounter?: string;
    equippedInBattle?: number;
    battleInit?: BattleInit;
    hpLeft?: number;
    battleTicks?: number;
    prepared?: string[];
    /** 事件的 id；只在 kind==='event' 时有 */
    eventId?: string;
    /** 战斗结果；只在 kind==='battle' 时有 */
    outcome?: string;
    /** 本场完整结算摘要（战损倒地、有效治疗等逐单位统计就在 unitStats 里）；只在 kind==='battle' 时有 */
    summary?: BattleSummary;
    /** 这一步为什么走到这里（目标格、距离、备选原因）。P0-1 复现定位与 P1-1 恢复诊断都靠它。 */
    reason?: string;
}

/**
 * 走一步网格。返回这一步的结果；调用方据此决定打、结算还是继续走。
 */
export function stepGrid(session: GameSession, policy: ManualPolicy, exploreFrontier = false, springs = false, camps = false): GridStepResult {
    const state = session.state;
    const expedition = state.expedition;
    if (!expedition) return { kind: 'blocked' };
    // 待结算的战斗
    if (expedition.pendingSettlementKey) {
        const init = session.nodeBattle();
        if (!init) return { kind: 'blocked' };
        const played = playBattle(init, policy);
        const settled = session.settleBattle(expedition.pendingSettlementKey, played.summary, played.timeline);
        if (!settled.ok) throw new Error(`结算失败：${settled.code} ${settled.message}`);
        // P6：主目标完成后不再自动回城；无头机器人替玩家选择「带奖励回城」。
        if (settled.value.objectiveDone && session.state.expedition) {
            const preview = expectOk(session.previewRewardReturn(), '战后收益');
            expectOk(session.returnWithRewards(preview), '主目标达成后带奖励回城');
        }
        // 首领战即使同一步带奖回城，也要记一次战斗，不能额外算作撤退等待。
        return {
            kind: 'battle', settlementKey: expedition.pendingSettlementKey, outcome: played.summary.outcome,
            battleInit: init, prepared: expedition.flags?.slice(),
            hpLeft: played.summary.allyHpPermille, battleTicks: played.summary.ticks,
            summary: played.summary,
            mapId: expedition.mapId, encounter: expedition.mapId + '/' + (expedition.pendingGridCell ?? expedition.pendingNodeId),
            equippedInBattle: init.allies.reduce((n, u) => n + Object.keys(state.heroes[u.uid].equipment).length, 0),
        };
    }
    // 待处理的事件
    if (expedition.pendingEventId) {
        const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
        const resources = state.resources;
        const affordable = event.options.find((option) =>
            Object.entries(option.cost).every(([key, need]) => resources[key as keyof typeof resources] >= (need ?? 0)));
        if (!affordable) {
            // 一个选项都付不起：事件卡住，只能回城（真玩家会这样，卡死是不该发生的死档）。
            session.retreat();
            return { kind: 'retreat' };
        }
        session.chooseEventOption(affordable.id);
        return { kind: 'event', eventId: event.id };
    }
    // 朝 Boss 走
    const map = config.maps.find((m) => m.id === expedition.mapId)!;
    const boss = map.grid!.cells.find((c) => c.type === 'boss')!;
    const view = session.gridView();
    if (!view) return { kind: 'blocked' };
    const bossVisible = view.visible.includes(`${boss.x},${boss.y}`);
    // 长测从可见的未走格选目的地。死胡同沿已揭示路径返回，避免在两个相邻格来回走。
    if (exploreFrontier) {
        const prefix = springs && map.id === 'map-07' ? 'nanzhong-spring-'
            : camps && map.id === 'map-05' ? 'guandu-camp-' : '';
        const aim = prefix ? map.grid!.cells.find(c =>
            c.flagOnTake?.startsWith(prefix) && !expedition.flags?.includes(c.flagOnTake)) ?? boss : boss;
        const distance = (p: {x: number; y: number}) => Math.abs(p.x - aim.x) + Math.abs(p.y - aim.y);
        const candidates = view.cellStates.filter(c => c.state !== 'current').filter(c => !view.visited.includes(`${c.x},${c.y}`) ||
            (!c.cleared && ['boss', 'battle', 'elite'].includes(c.type)));
        candidates.sort((a, b) => distance(a) - distance(b));
        for (const cell of candidates) {
            const route = session.previewPath(cell.x, cell.y);
            if (!route?.path.length || !route.affordable) continue;
            const moved = session.moveTo(cell.x, cell.y);
            if (!moved.ok) continue;
            // P0-1：记下「为什么走这里」。复跑分歧定位和败后恢复诊断都以这条理由为锚。
            const reason = `frontier:aim(${aim.x},${aim.y})${prefix ? ':' + prefix.replace(/-$/, '') : ''}`
                + ` pick(${cell.x},${cell.y}) d${distance(cell)}`;
            if (moved.value.settlementKey) return { ...stepGrid(session, policy), reason };
            return { kind: 'move', reason };
        }
        expectOk(session.retreat(), '无可达新格时撤退');
        return { kind: 'retreat', reason: 'frontier:无可达新格' };
    }
    let target: { x: number; y: number } | null = null;
    // P0-1：非前沿模式同样记录选择理由（直奔已见 Boss，或朝它逼近）。
    const chaseReason = bossVisible ? 'boss:已见直走' : 'approach:朝Boss方向逼近';
    if (bossVisible) {
        target = { x: boss.x, y: boss.y };
    } else {
        // Boss 还没看见：朝它的方向走一格（曼哈顿距离最小的可见邻格）。
        const here = view.pos;
        const neighbours: Array<{ x: number; y: number }> = [
            { x: here.x + 1, y: here.y }, { x: here.x - 1, y: here.y },
            { x: here.x, y: here.y + 1 }, { x: here.x, y: here.y - 1 },
        ];
        const reachable = neighbours.filter((p) => view.visible.includes(`${p.x},${p.y}`));
        if (reachable.length === 0) {
            // 走到死胡同：先扎营（有食材才扎），否则回城。
            const camped = session.camp();
            if (camped.ok) return { kind: 'camp', reason: 'dead-end:扎营' };
            session.retreat();
            return { kind: 'retreat', reason: 'dead-end:无可见邻格撤退' };
        }
        reachable.sort((a, b) =>
            (Math.abs(a.x - boss.x) + Math.abs(a.y - boss.y)) - (Math.abs(b.x - boss.x) + Math.abs(b.y - boss.y)));
        target = reachable[0];
    }
    const moved = session.moveTo(target.x, target.y);
    if (!moved.ok) {
        if (moved.code === 'NO_PATH' || moved.code === 'GATE_LOCKED') {
            // 门槛或路径不通：换个方向试试，实在不行就回城换人。
            const here = view.pos;
            const alternatives = [
                { x: here.x + 1, y: here.y }, { x: here.x - 1, y: here.y },
                { x: here.x, y: here.y + 1 }, { x: here.x, y: here.y - 1 },
            ].filter((p) => view.visible.includes(`${p.x},${p.y}`) && !(p.x === target.x && p.y === target.y));
            for (const alt of alternatives) {
                const again = session.moveTo(alt.x, alt.y);
                if (again.ok) {
                    const altReason = `alt:${moved.code} pick(${alt.x},${alt.y})`;
                    if (again.value.settlementKey) return { ...stepGrid(session, policy), reason: altReason };
                    if (again.value.eventId) return { kind: 'event', eventId: again.value.eventId, reason: altReason };
                    return { kind: 'move', reason: altReason };
                }
            }
        }
        if (moved.code === 'INSUFFICIENT_RESOURCES' || moved.code === 'RATIONS_EXHAUSTED') {
            session.retreat();
            return { kind: 'retreat', reason: `retreat:${moved.code}` };
        }
        return { kind: 'blocked', reason: `blocked:${moved.code}` };
    }
    if (moved.value.settlementKey) return { ...stepGrid(session, policy), reason: chaseReason };
    if (moved.value.eventId) return { kind: 'event', eventId: moved.value.eventId, reason: chaseReason };
    return { kind: 'move', reason: chaseReason };
}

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

/**
 * 直接落到某张图的 Boss 格并返回战斗初始态（不结算）。
 *
 * <p>为什么单独抽出来：F04 要在同一条固定路线上换 20 个种子反复测首关，
 * 每次都重放一遍「跳格」准备逻辑太啰嗦。这里只负责把战场摆好，
 * 种子由调用方改（战斗引擎的随机数只认 init.seed）。
 */
export function bossBattleInit(
    mapId: string,
    world: World = newWorld({ unlockAllMaps: true }),
    squad: 'initial' | 'recruited' | 'initialLeveled' | 'mixed' | 'noInterrupt' = 'recruited',
    /** 覆盖上阵等级（教学门槛要按等级梯度量）。缺省按各档自己的口径。 */
    level?: number,
): BattleInit {
    const map = config.maps.find((m) => m.id === mapId)!;
    expectOk(world.session.startExpedition(mapId), `进入 ${mapId}`);
    const boss = map.grid!.cells.find((c) => c.type === 'boss')!;
    const KEY = 'sgcity.save.main';
    const envelope = JSON.parse(world.storage.get(KEY)!);
    if (squad === 'mixed' || squad === 'noInterrupt') {
        // 真实「改动阵容」：默认五将里换掉两个，换成酒馆高资质（保留关羽——他是唯一的打断源）。
        // noInterrupt 再进一步：把关羽也换掉，换成没有打断技的酒馆武将，代表「玩家没带打断源」
        // 的成长线最坏情况（这类队伍打的是正常数值的张角，不是教学战）。
        //
        // 领域层 formation 只是活动方案的镜像（state.ts 对账时以 squads[active].slots 为准），
        // 所以 formation 与 squads[0].slots 必须一起改：只改 formation 会在读档时被还原回开局五人，
        // 那一档量到的还是首发五人，等于没换人。
        const dropIds = squad === 'mixed' ? ['hero:H001', 'hero:H008'] : ['hero:h10001'];
        const recruits = config.heroes
            .filter((h) => h.acquire === 'tavern' && (h.requiredTavernLevel ?? 1) <= 5)
            .filter((h) => squad !== 'noInterrupt' || !hasInterruptSkill(h.manualSkillId))
            .sort((a, b) => (b.aptitudeTier ?? 1) - (a.aptitudeTier ?? 1))
            .slice(0, dropIds.length);
        const kept = envelope.state.formation.filter((uid) => uid && dropIds.indexOf(uid as string) < 0);
        const next = [...kept];
        for (const hero of recruits) {
            const uid = `hero:${hero.id}`;
            envelope.state.heroes[uid] = {
                uid, heroId: hero.id, level: map.recommendedLevel, exp: 0, promotion: 0, equipment: {}, injured: 0,
            };
            next.push(uid);
        }
        envelope.state.formation = next;
        envelope.state.squads[0].slots = next.slice();
    }
    if (squad === 'initialLeveled') {
        // 默认五将升到本图推荐等级：用来区分「数值不够」与「等级不够」两种原因。
        const level = map.recommendedLevel;
        for (const uid of envelope.state.formation) {
            if (!uid) continue;
            const hero = envelope.state.heroes[uid];
            if (hero) hero.level = level;
        }
    }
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
    if (level !== undefined) {
        for (const uid of envelope.state.formation) {
            if (!uid) continue;
            const hero = envelope.state.heroes[uid];
            if (hero) hero.level = level;
        }
    }
    const exp = envelope.state.expedition;
    exp.pos = { x: boss.x, y: boss.y + 1 };
    exp.visible = [`${boss.x},${boss.y + 1}`, `${boss.x},${boss.y}`];
    exp.rations = 60;
    world.storage.set(KEY, JSON.stringify(envelope));
    world.session = reopen(world);
    const move = expectOk(world.session.moveTo(boss.x, boss.y), '推进到 Boss');
    if (!move.settlementKey) throw new Error(`${mapId} 的 Boss 格不是战斗`);
    return world.session.nodeBattle()!;
}

/** 命令失败时把 code 和 message 带进断言信息，测试红了一眼看得出卡在哪。 */
export function expectOk<T>(result: Result<T>, what: string): T {
    if (!result.ok) throw new Error(`${what} 失败：${result.code} ${result.message} ${JSON.stringify(result.missing ?? {})}`);
    return result.value;
}

export function loadOutcomeOf(world: World): LoadOutcome<GameState> {
    return createSaveStore(world.storage, createSgcitySaveSchema(config)).load();
}
