/**
 * 第四轮门禁：编队页按兵器职业分组后的跨职业换人。
 *
 * <p>背景：编队页改成「兵器职业分区」后，满队时的换人动作变成
 * 「先在分组里点一位要被换下的队员，再从候选里挑替补」。这里用真实领域层
 * 跑一遍「关羽 → 张飞」，确认槽位写回、职业计数与全队人数都对；
 * 另加一条源码接线检查，防止换人链路再次断在 UI 上（静态门禁查不出来）。
 */
import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { newWorld, reopen, config } from './sg-testkit';

const MAIN_KEY = 'sgcity.save.main';

/** 按 heroId 找存档里的 uid。 */
function ownedUid(world: ReturnType<typeof newWorld>, heroId: string): string {
    const entries = Object.entries(world.session.state.heroes);
    const hit = entries.find(([, hero]) => hero.heroId === heroId);
    return hit ? hit[0] : '';
}

/** 统计一组槽位里各职业的人数。 */
function classCounts(world: ReturnType<typeof newWorld>, slots: Array<string | null>): Record<string, number> {
    const out: Record<string, number> = {};
    for (const uid of slots) {
        if (!uid) continue;
        const hero = world.session.state.heroes[uid];
        if (!hero) continue;
        const row = config.heroes.find((h) => h.id === hero.heroId);
        const key = row ? row.jobId : '';
        out[key] = (out[key] ?? 0) + 1;
    }
    return out;
}

describe('第四轮 · 编队职业分组与跨职业换人', () => {
    it('满队 6/6 时把关羽换成张飞：刀将减一、枪将加一，全队仍是 6/6', () => {
        const world = newWorld();
        // 「拥有张飞的满队档」：张飞要酒馆 5 级才招得到，先把存档调成这个前提。
        const setup = JSON.parse(world.storage.get(MAIN_KEY)!);
        setup.state.buildings.tavern = 5;
        setup.state.resources.silver = 20000;
        setup.state.essence = 200;
        world.storage.set(MAIN_KEY, JSON.stringify(setup));
        world.session = reopen(world);
        expect(world.session.recruitHero('h10002').ok).toBe(true);
        const zhangfei = ownedUid(world, 'h10002');
        expect(zhangfei).not.toBe('');
        // 再补一个谋士蒋琬，凑满第六位（谋士开局 0 人，正对上职业分组）。
        expect(world.session.recruitHero('H023').ok).toBe(true);

        const others = Object.values(world.session.state.heroes)
            .filter((hero) => hero.uid !== zhangfei)
            .slice(0, 6);
        expect(others.length).toBe(6);

        // 把当前方案写成 6/6 的满队档。
        const envelope = JSON.parse(world.storage.get(MAIN_KEY)!);
        const slots = others.map((hero) => hero.uid);
        envelope.state.formation = slots.slice();
        envelope.state.squads[0].slots = slots.slice();
        world.storage.set(MAIN_KEY, JSON.stringify(envelope));
        world.session = reopen(world);

        const activeId = world.session.state.activeSquadId;
        const squad = world.session.state.squads.find((s) => s.id === activeId)!;
        expect(squad.slots.filter(Boolean)).toHaveLength(6);
        const before = classCounts(world, squad.slots);
        expect(before.blade).toBe(1); // 关羽
        expect(before.spear).toBe(1); // 廖化
        expect(before.shield).toBe(1);

        // 换人：关羽 → 张飞（枪将），写回关羽原来的槽位。
        const guanyu = ownedUid(world, 'h10001');
        const index = squad.slots.indexOf(guanyu);
        expect(index).toBeGreaterThanOrEqual(0);
        const result = world.session.replaceFormationSlot(squad.id, index, zhangfei);
        expect(result.ok).toBe(true);

        const after = world.session.state.squads.find((s) => s.id === squad.id)!;
        expect(after.slots[index]).toBe(zhangfei);
        expect(after.slots).not.toContain(guanyu);
        const counts = classCounts(world, after.slots);
        expect(counts.blade ?? 0).toBe(0);
        expect(counts.spear).toBe(2);
        expect(counts.shield).toBe(1);
        expect(after.slots.filter(Boolean)).toHaveLength(6);
        expect(world.session.state.formation).toEqual(after.slots);
    });

    it('编队页把满队选中的队员记成待换下者，换人链路不会断在 UI 上', () => {
        const source = readFileSync(
            resolve(process.cwd(), 'assets/scripts/standalone/ui/FormationView.ts'), 'utf8');
        // 满队选中队员时必须写入 swapUid，否则候选里的「替换」只会弹提示。
        expect(source).toContain('this.swapUid = full ? member.uid');
        expect(source).toContain('if (!this.swapUid)');
        // 确认框要显示「关羽 → 张飞」与两侧职业人数。
        expect(source).toContain('confirmOverlay(this.root');
    });
});
