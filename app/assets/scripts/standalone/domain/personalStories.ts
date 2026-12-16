/**
 * P1-3 统一剧情判定：60 篇个人剧情的集中登记表。
 *
 * 为什么集中：关羽、赵云两篇已接实战，判定原先散在 session.ts 的事件选择、
 * 守关结算、目标文案、装备来源四处；其余 56 篇过渡期按酒馆等级在列传页过渡领取。这里把条件、
 * 事件进度、目标文案、胜利凭证与两件专属装备登记在一处，实战两篇改为查表，
 * 过渡篇的酒馆等级与两件专属也登记在表内，手动确认入口已收回。列传阅读是演义文案，
 * 与本表完全独立，既不登记也不读写 signatureUnlocks。
 */
import type { GameState } from './types';

/** 剧情状态：live=已接实战判定；transition=过渡（酒馆等级达标在列传页过渡领取）。 */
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
    /** 过渡篇的领取条件：酒馆等级达标即可在列传页领两件专属蓝图；live 篇无此项。 */
    readonly transitionClaim?: { tavernLevel: number };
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
export const BAIDAI_GUARD_FLAG = 'baidai-guard';
export const ZIWU_GORGE_FLAG = 'ziwu-gorge';
export const CHANGBAN_BRIDGE_FLAG = 'changban-bridge';
export const DINGJUN_SHOT_FLAG = 'dingjun-shot';
export const CHUSHI_BEIFA_FLAG = 'chushi-beifa';
export const JIZHI_BEIFA_FLAG = 'jizhi-beifa';
export const LUOFENG_CHAIN_FLAG = 'luofeng-chain';
export const RENDE_INSHU_FLAG = 'rende-inshu';
export const CHENDAO_STORY = 'story:白毦卫主';
export const WEIYAN_STORY = 'story:子午谷奇谋';
export const PANGTONG_STORY = 'story:落凤连环';
export const JIANGWEI_STORY = 'story:继志北伐';
export const ZHANGFEI_STORY = 'story:据水断桥';
export const ZHUGE_LIANG_STORY = 'story:出师北伐';
export const LIUBEI_STORY = 'story:仁德入蜀';
export const HUANGZHONG_STORY = 'story:定军扬威';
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
        victory: "过渡领取：酒馆 4 级达标后在列传页领《三陈平吴》，写入凭证 story:三陈平吴；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《三陈平吴》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H147-mount","sig-H147-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:乱武奇谋": {
        id: "story:乱武奇谋",
        heroId: "H060",
        heroName: "贾诩",
        name: "乱武奇谋",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《乱武奇谋》，写入凭证 story:乱武奇谋；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《乱武奇谋》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H060-mount","sig-H060-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:仁德入蜀": {
        id: "story:仁德入蜀",
        heroId: "h10011",
        heroName: "刘备",
        name: "仁德入蜀",
        mapId: "map-07",
        entryEventId: "event-07-ambush",
        triggerChoice: "mercy",
        victory: "南中毒林以仁德谕之、不战而退敌，于本次出征在 boss 格击败守将祝融(e0791)；带 rende-inshu 时祝融收刃不再放飞刀烈焰，胜利凭证 story:仁德入蜀 永久写入 signatureUnlocks",
        eventProgress: "event-07-ambush 选 mercy 写 rende-inshu；守关胜利读该 flag 后解锁",
        goalText: "带刘备在南中毒林以仁德退敌，再于本次出征击败守将祝融",
        progressHint: "仁德已施 · 去南中毒林击败守将解锁",
        equipmentIds: ["sig-h10011-mount","sig-h10011-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "h10011",
        requireHealthyHero: true,
        requireProgressFlag: "rende-inshu"
    },
    "story:以德服人": {
        id: "story:以德服人",
        heroId: "H146",
        heroName: "羊祜",
        name: "以德服人",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《以德服人》，写入凭证 story:以德服人；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《以德服人》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H146-mount","sig-H146-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:偷渡阴平": {
        id: "story:偷渡阴平",
        heroId: "H152",
        heroName: "邓艾",
        name: "偷渡阴平",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《偷渡阴平》，写入凭证 story:偷渡阴平；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《偷渡阴平》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H152-mount","sig-H152-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:出师北伐": {
        id: "story:出师北伐",
        heroId: "h10004",
        heroName: "诸葛亮",
        name: "出师北伐",
        mapId: "map-08",
        entryEventId: "event-08-intel",
        triggerChoice: "march",
        victory: "五丈原整军出师北伐，于本次出征在 boss 格击败守将司马懿(e0890)；带 chushi-beifa 时司马懿不再起手星象，胜利凭证 story:出师北伐 永久写入 signatureUnlocks",
        eventProgress: "event-08-intel 选 march 写 chushi-beifa；守关胜利读该 flag 后解锁",
        goalText: "带诸葛亮在五丈原星台出师北伐，再于本次出征击败守将司马懿",
        progressHint: "大军已出 · 去五丈原星台击败守将解锁",
        equipmentIds: ["sig-h10004-mount","sig-h10004-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "h10004",
        requireHealthyHero: true,
        requireProgressFlag: "chushi-beifa"
    },
    "story:北地枪王": {
        id: "story:北地枪王",
        heroId: "H134",
        heroName: "张绣",
        name: "北地枪王",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《北地枪王》，写入凭证 story:北地枪王；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《北地枪王》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H134-mount","sig-H134-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:十胜十败": {
        id: "story:十胜十败",
        heroId: "H058",
        heroName: "郭嘉",
        name: "十胜十败",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《十胜十败》，写入凭证 story:十胜十败；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《十胜十败》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H058-mount","sig-H058-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:单骑退雄兵": {
        id: "story:单骑退雄兵",
        heroId: "H151",
        heroName: "文鸯",
        name: "单骑退雄兵",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《单骑退雄兵》，写入凭证 story:单骑退雄兵；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《单骑退雄兵》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H151-mount","sig-H151-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:南蛮飞焰": {
        id: "story:南蛮飞焰",
        heroId: "H136",
        heroName: "祝融",
        name: "南蛮飞焰",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《南蛮飞焰》，写入凭证 story:南蛮飞焰；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《南蛮飞焰》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H136-mount","sig-H136-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:国士烈战": {
        id: "story:国士烈战",
        heroId: "H098",
        heroName: "凌统",
        name: "国士烈战",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《国士烈战》，写入凭证 story:国士烈战；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《国士烈战》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H098-mount","sig-H098-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:太平清领": {
        id: "story:太平清领",
        heroId: "H144",
        heroName: "于吉",
        name: "太平清领",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《太平清领》，写入凭证 story:太平清领；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《太平清领》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H144-mount","sig-H144-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:威震逍遥津": {
        id: "story:威震逍遥津",
        heroId: "h10014",
        heroName: "张辽",
        name: "威震逍遥津",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《威震逍遥津》，写入凭证 story:威震逍遥津；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《威震逍遥津》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10014-mount","sig-h10014-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:子午谷奇谋": {
        id: "story:子午谷奇谋",
        heroId: "H009",
        heroName: "魏延",
        name: "子午谷奇谋",
        mapId: "map-05",
        entryEventId: "event-05-intel",
        triggerChoice: "gorge",
        victory: "官渡前线分兵走子午谷奇袭敌后，于本次出征在 boss 格击败守将袁绍(e0590)；带 ziwu-gorge 时袁绍阵脚已乱、不再变阵，胜利凭证 story:子午谷奇谋 永久写入 signatureUnlocks",
        eventProgress: "event-05-intel 选 gorge 写 ziwu-gorge；守关胜利读该 flag 后解锁",
        goalText: "带魏延在官渡古战场定下子午谷奇谋，再于本次出征击败守将袁绍",
        progressHint: "子午谷奇谋已定 · 去官渡古战场击败守将解锁",
        equipmentIds: ["sig-H009-mount","sig-H009-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "H009",
        requireHealthyHero: true,
        requireProgressFlag: "ziwu-gorge"
    },
    "story:安国宁家": {
        id: "story:安国宁家",
        heroId: "H106",
        heroName: "步练师",
        name: "安国宁家",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《安国宁家》，写入凭证 story:安国宁家；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《安国宁家》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H106-mount","sig-H106-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:定军扬威": {
        id: "story:定军扬威",
        heroId: "h10022",
        heroName: "黄忠",
        name: "定军扬威",
        mapId: "map-05",
        entryEventId: "event-05-ambush",
        triggerChoice: "aim",
        victory: "官渡前登高定军、箭破敌严阵，于本次出征在 boss 格击败守将袁绍(e0590)；带 dingjun-shot 时袁绍不再展开严阵护盾，胜利凭证 story:定军扬威 永久写入 signatureUnlocks",
        eventProgress: "event-05-ambush 选 aim 写 dingjun-shot；守关胜利读该 flag 后解锁",
        goalText: "带黄忠在官渡古战场登高定军，再于本次出征击败守将袁绍",
        progressHint: "定军已立 · 去官渡古战场击败守将解锁",
        equipmentIds: ["sig-h10022-mount","sig-h10022-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "h10022",
        requireHealthyHero: true,
        requireProgressFlag: "dingjun-shot"
    },
    "story:宛城死战": {
        id: "story:宛城死战",
        heroId: "H039",
        heroName: "典韦",
        name: "宛城死战",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《宛城死战》，写入凭证 story:宛城死战；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《宛城死战》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H039-mount","sig-H039-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:宣穆镇内": {
        id: "story:宣穆镇内",
        heroId: "H175",
        heroName: "张春华",
        name: "宣穆镇内",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《宣穆镇内》，写入凭证 story:宣穆镇内；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《宣穆镇内》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H175-mount","sig-H175-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:巧变破敌": {
        id: "story:巧变破敌",
        heroId: "H046",
        heroName: "张郃",
        name: "巧变破敌",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《巧变破敌》，写入凭证 story:巧变破敌；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《巧变破敌》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H046-mount","sig-H046-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:平定江东": {
        id: "story:平定江东",
        heroId: "H097",
        heroName: "孙策",
        name: "平定江东",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《平定江东》，写入凭证 story:平定江东；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《平定江东》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H097-mount","sig-H097-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:延津怒击": {
        id: "story:延津怒击",
        heroId: "H118",
        heroName: "文丑",
        name: "延津怒击",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《延津怒击》，写入凭证 story:延津怒击；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《延津怒击》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H118-mount","sig-H118-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:抬棺决死": {
        id: "story:抬棺决死",
        heroId: "H045",
        heroName: "庞德",
        name: "抬棺决死",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《抬棺决死》，写入凭证 story:抬棺决死；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《抬棺决死》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H045-mount","sig-H045-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:拔矢啖睛": {
        id: "story:拔矢啖睛",
        heroId: "h10006",
        heroName: "夏侯惇",
        name: "拔矢啖睛",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《拔矢啖睛》，写入凭证 story:拔矢啖睛；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《拔矢啖睛》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10006-mount","sig-h10006-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:据水断桥": {
        id: "story:据水断桥",
        heroId: "h10002",
        heroName: "张飞",
        name: "据水断桥",
        mapId: "map-06",
        entryEventId: "event-06-intel",
        triggerChoice: "bridge",
        victory: "荆州迷阵前据水断桥护军过江，于本次出征在 boss 格击败守将诸葛亮(e0690)；带 changban-bridge 时八阵被冲散，胜利凭证 story:据水断桥 永久写入 signatureUnlocks",
        eventProgress: "event-06-intel 选 bridge 写 changban-bridge；守关胜利读该 flag 后解锁",
        goalText: "带张飞在荆州迷阵据水断桥，再于本次出征击败守将诸葛亮",
        progressHint: "断桥已据 · 去荆州迷阵击败守将解锁",
        equipmentIds: ["sig-h10002-mount","sig-h10002-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "h10002",
        requireHealthyHero: true,
        requireProgressFlag: "changban-bridge"
    },
    "story:文明辅政": {
        id: "story:文明辅政",
        heroId: "H176",
        heroName: "王元姬",
        name: "文明辅政",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《文明辅政》，写入凭证 story:文明辅政；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《文明辅政》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H176-mount","sig-H176-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:方策精坚": {
        id: "story:方策精坚",
        heroId: "H154",
        heroName: "郭淮",
        name: "方策精坚",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《方策精坚》，写入凭证 story:方策精坚；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《方策精坚》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H154-mount","sig-H154-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:景王镇军": {
        id: "story:景王镇军",
        heroId: "H145",
        heroName: "司马师",
        name: "景王镇军",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《景王镇军》，写入凭证 story:景王镇军；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《景王镇军》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H145-mount","sig-H145-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:机关巧城": {
        id: "story:机关巧城",
        heroId: "H033",
        heroName: "黄月英",
        name: "机关巧城",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《机关巧城》，写入凭证 story:机关巧城；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《机关巧城》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H033-mount","sig-H033-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:榻上对策": {
        id: "story:榻上对策",
        heroId: "H093",
        heroName: "鲁肃",
        name: "榻上对策",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《榻上对策》，写入凭证 story:榻上对策；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《榻上对策》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H093-mount","sig-H093-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:樊城固守": {
        id: "story:樊城固守",
        heroId: "H037",
        heroName: "曹仁",
        name: "樊城固守",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《樊城固守》，写入凭证 story:樊城固守；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《樊城固守》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H037-mount","sig-H037-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:汉中奇策": {
        id: "story:汉中奇策",
        heroId: "H032",
        heroName: "法正",
        name: "汉中奇策",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《汉中奇策》，写入凭证 story:汉中奇策；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《汉中奇策》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H032-mount","sig-H032-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:江东猛虎": {
        id: "story:江东猛虎",
        heroId: "H079",
        heroName: "孙坚",
        name: "江东猛虎",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《江东猛虎》，写入凭证 story:江东猛虎；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《江东猛虎》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H079-mount","sig-H079-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:洛神惊鸿": {
        id: "story:洛神惊鸿",
        heroId: "H067",
        heroName: "甄姬",
        name: "洛神惊鸿",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《洛神惊鸿》，写入凭证 story:洛神惊鸿；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《洛神惊鸿》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H067-mount","sig-H067-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:洛阳暴主": {
        id: "story:洛阳暴主",
        heroId: "H110",
        heroName: "董卓",
        name: "洛阳暴主",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《洛阳暴主》，写入凭证 story:洛阳暴主；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《洛阳暴主》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H110-mount","sig-H110-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:潼关神威": {
        id: "story:潼关神威",
        heroId: "H119",
        heroName: "马超",
        name: "潼关神威",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《潼关神威》，写入凭证 story:潼关神威；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《潼关神威》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H119-mount","sig-H119-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:濡须不屈": {
        id: "story:濡须不屈",
        heroId: "H074",
        heroName: "周泰",
        name: "濡须不屈",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《濡须不屈》，写入凭证 story:濡须不屈；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《濡须不屈》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H074-mount","sig-H074-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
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
        victory: "过渡领取：酒馆 5 级达标后在列传页领《火烧连营》，写入凭证 story:火烧连营；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《火烧连营》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H092-mount","sig-H092-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:玄伯镇军": {
        id: "story:玄伯镇军",
        heroId: "H153",
        heroName: "陈泰",
        name: "玄伯镇军",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《玄伯镇军》，写入凭证 story:玄伯镇军；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《玄伯镇军》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H153-mount","sig-H153-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:疾行奔袭": {
        id: "story:疾行奔袭",
        heroId: "H049",
        heroName: "夏侯渊",
        name: "疾行奔袭",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《疾行奔袭》，写入凭证 story:疾行奔袭；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《疾行奔袭》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H049-mount","sig-H049-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:白毦卫主": {
        id: "story:白毦卫主",
        heroId: "H003",
        heroName: "陈到",
        name: "白毦卫主",
        mapId: "map-02",
        entryEventId: "event-02-intel",
        triggerChoice: "guard",
        victory: "虎牢关外列白毦阵护主，于本次出征在 boss 格击败守将华雄(e0290)；带 baidai-guard 时华雄不再施放摧锋·处刑，胜利凭证 story:白毦卫主 永久写入 signatureUnlocks",
        eventProgress: "event-02-intel 选 guard 写 baidai-guard；守关胜利读该 flag 后解锁",
        goalText: "带陈到在虎牢古道列白毦阵，再于本次出征击败守将华雄",
        progressHint: "白毦阵已列 · 去虎牢古道击败守将解锁",
        equipmentIds: ["sig-H003-mount","sig-H003-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "H003",
        requireHealthyHero: true,
        requireProgressFlag: "baidai-guard"
    },
    "story:白衣渡江": {
        id: "story:白衣渡江",
        heroId: "H094",
        heroName: "吕蒙",
        name: "白衣渡江",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《白衣渡江》，写入凭证 story:白衣渡江；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《白衣渡江》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H094-mount","sig-H094-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:白马斩将": {
        id: "story:白马斩将",
        heroId: "H117",
        heroName: "颜良",
        name: "白马斩将",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《白马斩将》，写入凭证 story:白马斩将；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《白马斩将》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H117-mount","sig-H117-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:百骑劫营": {
        id: "story:百骑劫营",
        heroId: "h10027",
        heroName: "甘宁",
        name: "百骑劫营",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《百骑劫营》，写入凭证 story:百骑劫营；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《百骑劫营》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10027-mount","sig-h10027-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:神亭酣战": {
        id: "story:神亭酣战",
        heroId: "H085",
        heroName: "太史慈",
        name: "神亭酣战",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《神亭酣战》，写入凭证 story:神亭酣战；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《神亭酣战》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H085-mount","sig-H085-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:继志北伐": {
        id: "story:继志北伐",
        heroId: "H026",
        heroName: "姜维",
        name: "继志北伐",
        mapId: "map-08",
        entryEventId: "event-08-ambush",
        triggerChoice: "inherit",
        victory: "五丈原继先主遗志破围北进，于本次出征在 boss 格击败守将司马懿(e0890)；带 jizhi-beifa 时司马懿不再星坠，胜利凭证 story:继志北伐 永久写入 signatureUnlocks",
        eventProgress: "event-08-ambush 选 inherit 写 jizhi-beifa；守关胜利读该 flag 后解锁",
        goalText: "带姜维在五丈原星台继志北伐，再于本次出征击败守将司马懿",
        progressHint: "遗志已继 · 去五丈原星台击败守将解锁",
        equipmentIds: ["sig-H026-mount","sig-H026-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "H026",
        requireHealthyHero: true,
        requireProgressFlag: "jizhi-beifa"
    },
    "story:自立西南": {
        id: "story:自立西南",
        heroId: "H165",
        heroName: "钟会",
        name: "自立西南",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《自立西南》，写入凭证 story:自立西南；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《自立西南》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H165-mount","sig-H165-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:苦肉焚舟": {
        id: "story:苦肉焚舟",
        heroId: "H073",
        heroName: "黄盖",
        name: "苦肉焚舟",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《苦肉焚舟》，写入凭证 story:苦肉焚舟；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《苦肉焚舟》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H073-mount","sig-H073-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:落凤连环": {
        id: "story:落凤连环",
        heroId: "H020",
        heroName: "庞统",
        name: "落凤连环",
        mapId: "map-07",
        entryEventId: "event-07-intel",
        triggerChoice: "chain",
        victory: "南中毒林以落凤连环锁住兽群，于本次出征在 boss 格击败守将孟获(e0790)；带 luofeng-chain 时孟获不再召出兽群，胜利凭证 story:落凤连环 永久写入 signatureUnlocks",
        eventProgress: "event-07-intel 选 chain 写 luofeng-chain；守关胜利读该 flag 后解锁",
        goalText: "带庞统在南中毒林摆落凤连环，再于本次出征击败守将孟获",
        progressHint: "连环已设 · 去南中毒林击败守将解锁",
        equipmentIds: ["sig-H020-mount","sig-H020-weapon"],
        status: "live",
        requireGridMode: true,
        requireBossCell: true,
        requireObjectiveNotDone: true,
        requireFormationHeroId: "H020",
        requireHealthyHero: true,
        requireProgressFlag: "luofeng-chain"
    },
    "story:虎牢无双": {
        id: "story:虎牢无双",
        heroId: "H115",
        heroName: "吕布",
        name: "虎牢无双",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《虎牢无双》，写入凭证 story:虎牢无双；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《虎牢无双》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H115-mount","sig-H115-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:虎痴护主": {
        id: "story:虎痴护主",
        heroId: "H040",
        heroName: "许褚",
        name: "虎痴护主",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《虎痴护主》，写入凭证 story:虎痴护主；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《虎痴护主》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H040-mount","sig-H040-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:路人皆知": {
        id: "story:路人皆知",
        heroId: "H164",
        heroName: "司马昭",
        name: "路人皆知",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 4 级达标后在列传页领《路人皆知》，写入凭证 story:路人皆知；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《路人皆知》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H164-mount","sig-H164-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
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
        victory: "过渡领取：酒馆 4 级达标后在列传页领《陷阵之志》，写入凭证 story:陷阵之志；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 4 级达标即可领取",
        goalText: "过渡领取：酒馆 4 级达标后在列传页领取《陷阵之志》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H109-mount","sig-H109-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 4 },
    },
    "story:青囊济世": {
        id: "story:青囊济世",
        heroId: "H139",
        heroName: "华佗",
        name: "青囊济世",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《青囊济世》，写入凭证 story:青囊济世；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《青囊济世》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H139-mount","sig-H139-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:魏武挥鞭": {
        id: "story:魏武挥鞭",
        heroId: "h10005",
        heroName: "曹操",
        name: "魏武挥鞭",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《魏武挥鞭》，写入凭证 story:魏武挥鞭；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《魏武挥鞭》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10005-mount","sig-h10005-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:鹰视狼顾": {
        id: "story:鹰视狼顾",
        heroId: "h10007",
        heroName: "司马懿",
        name: "鹰视狼顾",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《鹰视狼顾》，写入凭证 story:鹰视狼顾；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《鹰视狼顾》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-h10007-mount","sig-h10007-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
    },
    "story:黄巾天公": {
        id: "story:黄巾天公",
        heroId: "H127",
        heroName: "张角",
        name: "黄巾天公",
        mapId: null,
        entryEventId: null,
        triggerChoice: null,
        victory: "过渡领取：酒馆 5 级达标后在列传页领《黄巾天公》，写入凭证 story:黄巾天公；剧情实装后转为剧情条件",
        eventProgress: "过渡：无事件进度，酒馆 5 级达标即可领取",
        goalText: "过渡领取：酒馆 5 级达标后在列传页领取《黄巾天公》",
        progressHint: "完成专属剧情以解锁蓝图",
        equipmentIds: ["sig-H127-mount","sig-H127-weapon"],
        status: "transition",
        transitionClaim: { tavernLevel: 5 },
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

/** 过渡篇列表：未接实战、按酒馆等级在列传页过渡领取两件专属。 */
export function transitionStories(): StoryRegistration[] {
    return Object.values(STORY_REGISTRY).filter((s) => s.status === 'transition');
}

/** 过渡领取条件：只有 transition 篇有；live 篇与未知篇返回 undefined。 */
export function transitionClaimOf(storyId: string | undefined | null): { tavernLevel: number } | undefined {
    const s = getStory(storyId);
    return s && s.status === 'transition' ? s.transitionClaim : undefined;
}

/** 是否可过渡领取：过渡篇、酒馆等级达标、凭证尚未写入。 */
export function canClaimTransition(state: Readonly<GameState>, storyId: string): boolean {
    const claim = transitionClaimOf(storyId);
    if (!claim || state.signatureUnlocks.indexOf(storyId) >= 0) return false;
    return (state.buildings.tavern || 1) >= claim.tavernLevel;
}
