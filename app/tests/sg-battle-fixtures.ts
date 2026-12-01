/**
 * 战斗测试夹具。阵容与技能数据写死在测试里，不依赖配置表。
 * 数值是为性质判据服务的，不代表最终平衡。
 */
import type {
    BattleEvent,
    BattleInit,
    BattleSkillSpec,
    BattleStats,
    BattleSummary,
    BattleTargetRule,
    BattleUnitSpec,
    Side,
    TimedCommand,
} from '../assets/scripts/standalone/contract/battle';
import { battleEngine } from '../assets/scripts/standalone/domain/battle/index';

export function makeStats(hp: number, atk: number, def: number, spd: number): BattleStats {
    return { hp, atk, def, spd };
}

export function makeUnit(
    uid: string,
    side: Side,
    slot: number,
    name: string,
    stats: BattleStats,
    skills: BattleSkillSpec[],
): BattleUnitSpec {
    return { uid, side, slot, name, stats, skills };
}

/** 普攻技能。每个单位有且只能有一个。 */
export function basicAttack(id: string, power: number, target: BattleTargetRule = 'frontEnemy'): BattleSkillSpec {
    return {
        id,
        name: id,
        manual: false,
        auto: 'basicAttack',
        target,
        intervalTicks: 30,
        effects: [{ type: 'damage', power }],
    };
}

export function makeInit(allies: BattleUnitSpec[], enemies: BattleUnitSpec[], seed = 1, maxTicks = 1200): BattleInit {
    return { seed, maxTicks, allies, enemies };
}

/** 单挑场景：一方一个单位，用来做拒绝原因与边界断言。 */
export function makeDuel(seed = 1, maxTicks = 300): BattleInit {
    const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(500, 80, 100, 100), [
        basicAttack('pa', 600),
        {
            id: 'manual',
            name: '手动技',
            manual: true,
            energyCost: 100,
            cooldownTicks: 30,
            target: 'currentTarget',
            effects: [{ type: 'damage', power: 400 }],
        },
    ]);
    const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(400, 60, 50, 100), [basicAttack('pa', 500)]);
    return makeInit([hero], [foe], seed, maxTicks);
}

/** 弱方速死的单挑：用来构造「单位已死亡」的拒绝场景。 */
export function makeLoseDuel(seed = 1, maxTicks = 300): BattleInit {
    const hero = makeUnit('hero', 'ally', 0, '甲', makeStats(60, 10, 0, 100), [basicAttack('pa', 100)]);
    const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(4000, 200, 0, 100), [basicAttack('pa', 500)]);
    return makeInit([hero], [foe], seed, maxTicks);
}


/** 性能基线用的 8 单位阵容：4 对 4，跑满 1800 tick。 */
export function makePerfScenario(seed = 11, maxTicks = 1800): BattleInit {
    const allies: BattleUnitSpec[] = [];
    const enemies: BattleUnitSpec[] = [];
    for (let i = 0; i < 4; i++) {
        allies.push(makeUnit('a' + i, 'ally', i < 2 ? i : i + 2, '甲' + i, makeStats(100000, 140, 150, 100), [
            basicAttack('pa', 600, i === 3 ? 'lowestHpEnemy' : 'frontEnemy'),
            { id: 'skill', name: '技', manual: true, energyCost: 300, cooldownTicks: 45, target: 'currentTarget',
              effects: [{ type: 'damage', power: 700 }, { type: 'aoeDamage', power: 400, target: 'allEnemies' }] },
        ]));
        enemies.push(makeUnit('e' + i, 'enemy', i < 2 ? i : i + 2, '乙' + i, makeStats(100000, 130, 150, 100), [
            basicAttack('pa', 550, i === 3 ? 'lowestHpEnemy' : 'frontEnemy'),
            { id: 'skill', name: '技', manual: true, energyCost: 300, cooldownTicks: 45, target: 'currentTarget',
              effects: [{ type: 'damage', power: 650 }, { type: 'aoeDamage', power: 350, target: 'allEnemies' }] },
        ]));
    }
    return makeInit(allies, enemies, seed, maxTicks);
}
export interface SessionRun {
    events: BattleEvent[];
    summary: BattleSummary | null;
}

/** 两个我方单位：一个会阵亡但战斗未结束。用来构造「单位已死亡」的拒绝场景。 */
export function makePartialLoseDuel(seed = 1, maxTicks = 300): BattleInit {
    const weak = makeUnit('weak', 'ally', 0, '弱', makeStats(60, 10, 0, 100), [basicAttack('pa', 100)]);
    const strong = makeUnit('strong', 'ally', 1, '强', makeStats(5000, 20, 200, 100), [basicAttack('pa', 100)]);
    const foe = makeUnit('foe', 'enemy', 0, '乙', makeStats(4000, 200, 0, 100), [basicAttack('pa', 500)]);
    return makeInit([weak, strong], [foe], seed, maxTicks);
}
/** 按段推进会话，收集完整事件流。用于验证「分段推进 = 一次算完」。 */
export function runSession(init: BattleInit, commands: readonly TimedCommand[], chunk: number): SessionRun {
    const session = battleEngine.createSession(init);
    const events: BattleEvent[] = [];
    const sorted = commands.slice().sort((a, b) => a.tick - b.tick);
    let issued = 0;
    let guard = 0;
    while (!session.over && guard < 100000) {
        guard++;
        const produced = session.advance(chunk);
        for (const event of produced) {
            events.push(event);
        }
        while (issued < sorted.length && sorted[issued].tick <= session.tick) {
            const cmd = sorted[issued];
            issued++;
            session.command({ uid: cmd.uid, skillId: cmd.skillId, targetUids: cmd.targetUids });
        }
    }
    return { events, summary: session.summary };
}

export interface ScenarioOptions {
    seed?: number;
    maxTicks?: number;
    allyHp?: number;
    allyAtk?: number;
    allyDef?: number;
    bossHp?: number;
    bossAtk?: number;
    bossDef?: number;
    chargeTicks?: number;
    chargePower?: number;
    chargeCooldown?: number;
    bossBasicPower?: number;
    phase2Power?: number;
    energyCost?: number;
    shieldDuration?: number;
}

export interface Scenario {
    init: BattleInit;
    bossUid: string;
    /** 手动打断技 */
    interruptSkill: string;
    /** 手动护盾技 */
    shieldSkill: string;
    /** 手动延迟伤害技 */
    delaySkill: string;
    /** 施放延迟伤害技的单位 */
    delayUser: string;
    energyCost: number;
}

/**
 * 三张地图里第一个 Boss 的教学场景：张角蓄力范围技，全队靠手动打断、护盾或爆发过。
 * 数值是为性质判据服务的：全自动必败，手动能赢。
 */
export function makeScenario(options: ScenarioOptions = {}): Scenario {
    const allyHp = options.allyHp ?? 700;
    const allyAtk = options.allyAtk ?? 120;
    const allyDef = options.allyDef ?? 150;
    const bossHp = options.bossHp ?? 4000;
    const bossAtk = options.bossAtk ?? 300;
    const bossDef = options.bossDef ?? 100;
    const chargeTicks = options.chargeTicks ?? 90;
    const chargePower = options.chargePower ?? 1200;
    const chargeCooldown = options.chargeCooldown ?? 90;
    const phase2Power = options.phase2Power ?? Math.round(chargePower * 1.5);
    const bossBasicPower = options.bossBasicPower ?? 250;
    const energyCost = options.energyCost ?? 200;
    const shieldDuration = options.shieldDuration ?? chargeTicks + 60;

    const boss = makeUnit('boss', 'enemy', 0, '张角', makeStats(bossHp, bossAtk, bossDef, 90), [
        basicAttack('pa', bossBasicPower),
        {
            id: 'leiji',
            name: '雷击',
            manual: false,
            auto: 'autoCast',
            priority: 20,
            target: 'allEnemies',
            intervalTicks: 30,
            autoEnergyThreshold: 0,
            cooldownTicks: chargeCooldown,
            charge: { ticks: chargeTicks },
            effects: [{ type: 'aoeDamage', power: chargePower, target: 'allEnemies' }],
            phaseTable: [{ index: 1, hpPermille: 100 }, { index: 2, hpPermille: 50 }],
        },
        {
            id: 'leiji2',
            name: '雷击二段',
            manual: false,
            auto: 'autoCast',
            priority: 25,
            phase: 2,
            target: 'allEnemies',
            intervalTicks: 30,
            autoEnergyThreshold: 0,
            cooldownTicks: chargeCooldown,
            charge: { ticks: chargeTicks },
            effects: [{ type: 'aoeDamage', power: phase2Power, target: 'allEnemies' }],
        },
    ]);

    const guanyu = makeUnit('guanyu', 'ally', 0, '关羽', makeStats(allyHp, allyAtk, allyDef, 100), [
        basicAttack('pa', 700),
        {
            id: 'shan',
            name: '青龙偃月',
            manual: true,
            energyCost,
            cooldownTicks: 30,
            target: 'currentTarget',
            effects: [{ type: 'damage', power: 500 }, { type: 'interruptCharge' }],
        },
    ]);
    const zhangfei = makeUnit('zhangfei', 'ally', 1, '张飞', makeStats(allyHp, allyAtk, allyDef, 100), [
        basicAttack('pa', 500),
        {
            id: 'hudun',
            name: '怒吼',
            manual: true,
            energyCost,
            cooldownTicks: 30,
            target: 'allAllies',
            effects: [{ type: 'shield', power: 400, durationTicks: shieldDuration, target: 'allAllies' }],
        },
    ]);
    const huangzhong = makeUnit('huangzhong', 'ally', 2, '黄忠', makeStats(allyHp, allyAtk, allyDef, 100), [
        basicAttack('pa', 600, 'lowestHpEnemy'),
    ]);
    const simayi = makeUnit('simayi', 'ally', 3, '司马懿', makeStats(allyHp, allyAtk, allyDef, 100), [
        basicAttack('pa', 300),
        {
            id: 'yanchi',
            name: '延时',
            manual: true,
            energyCost,
            cooldownTicks: 30,
            target: 'currentTarget',
            effects: [{ type: 'delayDamage', power: 0, flat: 1200, delayTicks: 20, vsChargingBonus: 500 }],
        },
    ]);

    return {
        init: makeInit([guanyu, zhangfei, huangzhong, simayi], [boss], options.seed ?? 7, options.maxTicks ?? 1200),
        bossUid: 'boss',
        interruptSkill: 'shan',
        shieldSkill: 'hudun',
        delaySkill: 'yanchi',
        delayUser: 'simayi',
        energyCost,
    };
}
