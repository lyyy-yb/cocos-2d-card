import { describe, expect, it } from 'vitest';
import type { BattleEngine, BattleInit, BattleSummary } from '../assets/scripts/standalone/contract/battle';
import type { LoadOutcome } from '../assets/scripts/standalone/contract/persistence';
import { loadSgcityConfig } from '../assets/scripts/standalone/data';
import type { SgcityTables } from '../assets/scripts/standalone/data';
import { createInitialState, createSession, sgcitySaveSchema } from '../assets/scripts/standalone/domain';
import type { DomainConfig } from '../assets/scripts/standalone/domain/config';
import type { GameState } from '../assets/scripts/standalone/domain';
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

// 技能表必须带上：领域测试早先漏了它，装配走的是“技能行缺失”的兜底分支，
// 等于整份领域测试从没见过真实技能数据（集成评审发现）。装配现在对缺行直接抛错。
const tables = { class: classRows, hero: heroRows, building: buildingRows, resource: resourceRows,
    map: mapRows, event: eventRows, equipment: equipmentRows, enemy: enemyRows,
    progression: progressionRows, balance: balanceRows, skill: skillRows } as unknown as SgcityTables;
const config: DomainConfig = loadSgcityConfig(tables);

/** 线性远征夹具：把地图的 grid 临时摘掉，测试继续覆盖 v2 的节点语义。 */
const linearConfig: DomainConfig = { ...config, maps: config.maps.map((m) => ({ ...m, grid: undefined })) };



class MemoryPersistence {
    saved: GameState | undefined;
    failWrites = false;
    writes = 0;
    constructor(seed?: GameState) { this.saved = seed ? structuredClone(seed) : undefined; }
    load(): LoadOutcome<GameState> {
        return this.saved ? { ok: true, state: structuredClone(this.saved), source: 'main' }
            : { ok: false, reason: 'empty' };
    }
    save(state: GameState): boolean {
        this.writes += 1;
        if (this.failWrites) return false;
        this.saved = structuredClone(state);
        return true;
    }
}

const engine: BattleEngine = {
    createSession(_init: BattleInit) { throw new Error('测试不进入播放层'); },
    simulate(_init: BattleInit) { throw new Error('测试使用战斗替身摘要'); },
};

function summary(outcome: BattleSummary['outcome'] = 'win'): BattleSummary {
    return { outcome, ticks: 900, allyAlive: outcome === 'win' ? 4 : 0, allyHpPermille: 700, rounds: 30, checksum: 123456 };
}

function fixture(seed?: GameState, startNow = 100000, grid = false) {
    let timestamp = startNow;
    const persistence = new MemoryPersistence(seed);
    const session = createSession({ config: grid ? config : linearConfig, engine, persistence, now: () => timestamp });
    return { session, persistence, now: () => timestamp, setNow(value: number) { timestamp = value; } };
}

function freshState(): GameState {
    return createInitialState(config, 100000);
}

function expectFailureUnchanged(result: { ok: boolean }, before: GameState, session: { state: Readonly<GameState> }): void {
    expect(result.ok).toBe(false);
    expect(session.state).toEqual(before);
}

describe('sg1c-3 原子命令与编队', () => {
    it('招募、重复招募和失败命令保持账面一致', () => {
        const { session } = fixture();
        const recruitId = config.heroes.find((h) => h.acquire === 'tavern' && h.requiredTavernLevel === 1)!.id;
        const before = structuredClone(session.state);
        const recruited = session.recruitHero(recruitId);
        expect(recruited.ok).toBe(true);
        expect(session.state.resources.silver).toBe(before.resources.silver - (config.heroes.find((h) => h.id === recruitId)!.recruitCost.silver || 0));
        expectFailureUnchanged(session.recruitHero(recruitId), structuredClone(session.state), session);
        expectFailureUnchanged(session.recruitHero('unknown'), structuredClone(session.state), session);
    });

    it('英雄不能重复上阵，自动编队不超过上限', () => {
        const { session } = fixture();
        const uid = session.state.formation[0]!;
        expectFailureUnchanged(session.setFormation([uid, uid, null, null]), structuredClone(session.state), session);
        const result = session.autoFormation();
        expect(result.ok).toBe(true);
        expect(session.state.formation.length).toBe(config.balance.maxFormation);
        expect(new Set(session.state.formation.filter((u): u is string => u !== null)).size)
            .toBe(session.state.formation.filter((u): u is string => u !== null).length);
    });

    it('保存失败时内存状态不变', () => {
        const { session, persistence } = fixture();
        const heroId = config.heroes.find((h) => h.acquire === 'tavern' && h.requiredTavernLevel === 1)!.id;
        persistence.failWrites = true;
        const before = structuredClone(session.state);
        const result = session.recruitHero(heroId);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.code).toBe('PERSISTENCE_FAILED');
        expect(session.state).toEqual(before);
    });
});

describe('sg1c-3 探索、战斗与幂等', () => {
    it('锁定地图不能进入，粮草不足不能前进', () => {
        const state = freshState();
        state.resources.food = 0;
        const { session } = fixture(state);
        expectFailureUnchanged(session.startExpedition('map-02'), structuredClone(session.state), session);
        expect(session.startExpedition('map-01').ok).toBe(true);
        const result = session.advanceNode();
        expect(result.ok).toBe(false);
        if (!result.ok) expect(result.missing?.food).toBeGreaterThan(0);
        expect(session.state.expedition?.nextNodeIndex).toBe(0);
    });

    it('战斗结算键防重，错误键不能冒领', () => {
        const { session } = fixture();
        expect(session.startExpedition('map-01').ok).toBe(true);
        const advanced = session.advanceNode();
        expect(advanced.ok).toBe(true);
        if (!advanced.ok || !advanced.value.settlementKey) throw new Error('首节点应进入战斗');
        const init = session.nodeBattle();
        expect(init?.allies.length).toBe(session.state.formation.filter((uid): uid is string => uid !== null).length);
        expect(init?.enemies.length).toBeGreaterThan(0);
        expectFailureUnchanged(session.settleBattle('forged-key', summary(), []), structuredClone(session.state), session);
        const first = session.settleBattle(advanced.value.settlementKey, summary(), []);
        expect(first.ok).toBe(true);
        const beforeDuplicate = structuredClone(session.state);
        const duplicate = session.settleBattle(advanced.value.settlementKey, summary('lose'), []);
        expect(duplicate.ok).toBe(true);
        if (duplicate.ok) expect(duplicate.value.duplicate).toBe(true);
        expect(session.state).toEqual(beforeDuplicate);
    });

    it('同种子和同操作序列得到深相等状态', () => {
        const a = fixture();
        const b = fixture();
        for (const f of [a, b]) {
            expect(f.session.startExpedition('map-01').ok).toBe(true);
            expect(f.session.advanceNode().ok).toBe(true);
            const key = f.session.state.expedition!.pendingSettlementKey!;
            expect(f.session.settleBattle(key, summary(), []).ok).toBe(true);
            expect(f.session.advanceNode().ok).toBe(true);
            const option = config.events.find((e) => e.id === f.session.state.expedition!.pendingEventId)!.options[0];
            expect(f.session.chooseEventOption(option.id).ok).toBe(true);
        }
        expect(a.session.state).toEqual(b.session.state);
    });
});

describe('sg1c-3 生产、进阶与装备', () => {
    it('时间回拨无收益，离线收益受时长和容量约束', () => {
        const { session, setNow } = fixture();
        const before = structuredClone(session.state);
        const rollback = session.collectProduction();
        expect(rollback.ok).toBe(true);
        expect(session.state).toEqual(before);
        setNow(before.lastProductionAt + 365 * 24 * 3600 * 1000);
        const result = session.collectProduction();
        expect(result.ok).toBe(true);
        if (result.ok) {
            const cap = config.balance.offlineBaseSeconds + before.buildings.warehouse * config.balance.offlineSecondsPerWarehouseLevel;
            expect(result.value.elapsedSeconds).toBeLessThanOrEqual(cap);
        }
        const warehouse = config.buildings.find((b) => b.id === 'warehouse')!;
        for (const resource of config.resources) {
            const capacity = resource.baseCapacity + (warehouse.levels[before.buildings.warehouse - 1].capacity[resource.id] || 0);
            expect(session.state.resources[resource.id]).toBeLessThanOrEqual(capacity);
        }
    });

    it('进阶条件不足返回缺口且不吞资源', () => {
        const state = freshState();
        const uid = state.formation[0]!;
        for (const key of Object.keys(state.resources) as Array<keyof typeof state.resources>) state.resources[key] = 0;
        const { session } = fixture(state);
        const before = structuredClone(session.state);
        const result = session.promoteHero(uid);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(Object.keys(result.missing || {}).length).toBeGreaterThan(0);
        expect(session.state).toEqual(before);
    });

    it('装备实例不能被两名英雄同时占用', () => {
        const state = freshState();
        state.knownBlueprintIds.push('eq-01-shield');
        state.maps['map-01'].firstCleared = true;
        const { session } = fixture(state);
        const forged = session.forge('eq-01-shield');
        expect(forged.ok).toBe(true);
        if (!forged.ok) return;
        const first = session.state.formation[0]!;
        const second = session.state.formation[1]!;
        expect(session.equipItem(first, forged.value.uid).ok).toBe(true);
        expectFailureUnchanged(session.equipItem(second, forged.value.uid), structuredClone(session.state), session);
        expectFailureUnchanged(session.decomposeEquipment(forged.value.uid), structuredClone(session.state), session);
    });
});

describe('sg1c-3 恢复路径与长序列', () => {
    it('粮草见底后推进注入时间即可恢复探索', () => {
        const state = freshState();
        state.resources.food = 0;
        const { session, setNow } = fixture(state);
        expect(session.startExpedition('map-01').ok).toBe(true);
        expect(session.advanceNode().ok).toBe(false);
        setNow(session.state.lastProductionAt + 3600 * 1000);
        expect(session.collectProduction().ok).toBe(true);
        expect(session.state.resources.food).toBeGreaterThan(0);
        expect(session.advanceNode().ok).toBe(true);
    });

    it('固定种子随机命令游走不产生非法账面或不可恢复状态', () => {
        const { session, setNow } = fixture(undefined, 100000, true);
        let random = 246813579;
        const nextRandom = () => { random = (Math.imul(random, 1664525) + 1013904223) >>> 0; return random / 4294967296; };
        for (let step = 0; step < 600; step += 1) {
            const expedition = session.state.expedition;
            if (!expedition) {
                const started = session.startExpedition('map-01');
                expect(started.ok).toBe(true);
                continue;
            }
            if (expedition.pendingSettlementKey) {
                expect(session.settleBattle(expedition.pendingSettlementKey, summary(nextRandom() < 0.8 ? 'win' : 'lose'), []).ok).toBe(true);
            } else if (expedition.pendingEventId) {
                const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
                const affordable = event.options.filter((o) =>
                    Object.entries(o.cost).every(([key, need]) => session.state.resources[key as keyof typeof session.state.resources] >= (need ?? 0)));
                if (affordable.length === 0) {
                    expect(session.retreat().ok).toBe(true);
                } else {
                    expect(session.chooseEventOption(affordable[Math.floor(nextRandom() * affordable.length)].id).ok).toBe(true);
                }
            } else if (nextRandom() < 0.08) {
                expect(session.retreat().ok).toBe(true);
            } else {
                const view = session.gridView()!;
                const boss = config.maps.find((m) => m.id === expedition.mapId)!.grid!.cells.find((c) => c.type === 'boss')!;
                const neighbours = [
                    { x: view.pos.x + 1, y: view.pos.y }, { x: view.pos.x - 1, y: view.pos.y },
                    { x: view.pos.x, y: view.pos.y + 1 }, { x: view.pos.x, y: view.pos.y - 1 },
                ].filter((p) => view.visible.includes(`${p.x},${p.y}`));
                neighbours.sort((a, b) =>
                    (Math.abs(a.x - boss.x) + Math.abs(a.y - boss.y)) - (Math.abs(b.x - boss.x) + Math.abs(b.y - boss.y)));
                let moved = false;
                for (const p of neighbours) {
                    const r = session.moveTo(p.x, p.y);
                    if (r.ok) { moved = true; break; }
                }
                if (!moved) {
                    setNow(session.state.lastProductionAt + 3600 * 1000);
                    expect(session.collectProduction().ok).toBe(true);
                }
            }
            for (const value of Object.values(session.state.resources)) expect(value).toBeGreaterThanOrEqual(0);
            expect(new Set(session.state.formation.filter((u): u is string => u !== null)).size)
            .toBe(session.state.formation.filter((u): u is string => u !== null).length);
            expect(session.state.formation.length).toBe(config.balance.maxFormation);
        }
        expect(session.state.expedition || Object.keys(session.state.settlements).length).toBeTruthy();
    });

    it('战斗替身下可从新档完成三图并满足工坊解锁条件', () => {
        const { session, setNow } = fixture(undefined, 100000, true);
        // 核心切片三图门禁；M8 的后续场景不在这条断言范围内。
        for (let step = 0; step < 800 && !config.maps.filter((m) => m.order <= 3)
            .every((m) => session.state.maps[m.id].firstCleared); step += 1) {
            if (!session.state.expedition) {
                const target = config.maps.find((m) => session.state.maps[m.id].unlocked && !session.state.maps[m.id].firstCleared);
                if (!target) {
                    const upgrade = session.upgradeBuilding('workshop');
                    if (!upgrade.ok) {
                        const map = config.maps.find((m) => session.state.maps[m.id].unlocked)!;
                        expect(session.startExpedition(map.id).ok).toBe(true);
                    }
                    continue;
                }
                expect(session.startExpedition(target.id).ok).toBe(true);
                continue;
            }
            const expedition = session.state.expedition;
            if (expedition.pendingSettlementKey) {
                const settled = session.settleBattle(expedition.pendingSettlementKey, summary(), []);
                expect(settled.ok).toBe(true);
                // P6：主目标完成后由玩家选择继续/回城；这里选回城，避免停留在已达成远征里。
                if (settled.ok && settled.value.objectiveDone && session.state.expedition) {
                    const preview = session.previewRewardReturn();
                    expect(preview.ok && session.returnWithRewards(preview.value).ok).toBe(true);
                }
            } else if (expedition.pendingEventId) {
                const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
                const free = event.options.find((o) => Object.keys(o.cost).length === 0) || event.options[event.options.length - 1];
                expect(session.chooseEventOption(free.id).ok).toBe(true);
            } else {
                const view = session.gridView()!;
                const boss = config.maps.find((m) => m.id === expedition.mapId)!.grid!.cells.find((c) => c.type === 'boss')!;
                const neighbours = [
                    { x: view.pos.x + 1, y: view.pos.y }, { x: view.pos.x - 1, y: view.pos.y },
                    { x: view.pos.x, y: view.pos.y + 1 }, { x: view.pos.x, y: view.pos.y - 1 },
                ].filter((p) => view.visible.includes(`${p.x},${p.y}`));
                neighbours.sort((a, b) =>
                    (Math.abs(a.x - boss.x) + Math.abs(a.y - boss.y)) - (Math.abs(b.x - boss.x) + Math.abs(b.y - boss.y)));
                let moved = false;
                for (const p of neighbours) {
                    const r = session.moveTo(p.x, p.y);
                    if (r.ok) { moved = true; break; }
                }
                if (!moved) {
                    setNow(session.state.lastProductionAt + 3600 * 1000);
                    expect(session.collectProduction().ok).toBe(true);
                }
            }
        }
        expect(config.maps.filter((m) => m.order <= 3).every((m) => session.state.maps[m.id].firstCleared)).toBe(true);
        expect(session.state.buildings.workshop).toBeGreaterThanOrEqual(2);
        expect(sgcitySaveSchema.saveVersion).toBe(5);
        // 迁移表只能追加，不能删改已有步长：v1→v2 补零头，v2→v3 补草药与重伤，v3→v4 补三编队与全量契约。
        expect(Object.keys(sgcitySaveSchema.migrate)).toEqual(['1', '2', '3', '4']);
    });
});
