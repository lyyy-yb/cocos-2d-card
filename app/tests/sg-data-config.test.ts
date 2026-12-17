import { describe, expect, it } from 'vitest';
import classRows from '../../shared-config/sgcity/class.json';
import heroRows from '../../shared-config/sgcity/hero.json';
import buildingRows from '../../shared-config/sgcity/building.json';
import resourceRows from '../../shared-config/sgcity/resource.json';
import mapRows from '../../shared-config/sgcity/map.json';
import eventRows from '../../shared-config/sgcity/event.json';
import equipmentRows from '../../shared-config/sgcity/equipment.json';
import enemyRows from '../../shared-config/sgcity/enemy.json';
import progressionRows from '../../shared-config/sgcity/progression.json';
import balanceRows from '../../shared-config/sgcity/balance.json';
import skillRows from '../../shared-config/sgcity/skill.json';
import towerConfig from '../../shared-config/sgcity/towerConfig.json';
import towerFloor from '../../shared-config/sgcity/towerFloor.json';
import { loadSgcityConfig, validateSgcityConfig } from '../assets/scripts/standalone/data';
import type { SgcityTables } from '../assets/scripts/standalone/data';

const tables = {
    class: classRows,
    hero: heroRows,
    building: buildingRows,
    resource: resourceRows,
    map: mapRows,
    event: eventRows,
    equipment: equipmentRows,
    enemy: enemyRows,
    progression: progressionRows,
    balance: balanceRows,
    skill: skillRows,
} as unknown as SgcityTables;

function copy(): SgcityTables {
    return JSON.parse(JSON.stringify(tables)) as SgcityTables;
}

function expectLocated(errors: ReturnType<typeof validateSgcityConfig>, table: string, rowId: string, field: string): void {
    const hit = errors.find((e) => e.table === table && e.rowId === rowId && e.field.includes(field));
    expect(hit, JSON.stringify(errors)).toBeDefined();
    expect(`${hit?.table}:${hit?.rowId}.${hit?.field}`).toContain(rowId);
    expect(hit?.message.length).toBeGreaterThan(0);
}

describe('sg1c-1 真表校验', () => {
    it('塔战拒绝重复守军、错误层型和无效系数', () => {
        const bad = copy();
        bad.towerFloor = towerFloor as unknown as SgcityTables['towerFloor'];
        const rules = JSON.parse(JSON.stringify(towerConfig));
        bad.towerConfig = rules;
        rules[0].guardTrials[0].enemyIds = ['e0490', 'e0490'];
        rules[0].guardTrials[1].atkPercent = 0;
        rules[0].guardTrials[1].sentries = ['e0101','invalid','e0101'];
        rules[0].eliteSteps[0].floor = 150;
        const errors = validateSgcityConfig(bad);
        expect(errors.filter(e => e.field === 'guardTrials')).toHaveLength(3);
        expectLocated(errors, 'towerConfig', 'tower', 'eliteSteps');
    });
    it.each([[0, 0], [0, 1001], [0, 1.5], [6, 500]])('首通生命比例限制节点 %i 数值 %s', (index, value) => {
        const bad = copy();
        bad.map[0].nodes[index].firstClearHpPermille = value;
        expectLocated(validateSgcityConfig(bad), 'map', 'map-01', 'firstClearHpPermille');
    });
    it('真表引用、数值和枚举全部有效', () => {
        const errors = validateSgcityConfig(tables);
        expect(errors).toEqual([]);
        expect(() => loadSgcityConfig(tables)).not.toThrow();
    });

    it('初始资源覆盖首轮探索与至少一次确定性招募', () => {
        const config = loadSgcityConfig(tables);
        const silver = config.resources.find((r) => r.id === 'silver')!.initial;
        const food = config.resources.find((r) => r.id === 'food')!.initial;
        const firstMap = config.maps.reduce((a, b) => a.order < b.order ? a : b);
        const cheapestRecruit = Math.min(...config.heroes.filter((h) => h.acquire === 'tavern').map((h) => h.recruitCost.silver || 0));
        expect(silver).toBeGreaterThanOrEqual(cheapestRecruit);
        expect(food).toBeGreaterThanOrEqual(firstMap.foodCost * firstMap.nodes.length);
    });
});

describe('sg1c-1 负向诊断', () => {
    it('缺字段会指出表、行和字段', () => {
        const bad = copy();
        delete (bad.hero[0] as Partial<typeof bad.hero[0]>).name;
        expectLocated(validateSgcityConfig(bad), 'hero', bad.hero[0].id, 'name');
    });

    it('悬空引用会指出位置', () => {
        const bad = copy();
        bad.hero[0].classId = 'missing-class';
        expectLocated(validateSgcityConfig(bad), 'hero', bad.hero[0].id, 'classId');
    });

    it('负数与非整数会被拒绝', () => {
        const negative = copy();
        negative.hero[0].base.hp = -1;
        expectLocated(validateSgcityConfig(negative), 'hero', negative.hero[0].id, 'base.hp');
        const fractional = copy();
        fractional.map[0].foodCost = 1.5;
        expectLocated(validateSgcityConfig(fractional), 'map', fractional.map[0].id, 'foodCost');
    });

    it('重复 id 会指出位置', () => {
        const bad = copy();
        bad.class[1].id = bad.class[0].id;
        expectLocated(validateSgcityConfig(bad), 'class', bad.class[0].id, 'id');
    });

    it('非法枚举会指出位置', () => {
        const bad = copy();
        // 合法阵营是蜀/魏/吴/群/晋（武将总表 §1.1），用一个不存在的阵营触发枚举检查。
        (bad.hero[0] as { camp: string }).camp = '中立';
        expectLocated(validateSgcityConfig(bad), 'hero', bad.hero[0].id, 'camp');
    });

    it('加载失败时错误文本保留定位信息', () => {
        const bad = copy();
        const target = bad.equipment.find((e) => e.id === 'eq-01-wp')!;
        target.sourceMapId = 'missing-map';
        expect(() => loadSgcityConfig(bad)).toThrow(/equipment:eq-01-wp\.sourceMapId/);
    });
});

describe('sg3c-2 事件选项与文案核对', () => {
    it('每个选项都带完整成本对象，页面可直接据此置灰', () => {
        const config = loadSgcityConfig(tables);
        const resourceIds = new Set(config.resources.map((r) => r.id));
        for (const event of config.events) {
            expect(event.options.length, `${event.id} 没有选项`).toBeGreaterThan(0);
            for (const option of event.options) {
                const at = `${event.id}.${option.id}`;
                expect(option.cost, `${at}.cost 缺失，页面无法判断能否购买`).toBeDefined();
                expect(typeof option.cost, `${at}.cost 必须是对象`).toBe('object');
                for (const key of Object.keys(option.cost)) {
                    expect(resourceIds.has(key), `${at}.cost.${key} 不是已知资源`).toBe(true);
                }
            }
        }
    });

    it('伏兵事件维持迎战免费、绕路花粮草', () => {
        const config = loadSgcityConfig(tables);
        const ambushes = config.events.filter((e) => e.template === 'ambush');
        expect(ambushes.length, '没有任何伏兵事件').toBeGreaterThan(0);
        for (const event of ambushes) {
            const fight = event.options.find((o) => o.id === 'fight');
            const detour = event.options.find((o) => o.id === 'detour');
            expect(fight, `${event.id} 缺少迎战选项`).toBeDefined();
            expect(detour, `${event.id} 缺少绕路选项`).toBeDefined();
            expect(Object.keys(fight!.cost), `${event.id} 迎战不应收费`).toHaveLength(0);
            expect(detour!.cost.food ?? 0, `${event.id} 绕路应收粮草`).toBeGreaterThan(0);
        }
    });

    it('每个事件模板在三张图都有对应条目', () => {
        const config = loadSgcityConfig(tables);
        const templates = [...new Set(config.events.map((e) => e.template))];
        expect(templates.length, '没有任何事件模板').toBeGreaterThan(0);
        for (const template of templates) {
            for (const map of config.maps) {
                expect(config.events.some((e) => e.template === template && e.mapId === map.id),
                    `${template} 在 ${map.id} 缺少事件`).toBe(true);
            }
        }
    });
});
