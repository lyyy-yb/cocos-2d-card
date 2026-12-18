import { describe, it, expect } from 'vitest';
import { bossBattleInit, config, expectOk, newWorld, playBattleTraced, reopen } from './sg-testkit';
import { candidateTrial } from '../assets/scripts/standalone/domain/lineupTrial';
import { reserveCap, validateGameState } from '../assets/scripts/standalone/domain/state';
import { contributions, spotlight } from '../assets/scripts/standalone/domain/battle/contribution';
import { rehearse } from '../assets/scripts/standalone/domain/battle';

function recovered() {
    const w = newWorld();
    const init = bossBattleInit('map-01', w, 'initial', 6);
    const run = playBattleTraced(init, 'manual');
    const key = w.session.state.expedition!.pendingSettlementKey!;
    expectOk(w.session.settleBattle(key, run.summary, run.timeline), '战斗结算');
    const loot = expectOk(w.session.previewRewardReturn(), '预览入仓');
    expectOk(w.session.returnWithRewards(loot), '回城');
    const game = reopen(w);
    if (game.state.heroes['hero:H001'].injured) expectOk(game.recoverHero('hero:H001'),'治疗周仓后再参加试演');
    return {w, game, init, run, key};
}

describe('酒馆 · 同级试演', () => {
    it('新档不剧透，未结算战斗、无效记录和过期候选均不能试演', () => {
        const world = newWorld();
        const s = world.session;
        const id = s.state.tavern.candidates[0].candidateId;
        expect(candidateTrial(s.state, config, id, 'hero:H001')).toBeNull();
        expect(validateGameState({...s.state, lastEncounter:{ flags:[false] }})).toBe(false);
        bossBattleInit('map-01', world, 'initial', 6);
        expect(world.session.state.lastEncounter).toBeUndefined();
        const {game} = recovered();
        const offer = game.state.tavern.candidates[0].candidateId;
        expectOk(game.refreshTavern('manual'),'刷新');
        expect(candidateTrial(game.state, config, offer, 'hero:H001')).toBeNull();
    });
    it('回城和读档后保留首通前敌情，三位候选可反复替换，结算、伤势和全部编队保持原样', () => {
        const {w,game,init,key,run} = recovered();
        const save = w.storage.get('sgcity.save.main');
        const before = JSON.stringify(game.state);
        const off = game.state.tavern.candidates;
        expect(off.map(c=>c.heroId).sort()).toEqual(['H004','H035','h10093']);
        for (const offer of off) {
            for (const uid of ['hero:H001','hero:h10001']) {
                const pair = candidateTrial(game.state,config,offer.candidateId,uid)!;
                expect(pair.original.enemies).toEqual(init.enemies);
                expect(pair.trial.enemies).toEqual(pair.original.enemies);
                expect(pair.trial.seed).toBe(init.seed);
                const slot = pair.original.allies.find(a=>a.uid===uid)!.slot;
                expect(pair.trial.allies.find(a=>a.uid===pair.uid)!.slot).toBe(slot);
                expect(pair.trial.allies.some(a=>a.uid===uid)).toBe(false);
                expect(rehearse(pair.trial,[]).summary).toEqual(rehearse(pair.trial,[]).summary);
            }
        }
        expect(expectOk(game.settleBattle(key,run.summary,run.timeline),'重入').duplicate).toBe(true);
        expect(JSON.stringify(game.state)).toBe(before);
        expect(w.storage.get('sgcity.save.main')).toBe(save);
        expectOk(game.recruitCandidate(off[0].candidateId),'手动招募');
        expect(game.state.heroes['hero:'+off[0].heroId].level).toBe(1);
        expect(candidateTrial(game.state,config,off[0].candidateId,'hero:H001')).toBeNull();
    });
    it('按健康首发估算见习上限，实际结算只采参战者等级', () => {
        const {state} = newWorld().session;
        const ids = state.formation.filter((id):id is string=>!!id);
        const heroes = {...state.heroes};
        ids.forEach((uid,i)=>heroes[uid]={...heroes[uid],level:[2,5,10,12,20][i],injured:i===4?1:0});
        expect(reserveCap({...state,heroes},config)).toBe(6);
        expect(reserveCap({...state,heroes},config,ids)).toBe(9);
        expect(reserveCap({...state,heroes},config,[])).toBe(1);
    });
});

describe('战后贡献只讲实际发生的事', () => {
    it('关羽破招后廖化才有追击，未破招不显示', () => {
        const init = bossBattleInit('map-01',newWorld(),'initial',3);
        const run = playBattleTraced(init,'manual');
        expect(spotlight(init,run,'map-01')?.text).toContain('廖化接关羽破招');
        expect(contributions(init,rehearse(init,[])).some(c=>c.text.includes('追击'))).toBe(true);
        init.allies.forEach(a => a.autoModeDefault = false);
        expect(contributions(init,rehearse(init,[])).some(c=>c.text.includes('追击'))).toBe(false);
    });
    it('周仓能分担其他人的追魂斩，自己被点名时不计', () => {
        const init = bossBattleInit('map-02',newWorld({unlockAllMaps:true}),'initial',8);
        for (const u of init.allies) {
            u.stats.hp=10000;
            u.startHpPermille=u.uid==='hero:H140'?400:1000;
        }
        expect(spotlight(init,playBattleTraced(init,'manual'),'map-02')?.uid).toBe('hero:H001');
        init.allies=init.allies.filter(a=>a.uid==='hero:H001');
        expect(contributions(init,rehearse(init,[])).some(m=>m.text.includes('分担'))).toBe(false);
    });
    it('霍峻坚守、韩当追残、孙乾群疗只在达到条件时出现', () => {
        const {game}=recovered();
        for (const offer of game.state.tavern.candidates) {
            const pair = candidateTrial(game.state,config,offer.candidateId,'hero:H001')!;
            const init=pair.trial;
            init.maxTicks=150;
            for(const enemy of init.enemies) {
                enemy.skills=enemy.skills.slice(0,1);
                enemy.stats.atk=1;
                enemy.stats.hp=30000;
                enemy.stats.def=0;
            }
            const note = () => contributions(init,rehearse(init,[])).find(c=>c.uid===pair.uid)?.text;
            expect(note()).toBeUndefined();
            for(const unit of init.allies) unit.startHpPermille=350;
            for(const enemy of init.enemies) enemy.startHpPermille=350;
            const expected:Record<string,string>={H004:'坚守',h10093:'追打',H035:'抚军'};
            expect(note(), offer.heroId).toContain(expected[offer.heroId]);
        }
    });
    it('王平实际打中远程才显示。吴普急救只统计有效恢复', () => {
        const init=bossBattleInit('map-03',newWorld({unlockAllMaps:true}),'initial',14);
        init.maxTicks=150;
        const show=()=>contributions(init,rehearse(init,[])).map(c=>c.text).join(' ');
        for (const unit of init.enemies) {
            unit.ranged=false;
            unit.stats.atk=1;
            unit.stats.hp=30000;
            unit.stats.def=0;
            unit.skills=unit.skills.slice(0,1);
        }
        expect(show()).not.toMatch(/远程|急救/);
        init.enemies[init.enemies.length-1].ranged=true;
        init.allies[0].startHpPermille=350;
        expect(show()).toContain('王平命中远程');
        expect(show()).toContain('吴普急救');
        const archer=init.allies.find(u=>u.uid==='hero:H014')!;
        archer.tactics={attackPreference:'frontEnemy'};
        if(init.enemies.length>1)expect(show()).not.toContain('王平命中远程');
    });
});

describe('皮甲小额配方', () => {
    it('两件来源不变，旧装重开保留，单件分解不能套利', () => {
        const w=newWorld();
        const s=w.session;
        for(const id of ['eq-01-ar','m8-yiyong-armor']) {
            expect(s.state.knownBlueprintIds).toContain(id);
            expect(config.equipment.find(e=>e.id===id)!.sourceMapId).toBe('map-01');
        }
        const {silver,iron}=s.state.resources;
        const item=expectOk(s.forge('eq-01-ar'),'打造皮甲');
        expect(s.state.resources).toMatchObject({silver:silver-50,iron:iron-9});
        const next=reopen(w);
        expect(next.state.items[item.uid]).toEqual(item);
        expect(expectOk(next.decomposeEquipment(item.uid),'分解')).toMatchObject({silver:25,iron:6});
        expect(next.state.resources).toMatchObject({silver:silver-25,iron:iron-3});
    });
});
