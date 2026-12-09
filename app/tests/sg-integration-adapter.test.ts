/**
 * 集成评审补的测试：领域层装配出来的开战输入，必须把技能表整份交给真实战斗引擎。
 *
 * 背景：两条线并行开发，技能表按战斗契约填了 Boss 阶段表和蓄力，但装配函数只拷贝了六个字段，
 * Boss 机制和职业线目标规则在开战时被静默丢掉。类型检查发现不了（多出来的字段本就不在旧类型里），
 * 领域测试也没发现（它的夹具根本没带技能表）。这里用真实表逐项钉住。
 */
import { describe, expect, it } from 'vitest';
import type { GameState } from '../assets/scripts/standalone/domain';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';
import { createSession } from '../assets/scripts/standalone/domain/session';
import type { DomainConfig } from '../assets/scripts/standalone/domain/config';
import type { StatePersistence } from '../assets/scripts/standalone/contract/persistence';
import { asLinearExpedition, config, expectOk, newWorld, playBattle, reopen } from './sg-testkit';

/**
 * 把远征直接放到指定节点并返回开战输入。
 *
 * <p>开局是低起点四人（总表 §1.4：周仓/廖化/王平/吴普，全三流、无专属技）。
 * 本文件要验证的是技能装配（阶段表、蓄力、深拷贝），不是成长节奏；
 * 直接跳节点可以避免前置战斗的胜率影响结论。
 */
function battleAt(mapId: string, nodeId: string) {
    const world = newWorld({ unlockAllMaps: true });
    expectOk(world.session.startExpedition(mapId), `进入 ${mapId}`);
    asLinearExpedition(world);
    const map = config.maps.find((m) => m.id === mapId)!;
    const index = map.nodes.findIndex((n) => n.id === nodeId);
    if (index < 0) {
        throw new Error(`${mapId} 没有节点 ${nodeId}`);
    }
    const key = 'sgcity.save.main';
    const envelope = JSON.parse(world.storage.get(key)!);
    envelope.state.expedition.nextNodeIndex = index;
    world.storage.set(key, JSON.stringify(envelope));
    world.session = reopen(world);
    const adv = expectOk(world.session.advanceNode(), `推进 ${mapId}`);
    if (!adv.settlementKey) {
        throw new Error(`${nodeId} 不是战斗节点`);
    }
    return world.session.nodeBattle()!;
}

describe('集成 · 技能装配把整份技能交给引擎', () => {
    it('张角带阶段表与蓄力技进战斗', () => {
        const init = battleAt('map-01', 'n07');
        const boss = init.enemies.find((u) => u.name === '张角')!;
        const basic = boss.skills.find((s) => s.id === 'skill-e0190-basic')!;
        const charge = boss.skills.find((s) => s.id === 'skill-e0190-charge')!;
        // 与表里的行逐字段相等，不写死数值：以后调表不需要改这里。
        // 蓄力技多出的 shield 是装配层按烽火状态注入的妖雾（契约 sgcity-grid.md §15），
        // 不写进配置表——否则不点烽火时也会带上。
        const rowOf = (id: string) => config.skills.find((s) => s.id === id)!;
        expect(basic).toEqual(rowOf('skill-e0190-basic'));
        expect(charge).toEqual({
            ...rowOf('skill-e0190-charge'),
            effects: [
                ...rowOf('skill-e0190-charge').effects,
                { type: 'shield', power: 0, flat: 300, durationTicks: 300, target: 'self' },
            ],
        });
        // 下面几项是“曾经被装配丢掉”的字段，单独点名，缺一个就红
        expect(basic.phaseTable).toBeDefined();
        expect(charge.charge).toBeDefined();
        expect(charge.auto).toBe('autoCast');
        expect(charge.autoEnergyThreshold).toBe(rowOf('skill-e0190-charge').autoEnergyThreshold);
    });

    it('六条职业线的普攻目标规则按表生效', () => {
        const init = battleAt('map-01', 'n01');
        const byId = new Map(init.allies.map((u) => [u.uid, u]));
        // 低起点开局四人：从配置行取普攻目标，装配必须整份照抄，不在这里复述规则。
        for (const id of config.balance.initialHeroIds) {
            const hero = config.heroes.find((h) => h.id === id)!;
            const unit = byId.get(`hero:${id}`);
            if (!unit) {
                continue;
            }
            const row = config.skills.find((s) => s.id === hero.basicSkillId)!;
            expect(unit.skills[0].target, `${hero.name} 的普攻目标`).toBe(row.target);
        }
        for (const unit of init.allies) expect(unit.skills[0].auto).toBe('basicAttack');
    });

    it('装配结果是深拷贝：改它不影响配置表', () => {
        const before = JSON.stringify(config.skills);
        const init = battleAt('map-01', 'n07');
        init.allies[0].skills[0].effects.length = 0;
        const boss = init.enemies[0];
        boss.skills[0].phaseTable![0].hpPermille = 1;
        boss.skills[1].charge!.ticks = 1;
        expect(JSON.stringify(config.skills)).toBe(before);
    });

    it('同一次远征里重复取开战输入得到相同结果', () => {
        const world = newWorld({ unlockAllMaps: true });
        expectOk(world.session.startExpedition('map-01'), '进入');
        asLinearExpedition(world);
        expectOk(world.session.advanceNode(), '推进');
        const a = world.session.nodeBattle()!;
        const b = world.session.nodeBattle()!;
        const ra = battleEngine.simulate(a);
        const rb = battleEngine.simulate(b);
        expect(rb.summary).toEqual(ra.summary);
        expect(rb.events.length).toBe(ra.events.length);
    });

    it('技能表缺行时立刻抛错，不发没有效果的技能', () => {
        // 绕过校验器构造“英雄引用了不存在的技能”的配置；装配必须在开战前暴露
        const broken: DomainConfig = { ...config, skills: [] };
        const persistence: StatePersistence<GameState> = {
            load: () => ({ ok: false, reason: 'empty' }),
            save: () => true,
        };
        const session = createSession({ config: broken, engine: battleEngine, persistence, now: () => 0 });
        expectOk(session.startExpedition('map-01'), '进入');
        // 这条测试会用新会话重开，线性夹具走的仍是旧存档语义。
        const envelope = JSON.parse(JSON.stringify(session.state));
        envelope.expedition = { ...envelope.expedition, mode: 'linear' };
        persistence.load = () => ({ ok: true, state: envelope, source: 'main' });
        const linear = createSession({ config: broken, engine: battleEngine, persistence, now: () => 0 });
        expectOk(linear.advanceNode(), '推进');
        expect(() => linear.nodeBattle()).toThrow(/技能表缺少/);
    });

    it('初始阵容取到的开战输入能被真实引擎完整打完', () => {
        const world = newWorld();
        expectOk(world.session.startExpedition('map-01'), '进入');
        asLinearExpedition(world);
        expectOk(world.session.advanceNode(), '推进');
        const init = world.session.nodeBattle()!;
        expect(init.allies).toHaveLength(world.session.state.formation.filter((uid): uid is string => uid !== null).length);
        const run = battleEngine.simulate(init);
        expect(['win', 'lose', 'timeout']).toContain(run.summary.outcome);
    });

    it('所有战斗节点的敌人不超过 4 个', () => {
        const offenders: string[] = [];
        for (const map of config.maps) {
            for (const node of map.nodes) {
                if (node.enemyIds.length > 4) offenders.push(`${map.id}/${node.id}: ${node.enemyIds.length} 个敌人`);
                for (const id of node.enemyIds) {
                    if (!config.enemies.some((e) => e.id === id)) offenders.push(`${map.id}/${node.id}: 敌人 ${id} 不存在`);
                }
            }
        }
        expect(offenders).toEqual([]);
    });
});
