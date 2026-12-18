import { describe, expect, it } from 'vitest';
import type { ArrayStyle, BattleDamageEventData, Troop } from '../assets/scripts/standalone/contract/battle';
import { columnLink, enemyTroop, heroTroop, squadStyle, tacticReport } from '../assets/scripts/standalone/domain/fieldTactics';
import { formationTrials } from '../assets/scripts/standalone/domain/lineupTrial';
import { buildTowerBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { rehearse } from '../assets/scripts/standalone/domain/battle';
import { createBattleRuntime } from '../assets/scripts/standalone/domain/battle/state';
import { dealDamage, enterDowned, reviveUnit } from '../assets/scripts/standalone/domain/battle/effects';
import { basicAttack, makeInit, makeStats, makeUnit } from './sg-battle-fixtures';
import { bossBattleInit, config, expectOk, newWorld, reopen } from './sg-testkit';

function field(front: Troop, rear: Troop, other: Troop, style: ArrayStyle = 'plain', backSlot = 3) {
    const member = (id: string, slot: number, troop: Troop) => ({
        ...makeUnit(id, id === 'enemy' ? 'enemy' : 'ally', slot, id, makeStats(3000,100,0,100), [basicAttack('a',1000)]),
        troop, arrayStyle: style,
    });
    const init = makeInit([member('lead',0,front), member('rear',backSlot,rear)], [member('enemy',0,other)]);
    const rt = createBattleRuntime({ ...init, lethalRule:'downed' });
    function hit(a: number, b: number, kind: BattleDamageEventData['kind'] = 'attack') {
        const start = rt.events.length;
        dealDamage(rt, rt.units[a], rt.units[b], 100, kind, 'a', null);
        const damage = rt.events.slice(start).filter(e => e.type === 'damage');
        expect(damage).toHaveLength(1);
        return damage[0].data as BattleDamageEventData;
    }
    return {rt,hit,init};
}

describe('战阵 · 普攻逐目标结算', () => {
    it('180 位武将领兵与装备独立，全部敌军有且只有一个兵种', () => {
        expect(config.heroes).toHaveLength(180);
        const role = (name: string) => heroTroop(config.heroes.find(h => h.name === name)!);
        expect(['关羽','赵云','周仓','王平','吴普'].map(role)).toEqual(['horse','horse','foot','bow','plan']);
        expect(Object.keys(enemyTroop).sort()).toEqual(config.enemies.map(e => e.id).sort());
    });
    it.each([['foot','horse'],['horse','bow'],['bow','foot']] as const)('%s 克制 %s，反向不再折损', (a,b) => {
        const duel = field(a,'bow',b);
        expect(duel.hit(0,2)).toMatchObject({amount:112, counter:true});
        expect(duel.hit(2,0).amount).toBe(100);
        expect(field(b,'bow',a).hit(2,0)).toMatchObject({amount:112, counter:true});
        expect(field('plan',a,b).hit(0,2).amount).toBe(100);
        for (const kind of ['skill','dot','delay','reflect'] as const) {
            expect(duel.hit(0,2,kind).amount).toBe(100);
        }
    });
    it('雁行、克制、掩射相加，先抵盾，搭档倒地即停、救起后恢复', () => {
        const {init,rt,hit} = field('foot','bow','foot','wing');
        rt.enemies[0].shield = 50;
        expect(hit(1,2)).toMatchObject({amount:87,shieldAbsorbed:50,cooperation:'coverFire'});
        enterDowned(rt,rt.allies[0],null);
        expect(hit(1,2).amount).toBe(127);
        rt.allies[0].hp = 500;
        reviveUnit(rt,rt.allies[0],null);
        expect(hit(1,2).amount).toBe(137);
        expect(tacticReport(init,rt.events)).toEqual({dealt:3,taken:0,activity:new Map([['coverFire',2]])});
        expect(hit(2,0).amount).toBe(110);
        expect(field('foot','bow','foot','wing',4).hit(1,2).amount).toBe(127);
        expect(columnLink('plan','bow')).toBeUndefined();
    });
    it('军谋和鱼鳞护前排，后排付出代价。锋矢同时放大前排攻守', () => {
        const { hit } = field('horse','plan','plan','scale');
        expect(hit(2,0)).toMatchObject({amount:80,cooperation:'counsel'});
        expect(hit(2,1).amount).toBe(112);
        expect(hit(2,0,'skill').amount).toBe(100);
        const f = field('horse','bow','plan','arrow');
        expect([f.hit(0,2).amount,f.hit(2,0).amount,f.hit(2,1).amount]).toEqual([112,112,100]);
    });
    it('夹击与接防只看本击前目标的生命，含半血边界', () => {
        for (const [rear,a,b,n] of [['horse',1,2,118],['foot',2,0,85]] as const) {
            const {rt,hit}=field('foot',rear,'plan');
            rt.units[b].hp = 1501;
            expect(hit(a,b).amount).toBe(100);
            rt.units[b].hp = 1500;
            expect(hit(a,b).amount).toBe(n);
        }
    });
});

describe('方案与正式战斗', () => {
    it('旧档平阵。备用队单独保存，塔战重开仍用入层阵法，战斗中拒换阵', () => {
        const w = newWorld(), key = 'sgcity.save.main';
        const save = JSON.parse(w.storage.get(key)!);
        save.state.maps['map-01'].firstCleared = true;
        w.storage.set(key,JSON.stringify(save));
        const s = reopen(w);
        expect(squadStyle(s.state)).toBe('plain');
        expect(s.setSquadStyle('squad-1','bad' as ArrayStyle).ok).toBe(false);
        expect(s.autoDeploy('squad-1',2).ok).toBe(false);
        const locked = structuredClone(s.state.tower);
        const suggested = expectOk(s.autoDeploy('squad-1',1),'按本层布阵');
        expect(s.state.tower).toEqual(locked);
        const trial = formationTrials(s.state,config,'squad-1',suggested.slots,1)!;
        expect(trial.enemies).toHaveLength(6);
        expectOk(s.setSquadStyle('squad-2','arrow'),'备队');
        expectOk(s.setSquadStyle('squad-1','wing'),'主队');
        expectOk(s.challengeTowerFloor(1),'入塔');
        const after = reopen(w);
        expect(after.setSquadStyle('squad-1','plain').ok).toBe(false);
        expect(after.autoDeploy('squad-1').ok).toBe(false);
        expect(squadStyle(after.state,'squad-2')).toBe('arrow');
        const real = buildTowerBattle(after.state,config)!;
        expect(real.enemies).toEqual(trial.enemies);
        const played = rehearse(real,[]).summary;
        expect(trial.results.find(r => r.style === 'wing')).toMatchObject({
            ticks:played.ticks, hp:played.allyHpPermille, outcome:played.outcome,
        });
        const changed = structuredClone(after.state);
        changed.squads[0].arrayStyle = 'scale';
        const init = buildTowerBattle(changed,config)!;
        expect(init.enemies).toHaveLength(6);
        expect(init.allies.every(a => a.arrayStyle === 'wing' && !!a.troop)).toBe(true);
        expect(init.enemies.every(a => !!a.troop)).toBe(true);
        expect(rehearse(init,[]).events.some(e => e.type === 'damage' && (e.data as BattleDamageEventData).counter)).toBe(true);
    });
    it('同种虎牢战例只读试排，一键布阵保留装备和全部上阵者，切换胜负', () => {
        const w = newWorld(), s = w.session, key = 'sgcity.save.main';
        for (const [i,part] of ['shield','spear','wp','bow','fan'].entries()) {
            const item = expectOk(s.forge('eq-01-'+part),'白武');
            expectOk(s.equipItem(s.state.formation[i]!,item.uid),'装备');
        }
        const raw = JSON.parse(w.storage.get(key)!);
        const a = raw.state;
        for (const uid of a.formation) if (uid) Object.assign(a.heroes[uid],{level:12,promotion:1});
        a.maps['map-01'].firstCleared = true;
        a.heroes['hero:H001'].weaponJadeMapId = 'map-01';
        a.lastEncounter = {mapId:'map-02',nodeId:'n07',seed:77,attempt:1,flags:[],grid:false,cleared:false};
        [a.formation[0],a.formation[2]] = [a.formation[2],a.formation[0]];
        a.squads[0].slots = a.formation.slice();
        w.storage.set(key,JSON.stringify(raw));
        const active = reopen(w), before = structuredClone(active.state), disk = w.storage.get(key);
        const compare = () => formationTrials(active.state,config,a.activeSquadId,active.state.formation)!.results;
        expect(compare()[0]).toMatchObject({outcome:'lose',downs:5,hp:103});
        expect(active.state).toEqual(before);
        expect(w.storage.get(key)).toBe(disk);
        const plan = expectOk(active.autoDeploy(a.activeSquadId),'布阵');
        expect(plan.slots.slice().sort()).toEqual(before.formation.slice().sort());
        expect(plan.arrayStyle).toBe('scale');
        expect(compare().find(r => r.style === plan.arrayStyle)).toMatchObject({outcome:'win',downs:2,hp:500});
        expect(reopen(w).state.formation).toEqual(plan.slots);
        expect(active.state.heroes).toEqual(before.heroes);
        expect(active.state.resources).toEqual(before.resources);
        expect(active.state.settlements).toEqual(before.settlements);
    });
    it('首次布阵无需战例。自动破招不覆盖禁用规则或手动模式', () => {
        const w = newWorld();
        expectOk(w.session.autoDeploy('squad-1'),'新档');
        expect(squadStyle(w.session.state)).toBe('scale');
        const init = bossBattleInit('map-01',w,'initial');
        expect(w.session.autoDeploy('squad-1').ok).toBe(false);
        const hero = init.allies.find(h => h.uid === 'hero:h10001')!;
        expect(rehearse(init,[]).events.some(e => e.type === 'chargeInterrupt')).toBe(true);
        hero.tactics = { skills: { 'skill-h10001-manual': {mode:'off'} } };
        expect(rehearse(init,[]).events.some(e => e.type === 'chargeInterrupt')).toBe(false);
        delete hero.tactics;
        hero.autoModeDefault = false;
        expect(rehearse(init,[]).events.some(e => e.type === 'chargeInterrupt')).toBe(false);
    });
});
