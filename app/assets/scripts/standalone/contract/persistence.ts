/**
 * 领域层视角的存档入口（接缝，集成方维护）。
 *
 * 领域会话只依赖本接口；实现由存档引擎（standalone/save）提供，通过构造注入。
 * 领域层不 import standalone/save——存档引擎可以单独替换、单独测试。
 */

export type LoadOutcome<S> =
    | {
        ok: true;
        state: S;
        /** main = 主档；backup = 主档不可用、已回退到备份（页面要提示玩家“已从备份恢复”） */
        source: 'main' | 'backup';
        /** 发生过迁移时给出迁移前的存档版本号 */
        migratedFrom?: number;
    }
    | {
        ok: false;
        /** empty = 从未存过，开新档；unrecoverable = 主档与备份都不可用 */
        reason: 'empty' | 'unrecoverable';
        detail?: string;
    };

export interface StatePersistence<S> {
    /** 不抛异常：损坏、迁移失败等都体现在返回值里。 */
    load(): LoadOutcome<S>;
    /** 不抛异常。失败时磁盘上的旧档必须仍然完整可用。 */
    save(state: S): boolean;
}
