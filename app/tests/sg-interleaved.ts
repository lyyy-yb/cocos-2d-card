/** 在八图路线内穿插爬塔。与主线共用一个正式会话、时钟与资源账，不跳层。 */
import { config, expectOk, playBattle, type World, type GridStepResult } from './sg-testkit';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { floorKind } from '../assets/scripts/standalone/domain/tower';

export function interleavedRoute(world: World, quota: number, autoBattle = false) {
    if (!Number.isInteger(quota) || quota < 0 || quota > 150) throw Error('无效的穿插层数');
    const s = world.session;
    const team = () => s.state.formation.filter((id): id is string => !!id).map(id => s.state.heroes[id]);
    const snapshot = () => ({
        floor: s.state.tower.maxCleared, levels: team().map(h => h.level),
        promoted: team().map(h => h.promotion), ranks: team().map(h => h.professionRank ?? 0),
        gear: team().reduce((n,h) => n + Object.keys(h.equipment).length, 0),
        ...s.state.resources, essence: s.state.essence, buildings: {...s.state.buildings},
    });
    let left = 0;
    let targetLevel = 0;
    const adaptive = process.env.SG_Q6_ADAPT === '1';
    let chapter = '';
    let battles = 0;
    let seconds = 0;
    const branches: Record<string, unknown>[] = [];
    const fights: Record<string, unknown>[] = [];
    const entries: Record<string, unknown>[] = [];
    const bosses: Record<string, unknown>[] = [];
    const gains: Record<string,number> = {};
    const returns: Record<string,number> = {};
    const regroup = (map: string) => {
        if (!quota || !chapter || process.env.SG_Q6_RECOVER !== '1' || (returns[map] ?? 0) >= 2) return;
        returns[map] = (returns[map] ?? 0) + 1;
        targetLevel = 0;
        left = Math.min(3, quota);
    };
    const wait = (n: number) => {seconds += n; world.advanceClock(1000*n);};
    const cleared = (map: string) => {
        chapter = map;
        branches.push({map,...snapshot()});
        const chapterIndex = config.maps.findIndex(m => m.id === map);
        targetLevel = adaptive ? config.maps[chapterIndex + 1]?.recommendedLevel ?? 0 : 0;
        left = quota;
    };
    const enterMap = (map: string) => {
        if (!entries.some(r => r.map === map)) entries.push({map, ...snapshot()});
    };
    const record = (step: GridStepResult) => {
        const b = step.battleInit;
        if (!b || !b.enemies.some(e => e.uid.startsWith(config.maps.find(m => m.id===step.mapId)!.bossEnemyId+':'))) return;
        bosses.push({map:step.mapId, floor:s.state.tower.maxCleared, win:step.outcome==='win',
            levels:b.allies.map(a=>s.state.heroes[a.uid].level), hp:step.hpLeft, ticks:step.battleTicks});
    };
    const nextFloor = () => {
        if (left <= 0) return false;
        if (targetLevel && team().every(h => h.level >= targetLevel)) {
            left = 0;
            return false;
        }
        if (s.state.expedition || s.state.tower.pendingSettlementKey) throw Error('未结算不能切换玩法');
        const floor = s.state.tower.maxCleared+1;
        if (autoBattle && team().every(h => !h.injured)) expectOk(s.autoDeploy(s.state.activeSquadId, floor), '守军试排');
        const start = s.challengeTowerFloor(floor);
        if (!start.ok) {
            if (start.code !== 'EXPEDITION_INJURED') throw Error(start.message);
            fights.push({chapter,floor,blocked:start.code});
            left = 0;
            return false;
        }
        const before = {...s.state.resources, essence:s.state.essence};
        wait(3);
        const key = start.value;
        const init = s.nodeBattle()!;
        const {summary, timeline} = playBattle(init, autoBattle ? 'auto' : 'manual');
        if (autoBattle && timeline.length) throw Error('试炼塔出现额外指令');
        wait(Math.ceil(summary.ticks / init.tickRate));
        battles++;
        const levels = team().map(h => h.level);
        const ally = (summary.unitStats ?? []).filter(u => u.side === 'ally');
        const win = expectOk(s.settleTowerBattle(key,summary,timeline), '结算'+floor).win;
        if (!win || floorKind(config,floor)!=='normal') {
            const auto = battleEngine.simulate(init,[]).summary;
            fights.push({chapter,floor,win,enemy:init.enemies.map(e=>e.name),hp:summary.allyHpPermille,
                ticks:summary.ticks,levels,auto:auto.outcome,autoHp:auto.allyHpPermille,
                downs:ally.reduce((n,u)=>n+u.downedCount,0), healing:ally.reduce((n,u)=>n+u.healingDone,0)});
        }
        if (!win) {
            left=0;
            return true;
        }
        if (s.state.tower.maxCleared !== floor) throw Error('未通关 '+floor);
        left--;
        const after = {...s.state.resources, essence:s.state.essence};
        for (const k of Object.keys(after) as Array<keyof typeof after>) {
            gains[k] = (gains[k] ?? 0) + after[k] - before[k];
        }
        for (const id of config.towerFloors.find(r=>r.floor===floor)!.firstClearBlueprintIds) {
            const gear = Object.values(s.state.items).find(i=>i.blueprintId===id)!;
            const hero = team().find(h=>h.heroId==='h10001') ?? team()[0];
            expectOk(s.equipItem(hero.uid,gear.uid),'穿戴试炼奖励');
        }
        return true;
    };
    return {cleared,enterMap,record,regroup,nextFloor, data:()=>({quota,adaptive,branches,entries,fights,bosses,battles,seconds,gains,returns,end:snapshot()})};
}
