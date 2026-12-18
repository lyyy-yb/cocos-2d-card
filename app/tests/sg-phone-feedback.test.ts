import { heroJobs } from '../assets/scripts/standalone/contract/heroJobs';
import { describe, expect, it } from 'vitest';
import { config, expectOk, newWorld, playBattle, reopen } from './sg-testkit';
import { equipProblem } from '../assets/scripts/standalone/domain/weaponRules';
import { quickEquipPlan } from '../assets/scripts/standalone/domain/quickEquip';
import { towerGuard } from '../assets/scripts/standalone/domain/tower';
import { buildTowerBattle } from '../assets/scripts/standalone/domain/battle-adapter';

describe('真机反馈 · 职业武器和整队穿戴', () => {
    it('全部基础职业在每一档都有且只有一类普通武器，专武仍只给本人', () => {
        for (const hero of config.heroes) {
            for (const tier of [1,2,3]) {
                const allowed = config.equipment.filter(e => e.slot === 'weapon' && e.quality === tier && !equipProblem(config, hero.id, e));
                expect(allowed.map(e => e.weaponKind)).toEqual([hero.jobId]);
            }
            const armor = heroJobs[hero.jobId].armor;
            for (const slot of ['helmet','armor','leggings','boots']) {
                const rows = config.equipment.filter(e => e.slot === slot);
                expect(rows.some(e => e.quality === 1 && e.armorKind === armor)).toBe(true);
                expect(rows.every(e => !!equipProblem(config,hero.id,e) === (e.armorKind !== armor))).toBe(true);
            }
        }
        for (const gear of config.equipment.filter(e => e.ownerHeroId)) {
            expect(equipProblem(config, gear.ownerHeroId!, gear)).toBe('');
            expect(equipProblem(config, config.heroes.find(h => h.id !== gear.ownerHeroId)!.id, gear)).toContain('专属');
        }
    });

    it('方士不可试刀或接刀，自动穿戴不抢装，不花钱，不重复分配', () => {
        const s = newWorld().session;
        const uid = (cls:string) => Object.values(s.state.heroes).find(h => config.heroes.some(c => c.id===h.heroId && c.classId===cls))!.uid;
        const healer = uid('healer'), archer = uid('archer'), guard = uid('guard');
        const make = (name:string) => expectOk(s.forge('eq-01-' + name),name).uid;
        const sword = make('wp'), shield = make('shield'), fan = make('fan'), bow = make('bow'), armor = make('ar');
        expectOk(s.setItemLocked(armor,true),'锁定');
        expect(s.equipItem(healer,sword).ok).toBe(false);
        expect(s.previewEquipDelta(sword,healer)?.problem).toContain('仅限');
        expect(s.equipItem(guard,sword).ok).toBe(false);
        expect(s.equipItem(healer,armor).ok).toBe(false);
        expectOk(s.equipItem(guard,shield),'护卫穿戴');
        expect(s.reassignItem(shield,healer).ok).toBe(false);
        const before = s.state;
        expect(quickEquipPlan(before,config,healer).map(c=>c.itemUid)).toEqual([fan]);
        expect(s.state).toBe(before);
        expect(expectOk(s.quickEquip(healer),'单将')).toBe(1);
        expect(expectOk(s.quickEquip(),'出征队')).toBe(2);
        expect(s.state.heroes['hero:h10001'].equipment.weapon).toBe(sword);
        expect(s.state.heroes[healer].equipment.weapon).toBe(fan);
        expect(s.state.heroes[archer].equipment.weapon).toBe(bow);
        expect(s.state.heroes[guard].equipment.weapon).toBe(shield);
        expect(expectOk(s.quickEquip(),'重复')).toBe(0);
        expect(s.state.resources).toEqual(before.resources);
    });

    it('旧档错配只退背包，保留锁定、词条和部位等级，重复加载不丢物品', () => {
        const w = newWorld(), key = 'sgcity.save.main';
        const item = expectOk(w.session.forge('eq-01-wp'),'打造');
        const save = JSON.parse(w.storage.get(key)!);
        const uid = Object.values(w.session.state.heroes).find(h => config.heroes.some(c => c.id===h.heroId && c.classId==='healer'))!.uid;
        save.state.heroes[uid].equipment.weapon = item.uid;
        save.state.heroes[uid].slotLevels = {weapon:3};
        save.state.items[item.uid].locked = true;
        save.state.knownBlueprintIds = ['eq-01-wp'];
        w.storage.set(key,JSON.stringify(save));
        for (let i=0;i<2;i++) {
            const s = reopen(w);
            expect(s.state.items[item.uid]).toEqual({...item,locked:true});
            expect(s.state.heroes[uid].equipment.weapon).toBeUndefined();
            expect(s.state.heroes[uid].slotLevels?.weapon).toBe(3);
            expect(s.state.knownBlueprintIds).toContain('eq-01-fan');
        }
    });
});

describe('试炼塔六人守军', () => {
    it('所有 1500 层均有六名有效守军，主将配置不缺失', () => {
        const ids = new Set(config.enemies.map(e => e.id));
        expect(config.towerFloors.length).toBe(1500);
        for (const row of config.towerFloors) {
            const guard = towerGuard(config,row.floor);
            expect(guard?.enemyIds?.length, String(row.floor)).toBe(6);
            expect(guard?.enemyIds?.every(id => ids.has(id))).toBe(true);
            expect(guard?.type).toBe(row.kind === 'normal' ? 'battle' : row.kind);
        }
    });

    it('直接导入旧档也能补齐配方和首层解锁', () => {
        const world = newWorld();
        const before = JSON.parse(world.storage.get('sgcity.save.main')!);
        before.state.maps['map-01'].firstCleared = true;
        before.state.knownBlueprintIds = ['eq-01-wp'];
        expectOk(world.session.importSave(JSON.stringify(before)),'导入');
        expect(world.session.state.knownBlueprintIds).toContain('eq-01-bow');
        expectOk(world.session.challengeTowerFloor(1),'直接挑战');
    });

    it('首场重启续打，失败不升层，真战获胜才发首胜、宝箱，重打不重复发', () => {
        const w = newWorld(), key = 'sgcity.save.main';
        expect(w.session.challengeTowerFloor(1).ok).toBe(false);
        const save = JSON.parse(w.storage.get(key)!);
        save.state.maps['map-01'].firstCleared = true;
        for(const id of save.state.formation) if(id) save.state.heroes[id].level=12;
        w.storage.set(key,JSON.stringify(save));
        const s = reopen(w);
        expect(s.challengeTowerFloor(2).ok).toBe(false);
        const first = expectOk(s.challengeTowerFloor(1),'开始守层');
        expect(s.challengeTowerFloor(1).ok).toBe(false);
        expect(s.state.tower.maxCleared).toBe(0);
        const t = reopen(w);
        const init = buildTowerBattle(t.state,config)!;
        expect(init.enemies.map(e=>e.uid)).toEqual(towerGuard(config,1)!.enemyIds!.map((id,i)=>id+':'+i));
        const battle = playBattle(init,'auto');
        expect(battle.summary.outcome).toBe('win');
        expectOk(t.settleTowerBattle(first,{...battle.summary,outcome:'lose'},[]),'败退');
        expect(t.state.tower.maxCleared).toBe(0);
        expect(t.state.tower.maxUnlocked).toBe(1);
        for (const fresh of [true,false]) {
            const k = expectOk(t.challengeTowerFloor(1),'再战');
            const resources = t.state.resources;
            const real = playBattle(buildTowerBattle(t.state,config)!,'auto');
            const done = expectOk(t.settleTowerBattle(k,real.summary,real.timeline),'结算');
            expect(done.firstClear).toBe(fresh);
            expect(t.state.tower.floors[1].chestTaken).toBe(true);
            expect(t.state.tower.maxUnlocked).toBe(2);
            if (!fresh) expect(t.state.resources).toEqual(resources);
            expect(t.settleTowerBattle(k,real.summary,[]).ok).toBe(false);
        }
    });
});
