import { describe, expect, it } from 'vitest';
import { bossBattleInit, config, expectOk, newWorld, playBattleTraced, reopen, tables } from './sg-testkit';
import { loadSgcityConfig } from '../assets/scripts/standalone/data';
import { productionRates } from '../assets/scripts/standalone/domain/production';
import { resourceSourceHints } from '../assets/scripts/standalone/domain/resource-sources';
import { resourceCapacities } from '../assets/scripts/standalone/domain/state';
import type { Decree, EstateDraft, GameState } from '../assets/scripts/standalone/domain';

const hour = 3600_000;
const main = 'sgcity.save.main';
const modes: Decree[] = ['balanced', 'civil', 'military'];
const military = {'map-01':'military'} as const;
const draft = {'map-01':'military','map-02':'civil','map-03':'military','map-04':'civil'} as const;

function cleared(prepare?: (state: GameState) => void) {
    const world = newWorld();
    const envelope = JSON.parse(world.storage.get(main)!);
    const state = envelope.state as GameState;
    for (const town of Object.values(state.maps)) town.firstCleared = true;
    prepare?.(state);
    world.storage.set(main, JSON.stringify(envelope));
    world.session = reopen(world);
    return world;
}

describe('分城经营', () => {
    it('已开放和已首通分开判断，结算张角后开放，重复结算不覆盖已定政令', () => {
        const world = newWorld({ unlockAllMaps: true });
        const session = world.session;
        const before = world.storage.get(main);
        expect(expectOk(session.previewEstates({},8),'一览').cities.every(c => !c.cleared)).toBe(true);
        expect(session.issueDecrees(military).ok).toBe(false);
        expect(world.storage.get(main)).toBe(before);
        const init = bossBattleInit('map-01',world,'initial',6);
        const result = playBattleTraced(init,'manual');
        const s = world.session;
        const key = s.state.expedition!.pendingSettlementKey!;
        expectOk(s.settleBattle(key,result.summary,result.timeline),'张角');
        expect(expectOk(s.previewEstates({},8),'首通').cities.filter(c=>c.cleared).map(c=>c.name)).toEqual(['涿郡']);
        expectOk(s.issueDecrees(military),'军需');
        expect(expectOk(s.settleBattle(key,result.summary,result.timeline),'重复结算').duplicate).toBe(true);
        expect(reopen(world).state.maps['map-01'].decree).toBe('military');
    });

    it('八地全组合 × 五级庄园，派工后总量不变，四线均有产出且不占草药与残页', () => {
        const state = structuredClone(cleared().session.state);
        expect(config.maps.filter(m => m.estate)).toHaveLength(8);
        let count = 0;
        for (let level=1;level<=5;level++) {
            state.buildings.manor = level;
            state.manor.workers = {silver:1,food:1};
            const base = productionRates(state,config);
            for (let i=0;i<3**8;i++) {
                const proposal: EstateDraft = {};
                config.maps.forEach((m,j) => { proposal[m.id] = modes[Math.floor(i / (3**j)) % 3]; });
                const r = productionRates(state,config,proposal);
                if (r.herb !== base.herb || r.blueprint !== base.blueprint || Math.min(r.iron,r.food,r.silver,r.wood) <= 0
                    || r.iron+r.food+r.silver+r.wood !== base.iron+base.food+base.silver+base.wood) {
                    throw Error(JSON.stringify({level,proposal,r,base}));
                }
                count++;
            }
        }
        expect(count).toBe(32805);
    });

    it('矿料不足时，涿郡军需可把一面白盾的备料时间从 135 分钟缩到 120 分钟', () => {
        for (const mode of ['balanced','military'] as const) {
            const w = cleared(state=>{state.resources.iron=0;});
            const s = w.session;
            expectOk(s.issueDecrees({'map-01':mode}),'调配');
            w.advanceClock(2*hour);
            const receipt = expectOk(s.collectProduction(),'两小时');
            expect(receipt.gained.iron).toBe(mode==='military'?18:16);
            expect(receipt.gained.silver).toBe(mode==='military'?98:100);
            if (mode === 'balanced') {
                expect(s.forge('eq-01-shield').ok).toBe(false);
                w.advanceClock(15*60000);
                expectOk(s.collectProduction(),'补足');
            }
            expectOk(s.forge('eq-01-shield'),'打造团盾');
            expect(s.state.resources.iron).toBe(0);
        }
    });

    it('只对主动追踪且可备料的配方显示时间，考虑零头、库存、非资源门槛与已完成状态', () => {
        const w=cleared(st=>{st.resources.iron=0;});
        const s=w.session;
        const wait=()=>expectOk(s.previewEstates(military,8),'追踪预览').supply;
        expect(wait()).toBeUndefined();
        expectOk(s.trackGoal('eq-02-shield'),'尚不能打造');
        expect(wait()).toBeUndefined();
        expectOk(s.trackGoal('eq-01-shield'),'团盾');
        expect(wait()).toEqual({name:'团盾',current:135,proposed:120});
        w.advanceClock(7.5*60000);
        expect(wait()).toEqual({name:'团盾',current:128,proposed:114});
        expect(s.state.resources.iron).toBe(0);
        expectOk(s.issueDecrees(military),'颁行');
        w.advanceClock(113*60000);
        expect(wait()!.current).toBe(1);
        w.advanceClock(20000);
        expect(wait()!.current).toBe(0);
        expectOk(s.collectProduction(),'领取');
        expectOk(s.forge('eq-01-shield'),'打造');
        expect(wait()).toBeUndefined();
        expectOk(s.clearTrackedGoal(),'取消');
        expect(wait()).toBeUndefined();
    });

    it('全境向民生倾斜时精铁不足以在一次离线中备齐，试算明确提示上限', () => {
        const w=cleared(st=>{st.resources.iron=0;});
        const s=w.session;
        expectOk(s.trackGoal('eq-01-shield'),'团盾');
        const civil:EstateDraft={};
        for(const m of config.maps) civil[m.id]='civil';
        const p=expectOk(s.previewEstates(civil,8),'满民生');
        expect(p.supply).toEqual({name:'团盾',current:135,proposed:'limit'});
        expect(p.lines.find(l=>l.key==='iron')?.proposedGain).toBe(12);
    });

    it('预览先算旧收益，只读无副作用，考虑容量、时长和余数，与实际领取逐项一致', () => {
        for (const hrs of [1,8] as const) for (const tier of [1,5]) {
            const world = cleared(state=>{
                state.buildings.warehouse=tier;
                state.buildings.manor=2;
                state.manor.workers={iron:1};
                state.resources.food=resourceCapacities(state,config).food-2;
                state.resources.wood=resourceCapacities(state,config).wood-25;
            });
            const s=world.session;
            world.advanceClock(1001_999);
            const before=world.storage.get(main);
            const old=s.state;
            const p=expectOk(s.previewEstates(draft,hrs),'拟定');
            expect(p.changes).toBe(4);
            expect(p.seconds).toBe(Math.min(hrs,2+tier)*3600);
            expect(p.lines.find(l=>l.key==='food')).toMatchObject({currentGain:0,proposedGain:0});
            expect(p.lines.find(l=>l.key==='food')!.overflow).toBeGreaterThan(0);
            expect(s.state).toBe(old);
            expect(world.storage.get(main)).toBe(before);
            const receipt=expectOk(s.issueDecrees(draft),'颁行');
            expect(receipt.gained).toEqual(p.pending);
            const loaded=reopen(world);
            for (const line of p.lines) expect(loaded.state.resources[line.key]).toBe(line.stock);
            world.advanceClock(hrs*hour);
            const actual=expectOk(loaded.collectProduction(),'离线领取');
            expect(actual.elapsedSeconds).toBe(p.seconds);
            for (const line of p.lines) {
                expect(actual.gained[line.key]??0).toBe(line.proposedGain);
                expect(loaded.state.resources[line.key]).toBeLessThanOrEqual(line.capacity);
            }
            expect(expectOk(loaded.collectProduction(),'同刻再次领取').gained).toEqual({});
        }
    });

    it('当时未收的产出按原政令结算，调整派工或升级庄园后缺料提示跟着变化', () => {
        const w=cleared(), s=w.session;
        w.advanceClock(hour);
        expect(expectOk(s.issueDecrees(military),'首令').gained.iron).toBe(8);
        w.advanceClock(hour);
        expect(expectOk(s.assignManorWorkers({iron:1}),'派工').gained.iron).toBe(9);
        expect(resourceSourceHints(s.state,config,['iron']).iron).toContain('时速 11');
        w.advanceClock(hour);
        expectOk(s.upgradeBuilding('manor'),'升级');
        expect(s.state.resources.iron).toBe(128);
        expect(s.getManorView().lines.find(l=>l.key==='iron')!.perHourQuarters/4).toBe(15);
        expect(resourceSourceHints(s.state,config,['iron']).iron).toContain('时速 15');
        w.advanceClock(hour);
        expect(expectOk(s.issueDecrees({'map-01':'balanced'}),'恢复均衡').gained.iron).toBe(15);
        expect(resourceSourceHints(s.state,config,['iron']).iron).toContain('时速 13.75');
        expect(reopen(w).state.maps['map-01'].decree).toBeUndefined();
    });

    it('非法批次、未知地图、重复政令、空草案均不触发领取或落盘', () => {
        const w=cleared(st=>{st.maps['map-02'].firstCleared=false;});
        const s=w.session;
        w.advanceClock(hour);
        const old=s.state, before=w.storage.get(main);
        for (const invalid of [draft,{...military,'bad':'civil'},{...military,'map-03':'abc'},null,[]]) {
            expect(s.issueDecrees(invalid as EstateDraft).ok).toBe(false);
            expect(s.previewEstates(invalid as EstateDraft,8).ok).toBe(false);
        }
        expect(s.previewEstates(military,5 as 8).ok).toBe(false);
        expectOk(s.issueDecrees({}),'空');
        expectOk(s.issueDecrees({'map-01':'balanced'}),'不变');
        expect(s.state).toBe(old);
        expect(w.storage.get(main)).toBe(before);
    });

    it('存储故障时旧收益和多城更改一起回滚，重试只发一次', () => {
        const w=cleared(),s=w.session;
        w.advanceClock(hour);
        const prev=s.state,original=w.storage.set;
        let updates=0;
        s.subscribe(()=>{updates++;});
        w.storage.set=()=>{throw new Error('模拟写满');};
        try {
            expect(s.issueDecrees(draft)).toMatchObject({ok:false,code:'PERSISTENCE_FAILED'});
            expect(s.state).toBe(prev);
            expect(updates).toBe(0);
        } finally { w.storage.set=original; }
        expect(expectOk(s.issueDecrees(draft),'重试').gained.iron).toBe(8);
        expect(expectOk(s.issueDecrees(draft),'重入').gained).toEqual({});
        expect(updates).toBe(1);
        expect(reopen(w).state.resources.iron).toBe(108);
    });

    it('同刻反复切换、时钟回退和分段领取不多发资源，整秒与小数结余守恒', () => {
        const run=(often:boolean)=>{
            const w=cleared(st=>{st.buildings.manor=2;});
            const s=w.session;
            expectOk(s.issueDecrees(military),'军需');
            for(let i=0;i<(often?100:1);i++) {
                w.advanceClock(often?1234:123400);
                if(often) expectOk(s.collectProduction(),'分段');
            }
            expectOk(s.issueDecrees({'map-01':'civil'}),'民生');
            const prev=s.state.lastProductionAt;
            for(const mode of modes) {
                expect(expectOk(s.issueDecrees({'map-01':mode}),'同秒').gained).toEqual({});
            }
            w.advanceClock(-10000);
            expect(expectOk(s.issueDecrees({'map-01':'civil'}),'回拨').gained).toEqual({});
            expect(s.state.lastProductionAt).toBe(prev);
            w.advanceClock(10000+hour);
            expectOk(s.collectProduction(),'补时');
            return [s.state.resources,s.state.productionRemainder,s.state.productionFraction];
        };
        expect(run(true)).toEqual(run(false));
    });

    it('存档导出导入保留政令，过期引用回归均衡，异常调配配置拒绝加载', () => {
        const w=cleared(),s=w.session;
        expectOk(s.issueDecrees(military),'军需');
        const loaded=newWorld().session;
        expectOk(loaded.importSave(s.exportSaveText()),'导入');
        expect(loaded.state.maps['map-01'].decree).toBe('military');
        const record=JSON.parse(w.storage.get(main)!);
        record.state.maps['map-01'].firstCleared=false;
        record.state.maps['map-02'].decree='invalid';
        w.storage.set(main,JSON.stringify(record));
        const fixed=reopen(w);
        expect(fixed.state.maps['map-01'].decree).toBeUndefined();
        expect(fixed.state.maps['map-02'].decree).toBeUndefined();
        for (const bad of [{civil:'iron'}, {military:'herb'}, {amount:999}, {amount:0}, {name:'赤壁'}]) {
            expect(()=>loadSgcityConfig({...tables,map:tables.map.map(m=>m.id==='map-01'?{...m,estate:{...m.estate,...bad}}:m)} as typeof tables))
                .toThrow(/estate|分城/);
        }
    });
});
