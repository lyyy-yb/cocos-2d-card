import { heroJobs, type JobId } from '../contract/heroJobs';
import type { DomainConfig, DomainEquipment, DomainHero } from './config';
import type { GameState, ItemState } from './types';

export function gearRole(hero: DomainHero) {
    const job = heroJobs[hero.jobId];
    return { ...job, name: hero.weaponForm || job.name, weapon: hero.jobId };
}

export function gearHint(row: DomainEquipment, item?: ItemState): string {
    if (row.ownerHeroId) return '本人专属';
    if (row.armorKind) return (item?.tailoredArmor ?? row.armorKind) === 'iron' ? '铁甲' : '布衣';
    if (item?.unboundFan && row.weaponKind === 'fan') return '首次穿戴选羽扇或符扇';
    const job = row.weaponKind && heroJobs[row.weaponKind];
    return job ? job.job + '用' + job.name : '';
}

/** 图鉴与招募按配置展示目标，未达成的题名与未制作的专武也可检索。 */
export function heroWeaponName(config: DomainConfig, hero: DomainHero): string {
    return hero.weaponTitle ?? config.equipment.find(e => e.ownerHeroId === hero.id && e.slot === 'weapon')?.name ?? '';
}

/** 个人兵器沿用同档蓝图的费用和属性，详情同时显示真实蓝图名。 */
export function weaponDisplay(hero: DomainHero, row: DomainEquipment, weaponLevel = 0): string {
    if (row.ownerHeroId || row.slot !== 'weapon' || row.weaponKind !== hero.jobId) return row.name;
    if (hero.weaponTitle && weaponLevel > 0) return hero.weaponTitle;
    if (hero.weaponForm === heroJobs[hero.jobId].name || row.name.includes(hero.weaponForm)) return row.name;
    const prefix = heroJobs[hero.jobId].armor === 'cloth' ? '精制' : '镔铁';
    return (['', '', prefix, '赤羽'][row.quality] ?? '') + hero.weaponForm;
}

export function equipProblem(config: DomainConfig, heroId: string, row: DomainEquipment, item?: ItemState): string {
    if (row.ownerHeroId && row.ownerHeroId !== heroId) {
        const name = config.heroes.find(h => h.id === row.ownerHeroId)?.name ?? '指定武将';
        return '「' + row.name + '」是' + name + '的专属装备，只能装备给' + name;
    }
    if (row.slot === 'mount' || row.slot === 'trinket') return '';
    const hero = config.heroes.find(h => h.id === heroId);
    if (!hero) return '武将不存在';
    const role = gearRole(hero);
    if (row.slot === 'weapon') {
        if (role.weapon === row.weaponKind) return '';
        if (item?.unboundFan && !row.ownerHeroId && row.weaponKind === 'fan' && role.weapon === 'feather') return '';
        return '「' + row.name + '」仅限' + (gearHint(row) || '指定职业') + '，' + hero.name + '用' + role.name;
    }
    if (role.armor === (item?.tailoredArmor ?? row.armorKind)) return '';
    return '「' + row.name + '」属于' + gearHint(row, item) + '，当前职业穿' + (role.armor === 'iron' ? '铁甲' : '布衣');
}

function sameTier(config: DomainConfig, row: DomainEquipment, kind: JobId) {
    return config.equipment.find(e => e.slot === 'weapon' && !e.unique && !e.ownerHeroId &&
        e.quality === row.quality && e.weaponKind === kind);
}

/** 只在实际提交穿戴时消耗选型资格，试穿和战斗预演不得改变存档。 */
export function bindOldFan(state: GameState, config: DomainConfig, heroUid: string, itemUid: string): void {
    const item = state.items[itemUid];
    if (!item?.unboundFan) return;
    const hero = config.heroes.find(h => h.id === state.heroes[heroUid]?.heroId);
    const row = config.equipment.find(e => e.id === item.blueprintId);
    if (!row || row.weaponKind !== 'fan' || !hero || !['fan','feather'].includes(hero.jobId)) return;
    const result = sameTier(config, row, hero.jobId);
    if (result) {
        item.blueprintId = result.id;
        delete item.unboundFan;
    }
}

const legacyWeapons: Record<string, JobId> = {
    guard:'shield', warrior:'spear', ranger:'blade', archer:'bow', strategist:'staff', healer:'fan',
};

/** 仅转换旧版允许且实际穿戴的普通装备。异常旧物走原来的退包逻辑。 */
export function migrateJobGear(state: GameState, config: DomainConfig): void {
    const worn = new Set<string>();
    for (const owner of Object.values(state.heroes)) {
        const hero = config.heroes.find(h => h.id === owner.heroId);
        if (!hero) continue;
        const oldWeapon = legacyWeapons[hero.classId];
        const oldArmor = ['shield','spear','blade'].includes(oldWeapon) ? 'iron' : 'cloth';
        for (const [slot, uid] of Object.entries(owner.equipment)) {
            if (!uid || worn.has(uid)) continue;
            worn.add(uid);
            const item = state.items[uid];
            const row = item && config.equipment.find(e => e.id === item.blueprintId);
            if (!row || row.slot !== slot || row.ownerHeroId || row.unique || !equipProblem(config, hero.id, row, item)) continue;
            if (slot === 'weapon' && row.weaponKind === oldWeapon) {
                const target = sameTier(config, row, hero.jobId);
                if (target) item.blueprintId = target.id;
            } else if (row.armorKind === oldArmor && heroJobs[hero.jobId].armor !== oldArmor) {
                item.tailoredArmor = heroJobs[hero.jobId].armor;
            }
        }
    }
    const fans = new Set(config.equipment.filter(e => e.weaponKind === 'fan' && !e.ownerHeroId && !e.unique).map(e => e.id));
    for (const item of Object.values(state.items)) {
        if (!worn.has(item.uid) && fans.has(item.blueprintId)) item.unboundFan = true;
    }
    state.weaponJobsMigrated = true;
}
