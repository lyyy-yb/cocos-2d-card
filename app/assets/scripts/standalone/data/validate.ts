import { jobIds } from '../contract/heroJobs';
import type {
    BalanceRow,
    BuildingRow,
    ClassRow,
    EnemyRow,
    EquipmentRow,
    EventRow,
    GridCell,
    HeroRow,
    LoadedSgcityConfig,
    MapRow,
    ProgressionRow,
    ProfessionRow,
    ResourceCost,
    ResourceRow,
    SgcityTables,
    SkillRow,
    Stats,
    TowerFloorRow,
    ValidationError,
} from './types';

const RESOURCE_IDS = ['silver', 'food', 'wood', 'iron', 'blueprint', 'herb'];

function intField(errors: ValidationError[], table: string, rowId: string, field: string, value: unknown, min = 0): void {
    if (!Number.isInteger(value) || (value as number) < min) {
        errors.push({ table, rowId, field, message: `必须是大于等于 ${min} 的整数` });
    }
}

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
    /** 允许空串的文本：用于「这一项可选、留空表示没有素材」的场景（武将立绘）。 */
    const optionalText = (table: string, rowId: string, field: string, value: unknown): void => {
        if (typeof value !== 'string') fail(table, rowId, field, '必须是字符串');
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
    /** 允许为空的引用：用于「三流/二流没有专属技」这种明确的空值语义（总表 §6.1）。 */
    const optionalRef = (table: string, rowId: string, field: string, value: unknown, ids: Set<string>): void => {
        if (value === null || value === undefined) return;
        ref(table, rowId, field, value, ids);
    };
    const permille = (table: string, rowId: string, field: string, value: unknown): void => {
        int(table, rowId, field, value);
        if (Number.isInteger(value) && (value as number) > 1000) fail(table, rowId, field, '千分比不能超过 1000');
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
    validateTower(tables, errors, enemyIds, equipmentIds);
    for (const r of classes) {
        text('class', r, 'name', r.name);
        text('class', r, 'role', r.role);
        text('class', r, 'manualDirection', r.manualDirection);
        oneOf('class', r.id, 'defaultSlot', r.defaultSlot, ['front', 'back']);
        oneOf('class', r.id, 'autoBehavior', r.autoBehavior, ['front', 'lowestHp', 'current', 'support']);
    }
    const weaponNames = new Set(equipment.map(e => e.name));
    for (const r of heroes) {
        text('hero', r, 'name', r.name);
        // 立绘可以缺：素材未做的武将走占位图（总表 §6.2.10「资源失败均有占位与重试」）。
        optionalText('hero', r.id, 'artId', r.artId);
        oneOf('hero', r.id, 'camp', r.camp, ['蜀', '魏', '吴', '群', '晋']);
        oneOf('hero', r.id, 'acquire', r.acquire, ['initial', 'tavern']);
        ref('hero', r.id, 'classId', r.classId, classIds);
        oneOf('hero', r.id, 'jobId', r.jobId, jobIds);
        text('hero', r, 'weaponForm', r.weaponForm);
        if (r.basicName !== undefined) text('hero', r, 'basicName', r.basicName);
        if ((r.aptitudeTier ?? 1) <= 3) {
            text('hero', r, 'weaponTitle', r.weaponTitle);
            if (r.weaponTitle && weaponNames.has(r.weaponTitle)) fail('hero', r.id, 'weaponTitle', '兵器题名与其他武将或装备重名');
            if (r.weaponTitle) weaponNames.add(r.weaponTitle);
        } else if (r.weaponTitle !== undefined) {
            fail('hero', r.id, 'weaponTitle', '彩色专武武将沿用专武名');
        }
        int('hero', r.id, 'requiredTavernLevel', r.requiredTavernLevel, 1);
        resources('hero', r.id, 'recruitCost', r.recruitCost);
        stats('hero', r.id, 'base', r.base);
        stats('hero', r.id, 'growth', r.growth);
        if (r.startEnergy !== undefined) permille('hero', r.id, 'startEnergy', r.startEnergy);
        if (r.energyGainPermille !== undefined) int('hero', r.id, 'energyGainPermille', r.energyGainPermille, 1);
        if (skills.length > 0) {
            ref('hero', r.id, 'basicSkillId', r.basicSkillId, skillIds);
            // 三流/二流没有专属技，总表 §6.1 要求这里是 null 而不是空壳技能。
            optionalRef('hero', r.id, 'manualSkillId', r.manualSkillId, skillIds);
        }
    }
    // 武将总表 §6.2 的硬指标：总数、五阵营各 36、五档人数、专属技数量。
    // 这些是内容契约，不是「风格建议」——破了就说明表或生成器跑偏了。
    if (heroes.length !== 180) {
        fail('hero', 'total', 'count', `武将总数 ${heroes.length} ≠ 180`);
    }
    const campCount: Record<string, number> = {};
    const tierCount: Record<string, number> = {};
    for (const r of heroes) {
        campCount[r.camp] = (campCount[r.camp] || 0) + 1;
        const tier = String(r.aptitudeTier);
        tierCount[tier] = (tierCount[tier] || 0) + 1;
    }
    for (const camp of ['蜀', '魏', '吴', '群', '晋']) {
        if ((campCount[camp] || 0) !== 36) {
            fail('hero', camp, 'camp', `${camp} 阵营 ${campCount[camp] || 0} 人 ≠ 36`);
        }
    }
    for (const [tier, expected] of [['1', 35], ['2', 45], ['3', 40], ['4', 35], ['5', 25]]) {
        if ((tierCount[tier] || 0) !== expected) {
            fail('hero', `tier${tier}`, 'aptitudeTier', `${tier} 档 ${tierCount[tier] || 0} 人 ≠ ${expected}`);
        }
    }
    const withSignature = heroes.filter((r) => r.manualSkillId);
    if (withSignature.length !== 100) {
        fail('hero', 'signature', 'manualSkillId', `有专属技的 ${withSignature.length} 人 ≠ 100`);
    }
    for (const r of heroes) {
        const tier = r.aptitudeTier ?? 1;
        if (tier >= 3 && !r.manualSkillId) {
            fail('hero', r.id, 'manualSkillId', '一流及以上必须有专属技');
        }
        if (tier < 3 && r.manualSkillId) {
            fail('hero', r.id, 'manualSkillId', '三流/二流不得有专属技');
        }
    }
    // 初始阵容：四名三流打底 + 唯一一名封神/绝世。
    // 用户后续拍板允许赠送一名高档武将负责首个 Boss 的打断教学；
    // 其余仍按总表 §1.4 保持低起点。
    const initial = heroes.filter((r) => r.acquire === 'initial');
    if (initial.length !== 5) {
        fail('hero', 'initial', 'acquire', `初始武将 ${initial.length} 人 ≠ 5`);
    }
    const highInitial = initial.filter((r) => (r.aptitudeTier ?? 1) >= 4);
    if (highInitial.length !== 1) {
        fail('hero', 'initial', 'aptitudeTier', `高档初始武将 ${highInitial.length} 人 ≠ 1`);
    }
    for (const r of initial) {
        if ((r.aptitudeTier ?? 1) >= 3 && !r.manualSkillId) {
            fail('hero', r.id, 'manualSkillId', '高档初始武将有专属技');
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
        if (r.startEnergy !== undefined) permille('enemy', r.id, 'startEnergy', r.startEnergy);
        if (r.energyGainPermille !== undefined) int('enemy', r.id, 'energyGainPermille', r.energyGainPermille, 1);
        if (r.enrageOnBossDowned) {
            int('enemy', r.id, 'enrageOnBossDowned.atkPermille', r.enrageOnBossDowned.atkPermille, 1);
        }
        if (!Array.isArray(r.skillIds)) fail('enemy', r.id, 'skillIds', '必须是数组');
        if (skills.length > 0) {
            ref('enemy', r.id, 'basicSkillId', r.basicSkillId, skillIds);
            (r.skillIds || []).forEach((id, i) => ref('enemy', r.id, `skillIds[${i}]`, id, skillIds));
        }
    }
    const mapOrders = new Set<number>();
    const estateNames = new Set<string>();
    for (const m of maps) {
        const e = m.estate;
        if (e === undefined) continue;
        text('map', m, 'estate.name', e?.name);
        oneOf('map', m.id, 'estate.civil', e?.civil, ['silver', 'wood']);
        oneOf('map', m.id, 'estate.military', e?.military, ['iron', 'food']);
        int('map', m.id, 'estate.amount', e?.amount, 1);
        if (estateNames.has(e?.name)) fail('map', m.id, 'estate.name', '分城重名');
        estateNames.add(e?.name);
    }
    // 检查全境向同一侧调配的极端值，不能靠运行时截断负数来平白多产。
    const manorLevels = buildings.find(b => b.id === 'manor')?.levels;
    if (Array.isArray(manorLevels)) for (const level of manorLevels) {
        for (const key of ['silver', 'wood', 'food', 'iron'] as const) {
            const load = maps.reduce((sum, m) => sum + (m.estate?.civil === key || m.estate?.military === key ? m.estate.amount : 0), 0);
            if (load && load * (3 + level.level) >= (level.productionPerHour?.[key] ?? 0) * 4) {
                fail('building', 'manor', 'productionPerHour.' + key, '分城调配可能耗尽该产线');
            }
        }
    }
    const jadeNames = new Set<string>();
    for (const r of maps) {
        const jade = r.weaponJade;
        if (jade !== undefined) {
            text('map', r, 'weaponJade.name', jade?.name);
            oneOf('map', r.id, 'weaponJade.stat', jade?.stat, ['hp', 'atk', 'def', 'spd']);
            int('map', r.id, 'weaponJade.value', jade?.value, 1);
            if (jadeNames.has(jade?.name)) fail('map', r.id, 'weaponJade.name', '兵玉名称重复');
            jadeNames.add(jade?.name);
        }
        text('map', r, 'name', r.name);
        int('map', r.id, 'order', r.order, 1);
        if (mapOrders.has(r.order)) fail('map', r.id, 'order', '地图顺序重复');
        mapOrders.add(r.order);
        int('map', r.id, 'recommendedLevel', r.recommendedLevel, 1);
        int('map', r.id, 'recommendedPower', r.recommendedPower, 1);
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
        // 节点数允许随场景规模变化（M8 八场景：每张图的路径长度不同），
        // 但至少要有一个普通节点与一个 Boss，且 Boss 必须是最后一个。
        if (!Array.isArray(r.nodes) || r.nodes.length < 2) {
            fail('map', r.id, 'nodes', '每图至少要有 1 个探索节点加 1 个 Boss 节点');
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
            if (node.firstClearHpPermille !== undefined) {
                const field = `${path}.firstClearHpPermille`;
                int('map', r.id, field, node.firstClearHpPermille, 1);
                if (node.firstClearHpPermille > 1000 || !['battle', 'elite'].includes(node.kind)) {
                    fail('map', r.id, field, '仅普通战与精英战可设首通前生命比例，最大 1000');
                }
            }
            if (!Array.isArray(node.enemyIds)) fail('map', r.id, `${path}.enemyIds`, '必须是数组');
            (node.enemyIds || []).forEach((id, i) => ref('map', r.id, `${path}.enemyIds[${i}]`, id, enemyIds));
            if (['battle', 'elite', 'boss'].indexOf(node.kind) >= 0 && (node.enemyIds || []).length === 0) {
                fail('map', r.id, `${path}.enemyIds`, '战斗节点至少一个敌人');
            }
            if (!Array.isArray(node.blueprintIds)) fail('map', r.id, `${path}.blueprintIds`, '必须是数组（领域层直接读取）');
            else (node.blueprintIds || []).forEach((id, i) => ref('map', r.id, `${path}.blueprintIds[${i}]`, id, equipmentIds));
        });
        // 事件节点必须能在事件池里抽到事件，否则推进时会除以零。
        if (r.nodes.some((n) => n.kind === 'event') && !events.some((e) => e.mapId === r.id)) {
            fail('map', r.id, 'nodes', '本图有事件节点但没有配置任何事件');
        }
        // 网格布局（sg4c，可选）：旧图没有 grid 字段，仍走线性节点。
        if (r.grid !== undefined) {
            validateMapGrid(r, new Set(events.map((e) => e.id)), enemyIds, equipmentIds, fail);
        }
    }
    for (const r of events) {
        ref('event', r.id, 'mapId', r.mapId, mapIds);
        oneOf('event', r.id, 'template', r.template,
            ['refugees', 'caravan', 'supplies', 'ambush', 'artisan', 'intel', 'cache', 'scout']);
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
            if (!Array.isArray(option.blueprintIds)) fail('event', r.id, `${path}.blueprintIds`, '必须是数组（领域层直接读取）');
            else (option.blueprintIds || []).forEach((id, i) => ref('event', r.id, `${path}.blueprintIds[${i}]`, id, equipmentIds));
            if (option.uniqueItemId !== undefined) ref('event', r.id, `${path}.uniqueItemId`, option.uniqueItemId, equipmentIds);
        });
    }
    for (const jobId of jobIds) {
        for (const tier of [1, 2, 3]) {
            const rows = equipment.filter(e => e.slot === 'weapon' && !e.ownerHeroId && e.quality === tier && e.weaponKind === jobId);
            if (rows.length !== 1) fail('equipment', jobId, 'weaponKind', '每种兵器每档应有一张普通蓝图');
        }
    }
    const uniqueIds = new Set<string>();
    for (const r of equipment) {
        text('equipment', r, 'name', r.name);
        if (r.slot === 'weapon') {
            oneOf('equipment', r.id, 'weaponKind', r.weaponKind, jobIds);
            if (r.ownerHeroId && heroes.find(h => h.id === r.ownerHeroId)?.jobId !== r.weaponKind) {
                fail('equipment', r.id, 'ownerHeroId', '专武类别与武将职业不符');
            }
        }
        oneOf('equipment', r.id, 'slot', r.slot, ['weapon', 'helmet', 'armor', 'leggings', 'boots', 'mount', 'trinket']);
        // 0 = 唯一奇物（无品质）；1～5 = 白蓝紫橙彩。
        int('equipment', r.id, 'quality', r.quality, 0);
        if (r.quality === 0 && !r.unique) fail('equipment', r.id, 'unique', '无品质装备必须标记 unique=true');
        if (r.equipmentId) {
            if (uniqueIds.has(r.equipmentId)) fail('equipment', r.id, 'equipmentId', '永久唯一 id 重复');
            uniqueIds.add(r.equipmentId);
        }
        stats('equipment', r.id, 'stats', r.stats);
        // 奇物来源图尚未实装时 sourceMapId 允许为空串；固定来源由格子/事件配置说明。
        if (r.sourceMapId && r.sourceMapId.indexOf('tower-') !== 0 && r.sourceMapId.indexOf('hero:') !== 0) {
            ref('equipment', r.id, 'sourceMapId', r.sourceMapId, mapIds);
        } else if (r.sourceMapId && r.sourceMapId.indexOf('tower-') === 0) {
            const floor = Number(r.sourceMapId.slice(6));
            const towerFloorRows = tables.towerFloor || [];
            if (towerFloorRows.length > 0 && (!Number.isInteger(floor) || !towerFloorRows.some((row) => row.floor === floor))) {
                fail('equipment', r.id, 'sourceMapId', `悬空引用：${r.sourceMapId}`);
            }
        }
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
        (r.xpPerLevel || []).forEach((xp, i) => {
            int('balance', r.id, `xpPerLevel[${i}]`, xp);
            // 末项是满级后的占位；其余任何 0 都会把等级永久封死在这一级。
            if (i < r.xpPerLevel.length - 1 && Number.isInteger(xp) && xp <= 0) {
                fail('balance', r.id, `xpPerLevel[${i}]`, '除最后一项外必须大于 0');
            }
        });
        int('balance', r.id, 'bossScoreBasePerMap', r.bossScoreBasePerMap);
        int('balance', r.id, 'bossScoreRoundPenalty', r.bossScoreRoundPenalty);
        int('balance', r.id, 'bossScoreHpWeight', r.bossScoreHpWeight);
        int('balance', r.id, 'bossScoreAliveWeight', r.bossScoreAliveWeight);
    }
    const EFFECT_TYPES = ['damage', 'aoeDamage', 'multiHit', 'heal', 'hot', 'shield', 'defDown', 'buff',
        'dot', 'energyRefund', 'interruptCharge', 'delayDamage', 'dispel', 'reflect', 'ailment',
        'mark', 'focus', 'detonate', 'ailmentAmp', 'cooldownReduce', 'delayAction', 'lifesteal', 'taunt'];
    const EFFECT_REQUIRED: Record<string, string[]> = {
        damage: ['power'], aoeDamage: ['power'], multiHit: ['power', 'hits'], heal: ['power'],
        hot: ['power', 'durationTicks'], shield: ['power', 'durationTicks'],
        defDown: ['value', 'durationTicks'], buff: ['stat', 'value', 'durationTicks'],
        dot: ['power', 'durationTicks'], energyRefund: ['value'], interruptCharge: [],
        delayDamage: ['power', 'delayTicks'], dispel: [], reflect: ['value', 'durationTicks'],
        ailment: ['ailment', 'durationTicks'], mark: ['durationTicks'],
        focus: ['valuePerStack', 'maxStacks', 'durationTicks'],
        detonate: ['ailment', 'powerPerStack'], ailmentAmp: ['ailment', 'value', 'durationTicks'],
        cooldownReduce: ['value'], delayAction: ['ticks'], lifesteal: ['value'], taunt: ['durationTicks'],
    };
    const CONDITIONS = ['always', 'casterHpBelow', 'casterHpAtLeast', 'targetHpBelow',
        'targetHpAtLeast', 'targetIsCharging', 'targetIsBoss', 'selfIsTarget',
        'targetHasAilment', 'targetIsMarked'];
    const AILMENTS = ['bleed', 'poison', 'burn', 'plague'];
    const TARGETS = ['currentTarget', 'frontEnemy', 'lowestHpEnemy', 'backEnemy', 'randomEnemy',
        'lowestHpAlly', 'allAllies', 'allEnemies', 'self'];
    for (const r of skills) {
        text('skill', r, 'name', r.name);
        if (typeof r.manual !== 'boolean') fail('skill', r.id, 'manual', '必须是布尔值');
        int('skill', r.id, 'energyCost', r.energyCost);
        if (Number.isInteger(r.energyCost) && r.energyCost > 1000) fail('skill', r.id, 'energyCost', '能量消耗不能超过 1000');
        int('skill', r.id, 'cooldownTicks', r.cooldownTicks);
        if (r.auto !== undefined) oneOf('skill', r.id, 'auto', r.auto, ['basicAttack', 'autoCast']);
        if (r.target !== undefined) oneOf('skill', r.id, 'target', r.target, TARGETS);
        if (r.intervalTicks !== undefined) int('skill', r.id, 'intervalTicks', r.intervalTicks, 1);
        if (r.autoEnergyThreshold !== undefined) permille('skill', r.id, 'autoEnergyThreshold', r.autoEnergyThreshold);
        if (r.priority !== undefined) int('skill', r.id, 'priority', r.priority);
        if (r.phase !== undefined) int('skill', r.id, 'phase', r.phase, 1);
        if (r.phaseTable !== undefined) {
            const table = r.phaseTable;
            if (!Array.isArray(table) || table.length < 2) {
                fail('skill', r.id, 'phaseTable', 'Boss 阶段表至少两项');
            } else {
                let previous = 1001;
                table.forEach((p, i) => {
                    const path = `phaseTable[${i}]`;
                    int('skill', r.id, `${path}.index`, p && p.index, 1);
                    if (p && p.index !== i + 1) fail('skill', r.id, `${path}.index`, '阶段必须从 1 连续递增');
                    permille('skill', r.id, `${path}.hpPermille`, p && p.hpPermille);
                    if (p && Number.isInteger(p.hpPermille) && p.hpPermille >= previous) {
                        fail('skill', r.id, `${path}.hpPermille`, '阶段阈值必须严格递减');
                    }
                    if (p) previous = p.hpPermille;
                });
                if (table[0] && table[0].hpPermille !== 1000) {
                    fail('skill', r.id, 'phaseTable[0].hpPermille', '第一阶段阈值必须为 1000');
                }
            }
        }
        if (r.charge !== undefined) {
            if (!r.charge || typeof r.charge !== 'object') fail('skill', r.id, 'charge', '必须是对象');
            else int('skill', r.id, 'charge.ticks', r.charge.ticks, 1);
        }
        if (!Array.isArray(r.effects)) {
            fail('skill', r.id, 'effects', '必须是数组');
            continue;
        }
        r.effects.forEach((raw, i) => {
            const path = `effects[${i}]`;
            const effect = raw as unknown as Record<string, unknown>;
            if (!effect || typeof effect !== 'object') {
                fail('skill', r.id, path, '效果必须是对象');
                return;
            }
            const type = effect.type;
            oneOf('skill', r.id, `${path}.type`, type, EFFECT_TYPES);
            if (typeof type !== 'string' || EFFECT_REQUIRED[type] === undefined) return;
            for (const field of EFFECT_REQUIRED[type]) {
                if (field === 'stat') oneOf('skill', r.id, `${path}.stat`, effect.stat, ['atk', 'def', 'spd', 'dodge']);
                else if (field === 'ailment') oneOf('skill', r.id, `${path}.ailment`, effect.ailment, AILMENTS);
                else if (['durationTicks', 'delayTicks', 'hits', 'ticks', 'maxStacks'].indexOf(field) >= 0) int('skill', r.id, `${path}.${field}`, effect[field], 1);
                else int('skill', r.id, `${path}.${field}`, effect[field]);
            }
            if (effect.power !== undefined) int('skill', r.id, `${path}.power`, effect.power);
            if (effect.powerPerStack !== undefined) int('skill', r.id, `${path}.powerPerStack`, effect.powerPerStack);
            if (effect.valuePerStack !== undefined) int('skill', r.id, `${path}.valuePerStack`, effect.valuePerStack);
            if (effect.chance !== undefined) permille('skill', r.id, `${path}.chance`, effect.chance);
            if (effect.powerFromDef !== undefined) int('skill', r.id, `${path}.powerFromDef`, effect.powerFromDef);
            if (effect.maxStacks !== undefined) int('skill', r.id, `${path}.maxStacks`, effect.maxStacks, 1);
            for (const field of ['value', 'flat']) {
                if (effect[field] !== undefined) int('skill', r.id, `${path}.${field}`, effect[field]);
            }
            if (effect.intervalTicks !== undefined) int('skill', r.id, `${path}.intervalTicks`, effect.intervalTicks, 1);
            if (effect.count !== undefined) int('skill', r.id, `${path}.count`, effect.count, 1);
            if (effect.target !== undefined) oneOf('skill', r.id, `${path}.target`, effect.target, TARGETS);
            if (effect.stack !== undefined) oneOf('skill', r.id, `${path}.stack`, effect.stack, ['replace', 'max', 'stack']);
            if (effect.when !== undefined) {
                const when = effect.when as Record<string, unknown>;
                if (!when || typeof when !== 'object') fail('skill', r.id, `${path}.when`, '必须是对象');
                else {
                    oneOf('skill', r.id, `${path}.when.kind`, when.kind, CONDITIONS);
                    if (when.permille !== undefined) permille('skill', r.id, `${path}.when.permille`, when.permille);
                    if (when.ailment !== undefined) oneOf('skill', r.id, `${path}.when.ailment`, when.ailment, AILMENTS);
                }
            }
        });
    }
    if (skills.length > 0) {
        const byId = new Map(skills.map((s) => [s.id, s]));
        const units = [
            ...heroes.map((h) => ({ table: 'hero', unit: h, ids: [h.basicSkillId, h.manualSkillId] })),
            ...enemies.map((e) => ({ table: 'enemy', unit: e, ids: [e.basicSkillId, ...(e.skillIds || [])] })),
        ];
        for (const u of units) {
            const own = u.ids.map((id) => byId.get(id)).filter((s): s is SkillRow => s !== undefined);
            const basics = own.filter((s) => s.auto === 'basicAttack');
            if (basics.length !== 1) fail(u.table, u.unit.id, 'basicSkillId', '每个单位必须且只能有一个普攻技能');
            else if (byId.get(u.ids[0]) !== basics[0]) fail(u.table, u.unit.id, 'basicSkillId', 'basicSkillId 必须指向普攻技能');
            if (u.table === 'hero') {
                const manual = byId.get(u.ids[1]);
                if (manual && (manual.manual !== true || manual.effects.length === 0)) {
                    fail('hero', u.unit.id, 'manualSkillId', '手动技必须为 manual=true 且有效果');
                }
                const auto = own.find((s) => s.auto === 'autoCast');
                if (auto && manual && Number.isInteger(auto.autoEnergyThreshold)
                    && (auto.autoEnergyThreshold as number) < manual.energyCost) {
                    fail('hero', u.unit.id, 'manualSkillId', '自动技门槛不能低于手动技能量消耗');
                }
            }
            const enemy = u.table === 'enemy' ? enemies.find((e) => e.id === u.unit.id) : undefined;
            if (enemy && enemy.kind === 'boss') {
                const phased = own.filter((s) => s.phaseTable !== undefined);
                if (phased.length !== 1) fail('enemy', enemy.id, 'skillIds', 'Boss 必须且只能在一条技能声明 phaseTable');
                else {
                    const maxPhase = phased[0].phaseTable!.length;
                    for (const s of own) {
                        if (s.phase !== undefined && Number.isInteger(s.phase) && s.phase > maxPhase) {
                            fail('skill', s.id, 'phase', '技能阶段超出该 Boss 的阶段表');
                        }
                    }
                }
            }
        }
        const heroInterrupts = skills.some((s) => s.manual && s.effects.some((e) => (e as unknown as Record<string, unknown>).type === 'interruptCharge'));
        const bossCharges = enemies.some((e) => e.kind === 'boss'
            && [e.basicSkillId, ...(e.skillIds || [])].some((id) => byId.get(id)?.charge !== undefined));
        if (bossCharges && !heroInterrupts) {
            fail('skill', '-', 'effects', '存在 Boss 蓄力技时，英雄手动技必须至少有一条 interruptCharge 效果');
        }
    }
    // 职业分支表：每个基础职业两条分支，每条分支三阶（30/60/90），技能引用必须存在且形态正确。
    const professions = rows<ProfessionRow>('profession', false);
    if (professions.length > 0) {
        const skillById = new Map(skills.map((s) => [s.id, s]));
        const byClass = new Map<string, ProfessionRow[]>();
        for (const r of professions) {
            text('profession', r, 'name', r.name);
            if (!classIds.has(r.classId)) fail('profession', r.id, 'classId', '基础职业不存在');
            if (r.slot !== 'front' && r.slot !== 'back') fail('profession', r.id, 'slot', '必须是 front 或 back');
            if (!Array.isArray(r.stages) || r.stages.length !== 3) {
                fail('profession', r.id, 'stages', '必须恰好三阶（30/60/90）');
                continue;
            }
            const seenRanks = new Set<number>();
            for (const stage of r.stages) {
                if (stage.rank !== 1 && stage.rank !== 2 && stage.rank !== 3) {
                    fail('profession', r.id, 'stages.rank', '阶级只能是 1/2/3');
                    continue;
                }
                if (seenRanks.has(stage.rank)) fail('profession', r.id, 'stages.rank', '阶级重复');
                seenRanks.add(stage.rank);
                const expectedLevel = stage.rank * 30;
                if (stage.level !== expectedLevel) {
                    fail('profession', r.id, 'stages.level', `第 ${stage.rank} 阶必须对应 ${expectedLevel} 级`);
                }
                text('profession', r, 'stages.name', stage.name);
                text('profession', r, 'stages.desc', stage.desc);
                const skill = skillById.get(stage.skillId);
                if (!skill) {
                    fail('profession', r.id, 'stages.skillId', `技能不存在：${stage.skillId}`);
                } else if (stage.rank === 2 && skill.passive !== true) {
                    fail('profession', r.id, 'stages.skillId', '60 级分支被动必须标记 passive=true');
                } else if (stage.rank !== 2 && skill.manual !== true) {
                    fail('profession', r.id, 'stages.skillId', '30/90 级分支技必须是手动技');
                }
                int('profession', r.id, 'stages.cost.silver', stage.cost?.silver ?? 0, 1);
                int('profession', r.id, 'stages.cost.essence', stage.cost?.essence ?? 0, 1);
            }
            int('profession', r.id, 'respecCost.silver', r.respecCost?.silver ?? 0, 1);
            const list = byClass.get(r.classId) ?? [];
            list.push(r);
            byClass.set(r.classId, list);
        }
        // 六条职业树固定：每个基础职业恰好两条分支
        for (const cls of classes) {
            const list = byClass.get(cls.id) ?? [];
            if (list.length !== 2) {
                fail('profession', cls.id, 'classId', `基础职业 ${cls.name} 必须有两条分支，当前 ${list.length} 条`);
            }
        }
    }
    return errors;
}

/** 网格布局校验：枚举、坐标、唯一入口/Boss、引用与种子池。只校验结构，可达性归领域层性质测试。 */
function validateMapGrid(
    map: MapRow,
    eventIds: Set<string>,
    enemyIds: Set<string>,
    equipmentIds: Set<string>,
    fail: (table: string, rowId: string, field: string, message: string) => void,
): void {
    const grid = map.grid!;
    const path = 'grid';
    const int = (field: string, value: unknown, min = 0): void => {
        if (!Number.isInteger(value) || (value as number) < min) fail('map', map.id, `${path}.${field}`, `必须是大于等于 ${min} 的整数`);
    };
    int('width', grid.width, 1);
    int('height', grid.height, 1);
    const cellTypes = ['empty', 'battle', 'elite', 'event', 'chest', 'mine', 'herb', 'forage', 'quest', 'boss', 'entry', 'hidden', 'gate', 'wind', 'fireShip'];
    const counts: Record<string, number> = {};
    const seen = new Set<string>();
    (grid.cells || []).forEach((cell, index) => {
        const at = `${path}.cells[${index}]`;
        if (cellTypes.indexOf(cell.type) < 0) fail('map', map.id, `${at}.type`, `非法格子类型：${cell.type}`);
        int(`${at}.x`, cell.x);
        int(`${at}.y`, cell.y);
        if (cell.x >= grid.width || cell.y >= grid.height) fail('map', map.id, at, '格子坐标越界');
        const key = `${cell.x},${cell.y}`;
        if (seen.has(key)) fail('map', map.id, at, `格子坐标重复：${key}`);
        seen.add(key);
        counts[cell.type] = (counts[cell.type] || 0) + 1;
        if (cell.gate) {
            if (['str', 'int', 'dex'].indexOf(cell.gate.stat) < 0) fail('map', map.id, `${at}.gate.stat`, '非法门槛属性');
            int(`${at}.gate.required`, cell.gate.required);
            if (cell.gate.requiresFlag !== undefined && typeof cell.gate.requiresFlag !== 'string') {
                fail('map', map.id, `${at}.gate.requiresFlag`, '令牌键必须是字符串');
            }
        }
        if (cell.flagOnTake !== undefined && typeof cell.flagOnTake !== 'string') {
            fail('map', map.id, `${at}.flagOnTake`, '令牌键必须是字符串');
        }
        if (cell.flagClears !== undefined) {
            if (!Array.isArray(cell.flagClears) || cell.flagClears.some((f) => typeof f !== 'string')) {
                fail('map', map.id, `${at}.flagClears`, '清除令牌必须是字符串数组');
            }
        }
        if (cell.name !== undefined && typeof cell.name !== 'string') {
            fail('map', map.id, `${at}.name`, '格子显示名必须是字符串');
        }
        if ((cell.type === 'wind' || cell.type === 'fireShip') && !cell.flagOnTake) {
            fail('map', map.id, `${at}.flagOnTake`, `${cell.type} 格必须声明 flagOnTake`);
        }
        for (const id of cell.enemyIds || []) {
            if (!enemyIds.has(id)) fail('map', map.id, `${at}.enemyIds`, `悬空引用：${id}`);
        }
        for (const id of cell.blueprintIds || []) {
            if (!equipmentIds.has(id)) fail('map', map.id, `${at}.blueprintIds`, `悬空引用：${id}`);
        }
        if (cell.uniqueItemId !== undefined && !equipmentIds.has(cell.uniqueItemId)) {
            fail('map', map.id, `${at}.uniqueItemId`, `悬空引用：${cell.uniqueItemId}`);
        }
        if (cell.eventId && !eventIds.has(cell.eventId)) fail('map', map.id, `${at}.eventId`, `悬空引用：${cell.eventId}`);
        if (cell.reward) {
            // 格子奖励允许 ingredient（食材只在探索 carried 里，不是城池资源）。
            const allowed = RESOURCE_IDS.concat(['ingredient']);
            for (const key of Object.keys(cell.reward)) {
                if (allowed.indexOf(key) < 0) fail('map', map.id, `${at}.reward.${key}`, '未知资源 id');
                int(`${at}.reward.${key}`, (cell.reward as Record<string, unknown>)[key]);
            }
        }
    });
    if (counts.entry !== 1) fail('map', map.id, `${path}.cells`, '入口必须且只能有一个');
    if (counts.boss !== 1) fail('map', map.id, `${path}.cells`, 'Boss 必须且只能有一个');
    for (const type of Object.keys(grid.shufflePool || {})) {
        if (cellTypes.indexOf(type) < 0) fail('map', map.id, `${path}.shufflePool.${type}`, '非法格子类型');
        int(`${path}.shufflePool.${type}`, (grid.shufflePool as Record<string, unknown>)[type]);
    }
    if (!Array.isArray(grid.eventPool)) fail('map', map.id, `${path}.eventPool`, '必须是数组');
    else for (const id of grid.eventPool) {
        if (!eventIds.has(id)) fail('map', map.id, `${path}.eventPool`, `悬空引用：${id}`);
    }
}

function validateTowerGrid(table: string, rowId: string, floor: TowerFloorRow, errors: ValidationError[]): void {
    const grid = floor.grid;
    if (!grid || typeof grid !== 'object') {
        errors.push({ table, rowId, field: 'grid', message: '缺少塔层网格' });
        return;
    }
    intField(errors, table, rowId, 'grid.width', grid.width, 1);
    intField(errors, table, rowId, 'grid.height', grid.height, 1);
    if (grid.width !== 7 || grid.height !== 9) {
        errors.push({ table, rowId, field: 'grid', message: '试炼塔固定为 7×9 逻辑格' });
    }
    const types = new Set(['empty', 'battle', 'elite', 'event', 'chest', 'hidden', 'entry', 'gate', 'boss']);
    const seen = new Set<string>();
    const cells = Array.isArray(grid.cells) ? grid.cells : [];
    let entry = 0;
    let gate = 0;
    const cellsByKey = new Map<string, GridCell>();
    for (const cell of cells) {
        const at = `grid.cells[${seen.size}]`;
        intField(errors, table, rowId, `${at}.x`, cell.x);
        intField(errors, table, rowId, `${at}.y`, cell.y);
        if (cell.x >= grid.width || cell.y >= grid.height) {
            errors.push({ table, rowId, field: at, message: '格子坐标越界' });
        }
        if (!types.has(cell.type)) {
            errors.push({ table, rowId, field: `${at}.type`, message: `非法塔层格子类型：${cell.type}` });
        }
        const key = `${cell.x},${cell.y}`;
        if (seen.has(key)) errors.push({ table, rowId, field: at, message: `格子坐标重复：${key}` });
        seen.add(key);
        cellsByKey.set(key, cell);
        if (cell.type === 'entry') entry += 1;
        if (cell.type === 'gate') gate += 1;
    }
    if (entry !== 1) errors.push({ table, rowId, field: 'grid.cells', message: '塔层必须且只能有一个入口' });
    if (gate !== 1) errors.push({ table, rowId, field: 'grid.cells', message: '塔层必须且只能有一个登塔门' });
    // 锁砖必须指向真实战斗格，且不能形成环；否则玩家会看到永远打不开的死局。
    for (const cell of cells) {
        if (!cell.lockedBy) continue;
        const source = cellsByKey.get(`${cell.lockedBy.x},${cell.lockedBy.y}`);
        if (!source || (source.type !== 'battle' && source.type !== 'elite' && source.type !== 'boss')) {
            errors.push({ table, rowId, field: 'grid.cells.lockedBy', message: '锁砖必须指向真实战斗格' });
            continue;
        }
        let cursor: GridCell | undefined = source;
        const visited = new Set<string>();
        while (cursor?.lockedBy) {
            const key = `${cursor.x},${cursor.y}`;
            if (visited.has(key)) {
                errors.push({ table, rowId, field: 'grid.cells.lockedBy', message: '锁砖不能形成循环依赖' });
                break;
            }
            visited.add(key);
            cursor = cellsByKey.get(`${cursor.lockedBy.x},${cursor.lockedBy.y}`);
        }
    }
    // 手工格之间可能隔着按种子生成的扰动格；连通性按发布时会实际生成的 7×9 图判定。
    const entryCell = cells.find((cell) => cell.type === 'entry');
    const gateCell = cells.find((cell) => cell.type === 'gate');
    if (!entryCell || !gateCell) return;
    const runtime = new Map<string, GridCell>();
    for (let y = 0; y < grid.height; y += 1) {
        for (let x = 0; x < grid.width; x += 1) {
            const key = `${x},${y}`;
            runtime.set(key, cellsByKey.get(key) ?? { x, y, type: 'empty', reward: {}, blueprintIds: [], exp: 0 });
        }
    }
    const open = (cell: GridCell | undefined): boolean =>
        !!cell && (!cell.lockedBy || (!!runtime.get(`${cell.lockedBy.x},${cell.lockedBy.y}`)
            && ['battle', 'elite', 'boss'].indexOf(runtime.get(`${cell.lockedBy.x},${cell.lockedBy.y}`)!.type) >= 0));
    const reachable = (from: GridCell, to: GridCell): boolean => {
        if (!open(to)) return false;
        const queue = [from];
        const visited = new Set([`${from.x},${from.y}`]);
        while (queue.length > 0) {
            const cell = queue.shift()!;
            if (cell.x === to.x && cell.y === to.y) return true;
            for (const [dx, dy] of [[0, -1], [1, 0], [0, 1], [-1, 0]]) {
                const key = `${cell.x + dx},${cell.y + dy}`;
                if (visited.has(key)) continue;
                const next = runtime.get(key);
                if (!open(next)) continue;
                visited.add(key);
                queue.push(next!);
            }
        }
        return false;
    };
    if (!reachable(entryCell, gateCell)) {
        errors.push({ table, rowId, field: 'grid.cells', message: '入口到登塔门不可达' });
    }
    for (const cell of cells) {
        if (['battle', 'elite', 'boss', 'event', 'chest', 'hidden'].indexOf(cell.type) < 0) continue;
        if (!reachable(entryCell, cell)) {
            errors.push({ table, rowId, field: 'grid.cells', message: '关键目标格不可达' });
        }
    }
}

function validateTower(tables: SgcityTables, errors: ValidationError[], enemyIds: Set<string>, equipmentIds: Set<string>): void {
    const configs = tables.towerConfig || [];
    if (configs.length > 1) {
        errors.push({ table: 'towerConfig', rowId: '-', field: '$', message: '必须且只能有一行' });
    }
    const config = configs[0];
    if (config) {
        intField(errors, 'towerConfig', config.id, 'maxFloor', config.maxFloor, 1);
        intField(errors, 'towerConfig', config.id, 'realms', config.realms, 1);
        intField(errors, 'towerConfig', config.id, 'floorsPerRealm', config.floorsPerRealm, 1);
        intField(errors, 'towerConfig', config.id, 'eliteEvery', config.eliteEvery, 1);
        intField(errors, 'towerConfig', config.id, 'bossEvery', config.bossEvery, 1);
        intField(errors, 'towerConfig', config.id, 'layoutRevision', config.layoutRevision, 1);
        for (const field of ['guardTrials', 'eliteSteps'] as const) {
            const rows = config[field];
            if (rows === undefined) continue;
            const problem = (message: string) => errors.push({ table: 'towerConfig', rowId: config.id, field, message });
            if (!Array.isArray(rows)) {
                problem('必须为分层配置数组');
                continue;
            }
            const kind = field === 'guardTrials' ? 'boss' : 'elite';
            let last = 0;
            for (const row of rows) {
                if (!row || typeof row !== 'object' || !Number.isInteger(row.floor) || row.floor <= last
                    || !(tables.towerFloor ?? []).some(f => f.floor === row.floor && f.kind === kind)) {
                    problem('楼层必须递增且与守关类型一致');
                    continue;
                }
                last = row.floor;
                for (const key of ['hpPercent', 'atkPercent'] as const) {
                    if (!Number.isInteger(row[key]) || row[key] < 1 || row[key] > 1000) {
                        problem(`第 ${last} 层 ${key} 应为 1 至 1000 的整数`);
                    }
                }
                if (kind === 'boss') {
                    const trial = row as NonNullable<typeof config.guardTrials>[number];
                    const ids = trial.enemyIds;
                    const guards = trial.sentries;
                    if (guards !== undefined && (!Array.isArray(guards) || guards.length !== 3
                        || new Set(guards).size !== 3 || guards.some(id => !enemyIds.has(id)))) {
                        problem(`第 ${last} 层前哨须指定三个不同的有效敌人`);
                    }
                    if (!Array.isArray(ids) || !ids.length || ids.length > 3 || new Set(ids).size !== ids.length
                        || ids.some(id => !enemyIds.has(id))) problem(`第 ${last} 层须指定一至三名不同的有效守军`);
                    if (typeof trial.hint !== 'string' || !trial.hint.trim() || trial.hint.length > 32) {
                        problem(`第 ${last} 层守关提示须为 1 至 32 字`);
                    }
                    if (trial.goals !== undefined) {
                        const goals = trial.goals;
                        if (!Array.isArray(goals) || goals.length === 0 || goals.length > 3
                            || goals.some(g => !g || typeof g.id !== 'string' || !g.id.trim() || g.id.length > 24
                                || typeof g.name !== 'string' || !g.name.trim() || g.name.length > 12)
                            || new Set(goals.map(g => g.id)).size !== goals.length) {
                            problem(`第 ${last} 层自选目标须为 1 至 3 条不重复的 id/名称`);
                        }
                    }
                }
            }
        }
    }
    const seen = new Set<number>();
    for (const floor of tables.towerFloor || []) {
        const rowId = String(floor.floor);
        intField(errors, 'towerFloor', rowId, 'floor', floor.floor, 1);
        if (config && floor.floor > config.maxFloor) {
            errors.push({ table: 'towerFloor', rowId, field: 'floor', message: '层号超过试炼塔上限' });
        }
        if (seen.has(floor.floor)) errors.push({ table: 'towerFloor', rowId, field: 'floor', message: '层号重复' });
        seen.add(floor.floor);
        if (['normal', 'elite', 'boss'].indexOf(floor.kind) < 0) {
            errors.push({ table: 'towerFloor', rowId, field: 'kind', message: `非法层类型：${floor.kind}` });
        }
        intField(errors, 'towerFloor', rowId, 'seed', floor.seed, 0);
        for (const id of floor.firstClearBlueprintIds || []) {
            if (!equipmentIds.has(id)) errors.push({ table: 'towerFloor', rowId, field: 'firstClearBlueprintIds', message: `悬空引用：${id}` });
        }
        for (const id of floor.chestBlueprintIds || []) {
            if (!equipmentIds.has(id)) errors.push({ table: 'towerFloor', rowId, field: 'chestBlueprintIds', message: `悬空引用：${id}` });
        }
        const grid = floor.grid;
        for (const cell of grid && Array.isArray(grid.cells) ? grid.cells : []) {
            for (const id of cell.enemyIds || []) {
                if (!enemyIds.has(id)) errors.push({ table: 'towerFloor', rowId, field: 'grid.cells.enemyIds', message: `悬空引用：${id}` });
            }
        }
        validateTowerGrid('towerFloor', rowId, floor, errors);
    }
}

export function loadSgcityConfig(tables: SgcityTables): LoadedSgcityConfig {
    const errors = validateSgcityConfig(tables);
    if (errors.length > 0) {
        const detail = errors.map((e) => `[${e.table}:${e.rowId}.${e.field}] ${e.message}`).join('\n');
        // 对外产品名统一为《模拟城池大冒险》（基线 §3.5.11）；内部项目名不外露。
        throw new Error(`《模拟城池大冒险》配置校验失败：\n${detail}`);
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
        professions: tables.profession || [],
        balance: tables.balance[0],
        towerConfig: (tables.towerConfig || [{
            id: 'tower', maxFloor: 1500, realms: 15, floorsPerRealm: 100,
            eliteEvery: 10, bossEvery: 50, layoutRevision: 1,
        }])[0],
        towerFloors: tables.towerFloor || [],
    };
}
