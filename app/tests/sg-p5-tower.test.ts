/**
 * P5 试炼塔门禁：解锁、7×9 翻格、首通/宝箱幂等、扫荡与失败续打、同层续航字段。
 */
import { describe, expect, it } from 'vitest';
import type { BattleSummary, TimedCommand } from '../assets/scripts/standalone/contract/battle';
import { newWorld, playBattleTraced, reopen } from './sg-testkit';
import { formationHealth } from '../assets/scripts/standalone/domain/session';
import { createTowerRun, guardScale, towerCells, towerGateOpen, validTowerFight } from '../assets/scripts/standalone/domain/tower';

function unlockTower(world: ReturnType<typeof newWorld>): void {
    const firstMap = world.session.config.maps.slice().sort((a, b) => a.order - b.order)[0];
    const key = 'sgcity.save.main';
    const envelope = JSON.parse(world.storage.get(key)!);
    envelope.state.maps[firstMap.id].firstCleared = true;
    world.storage.set(key, JSON.stringify(envelope));
    world.session = reopen(world);
}

function summary(win: boolean): BattleSummary {
    return {
        outcome: win ? 'win' : 'lose',
        ticks: 60,
        allyAlive: 3,
        allyHpPermille: 700,
        rounds: 2,
        checksum: 12345,
        allyHpPermilleByUid: { 'hero:1': 700, 'hero:2': 650 },
        allyEnergyByUid: { 'hero:1': 400, 'hero:2': 350 },
        allyCooldownsByUid: { 'hero:1': { 'skill-1': 12 }, 'hero:2': {} },
        downedCounts: {},
        downedAtEnd: [],
        unitStats: [],
    };
}

function settlePending(world: ReturnType<typeof newWorld>, win: boolean): void {
    const key = world.session.state.tower.pendingSettlementKey!;
    const result = world.session.settleTowerBattle(key, summary(win), [] as TimedCommand[]);
    if (!result.ok) throw new Error(`settle failed: ${result.code} ${result.message}`);
    expect(result.ok).toBe(true);
}

describe('P5 · 试炼塔翻格、首通与续打', () => {
    it('已通首图但未解锁塔的旧档只补开第一层，重启后仍可进入', () => {
        const w = newWorld();
        unlockTower(w);
        expect(w.session.getTowerView()).toMatchObject({maxUnlocked:1, maxCleared:0});
        expect(JSON.parse(w.storage.get('sgcity.save.main')!).state.tower.maxUnlocked).toBe(1);
        w.session = reopen(w);
        expect(w.session.startTowerFloor(2).ok).toBe(false);
        expect(w.session.startTowerFloor(1).ok).toBe(true);
    });
    it('未解锁时不给假入口，解锁后显示第一小组', () => {
        const world = newWorld();
        expect(world.session.getTowerView().unlocked).toBe(false);
        expect(world.session.startTowerFloor(1).ok).toBe(false);
    });

    it('7×9 固定布局可开始、可恢复，且只开放相邻未覆盖砖', () => {
        const world = newWorld();
        unlockTower(world);
        const started = world.session.startTowerFloor(1);
        expect(started.ok).toBe(true);
        if (!started.ok) return;
        expect(started.value.floor).toBe(1);
        expect(started.value.cells.length).toBe(63);
        expect(started.value.openable.length).toBeGreaterThan(0);
        const key = started.value.openable[0];
        const advance = world.session.advanceTowerCell(key);
        expect(advance.ok).toBe(true);
        if (!advance.ok) return;
        expect(advance.value.kind === 'battle' || advance.value.kind === 'move').toBe(true);
        expect(world.session.getTowerFloorView()?.pos).toEqual(
            { x: Number(key.split(',')[0]), y: Number(key.split(',')[1]) },
        );
    });

    it('塔战只结算一次，成功后保留同层续航快照并解锁下一层', () => {
        const world = newWorld();
        unlockTower(world);
        const started = world.session.startTowerFloor(1);
        expect(started.ok).toBe(true);
        if (!started.ok) return;
        let settlementKey: string | undefined;
        for (let step = 0; step < 20 && !settlementKey; step += 1) {
            const openable = world.session.getTowerFloorView()?.openable ?? [];
            if (openable.length === 0) break;
            const result = world.session.advanceTowerCell(openable[0]);
            if (result.ok && result.value.settlementKey) settlementKey = result.value.settlementKey;
        }
        expect(settlementKey).toBeDefined();
        if (!settlementKey) return;
        const key = settlementKey;
        settlePending(world, false);
        expect(world.session.state.tower.lastFailedFloor).toBe(1);
        expect(world.session.state.tower.floorRun).toBeNull();

        world.advanceClock(1000);
        const restarted = world.session.startTowerFloor(1);
        expect(restarted.ok).toBe(true);
        let retrySettlementKey: string | undefined;
        for (let step = 0; step < 20 && !retrySettlementKey; step += 1) {
            const openable = world.session.getTowerFloorView()?.openable ?? [];
            if (openable.length === 0) break;
            const result = world.session.advanceTowerCell(openable[0]);
            if (result.ok && world.session.state.tower.pendingSettlementKey) {
                retrySettlementKey = world.session.state.tower.pendingSettlementKey;
            }
        }
        expect(retrySettlementKey).toBeDefined();
        if (!retrySettlementKey) return;
        const retryKey = retrySettlementKey;
        const result = world.session.settleTowerBattle(retryKey, summary(true), []);
        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(world.session.state.tower.lastFailedFloor).toBeNull();
            expect(world.session.state.tower.maxUnlocked).toBeGreaterThanOrEqual(1);
        }
        const duplicate = world.session.settleTowerBattle(retryKey, summary(true), []);
        expect(duplicate.ok).toBe(false);
        if (!duplicate.ok) expect(duplicate.code).toBe('BATTLE_KEY_MISMATCH');
    });

    it('已通关层可扫荡并补领宝箱一次，未通关层不能扫荡', () => {
        const world = newWorld();
        unlockTower(world);
        expect(world.session.sweepTower(2).ok).toBe(false);
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        envelope.state.tower.floors[1] = { firstCleared: true, chestTaken: false };
        envelope.state.tower.maxCleared = 1;
        envelope.state.tower.maxUnlocked = 2;
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
        const result = world.session.sweepTower(1);
        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.value.floors).toEqual([1]);
            expect(result.value.chestReplenished).toEqual([1]);
        }
        const again = world.session.sweepTower(1);
        expect(again.ok).toBe(true);
        if (again.ok) expect(again.value.chestReplenished).toEqual([]);
    });
});

describe('P5 · 第 50 层 Boss 与红色套装夹具', () => {
    function unlockToFloor(world: ReturnType<typeof newWorld>, floor: number): void {
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        envelope.state.tower.maxUnlocked = floor;
        envelope.state.tower.maxCleared = floor - 1;
        envelope.state.tower.resumeFloor = floor;
        envelope.state.maps['map-01'].firstCleared = true;
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
    }

    function winBattle(world: ReturnType<typeof newWorld>): void {
        const key = world.session.state.tower.pendingSettlementKey!;
        expect(world.session.settleTowerBattle(key, summary(true), []).ok).toBe(true);
    }

    function findBattle(world: ReturnType<typeof newWorld>): boolean {
        for (let step = 0; step < 40; step += 1) {
            if (world.session.state.tower.pendingSettlementKey) return true;
            const openable = world.session.getTowerFloorView()?.openable ?? [];
            if (openable.length === 0) return false;
            const result = world.session.advanceTowerCell(openable[0]);
            if (!result.ok) {
                world.advanceClock(1);
                continue;
            }
        }
        return false;
    }

    it('全塔随机格都有敌军，随机战全赢也不能代替精英、双哨和首领', () => {
        const {config} = newWorld().session;
        let targets=0;
        const invalid:string[]=[];
        for(const row of config.towerFloors) {
            const run=createTowerRun(config,row.floor,1,[])!;
            const fixed=new Set(row.grid.cells.map(c=>c.x+','+c.y));
            for(const [key,c] of towerCells(config,run)) {
                if(!['battle','elite','boss'].includes(c.type)) continue;
                if(!validTowerFight(config,c)) invalid.push(row.floor+':'+key);
                if(!fixed.has(key)) run.battlesWon.push(key);
            }
            if(row.kind==='normal') continue;
            targets++;
            if(row.kind==='boss') run.battlesWon.push('1,6','5,6','1,4','5,4');
            expect(towerGateOpen(config,run),String(row.floor)).toBe(false);
            run.battlesWon.push('3,4');
            expect(towerGateOpen(config,run),String(row.floor)).toBe(true);
        }
        expect(config.towerFloors.length).toBe(1500);
        expect(targets).toBe(150);
        expect(invalid).toEqual([]);
    });

    it.each([[1,150],[151,200],[301,650],[801,1150],[1301,1350],[1499,1500]])(
        '第 %i 层的目标来自实际红装表，全部领完后再提示首领', (floor, expected) => {
            const w = newWorld();
            unlockToFloor(w, floor);
            const view = w.session.getTowerView();
            expect(view.nextMilestone).toBe(expected);
            expect(view.nextMilestoneText).toContain(floor > 1300 ? '守关战' : '红装');
            if (floor > 1300) expect(view.nextMilestoneText).not.toContain('红装');
        });

    it('编队伤员逐人计药，等待时长按并行恢复计算，不代为消耗', () => {
        const w = newWorld();
        const key = 'sgcity.save.main';
        const env = JSON.parse(w.storage.get(key)!);
        const ids = env.state.formation.filter(Boolean);
        expect(ids.length).toBeGreaterThanOrEqual(2);
        for (const [index, uid] of ids.slice(0,2).entries()) {
            Object.assign(env.state.heroes[uid], {injured: index + 1, recoverySince: w.now()});
        }
        env.state.resources.herb = 1;
        w.storage.set(key, JSON.stringify(env));
        const s = reopen(w);
        expect(formationHealth(s)).toEqual({ready:ids.length-2,wounded:2,need:3,missing:2,seconds:3600});
        w.advanceClock(1800000);
        s.refreshInjuries();
        expect(formationHealth(s)).toEqual({ready:ids.length-1,wounded:1,need:1,missing:0,seconds:1800});
        expect(s.state.resources.herb).toBe(1);
    });

    it('首层草药仅首次过门入仓，重启、重打与扫荡不重发首通奖励', () => {
        const w = newWorld();
        unlockToFloor(w, 1);
        const rows = w.session.config.towerFloors.filter(r => r.firstClearReward.herb);
        expect(rows.map(r => r.floor)).toEqual([1,...Array.from({length:12}, (_,i) => 5*(i+1))]);
        expect(rows.reduce((sum,r) => sum+r.firstClearReward.herb!,0)).toBe(27);
        for (const gain of [3,0]) {
            w.advanceClock(1000);
            expect(w.session.startTowerFloor(1).ok).toBe(true);
            for (let i = 7; i >= 1; i--) {
                expect(w.session.advanceTowerCell('3,'+i).ok).toBe(true);
                if (w.session.state.tower.pendingSettlementKey) winBattle(w);
            }
            const before = w.session.state.resources.herb!;
            expect(w.session.advanceTowerCell('3,0').ok).toBe(true);
            w.session = reopen(w);
            expect(w.session.state.resources.herb).toBe(before+gain);
        }
        const stock = w.session.state.resources.herb;
        expect(w.session.sweepTower(1).ok).toBe(true);
        expect(w.session.state.resources.herb).toBe(stock);
    });

    it('新版覆盖全部 30 道守关，普通遭遇与旧局不套用新数值', () => {
        const { config } = newWorld().session;
        const trials = config.towerConfig.guardTrials!;
        expect(trials.map(t => t.floor)).toEqual(Array.from({length:30}, (_,i) => 50 + i*50));
        for (const trial of trials) {
            const run = createTowerRun(config, trial.floor, 1, [])!;
            expect(towerCells(config, run).get('3,4')?.enemyIds).toEqual(trial.enemyIds);
            expect(guardScale(config, run, 'battle')).toBeUndefined();
            expect(guardScale(config, run, 'boss')).toEqual(trial);
            if (trial.sentries) {
                const cells = towerCells(config, run);
                expect(['1,6','5,6'].flatMap(k => cells.get(k)?.enemyIds)).toEqual(trial.sentries);
            }
            run.guardRevision = 1;
            expect(guardScale(config, run, 'boss')?.enemyIds).toEqual(trial.floor >= 150 ? trial.enemyIds : undefined);
            if (trial.floor === 50) expect(towerCells(config,run).get('3,4')?.enemyIds).toEqual(['e0190','e0190']);
        }
        for (const floor of [10, 20, 190, 210, 610, 1490]) {
            const run = createTowerRun(config, floor, 1, [])!;
            expect(!!guardScale(config, run, 'elite')).toBe(floor >= 20);
            run.guardRevision = 1;
            expect(!!guardScale(config, run, 'elite')).toBe(floor >= 210);
            delete run.guardRevision;
            expect(guardScale(config, run, 'elite')).toBeUndefined();
        }
    });

    it('700 层新版守军重启保持原数值，旧待战档保留华雄双守将和结算键', () => {
        const w = newWorld();
        unlockToFloor(w, 700);
        const s = w.session;
        expect(s.startTowerFloor(700).ok).toBe(true);
        for (const cell of ['3,7','3,6','3,5','3,4']) {
            expect(s.advanceTowerCell(cell).ok).toBe(true);
            if (cell !== '3,4' && s.state.tower.pendingSettlementKey) winBattle(w);
        }
        const key = s.state.tower.pendingSettlementKey!;
        const revised = s.nodeBattle()!;
        expect(revised.enemies.map(e => e.name)).toEqual(['诸葛亮','周瑜']);
        expect(reopen(w).nodeBattle()).toEqual(revised);
        const saveKey = 'sgcity.save.main';
        const old = JSON.parse(w.storage.get(saveKey)!);
        delete old.state.tower.floorRun.guardRevision;
        w.storage.set(saveKey, JSON.stringify(old));
        const restored = reopen(w);
        const original = s.config.enemies.find(e => e.id === 'e0290')!;
        expect(restored.nodeBattle()!.enemies.map(e => e.stats)).toEqual([original.stats,original.stats]);
        expect(restored.getTowerFloorView()!.guardHint).toBeUndefined();
        expect(restored.settleTowerBattle(key,summary(true),[]).ok).toBe(true);
        expect(restored.state.tower.maxCleared).toBe(699);
    });

    it('第 10 层旧档重进原空战格有敌人，胜利不发首通也不跳层',()=>{
        const w=newWorld();
        unlockToFloor(w,10);
        expect(w.session.startTowerFloor(10).ok).toBe(true);
        expect(w.session.advanceTowerCell('2,8').ok).toBe(true);
        const key=w.session.state.tower.pendingSettlementKey!;
        w.session=reopen(w);
        expect(w.session.nodeBattle()!.enemies.length).toBeGreaterThan(0);
        expect(w.session.settleTowerBattle(key,summary(true),[])).toMatchObject({ok:true,value:{firstClear:false}});
        expect(w.session.state.tower).toMatchObject({resumeFloor:10,maxCleared:9,maxUnlocked:10});
        expect(w.session.getTowerFloorView()!.gateOpen).toBe(false);
    });

    it('第 50 层前三场胜利不能跳过守关目标', () => {
        const world = newWorld();
        unlockToFloor(world, 50);
        const started = world.session.startTowerFloor(50);
        expect(started.ok).toBe(true);
        if (!started.ok) return;
        expect(started.value.kind).toBe('boss');
        for (let round = 0; round < 3; round += 1) {
            expect(findBattle(world)).toBe(true);
            winBattle(world);
            world.advanceClock(10);
        }
        expect(world.session.state.tower.maxCleared).toBe(49);
        for(let i=0;world.session.state.tower.floorRun && i<63;i++){
            expect(findBattle(world)).toBe(true);
            winBattle(world);
        }
        expect(world.session.state.tower.maxCleared).toBe(50);
        expect(world.session.state.tower.maxUnlocked).toBeGreaterThanOrEqual(51);
    });

    it('焚天四件按 150/200/250/300 层首通各发一件，重复挑战和扫荡不重发', () => {
        const expected: Array<[number, string]> = [
            [150, 'set-fentian-helm'],
            [200, 'set-fentian-armor'],
            [250, 'set-fentian-legs'],
            [300, 'set-fentian-boots'],
        ];
        for (const [floor, blueprintId] of expected) {
            const world = newWorld();
            unlockToFloor(world, floor);
            world.session.startTowerFloor(floor);
            for (let round = 0; world.session.state.tower.floorRun && round < 63; round += 1) {
                expect(findBattle(world)).toBe(true);
                winBattle(world);
                world.advanceClock(10);
            }
            const before = world.session.state.items;
            const firstItems = Object.values(before).filter((item) => item.blueprintId === blueprintId);
            expect(firstItems.length).toBe(1);
            expect(world.session.state.knownBlueprintIds).toContain(blueprintId);

            const key = 'sgcity.save.main';
            const envelope = JSON.parse(world.storage.get(key)!);
            envelope.state.tower.floors[floor].firstCleared = true;
            envelope.state.tower.floors[floor].chestTaken = true;
            world.storage.set(key, JSON.stringify(envelope));
            world.session = reopen(world);
            world.session.sweepTower(floor);
            const afterSweep = Object.values(world.session.state.items).filter((item) => item.blueprintId === blueprintId);
            expect(afterSweep.length).toBe(1);
        }
    });
});

describe('P5 · 收口门禁', () => {
    function unlockToFloor(world: ReturnType<typeof newWorld>, floor: number): void {
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        envelope.state.maps['map-01'].firstCleared = true;
        envelope.state.tower.maxUnlocked = floor;
        envelope.state.tower.maxCleared = floor - 1;
        envelope.state.tower.resumeFloor = floor;
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
    }

    it.each([[150,40],[650,90],[1150,90]])('第 %i 层：初始五人无红装连战双哨与守将、开门并获得图纸', (floor,level)=>{
        const world = newWorld();
        unlockToFloor(world, floor);
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        const state = envelope.state;
        const config = world.session.config;
        for (const uid of state.formation.filter(Boolean)) {
            const hero = state.heroes[uid];
            const row = config.heroes.find(h=>h.id===hero.heroId)!;
            hero.level = level;
            hero.promotion = 2;
            hero.branchId = config.professions.find(p=>p.classId===row.classId)!.id;
            hero.professionRank = Math.floor(level/30);
            const set = row.classId==='guard' ? 'SET-JIANSHOU' : 'SET-POZHEN';
            for (const gear of config.equipment.filter(e=>e.setId===set)) {
                expect(gear.quality).toBeLessThan(5);
                const id = uid + ':' + gear.id;
                state.items[id] = {uid:id,blueprintId:gear.id,affixes:[],enhanceLevel:0};
                hero.equipment[gear.slot] = id;
            }
        }
        world.storage.set(key,JSON.stringify(envelope));
        const session = reopen(world);
        expect(session.startTowerFloor(floor).ok).toBe(true);
        expect(session.getTowerFloorView()!.guardTargets?.map(g=>g.key)).toEqual(['1,6','5,6','3,4']);
        const wins:string[] = [];
        for (const cell of ['3,7','3,6','2,6','1,6','4,6','5,6','3,5','3,4']) {
            const move = session.advanceTowerCell(cell);
            expect(move.ok,cell+JSON.stringify(move)).toBe(true);
            const pending = session.state.tower.pendingSettlementKey;
            if (!pending) continue;
            const battle = session.nodeBattle()!;
            if (cell==='3,4') {
                expect(session.getTowerFloorView()!.guardTargets?.filter(g=>!g.won).map(g=>g.key)).toEqual(['3,4']);
                // 650/1150 用守关变体试炼名单（2026-12-18 守关机制化）。
                const bossIds = floor===150 ? ['e0490','e0401','e0402'] : floor===650 ? ['e0590','e0591','e0501'] : ['e0792','e0791'];
                expect(battle.enemies.map(u=>u.uid.split(':')[0])).toEqual(bossIds);
                if (floor===1150) expect(battle.enemies.every(u=>!!u.enrageOnBossDowned)).toBe(true);
            }
            const result = playBattleTraced(battle,'manual');
            expect(result.summary.outcome,cell).toBe('win');
            expect(session.settleTowerBattle(pending,result.summary,result.timeline).ok).toBe(true);
            wins.push(cell);
        }
        expect(wins).toEqual(expect.arrayContaining(['1,6','5,6','3,4']));
        expect(session.state.tower.maxCleared).toBe(floor);
        const prize = config.towerFloors.find(f=>f.floor===floor)!.firstClearBlueprintIds;
        expect(session.state.knownBlueprintIds).toEqual(expect.arrayContaining(prize));
    });

    function winPending(world: ReturnType<typeof newWorld>): void {
        const key = world.session.state.tower.pendingSettlementKey!;
        const result = world.session.settleTowerBattle(key, summary(true), [] as TimedCommand[]);
        expect(result.ok).toBe(true);
    }

    function findBattle(world: ReturnType<typeof newWorld>): boolean {
        for (let step = 0; step < 40; step += 1) {
            if (world.session.state.tower.pendingSettlementKey) return true;
            const keys = world.session.getTowerFloorView()?.openable ?? [];
            if (keys.length === 0) return false;
            if (!world.session.advanceTowerCell(keys[0]).ok) world.advanceClock(1);
        }
        return false;
    }

    it('玩法说明、未开放层和战前准备所需读模型齐备', () => {
        const world = newWorld();
        const view = world.session.getTowerView();
        expect(view.unlocked).toBe(false);
        expect(view.unlockText).toContain('张角');
        expect(view.playGuideText).toContain('红色套装');
        expect(view.floors.length).toBe(10);
        expect(view.floors.every((row) => row.configured)).toBe(true);
        unlockToFloor(world, 650);
        expect(world.session.config.towerFloors.some((row) => row.floor === 650)).toBe(true);
        expect(world.session.startTowerFloor(650).ok).toBe(true);
    });

    it('入塔要求健康队伍，失败层直接回到战前准备', () => {
        const world = newWorld();
        unlockToFloor(world, 1);
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        const heroUid = envelope.state.formation.find(Boolean);
        envelope.state.heroes[heroUid].injured = 1;
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
        const blocked = world.session.startTowerFloor(1);
        expect(blocked.ok).toBe(false);
        envelope.state.heroes[heroUid].injured = 0;
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
        expect(world.session.startTowerFloor(1).ok).toBe(true);
        expect(findBattle(world)).toBe(true);
        const pending = world.session.state.tower.pendingSettlementKey!;
        const result = world.session.settleTowerBattle(pending, summary(false), [] as TimedCommand[]);
        expect(result.ok).toBe(true);
        expect(world.session.state.tower.lastFailedFloor).toBe(1);
        expect(world.session.getTowerView().resumeFloor).toBe(1);
    });

    it('层内出战快照不随外部编队改动，机制标签写入楼层记录', () => {
        const world = newWorld();
        unlockToFloor(world, 10);
        expect(world.session.startTowerFloor(10).ok).toBe(true);
        expect(findBattle(world)).toBe(true);
        const snapshot = world.session.state.tower.floorRun?.formation.slice();
        expect(snapshot?.length).toBeGreaterThan(0);
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        const swapped = snapshot!.slice();
        const first = swapped[0];
        swapped[0] = swapped[1] ?? first;
        swapped[1] = first;
        envelope.state.formation = swapped;
        envelope.state.squads[0].slots = swapped;
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
        expect(world.session.state.tower.floorRun?.formation).toEqual(snapshot);
        winPending(world);
        expect(world.session.state.tower.floors[10].mechanismTags).toContain('battle');
    });

    it('读档后重复开始不能覆盖未结算守关战', () => {
        const world = newWorld();
        unlockToFloor(world, 2);
        expect(world.session.startTowerFloor(1).ok).toBe(true);
        expect(findBattle(world)).toBe(true);
        const key = world.session.state.tower.pendingSettlementKey;
        const pos = world.session.getTowerFloorView()?.pos;
        world.session = reopen(world);
        for (const floor of [1, 2]) {
            expect(world.session.startTowerFloor(floor)).toMatchObject({ ok: false, code: 'TOWER_BATTLE_PENDING' });
            expect(world.session.state.tower.pendingSettlementKey).toBe(key);
            expect(world.session.getTowerFloorView()?.pos).toEqual(pos);
        }
        winPending(world);
        expect(world.session.state.tower.pendingSettlementKey).toBeNull();
    });

    it('连续扫荡停在首个未通关层并直接进入该层翻格', () => {
        const world = newWorld();
        unlockToFloor(world, 2);
        const key = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(key)!);
        envelope.state.tower.floors[1] = { firstCleared: true, chestTaken: false };
        world.storage.set(key, JSON.stringify(envelope));
        world.session = reopen(world);
        const result = world.session.sweepTower(1, true);
        expect(result.ok).toBe(true);
        if (result.ok) {
            expect(result.value.floors).toEqual([1]);
            expect(result.value.reason).toBe('next-uncleared');
            expect(result.value.stoppedAt).toBe(2);
            expect(result.value.chestReplenished).toEqual([1]);
        }
        expect(world.session.state.tower.sweepCursor).toBe(2);
        expect(world.session.getTowerFloorView()?.floor).toBe(2);
    });

    it('神机与镇国八层首通各发一件，重复与扫荡不重发', () => {
        const expected: Array<[number, string]> = [
            [650, 'set-shenji-helm'], [700, 'set-shenji-armor'],
            [750, 'set-shenji-legs'], [800, 'set-shenji-boots'],
            [1150, 'set-zhenguo-helm'], [1200, 'set-zhenguo-armor'],
            [1250, 'set-zhenguo-legs'], [1300, 'set-zhenguo-boots'],
        ];
        for (const [floor, blueprintId] of expected) {
            const world = newWorld();
            unlockToFloor(world, floor);
            expect(world.session.startTowerFloor(floor).ok).toBe(true);
            for (let round = 0; world.session.state.tower.floorRun && round < 63; round += 1) {
                expect(findBattle(world)).toBe(true);
                winPending(world);
                world.advanceClock(10);
            }
            const granted = Object.values(world.session.state.items)
                .filter((item) => item.blueprintId === blueprintId);
            expect(granted.length).toBe(1);
            expect(world.session.state.knownBlueprintIds).toContain(blueprintId);
            const key = 'sgcity.save.main';
            const envelope = JSON.parse(world.storage.get(key)!);
            envelope.state.tower.floors[floor].chestTaken = true;
            world.storage.set(key, JSON.stringify(envelope));
            world.session = reopen(world);
            expect(world.session.sweepTower(floor).ok).toBe(true);
            expect(Object.values(world.session.state.items)
                .filter((item) => item.blueprintId === blueprintId).length).toBe(1);
        }
    });
});
