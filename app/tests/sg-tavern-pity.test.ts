/** S5 按成功生成的候选组计数。 */
import { describe, expect, it } from 'vitest';
import { DEFAULT_MAIN_KEY } from '../assets/scripts/standalone/save';
import { config, newWorld, reopen, expectOk } from './sg-testkit';

function fixture(level: number, lowPity?: number, highPity?: number, seed = 12345) {
    const w = newWorld();
    const env = JSON.parse(w.storage.get(DEFAULT_MAIN_KEY)!);
    env.state.buildings.tavern = level;
    env.state.essence = 100;
    env.state.resources.silver = 5000;
    Object.assign(env.state.tavern, {lowPity, highPity, pityCount:99, rngState:seed});
    w.storage.set(DEFAULT_MAIN_KEY,JSON.stringify(env));
    return reopen(w);
}

describe('酒馆 · 双保底和招募费用', () => {
    it.each([1,2,3,4,5])('等级 %i 的池大小、合法性和整组推进', level => {
        const pool = config.heroes.filter(h => h.acquire === 'tavern' && h.requiredTavernLevel <= level);
        expect(pool.length).toBe([32,78,116,151,175][level-1]);
        const s = fixture(level,2,3);
        const cards = expectOk(s.refreshTavern('manual'),'刷新').candidates;
        expect(new Set(cards.map(c=>c.heroId)).size).toBe(3);
        const tiers = cards.map(c=>pool.find(h=>h.id===c.heroId)!.aptitudeTier!);
        expect(s.state.tavern.lowPity).toBe(level<2 || Math.max(...tiers)>=3 ? 0 : 3);
        expect(s.state.tavern.highPity).toBe(level<4 || Math.max(...tiers)>=4 ? 0 : 4);
    });
    it.each([[2,9,0,3],[4,0,29,4],[5,9,29,4]])('等级 %i 低 %i 高 %i 时首位达到 %i 档', (level,low,high,min)=>{
        for(let seed=1;seed<=10;seed++){
            const s = fixture(level,low,high,seed);
            const cards = expectOk(s.refreshTavern('manual'),'触发').candidates;
            expect(s.getCandidatePreview(cards[0].candidateId)!.aptitudeTier).toBeGreaterThanOrEqual(min);
            expect(s.state.tavern.lowPity).toBe(0);
            if (min===4) expect(s.state.tavern.highPity).toBe(0);
            const same = fixture(level,low,high,seed);
            expect(expectOk(same.refreshTavern('manual'),'复现').candidates).toEqual(cards);
        }
    });
    it('按人旧计数仅折算已开放的高档，重复每日刷新不滚动候选',()=>{
        expect(fixture(3).state.tavern.highPity).toBe(0);
        const s = fixture(5);
        expect(s.state.tavern.highPity).toBe(29);
        const before = s.state;
        expectOk(s.refreshTavern('daily'),'同日');
        expect(s.state).toBe(before);
    });
    it('寻访同名更新候选，重复只扣银，直招核收精髓',()=>{
        const s = fixture(5,9,29);
        const c = expectOk(s.refreshTavern('manual'),'刷新').candidates[0];
        const group = s.state.tavern.groupNo;
        const price = s.searchPrice(c.heroId)!;
        expect(price.silver).toBe(c.silverCost*2);
        expectOk(s.searchHero(c.heroId),'寻访');
        expect(s.state.essence).toBe(100-price.essence);
        expect(s.state.tavern.groupNo).toBe(group);
        expect(s.state.tavern.candidates[0]).toMatchObject({duplicate:true,essenceCost:0});
        expectOk(s.recruitCandidate(c.candidateId),'转化');
        expect(s.state.essence).toBe(100-price.essence+c.essenceGain);
        expect(s.state.resources.silver).toBe(5000-price.silver-c.silverCost);
        const other = fixture(5,9,29);
        expectOk(other.recruitHero(c.heroId),'直招');
        expect(other.state.essence).toBe(100-c.essenceCost);
    });
});

describe('酒馆 · 跨天与时钟边界', () => {
    it('23:59:59 → 00:00:00 跨过一次零点只刷新一组', () => {
        const world = newWorld({ startNow: new Date(2026, 2, 10, 23, 59, 59).getTime() });
        const session = reopen(world);
        const groupBefore = session.state.tavern.groupNo;
        // 同一分钟内重开：不刷新。
        expect(reopen(world).state.tavern.groupNo).toBe(groupBefore);
        // 跨过零点：刷新一组。
        world.advanceClock(2000);
        expect(reopen(world).state.tavern.groupNo).toBe(groupBefore + 1);
        // 再重开：仍然是这一组，不重复刷。
        expect(reopen(world).state.tavern.groupNo).toBe(groupBefore + 1);
    });

    it('离线跨多天只刷新一组，不按天数连刷', () => {
        const world = newWorld({ startNow: new Date(2026, 2, 10, 10, 0, 0).getTime() });
        const before = reopen(world).state.tavern.groupNo;
        world.advanceClock(3 * 24 * 3600 * 1000);
        const after = reopen(world).state.tavern.groupNo;
        expect(after).toBe(before + 1);
    });

    it('日期回拨不会崩、不会丢候选，也不会让组号倒退', () => {
        const world = newWorld({ startNow: new Date(2026, 2, 10, 10, 0, 0).getTime() });
        const before = reopen(world).state.tavern.groupNo;
        // 把时钟拨回前一天：仍然是合法日期，候选组号只会前进。
        world.advanceClock(-24 * 3600 * 1000);
        const session = reopen(world);
        expect(session.state.tavern.groupNo).toBe(before);
        expect(session.state.tavern.candidates.length).toBe(3);
    });

    it('读档不重 roll：同一天重开档，候选一模一样', () => {
        const world = newWorld();
        const session = reopen(world);
        const before = session.state.tavern.candidates.map((c) => c.heroId);
        const after = reopen(world).state.tavern.candidates.map((c) => c.heroId);
        expect(after).toEqual(before);
    });
});
