import { EventBus, GameEvents } from '../core/EventBus';
import { BattleEvent, BattleEventType, BattleReport, checksumHex } from './BattleChecksum';

export { BattleEvent, BattleEventType, BattleReport, canonical, checksumOf, checksumHex } from './BattleChecksum';

export interface BattleUnitSnapshot {
    unitId: string;
    cardId: number;
    side: number;
    slot: number;
    hp: number;
    maxHp: number;
    atk: number;
    /** 物防：客户端只用于展示（如减伤预估），**绝不参与任何计算**。 */
    pdef: number;
    /** 法防：同上。客户端没有任何一处读它来做决策。 */
    mdef: number;
    spd: number;
    icon: string;
}

export interface BattlePlayableReport extends Omit<BattleReport, 'units'> {
    units: BattleUnitSnapshot[];
}

/**
 * 战报播放器。
 *
 * **本类不做任何战斗计算**：不结算伤害、不扣血、不判定胜负，只按事件的逻辑时间
 * 推进表现层。任何时候都不允许在这里出现属性计算——一旦有人加了「为了动画更准一点
 * 的伤害公式」，客户端与服务端就会各算各的，那是这类项目最难拆的坑。
 *
 * 校验算法在 BattleChecksum.ts（纯模块），本文件只负责按时间轴播事件。
 */
export class BattleReportPlayer {
    private index = 0;
    private timer: ReturnType<typeof setTimeout> | null = null;
    private virtualTime = 0;
    private speed = 1;
    private skipped = false;

    constructor(
        private readonly report: BattlePlayableReport,
        private readonly hooks: {
            onEvent?: (e: BattleEvent) => void;
            onFinish?: (result: BattlePlayableReport['result']) => void;
        } = {},
    ) {}

    play(): void {
        if (!this.verifyChecksum()) {
            return;
        }
        this.step();
    }

    setSpeed(speed: number): void {
        this.speed = Math.max(1, speed);
    }

    /** 跳过：中间事件仍按顺序触发一遍，保证表现层状态正确收尾，只是取消等待。 */
    skip(): void {
        this.skipped = true;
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

    /** 播放前后重算校验和，与服务端比对。这是发现配置不一致的最后一道网。 */
    verifyChecksum(): boolean {
        const local = checksumHex(this.report.events);
        if (local === String(this.report.checksum)) {
            return true;
        }
        console.error(
            `[Battle] checksum 不一致 battleId=${this.report.battleId} ` +
            `server=${this.report.checksum} client=${local}`,
        );
        EventBus.emit(GameEvents.BATTLE_CHECKSUM_MISMATCH, {
            battleId: this.report.battleId,
            server: this.report.checksum,
            client: local,
        });
        return false;
    }

    private step(): void {
        if (this.skipped || this.index >= this.report.events.length) {
            this.finish();
            return;
        }
        const next = this.report.events[this.index];
        const delay = Math.max(0, (next.t - this.virtualTime) / this.speed);
        this.timer = setTimeout(() => {
            this.emitNext();
            this.virtualTime = Math.max(this.virtualTime, next.t);
            this.step();
        }, delay);
    }

    private emitNext(): void {
        const e = this.report.events[this.index++];
        this.hooks.onEvent?.(e);
    }

    private finish(): void {
        this.destroy();
        this.hooks.onFinish?.(this.report.result);
        EventBus.emit(GameEvents.BATTLE_FINISHED, {
            battleId: this.report.battleId,
            result: this.report.result,
        });
    }
}