import { EventBus, GameEvents } from '../core/EventBus';
import type { BattleEvent, BattleReport } from './BattleChecksum';
import { checksumHex } from './BattleChecksum';

// 类型必须用 export type 转出：Cocos 按单文件编译（isolatedModules），混在值导出里会被当成运行时符号去找
export type { BattleEvent, BattleEventType, BattleReport } from './BattleChecksum';
export { canonical, checksumHex } from './BattleChecksum';

/** 开战瞬间的单位快照（服务端 BattleService#unitSnapshots），属性已含阵营加成。 */
export interface BattleUnitSnapshot {
    /** p0~p8 / e0~e8：阵营 + 九宫格 slot，与事件里的 src/dst/unitId 同一口径 */
    unitId: string;
    cardId: number;
    side: number;
    slot: number;
    isLord: boolean;
    hp: number;
    maxHp: number;
    atk: number;
    /** 物防 / 法防：客户端只用于展示，**绝不参与任何计算**。 */
    pdef: number;
    mdef: number;
    spd: number;
    camp: string;
    skills: number[];
    icon: string;
}

export interface BattlePlayableReport extends Omit<BattleReport, 'units'> {
    seed: string;
    configVersion: string;
    rounds: number;
    durationMs: number;
    units: BattleUnitSnapshot[];
}

/** 每一"拍"（一次出手）的基础时长，毫秒。纯表现参数，与战斗结果无关。 */
export const BEAT_MS = 600;

/**
 * 战报播放器。
 *
 * **本类不做任何战斗计算**：不结算伤害、不扣血、不判定胜负，只按事件顺序推进表现层。
 * 血条直接跳到事件里的 {@code hpAfter}，飘字直接用 {@code value}。
 *
 * <p><b>节奏按"出手"走，不按事件的 t</b>：{@code t} 是模拟器的 CTB 逻辑时间
 * （速度 100 的单位每 10 个单位时间出手一次），不是毫秒——早先按 {@code t} 当毫秒播，
 * 一整场战斗不到半秒就放完了。现在每个 SKILL_CAST 开启一拍，拍内其余事件立即触发。
 * 倍速与跳过只改等待时间，不改事件顺序与内容，所以不会改变结果（M1 验收项）。
 */
export class BattleReportPlayer {
    private index = 0;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private speed = 1;
    private finished = false;

    constructor(
        private readonly report: BattlePlayableReport,
        private readonly hooks: {
            onEvent?: (e: BattleEvent) => void;
            onFinish?: (result: BattlePlayableReport['result'], checksumOk: boolean) => void;
        } = {},
    ) {}

    /** 开播。checksum 不一致照样播完（玩家已经打完了），但会上报并在结束回调里告知。 */
    play(): void {
        this.step();
    }

    setSpeed(speed: number): void {
        this.speed = Math.max(1, speed);
    }

    /** 跳过：中间事件仍按顺序触发一遍，保证表现层状态正确收尾，只是取消等待。 */
    skip(): void {
        this.destroy();
        while (this.index < this.report.events.length) {
            this.emitNext();
        }
        this.finish();
    }

    destroy(): void {
        if (this.timer !== null) {
            clearTimeout(this.timer);
            this.timer = null;
        }
    }

    /** 重算校验和，与服务端比对。这是发现两端不一致的最后一道网。 */
    verifyChecksum(): boolean {
        const local = checksumHex(this.report.events);
        if (local === String(this.report.checksum)) {
            return true;
        }
        console.error(`[Battle] checksum 不一致 battleId=${this.report.battleId} `
            + `server=${this.report.checksum} client=${local}`);
        EventBus.emit(GameEvents.BATTLE_CHECKSUM_MISMATCH, {
            battleId: this.report.battleId,
            server: this.report.checksum,
            client: local,
        });
        return false;
    }

    private step(): void {
        // 把下一拍之前的非出手事件（开场、回合开始、开场被动挂的 buff）一次性放掉
        while (this.index < this.report.events.length
            && this.report.events[this.index].type !== 'SKILL_CAST') {
            this.emitNext();
        }
        if (this.index >= this.report.events.length) {
            this.finish();
            return;
        }
        this.timer = setTimeout(() => {
            this.timer = null;
            // 一拍 = 一个 SKILL_CAST 加上它之后、下一个 SKILL_CAST 之前的全部事件
            this.emitNext();
            while (this.index < this.report.events.length
                && this.report.events[this.index].type !== 'SKILL_CAST') {
                this.emitNext();
            }
            this.step();
        }, BEAT_MS / this.speed);
    }

    private emitNext(): void {
        const e = this.report.events[this.index++];
        this.hooks.onEvent?.(e);
    }

    private finish(): void {
        if (this.finished) {
            return;
        }
        this.finished = true;
        this.destroy();
        const ok = this.verifyChecksum();
        this.hooks.onFinish?.(this.report.result, ok);
        EventBus.emit(GameEvents.BATTLE_FINISHED, {
            battleId: this.report.battleId,
            result: this.report.result,
        });
    }
}
