/**
 * P1-3 统一剧情判定：60 篇个人剧情的集中登记表。
 *
 * 为什么集中：关羽、赵云两篇已接实战，判定原先散在 session.ts 的事件选择、
 * 守关结算、目标文案、装备来源四处；其余 58 篇仍靠手动确认领取。这里把条件、
 * 事件进度、目标文案、胜利凭证与两件专属装备登记在一处，实战两篇改为查表，
 * 过渡篇保留手动确认入口（用户定临时领取方式前不回收）。列传阅读是演义文案，
 * 与本表完全独立，既不登记也不读写 signatureUnlocks。
 */
import type { GameState } from './types';

/** 剧情状态：live=已接实战判定；transition=过渡（手动确认领取，待接入实战）。 */
export type StoryStatus = 'live' | 'transition';

/** 一篇剧情在登记表里的全部判定依据。 */
export interface StoryRegistration {
    /** 剧情 id，也是完成后的胜利凭证：写入 GameState.signatureUnlocks。 */
    readonly id: string;
    /** 武将 id（配置表主键）。 */
    readonly heroId: string;
    /** 武将中文名，仅用于文案，不参与结算。 */
    readonly heroName: string;
    /** 剧情名。 */
    readonly name: string;
    /** 入口地图 id；过渡篇未接入，null。 */
    readonly mapId: string | null;
    /** 入口事件 id；过渡篇未接入，null。 */
    readonly entryEventId: string | null;
    /** 触发选择（事件选项 id）；过渡篇未接入，null。 */
    readonly triggerChoice: string | null;
    /** 胜负与胜利凭证说明。 */
    readonly victory: string;
    /** 事件进度（flag / 阶段）；过渡篇标为过渡。 */
    readonly eventProgress: string;
    /** 玩家可见的目标文案：手动确认被拒时提示，也是未完成时常驻提示的底稿。 */
    readonly goalText: string;
    /** 已取得进度、尚未通关时的下一步提示。 */
    readonly progressHint: string;
    /** 两件专属装备的蓝图 id，顺序为 [坐骑, 武器]。 */
    readonly equipmentIds: readonly [string, string];
    /** 是否已接实战。 */
    readonly status: StoryStatus;
    // ── 以下仅 live 篇填写，供统一判定使用（缺省即“不要求”） ──
    /** 必须处于网格远征。 */
    readonly requireGridMode?: boolean;
    /** 胜利必须打的是 boss 格。 */
    readonly requireBossCell?: boolean;
    /** 主目标尚未达成。 */
    readonly requireObjectiveNotDone?: boolean;
    /** 出征队伍必须包含此武将。 */
    readonly requireFormationHeroId?: string;
    /** 该武将必须未重伤。 */
    readonly requireHealthyHero?: boolean;
    /** 守关前必须已挂上的事件进度 flag。 */
    readonly requireProgressFlag?: string;
}

export const RESCUE_STORY = 'story:长坂救主';
export const RESCUE_FLAG = 'changban-rescue';
export const GUAN_YU_STORY = 'story:千里走单骑';
export const ZHOUYU_STORY = 'story:火烧赤壁';
export const DIAOCHAN_STORY = 'story:闭月离间';
export const CHIBI_PLAN_FLAG = 'chibi-fire-plan';
export const LIANHUAN_FLAG = 'lianhuan-intel';
export const RESCUE_MAP_ID = 'map-06';
export const GUAN_YU_MAP_ID = 'map-02';
export const ZHOUYU_MAP_ID = 'map-03';
export const DIAOCHAN_MAP_ID = 'map-04';

/** 60 篇剧情的唯一登记处。key 为剧情 id，与 signatureUnlocks 的凭证一致。 */
export const STORY_REGISTRY: Readonly<Record<string, StoryRegistration>> = Object.freeze({
    "story:长坂救主": {
        id: "story:长坂救主",
        heroId: "h10003",
        heroName: "赵云",
        name: "长坂救主",
        mapId: "map-06",
        entryEventId: "event-06-refugees",
        triggerChoice: "aid",
        victory: "荆州迷阵流民格交粮后，于本次出征击败守将；胜利凭证 story:长坂救主 永久写入 signatureUnlocks",
        eventProgress: "expedition.flags 增 changban-rescue；守关胜利读取该进度后解锁",
        goalText: "带赵云在荆州迷阵接济流民，再于本次出征击败守将",
        progressHint: "接济流民已成 · 去荆州迷阵击败守将解锁",
        equipmentIds: ["sig-h10003-mount","sig-h10003-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "h10003",
        requireHealthyHero: true,
        requireProgressFlag: "changban-rescue"
    },
    "story:千里走单骑": {
        id: "story:千里走单骑",
        heroId: "h10001",
        heroName: "关羽",
        name: "千里走单骑",
        mapId: "map-02",
        entryEventId: null,
        triggerChoice: null,
        victory: "带关羽在虎牢古道击败守将华雄；胜利凭证 story:千里走单骑 永久写入 signatureUnlocks",
        eventProgress: "守关胜利即落凭证，无前置 flag",
        goalText: "带关羽出征虎牢古道，击败华雄后完成重演",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10001-mount","sig-h10001-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: false,
        requireFormationHeroId: "h10001",
        requireHealthyHero: false
    },
    "story:三陈平吴": {
        id: "story:三陈平吴",
        heroId: "H147",
        heroName: "杜预",
        name: "三陈平吴",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:三陈平吴（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「三陈平吴」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H147-mount","sig-H147-weapon"],
        status: "transition"
    },
    "story:乱武奇谋": {
        id: "story:乱武奇谋",
        heroId: "H060",
        heroName: "贾诩",
        name: "乱武奇谋",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:乱武奇谋（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「乱武奇谋」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H060-mount","sig-H060-weapon"],
        status: "transition"
    },
    "story:仁德入蜀": {
        id: "story:仁德入蜀",
        heroId: "h10011",
        heroName: "刘备",
        name: "仁德入蜀",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:仁德入蜀（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「仁德入蜀」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10011-mount","sig-h10011-weapon"],
        status: "transition"
    },
    "story:以德服人": {
        id: "story:以德服人",
        heroId: "H146",
        heroName: "羊祜",
        name: "以德服人",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:以德服人（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「以德服人」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H146-mount","sig-H146-weapon"],
        status: "transition"
    },
    "story:偷渡阴平": {
        id: "story:偷渡阴平",
        heroId: "H152",
        heroName: "邓艾",
        name: "偷渡阴平",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:偷渡阴平（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「偷渡阴平」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H152-mount","sig-H152-weapon"],
        status: "transition"
    },
    "story:出师北伐": {
        id: "story:出师北伐",
        heroId: "h10004",
        heroName: "诸葛亮",
        name: "出师北伐",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:出师北伐（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「出师北伐」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10004-mount","sig-h10004-weapon"],
        status: "transition"
    },
    "story:北地枪王": {
        id: "story:北地枪王",
        heroId: "H134",
        heroName: "张绣",
        name: "北地枪王",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:北地枪王（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「北地枪王」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H134-mount","sig-H134-weapon"],
        status: "transition"
    },
    "story:十胜十败": {
        id: "story:十胜十败",
        heroId: "H058",
        heroName: "郭嘉",
        name: "十胜十败",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:十胜十败（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「十胜十败」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H058-mount","sig-H058-weapon"],
        status: "transition"
    },
    "story:单骑退雄兵": {
        id: "story:单骑退雄兵",
        heroId: "H151",
        heroName: "文鸯",
        name: "单骑退雄兵",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:单骑退雄兵（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「单骑退雄兵」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H151-mount","sig-H151-weapon"],
        status: "transition"
    },
    "story:南蛮飞焰": {
        id: "story:南蛮飞焰",
        heroId: "H136",
        heroName: "祝融",
        name: "南蛮飞焰",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:南蛮飞焰（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「南蛮飞焰」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H136-mount","sig-H136-weapon"],
        status: "transition"
    },
    "story:国士烈战": {
        id: "story:国士烈战",
        heroId: "H098",
        heroName: "凌统",
        name: "国士烈战",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:国士烈战（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「国士烈战」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H098-mount","sig-H098-weapon"],
        status: "transition"
    },
    "story:太平清领": {
        id: "story:太平清领",
        heroId: "H144",
        heroName: "于吉",
        name: "太平清领",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:太平清领（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「太平清领」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H144-mount","sig-H144-weapon"],
        status: "transition"
    },
    "story:威震逍遥津": {
        id: "story:威震逍遥津",
        heroId: "h10014",
        heroName: "张辽",
        name: "威震逍遥津",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:威震逍遥津（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「威震逍遥津」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10014-mount","sig-h10014-weapon"],
        status: "transition"
    },
    "story:子午谷奇谋": {
        id: "story:子午谷奇谋",
        heroId: "H009",
        heroName: "魏延",
        name: "子午谷奇谋",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:子午谷奇谋（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「子午谷奇谋」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H009-mount","sig-H009-weapon"],
        status: "transition"
    },
    "story:安国宁家": {
        id: "story:安国宁家",
        heroId: "H106",
        heroName: "步练师",
        name: "安国宁家",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:安国宁家（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「安国宁家」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H106-mount","sig-H106-weapon"],
        status: "transition"
    },
    "story:定军扬威": {
        id: "story:定军扬威",
        heroId: "h10022",
        heroName: "黄忠",
        name: "定军扬威",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:定军扬威（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「定军扬威」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10022-mount","sig-h10022-weapon"],
        status: "transition"
    },
    "story:宛城死战": {
        id: "story:宛城死战",
        heroId: "H039",
        heroName: "典韦",
        name: "宛城死战",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:宛城死战（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「宛城死战」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H039-mount","sig-H039-weapon"],
        status: "transition"
    },
    "story:宣穆镇内": {
        id: "story:宣穆镇内",
        heroId: "H175",
        heroName: "张春华",
        name: "宣穆镇内",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:宣穆镇内（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「宣穆镇内」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H175-mount","sig-H175-weapon"],
        status: "transition"
    },
    "story:巧变破敌": {
        id: "story:巧变破敌",
        heroId: "H046",
        heroName: "张郃",
        name: "巧变破敌",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:巧变破敌（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「巧变破敌」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H046-mount","sig-H046-weapon"],
        status: "transition"
    },
    "story:平定江东": {
        id: "story:平定江东",
        heroId: "H097",
        heroName: "孙策",
        name: "平定江东",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:平定江东（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「平定江东」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H097-mount","sig-H097-weapon"],
        status: "transition"
    },
    "story:延津怒击": {
        id: "story:延津怒击",
        heroId: "H118",
        heroName: "文丑",
        name: "延津怒击",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:延津怒击（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「延津怒击」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H118-mount","sig-H118-weapon"],
        status: "transition"
    },
    "story:抬棺决死": {
        id: "story:抬棺决死",
        heroId: "H045",
        heroName: "庞德",
        name: "抬棺决死",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:抬棺决死（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「抬棺决死」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H045-mount","sig-H045-weapon"],
        status: "transition"
    },
    "story:拔矢啖睛": {
        id: "story:拔矢啖睛",
        heroId: "h10006",
        heroName: "夏侯惇",
        name: "拔矢啖睛",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:拔矢啖睛（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「拔矢啖睛」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10006-mount","sig-h10006-weapon"],
        status: "transition"
    },
    "story:据水断桥": {
        id: "story:据水断桥",
        heroId: "h10002",
        heroName: "张飞",
        name: "据水断桥",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:据水断桥（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「据水断桥」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10002-mount","sig-h10002-weapon"],
        status: "transition"
    },
    "story:文明辅政": {
        id: "story:文明辅政",
        heroId: "H176",
        heroName: "王元姬",
        name: "文明辅政",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:文明辅政（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「文明辅政」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H176-mount","sig-H176-weapon"],
        status: "transition"
    },
    "story:方策精坚": {
        id: "story:方策精坚",
        heroId: "H154",
        heroName: "郭淮",
        name: "方策精坚",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:方策精坚（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「方策精坚」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H154-mount","sig-H154-weapon"],
        status: "transition"
    },
    "story:景王镇军": {
        id: "story:景王镇军",
        heroId: "H145",
        heroName: "司马师",
        name: "景王镇军",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:景王镇军（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「景王镇军」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H145-mount","sig-H145-weapon"],
        status: "transition"
    },
    "story:机关巧城": {
        id: "story:机关巧城",
        heroId: "H033",
        heroName: "黄月英",
        name: "机关巧城",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:机关巧城（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「机关巧城」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H033-mount","sig-H033-weapon"],
        status: "transition"
    },
    "story:榻上对策": {
        id: "story:榻上对策",
        heroId: "H093",
        heroName: "鲁肃",
        name: "榻上对策",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:榻上对策（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「榻上对策」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H093-mount","sig-H093-weapon"],
        status: "transition"
    },
    "story:樊城固守": {
        id: "story:樊城固守",
        heroId: "H037",
        heroName: "曹仁",
        name: "樊城固守",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:樊城固守（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「樊城固守」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H037-mount","sig-H037-weapon"],
        status: "transition"
    },
    "story:汉中奇策": {
        id: "story:汉中奇策",
        heroId: "H032",
        heroName: "法正",
        name: "汉中奇策",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:汉中奇策（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「汉中奇策」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H032-mount","sig-H032-weapon"],
        status: "transition"
    },
    "story:江东猛虎": {
        id: "story:江东猛虎",
        heroId: "H079",
        heroName: "孙坚",
        name: "江东猛虎",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:江东猛虎（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「江东猛虎」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H079-mount","sig-H079-weapon"],
        status: "transition"
    },
    "story:洛神惊鸿": {
        id: "story:洛神惊鸿",
        heroId: "H067",
        heroName: "甄姬",
        name: "洛神惊鸿",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:洛神惊鸿（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「洛神惊鸿」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H067-mount","sig-H067-weapon"],
        status: "transition"
    },
    "story:洛阳暴主": {
        id: "story:洛阳暴主",
        heroId: "H110",
        heroName: "董卓",
        name: "洛阳暴主",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:洛阳暴主（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「洛阳暴主」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H110-mount","sig-H110-weapon"],
        status: "transition"
    },
    "story:潼关神威": {
        id: "story:潼关神威",
        heroId: "H119",
        heroName: "马超",
        name: "潼关神威",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:潼关神威（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「潼关神威」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H119-mount","sig-H119-weapon"],
        status: "transition"
    },
    "story:濡须不屈": {
        id: "story:濡须不屈",
        heroId: "H074",
        heroName: "周泰",
        name: "濡须不屈",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:濡须不屈（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「濡须不屈」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H074-mount","sig-H074-weapon"],
        status: "transition"
    },
    "story:火烧赤壁": {
        id: "story:火烧赤壁",
        heroId: "H091",
        heroName: "周瑜",
        name: "火烧赤壁",
        mapId: "map-03",
        entryEventId: "event-03-intel",
        triggerChoice: "read",
        victory: "赤壁水寨读火攻图立火攻之计，借东风焚火船后于 boss 格亲破据水的同名守将周瑜(e0390)；我方周瑜(H091)与敌方周瑜为镜像敌手，凭证 story:火烧赤壁 永久写入 signatureUnlocks",
        eventProgress: "event-03-intel 选 read 写 chibi-fire-plan；东风台/火船仅作战前准备，守关胜利读该 flag 后解锁",
        goalText: "带周瑜在赤壁水寨读火攻图，再于本次出征击败守将周瑜",
        progressHint: "火攻图已读 · 去赤壁水寨击败守将解锁",
        equipmentIds: ["sig-H091-mount","sig-H091-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "H091",
        requireHealthyHero: true,
        requireProgressFlag: "chibi-fire-plan"
    },
    "story:火烧连营": {
        id: "story:火烧连营",
        heroId: "H092",
        heroName: "陆逊",
        name: "火烧连营",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:火烧连营（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「火烧连营」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H092-mount","sig-H092-weapon"],
        status: "transition"
    },
    "story:玄伯镇军": {
        id: "story:玄伯镇军",
        heroId: "H153",
        heroName: "陈泰",
        name: "玄伯镇军",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:玄伯镇军（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「玄伯镇军」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H153-mount","sig-H153-weapon"],
        status: "transition"
    },
    "story:疾行奔袭": {
        id: "story:疾行奔袭",
        heroId: "H049",
        heroName: "夏侯渊",
        name: "疾行奔袭",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:疾行奔袭（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「疾行奔袭」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H049-mount","sig-H049-weapon"],
        status: "transition"
    },
    "story:白毦卫主": {
        id: "story:白毦卫主",
        heroId: "H003",
        heroName: "陈到",
        name: "白毦卫主",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:白毦卫主（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「白毦卫主」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H003-mount","sig-H003-weapon"],
        status: "transition"
    },
    "story:白衣渡江": {
        id: "story:白衣渡江",
        heroId: "H094",
        heroName: "吕蒙",
        name: "白衣渡江",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:白衣渡江（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「白衣渡江」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H094-mount","sig-H094-weapon"],
        status: "transition"
    },
    "story:白马斩将": {
        id: "story:白马斩将",
        heroId: "H117",
        heroName: "颜良",
        name: "白马斩将",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:白马斩将（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「白马斩将」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H117-mount","sig-H117-weapon"],
        status: "transition"
    },
    "story:百骑劫营": {
        id: "story:百骑劫营",
        heroId: "h10027",
        heroName: "甘宁",
        name: "百骑劫营",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:百骑劫营（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「百骑劫营」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10027-mount","sig-h10027-weapon"],
        status: "transition"
    },
    "story:神亭酣战": {
        id: "story:神亭酣战",
        heroId: "H085",
        heroName: "太史慈",
        name: "神亭酣战",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:神亭酣战（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「神亭酣战」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H085-mount","sig-H085-weapon"],
        status: "transition"
    },
    "story:继志北伐": {
        id: "story:继志北伐",
        heroId: "H026",
        heroName: "姜维",
        name: "继志北伐",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:继志北伐（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「继志北伐」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H026-mount","sig-H026-weapon"],
        status: "transition"
    },
    "story:自立西南": {
        id: "story:自立西南",
        heroId: "H165",
        heroName: "钟会",
        name: "自立西南",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:自立西南（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「自立西南」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H165-mount","sig-H165-weapon"],
        status: "transition"
    },
    "story:苦肉焚舟": {
        id: "story:苦肉焚舟",
        heroId: "H073",
        heroName: "黄盖",
        name: "苦肉焚舟",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:苦肉焚舟（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「苦肉焚舟」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H073-mount","sig-H073-weapon"],
        status: "transition"
    },
    "story:落凤连环": {
        id: "story:落凤连环",
        heroId: "H020",
        heroName: "庞统",
        name: "落凤连环",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:落凤连环（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「落凤连环」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H020-mount","sig-H020-weapon"],
        status: "transition"
    },
    "story:虎牢无双": {
        id: "story:虎牢无双",
        heroId: "H115",
        heroName: "吕布",
        name: "虎牢无双",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:虎牢无双（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「虎牢无双」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H115-mount","sig-H115-weapon"],
        status: "transition"
    },
    "story:虎痴护主": {
        id: "story:虎痴护主",
        heroId: "H040",
        heroName: "许褚",
        name: "虎痴护主",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:虎痴护主（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「虎痴护主」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H040-mount","sig-H040-weapon"],
        status: "transition"
    },
    "story:路人皆知": {
        id: "story:路人皆知",
        heroId: "H164",
        heroName: "司马昭",
        name: "路人皆知",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:路人皆知（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「路人皆知」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H164-mount","sig-H164-weapon"],
        status: "transition"
    },
    "story:闭月离间": {
        id: "story:闭月离间",
        heroId: "H133",
        heroName: "貂蝉",
        name: "闭月离间",
        mapId: "map-04",
        entryEventId: "event-04-intel",
        triggerChoice: "sow",
        victory: "洛阳斥候处散布离间情报，连环计离间董卓军心（Boss 战移除其焚城令蓄力群伤技 skill-e0490-taunt），于 boss 格击败董卓(e0490)；凭证 story:闭月离间 永久写入 signatureUnlocks",
        eventProgress: "event-04-intel 选 sow 写 lianhuan-intel；守关胜利读该 flag 后解锁，且该 flag 只改一处可观察战斗变化",
        goalText: "带貂蝉在洛阳散布离间情报，再于本次出征击败董卓",
        progressHint: "离间情报已布 · 去洛阳击败董卓解锁",
        equipmentIds: ["sig-H133-mount","sig-H133-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "H133",
        requireHealthyHero: true,
        requireProgressFlag: "lianhuan-intel"
    },
    "story:陷阵之志": {
        id: "story:陷阵之志",
        heroId: "H109",
        heroName: "高顺",
        name: "陷阵之志",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:陷阵之志（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「陷阵之志」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H109-mount","sig-H109-weapon"],
        status: "transition"
    },
    "story:青囊济世": {
        id: "story:青囊济世",
        heroId: "H139",
        heroName: "华佗",
        name: "青囊济世",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:青囊济世（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「青囊济世」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H139-mount","sig-H139-weapon"],
        status: "transition"
    },
    "story:魏武挥鞭": {
        id: "story:魏武挥鞭",
        heroId: "h10005",
        heroName: "曹操",
        name: "魏武挥鞭",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:魏武挥鞭（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「魏武挥鞭」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10005-mount","sig-h10005-weapon"],
        status: "transition"
    },
    "story:鹰视狼顾": {
        id: "story:鹰视狼顾",
        heroId: "h10007",
        heroName: "司马懿",
        name: "鹰视狼顾",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:鹰视狼顾（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「鹰视狼顾」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10007-mount","sig-h10007-weapon"],
        status: "transition"
    },
    "story:黄巾天公": {
        id: "story:黄巾天公",
        heroId: "H127",
        heroName: "张角",
        name: "黄巾天公",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡：由 unlockSignature 手动确认写入胜利凭证 story:黄巾天公（临时领取方式待用户决定）",
        eventProgress: "过渡：暂无实战进度",
        goalText: "过渡：手动确认「黄巾天公」后解锁专属蓝图",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H127-mount","sig-H127-weapon"],
        status: "transition"
    },
});

/** 按剧情 id 查登记项；未知 id 返回 undefined。 */
export function getStory(storyId: string | undefined | null): StoryRegistration | undefined {
    return storyId ? STORY_REGISTRY[storyId] : undefined;
}

/** 是否已接实战。 */
export function isLiveStory(storyId: string): boolean {
    return getStory(storyId)?.status === 'live';
}

/** 已登记的全部剧情 id（稳定顺序）。 */
export function storyIds(): string[] {
    return Object.keys(STORY_REGISTRY);
}

/** 已接实战的剧情登记项。 */
export function liveStories(): StoryRegistration[] {
    return Object.values(STORY_REGISTRY).filter((s) => s.status === 'live');
}

/** 剧情 id → 地图 id，仅列已实装篇；兼容旧的 STORY_SOURCE_MAP 用法。 */
export const STORY_SOURCE_MAP: Readonly<Record<string, string>> = Object.freeze(
    Object.fromEntries(liveStories().filter((s) => !!s.mapId).map((s) => [s.id, s.mapId as string]))
);

/** 该剧情的主装备（坐骑）蓝图 id，用于救援后自动追踪。 */
export function primaryEquipmentOf(storyId: string): string | undefined {
    return getStory(storyId)?.equipmentIds[0];
}

/** 装备行是否属于某篇登记剧情：凭证一致且绑定武将一致，避免串表仍被当成该篇装备。 */
export function storyOfEquipment(row: {
    ownerHeroId?: string; unlockCondition?: { signatureUnlockId?: string };
}): StoryRegistration | undefined {
    const id = row.unlockCondition?.signatureUnlockId;
    const story = getStory(id);
    if (!story || row.ownerHeroId !== story.heroId) return undefined;
    return story;
}

/** 队伍里是否有登记要求的武将，且（如要求）未重伤。 */
function formationHasHero(state: Readonly<GameState>, story: StoryRegistration): boolean {
    if (!story.requireFormationHeroId) return true;
    return state.formation.some((uid) => !!uid && state.heroes[uid]?.heroId === story.requireFormationHeroId
        && (!story.requireHealthyHero || !state.heroes[uid]!.injured));
}

/** 赵云救援前置：地图/模式/目标/凭证与会战武将条件全部来自登记表。 */
export function canRescue(state: Readonly<GameState>): boolean {
    const s = STORY_REGISTRY[RESCUE_STORY]!;
    const run = state.expedition;
    if (!run || run.mapId !== s.mapId) return false;
    if (s.requireGridMode && run.mode !== 'grid') return false;
    if (s.requireObjectiveNotDone && run.objectiveDone) return false;
    if (state.signatureUnlocks.indexOf(s.id) >= 0) return false;
    return formationHasHero(state, s);
}

/** 流民事件可救援：前置成立、停在登记事件、尚未写入进度 flag。 */
export function rescueEvent(state: Readonly<GameState>): boolean {
    const s = STORY_REGISTRY[RESCUE_STORY]!;
    return canRescue(state) && state.expedition?.pendingEventId === s.entryEventId
        && !state.expedition?.flags?.includes(s.requireProgressFlag!);
}

/** 事件选项命中已实装剧情触发选择时写进度 flag；前置与赵云救援同口径：武将健康在队、目标未达、凭证未落。 */
export function storyChoiceFlag(state: Readonly<GameState>, eventId: string, optionId: string): string | null {
    const run = state.expedition;
    if (!run) return null;
    for (const s of liveStories()) {
        // 赵云救援有独立的前置判定（缺席/重伤不落标记）在 session 的 aid 分支里，这里不重复写。
        if (s.id === RESCUE_STORY) continue;
        if (s.entryEventId !== eventId || s.triggerChoice !== optionId || !s.requireProgressFlag) continue;
        if (s.mapId && run.mapId !== s.mapId) continue;
        if (s.requireGridMode && run.mode !== 'grid') continue;
        if (s.requireObjectiveNotDone && run.objectiveDone) continue;
        if (state.signatureUnlocks.indexOf(s.id) >= 0) continue;
        // 缺席/重伤一律不落标记：由 formationHasHero 统一判定，与 canRescue 共用同一函数。
        if (!formationHasHero(state, s)) continue;
        return s.requireProgressFlag;
    }
    return null;
}

/**
 * 守关胜利时按登记表判定本场可解锁哪些已实装剧情；只读，返回待写入的凭证 id。
 * 重复解锁由调用方 addUnique 去重，旧档已有凭证不会被回收。
 */
export function storyVictories(
    state: Readonly<GameState>, mapId: string, gridCellType: string | undefined,
): string[] {
    const out: string[] = [];
    for (const s of liveStories()) {
        if (s.requireBossCell && gridCellType !== 'boss') continue;
        if (s.mapId && s.mapId !== mapId) continue;
        if (s.requireGridMode && state.expedition?.mode !== 'grid') continue;
        if (s.requireObjectiveNotDone && state.expedition?.objectiveDone) continue;
        if (!formationHasHero(state, s)) continue;
        if (s.requireProgressFlag && !(state.expedition?.flags || []).includes(s.requireProgressFlag)) continue;
        if (state.signatureUnlocks.indexOf(s.id) >= 0) continue;
        out.push(s.id);
    }
    return out;
}
