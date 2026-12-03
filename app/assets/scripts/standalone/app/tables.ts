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

/** 术语表：只读显示映射；缺失或校验失败不阻塞游戏，UI 使用内置兜底中文名。 */
export async function loadTermTable(): Promise<TermTable | null> {
    try {
        const raw = await loadTable('term');
        const result = validateTermTable(raw);
        return result.ok ? result.table ?? null : null;
    } catch {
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
        // 塔层全量数据 4.8MB，放 config 分包；其余表留在 resources 供启动读取。
        const value = name === 'towerFloor'
            ? await loadTableFromConfigBundle(name)
            : await loadTable(name);
        return [name, value] as const;
    }));
    const tables = Object.fromEntries(entries) as unknown as SgcityTables;
    return loadSgcityConfig(tables);
}
