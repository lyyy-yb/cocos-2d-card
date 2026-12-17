import { describe, expect, it } from 'vitest';
import { config, bossBattleInit, newWorld } from './sg-testkit';
import { createInitialState, heroStats } from '../assets/scripts/standalone/domain/state';
import { buildNodeBattle, buildTowerBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { createBattleRuntime, resistOf } from '../assets/scripts/standalone/domain/battle/state';
import { applyEffects, applyState, createEffectContext, dealDamage, gainEnergy } from '../assets/scripts/standalone/domain/battle/effects';
import { simulateBattle } from '../assets/scripts/standalone/domain/battle';
import { resolveByRule } from '../assets/scripts/standalone/domain/battle/target';
import type { BattleInit } from '../assets/scripts/standalone/contract/battle';

function dress(id: string, second = id) {
    const st = createInitialState(config,1764547200000);
    const hero = st.heroes['hero:H001'];
    for (const [i,slot] of (['armor','helmet','leggings','boots'] as const).entries()) {
        const gear = config.equipment.find(e=>e.slot===slot && e.setId==='SET-'+(i<2?id:second))!;
        const uid = 'item:' + i;
        st.items[uid] = {uid,blueprintId:gear.id,affixes:[],enhanceLevel:0};
        hero.equipment[slot] = uid;
    }
    const boss = config.maps[6].grid!.cells.find(c=>c.type==='boss')!;
    st.expedition = {id:'probe',mode:'grid',mapId:'map-07',seed:1,attempt:1,nextNodeIndex:0,
        pendingNodeId:boss.nodeId!,pendingGridCell:boss.x+','+boss.y,pendingSettlementKey:'probe',pendingEventId:null};
    const init = buildNodeBattle(st,config)!;
    const actor = init.allies.find(u=>u.uid===hero.uid)!;
    return {st,hero,init,actor};
}
function setup(set:string, job:string, pieces=4) {
    const init = bossBattleInit('map-07',newWorld({unlockAllMaps:true}),'initial',30);
    const actor = init.allies[0];
    actor.setPieces = {['SET-'+set]:pieces};
    actor.stats = {hp:10000, atk:1000,def:0,spd:100};
    const skill = config.skills.find(s=>s.id==='skill-prof-'+job+'-1')!;
    actor.skills = [actor.skills[0],skill];
    const rt = createBattleRuntime(init);
    const who = rt.allies[0];
    const cast = () => applyEffects(rt,who,skill.effects,resolveByRule(rt,who,skill.target ?? 'currentTarget'),skill.id,createEffectContext());
    return {rt,who,cast,init};
}
const hits = (rt:ReturnType<typeof createBattleRuntime>,id:string) => rt.events.filter(e=>e.type==='damage' && (e.data as any).skillId===id);

describe('职业分支 · 战斗差异',()=>{
    it('猎人标记使全队普攻增伤，刷新不叠加，技能和持续伤害不变',()=>{
        const {rt,cast}=setup('CHIBI','hunter',0);
        cast();cast();
        const foe=rt.enemies[0];
        expect(foe.states.filter(s=>s.kind==='mark' && s.polarity==='debuff')).toHaveLength(1);
        const hp=foe.hp;
        for (const kind of ['attack','skill','dot'] as const) dealDamage(rt,rt.allies[1],foe,100,kind,null,null);
        expect(hp-foe.hp).toBe(310);
    });
    it('医官救治前先净化同一人，治疗改变血量排序也不转移净化',()=>{
        const {rt,who}=setup('TIANCE','medic',0);
        const [a,b]=rt.allies;
        a.hp=Math.floor(a.maxHp*0.5);
        b.hp=Math.floor(b.maxHp*0.51);
        for (const target of [a,b]) applyState(rt,rt.enemies[0],target,'defDown',60,90,{polarity:'debuff'});
        const passive=config.skills.find(s=>s.id==='skill-prof-medic-2')!;
        applyEffects(rt,who,passive.effects,[rt.enemies[0]],'basic',createEffectContext(),'attack');
        expect(a.hp/a.maxHp).toBeGreaterThan(b.hp/b.maxHp);
        expect(a.states.some(s=>s.kind==='defDown')).toBe(false);
        expect(b.states.some(s=>s.kind==='defDown')).toBe(true);
    });
    it('烈枪前排主伤害，后排只受一次溅射，骁骑四段分别选人',()=>{
        const fire=setup('CHIBI','firespear',0);
        fire.cast();
        const targets=hits(fire.rt,'skill-prof-firespear-1').map(e=>(e.data as any).target);
        expect(targets).toEqual([fire.rt.enemies[0].uid, ...fire.rt.enemies.map(e=>e.uid)]);
        const cav=setup('CHIBI','heavycav',0);
        cav.cast();
        const strikes=hits(cav.rt,'skill-prof-heavycav-1');
        expect(strikes).toHaveLength(4);
        expect(new Set(strikes.map(e=>(e.data as any).target)).size).toBe(2);
    });
});

describe('高阶套装 · 实穿与触发',()=>{
    it.each(['CHIBI','DUCHAO','TIANCE','WUSHUANG','BUMIE','HUANYING','FENTIAN','SHENJI','ZHENGUO'])('%s 三件对照不触发四件专有收益', id=>{
        const {rt,who,cast,init}=setup(id,id==='DUCHAO'?'taoshi':'talisman',3);
        init.enemies[0].startHpPermille=400;
        const opening=simulateBattle({...init,maxTicks:1}).events;
        expect(opening.some(e=>e.type==='energy' && (e.data as any).amount===250)).toBe(false);
        expect(opening.some(e=>e.type==='state' && (e.data as any).target===who.uid
            && ['atkUp','defUp'].includes((e.data as any).state))).toBe(false);
        cast();cast();who.energy=0;cast();
        expect(rt.events.some(e=>e.type==='energy' && (e.data as any).amount===180)).toBe(false);
        if (id==='HUANYING') {
            applyState(rt,who,who,'dodgeUp',900,600,{polarity:'buff'});
            dealDamage(rt,rt.enemies[0],who,100,'attack',null,null);
        }
        if (id==='BUMIE') {
            dealDamage(rt,rt.enemies[0],who,20000,'skill',null,null);
            expect(who.downed).toBe(true);
        }
        expect(rt.events.some(e=>e.type==='damage' && (e.data as any).skillId?.startsWith('set-'))).toBe(false);
    });
    it.each(['CHIBI','DUCHAO','TIANCE','WUSHUANG','BUMIE','HUANYING','FENTIAN','SHENJI','ZHENGUO'])('%s 主线和塔均按实穿装配，卸下立即失去四件', id=>{
        const {st,hero,actor} = dress(id);
        expect(actor.setPieces?.['SET-'+id]).toBe(4);
        st.tower.pendingSettlementKey='tower:150:3,4';
        st.tower.floorRun={floor:150,seed:6550,pendingCell:'tower:150:3,4',battlesWon:[]} as typeof st.tower.floorRun;
        const tower = buildTowerBattle(st,config)!;
        expect(tower.allies.find(u=>u.uid===hero.uid)!.setPieces).toEqual(actor.setPieces);
        delete hero.equipment.armor;
        expect(buildTowerBattle(st,config)!.allies.find(u=>u.uid===hero.uid)!.setPieces?.['SET-'+id]).toBe(3);
    });
    it('天策与神机混搭，增益延长40%，不延长减益，不加开场能量',()=>{
        const {init,actor}=dress('TIANCE','SHENJI');
        const rt=createBattleRuntime(init), source=rt.byUid.get(actor.uid)!;
        applyState(rt,source,source,'atkUp',50,100,{polarity:'buff'});
        applyState(rt,source,rt.enemies[0],'defDown',50,100,{polarity:'debuff'});
        expect(source.states[0].remaining).toBe(140);
        expect(rt.enemies[0].states[0].remaining).toBe(100);
        const opening=(b:BattleInit)=>simulateBattle({...b,maxTicks:1}).events.filter(e=>e.type==='energy' && (e.data as any).amount===250);
        expect(opening(init)).toHaveLength(0);
        const full=dress('TIANCE');
        full.actor.energyGainPermille=1500;
        expect(opening(full.init)).toHaveLength(1);
    });
    it('赤壁减灼烧，敌方变阵才出现自身攻防增益',()=>{
        const {init,actor}=dress('CHIBI');
        expect(resistOf(createBattleRuntime(init).byUid.get(actor.uid)!,'burn')).toBe(250);
        const trigger=()=>simulateBattle({...init,maxTicks:1}).events.filter(e=>e.type==='state'
            && (e.data as any).target===actor.uid && (e.data as any).durationTicks===180);
        expect(trigger()).toHaveLength(0);
        init.enemies[0].startHpPermille=400;
        expect(trigger().map(e=>(e.data as any).state)).toEqual(['atkUp','defUp']);
    });
    it('毒巢群毒减疗覆盖两人，补毒不消层且有冷却',()=>{
        const {rt,cast}=setup('DUCHAO','taoshi');
        cast(); cast();
        for(const e of rt.enemies) {
            expect(e.states.find(s=>s.kind==='poison')?.perTick).toBe(234);
            expect(e.states.find(s=>s.kind==='plague')?.value).toBe(260);
        }
        expect(hits(rt,'set-duchao')).toHaveLength(1);
        rt.tick=120;cast();
        expect(hits(rt,'set-duchao')).toHaveLength(2);
    });
    it('焚天每名被击伤者补一跳，燃烧仍在；二件只有增伤',()=>{
        for(const n of [2,4]) {
            const {rt,cast}=setup('FENTIAN','talisman',n);
            cast();
            expect(rt.enemies.map(u=>u.states.find(s=>s.kind==='burn')?.perTick)).toEqual([280,280]);
            expect(hits(rt,'set-fentian')).toHaveLength(n===4?2:0);
        }
    });
    it('无双追击只触发一次，不占用下一行动',()=>{
        const {rt,cast,who}=setup('WUSHUANG','crossbow');
        cast();cast();
        expect(hits(rt,'set-wushuang')).toHaveLength(1);
        expect(who.nextActionTick).toBe(0);
    });
    it('不灭保命与护盾不重复触发，第二次致命伤倒地',()=>{
        const {rt,who}=setup('BUMIE','ironwall');
        const hit=()=>dealDamage(rt,rt.enemies[0],who,20000,'skill','test',null);
        hit();expect([who.hp,who.shield,who.downed]).toEqual([1,2300,false]);
        hit();expect(who.downed).toBe(true);
    });
    it('幻影直接闪避反击，持续伤害和冷却中不触发',()=>{
        const {rt,who}=setup('HUANYING','heavycav');
        applyState(rt,who,who,'dodgeUp',900,600,{polarity:'buff'});
        const hit=(kind:'attack'|'dot')=>dealDamage(rt,rt.enemies[0],who,100,kind,null,null);
        hit('dot');expect(hits(rt,'set-huanying')).toHaveLength(0);
        hit('attack');hit('attack');expect(hits(rt,'set-huanying')).toHaveLength(1);
        rt.tick=90;hit('attack');expect(hits(rt,'set-huanying')).toHaveLength(2);
    });
    it('神机攻防回能和三动回复分开算',()=>{
        const {rt,who,cast}=setup('SHENJI','talisman');
        who.energy=0;gainEnergy(rt,who,100,'take');expect(who.energy).toBe(120);
        cast();cast();who.energy=0;cast();
        expect(rt.events.filter(e=>e.type==='energy' && (e.data as any).amount===180)).toHaveLength(1);
    });
    it('镇国两人同穿只发一组全队攻防，二件放大实装面板',()=>{
        const {st,hero,actor,init}=dress('ZHENGUO');
        const plain = {...config,equipment:config.equipment.map(e=>({...e,setId:undefined}))};
        const stats=heroStats(st,plain,hero);
        expect(actor.stats.atk).toBe(Math.floor(stats.atk*110/100));
        expect(actor.stats.def).toBe(Math.floor(stats.def*112/100));
        init.allies[1].setPieces=actor.setPieces;
        const buffs=simulateBattle({...init,maxTicks:1}).events.filter(e=>e.type==='state' && (e.data as any).durationTicks===240);
        expect(buffs).toHaveLength(init.allies.length*2);
    });
});
