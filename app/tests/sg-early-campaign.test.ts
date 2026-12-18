import { styleIds } from '../assets/scripts/standalone/domain/fieldTactics';
import { equipProblem } from '../assets/scripts/standalone/domain/weaponRules';
import { describe, expect, it } from 'vitest';
import { bossBattleInit, config, expectOk, newWorld, playBattleTraced, reopen, stepGrid } from './sg-testkit';
import { battleReview, rehearse } from '../assets/scripts/standalone/domain/battle';
import { earlyIntel, equipConflict, trialLoadout } from '../assets/scripts/standalone/domain/battle-adapter';

const key = 'sgcity.save.main';
const guan = 'hero:h10001', zhou = 'hero:H001', item = 'trial:leggings';

function tiger(level: number) {
    const world = newWorld({ unlockAllMaps: true });
    const ids = bossBattleInit('map-02', world, 'initial', level).allies.map(a => a.uid);
    const save = JSON.parse(world.storage.get(key)!);
    const a = save.state;
    const sixth = 'hero:H035';
    a.heroes[sixth] = { uid: sixth, heroId: 'H035', level, exp: 0, promotion: 0, equipment: {}, injured: 0 };
    a.squads[0].slots = a.formation = [...ids, sixth];
    for (const owner of a.formation) {
        const gear = owner === guan ? ['m8-yiyong-armor', 'm8-yiyong-boots', 'm8-yiyong-helmet']
            : owner === zhou ? ['m8-yiyong-leggings'] : [];
        const weapon = config.equipment.find(e => e.slot === 'weapon' && e.quality === 1 && !equipProblem(config,a.heroes[owner].heroId,e))!;
        for (const id of [weapon.id, ...gear]) {
            const slot = config.equipment.find(e => e.id === id)!.slot;
            const uid = id.endsWith('leggings') ? item : owner + ':' + id;
            // 新兵种修正后，用无词条白武隔离套装与等级效果。
            const affixes: [] = [];
            a.items[uid] = { uid, blueprintId: id, enhanceLevel: 0, affixes };
            a.heroes[owner].equipment[slot] = uid;
        }
    }
    world.storage.set(key, JSON.stringify(save));
    return { world, s: reopen(world) };
}

describe('前三图 · 战前情报与免费演练', () => {
    it('选图时保留行军引导，进图看到火炬和青绿框后再说明走法', () => {
        const { session } = newWorld();
        expect(session.getGuideStep('expedition')).toBeNull();
        expectOk(session.startExpedition('map-01'), '出征涿郡');
        expect(session.getGuideStep('expedition')?.id).toBe('explore');
        expect(session.getGuideStep('expedition')?.text).toContain('青绿框');
    });

    it.each([0, 1, 2])('涿郡点亮 %i 处，确认面板和张角的妖雾一致', count => {
        const w = newWorld();
        bossBattleInit('map-01', w, 'initial', 3);
        const save = JSON.parse(w.storage.get(key)!);
        const flags = ['zhuojun-beacon-east', 'zhuojun-beacon-west'].slice(0, count);
        save.state.expedition.flags = flags;
        w.storage.set(key, JSON.stringify(save));
        const init = reopen(w).nodeBattle()!;
        const skill = init.enemies.flatMap(e => e.skills).find(s => s.charge)!;
        const shield = skill.effects.find(e => e.type === 'shield');
        const amount = shield?.type === 'shield' ? shield.flat : 0;
        expect(amount).toBe(300 - count * 150);
        expect(earlyIntel('map-01', flags)[0]).toContain(count === 2 ? '妖雾已散' : '护盾 ' + amount);
        if (!count) {
            const { timeline, summary } = playBattleTraced(init, 'manual');
            const run = rehearse(init, timeline);
            expect(run.summary.checksum).toBe(summary.checksum);
            const report = battleReview(init, run);
            expect(report.interrupts).toBeGreaterThan(0);
            expect(report.breaker).toBe('关羽');
            expect(report.pursuit).toBe('廖化');
            expect(battleReview(init, rehearse(init, [])).pursuit).toBe('廖化');
        }
    });

    it.each([8, 9])('虎牢 %i 级，原令原种复盘，十次试穿不写档，正式确认校验归属', level => {
        const { world, s } = tiger(level);
        const before = s.state, init = s.nodeBattle()!;
        const { timeline, summary } = playBattleTraced(init, 'manual');
        expect(rehearse(init, timeline).summary.checksum).toBe(summary.checksum);
        expect(summary.outcome).toBe('lose');
        expect(equipConflict(before, s.state, guan, item)).toBeTruthy();
        expectOk(s.settleBattle(before.expedition!.pendingSettlementKey!, summary, timeline), '结算败局');
        const stored = world.storage.get(key), settled = s.state;
        const invalid = rehearse(init, [{ tick: 1, uid: guan, skillId: 'skill-missing' }]);
        expect(battleReview(init, invalid).rejected).toBe(1);
        const review = battleReview(init, rehearse(init, timeline));
        expect(review.firstHit).toMatch(/\d+$/);
        expect(review.biggest).toBeGreaterThan(0);
        expect(trialLoadout(before, config, zhou, item)).toBeNull();
        expect(trialLoadout(before, config, guan, '不存在')).toBeNull();
        for (let i = 0; i < 10; i++) {
            const trial = trialLoadout(before, config, guan, item)!;
            expect(trial.seed).toBe(init.seed);
            expect(trial.enemies).toEqual(init.enemies);
            const run = rehearse(trial, timeline);
            expect(run.summary.allyHpPermille).toBe(level === 9 ? 358 : 92);
            expect(battleReview(trial, run).rejected).toBe(0);
            expect(run.summary.outcome).toBe(level === 9 ? 'win' : 'lose');
        }
        expect(world.storage.get(key)).toBe(stored);
        expect(s.state).toBe(settled);
        expect(Object.values(before.heroes[zhou].equipment)).toContain(item);
        expect(equipConflict(before, s.state, guan, item)).toBe('');
        const changed = { ...s.state, squads: s.state.squads.map(sq => ({ ...sq, slots: sq.slots.slice().reverse() })) };
        expect(equipConflict(before, changed, guan, item)).toBeTruthy();
        expect(s.previewEquipDelta(item, guan)?.displaced?.name).toBe('周仓');
        expectOk(s.reassignItem(item, guan), '正式换装');
        expect(equipConflict(before, s.state, guan, item)).toBeTruthy();
        expect(Object.values(s.state.heroes[zhou].equipment)).not.toContain(item);
        expect(Object.values(s.state.heroes[guan].equipment)).toContain(item);
    });

    it('赤壁同一战前输入对照风向、火船与两种操作，清船同步改变地图和守军', () => {
        const w = newWorld({ unlockAllMaps: true });
        bossBattleInit('map-03', w, 'recruited', 13);
        const save = JSON.parse(w.storage.get(key)!);
        const rows: string[] = [];
        for (const flags of [[], ['wind-east'], ['fire-ship-2'], ['fire-ship-2', 'wind-east'], ['fire-ship-2', 'fire-ship-1']]) {
            const left = 2 - flags.filter(f => f.startsWith('fire-ship')).length;
            save.state.expedition.flags = flags;
            save.state.expedition.visible.push('8,7', '5,5');
            w.storage.set(key, JSON.stringify(save));
            const s = reopen(w);
            const init = s.nodeBattle()!;
            expect(s.gridView()!.cellStates.filter(c => c.type === 'fireShip' && c.taken)).toHaveLength(2 - left);
            expect(init.enemies.filter(e => e.name === '火油舟师')).toHaveLength(left);
            expect(init.enemies.some(e => e.skills.some(k => k.id.startsWith('skill-e0390-fire')))).toBe(left > 0);
            const intel = earlyIntel('map-03', flags);
            expect(intel[0]).toContain(left ? '舟师 ' + left : '舟师已撤');
            if (flags.includes('wind-east')) expect(intel[1]).toContain('东风削弱');
            const auto = playBattleTraced(init, 'auto').summary;
            const manual = playBattleTraced(init, 'manual').summary;
            rows.push([flags.join('+') || '无', auto.outcome, auto.allyHpPermille, manual.outcome, manual.allyHpPermille].join(' '));
            if (!flags.length) expect(manual.outcome).toBe('win');
            if (!left) expect(auto.outcome).toBe('win');
        }
        console.info(rows.join('\n'));
    });
});

// 固定时钟。只经正式接口招募、造装、走格和结算。坐标用于指定路线，移动只选已揭示节点。
// 每步走时 20 秒，缺粮按 5 分钟步进。这里的时间仅用于模拟庄园产出和恢复。
function march(sixth: string, token = true, clearShips = true) {
    const w = newWorld(), s = w.session;
    const candidate = s.state.tavern.candidates.find(c => c.heroId === sixth)!;
    expectOk(s.recruitCandidate(candidate.candidateId), '一级酒馆招募');
    const team = s.state.formation.filter((uid): uid is string => !!uid).slice(0, 5).concat('hero:' + sixth);
    expectOk(s.setFormation(team), '首发五人加首组候选');
    const routes = [];
    let improved = '';
    for (const map of config.maps.slice(0, 3)) {
        const stats = { id: map.id, fights: 0, losses: 0, tries: 0, medicine: 0, waits: 0, rests: 0,
            walked: 0, firstCost: '', lastBoss: '', flags: [] as string[] };
        routes.push(stats);
        for (let step = 0; step < 300 && !s.state.maps[map.id].firstCleared; step++) {
            w.advanceClock(20_000);
            s.collectProduction();
            s.refreshInjuries();
            if (!s.state.expedition) {
                if (team.every(u => s.state.heroes[u].injured)) {
                    const uid = team.slice().sort((a, b) => (s.state.heroes[a].injured ?? 0) - (s.state.heroes[b].injured ?? 0))[0];
                    const need = s.state.heroes[uid].injured ?? 0;
                    if (s.state.resources.herb < need) expectOk(s.emergencyRelief(), '应急恢复');
                    expectOk(s.recoverHero(uid), '救起一人后出发');
                    stats.medicine += need;
                }
                if (s.state.buildings.workshop < 2) s.upgradeBuilding('workshop');
                for (const bp of ['eq-01-shield','eq-01-spear','eq-01-wp','eq-01-staff','eq-01-bow','eq-01-fan',
                    ...['armor','boots','helmet','leggings'].flatMap(slot => ['yiyong','renxin'].map(set=>'m8-'+set+'-'+slot)), 'eq-01-se']) {
                    const row = config.equipment.find(e => e.id === bp)!;
                    for (const uid of team) {
                        if (equipProblem(config,s.state.heroes[uid].heroId,row) || s.state.heroes[uid].equipment[row.slot]) continue;
                        const made = s.forge(bp);
                        if (!made.ok) break;
                        expectOk(s.equipItem(uid, made.value.uid), '穿戴');
                    }
                }
                if (s.state.resources.food < 29) {
                    stats.waits++;
                    w.advanceClock(5 * 60_000);
                    continue;
                }
                expectOk(s.startExpedition(map.id), '出发');
                stats.tries++;
            } else {
                if (!s.state.expedition.pendingSettlementKey && !s.state.expedition.pendingEventId) {
                    const rest = s.campAction('rest');
                    if (rest.ok && rest.value.recovered) stats.rests++;
                }
                for (const uid of team) {
                    const layers = s.state.heroes[uid].injured;
                    if (layers && s.recoverHero(uid).ok) stats.medicine += layers;
                }
            }
            const before = s.state, exp = before.expedition!;
            if (exp.pendingSettlementKey || exp.pendingEventId) {
                const result = stepGrid(s, 'manual');
                if (result.kind !== 'battle') continue;
                stats.fights++;
                if (result.outcome !== 'win') stats.losses++;
                const init = result.battleInit!;
                if (!init.enemies.some(e => e.uid.startsWith(map.bossEnemyId + ':'))) continue;
                const levels = init.allies.map(u => before.heroes[u.uid].level);
                stats.flags = result.prepared ?? [];
                if (!stats.firstCost) stats.firstCost = [stats.walked, stats.fights, stats.flags.join('+')].join('/');
                stats.lastBoss = [levels.join(','), result.equippedInBattle, result.hpLeft].join('/');
                if (map.order === 2 && !improved && result.outcome === 'lose') {
                    const { timeline, summary } = playBattleTraced(init, 'manual');
                    search: for (const unit of init.allies) {
                        for (const piece of Object.values(before.items)) {
                            const change = trialLoadout(before, config, unit.uid, piece.uid);
                            if (!change) continue;
                            const trial = rehearse(change, timeline).summary;
                            if (trial.outcome !== 'win' && trial.allyHpPermille <= summary.allyHpPermille) continue;
                            const owner = team.find(u => Object.values(before.heroes[u].equipment).includes(piece.uid));
                            improved = [stats.tries, stats.lastBoss, owner, piece.blueprintId, unit.name, trial.outcome, trial.allyHpPermille].join('/');
                            break search;
                        }
                    }
                    if (!improved) for (const arrayStyle of styleIds) {
                        const change = { ...init, allies: init.allies.map(u => ({ ...u, arrayStyle })) };
                        const trial = rehearse(change, timeline).summary;
                        if (trial.outcome === 'win' || trial.allyHpPermille > summary.allyHpPermille) {
                            improved = [stats.tries, arrayStyle, trial.outcome, trial.allyHpPermille].join('/');
                            break;
                        }
                    }
                }
                continue;
            }
            const aims = map.order === 3 && clearShips ? ['fire-ship-2', 'fire-ship-1']
                : map.order === 2 && token ? ['tiger-token'] : [];
            const flag = aims.find(f => !exp.flags?.includes(f));
            const aim = map.grid!.cells.find(c => flag ? c.flagOnTake === flag : c.type === 'boss')!;
            const cells = s.gridView()!.cellStates.filter(c => c.state !== 'current' &&
                (!exp.visited?.includes(c.x + ',' + c.y) || (!c.cleared && ['boss', 'battle', 'elite'].includes(c.type))));
            // 前几场优先打已见敌人，再按目标距离推进。
            const cost = (c: typeof cells[number]) => Math.abs(c.x - aim.x) + Math.abs(c.y - aim.y)
                - (stats.fights < [3, 5, 2][map.order - 1] && !c.cleared && ['elite', 'battle'].includes(c.type) ? 30 : 0);
            cells.sort((a, b) => cost(a) - cost(b));
            if (cells.some(c => s.previewPath(c.x, c.y)?.affordable && s.moveTo(c.x, c.y).ok)) {
                stats.walked += (exp.rations ?? 0) - (s.state.expedition?.rations ?? exp.rations ?? 0);
            } else expectOk(s.retreat(), '无路可走');
        }
        expect(s.state.maps[map.id].firstCleared, map.id).toBe(true);
        if (!token && map.order === 2) break;
    }
    console.info(sixth, token, clearShips, JSON.stringify(routes), improved);
    return { routes, improved };
}

describe('新档连续推进 · 不进塔、无资源注入', () => {
    it.each(['H004', 'h10093', 'H035'])('第六人 %s 能亲自到达并通过赤壁', id => {
        const { routes, improved } = march(id);
        expect(routes[1].flags).toContain('tiger-token');
        expect(routes[2].flags).toEqual(expect.arrayContaining(['fire-ship-1', 'fire-ship-2']));
        // 首胜无需试穿，败后应能用现有装备或阵法改善结果。
        if (routes[1].losses) expect(improved).toBeTruthy();
        else expect(routes[1].tries).toBe(1);
    });
    it('虎牢绕行和赤壁直奔首领分别计费', () => {
        expect(march('H035', false).routes[1].flags).not.toContain('tiger-token');
        expect(march('H035', true, false).routes[2].firstCost).not.toContain('fire-ship-2');
    });
});

describe('重开与连续失利', () => {
    it('涿郡战前重开只能续战，战后重开仍能带回一次且仅一次', () => {
        const w = newWorld();
        const init = bossBattleInit('map-01', w, 'initial', 6);
        const s = reopen(w);
        expect(s.nodeBattle()).toEqual(init);
        expect(s.getGuideStep('expedition')).toBeNull();
        expect(s.useScroll().ok).toBe(false);
        expect(s.retreat().ok).toBe(false);
        const { summary, timeline } = playBattleTraced(init, 'manual');
        const pending = s.state.expedition!.pendingSettlementKey!;
        expectOk(s.settleBattle(pending, summary, timeline), '首胜');
        const bag = s.state.expedition!.carried;
        const resumed = reopen(w);
        expect(resumed.state.expedition!.carried).toEqual(bag);
        const preview = expectOk(resumed.previewRewardReturn(), '入仓预览');
        expectOk(resumed.returnWithRewards(preview), '入仓');
        const again = reopen(w), silver = again.state.resources.silver;
        expect(again.returnWithRewards(preview).ok).toBe(false);
        expect(again.state.resources.silver).toBe(silver);
        expect(again.state.expedition).toBeNull();
    });

    it('虎牢两轮领令，宝箱区分随身物资和永久饰品，重开不复制饰品', () => {
        const w = newWorld({ unlockAllMaps: true });
        let s = w.session;
        for (let i = 0; i < 2; i++) {
            expectOk(s.startExpedition('map-02'), '出发');
            const save = JSON.parse(w.storage.get(key)!);
            Object.assign(save.state.expedition, { pos: { x: 7, y: 4 }, visible: ['7,4', '8,4'], visited: ['7,4'], rations: 60 });
            w.storage.set(key, JSON.stringify(save));
            s = reopen(w);
            expect(s.state.expedition!.flags).not.toContain('tiger-token');
            expectOk(s.moveTo(8, 4), '领令');
            s = reopen(w);
            expect(s.state.expedition!.flags).toContain('tiger-token');
            expect(s.state.expedition!.carried).toMatchObject({ silver: 200, blueprint: 1 });
            expect(Object.values(s.state.items).filter(i => i.blueprintId === 'uq-army-token')).toHaveLength(1);
            expectOk(s.useScroll(), '卷轴离开');
        }
    });

    it('全队重伤、无药无替补，保留战报且两败都可救助再出征', () => {
        const w = newWorld({ unlockAllMaps: true });
        const save = JSON.parse(w.storage.get(key)!);
        save.state.resources.herb = 0;
        save.state.maps['map-01'].firstCleared = true;
        w.storage.set(key, JSON.stringify(save));
        w.session = reopen(w);
        for (let i = 0; i < 2; i++) {
            const init = bossBattleInit('map-02', w, 'initial', 1);
            const s = w.session, pending = s.state.expedition!.pendingSettlementKey!;
            const { summary, timeline } = playBattleTraced(init, 'auto');
            expect(summary.outcome).toBe('lose');
            expectOk(s.settleBattle(pending, summary, timeline), '战败');
            expect(Object.values(s.state.heroes).every(h => (h.injured ?? 0) > 0)).toBe(true);
            expect(s.state.resources.herb).toBe(0);
            expect(rehearse(init, timeline).summary.checksum).toBe(summary.checksum);
            const relief = expectOk(s.emergencyRelief(), '救助');
            expectOk(s.recoverHero(relief.heroUid), '恢复');
            expect(s.state.heroes[relief.heroUid].injured).toBe(0);
        }
    });
});
