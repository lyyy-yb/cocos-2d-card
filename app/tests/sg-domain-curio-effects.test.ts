/**
 * 奇物固定效果链路（产品基线 §4.7 E）。
 *
 * 为什么单独测：奇物无品质、不可打造强化分解，但每款都有一款固定效果（兵书、医书、
 * 宝玉、印玺方向）。这些效果不走词条、不随强化提高，走 skill.json 的技能条目，
 * 由装配层按 id 取。一旦配置与装配脱节，就会出现「奇物已到手但毫无用处」——
 * 而奇物是全档唯一的，玩家不会重拿，这种坏掉是静默且不可自愈的。
 */
import { describe, expect, it } from 'vitest';
import { config, expectOk, newWorld, reopen } from './sg-testkit';
import { buildNodeBattle } from '../assets/scripts/standalone/domain/battle-adapter';
import { battleEngine } from '../assets/scripts/standalone/domain/battle';

interface CurioRow {
    id: string;
    name: string;
    slot: string;
    stats: { hp: number; atk: number; def: number; spd: number };
    fixedSkillId?: string;
}

const curios = config.equipment.filter((e) => e.unique && e.id.startsWith('uq-')) as unknown as CurioRow[];
const MAIN = 'sgcity.save.main';

/**
 * 造一个「某武将穿戴了指定奇物」的存档，并推进到 Boss 战前。
 *
 * 走真实的远征路径（startExpedition → moveTo → nodeBattle），
 * 因为装配层读的是远征上下文，直接调 buildNodeBattle 拿不到战斗。
 */
function battleWithCurio(curioId: string) {
    const world = newWorld({ unlockAllMaps: true });
    const map = config.maps.find((m) => m.id === 'map-03')!;
    const boss = map.grid!.cells.find((c) => c.type === 'boss')!;
    expectOk(world.session.startExpedition('map-03'), '进入 map-03');

    const raw = JSON.parse(world.storage.get(MAIN)!);
    const uid = raw.state.formation.find((u: string) => !!u);
    expect(uid, '开局阵容为空').toBeTruthy();
    const itemUid = 'item:curio-test';
    raw.state.items[itemUid] = {
        uid: itemUid, blueprintId: curioId, enhanceLevel: 0, affixes: [],
        equipmentId: curioId, createdSeq: 9000,
    };
    raw.state.heroes[uid].equipment.trinket = itemUid;
    const exp = raw.state.expedition;
    exp.pos = { x: boss.x, y: boss.y + 1 };
    exp.visible = [`${boss.x},${boss.y + 1}`, `${boss.x},${boss.y}`];
    exp.rations = 60;
    world.storage.set(MAIN, JSON.stringify(raw));
    world.session = reopen(world);
    const move = expectOk(world.session.moveTo(boss.x, boss.y), '推进到 Boss');
    expect(move.settlementKey, 'Boss 格不是战斗').toBeTruthy();
    return { world, init: world.session.nodeBattle()!, uid };
}

describe('奇物 · 固定效果', () => {
    it('13 款奇物都配了固定效果或纯属性，不存在无效果的奇物', () => {
        expect(curios.length).toBe(13);
        for (const curio of curios) {
            const hasStats = curio.stats.hp + curio.stats.atk + curio.stats.def + curio.stats.spd > 0;
            const hasSkill = !!curio.fixedSkillId;
            expect(hasStats || hasSkill, `${curio.name} 既无属性也无固定效果`).toBe(true);
        }
    });

    it('带固定效果的奇物，其技能都在技能表里', () => {
        const skillIds = new Set(config.skills.map((s) => s.id));
        for (const curio of curios) {
            if (!curio.fixedSkillId) continue;
            expect(skillIds.has(curio.fixedSkillId), `${curio.name} 的固定效果技能不存在`).toBe(true);
        }
    });

    it('团队类固定效果用 allAllies 目标，能作用到全队', () => {
        const teamSkills = curios
            .map((c) => c.fixedSkillId)
            .filter((id): id is string => !!id)
            .map((id) => config.skills.find((s) => s.id === id)!)
            .filter((s) => s.effects.some((e) => (e as { target?: string }).target === 'allAllies'));
        expect(teamSkills.length).toBeGreaterThan(0);
    });

    it('穿戴奇物后，该奇物的固定效果技能真的进了战斗单位的技能表', () => {
        for (const curio of curios) {
            if (!curio.fixedSkillId) continue;
            const { init, uid } = battleWithCurio(curio.id);
            const ally = init.allies.find((u) => u.uid === uid);
            expect(ally, `${curio.name} 装配后找不到上阵单位`).toBeTruthy();
            const skillIds = (ally!.skills ?? []).map((s) => s.id);
            expect(skillIds, `${curio.name} 的固定效果没进技能表`).toContain(curio.fixedSkillId!);
        }
    });
    it('固定效果的语义正确：医书类带治疗、兵书类带团队增益、印玺类带护盾', () => {
        const effectTypes = (id: string) => config.skills.find((s) => s.id === id)!.effects.map((e) => e.type);
        // 青囊书：治疗（医书方向）
        expect(effectTypes('skill-uq-qingnang-book')).toContain('heal');
        // 军令符：护盾（印玺方向）
        expect(effectTypes('skill-uq-army-token')).toContain('shield');
        // 兵法二十四篇：团队攻击增益（兵书方向）
        expect(effectTypes('skill-uq-24strategems')).toContain('buff');
        // 太平要术：对蓄力目标的额外伤害（破蓄力）
        expect(effectTypes('skill-uq-taiping-scroll')).toContain('delayDamage');
    });

    it('装备详情读模型给出奇物的固定效果说明，而不是通用占位文案', () => {
        const curio = curios.find((c) => c.id === 'uq-qingnang-book')!;
        const { world, uid } = battleWithCurio(curio.id);
        const itemUid = world.session.state.heroes[uid].equipment.trinket!;
        const detail = world.session.getEquipmentDetail(itemUid);
        expect(detail, '拿不到装备详情').toBeTruthy();
        expect(detail!.fixedEffect).toContain('青囊济世');
    });

    it('奇物技是手动技且带能量与冷却，不会变成免费白嫖的技能', () => {
        for (const curio of curios) {
            if (!curio.fixedSkillId) continue;
            const spec = config.skills.find((s) => s.id === curio.fixedSkillId!)!;
            expect(spec.manual, `${curio.name} 的固定效果应当是手动技`).toBe(true);
            expect(spec.energyCost, `${curio.name} 的固定效果没有能量消耗`).toBeGreaterThan(0);
            expect(spec.cooldownTicks, `${curio.name} 的固定效果没有冷却`).toBeGreaterThan(0);
        }
    });

});
