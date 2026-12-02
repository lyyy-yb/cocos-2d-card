/**
 * 战斗引擎常量。内容线不提供这些值，但配数值时要知道它们。
 * 口径见 doc/contracts/sgcity-battle.md 第 10 节。
 */

/** 默认每秒逻辑帧数 */
export const TICK_RATE = 30;

/** 能量夹紧区间（千分比刻度） */
export const ENERGY_MAX = 1000;
export const ENERGY_MIN = 0;

/** 每结算一条伤害实例，施法者获得的能量 */
export const ENERGY_ON_DEAL_DAMAGE = 100;

/** 每次被命中，受击者获得的能量。同一动作内只算一次 */
export const ENERGY_ON_TAKE_DAMAGE = 60;

/** 防御减免点区间（千分比）。100 = 减免 10% */
export const DEF_MAX = 800;
export const DEF_MIN = 0;

/** 普攻默认间隔（tick） */
export const BASIC_ATTACK_INTERVAL = 30;

/** 持续效果默认跳数间隔（tick） */
export const DEFAULT_STATE_INTERVAL = 30;

/** 速度基准值：行动间隔 = floor(intervalTicks * ACTION_SPEED_BASE / spd) */
export const ACTION_SPEED_BASE = 100;

/** 缺省目标规则 */
export const DEFAULT_TARGET_RULE = 'frontEnemy';

/** 蓄力被打断后，该蓄力技至少再冷却多少 tick。打断必须买得到停顿。 */
export const CHARGE_RETRY_LOCK = 30;

/**
 * 行动延迟的上限（tick）。
 *
 * 「延迟敌方行动」这类效果如果可以无限叠加，敌方的下一次行动会被永久推后，
 * 战斗变成单方面演出——这不是控制，是卡死。上限保证延迟能买到回合，但买不到锁死。
 */
export const DELAY_ACTION_CAP_TICKS = 90;

/**
 * 重伤闪避率（千分比）。重伤单位受击时按这个概率闪避——倒地不是无敌，
 * 但也不能被当作必中的靶子。走引擎自己的确定性随机，同种子可复现。
 */
export const DOWNED_DODGE_PERMILLE = 500;

/**
 * 复活阈值（生命千分比）。重伤单位被治疗到最大生命的 30%（含）以上即复活。
 * 低于它只回血不复活，这就是「群奶 + 单保一」能成立的原因。
 */
export const REVIVE_HP_PERMILLE = 300;

/** 校验和算法的常量（FNV-1a 32 位变体，按 UTF-16 码元混入） */
export const FNV_OFFSET_BASIS = 0x811c9dc5;
export const FNV_PRIME = 0x01000193;
