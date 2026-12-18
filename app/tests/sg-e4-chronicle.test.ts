import { describe, expect, it } from 'vitest';
import { campaignChronicleView } from '../assets/scripts/standalone/domain/campaignChronicle';
import { config, newWorld, reopen } from './sg-testkit';

function clearAllMaps(world: ReturnType<typeof newWorld>): void {
    const KEY = 'sgcity.save.main';
    const envelope = JSON.parse(world.storage.get(KEY)!);
    for (const map of config.maps) {
        envelope.state.maps[map.id] = { unlocked: true, firstCleared: true, bestScore: 120, bestRounds: 7 };
    }
    world.storage.set(KEY, JSON.stringify(envelope));
    world.session = reopen(world);
}

describe('E4 出征记只读派生', () => {
    it('新档不标通关，缺记录时留空且不杜撰', () => {
        const world = newWorld();
        const view = world.session.getCampaignChronicleView();
        expect(view.complete).toBe(false);
        expect(view.clearedCount).toBe(0);
        expect(view.decisions).toEqual([]);
        expect(view.decisionsNote).toContain('没有可核实的记录');
        expect(view.tactics).toEqual([]);
    });

    it('只从真实状态派生首通、阵容和战术，不改存档', () => {
        const world = newWorld();
        clearAllMaps(world);
        const before = JSON.stringify(world.session.state);
        const view = world.session.getCampaignChronicleView();
        expect(view.complete).toBe(true);
        expect(view.clearedCount).toBe(config.maps.length);
        expect(view.maps.every((m) => m.cleared && m.note.includes('最高分'))).toBe(true);
        expect(view.squad.length).toBeGreaterThan(0);
        expect(view.squadNote).toContain('不是通关时的历史快照');
        expect(JSON.stringify(world.session.state)).toBe(before);
    });

    it('战斗与配置记录进关键决定，移动资源流水不进', () => {
        const world = newWorld();
        const KEY = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(KEY)!);
        envelope.state.gridLog = [
            { seq: 1, kind: 'move', text: '走到 3,4' },
            { seq: 2, kind: 'battle', text: '张角 win，4 回合' },
            { seq: 3, kind: 'resource', text: '获得草药 2' },
            { seq: 4, kind: 'config', text: '调整关羽的战术规则' },
        ];
        world.storage.set(KEY, JSON.stringify(envelope));
        // 用纯函数验证过滤，避免测试夹具里重启引入无关迁移。
        const view = campaignChronicleView(envelope.state, config);
        expect(view.decisions.map((d) => d.seq)).toEqual([2, 4]);
        expect(view.decisions.every((d) => d.kind === 'battle' || d.kind === 'config')).toBe(true);
    });

    it('战术规则按中文模式呈现，没有规则时留空', () => {
        const world = newWorld();
        const KEY = 'sgcity.save.main';
        const envelope = JSON.parse(world.storage.get(KEY)!);
        const firstHero = Object.keys(envelope.state.heroes)[0];
        const skillId = config.skills[0].id;
        const squad = envelope.state.squads.find((s: { id: string }) => s.id === envelope.state.activeSquadId);
        squad.tactics[firstHero] = { [skillId]: { mode: 'always', healOnly: false } };
        world.storage.set(KEY, JSON.stringify(envelope));
        const view = campaignChronicleView(envelope.state, config);
        expect(view.tactics.length).toBe(1);
        expect(view.tactics[0].mode).toContain('始终');
    });
});
