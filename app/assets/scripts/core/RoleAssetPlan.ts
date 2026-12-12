/**
 * 武将素材槽位解析（纯逻辑，可被 Node 直接加载）。
 *
 * <p>为什么要有这一层：AssetRepo 是表现层实现（要 import cc，不能在 Node 里跑），
 * 而「某个武将在某个入口到底显示哪张图 / 显示不显示」是配置与素材的事实，
 * 需要能离线清点成清单。把「入口 → 候选路径」的决策抽到这里，
 * 运行时（AssetRepo）与清点脚本（check-role-assets）共用同一套规则，不会各写一份。
 *
 * <p>路径约定见 AssetPaths：清单优先，缺清单时按 `role/{key}/{slot}` 构造，
 * 任何槽位都保证给出 `_fallback` 兜底；兜底也没有就返回空——调用方保留占位，不白屏。
 */
import { roleAsset, toBundleLoadPath } from './AssetPaths';
import type { AssetManifest } from './AssetPaths';

/**
 * 酒馆只显示「验过图」的肖像：这几个 artId 的头像已核对过本人形象，
 * 其余候选一律退回名字首字占位——宁可显示可辨身份的占位，也不显示错的图。
 */
export const RECRUIT_PORTRAIT_ART_IDS: readonly string[] = ['10001', '10008', '10009', '10010', '10012'];

/** 一个入口的取材计划：按顺序试这些路径，都不行再看兜底。 */
export interface RoleSlotPlan {
    /** 依次尝试的 bundle 内加载路径（不含 `_fallback`）。 */
    candidates: string[];
    /** 兜底路径；null 表示这一档没有兜底（返回空，调用方保留占位）。 */
    fallback: string | null;
}

/** 头像（编队列表、酒馆候选卡、战斗头像条）。 */
export function roleIconPlan(m: AssetManifest | null, artId: string | number, assetKey?: string): RoleSlotPlan {
    const a = roleAsset(m, artId, 'icon', assetKey);
    return { candidates: [a.path], fallback: a.fallbackPath };
}

/** 战斗立绘（没有骨架时垫底）。 */
export function roleBattlePlan(m: AssetManifest | null, artId: string | number, assetKey?: string): RoleSlotPlan {
    const a = roleAsset(m, artId, 'battle', assetKey);
    return { candidates: [a.path], fallback: a.fallbackPath };
}

/**
 * 战斗全身立绘：站在场景里的那一档（首关四个敌人已出图）。
 *
 * <p>没有兜底：取不到就是「这个单位没有立绘」，调用方继续走骨架或旧图。
 * 不能拿通用剪影顶——那正是「所有人长得都一样」的老毛病。
 */
export function roleStandPlan(m: AssetManifest | null, artId: string | number, assetKey?: string): RoleSlotPlan {
    const a = roleAsset(m, artId, 'stand', assetKey);
    return { candidates: [a.path], fallback: null };
}

/**
 * 按槽位偏好取材：先按清单里的武将 id 找，再退回 artId 找。
 * 两者都取不到才落通用剪影，避免详情页只看到一个灰色占位。
 */
function preferencePlan(
    m: AssetManifest | null,
    artId: string | number,
    slots: readonly ('card' | 'icon')[],
    assetKey?: string,
): RoleSlotPlan {
    const candidates: string[] = [];
    for (const slot of slots) {
        const paths = [roleAsset(m, artId, slot, assetKey).path, roleAsset(m, artId, slot).path];
        for (const path of new Set(paths)) {
            if (path.startsWith('_fallback/')) continue;
            if (!candidates.includes(path)) candidates.push(path);
        }
    }
    return { candidates, fallback: `_fallback/${slots[0]}` };
}

/** 武将卡面（详情页大图）：优先卡面，其次头像。 */
export function roleCardPlan(m: AssetManifest | null, artId: string | number, assetKey?: string): RoleSlotPlan {
    return preferencePlan(m, artId, ['card', 'icon'], assetKey);
}

/** 战斗头像条：优先小头像，缺图时可裁卡面。 */
export function rolePortraitPlan(m: AssetManifest | null, artId: string | number, assetKey?: string): RoleSlotPlan {
    return preferencePlan(m, artId, ['icon', 'card'], assetKey);
}

/**
 * 酒馆肖像：先找本人的 portrait 资源，找不到再看 artId 是否在已验图名单里。
 * 名单外的候选没有兜底——取不到就是取不到，调用方保留名字首字占位。
 */
export function roleRecruitPortraitPlan(artId: string | number, heroId: string): RoleSlotPlan {
    const candidates = [`${heroId}/portrait`];
    if (RECRUIT_PORTRAIT_ART_IDS.includes(String(artId))) candidates.push(`${artId}/icon`);
    return { candidates, fallback: null };
}

/** 武将详情肖像：先本人 detail，再退酒馆那一档。 */
export function roleDetailPortraitPlan(artId: string | number, heroId: string): RoleSlotPlan {
    return {
        candidates: [`${artId}/detail`, ...roleRecruitPortraitPlan(artId, heroId).candidates],
        fallback: null,
    };
}

/**
 * 武将立绘：厚涂国风的全身像（详情页大图、编队卡头肩、酒馆候选都取这一档）。
 *
 * <p>没有兜底：取不到就返回 null，调用方保留占位。通用剪影不能顶——
 * 那是「所有武将长得一模一样」的老毛病，宁可少一张图也不能给错人。
 *
 * <p>取图顺序：先按 artId 查清单（立绘装在 role/&lt;artId&gt;/ 下），
 * 再按武将 id 查；清单里都没有就按约定路径试 artId 那一档。
 */
export function roleFigurePlan(m: AssetManifest | null, artId: string | number, assetKey?: string): RoleSlotPlan {
    const roleId = String(artId);
    const candidates: string[] = [];
    const push = (entry: { figure?: string } | undefined): void => {
        if (!entry?.figure) return;
        const path = toBundleLoadPath(entry.figure, 'role');
        if (!candidates.includes(path)) candidates.push(path);
    };
    push(m?.roles?.[roleId]);
    if (assetKey) push(m?.roles?.[assetKey]);
    if (candidates.length === 0) {
        candidates.push(`${roleId}/figure`);
        if (assetKey && assetKey !== roleId) candidates.push(`${assetKey}/figure`);
    }
    return { candidates, fallback: null };
}
