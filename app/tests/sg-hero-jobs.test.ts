import { describe, expect, it } from 'vitest';
import { bossBattleInit, config, expectOk, newWorld, reopen, tables } from './sg-testkit';
import { heroJobs, jobIds } from '../assets/scripts/standalone/contract/heroJobs';
import { loadSgcityConfig } from '../assets/scripts/standalone/data';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { equipProblem } from '../assets/scripts/standalone/domain/weaponRules';
import { rosterClassOptions, rosterMatch } from '../assets/scripts/standalone/ui/heroRoster';
import { reconcileState } from '../assets/scripts/standalone/domain/state';

const key = 'sgcity.save.main';
const uid = (id:string) => 'hero:' + id;
const hero = (name:string) => config.heroes.find(h => h.name === name)!;
const weapon = (kind:string, tier=1) => config.equipment.find(e => e.weaponKind === kind && e.quality === tier)!;
const signature = (name:string) => config.equipment.find(e => e.ownerHeroId === hero(name).id && e.slot === 'weapon')!;

describe('兵器职业独立于战法', () => {
    it('180 人各有唯一职业，33 张普通蓝图，60 件专武归属和兵器均一致', () => {
        expect(config.heroes).toHaveLength(180);
        expect(rosterClassOptions(config)).toEqual(['', ...jobIds]);
        expect(jobIds.map(id=>config.heroes.filter(h=>h.jobId===id).length)).toEqual([32,28,3,13,5,11,28,35,17,4,4]);
        expect(config.equipment.filter(e=>e.slot==='weapon' && !e.ownerHeroId)).toHaveLength(33);
        expect(config.equipment.filter(e=>e.slot==='weapon' && e.ownerHeroId)).toHaveLength(60);
        expect(config.heroes.filter(h=>heroJobs[h.jobId].armor==='iron')).toHaveLength(92);
        for (const [n,k,form] of [['关羽','blade','长柄刀'],['赵云','spear','长枪'],['张飞','spear','蛇矛'],
            ['吕布','halberd','长戟'],['典韦','halberd','双戟'],['张辽','halberd','月牙戟'],['华佗','needle','银针'],
            ['诸葛亮','feather','羽扇'],['曹操','sword','佩剑'],['祝融','blade','飞刀'],['黄盖','heavy','铁鞭']]) {
            expect(hero(n).jobId).toBe(k);
            expect(rosterMatch(hero(n),form)).toBe(true);
            expect(signature(n).weaponKind).toBe(k);
        }
        expect(signature('文丑').name).toBe('延津破军枪');
        expect(signature('许褚').name).toBe('虎痴断岳刀');
        expect(equipProblem(config,hero('张飞').id,signature('赵云'))).toContain('专属');
        expect(equipProblem(config,hero('关羽').id,weapon('spear'))).toContain('关羽用长柄刀');
        expect(equipProblem(config,hero('赵云').id,weapon('blade'))).toContain('赵云用长枪');
        expect(equipProblem(config,hero('吴普').id,weapon('feather'))).toContain('仅限');
        expect(equipProblem(config,hero('诸葛亮').id,weapon('fan'))).toContain('仅限');
    });
    it('配置拒绝错绑专武和缺失配方', () => {
        const id=signature('关羽').id;
        expect(()=>loadSgcityConfig({...tables,equipment:tables.equipment.map(e=>e.id===id?{...e,weaponKind:'spear'}:e)})).toThrow(/专武类别/);
        expect(()=>loadSgcityConfig({...tables,equipment:tables.equipment.filter(e=>e.id!==weapon('needle',3).id)})).toThrow(/普通蓝图/);
    });
    it('新档一键穿齐五人，关羽两种进阶都持刀，转职预览与战斗招式一致', () => {
        const w=newWorld({unlockAllMaps:true});
        for(const kind of ['blade','shield','spear','bow','fan']) expectOk(w.session.forge(weapon(kind).id),kind);
        expect(expectOk(w.session.quickEquip(),'首队穿戴')).toBe(5);
        for(const n of ['关羽','周仓','廖化','王平','吴普']){
            const h=hero(n),u=w.session.state.heroes[uid(h.id)];
            expect(w.session.state.items[u.equipment.weapon!].blueprintId).toBe(weapon(h.jobId).id);
        }
        const p=w.session.previewProfession(uid('h10001'))!;
        expect(p.professionName).toBe('刀将 · 破阵');
        expect(p.branches.map(b=>b.name)).toEqual(['破锋','横扫']);
        expect(p.branches[0].stages.map(s=>s.skillName)).toEqual(['破阵劈','愈战愈勇','无双绝斩']);
        const env=newWorld({unlockAllMaps:true});
        bossBattleInit('map-02',env,'initial',30);
        const a=structuredClone(env.session.state);
        for(const [name,branchId,arr] of [
            ['关羽','branch-spear',['青龙偃月','拖刀斩·断阵','破阵劈','无双绝斩']],
            ['赵云','branch-lightcav',['龙胆枪','七进七出','追风连刺']],
            ['张飞','branch-ironwall',['蛇矛横扫','横矛断桥']],
            ['关平','branch-spear',['承刀斩','破阵劈']],
            ['甘宁','branch-spear',['锦帆连斩','破阵劈']],
        ] as const){
            const row=hero(name),id=uid(row.id);
            a.heroes[id]={uid:id,heroId:row.id,exp:0,level:90,promotion:0,equipment:{},professionId:row.classId,branchId,professionRank:3};
            a.formation[1]=id;
            const init=buildNodeBattle(a,config)!;
            const unit=init.allies.find(h=>h.uid===id)!;
            expect(unit.skills.map(s=>s.name),name).toEqual(expect.arrayContaining([...arr]));
        }
    });
    it('旧档只转换旧规则可穿物，保留实例、锁、词条、部位等级、专武、套装和分支，重载不重复', () => {
        const w=newWorld(), save=JSON.parse(w.storage.get(key)!);
        const a=save.state;
        delete a.weaponJobsMigrated;
        const add=(n:string,kind:string,branchId:string)=>{
            const h=hero(n), id=uid(h.id);
            a.heroes[id]={uid:id,heroId:h.id,level:90,exp:0,promotion:0,professionId:h.classId,branchId,
                professionRank:3,slotLevels:{weapon:4},equipment:{weapon:id+'-old'}};
            a.items[id+'-old']={uid:id+'-old',blueprintId:weapon(kind,3).id,enhanceLevel:0,locked:true,affixes:[{stat:'atk',value:9}]};
            return a.heroes[id];
        };
        const guan=add('关羽','spear','branch-spear');
        const zhao=add('赵云','blade','branch-lightcav');
        const bei=add('刘备','fan','branch-medic');
        add('诸葛亮','staff','branch-junshi');
        for (const part of ['armor','helmet','boots','leggings']) {
            const bp='m8-renxin-'+part;
            a.items[bp]={uid:bp,blueprintId:bp,enhanceLevel:0,affixes:[]};
            bei.equipment[part]=bp;
        }
        const own=signature('赵云');
        a.items.unique={uid:'unique',blueprintId:own.id,equipmentId:own.id,enhanceLevel:0,locked:true};
        a.items.fan={uid:'fan',blueprintId:'eq-01-fan',enhanceLevel:0,affixes:[]};
        w.storage.set(key,JSON.stringify(save));
        for(let i=0;i<2;i++){
            const s=reopen(w);
            expect(s.state.weaponJobsMigrated).toBe(true);
            for(const [original,kind] of [[guan,'blade'],[zhao,'spear'],[bei,'sword']] as const){
                const id=original.equipment.weapon;
                expect(s.state.heroes[original.uid]).toMatchObject({equipment:original.equipment,slotLevels:original.slotLevels,branchId:original.branchId,professionRank:3});
                expect(s.state.items[id]).toMatchObject({...a.items[id],blueprintId:weapon(kind,3).id});
            }
            expect(s.state.items.unique.blueprintId).toBe(own.id);
            expect(s.state.items['m8-renxin-armor'].tailoredArmor).toBe('iron');
            expect(s.getSetBonus(bei.uid).some(set=>set.pieces===4)).toBe(true);
            expect(s.previewEquipDelta('m8-renxin-armor',uid('H140'))?.problem).toContain('布衣');
            expect(s.state.items.fan.unboundFan).toBe(true);
            expect(s.previewEquipDelta('fan',uid('h10004'))?.problem).toBeFalsy();
            expect(s.state.items.fan.blueprintId).toBe('eq-01-fan');
            expect(Object.keys(s.state.items).length).toBe(Object.keys(a.items).length);
            expect(s.state.resources).toEqual(a.resources);
        }
        const s=reopen(w);
        expectOk(s.equipItem(uid('h10004'),'fan'),'旧扇定型');
        expect(s.state.items.fan.blueprintId).toBe('eq-01-feather');
        expect(reopen(w).reassignItem('fan',uid('H140')).ok).toBe(false);
    });
    it('模拟 180 人同档换装，兼容所有旧职业，重进不再修改',()=>{
        const state=structuredClone(newWorld().session.state);
        delete state.weaponJobsMigrated;
        const old:Record<string,string>={guard:'shield',warrior:'spear',ranger:'blade',archer:'bow',strategist:'staff',healer:'fan'};
        for(const row of config.heroes){
            const u=uid(row.id);
            state.heroes[u]={uid:u,heroId:row.id,level:1,exp:0,promotion:0,professionId:row.classId,professionRank:0,equipment:{weapon:u}};
            state.items[u]={uid:u,blueprintId:weapon(old[row.classId],2).id,enhanceLevel:0,affixes:[]};
        }
        expect(reconcileState(state,config)).toBe(true);
        for(const h of config.heroes){
            expect(state.heroes[uid(h.id)].equipment.weapon,h.name).toBe(uid(h.id));
            expect(state.items[uid(h.id)].blueprintId,h.name).toBe(weapon(h.jobId,2).id);
        }
        const snapshot=structuredClone(state);
        reconcileState(state,config);
        expect(state).toEqual(snapshot);
    });
});
