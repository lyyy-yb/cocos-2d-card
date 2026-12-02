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

export interface SaveEnvelope<S> {
    saveVersion: number;
    state: S;
    /** 导出元数据；导入只认版本与校验和，不读设备信息。 */
    meta: { exportedAt: number; checksum: string };
}

export interface StatePersistence<S> {
    /** 不抛异常：损坏、迁移失败等都体现在返回值里。 */
    load(): LoadOutcome<S>;
    /** 不抛异常。失败时磁盘上的旧档必须仍然完整可用。 */
    save(state: S): boolean;
    /** P3-6：只读导出（不改当前档）。缺省实现用同形状信封。 */
    exportEnvelope?(state: S): SaveEnvelope<S>;
    /** P3-6：解析、校验、迁移；失败不改当前档。 */
    previewImport?(text: string): { ok: true; state: S; migratedFrom?: number } | { ok: false; reason: string };
    /** P3-6：把当前主档原文写进备份槽，不覆盖主档。 */
    backupCurrent?(): boolean;
    /** P3-6：读取备份槽摘要（只读）。 */
    inspectBackup?(): { ok: true; state: S; migratedFrom?: number } | { ok: false; reason: string };
    /** P3-6：用任意合法状态覆盖主档（调用方先备份）。 */
    overwrite?(state: S): boolean;
}

/**
 * 存档描述：状态类型、校验函数、迁移函数由领域线提供，存档引擎只做通用机制。
 * 定义放在接缝里，是为了让领域线不必 import standalone/save（依赖方向门禁禁止）。
 */
export interface SaveSchema<S> {
    /** 当前存档版本号。读到比它大的版本说明存档来自更新的版本，不能降级读 */
    saveVersion: number;
    /**
     * 校验一份已解析、已迁移的状态是否合法。不合法时这份存档不可用。
     * 可以把“依赖当前配置表”的校验也放进来（例如引用了表里不存在的英雄）：不合法的主档会被存档引擎
     * 当作不可用并自动回退到备份，而不是让启动流程卡死。
     */
    validate(raw: unknown): raw is S;
    /**
     * 逐版本迁移表。键是「从哪个版本迁出」，函数把该版本的状态迁到下一版。
     * 引擎按 1→2→3 的顺序逐版执行，缺任何一版就直接失败，不跳版。
     */
    migrate: Readonly<Record<number, (raw: unknown) => unknown>>;
}
