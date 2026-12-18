import { describe, expect, it } from 'vitest';
import { bossBattleInit, config, expectOk, newWorld, playBattleTraced, reopen } from './sg-testkit';
import { createInitialState, grantEarnedRecipes, reconcileState } from '../assets/scripts/standalone/domain/state';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { createBattleRuntime } from '../assets/scripts/standalone/domain/battle/state';
import { BattleSessionImpl } from '../assets/scripts/standalone/domain/battle/engine';
import { battleReview, rehearse } from '../assets/scripts/standalone/domain/battle';
import { applyState, dealDamage, healUnit } from '../assets/scripts/standalone/domain/battle/effects';

function setup(id: string, ...sets: string[]) {
    return probe(id, sets, config.equipment);
}

function probe(id: string, sets: string[], equipment: typeof config.equipment) {
    const state = createInitialState(config, 1764547200000);
    const hero = state.heroes['hero:' + id];
    for (const [i, slot] of (['helmet','armor','leggings','boots'] as const).entries()) {
        if (!sets.length) break;
        const row = config.equipment.find(e => e.slot === slot && e.setId === sets[i % sets.length])!;
        const uid = 'item:' + i;
        state.items[uid] = {uid, blueprintId: row.id, enhanceLevel: 0, affixes: []};
        hero.equipment[slot] = uid;
    }
    const map = config.maps[1];
    const boss = map.grid!.cells.find(c => c.type === 'boss')!;
    state.expedition = {
        mode:'grid', id:'probe', seed:1, attempt:1, mapId:map.id, nextNodeIndex:0,
        pendingNodeId:boss.nodeId!, pendingGridCell:boss.x + ',' + boss.y,
        pendingSettlementKey:'probe', pendingEventId:null,
    };
    return buildNodeBattle(state, { ...config, equipment })!;
}

describe('S2 首组、补发与战斗', () => {
    it.each([false,true])('南中练兵只补首通前实际参战者至34级，基础经验可越级，已首通=%s', cleared => {
        const w = newWorld({unlockAllMaps:true});
        const map = config.maps.find(m=>m.id==='map-07')!;
        const cell = map.grid!.cells.find(c=>c.type==='battle')!;
        bossBattleInit(map.id, w, 'initial', 33);
        const key = 'sgcity.save.main';
        const save = JSON.parse(w.storage.get(key)!);
        const state = save.state;
        state.maps[map.id].firstCleared = cleared;
        const [a,b,c,d] = state.formation.filter((uid:string)=>uid && uid!=='hero:h10001');
        state.heroes['hero:h10001'].level = 80; // 由高等级关羽带队，其他人专测经验边界。
        const needed = config.balance.xpPerLevel[32];
        state.heroes[b].exp = needed - cell.exp - 1;
        state.heroes[c].exp = needed - 1;
        state.heroes[d].injured = 1;
        state.expedition.pendingNodeId = cell.nodeId;
        state.expedition.pendingGridCell = cell.x + ',' + cell.y;
        w.storage.set(key, JSON.stringify(save));
        const session = reopen(w);
        const init = session.nodeBattle()!;
        expect(init.allies.some(h=>h.uid===d)).toBe(false);
        const r = playBattleTraced(init,'manual');
        expect(r.summary.outcome).toBe('win');
        const settle = () => expectOk(session.settleBattle(state.expedition.pendingSettlementKey,r.summary,r.timeline),'练兵');
        settle();
        expect(settle().duplicate).toBe(true);
        const team = reopen(w).state.heroes;
        expect(team[a].exp).toBe(cell.exp * (cleared ? 1 : 4));
        expect(team[b]).toMatchObject(cleared ? {level:33,exp:needed-1} : {level:34,exp:0});
        expect(team[c]).toMatchObject({level:34,exp:cell.exp-1});
        expect(team[d].exp).toBe(0);
    });
    it('疾风开场优先，坚守只开一次盾，破阵只追击已有集火，混搭无四件效果', () => {
        const swift = setup('H001','SET-JIFENG');
        swift.allies[0].stats.spd = 1;
        const first = playBattleTraced(swift,'auto').events.find(e => e.type==='attack');
        expect(first?.data).toMatchObject({actor:'hero:H001'});
        const fort = setup('H001','SET-JIANSHOU');
        const shields = playBattleTraced(fort,'auto').events.filter(e => e.type==='shield' && (e.data as any).source==='hero:H001');
        expect(shields).toHaveLength(1);
        expect(shields[0].data).toMatchObject({amount:Math.floor(fort.allies[0].stats.hp / 5)});
        const hit = setup('H001','SET-POZHEN');
        hit.allies = [hit.allies[0]];
        hit.allies[0].stats.hp = 100000;
        hit.allies[0].stats.atk = 500;
        const events = playBattleTraced(hit,'auto').events;
        const attacks = events.filter(e=>e.type==='attack' && (e.data as any).actor==='hero:H001');
        const extra = events.filter(e=>e.type==='damage' && (e.data as any).skillId==='set-pozhen');
        expect(extra.length).toBeGreaterThan(0);
        expect(extra[0].tick).toBeGreaterThan(attacks[0].tick);
        expect(extra.length).toBeLessThan(attacks.length);
        expect(setup('H001','SET-JIANSHOU','SET-JIFENG').allies[0].blueSet).toBeUndefined();
    });
    it('选择带治疗只替换一人，治疗者重伤时不覆盖方案', () => {
        const w = newWorld();
        expectOk(w.session.recruitHero('H004'),'招募');
        expectOk(w.session.recruitHero('h10093'),'招募');
        const key = 'sgcity.save.main';
        const save = JSON.parse(w.storage.get(key)!);
        for (const hero of Object.values(save.state.heroes) as any[]) if (hero.heroId !== 'H140') hero.level = 10;
        w.storage.set(key,JSON.stringify(save));
        w.session = reopen(w);
        const id = w.session.state.squads[1].id;
        const strong = expectOk(w.session.autoFormation(id),'战力');
        expect(strong).not.toContain('hero:H140');
        const team = expectOk(w.session.autoFormation(id,true),'治疗');
        expect(team.filter(uid=>!strong.includes(uid))).toEqual(['hero:H140']);
        const hurt = JSON.parse(w.storage.get(key)!);
        hurt.state.heroes['hero:H140'].injured = 1;
        w.storage.set(key,JSON.stringify(hurt));
        w.session = reopen(w);
        expect(w.session.autoFormation(id,true).ok).toBe(false);
        expect(w.session.state.squads[1].slots).toEqual(team);
    });
    it('按战力排布一次只改指定方案，重开保留', () => {
        const w = newWorld();
        const active = w.session.state.formation.slice();
        expectOk(w.session.recruitHero('H004'), '招募');
        let changes = 0;
        w.session.subscribe(() => changes++);
        const slots = expectOk(w.session.autoFormation(w.session.state.squads[1].id), '自动排布');
        expect(changes).toBe(1);
        expect(slots).toContain('hero:H004');
        const after = reopen(w).state;
        expect(after.formation).toEqual(active);
        expect(after.squads[1].slots).toEqual(slots);
    });
    it('见习者不占战位，正式首胜才发经验及精髓，重开不追发第二份', () => {
        const w = newWorld();
        const uid = 'hero:H004';
        expectOk(w.session.recruitHero('H004'), '招募');
        expectOk(w.session.setTrainee(uid), '见习');
        const init = bossBattleInit('map-01', w, 'initial', 10);
        expect(init.allies.some(a => a.uid === uid)).toBe(false);
        const run = playBattleTraced(init, 'manual');
        const key = w.session.state.expedition!.pendingSettlementKey!;
        const before = w.session.state.essence;
        expectOk(w.session.settleBattle(key, run.summary, run.timeline), '首胜');
        const after = reopen(w).state;
        const trainee = after.heroes[uid];
        expect(trainee.level + trainee.exp).toBeGreaterThan(1);
        expect(trainee.level).toBeLessThanOrEqual(9);
        expect(after.essence).toBe(before + 10);
        expect(after.essenceLedger.filter(e => e.sourceId === 'map-01')).toHaveLength(1);
    });
    it('旧档按首通追补，百层 44，整塔加八图 740，重复迁移不叠加', () => {
        const state = createInitialState(config, 1764547200000);
        const before = state.essence;
        for (const limit of [100, config.towerFloors.length]) {
            for (const row of config.towerFloors.slice(0, limit)) {
                state.tower.floors[row.floor] = {firstCleared:true} as typeof state.tower.floors[number];
            }
            reconcileState(state,config);
            expect(state.essence - before).toBe(limit === 100 ? 44 : 660);
        }
        for (const map of config.maps) state.maps[map.id].firstCleared = true;
        reconcileState(state,config);
        reconcileState(state,config);
        expect(state.essence - before).toBe(740);
        expect(state.essenceLedger.at(-1)?.balance).toBe(state.essence);
    });
    it('演练原样可复现，单人变更不写档，指定方案保存一次且不覆盖个人战术', () => {
        const w = newWorld();
        const init = setup('H001');
        const played = playBattleTraced(init,'manual');
        const original = JSON.stringify([init,w.session.state,w.storage.get('sgcity.save.main')]);
        const base = rehearse(init,played.timeline);
        expect(base.summary.checksum).toBe(played.summary.checksum);
        expect(battleReview(init,base).first).toBeTruthy();
        const actor = init.allies[0];
        rehearse(init,played.timeline,{uid:actor.uid,target:'backEnemy'});
        expect(JSON.stringify([init,w.session.state,w.storage.get('sgcity.save.main')])).toBe(original);
        const rules = {[actor.skills[0].id]:{target:'backEnemy' as const}};
        let commits = 0;
        w.session.subscribe(()=>commits++);
        expectOk(w.session.setSquadTactics(w.session.state.activeSquadId,actor.uid,rules,'preset'),'保存方案');
        expect(commits).toBe(1);
        const fresh = reopen(w);
        expect(fresh.state.squads[0].tactics[actor.uid]).toEqual(rules);
        expect(fresh.state.heroes[actor.uid].tactics).toBeUndefined();
    });
    it('首组不重抽，重开保留已购并可换组', () => {
        const w = newWorld();
        const group = w.session.state.tavern.candidates;
        expect(group.map(c => c.heroId)).toEqual(['H004', 'h10093', 'H035']);
        expectOk(w.session.recruitCandidate(group[0].candidateId), '招募');
        const next = reopen(w);
        expect(next.state.tavern.candidates).toEqual(group);
        expect(next.recruitCandidate(group[0].candidateId).ok).toBe(false);
        expectOk(next.refreshTavern('manual'), '换组');
        expect(next.state.tavern.groupNo).toBe(2);
    });
    it('按地图和塔层并集补齐 104 件，旧档只补配方', () => {
        const state = createInitialState(config, 1764547200000);
        const ordinary = config.equipment.filter(e => e.quality >= 1 && e.quality <= 5);
        expect(ordinary.filter(e => e.quality <= 3).every(e => !e.forgeCost.blueprint)).toBe(true);
        expect(state.knownBlueprintIds).toHaveLength(30);
        state.knownBlueprintIds = ['eq-02-wp', 'eq-02-wp'];
        reconcileState(state, config);
        expect(state.knownBlueprintIds).toHaveLength(31);
        expect(state.knownBlueprintIds).toContain('eq-02-wp');
        for (const [i,n] of [55,80,84,88,92].entries()) {
            state.maps[config.maps[i+1].id].firstCleared = true;
            grantEarnedRecipes(state, config);
            expect(state.knownBlueprintIds).toHaveLength(n);
        }
        const items = JSON.stringify(state.items);
        for (const f of config.towerFloors.filter(f => f.firstClearBlueprintIds.length)) {
            state.tower.floors[f.floor] = {firstCleared:true} as typeof state.tower.floors[number];
        }
        reconcileState(state, config);
        expect(state.knownBlueprintIds.slice().sort()).toEqual(ordinary.map(e => e.id).sort());
        expect(grantEarnedRecipes(state,config)).toBe(false);
        expect(JSON.stringify(state.items)).toBe(items);
    });
    it('四个部位词条相同，比较两件、四件和无成套效果时的实际战果', () => {
        // 三套白装各部位属性一致。把套装标记拆开作基线，排除换一件装备本身的数值差。
        const sample = (id: string, set: string, count: number) => {
            const keep = ['helmet','armor','leggings','boots'].slice(0,count);
            const equipment = config.equipment.map(row => row.setId === set && !keep.includes(row.slot)
                ? {...row, setId:undefined} : row);
            return probe(id, [set], equipment);
        };
        const armor = [0,2,4].map(n => createBattleRuntime(sample('H001','SET-YIYONG',n)));
        const tanks = armor.map(rt => rt.byUid.get('hero:H001')!);
        expect(tanks[1].maxHp).toBe(Math.floor(tanks[0].maxHp * 11 / 10));
        expect(tanks[1].spec.stats.def).toBe(Math.floor(tanks[0].spec.stats.def * 11 / 10));
        expect(tanks[2].maxHp).toBe(tanks[1].maxHp);
        const absorbed = tanks.map((tank,i) => {
            const hit = Math.ceil(tank.maxHp / 5);
            dealDamage(armor[i],armor[i].enemies[0],tank,hit,'attack',null,null);
            return hit - (tank.maxHp - tank.hp);
        });
        expect(absorbed).toEqual([0,0,Math.floor(tanks[2].maxHp*15/100)]);
        const hunting = [0,2,4].map(n => sample('H014','SET-YOULIE',n));
        const speed = hunting.map(init => init.allies.find(a=>a.uid==='hero:H014')!.stats.spd);
        expect(speed[1]).toBe(Math.floor(speed[0]*11/10));
        expect(speed[2]).toBe(speed[1]);
        expect(hunting.map(init => rehearse(init,[]).events.filter(e => e.type === 'damage'
            && (e.data as {skillId?:string}).skillId === 'set-youlie').length)).toEqual([0,0,1]);
        const heal = [0,2,4].map(n => {
            const rt = createBattleRuntime(sample('H140','SET-RENXIN',n));
            const ally = rt.allies[0];
            ally.hp -= 250;
            applyState(rt,rt.enemies[0],ally,'defDown',10,600,{polarity:'debuff'});
            healUnit(rt,rt.byUid.get('hero:H140')!,ally,100);
            return [ally.hp - (ally.maxHp - 250), ally.states.some(s => s.polarity === 'debuff')];
        });
        expect(heal).toEqual([[100,true],[120,true],[120,false]]);
    });
    it('仁心急救有实际治疗，满血和无减益都不消耗净化', () => {
        const init = setup('H140','SET-RENXIN');
        const rt = createBattleRuntime(init);
        const doctor = rt.byUid.get('hero:H140')!;
        const target = rt.allies[0];
        const debuff = () => applyState(rt,rt.enemies[0],target,'defDown',10,600,{polarity:'debuff'});
        target.hp -= 200;
        healUnit(rt,doctor,target,100);
        expect(doctor.healingDone).toBe(120);
        expect(doctor.cleansed).toBeFalsy();
        target.hp = target.maxHp;
        debuff();
        healUnit(rt,doctor,target,100);
        expect(doctor.cleansed).toBeFalsy();
        target.hp -= 200;
        healUnit(rt,doctor,target,100);
        expect(target.states.filter(s => s.polarity === 'debuff')).toHaveLength(0);
        debuff();
        healUnit(rt,doctor,target,100);
        expect(target.states.some(s => s.polarity === 'debuff')).toBe(true);
        init.allies[0].startHpPermille = 400;
        const battle = new BattleSessionImpl(init);
        const live = (battle as unknown as {rt: typeof rt}).rt;
        applyState(live, live.enemies[0], live.allies[0], 'defDown', 10, 600, {polarity:'debuff'});
        battle.advance(180);
        expect(live.byUid.get('hero:H140')!.cleansed).toBe(true);
        const {events} = playBattleTraced(init,'manual');
        expect(events.some(e => e.type === 'skill' && (e.data as any).skillId === 'role-aid')).toBe(true);
    });
    it('义勇先盾后伤，游猎只追击一次，混搭没有四件特效', () => {
        const rt = createBattleRuntime(setup('H001','SET-YIYONG'));
        const unit = rt.allies[0];
        const hit = Math.ceil(unit.maxHp / 5);
        for (let i = 0; i < 2; i++) dealDamage(rt,rt.enemies[0],unit,hit,'attack',null,null);
        expect(unit.hp).toBe(unit.maxHp - 2*hit + Math.floor(unit.maxHp * 150 / 1000));
        const {events} = playBattleTraced(setup('H014','SET-YOULIE'),'manual');
        expect(events.filter(e => e.type === 'damage' && (e.data as any).skillId === 'set-youlie')).toHaveLength(1);
        const mixed = setup('H140','SET-RENXIN','SET-YOULIE').allies.find(u=>u.uid==='hero:H140')!;
        expect(mixed.whiteSets).toMatchObject({mercy:true, follow:false, cleanse:false});
    });
    it('周仓只替战友承担一次点名，倒地者不能挡刀', () => {
        const init = setup('H001');
        init.allies.forEach((u,i) => {
            u.stats.hp = 10000;
            u.startHpPermille = i === 1 ? 600 : 1000;
        });
        const events = playBattleTraced(init,'manual').events;
        const cover = events.filter(e => e.type === 'damage' && (e.data as any).skillId === 'role-cover');
        expect(cover).toHaveLength(1);
        expect(cover[0].data).toMatchObject({target:'hero:H001',amount:47});
        expect(events.some(e=>e.tick===cover[0].tick && (e.data as any).skillId==='skill-e0290-mark'
            && (e.data as any).amount===48)).toBe(true);
        const battle = new BattleSessionImpl(init);
        const live = (battle as unknown as {rt: ReturnType<typeof createBattleRuntime>}).rt;
        const guard = live.byUid.get('hero:H001')!;
        dealDamage(live,live.enemies[0],guard,guard.maxHp * 2,'attack',null,null);
        battle.advance(1);
        expect(guard.downed).toBe(true);
        const later = battle.advance(1500);
        expect(later.some(e => e.type === 'damage' && (e.data as any).skillId === 'skill-e0290-mark')).toBe(true);
        expect(later.some(e => (e.data as any).skillId === 'role-cover')).toBe(false);
    });
});

function wounded(layers: number) {
    const w = newWorld();
    const env = JSON.parse(w.storage.get('sgcity.save.main')!);
    env.state.heroes['hero:H001'].injured = layers;
    w.storage.set('sgcity.save.main',JSON.stringify(env));
    w.session = reopen(w);
    return w;
}

describe('S3 自愈与庄园', () => {
    it('29+1 分钟跨读档先自愈，再按剩余层扣药；90 分钟离线痊愈', () => {
        const w = wounded(3);
        w.advanceClock(29*60000);
        expect(w.session.recoverySeconds('hero:H001')).toBe(60);
        w.session = reopen(w);
        w.advanceClock(60000);
        expectOk(w.session.recoverHero('hero:H001'),'治疗');
        expect(w.session.state.resources.herb).toBe(1);
        expect(w.session.state.heroes['hero:H001'].recoverySince).toBeUndefined();
        const offline = wounded(3);
        offline.advanceClock(90*60000);
        expect(reopen(offline).state.heroes['hero:H001'].injured).toBe(0);
    });
    it('三次十分钟收取、回拨和重复打开不会多次恢复', () => {
        const w = wounded(3);
        for (let i=0;i<3;i++) { w.advanceClock(600000); w.session.collectProduction(); }
        expect(w.session.state.heroes['hero:H001'].injured).toBe(2);
        w.advanceClock(-1800000);
        expect(reopen(w).state.heroes['hero:H001'].injured).toBe(2);
        w.advanceClock(1800000);
        expect(reopen(w).state.heroes['hero:H001'].injured).toBe(2);
    });
    it('改派前结旧产，撤工后按基础产量；碎片收取等于整收', () => {
        function run(steps: number) {
            const w = newWorld();
            const s = w.session;
            expect(s.assignManorWorkers({herb:1}).ok).toBe(false);
            expectOk(s.assignManorWorkers({silver:2}), '派工');
            expect(s.getManorView().lines.find(l=>l.key==='silver')!.perHour).toBe(75);
            for(let i=0;i<steps;i++) { w.advanceClock(1800000/steps); s.collectProduction(); }
            expectOk(s.assignManorWorkers({}), '撤工');
            w.advanceClock(1800000);
            s.collectProduction();
            expect(s.state.resources.silver).toBe(1262);
            return [s.state.resources,s.state.productionRemainder,s.state.productionFraction];
        }
        expect(run(60)).toEqual(run(1));
    });
});
