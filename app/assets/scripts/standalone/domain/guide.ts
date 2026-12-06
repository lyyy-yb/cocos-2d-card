/**
 * 新手引导（基线 §6）。
 *
 * <p>§6 的十二条要点收在这里，成为可测的规则；页面只负责把当前步骤画出来。
 * 三条纪律：
 * 1. 引导是**非阻塞**的——横幅贴在页脚，不遮目标按钮、不产生点击穿透；
 * 2. 每一步只在「玩家真的做到了那件事」之后才算完成，不靠「看过说明」冒充学会；
 * 3. 引导状态落档（属于 v4 存档的一部分），换设备/重开档不会又从头教一遍。
 */

/** 引导步骤 id。顺序即建议的引导顺序，不强制。 */
export type GuideStepId =
    | 'tavern'
    | 'formation'
    | 'explore'
    | 'pathPreview'
    | 'battleFocus'
    | 'battleCharge'
    | 'recover'
    | 'workshop'
    | 'setProgress'
    | 'secondSquad'
    | 'tower'
    | 'warehouseFull';

/**
 * 引导的触发上下文。
 *
 * <p>有些步骤只有在特定局面下才该出现（比如「试炼塔已开放」要等主线通关，
 * 「容量与超仓」要等仓库真的满了），不然就成了开局noise。
 */
export interface GuideContext {
    /** 主线第一张图已首通。 */
    mainCleared?: boolean;
    /** 试炼塔已解锁。 */
    towerUnlocked?: boolean;
    /** 仓库有超仓资源。 */
    warehouseOverflow?: boolean;
    /** 有人已经集到 3 件同套防具。 */
    setPieces3?: boolean;
}

/** 一个引导步骤的静态定义。 */
export interface GuideStep {
    id: GuideStepId;
    /** 小标题。 */
    title: string;
    /** 正文：一句话说清「现在做什么、为什么」。 */
    text: string;
    /** 在哪个路由的页面上出现。 */
    route: string;
    /** 只有上下文里对应条件为真时才提示；缺省表示任何时候都提示。 */
    needs?: keyof GuideContext;
}

/** 引导步骤表（§6 十二条，按页面归位）。 */
export const GUIDE_STEPS: Record<GuideStepId, GuideStep> = {
    tavern: {
        id: 'tavern',
        title: '先看再招',
        text: '点候选卡看「详情」：资质、职业与核心技能。看完再点「招募」才会扣费；已拥有的重复候选只转化精髓。',
        route: 'tavern',
    },
    formation: {
        id: 'formation',
        title: '指定位置换人',
        text: '先点一个位置，再点「换人」选武将——只改你点的那个位置，不会替掉别人。同一套方案可以存三套随时切换。',
        route: 'formation',
    },
    explore: {
        id: 'explore',
        title: '点金色边框的格子',
        text: '金色边框的格子是可翻开的。点一下走一格；走完第一格，相邻格子才会解锁。',
        route: 'expedition',
    },
    pathPreview: {
        id: 'pathPreview',
        title: '远格先看路径',
        text: '点远处的格子会先显示路径预览，确认后才走——不用长按摸索，途中遇战斗或事件会停。',
        route: 'expedition',
    },
    battleFocus: {
        id: 'battleFocus',
        title: '集火与关键技',
        text: '点敌人头像可以集火；技能要先选技能再选目标。手动技只放一次，打完自动切回。',
        route: 'battle',
    },
    battleCharge: {
        id: 'battleCharge',
        title: 'Boss 蓄力可打断',
        text: 'Boss 开始蓄力时会自动暂停。看蓄力条上的「可打断」技能，点它再点 Boss 就能打断。',
        route: 'battle',
    },
    recover: {
        id: 'recover',
        title: '回城先治伤',
        text: '重伤会一直扣战力。到恢复页用草药治疗；没有草药时可以用应急救助。',
        route: 'recover',
    },
    workshop: {
        id: 'workshop',
        title: '打造与套装',
        text: '选蓝图 → 看词条与套装 → 打造 → 给武将穿上。同套防具集到 2 件开二件套，集齐 4 件开四件套。',
        route: 'workshop',
    },
    setProgress: {
        id: 'setProgress',
        title: '套装进度',
        text: '同套防具已集到 3 件：再有一件就凑齐四件套。穿齐前不用管它，穿齐了会自动生效。',
        route: 'workshop',
        needs: 'setPieces3',
    },
    secondSquad: {
        id: 'secondSquad',
        title: '第二套编队',
        text: 'Boss 战前可以切到第二套编队：同一批武将换站位、换战术，不用重头编一遍。',
        route: 'formation',
    },
    tower: {
        id: 'tower',
        title: '试炼塔已开放',
        text: '翻格找出口，塔战不耗粮草、不添持久重伤，只有首通有奖励。',
        // 挂在试炼塔页而不是城池页：城池页自己搭骨架、不走 beginRender，挂不出引导条
        // （这条以前永远不显示，见 app/tests/sg-guide-steps.test.ts 的门禁）。
        route: 'tower',
        needs: 'mainCleared',
    },
    warehouseFull: {
        id: 'warehouseFull',
        title: '容量与超仓',
        text: '仓库满了。保护性超仓不会吞掉关键奖励，但升级仓库才能装得更多——不用急着分解。',
        route: 'warehouse',
        needs: 'warehouseOverflow',
    },
};

/** 落档的引导状态。 */
export interface GuideState {
    /** 已完成的步骤。 */
    done: GuideStepId[];
}

/** 新档的引导状态：一步都没做。 */
export function createGuideState(): GuideState {
    return { done: [] };
}

/** 某一步是否已完成。 */
export function isGuideDone(state: GuideState | undefined, id: GuideStepId): boolean {
    return !!state && Array.isArray(state.done) && state.done.indexOf(id) >= 0;
}

/**
 * 标记某一步完成。返回是否真的改了状态（重复调用不改）。
 */
export function markGuideDone(state: GuideState, id: GuideStepId): boolean {
    if (!Array.isArray(state.done)) {
        state.done = [];
    }
    if (state.done.indexOf(id) >= 0) {
        return false;
    }
    state.done.push(id);
    return true;
}

/** 还没做的步骤（按定义顺序）。 */
export function pendingGuideSteps(state: GuideState | undefined): GuideStepId[] {
    return (Object.keys(GUIDE_STEPS) as GuideStepId[]).filter((id) => !isGuideDone(state, id));
}

/**
 * 某个页面上要显示的引导步骤。
 *
 * <p>同一页面可能挂着多步（例如编队页既有「指定位置换人」也有「第二套编队」），
 * 按定义顺序取第一步。
 */
export function guideStepForRoute(
    state: GuideState | undefined,
    route: string,
    context: GuideContext = {},
): GuideStep | null {
    for (const id of Object.keys(GUIDE_STEPS) as GuideStepId[]) {
        const step = GUIDE_STEPS[id];
        if (step.route !== route) {
            continue;
        }
        if (step.needs && !context[step.needs]) {
            continue;
        }
        if (!isGuideDone(state, id)) {
            return step;
        }
    }
    return null;
}

/**
 * 校验引导状态形状（存档校验用）。
 */
export function isGuideState(value: unknown): value is GuideState {
    if (!value || typeof value !== 'object' || Array.isArray(value)) {
        return false;
    }
    const done = (value as Record<string, unknown>).done;
    if (!Array.isArray(done)) {
        return false;
    }
    const known = Object.keys(GUIDE_STEPS);
    return done.every((id) => typeof id === 'string' && known.indexOf(id) >= 0);
}
