import { describe, it, expect } from 'vitest';
import { bossBattleInit, config, expectOk, newWorld, playBattleTraced, reopen, tables } from './sg-testkit';
import { loadSgcityConfig } from '../assets/scripts/standalone/data';
import { professionTrial, positionTrial } from '../assets/scripts/standalone/domain/lineupTrial';
import { heroWeaponName, weaponDisplay } from '../assets/scripts/standalone/domain/weaponRules';
import { heroStats, reconcileState, validateGameState } from '../assets/scripts/standalone/domain/state';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { rosterMatch } from '../assets/scripts/standalone/ui/heroRoster';

const zhou = 'hero:H001', guan = 'hero:h10001', save = 'sgcity.save.main';
const row = config.heroes.find(h => h.id === 'H001')!;
const shield = config.equipment.find(e => e.id === 'eq-01-shield')!;

function armed() {
    const w = newWorld();
    const env = JSON.parse(w.storage.get(save)!);
    for (const id of ['map-01','map-02','map-03']) env.state.maps[id].firstCleared = true;
    env.state.resources.iron = 200;
    env.state.resources.silver = 5000;
    w.storage.set(save,JSON.stringify(env));
    const s = w.session = reopen(w);
    const weapon = expectOk(s.forge(shield.id),'打造盾牌');
    expectOk(s.equipItem(zhou, weapon.uid),'周仓装备盾牌');
    expectOk(s.equipItem(guan, expectOk(s.forge('eq-01-wp'),'打造刀').uid),'关羽装备刀');
    return { w, s, weapon };
}

describe('个人兵器与地图兵玉', () => {
    it('120 个题名与 60 件真专武分别可查，背包物品保留蓝图，专武不会改名', () => {
        const names = config.heroes.map(h => heroWeaponName(config,h));
        expect(new Set(names).size).toBe(180);
        expect(names).not.toContain('');
        expect(config.heroes.filter(h=>h.weaponTitle)).toHaveLength(120);
        for (const hero of config.heroes) {
            const name = heroWeaponName(config,hero);
            expect(rosterMatch(hero,name,config)).toBe(true);
            const bp = config.equipment.find(e => e.slot === 'weapon' && e.ownerHeroId === hero.id);
            if (bp) {
                expect(hero.weaponTitle).toBeUndefined();
                expect(weaponDisplay(hero,bp,20)).toBe(bp.name);
            } else {
                for (const gear of config.equipment.filter(e => !e.ownerHeroId && e.weaponKind === hero.jobId)) {
                    expect(weaponDisplay(hero,gear,1)).toBe(name);
                    expect(weaponDisplay(hero,gear,0)).not.toBe(name);
                }
            }
        }
        expect(names).toContain('青龙偃月刀');
        expect(names).toContain('卧牛山铁盾');
        expect(weaponDisplay(row,config.equipment.find(e=>e.slot==='armor')!,1)).not.toBe(row.weaponTitle);
    });

    it('配置拒绝题名重复、空名、兵玉非法属性及负值', () => {
        for (const title of ['',tables.hero.find(h=>h.id==='H008')!.weaponTitle,shield.name]) {
            expect(()=>loadSgcityConfig({...tables,hero:tables.hero.map(h=>h.id==='H001'?{...h,weaponTitle:title}:h)})).toThrow(/weaponTitle/);
        }
        for (const change of [{stat:'bad'}, {value:-1}]) {
            expect(()=>loadSgcityConfig({...tables,map:tables.map.map(m=>m.id==='map-01'?{...m,weaponJade:{...m.weaponJade,...change}}:m)})).toThrow(/weaponJade/);
        }
    });

    it('常规强化一次，题名跟随部位跨换装、读档与卸下，不复制成品', () => {
        const { w,s,weapon } = armed();
        const count = Object.keys(s.state.items).length;
        const cost = expectOk(s.costOf('enhance', weapon.uid),'费用').cost;
        const before = {...s.state.resources};
        expectOk(s.enhanceEquipment(weapon.uid),'首次强化');
        expect(Object.keys(s.state.items)).toHaveLength(count);
        expect(s.state.resources.iron).toBe(before.iron - cost.iron!);
        expect(s.state.resources.silver).toBe(before.silver - cost.silver!);
        expectOk(s.unequipItem(zhou,'weapon'),'卸下');
        expect(s.getEquipmentDetail(weapon.uid)?.name).toBe(shield.name);
        const replacement = expectOk(s.forge(shield.id),'另一面盾');
        expectOk(s.equipItem(zhou,replacement.uid),'换装');
        const loaded = reopen(w);
        expect(weaponDisplay(row,shield,loaded.state.heroes[zhou].slotLevels?.weapon)).toBe('卧牛山铁盾');
        expect(loaded.state.items[replacement.uid].blueprintId).toBe(shield.id);
        const other = config.heroes.find(h=>h.jobId==='shield' && h.id!==row.id && h.weaponTitle)!;
        expect(weaponDisplay(other,shield,1)).toBe(other.weaponTitle);
    });

    it('未首通时不给玉，首通直接可用，重复结算与战斗中调拨不改变分配', () => {
        const w = newWorld();
        const s = w.session;
        expectOk(s.equipItem(zhou,expectOk(s.forge(shield.id),'打造').uid),'穿戴');
        expect(s.setWeaponJade(zhou,'map-01').ok).toBe(false);
        const init = bossBattleInit('map-01',w,'initial',6);
        const game = w.session;
        const run = playBattleTraced(init,'manual');
        const key = game.state.expedition!.pendingSettlementKey!;
        expect(run.summary.outcome).toBe('win');
        expectOk(game.settleBattle(key,run.summary,run.timeline),'首通');
        expectOk(game.setWeaponJade(zhou,'map-01'),'首通可用');
        expect(expectOk(game.settleBattle(key,run.summary,run.timeline),'重入').duplicate).toBe(true);
        expect(game.state.heroes[zhou].weaponJadeMapId).toBe('map-01');
        const loot = expectOk(game.previewRewardReturn(),'预览回城');
        expectOk(game.returnWithRewards(loot),'带奖回城');
        bossBattleInit('map-02',w,'initial',9);
        const battle = w.session;
        const hp = battle.getHeroDetail(zhou)!.stats.hp;
        expect(buildNodeBattle(battle.state,config)!.allies.find(u=>u.uid===zhou)!.stats.hp).toBe(hp);
        expect(battle.setWeaponJade(zhou,null)).toMatchObject({ok:false,code:'INVALID_STATE'});
    });

    it('旧档即用，镶嵌转交、覆盖、取下和卸武器的实际数值均可逆且零消耗', () => {
        const {w,s,weapon} = armed();
        const old = s.getHeroDetail(zhou)!.stats, gu = s.getHeroDetail(guan)!.stats;
        const bag = {...s.state.resources};
        expectOk(s.setWeaponJade(zhou,'map-01'),'生命');
        expect(s.getHeroDetail(zhou)!.stats.hp).toBe(old.hp+120);
        expect(s.setWeaponJade(zhou,'map-01').ok).toBe(false);
        expectOk(s.setWeaponJade(guan,'map-02'),'攻击');
        expect(s.getHeroDetail(guan)!.stats.atk).toBe(gu.atk+10);
        expectOk(s.setWeaponJade(zhou,'map-02'),'从关羽转给周仓');
        expect(s.getHeroDetail(guan)!.stats).toEqual(gu);
        expect(s.getHeroDetail(zhou)!.stats).toEqual({...old,atk:old.atk+10});
        expectOk(s.setWeaponJade(zhou,'map-03'),'速度');
        expect(s.getHeroDetail(zhou)!.stats.spd).toBe(old.spd+8);
        expectOk(s.unequipItem(zhou,'weapon'),'空手');
        const unarmed = s.getHeroDetail(zhou)!.stats;
        expect(s.setWeaponJade(zhou,'map-01').ok).toBe(false);
        expectOk(s.setWeaponJade(zhou,null),'空手可取下');
        expect(s.getHeroDetail(zhou)!.stats).toEqual(unarmed);
        expectOk(s.equipItem(zhou,weapon.uid),'重新穿戴');
        expectOk(s.setWeaponJade(zhou,'map-03'),'取回');
        const loaded = reopen(w);
        expect(loaded.getHeroDetail(zhou)!.stats.spd).toBe(old.spd+8);
        expectOk(loaded.setWeaponJade(zhou,null),'卸下');
        expect(loaded.getHeroDetail(zhou)!.stats).toEqual(old);
        expect(loaded.state.resources).toEqual(bag);
    });

    it('异常存档剔除重占、悬空和未解锁兵玉，不影响合法那一枚', () => {
        const state = structuredClone(armed().s.state);
        state.maps['map-03'].firstCleared = false;
        for (const [i,id] of ['map-01','map-01','map-03','bad'].entries()) Object.values(state.heroes)[i].weaponJadeMapId=id;
        expect(reconcileState(state,config)).toBe(true);
        expect(Object.values(state.heroes).map(h=>h.weaponJadeMapId).filter(Boolean)).toEqual(['map-01']);
        expect(validateGameState(state)).toBe(true);
        expect(validateGameState({...state,heroes:{[zhou]:{...state.heroes[zhou],weaponJadeMapId:[]}}})).toBe(false);
    });
});

describe('隔离转职试演', () => {
    it('首战之前、伤员和替补都不生成虚假结果', () => {
        const {s}=armed();
        expect(professionTrial(s.state,config,zhou,0)).toBeNull();
        const state = structuredClone(s.state);
        state.lastEncounter = {mapId:'map-02',nodeId:'n07',seed:77,attempt:1,flags:[],grid:false,cleared:false};
        state.heroes[zhou].injured=1;
        expect(professionTrial(state,config,zhou,0)).toBeNull();
        state.heroes[zhou].injured=0;
        state.formation=state.formation.map(uid=>uid===zhou?null:uid);
        expect(professionTrial(state,config,zhou,0)).toBeNull();
    });
    it('30 级前实际出招覆盖六种战法和十二条路线，延迟试演可复现，保留原存档和队伍', () => {
        const {s,w}=armed();
        expectOk(s.setWeaponJade(zhou,'map-01'),'生命');
        const state=structuredClone(s.state);
        const data=w.storage.get(save);
        state.lastEncounter={mapId:'map-02',nodeId:'n07',seed:77,attempt:1,flags:[],grid:false,cleared:false};
        const seen = new Set<string>();
        for (const cls of config.classes) {
            const hero=config.heroes.find(h=>h.classId===cls.id)!;
            const uid='hero:'+hero.id;
            if(!state.heroes[uid]) state.heroes[uid]={uid,heroId:hero.id,exp:0,level:1,promotion:0,equipment:{}};
            const prev=state.formation;
            if (!state.formation.includes(uid)) state.formation=prev.map(id=>id===zhou?uid:id);
            const before=structuredClone(state);
            const stats=heroStats(state,config,state.heroes[uid]);
            const trial=professionTrial(state,config,uid,0)!;
            expect(trial.results).toHaveLength(2);
            for (const side of trial.results) {
                expect(side.castSeconds,side.skill).not.toBeNull();
                seen.add(side.skillId);
            }
            const delayed=professionTrial(state,config,uid,3)!;
            expect(delayed.results.every(r=>r.castSeconds===null||r.castSeconds>=3)).toBe(true);
            expect(professionTrial(state,config,uid,3)).toEqual(delayed);
            expect(state).toEqual(before);
            expect(heroStats(state,config,state.heroes[uid])).toEqual(stats);
            state.formation=prev;
        }
        expect(seen.size).toBe(12);
        expect(w.storage.get(save)).toBe(data);
    });
});

describe('当前出征队换位试阵', () => {
    it('虎牢固定样本，关羽与周仓互换能改变胜负，兵玉提高余血', () => {
        const s = newWorld().session;
        const ids = ['shield','spear','wp','bow','fan'];
        ids.forEach((id,i) => {
            const item = expectOk(s.forge('eq-01-' + id),id);
            expectOk(s.equipItem(s.state.formation[i]!,item.uid),'穿戴');
        });
        const st = structuredClone(s.state);
        for (const hero of Object.values(st.heroes)) {
            hero.level = 12;
            hero.promotion = 1;
        }
        st.maps['map-01'].firstCleared = true;
        st.lastEncounter = {mapId:'map-02',nodeId:'n07',seed:77,attempt:1,flags:[],grid:false,cleared:false};
        [st.formation[0],st.formation[2]] = [st.formation[2],st.formation[0]];
        st.squads[0].slots = st.formation.slice();
        const plain = positionTrial(st,config,0,2)!;
        st.heroes[zhou].weaponJadeMapId = 'map-01';
        const pair = positionTrial(st,config,0,2)!;
        expect(pair.before).toMatchObject({hit:'关羽',outcome:'lose',downs:5});
        expect(pair.after).toMatchObject({hit:'周仓',outcome:'win',downs:2});
        expect(plain.after.outcome).toBe('win');
        expect(pair.after.hp).toBeGreaterThan(plain.after.hp);
    });

    it('同场敌军下首个受击者因换位变化，预演不写档，采用后只保存站位', () => {
        const {w,s}=armed();
        const state=structuredClone(s.state);
        const storage=w.storage.get(save);
        expect(positionTrial(state,config,0,1)).toBeNull();
        state.lastEncounter={mapId:'map-02',nodeId:'n07',seed:77,attempt:1,flags:[],grid:false,cleared:false};
        const prev=structuredClone(state);
        const trial=positionTrial(state,config,0,1)!;
        expect(trial).toEqual(positionTrial(state,config,0,1));
        expect(trial.before.hit).not.toBe(trial.after.hit);
        expect(trial.enemy).toBe('华雄');
        expect(positionTrial(state,config,0,5)).not.toBeNull();
        expect(positionTrial(state,config,2,2)).toBeNull();
        expect(positionTrial(state,config,-1,3)).toBeNull();
        expect(positionTrial(state,config,2,6)).toBeNull();
        expect(state).toEqual(prev);
        expect(w.storage.get(save)).toBe(storage);
        expectOk(s.swapFormationSlots(state.activeSquadId,0,1),'采用');
        const after = reopen(w).state;
        expect(after.formation[0]).toBe(state.formation[1]);
        expect(after.formation[1]).toBe(state.formation[0]);
        expect(after.resources).toEqual(state.resources);
        expect(after.heroes).toEqual(state.heroes);
        expect(after.squads.filter(q=>q.id!==state.activeSquadId)).toEqual(state.squads.filter(q=>q.id!==state.activeSquadId));
        expect(positionTrial({...after,lastEncounter:state.lastEncounter},config,0,1)?.before).toEqual(trial.after);
    });
});
