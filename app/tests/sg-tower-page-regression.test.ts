/**
 * P0-3 塔回归（质量复核 2026-12-19 第 1 批）。
 *
 * 覆盖：跨组浏览 650→651→650、1150→1151→1150、1500 终层；T2 入场归属（入场后切队、
 * 结算后改名换人、旧档无验证标记隐藏历史）；T3 待结算改选被拒、改选重置达成、同目标不重置、
 * 受伤回满与护盾吸收计满血；T4 锁层不得写目标、空取消不创建记录；失败重试、重开、
 * 重复提交同一结算；决斗层与旧格子层分验收益（图纸、经验、宝箱、首通次数）。
 * 判定用合成战报驱动；「真实引擎一场」用塔尾满配队在 650 打真实守层战完整链路。
 */
import { describe, expect, it } from 'vitest';
import type { BattleSummary } from '../assets/scripts/standalone/contract/battle';
import { config, expectOk, newWorld, playBattle, reopen } from './sg-testkit';

const KEY = 'sgcity.save.main';

function unlockToFloor(world: ReturnType<typeof newWorld>, floor: number): void {
    const envelope = JSON.parse(world.storage.get(KEY)!);
    envelope.state.tower.maxUnlocked = floor;
    envelope.state.tower.maxCleared = floor - 1;
    envelope.state.tower.resumeFloor = floor;
    world.storage.set(KEY, JSON.stringify(envelope));
    world.session = reopen(world);
}

/** 合成合法战报；damaged 给第一名我方单位记受伤（护盾吸收/治疗后回满样本用）。 */
function craftSummary(opts: { win: boolean; hpPermille?: number; downs?: number; damaged?: boolean }): BattleSummary {
    const downs = opts.downs ?? 0;
    return {
        outcome: opts.win ? 'win' : 'lose',
        ticks: 60,
        allyAlive: 6 - downs,
        allyHpPermille: opts.hpPermille ?? 700,
        rounds: 2,
        checksum: 12345,
        allyHpPermilleByUid: {},
        allyEnergyByUid: {},
        allyCooldownsByUid: {},
        downedCounts: {},
        downedAtEnd: [],
        unitStats: ['hero:a', 'hero:b', 'hero:c', 'hero:d', 'hero:e', 'hero:f'].map((uid, i) => ({
            uid, side: 'ally' as const, actions: 1, damageDealt: 0,
            healingDone: opts.damaged && i === 0 ? 100 : 0,
            damageTaken: opts.damaged && i === 0 ? 100 : 0,
            downedCount: i < downs ? 1 : 0, ailmentApplied: 0, ailmentResisted: 0, lastDownedBy: null,
        })),
    };
}

function settleWith(world: ReturnType<typeof newWorld>, floor: number, summary: BattleSummary) {
    const key = expectOk(world.session.challengeTowerFloor(floor), '挑战 ' + floor);
    return expectOk(world.session.settleTowerBattle(key, summary, []), '结算 ' + floor);
}

/** 沿第 3 列走完翻格层（3,7→3,1），途中战斗用合成战报取胜，回到可过门状态。 */
function walkColumnAndWin(world: ReturnType<typeof newWorld>): void {
    // 推进时钟错开结算键：同刻重打会命中幂等分支且不清理待结算键（与 P5 草药用例同一处理）。
    world.advanceClock(1000);
    expectOk(world.session.startTowerFloor(1), '进第 1 层');
    for (let y = 7; y >= 1; y -= 1) {
        expectOk(world.session.advanceTowerCell('3,' + y), '走 3,' + y);
        const key = world.session.state.tower.pendingSettlementKey;
        if (key) expectOk(world.session.settleTowerBattle(key, craftSummary({ win: true }), []), '途中战斗');
    }
}

describe('P0-3 · 跨组浏览（T1）', () => {
    it('650 胜后续战到 651：拨回 650 仍读到本层目标与历史，续战进度不动', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '选零倒地');
        const result = settleWith(world, 650, craftSummary({ win: true, downs: 0 }));
        expect(result.win).toBe(true);
        expect(world.session.state.tower.resumeFloor).toBe(651);
        // 缺省视图按续战层分组：651~660，查不到 650。
        const base = world.session.getTowerView();
        expect(base.groupStart).toBe(651);
        expect(base.floors.find(f => f.floor === 650)).toBeUndefined();
        // 浏览层 650：窗口跟随，本层目标/历史/首通状态照常可读；续战进度不被查询改写。
        const focused = world.session.getTowerView(650);
        expect(focused.groupStart).toBe(641);
        expect(focused.groupEnd).toBe(650);
        const row = focused.floors.find(f => f.floor === 650)!;
        expect(row.cleared).toBe(true);
        expect(row.goals?.find(g => g.id === 'no-downs')).toMatchObject({ selected: true, met: true });
        expect(row.lastSquad).toBeTruthy();
        expect(world.session.state.tower.resumeFloor).toBe(651);
        // 上一层继续可走：649 同样能读到窗口。
        expect(world.session.getTowerView(649).floors.find(f => f.floor === 649)).toBeTruthy();
        // QX4-a：当前层首通蓝图与下一里程碑分离（651 无本层蓝图，700 才有八阵法袍）。
        expect(base.currentFloorBlueprints).toBeUndefined();
        expect(focused.currentFloorBlueprints?.map(b => b.id)).toEqual(['set-shenji-helm']);
        expect(world.session.getTowerView(700).currentFloorBlueprints?.map(b => b.id)).toEqual(['set-shenji-armor']);
        expect(world.session.getTowerView(649).currentFloorBlueprints).toBeUndefined();
    });

    it('QX4-b：阶段提示按下一张未首通主线图判定（5/6/7/8 图）', () => {
        const world = newWorld();
        const setCleared = (orders: number) => {
            const env = JSON.parse(world.storage.get(KEY)!);
            for (const m of config.maps) {
                env.state.maps[m.id].firstCleared = m.order <= orders;
            }
            world.storage.set(KEY, JSON.stringify(env));
            world.session = reopen(world);
            return world.session.getTowerView().segmentHint;
        };
        expect(setCleared(5)).toContain('中段');
        expect(setCleared(6)).toContain('南中');
        expect(setCleared(7)).toContain('五丈原');
        expect(setCleared(8)).toContain('五丈原后');
    });

    it('1150→1151→1150 与 1500 终层：终层胜后续战停在 1500，视图始终可查', () => {
        const world = newWorld();
        unlockToFloor(world, 1150);
        settleWith(world, 1150, craftSummary({ win: true, downs: 0 }));
        expect(world.session.state.tower.resumeFloor).toBe(1151);
        const back = world.session.getTowerView(1150).floors.find(f => f.floor === 1150)!;
        expect(back.cleared).toBe(true);

        unlockToFloor(world, 1500);
        const result = settleWith(world, 1500, craftSummary({ win: true, hpPermille: 1000 }));
        // 终层解锁不再前进：续战停在 1500，默认窗口仍含 1500。
        expect(result.unlockedNext).toBe(1500);
        expect(world.session.state.tower.resumeFloor).toBe(1500);
        expect(world.session.state.tower.maxCleared).toBe(1500);
        const row = world.session.getTowerView().floors.find(f => f.floor === 1500)!;
        expect(row.cleared).toBe(true);
        expect(world.session.getTowerView(1499).floors.find(f => f.floor === 1499)).toBeTruthy();
    });
});

describe('P0-3 · 入场归属与历史口径（T2）', () => {
    it('入场后切队：胜局记入场方案，不记结算时切到的队', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        // 先给二队单独的成员形状，让「入场队」与「结算队」可区分。
        const envelope = JSON.parse(world.storage.get(KEY)!);
        envelope.state.squads[1].slots = [envelope.state.formation[0]];
        world.storage.set(KEY, JSON.stringify(envelope));
        world.session = reopen(world);
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '选目标');
        expectOk(world.session.challengeTowerFloor(650), '以一队入场');
        // 待结算期间切到二队——正是 T2 复现的切队动作。
        expectOk(world.session.applySquad('squad-2'), '切到二队');
        expectOk(world.session.settleTowerBattle(
            world.session.state.tower.pendingSettlementKey!, craftSummary({ win: true, downs: 0 }), []), '胜利');
        const record = world.session.state.tower.floors[650]!;
        expect(record.lastSquadId).toBe('squad-1');
        expect(record.lastSquadEntry).toBe(true);
        const row = world.session.getTowerView(650).floors.find(f => f.floor === 650)!;
        expect(row.lastSquad?.name).toBe(world.session.state.squads.find(s => s.id === 'squad-1')!.name);
    });

    it('结算后改名换人：显示跟随方案的当前编成；旧档无验证标记的记录隐藏历史', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        settleWith(world, 650, craftSummary({ win: true, downs: 0 }));
        const before = world.session.getTowerView(650).floors.find(f => f.floor === 650)!.lastSquad!;
        const active = world.session.state.activeSquadId;
        expectOk(world.session.renameSquad(active, '测试改名'), '改名');
        const idx = world.session.state.formation.findIndex(Boolean);
        expectOk(world.session.replaceFormationSlot(active, idx, null), '撤下一人');
        const after = world.session.getTowerView(650).floors.find(f => f.floor === 650)!.lastSquad!;
        // 方案是活引用：改名/换人后显示跟随（页面文案「上次通关所用方案」即此语义）。
        expect(after.name).toBe('测试改名');
        expect(after.heroes.length).toBe(Math.max(0, before.heroes.length - 1));
        // 旧档：lastSquadId 存在但没有入场验证标记 → 视图隐藏，不把可疑归属当历史。
        const envelope = JSON.parse(world.storage.get(KEY)!);
        delete envelope.state.tower.floors[650].lastSquadEntry;
        world.storage.set(KEY, JSON.stringify(envelope));
        world.session = reopen(world);
        expect(world.session.getTowerView(650).floors.find(f => f.floor === 650)!.lastSquad).toBeUndefined();
    });

    it('旧格子层（翻格门）同样按入场归属写历史，首通奖励只发一次', () => {
        const world = newWorld();
        unlockToFloor(world, 1);
        walkColumnAndWin(world);
        const gate = expectOk(world.session.advanceTowerCell('3,0'), '过门');
        expect(gate.completed).toBe(true);
        const record = world.session.state.tower.floors[1]!;
        expect(record.firstCleared).toBe(true);
        expect(record.lastSquadEntry).toBe(true);
        expect(record.lastSquadId).toBe(world.session.state.activeSquadId);
    });
});

describe('P0-3 · 目标写入与判定（T3/T4）', () => {
    it('锁层不得写目标；取消空目标与非法目标不创建记录', () => {
        const world = newWorld();
        // 新档 maxUnlocked=0：650 与 1 层都不可写。
        expect(world.session.setTowerGoal(650, 'no-downs').ok).toBe(false);
        expect(world.session.setTowerGoal(1, 'no-downs').ok).toBe(false);
        expect(JSON.parse(world.storage.get(KEY)!).state.tower.floors[650]).toBeUndefined();
        unlockToFloor(world, 650);
        // 取消一个从未选过的目标：成功但不创建楼层记录。
        expectOk(world.session.setTowerGoal(650, null), '空取消');
        expect(world.session.state.tower.floors[650]).toBeUndefined();
        // 不存在的目标：拒绝且不落档。
        expect(world.session.setTowerGoal(650, 'no-such-goal').ok).toBe(false);
        expect(world.session.state.tower.floors[650]).toBeUndefined();
    });

    it('待结算改选被拒；改选重置达成、同目标不重置', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '选零倒地');
        const key = expectOk(world.session.challengeTowerFloor(650), '挑战');
        expect(world.session.setTowerGoal(650, 'full-hp').code).toBe('TOWER_BATTLE_PENDING');
        expect(world.session.setTowerGoal(650, null).code).toBe('TOWER_BATTLE_PENDING');
        expectOk(world.session.settleTowerBattle(key, craftSummary({ win: true, downs: 0 }), []), '胜利');
        expect(world.session.state.tower.floors[650]!.goalMet).toBe(true);
        // 同目标重复选择：不重置达成。
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '再点同目标');
        expect(world.session.state.tower.floors[650]!.goalMet).toBe(true);
        // 改选：重置达成（换目标后尚未在胜利中判定）。
        expectOk(world.session.setTowerGoal(650, 'full-hp'), '改选满血');
        expect(world.session.state.tower.floors[650]!.goalId).toBe('full-hp');
        expect(world.session.state.tower.floors[650]!.goalMet ?? false).toBe(false);
        // 翻格小局的格战待结算同样锁定目标（旧格子层路径）。
        expectOk(world.session.startTowerFloor(650), '以翻格层进入 650');
        for (let step = 0; step < 40 && !world.session.state.tower.pendingSettlementKey; step += 1) {
            const openable = world.session.getTowerFloorView()?.openable ?? [];
            if (!openable.length) break;
            world.session.advanceTowerCell(openable[0]);
        }
        expect(world.session.state.tower.floorRun?.pendingCell).toBeTruthy();
        expect(world.session.setTowerGoal(650, 'no-downs').code).toBe('TOWER_BATTLE_PENDING');
    });

    it('满血判定：受伤回满与护盾吸收均计达成，掉血不算', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        expectOk(world.session.setTowerGoal(650, 'full-hp'), '选满血');
        // 受伤后治疗回满：终局满血 → 达成（P0-2 沿用终局满血判定，目标名改「满血通关」）。
        settleWith(world, 650, craftSummary({ win: true, hpPermille: 1000, damaged: true }));
        expect(world.session.state.tower.floors[650]!.goalMet).toBe(true);
        // 掉血未回满：先取消再重选（同目标重选不重置达成），此时不达成。
        expectOk(world.session.setTowerGoal(650, null), '取消');
        expectOk(world.session.setTowerGoal(650, 'full-hp'), '重选满血');
        expect(world.session.state.tower.floors[650]!.goalMet ?? false).toBe(false);
        settleWith(world, 650, craftSummary({ win: true, hpPermille: 990, damaged: true }));
        expect(world.session.state.tower.floors[650]!.goalMet ?? false).toBe(false);
        // 护盾全额吸收（掉过护盾、没掉血、无治疗）：终局满血 → 达成。
        expectOk(world.session.setTowerGoal(650, null), '取消');
        expectOk(world.session.setTowerGoal(650, 'full-hp'), '重选满血');
        const shielded = craftSummary({ win: true, hpPermille: 1000, damaged: true });
        shielded.unitStats![0].healingDone = 0;
        settleWith(world, 650, shielded);
        expect(world.session.state.tower.floors[650]!.goalMet).toBe(true);
    });
});

describe('P0-3 · 失败重试、重开与收益一致性', () => {
    it('失败重试：败局保留目标与失败层，重开后续战可再战并通关', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '选目标');
        const lose = settleWith(world, 650, craftSummary({ win: false }));
        expect(lose.failedFloor).toBe(650);
        expect(world.session.state.tower.lastFailedFloor).toBe(650);
        expect(world.session.state.tower.resumeFloor).toBe(650);
        expect(world.session.state.tower.floors[650]!.goalId).toBe('no-downs');
        // 重开（模拟重启）：目标与失败层都在，重试可通关。
        world.session = reopen(world);
        expect(world.session.state.tower.lastFailedFloor).toBe(650);
        const win = settleWith(world, 650, craftSummary({ win: true, downs: 0 }));
        expect(win.firstClear).toBe(true);
        expect(world.session.state.tower.floors[650]!.firstCleared).toBe(true);
        expect(world.session.state.tower.floors[650]!.goalMet).toBe(true);
    });

    it('待结算可跨重开续战；同一结算键重复提交不重复发奖', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '选目标');
        const key = expectOk(world.session.challengeTowerFloor(650), '挑战');
        world.session = reopen(world);
        // 重开后待结算战斗仍在，原键可正常结算。
        expect(world.session.state.tower.pendingSettlementKey).toBe(key);
        const first = expectOk(world.session.settleTowerBattle(key, craftSummary({ win: true, downs: 0 }), []), '重开后结算');
        expect(first.duplicate).toBe(false);
        const knownAfter = world.session.state.knownBlueprintIds.length;
        const resourcesAfter = { ...world.session.state.resources };
        // 重复提交同一键：决斗胜后 floorRun 已清，按既有 P5 口径拒绝（BATTLE_KEY_MISMATCH），不发第二份。
        const dup = world.session.settleTowerBattle(key, craftSummary({ win: true, downs: 0 }), []);
        expect(dup.ok).toBe(false);
        if (!dup.ok) expect(dup.code).toBe('BATTLE_KEY_MISMATCH');
        expect(world.session.state.knownBlueprintIds.length).toBe(knownAfter);
        expect(world.session.state.resources).toEqual(resourcesAfter);
        // 首通后的再战（新键）：不重复发首通与宝箱。
        const key2 = expectOk(world.session.challengeTowerFloor(650), '重战');
        expectOk(world.session.settleTowerBattle(key2, craftSummary({ win: true, downs: 1 }), []), '再胜');
        expect(world.session.state.knownBlueprintIds.length).toBe(knownAfter);
        expect(world.session.state.resources).toEqual(resourcesAfter);
        expect(world.session.state.tower.floors[650]!.firstCleared).toBe(true);
    });

    it('决斗层收益：图纸、宝箱与经验只在首通发一次，扫荡不补发已得宝箱', () => {
        const world = newWorld();
        unlockToFloor(world, 650);
        const row = config.towerFloors.find(r => r.floor === 650)!;
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '选目标');
        settleWith(world, 650, craftSummary({ win: true, downs: 0 }));
        // 首通：图纸入库、宝箱随决斗首胜发放。
        expect(world.session.state.tower.floors[650]!.chestTaken).toBe(true);
        expect(row.firstClearBlueprintIds.every(id => world.session.state.knownBlueprintIds.includes(id))).toBe(true);
        const known = world.session.state.knownBlueprintIds.length;
        const resources = { ...world.session.state.resources };
        // 重战不再发首通图纸；扫荡不补发已领宝箱。
        settleWith(world, 650, craftSummary({ win: true }));
        const sweep = expectOk(world.session.sweepTower(650), '扫荡 650');
        expect(sweep.floors).toEqual([650]);
        expect(sweep.chestReplenished).toEqual([]);
        expect(world.session.state.knownBlueprintIds.length).toBe(known);
        expect(world.session.state.resources).toEqual(resources);
    });

    it('旧格子层收益：首通草药只发一次，重打与扫荡不重发', () => {
        const world = newWorld();
        unlockToFloor(world, 1);
        walkColumnAndWin(world);
        const before = world.session.state.resources.herb!;
        expectOk(world.session.advanceTowerCell('3,0'), '过门首通');
        expect(world.session.state.resources.herb).toBe(before + 3);
        // 重打整层：首通奖励不重发。
        walkColumnAndWin(world);
        const stock = world.session.state.resources.herb!;
        expectOk(world.session.advanceTowerCell('3,0'), '重打过门');
        expect(world.session.state.resources.herb).toBe(stock);
    });
});

describe('P0-3 · 真实引擎一场（650 守层战完整链路）', () => {
    /** 塔尾满配队（60 级、二阶进阶、分支三阶、红甲三套），复用 sg-tower-tail 的构造口径。 */
    function strongWorld(): ReturnType<typeof newWorld> {
        const TEAM = ['H001', 'h10001', 'H008', 'H014', 'H035', 'H140'];
        const SET_BY_HERO: Record<string, string[]> = {
            H001: ['set-zhenguo-armor', 'set-zhenguo-helm', 'set-zhenguo-legs', 'set-zhenguo-boots'],
            h10001: ['set-fentian-armor', 'set-fentian-helm', 'set-fentian-legs', 'set-fentian-boots'],
            H014: ['set-shenji-armor', 'set-shenji-helm', 'set-shenji-legs', 'set-shenji-boots'],
        };
        const SLOT_BY_PIECE: Record<string, string> = {
            armor: 'armor', helm: 'helmet', helmet: 'helmet', legs: 'leggings', leggings: 'leggings', boots: 'boots',
        };
        const world = newWorld({ startNow: 1764547200000 + 901 * 86400000 });
        const raw = JSON.parse(world.storage.get(KEY)!);
        const st = raw.state;
        st.tower.maxUnlocked = 650;
        st.tower.maxCleared = 649;
        st.tower.resumeFloor = 650;
        for (const id of TEAM) {
            const uid = `hero:${id}`;
            const row = config.heroes.find(h => h.id === id)!;
            st.heroes[uid] = {
                uid, heroId: id, level: 60, exp: 0, promotion: 2,
                equipment: {}, aptitudeTier: row.aptitudeTier ?? 3,
                professionId: row.classId, professionRank: 3,
            };
            st.formation[TEAM.indexOf(id)] = uid;
        }
        for (const uid of Object.keys(st.heroes)) {
            const hero = st.heroes[uid];
            const row = config.heroes.find(h => h.id === hero.heroId)!;
            const prof = config.professions.filter(p => p.classId === row.classId)[0];
            if (prof) { hero.branchId = prof.id; hero.professionRank = 3; }
        }
        let seq = 1;
        for (const id of TEAM) {
            const hero = st.heroes[`hero:${id}`];
            for (const pid of SET_BY_HERO[id] ?? []) {
                const bp = config.equipment.find(e => e.id === pid);
                if (!bp) continue;
                const itemUid = `item:reg:${seq++}`;
                st.items[itemUid] = { uid: itemUid, blueprintId: pid, enhanceLevel: 8 };
                const slotKey = Object.keys(SLOT_BY_PIECE).find(k => pid.includes(k))!;
                hero.equipment[SLOT_BY_PIECE[slotKey]] = itemUid;
            }
            const weapon = config.equipment
                .filter(e => e.slot === 'weapon' && !e.unique && e.quality >= 4)
                .sort((a, b) => b.quality - a.quality)[0];
            if (weapon) {
                const itemUid = `item:reg:w:${seq++}`;
                st.items[itemUid] = { uid: itemUid, blueprintId: weapon.id, enhanceLevel: 8 };
                hero.equipment.weapon = itemUid;
            }
        }
        st.squads[0].slots = st.formation.slice();
        world.storage.set(KEY, JSON.stringify(raw));
        world.session = reopen(world);
        return world;
    }

    it('入场 → 一键布阵 → 真实引擎手动指挥 → 结算 → 首通发奖与入场归属', () => {
        const world = strongWorld();
        expectOk(world.session.setTowerGoal(650, 'no-downs'), '战前选目标');
        expectOk(world.session.autoDeploy(world.session.state.activeSquadId, 650), '一键布阵');
        const key = expectOk(world.session.challengeTowerFloor(650), '入场 650');
        const init = world.session.nodeBattle();
        expect(init).toBeTruthy();
        // 塔尾证据：650 守关手动指挥可胜（一键自动磨盾会超时）。全程走真实引擎。
        const played = playBattle(init!, 'manual');
        expect(played.summary.outcome).toBe('win');
        const result = expectOk(world.session.settleTowerBattle(key, played.summary, played.timeline), '结算');
        expect(result.firstClear).toBe(true);
        expect(world.session.state.tower.floors[650]!.firstCleared).toBe(true);
        expect(world.session.state.tower.floors[650]!.lastSquadEntry).toBe(true);
        expect(world.session.state.tower.floors[650]!.chestTaken).toBe(true);
        // 首通图纸真实入库，视图（浏览 650）可读历史与目标。
        const row = config.towerFloors.find(r => r.floor === 650)!;
        expect(row.firstClearBlueprintIds.every(id => world.session.state.knownBlueprintIds.includes(id))).toBe(true);
        const view = world.session.getTowerView(650).floors.find(f => f.floor === 650)!;
        expect(view.lastSquad).toBeTruthy();
        expect(view.goals?.find(g => g.id === 'no-downs')?.met ?? false).toBe(true);
    });
});
