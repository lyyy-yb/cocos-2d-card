import { expect, it } from 'vitest';
import { mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { bossBattleInit, config, expectOk, newWorld, playBattle, reopen } from './sg-testkit';
import { buildNodeBattle, buildTowerBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { tacticNames } from '../assets/scripts/standalone/contract/heroJobs';
import type { GameState } from '../assets/scripts/standalone/domain/types';

// 评审候选只在测试内替换战法。固定成长、个人技、装备档和队友，测站位、普攻与进阶分支的影响。
const changes:Record<string,string>={
    H032:'strategist', H054:'warrior', H065:'guard', H083:'guard', H090:'strategist', H101:'guard',
    H107:'archer', H112:'ranger', H133:'strategist', H137:'guard', H159:'guard', H161:'warrior',
    H171:'strategist', H173:'strategist',
};
function scenario(map:string, level:number, floor=0) {
    const w=newWorld({unlockAllMaps:true});
    if(floor){
        const key='sgcity.save.main', s=JSON.parse(w.storage.get(key)!);
        s.state.maps['map-01'].firstCleared=true;
        s.state.tower.maxUnlocked=floor;
        s.state.tower.maxCleared=floor-1;
        w.storage.set(key,JSON.stringify(s));
        w.session=reopen(w);
        expectOk(w.session.challengeTowerFloor(floor),'试炼塔');
    } else bossBattleInit(map,w,'initial',level);
    return {map,level,floor,state:structuredClone(w.session.state)};
}

it('14 人战法试配 · 同队、同装备、同种子，现有战法和候选战法逐对跑完',()=>{
    const cases=[scenario('map-01',3),scenario('map-02',10),scenario('map-03',19),
        scenario('map-02',12),scenario('map-03',21),
        scenario('塔 50',30,50),scenario('塔 150',60,150),
        scenario('塔 250',30,250),scenario('塔 350',30,350),scenario('塔 450',30,450),
        scenario('塔 500',60,500),scenario('塔 600',60,600),scenario('塔 900',60,900)];
    const lines=['武将,原战法,候选战法,关卡,等级,分支顺序,种子,原胜负,新胜负,原剩余生命千分比,新剩余生命千分比,原回合,新回合,原存活,新存活'];
    for(const [id,change] of Object.entries(changes)){
        const row=config.heroes.find(h=>h.id===id)!;
        const target=config.heroes.find(h=>h.classId===change && h.basicSkillId.startsWith('skill-basic-'))!;
        expect(target).toBeDefined();
        const alt={...config,heroes:config.heroes.map(h=>h===row?{...h,classId:change,basicSkillId:target.basicSkillId}:h)};
        for(const c of cases) for (const route of c.floor?[0,1]:[0]) {
            const init=[config,alt].map(source=>{
                const state:GameState=structuredClone(c.state);
                const candidate=source.heroes.find(h=>h.id===id)!;
                const front=source.classes.find(k=>k.id===candidate.classId)!.defaultSlot==='front';
                const team=['H001','h10001',front?id:'H008','H014','H140',front?'H008':id];
                state.formation=team.map(key=>'hero:'+key);
                if(state.tower.floorRun)state.tower.floorRun.formation=[...state.formation];
                for(const h of team){
                    const profile=source.heroes.find(r=>r.id===h)!;
                    const uid='hero:'+h;
                    const gear=source.equipment.find(e=>e.weaponKind===profile.jobId && e.quality===1)!;
                    state.items[uid]={uid,blueprintId:gear.id,affixes:[],enhanceLevel:0};
                    const rank=c.level>=60?2:c.level>=30?1:0;
                    const branches=source.professions.filter(b=>b.classId===profile.classId);
                    state.heroes[uid]={uid,heroId:h,level:c.level,exp:0,promotion:0,equipment:{weapon:uid},professionRank:rank,
                        professionId:profile.classId,branchId:rank?branches[h===id?route:0].id:undefined};
                }
                const battle=c.floor?buildTowerBattle(state,source)!:buildNodeBattle(state,source)!;
                expect(battle.allies).toHaveLength(6);
                return battle;
            });
            expect(init[0].enemies).toEqual(init[1].enemies);
            for(const seed of [7,31,71]){
                const [a,b]=init.map(battle=>playBattle({...battle,seed},'manual').summary);
                expect(a.rounds).toBeGreaterThan(0);
                expect(b.rounds).toBeGreaterThan(0);
                lines.push([row.name,tacticNames[row.classId],tacticNames[change],c.map,c.level,c.floor?route+1:0,seed,
                    a.outcome,b.outcome,a.allyHpPermille,b.allyHpPermille,a.rounds,b.rounds,a.allyAlive,b.allyAlive].join(','));
            }
        }
    }
    expect(lines.length).toBe(883);
    if(process.env.SG_JOB_EVIDENCE==='1'){
        const root=resolve('../docs/evidence/2026-12-18-十一职业与兵器');
        mkdirSync(root,{recursive:true});
        writeFileSync(resolve(root,'战法试配.csv'),'\ufeff'+lines.join('\r\n')+'\r\n');
    }
},90000);
