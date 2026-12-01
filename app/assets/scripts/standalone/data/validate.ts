import type {
    BalanceRow,
    BuildingRow,
    ClassRow,
    EnemyRow,
    EquipmentRow,
    EventRow,
    HeroRow,
    LoadedSgcityConfig,
    MapRow,
    ProgressionRow,
    ResourceCost,
    ResourceRow,
    SgcityTables,
    SkillRow,
    Stats,
    ValidationError,
} from './types';

const RESOURCE_IDS = ['silver', 'food', 'wood', 'iron', 'blueprint'];

/** 返回全部问题而不是遇错即停，方便导表后一次修完。 */
export function validateSgcityConfig(tables: SgcityTables): ValidationError[] {
    const errors: ValidationError[] = [];
    const input = tables as unknown as Record<string, unknown>;
    const fail = (table: string, rowId: string, field: string, message: string): void => {
        errors.push({ table, rowId, field, message });
    };
    const rows = <T extends { id: string }>(table: string, required = true): T[] => {
        const value = input[table];
        if (value === undefined && !required) return [];
        if (!Array.isArray(value)) {
            fail(table, '-', '$', '必须是数组');
            return [];
        }
        const seen = new Set<string>();
        value.forEach((raw, index) => {
            if (!raw || typeof raw !== 'object') {
                fail(table, String(index), '$', '行必须是对象');
                return;
            }
            const id = (raw as { id?: unknown }).id;
            if (typeof id !== 'string' || id.length === 0) {
                fail(table, String(index), 'id', '必须是非空字符串');
            } else if (seen.has(id)) {
                fail(table, id, 'id', 'id 重复');
            } else {
                seen.add(id);
            }
        });
        return value as T[];
    };
    const text = (table: string, row: { id: string }, field: string, value: unknown): void => {
        if (typeof value !== 'string' || value.length === 0) fail(table, row.id, field, '必须是非空字符串');
    };
    const int = (table: string, rowId: string, field: string, value: unknown, min = 0): void => {
        if (!Number.isInteger(value) || (value as number) < min) {
            fail(table, rowId, field, `必须是大于等于 ${min} 的整数`);
        }
    };
    const oneOf = (table: string, rowId: string, field: string, value: unknown, values: readonly string[]): void => {
        if (typeof value !== 'string' || values.indexOf(value) < 0) {
            fail(table, rowId, field, `非法枚举，允许值：${values.join('/')}`);
        }
    };
    const stats = (table: string, rowId: string, field: string, value: unknown): void => {
        if (!value || typeof value !== 'object') {
            fail(table, rowId, field, '缺少属性对象');
            return;
        }
        const s = value as Partial<Stats>;
        int(table, rowId, `${field}.hp`, s.hp);
        int(table, rowId, `${field}.atk`, s.atk);
        int(table, rowId, `${field}.def`, s.def);
        int(table, rowId, `${field}.spd`, s.spd);
    };
    const resources = (table: string, rowId: string, field: string, value: unknown): void => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) {
            fail(table, rowId, field, '必须是资源对象');
            return;
        }
        for (const key of Object.keys(value as ResourceCost)) {
            if (RESOURCE_IDS.indexOf(key) < 0) fail(table, rowId, `${field}.${key}`, '未知资源 id');
            int(table, rowId, `${field}.${key}`, (value as Record<string, unknown>)[key]);
        }
    };
    const ref = (table: string, rowId: string, field: string, value: unknown, ids: Set<string>): void => {
        if (typeof value !== 'string' || !ids.has(value)) fail(table, rowId, field, `悬空引用：${String(value)}`);
    };

    const classes = rows<ClassRow>('class');
    const heroes = rows<HeroRow>('hero');
    const buildings = rows<BuildingRow>('building');
    const resourceRows = rows<ResourceRow>('resource');
    const maps = rows<MapRow>('map');
    const events = rows<EventRow>('event');
    const equipment = rows<EquipmentRow>('equipment');
    const enemies = rows<EnemyRow>('enemy');
    const progression = rows<ProgressionRow>('progression');
    const balances = rows<BalanceRow>('balance');
    const skills = rows<SkillRow>('skill', false);

    const classIds = new Set(classes.map((r) => r.id));
    const heroIds = new Set(heroes.map((r) => r.id));
    const buildingIds = new Set(buildings.map((r) => r.id));
    const mapIds = new Set(maps.map((r) => r.id));
    const equipmentIds = new Set(equipment.map((r) => r.id));
    const enemyIds = new Set(enemies.map((r) => r.id));
    const skillIds = new Set(skills.map((r) => r.id));
    const resourceIds = new Set(resourceRows.map((r) => r.id));

    for (const id of RESOURCE_IDS) {
        if (!resourceIds.has(id as ResourceRow['id'])) fail('resource', id, 'id', '缺少必需资源行');
    }
    for (const r of resourceRows) {
        text('resource', r, 'name', r.name);
        int('resource', r.id, 'baseCapacity', r.baseCapacity, 1);
        int('resource', r.id, 'initial', r.initial);
        if (Number.isInteger(r.initial) && Number.isInteger(r.baseCapacity) && r.initial > r.baseCapacity) {
            fail('resource', r.id, 'initial', '初始资源不能超过基础容量');
        }
    }
    for (const r of classes) {
        text('class', r, 'name', r.name);
        text('class', r, 'role', r.role);
        text('class', r, 'manualDirection', r.manualDirection);
        oneOf('class', r.id, 'defaultSlot', r.defaultSlot, ['front', 'back']);
        oneOf('class', r.id, 'autoBehavior', r.autoBehavior, ['front', 'lowestHp', 'current', 'support']);
    }
    for (const r of heroes) {
        text('hero', r, 'name', r.name);
        text('hero', r, 'artId', r.artId);
        oneOf('hero', r.id, 'camp', r.camp, ['蜀', '魏', '吴']);
        oneOf('hero', r.id, 'acquire', r.acquire, ['initial', 'tavern']);
        ref('hero', r.id, 'classId', r.classId, classIds);
        int('hero', r.id, 'requiredTavernLevel', r.requiredTavernLevel, 1);
        resources('hero', r.id, 'recruitCost', r.recruitCost);
        stats('hero', r.id, 'base', r.base);
        stats('hero', r.id, 'growth', r.growth);
        if (skills.length > 0) {
            ref('hero', r.id, 'basicSkillId', r.basicSkillId, skillIds);
            ref('hero', r.id, 'manualSkillId', r.manualSkillId, skillIds);
        }
    }
    for (const r of buildings) {
        text('building', r, 'name', r.name);
        if (!Array.isArray(r.levels) || r.levels.length === 0) {
            fail('building', r.id, 'levels', '至少配置一级');
            continue;
        }
        r.levels.forEach((level, index) => {
            const path = `levels[${index}]`;
            int('building', r.id, `${path}.level`, level.level, 1);
            if (level.level !== index + 1) fail('building', r.id, `${path}.level`, '等级必须从 1 连续递增');
            resources('building', r.id, `${path}.cost`, level.cost);
            resources('building', r.id, `${path}.productionPerHour`, level.productionPerHour);
            resources('building', r.id, `${path}.capacity`, level.capacity);
            int('building', r.id, `${path}.recruitSlots`, level.recruitSlots);
            int('building', r.id, `${path}.forgeQuality`, level.forgeQuality);
        });
    }
    for (const r of enemies) {
        text('enemy', r, 'name', r.name);
        text('enemy', r, 'artId', r.artId);
        ref('enemy', r.id, 'mapId', r.mapId, mapIds);
        oneOf('enemy', r.id, 'kind', r.kind, ['normal', 'elite', 'boss']);
        stats('enemy', r.id, 'stats', r.stats);
        if (!Array.isArray(r.skillIds)) fail('enemy', r.id, 'skillIds', '必须是数组');
        if (skills.length > 0) {
            ref('enemy', r.id, 'basicSkillId', r.basicSkillId, skillIds);
            (r.skillIds || []).forEach((id, i) => ref('enemy', r.id, `skillIds[${i}]`, id, skillIds));
        }
    }
    const mapOrders = new Set<number>();
    for (const r of maps) {
        text('map', r, 'name', r.name);
        int('map', r.id, 'order', r.order, 1);
        if (mapOrders.has(r.order)) fail('map', r.id, 'order', '地图顺序重复');
        mapOrders.add(r.order);
        int('map', r.id, 'recommendedPower', r.recommendedPower);
        int('map', r.id, 'foodCost', r.foodCost, 1);
        ref('map', r.id, 'bossEnemyId', r.bossEnemyId, enemyIds);
        const boss = enemies.find((e) => e.id === r.bossEnemyId);
        if (boss && (boss.kind !== 'boss' || boss.mapId !== r.id)) fail('map', r.id, 'bossEnemyId', 'Boss 必须属于本图且 kind=boss');
        if (!r.unlock || typeof r.unlock !== 'object') {
            fail('map', r.id, 'unlock', '缺少解锁对象');
        } else {
            if (r.unlock.bossMapId !== undefined) ref('map', r.id, 'unlock.bossMapId', r.unlock.bossMapId, mapIds);
            if (r.unlock.buildingId !== undefined) ref('map', r.id, 'unlock.buildingId', r.unlock.buildingId, buildingIds);
            if (r.unlock.buildingLevel !== undefined) int('map', r.id, 'unlock.buildingLevel', r.unlock.buildingLevel, 1);
        }
        if (!Array.isArray(r.nodes) || r.nodes.length !== 7) {
            fail('map', r.id, 'nodes', '每图必须为 6 个探索节点加 1 个 Boss 节点');
            continue;
        }
        const nodeIds = new Set<string>();
        r.nodes.forEach((node, index) => {
            const path = `nodes[${index}]`;
            text('map', r, `${path}.id`, node.id);
            if (nodeIds.has(node.id)) fail('map', r.id, `${path}.id`, '节点 id 重复');
            nodeIds.add(node.id);
            oneOf('map', r.id, `${path}.kind`, node.kind, ['battle', 'elite', 'event', 'chest', 'boss']);
            if ((index === r.nodes.length - 1) !== (node.kind === 'boss')) fail('map', r.id, `${path}.kind`, 'Boss 只能位于末节点');
            resources('map', r.id, `${path}.reward`, node.reward);
            int('map', r.id, `${path}.exp`, node.exp);
            if (!Array.isArray(node.enemyIds)) fail('map', r.id, `${path}.enemyIds`, '必须是数组');
            (node.enemyIds || []).forEach((id, i) => ref('map', r.id, `${path}.enemyIds[${i}]`, id, enemyIds));
            if (['battle', 'elite', 'boss'].indexOf(node.kind) >= 0 && (node.enemyIds || []).length === 0) {
                fail('map', r.id, `${path}.enemyIds`, '战斗节点至少一个敌人');
            }
            (node.blueprintIds || []).forEach((id, i) => ref('map', r.id, `${path}.blueprintIds[${i}]`, id, equipmentIds));
        });
    }
    for (const r of events) {
        ref('event', r.id, 'mapId', r.mapId, mapIds);
        oneOf('event', r.id, 'template', r.template, ['refugees', 'caravan', 'supplies', 'ambush', 'artisan', 'intel']);
        text('event', r, 'title', r.title);
        text('event', r, 'text', r.text);
        if (!Array.isArray(r.options) || r.options.length === 0) {
            fail('event', r.id, 'options', '至少一个选项');
            continue;
        }
        const optionIds = new Set<string>();
        r.options.forEach((option, index) => {
            const path = `options[${index}]`;
            text('event', r, `${path}.id`, option.id);
            text('event', r, `${path}.label`, option.label);
            if (optionIds.has(option.id)) fail('event', r.id, `${path}.id`, '选项 id 重复');
            optionIds.add(option.id);
            resources('event', r.id, `${path}.cost`, option.cost);
            resources('event', r.id, `${path}.reward`, option.reward);
            int('event', r.id, `${path}.exp`, option.exp);
            (option.blueprintIds || []).forEach((id, i) => ref('event', r.id, `${path}.blueprintIds[${i}]`, id, equipmentIds));
        });
    }
    for (const r of equipment) {
        text('equipment', r, 'name', r.name);
        oneOf('equipment', r.id, 'slot', r.slot, ['weapon', 'armor', 'seal']);
        int('equipment', r.id, 'quality', r.quality, 1);
        stats('equipment', r.id, 'stats', r.stats);
        ref('equipment', r.id, 'sourceMapId', r.sourceMapId, mapIds);
        resources('equipment', r.id, 'forgeCost', r.forgeCost);
        resources('equipment', r.id, 'enhanceBaseCost', r.enhanceBaseCost);
        resources('equipment', r.id, 'decomposeReward', r.decomposeReward);
    }
    const levels = new Set<number>();
    for (const r of progression) {
        int('progression', r.id, 'level', r.level, 1);
        if (levels.has(r.level)) fail('progression', r.id, 'level', '进阶等级重复');
        levels.add(r.level);
        resources('progression', r.id, 'cost', r.cost);
        int('progression', r.id, 'statBonusPermille', r.statBonusPermille);
        int('progression', r.id, 'skillBonusPermille', r.skillBonusPermille);
    }
    if (balances.length !== 1) fail('balance', 'global', '$', '必须且只能有一行全局常量');
    for (const r of balances) {
        int('balance', r.id, 'maxFormation', r.maxFormation, 1);
        int('balance', r.id, 'maxLevel', r.maxLevel, 1);
        int('balance', r.id, 'maxEnhanceLevel', r.maxEnhanceLevel, 1);
        int('balance', r.id, 'tickRate', r.tickRate, 1);
        int('balance', r.id, 'battleMaxTicks', r.battleMaxTicks, 1);
        int('balance', r.id, 'seedSalt', r.seedSalt);
        int('balance', r.id, 'offlineBaseSeconds', r.offlineBaseSeconds);
        int('balance', r.id, 'offlineSecondsPerWarehouseLevel', r.offlineSecondsPerWarehouseLevel);
        if (!Array.isArray(r.initialHeroIds) || r.initialHeroIds.length > r.maxFormation) fail('balance', r.id, 'initialHeroIds', '初始英雄数不能超过编队上限');
        (r.initialHeroIds || []).forEach((id, i) => {
            ref('balance', r.id, `initialHeroIds[${i}]`, id, heroIds);
            const hero = heroes.find((h) => h.id === id);
            if (hero && hero.acquire !== 'initial') fail('balance', r.id, `initialHeroIds[${i}]`, '初始英雄 acquire 必须为 initial');
        });
        if (!Array.isArray(r.xpPerLevel) || r.xpPerLevel.length !== r.maxLevel) fail('balance', r.id, 'xpPerLevel', '经验表长度必须等于最大等级');
        (r.xpPerLevel || []).forEach((xp, i) => int('balance', r.id, `xpPerLevel[${i}]`, xp));
        int('balance', r.id, 'bossScoreBasePerMap', r.bossScoreBasePerMap);
        int('balance', r.id, 'bossScoreRoundPenalty', r.bossScoreRoundPenalty);
        int('balance', r.id, 'bossScoreHpWeight', r.bossScoreHpWeight);
        int('balance', r.id, 'bossScoreAliveWeight', r.bossScoreAliveWeight);
    }
    for (const r of skills) {
        text('skill', r, 'name', r.name);
        if (typeof r.manual !== 'boolean') fail('skill', r.id, 'manual', '必须是布尔值');
        int('skill', r.id, 'energyCost', r.energyCost);
        int('skill', r.id, 'cooldownTicks', r.cooldownTicks);
        if (!Array.isArray(r.effects)) fail('skill', r.id, 'effects', '必须是数组');
    }
    return errors;
}

export function loadSgcityConfig(tables: SgcityTables): LoadedSgcityConfig {
    const errors = validateSgcityConfig(tables);
    if (errors.length > 0) {
        const detail = errors.map((e) => `[${e.table}:${e.rowId}.${e.field}] ${e.message}`).join('\n');
        throw new Error(`《三国模拟城池》配置校验失败：\n${detail}`);
    }
    return {
        classes: tables.class,
        heroes: tables.hero,
        buildings: tables.building,
        resources: tables.resource,
        maps: tables.map,
        events: tables.event,
        equipment: tables.equipment,
        enemies: tables.enemy,
        progression: tables.progression,
        skills: tables.skill || [],
        balance: tables.balance[0],
    };
}
