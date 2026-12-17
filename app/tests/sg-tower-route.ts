/** 八图首通直接接续塔，保留编队、装备和材料。两套预算都不扫荡、不额外等待。 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { createSession } from '../assets/scripts/standalone/domain';
import { config, expectOk, playBattleTraced, type World } from './sg-testkit';

export function towerPath(kind: 'normal' | 'elite' | 'boss') {
    const path = ['3,7','3,6'];
    if (kind === 'boss') path.push('2,6','1,6','4,6','5,6');
    path.push('3,5','3,4');
    if (kind === 'normal') path.push('3,3','3,2','3,1','3,0');
    return path;
}

export function climbTower(world: World, dir: string, name: string) {
    const useDrops = process.env.SG_TOWER_EQUIP === '1';
    if (useDrops) name += '-drops';
    if (!world.session.state.tower.maxUnlocked) throw Error('首图胜利当次必须解锁第一层');
    // 保留正式命令、存档校验和不可变状态，长测不重复序列化写盘。
    const s = createSession({config, engine:battleEngine, now:world.now, persistence:{
        load: () => ({ok:true,state:JSON.parse(JSON.stringify(world.session.state)),source:'main'}),
        save: () => true,
    }});
    const team = s.state.formation.filter((uid): uid is string => !!uid);
    const heroes = () => team.map(uid => s.state.heroes[uid]);
    const roster = () => heroes().map(h => ({
        id:h.heroId, level:h.level, promotion:h.promotion, rank:h.professionRank ?? 0,
        gear:Object.values(h.equipment).map(id => s.state.items[id!].blueprintId),
        enhance:Object.values(h.slotLevels ?? {}).reduce((sum,n) => sum + (n ?? 0),0),
    }));
    const start = roster();
    const results: unknown[] = [];
    let battles = 0;
    let herb = 0;
    for (const h of heroes()) if (h.injured) {
        const before = s.state.resources.herb;
        expectOk(s.recoverHero(h.uid), '出发前治疗');
        herb += before - s.state.resources.herb;
    }
    const report = () => writeFileSync(join(dir,name+'-tower.json'), JSON.stringify({
        start,herb,battles,cleared:s.state.tower.maxCleared,results,useDrops,
    },null,2)+'\n');
    for (let floor=s.state.tower.maxCleared+1; floor<=config.towerConfig.maxFloor; floor++) {
        if (floor % 10 === 0) {
            for (const h of heroes()) {
                if (!h.branchId) s.changeProfession(h.uid,s.previewProfession(h.uid)!.branches[0].id);
                else if ((h.professionRank ?? 0) < 3) s.advanceProfession(h.uid);
                s.promoteHero(h.uid);
            }
        }
        const kind = expectOk(s.startTowerFloor(floor), '进塔'+floor).kind;
        for (const cell of towerPath(kind)) {
            world.advanceClock(20000);
            const key = expectOk(s.advanceTowerCell(cell), floor+'层 '+cell).settlementKey;
            if (!key) continue;
            battles++;
            const init = s.nodeBattle()!;
            const result = playBattleTraced(init, 'manual');
            const boss = kind==='boss' && cell==='3,4';
            if (boss || result.summary.outcome !== 'win') {
                const auto = battleEngine.simulate(init,[]);
                const stats = (r: typeof auto | typeof result) => ({
                    outcome:r.summary.outcome, hp:r.summary.allyHpPermille, ticks:r.summary.ticks,
                    downs:r.summary.unitStats.filter(u=>u.side==='ally').reduce((a,u)=>a+u.downedCount,0),
                    interrupts:r.events.filter(e=>e.type==='chargeInterrupt').length,
                });
                results.push({floor,cell,roster:roster(),enemies:init.enemies.map(e=>e.name),
                    manual:stats(result),auto:stats(auto),essence:s.state.essence,herb:s.state.resources.herb});
                if (process.env.SG_TOWER_TRACE === '1') writeFileSync(join(dir,name+'-'+floor+'.json'),JSON.stringify(init));
            }
            expectOk(s.settleTowerBattle(key,result.summary,result.timeline),'结算'+floor);
            if (result.summary.outcome !== 'win') {
                report();
                throw Error(name+' 在 '+floor+' 层 '+cell+' 失败');
            }
        }
        if (s.state.tower.maxCleared!==floor) throw Error('未通关 '+floor);
        // 通关后才能使用本层奖励。焚天给主力，神机给弓手，镇国给前排。
        if (useDrops && kind === 'boss') {
            const wearers: Record<string, string> = {
                'SET-FENTIAN':'h10001', 'SET-SHENJI':'H014', 'SET-ZHENGUO':'H004',
            };
            for (const id of config.towerFloors.find(row => row.floor === floor)!.firstClearBlueprintIds) {
                const item = Object.values(s.state.items).find(i => i.blueprintId === id)!;
                const set = config.equipment.find(e => e.id === id)!.setId!;
                const owner = heroes().find(h => h.heroId === wearers[set]);
                if (!owner) throw Error('样本缺少套装穿戴者 ' + wearers[set]);
                expectOk(s.equipItem(owner.uid, item.uid), '穿戴首通奖励 ' + id);
            }
        }
        if (floor%50===0) report();
    }
}
