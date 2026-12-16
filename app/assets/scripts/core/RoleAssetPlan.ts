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
import { roleAsset } from './AssetPaths';
import type { AssetManifest } from './AssetPaths';

/**
 * 这些 artId 有单独的高清详情图和配套头像。
 * 其余候选按武将 ID 加载本人方图，缺图才保留名字首字。
 */
export const RECRUIT_PORTRAIT_ART_IDS: readonly string[] = [
    '10001', '10002', '10003', '10004', '10005', '10006', '10007',
    '10008', '10009', '10010', '10011', '10012', '10014', '10015',
    '10016', '10019', '10020', '10021', '10022', '10024', '10025',
    '10026', '10027', '10028', '80016',
];

// 画卷顺序独立于招募和发现状态。小图仍走头像，只有查看大图时才加载竖版。
const LOCAL_DETAIL_IDS: readonly string[] = [
    '107', '10017', '80016', '10003', '10019', '10001', '10008',
    '10009', '10010', '10012', '104', '10002', '10022', '10004',
    '10011', '10006', '10015', '10014', '10005', '10016', '10027',
    '10020', '10021', '10024', '10025', '10026', '10028', '10007',
    // 附录 A 图 01（封神档第一批八人）：黄月英、孙坚、步练师、于吉、
    // 文鸯、邓艾、钟会、王元姬。进画卷即用本地 H3 出的大图。
    '10013', '10018', '10023', '10029', '10030', '10032', '10033', '10034',
];

export const GALLERY_ART_IDS: readonly string[] = [
    ...LOCAL_DETAIL_IDS,
    // 附录 A 图 02 + 图 03 + 图 04 前四（20 人）：陈到、魏延、庞统、姜维、法正、曹仁、许褚、庞德、
    // 张郃、夏侯渊、贾诩、黄盖、周泰、太史慈、鲁肃、吕蒙、凌统、高顺、董卓、颜良。
    // 高清立绘在服务器上（清单见 core/RemotePortraits.ts），离线时落回包内 192×192 基础画像。
    '10035', '10036', '10037', '10038', '10039', '10040',
    '80001', '80002', '80003', '80004', '80005', '80006',
    '80007', '80008', '80009', '80010', '80011', '80012',
    '80013', '80014',
    // 已审肖像四人让位给新高清脸：祝融、曹节、曹宪、羊徽瑜。
    // 旧的已审小脸作离线兜底，新高清脸是主脸。
    '80018', '70', '71', '177',
    // 附录 A 图 07（8 人）：于禁、徐晃、曹休、曹真、荀彧、荀攸、程昱、郝昭。
    // 前四人是曹魏武将（戴盔战甲），后三人是文官谋士（进贤冠）。
    '41', '44', '50', '51', '56', '57', '59', '65',
    // 附录 A 图 08（8 人）：程普、朱然、丁奉、潘璋、徐盛、蒋钦、张昭、华雄。
    // 前六人与华雄是东吴武将（戴盔战甲），张昭是文臣（进贤冠）。
    '75', '76', '78', '82', '83', '87', '95', '116',
    // 附录 A 图 09（8 人）：张任、麴义、陈宫、李儒、田丰、沮授、张机、王基。
    // 张任/麴义/王基是武将（戴盔），陈宫/李儒/田丰/沮授是谋士（进贤冠），张机是方士（道冠）。
    '121', '123', '128', '129', '130', '131', '142', '157',
    // 图 04–06 中已上线但从未进入画卷的 17 人，追加以保持原有翻页顺序。
    '80015', '80017', '90001', '90002', '90003', '90004', '154', '164', '175',
    '10091', '11', '10092', '21', '22', '24', '27', '29',
];

function detailPath(artId: string | number, heroId: string): string {
    return (RECRUIT_PORTRAIT_ART_IDS.includes(String(artId)) ? artId : heroId) + '/detail';
}

/** 一个入口的取材计划：按顺序试这些路径，都不行再看兜底。 */
export interface RoleSlotPlan {
    /** 依次尝试的 bundle 内加载路径（不含 `_fallback`）。 */
    candidates: string[];
    /** 兜底路径；null 表示这一档没有兜底（返回空，调用方保留占位）。 */
    fallback: string | null;
}

// 既有高清详情组有配套头像，其余武将共享本人方形肖像，避免列表和详情出现两张脸。
function facePaths(artId: string | number, assetKey?: string): string[] {
    return assetKey && !RECRUIT_PORTRAIT_ART_IDS.includes(String(artId)) ? [`${assetKey}/portrait`] : [];
}

/** 头像（编队列表、酒馆候选卡、战斗头像条）。 */
export function roleIconPlan(m: AssetManifest | null, artId: string | number, assetKey?: string): RoleSlotPlan {
    const a = roleAsset(m, artId, 'icon', assetKey);
    return { candidates: [...facePaths(artId, assetKey), a.path], fallback: a.fallbackPath };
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
    const candidates = facePaths(artId, assetKey);
    for (const slot of slots) {
        const paths = [roleAsset(m, artId, slot, assetKey).path, roleAsset(m, artId, slot).path];
        for (const path of new Set(paths)) {
            if (path.startsWith('_fallback/')) continue;
            if (!candidates.includes(path)) candidates.push(path);
        }
    }
    return { candidates, fallback: `_fallback/${slots[0]}` };
}

/** 武将卡面优先竖版画卷，再退回原卡面或头像。 */
export function roleCardPlan(m: AssetManifest | null, artId: string | number, assetKey?: string): RoleSlotPlan {
    const plan = preferencePlan(m, artId, ['card', 'icon'], assetKey);
    if (assetKey && LOCAL_DETAIL_IDS.includes(String(artId))) plan.candidates.unshift(detailPath(artId, assetKey));
    return plan;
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
        candidates: LOCAL_DETAIL_IDS.includes(String(artId))
            ? [detailPath(artId, heroId), ...roleRecruitPortraitPlan(artId, heroId).candidates]
            : roleRecruitPortraitPlan(artId, heroId).candidates,
        fallback: null,
    };
}
