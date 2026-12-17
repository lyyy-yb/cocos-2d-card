/**
 * 虎牢「取令 vs 绕行」与赤壁「准备 vs 不准备」的真实引擎对照记录。
 *
 * <p>输出 docs/evidence/2026-12-17-S6-南中/mechanism-contrast.json：
 * 同一份表、同一个固定种子、同一支队伍，只改战前选择，把路线与战斗差异记进证据目录。
 * 断言只钉方向性性质（令牌改变路线、准备改变敌方阵容），具体数字以 JSON 为准。
 * 这不是真人首玩的替代品：它只能证明规则真的接上了，不能证明玩家看得懂。
 */
import { existsSync, mkdirSync, writeFileSync } from 'fs';
import { dirname, join, resolve } from 'path';
import { describe, expect, it } from 'vitest';
import type { BattleInit } from '../assets/scripts/standalone/contract/battle';
import { bossBattleInit, config, expectOk, newWorld, playBattleTraced, reopen } from './sg-testkit';

const ROOT = resolve(__dirname, '..', '..');
const OUT_PATH = join(ROOT, 'docs', 'evidence', '2026-12-17-S6-南中', 'mechanism-contrast.json');
const MAIN = 'sgcity.save.main';
const SEED = 777;

type Envelope = Record<string, any>;

function read(world: ReturnType<typeof newWorld>): Envelope {
    return JSON.parse(world.storage.get(MAIN)!) as Envelope;
}

function write(world: ReturnType<typeof newWorld>, envelope: Envelope): void {
    world.storage.set(MAIN, JSON.stringify(envelope));
    world.session = reopen(world);
}

/** 虎牢：同一起点，一组先取军令符，另一组直接找路；记录两条路径的成本。 */
function tigerContrast() {
    const world = newWorld({ unlockAllMaps: true });
    expectOk(world.session.startExpedition('map-02'), '进入虎牢');
    const envelope = read(world);
    const map = config.maps.find((m) => m.id === 'map-02')!;
    envelope.state.expedition.pos = { x: 7, y: 4 };
    envelope.state.expedition.visited = ['7,4'];
    // 扰动空地不在 cells 里；预览要求整张网格可见，否则会把通路当迷雾。
    envelope.state.expedition.visible = [] as string[];
    for (let gx = 0; gx < map.grid!.width; gx += 1) {
        for (let gy = 0; gy < map.grid!.height; gy += 1) envelope.state.expedition.visible.push(`${gx},${gy}`);
    }
    envelope.state.expedition.rations = 60;
    envelope.state.expedition.flags = [];
    write(world, envelope);

    const took = expectOk(world.session.moveTo(8, 4), '踩军令符格');
    const tokenFlags = world.session.state.expedition!.flags!.slice();

    // 同一出发格 (7,2)，正门 (7,1) 就在北边一格：只改令牌，比较正门可入性。
    const takenEnvelope = read(world);
    takenEnvelope.state.expedition.pos = { x: 7, y: 2 };
    write(world, takenEnvelope);
    const gateWithToken = world.session.previewPath(7, 1)!;
    const bossWithToken = world.session.moveTo(8, 0);

    const detourEnvelope = read(world);
    detourEnvelope.state.expedition.pos = { x: 7, y: 2 };
    detourEnvelope.state.expedition.flags = [];
    // 上一组移动抵达 Boss 会挂起战斗；清空挂起状态再比较无令组。
    detourEnvelope.state.expedition.pendingNodeId = null;
    detourEnvelope.state.expedition.pendingEventId = null;
    detourEnvelope.state.expedition.pendingSettlementKey = null;
    detourEnvelope.state.expedition.pendingGridCell = null;
    write(world, detourEnvelope);
    const gateWithoutToken = world.session.previewPath(7, 1)!;
    const bossWithoutToken = world.session.moveTo(8, 0);

    const moveRecord = (r: typeof bossWithToken) => ({
        ok: r.ok,
        ...(r.ok ? { path: r.value.path || [], stopped: !!r.value.stopped } : { code: r.code, message: r.message }),
    });

    return {
        from: '7,2（令牌组先到 (8,4) 取令）',
        tokenStep: { path: took.path || [], flags: tokenFlags },
        gate: {
            withToken: { risks: gateWithToken.risks, stopReason: gateWithToken.stopReason ?? null },
            withoutToken: { risks: gateWithoutToken.risks, stopReason: gateWithoutToken.stopReason ?? null },
        },
        bossMove: { withToken: moveRecord(bossWithToken), withoutToken: moveRecord(bossWithoutToken) },
    };
}

/** 赤壁：同一支招募队、同一个种子，只改 flags；装配交给真实的 buildNodeBattle。 */
function chibiInit(flags: string[]): BattleInit {
    return bossInitAt('map-03', flags);
}

/** 通用 Boss 对照装配：招募队推进到指定图的 Boss 格，只改 flags 与种子。 */
function bossInitAt(mapId: string, flags: string[]): BattleInit {
    const world = newWorld({ unlockAllMaps: true });
    // bossBattleInit 负责把队伍换成已招募的推荐等级阵容并推进到 Boss 格。
    bossBattleInit(mapId, world, 'recruited');
    const map = config.maps.find((m) => m.id === mapId)!;
    const bossCell = map.grid!.cells.find((c) => c.type === 'boss')!;
    const bossNode = map.nodes.find((n) => n.kind === 'boss')!;
    const envelope = read(world);
    const expedition = envelope.state.expedition;
    expedition.seed = SEED;
    expedition.flags = flags;
    expedition.pos = { x: bossCell.x, y: bossCell.y + 1 };
    expedition.visible = [`${bossCell.x},${bossCell.y + 1}`, `${bossCell.x},${bossCell.y}`];
    expedition.pendingNodeId = bossNode.id;
    expedition.pendingSettlementKey = `battle:contrast:${mapId}:1`;
    expedition.pendingGridCell = `${bossCell.x},${bossCell.y}`;
    expedition.attempt = 1;
    write(world, envelope);
    return world.session.nodeBattle()!;
}

it('南中只计两处真实药泉，持续伤害按原值扣减，直接伤害和怒吼不变', () => {
    const west = 'nanzhong-spring-west';
    const east = 'nanzhong-spring-east';
    const sample = (flags:string[]) => bossInitAt('map-07',flags).enemies.map(e => ({
        hp:e.stats.hp, atk:e.stats.atk, rage:e.enrageOnBossDowned?.atkPermille,
        dot:e.skills.flatMap(s=>s.effects).find(f=>f.type==='dot')?.power,
        hit:e.skills[0].effects[0],
    }));
    const plain = sample([]);
    expect(plain).toMatchObject([{hp:45800,atk:259,dot:160,rage:250},{hp:39000,atk:252,dot:320,rage:250}]);
    expect(sample([west,west,'nanzhong-spring-unknown'])).toEqual(sample([east]));
    for (const [n, flags] of [[1,[east]],[2,[east,west]]] as const) {
        expect(sample([...flags])).toEqual(plain.map(e=>({...e, atk:e.atk - 20*n, dot:e.dot! * (100-30*n)/100})));
    }
    expect(sample([])).toEqual(plain);
});

function bossPhaseTable(init: BattleInit, bossName: string) {
    const boss = init.enemies.find((e) => e.name === bossName)!;
    const basic = boss.skills.find((s) => s.phaseTable)!;
    return basic.phaseTable!.map((e) => ({ index: e.index, hpPermille: e.hpPermille, label: e.label ?? null }));
}

function battleRecord(init: BattleInit) {
    const traced = playBattleTraced(init, 'auto');
    const eventCounts: Record<string, number> = {};
    for (const event of traced.events) eventCounts[event.type] = (eventCounts[event.type] || 0) + 1;
    return {
        allies: init.allies.map((a) => ({ uid: a.uid, name: a.name, hp: a.stats.hp })),
        enemies: init.enemies.map((e) => ({ uid: e.uid, name: e.name, skills: e.skills.map((s) => s.id) })),
        outcome: traced.summary.outcome,
        ticks: traced.summary.ticks,
        checksum: traced.summary.checksum,
        eventCounts,
    };
}

describe('机制样板的真实引擎对照记录', () => {
    it('写出可复算的虎牢/赤壁对照 JSON', () => {
        const tiger = tigerContrast();
        // 虎牢的选择在路线侧；Boss 战装配不随路线改变，两组共用同一份战斗记录。
        const tigerBoss = battleRecord(bossBattleInit('map-02', newWorld({ unlockAllMaps: true }), 'recruited'));
        const unprepared = battleRecord(chibiInit([]));
        const prepared = battleRecord(chibiInit(['wind-east', 'fire-ship-1', 'fire-ship-2']));
        // 南中：药泉削弱双首领攻击；同一份记录里能看到装配差异与战斗校验和差异。
        const nanzhongPlain = bossInitAt('map-07', []);
        const nanzhongReady = bossInitAt('map-07', ['nanzhong-spring-west', 'nanzhong-spring-east']);
        const nanzhongPlainRecord = battleRecord(nanzhongPlain);
        const nanzhongReadyRecord = battleRecord(nanzhongReady);
        // 洛阳：水渠压低火势阶段（阶段表阈值下移）+ 攻击削弱。
        const luoyangPlain = bossInitAt('map-04', []);
        const luoyangReady = bossInitAt('map-04', ['luoyang-canal-north', 'luoyang-canal-south']);
        const luoyangPlainRecord = battleRecord(luoyangPlain);
        const luoyangReadyRecord = battleRecord(luoyangReady);
        const payload = {
            generatedAt: new Date().toISOString(),
            seed: SEED,
            environment: '真实配置表 + 真实领域会话 + 真实战斗引擎；同阵容、同种子，只改战前选择',
            tiger: { ...tiger, boss: tigerBoss },
            chibi: { unprepared, prepared },
            nanzhong: {
                unprepared: { ...nanzhongPlainRecord, bossAtk: nanzhongPlain.enemies.map((e) => ({ name: e.name, atk: e.stats.atk })) },
                prepared: { ...nanzhongReadyRecord, bossAtk: nanzhongReady.enemies.map((e) => ({ name: e.name, atk: e.stats.atk })) },
            },
            luoyang: {
                unprepared: { ...luoyangPlainRecord, bossAtk: luoyangPlain.enemies.map((e) => ({ name: e.name, atk: e.stats.atk })), phaseTable: bossPhaseTable(luoyangPlain, '董卓') },
                prepared: { ...luoyangReadyRecord, bossAtk: luoyangReady.enemies.map((e) => ({ name: e.name, atk: e.stats.atk })), phaseTable: bossPhaseTable(luoyangReady, '董卓') },
            },
            interpretation: {
                tiger: '同一起点：有令走正门、无令寻路避开正门并在途中事件/战斗停下；Boss 战装配不随路线改变，故两组共用一份战斗记录',
                chibi: '同阵容同种子：不准备战败、东风加清两船获胜；敌方火船从 2 艘降到 0，周瑜焚舟/预警技能被替换',
                nanzhong: '同阵容同种子：两泉全开时孟获/祝融攻击各降 40，战斗校验和改变（契约 battle §21 的倒下联动两局都在场）',
                luoyang: '同阵容同种子：两渠全通时董卓攻击 -24，阶段表 600/300 → 400/100（变阵与终段更晚到来）',
            },
        };
        mkdirSync(dirname(OUT_PATH), { recursive: true });
        writeFileSync(OUT_PATH, JSON.stringify(payload, null, 2) + '\n', 'utf8');
        expect(existsSync(OUT_PATH)).toBe(true);

        expect(tiger.tokenStep.flags).toContain('tiger-token');
        expect(JSON.stringify(tiger.gate.withToken)).not.toContain('缺少军令符');
        expect(tiger.gate.withoutToken.risks.join(' ')).toContain('缺少军令符');
        expect(tiger.bossMove.withToken.ok).toBe(true);
        expect(tiger.bossMove.withoutToken.ok).toBe(true);
        expect(tiger.bossMove.withoutToken.path).not.toContain('7,1');
        expect(prepared.allies.map((a) => a.uid)).toEqual(unprepared.allies.map((a) => a.uid));
        expect(unprepared.enemies.filter((e) => e.name === '火油舟师')).toHaveLength(2);
        expect(prepared.enemies.filter((e) => e.name === '火油舟师')).toHaveLength(0);
        expect(prepared.checksum).not.toBe(unprepared.checksum);
        // 南中：装配层攻击削弱真实生效，战斗轨迹真的不同
        expect(nanzhongReady.enemies.find((e) => e.name === '孟获')!.stats.atk)
            .toBe(nanzhongPlain.enemies.find((e) => e.name === '孟获')!.stats.atk - 40);
        expect(nanzhongReadyRecord.checksum).not.toBe(nanzhongPlainRecord.checksum);
        // 洛阳：阶段表阈值真的下移、校验和改变
        expect(bossPhaseTable(luoyangReady, '董卓').find((e) => e.index === 2)?.hpPermille)
            .toBe((bossPhaseTable(luoyangPlain, '董卓').find((e) => e.index === 2)?.hpPermille ?? 0) - 200);
        expect(luoyangReadyRecord.checksum).not.toBe(luoyangPlainRecord.checksum);
    });
});
