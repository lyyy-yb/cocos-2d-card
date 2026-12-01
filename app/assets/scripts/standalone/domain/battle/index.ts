/**
 * 战斗核心导出面。领域层通过构造注入拿到 BattleEngine，不直接 import 实现。
 */
import type { BattleEngine, BattleInit, BattleRun, TimedCommand } from '../../contract/battle';
import { BattleSessionImpl, simulateBattle } from './engine';

export const battleEngine: BattleEngine = {
    createSession(init: BattleInit) {
        return new BattleSessionImpl(init);
    },
    simulate(init: BattleInit, commands?: readonly TimedCommand[]): BattleRun {
        return simulateBattle(init, commands);
    },
};

export { computeChecksum } from './checksum';
export { simulateBattle } from './engine';
