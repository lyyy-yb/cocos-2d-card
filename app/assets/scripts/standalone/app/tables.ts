import { JsonAsset, resources } from 'cc';
import { loadSgcityConfig } from '../data';
import type { SgcityTables } from '../data';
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

/**
 * 从资源包读 sgcity 配置并校验。
 * 单机版没有服务端兜底：任何一张表缺失或不合法都在这里失败，坏配置不能进游戏。
 * 放在编排层而不是 platform/：platform/ 只许依赖 contract，而这里要用 data/ 的校验器。
 */
export async function loadSgcityConfigFromBundle(): Promise<DomainConfig> {
    const entries = await Promise.all(TABLE_NAMES.map(async (name) => [name, await loadTable(name)] as const));
    const tables = Object.fromEntries(entries) as unknown as SgcityTables;
    return loadSgcityConfig(tables);
}
