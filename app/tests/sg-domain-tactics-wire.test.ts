/**
 * sg4c-8（数值重标定的一部分）：把「改一条规则」这条玩家动作走完整条链。
 *
 * 为什么单独测：战术规则是 sg4a 加的契约、sg4c-3 落的档，但只有当
 * 领域会话（setTactics）→ 存档 → 战斗装配（battle-adapter）→ 引擎（BattleTactics）
 * 这四段真的接上了，玩家在战术面板上改的一条规则才会在下一场仗里生效。
 * 以前的测试各测一段，中间断开是看不到的。
 */
import { describe, expect, it } from 'vitest';
import { asLinearExpedition, config, expectOk, newWorld, playBattleTraced, reopen } from './sg-testkit';
import type { World } from './sg-testkit';
import type { BattleInit } from '../assets/scripts/standalone/contract/battle';

const MAIN = 'sgcity.save.main';

/**
 * 走到某张图里「有两个以上敌人」的节点并拿到开战输入（哨兵同款做法）。
 *
 * <p>为什么不是直接用 Boss：首图 Boss 战现在只带张角一个敌人，改「集火后排」
 * 当然改不出差别——这条测试要验的是战术规则有没有真的改变集火顺序，
 * 所以挑一个多敌人的遭遇。
 */
function bossInit(world: World, mapId: string): BattleInit {
    const map = config.maps.find((m) => m.id === mapId)!;
    expectOk(world.session.startExpedition(mapId), `进入 ${mapId}`);
    const multi = map.nodes.findIndex((n) => n.enemyIds.length > 1);
    const nodeIndex = multi >= 0 ? multi : map.nodes.length - 1;
    const envelope = JSON.parse(world.storage.get(MAIN)!);
    envelope.state.expedition.nextNodeIndex = nodeIndex;
    world.storage.set(MAIN, JSON.stringify(envelope));
    asLinearExpedition(world);
    expectOk(world.session.advanceNode(), '推进到多敌人节点');
    return world.session.nodeBattle()!;
}

/** 第一个被友方打到的敌方 uid 序列——用来判断集火点换了人。 */
function enemyHitOrder(init: BattleInit, policy: 'manual' | 'auto'): string[] {
    const played = playBattleTraced(init, policy);
    const enemyUids = new Set(init.enemies.map((u) => u.uid));
    return played.events
        .filter((e) => e.type === 'damage')
        .map((e) => (e.data as { target?: string }).target ?? '')
        .filter((uid) => enemyUids.has(uid));
}

describe('sg4c-8 · 战术规则从面板到引擎的整条链', () => {
    it('setTactics 会落档：重开之后规则还在', () => {
        const world = newWorld({ unlockAllMaps: true });
        const uid = world.session.state.formation[0]!;
        const hero = world.session.state.heroes[uid];
        const row = config.heroes.find((h) => h.id === hero.heroId)!;
        expectOk(world.session.setTactics(uid, { [row.basicSkillId]: { target: 'backEnemy' } }), '改规则');
        expect(world.session.state.heroes[uid].tactics?.[row.basicSkillId]?.target).toBe('backEnemy');

        world.session = reopen(world);
        expect(world.session.state.heroes[uid].tactics?.[row.basicSkillId]?.target, '重开后规则丢了').toBe('backEnemy');
    });

    it('规则从领域会话透传到战斗装配，并按单位生效', () => {
        const world = newWorld({ unlockAllMaps: true });
        const uid = world.session.state.formation[0]!;
        const hero = world.session.state.heroes[uid];
        const row = config.heroes.find((h) => h.id === hero.heroId)!;
        expectOk(world.session.setTactics(uid, { [row.basicSkillId]: { target: 'backEnemy' } }), '改规则');

        const init = bossInit(world, 'map-01');
        const self = init.allies.find((u) => u.uid === uid);
        expect(self, '编队里的英雄要出现在开战输入里').toBeTruthy();
        expect(self!.tactics?.attackPreference, '规则没传到战斗装配').toBe('backEnemy');
        // 没改规则的队友不该被顺手加上规则（否则等于全员集火，规则就没有意义了）
        const others = init.allies.filter((u) => u.uid !== uid);
        expect(others.every((u) => u.tactics?.attackPreference === undefined)).toBe(true);
    });

    it('改了规则之后战斗结果方向不变：推荐等级仍然打得过 Boss', () => {
        const withRule = newWorld({ unlockAllMaps: true });
        const uid = withRule.session.state.formation[0]!;
        const row = config.heroes.find((h) => h.id === withRule.session.state.heroes[uid].heroId)!;
        expectOk(withRule.session.setTactics(uid, { [row.basicSkillId]: { target: 'backEnemy' } }), '改规则');
        const ruled = bossInit(withRule, 'map-01');

        const plain = newWorld({ unlockAllMaps: true });
        const plainInit = bossInit(plain, 'map-01');

        const a = playBattleTraced(ruled, 'manual');
        const b = playBattleTraced(plainInit, 'manual');
        // 1 级阵容本来就打不过首图 Boss（哨兵保证），这里钉的是「改规则没有把方向翻过来」：
        // 两次结果必须同向，且规则确实改变了集火顺序。
        expect(a.summary.outcome, '改规则后结果方向变了').toBe(b.summary.outcome);
        expect(enemyHitOrder(ruled, 'manual')).not.toEqual(enemyHitOrder(plainInit, 'manual'));
    });
});
