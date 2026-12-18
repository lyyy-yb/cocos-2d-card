import { unpackTowerTable } from '../data/towerBundle';
import { JsonAsset, assetManager, resources } from 'cc';
import { loadSgcityConfig, validateTermTable } from '../data';
import type { SgcityTables, TermTable } from '../data';
import type { DomainConfig } from '../domain/config';

/** 全部配置表。少任何一张，玩家玩到的就不是校验过的那份数据。 */
const TABLE_NAMES = ['class', 'hero', 'building', 'resource', 'map', 'event', 'equipment', 'enemy',
    'progression', 'balance', 'skill', 'profession', 'towerConfig', 'towerFloor'] as const;

function loadTable(name: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
        resources.load(`config/sgcity/${name}`, JsonAsset, (err, asset) => {
            if (err || !asset) {
                reject(err ?? new Error(`配置表 ${name} 不存在，先执行 node tools/sync-config.cjs`));
                return;
            }
            resolve(asset.json);
        });
    });
}

/** config 分包里的表优先；主包 resources 只保留启动必需的小表。 */
function loadTableFromConfigBundle(name: string): Promise<unknown> {
    return new Promise((resolve, reject) => {
        assetManager.loadBundle('config', (bundleErr, bundle) => {
            if (bundleErr || !bundle) {
                reject(bundleErr ?? new Error('config 分包不存在'));
                return;
            }
            bundle.load(`sgcity/${name}`, JsonAsset, (err, asset) => {
                if (err || !asset) {
                    reject(err ?? new Error(`config 分包缺少 ${name}`));
                    return;
                }
                resolve(asset.json);
            });
        });
    });
}

/**
 * 术语表实际用到的枚举集合：从已校验的配置推出，避免"配置里有、术语表里没有"的漏项
 * （例如 quality 6 彩色、晋 阵营）。漏项会被 validateTermTable 当场报出来。
 */
function termKnownIds(config: DomainConfig): Record<string, Iterable<string | number>> {
    const qualities = new Set<number>();
    const slots = new Set<string>();
    for (const row of config.equipment) {
        qualities.add(row.quality);
        slots.add(row.slot);
    }
    const camps = new Set<string>();
    const aptitudes = new Set<number>();
    for (const hero of config.heroes) {
        if (hero.camp) camps.add(hero.camp);
        if (hero.aptitudeTier !== undefined) aptitudes.add(hero.aptitudeTier);
    }
    return {
        quality: qualities,
        slot: slots,
        camp: camps,
        aptitude: aptitudes,
        status: ['healthy', 'injured', 'owned', 'duplicate', 'locked', 'equipped'],
    };
}

/** 术语表：只读显示映射；缺失或校验失败不阻塞游戏，UI 使用内置兜底中文名。 */
export async function loadTermTable(config?: DomainConfig): Promise<TermTable | null> {
    try {
        const raw = await loadTable('term');
        const result = validateTermTable(raw, config ? termKnownIds(config) : undefined);
        if (!result.ok) {
            // 术语表有漏项时照样用已解析的部分，缺的那项走内置兜底；同时把问题打到日志里。
            console.error('[term] 术语表校验未通过：', JSON.stringify(result.errors));
        }
        return result.table ?? null;
    } catch (e) {
        console.error('[term] 术语表加载失败，UI 走内置兜底中文名：', e);
        return null;
    }
}

/**
 * 从资源包读 sgcity 配置并校验。
 * 单机版没有服务端兜底：任何一张表缺失或不合法都在这里失败，坏配置不能进游戏。
 * 放在编排层而不是 platform/：platform/ 只许依赖 contract，而这里要用 data/ 的校验器。
 */
export async function loadSgcityConfigFromBundle(): Promise<DomainConfig> {
    const entries = await Promise.all(TABLE_NAMES.map(async (name) => {
        // 复用塔层所在的本地分包，避免微信启动包重复承载大表。
        const value = name === 'towerFloor' || name === 'equipment' || name === 'skill' || name === 'hero'
            ? await loadTableFromConfigBundle(name)
            : await loadTable(name);
        return [name, name === 'towerFloor' ? unpackTowerTable(value) : value] as const;
    }));
    const tables = Object.fromEntries(entries) as unknown as SgcityTables;
    return loadSgcityConfig(tables);
}
