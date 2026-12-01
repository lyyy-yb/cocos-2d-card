/**
 * 存档描述。状态类型、校验函数、迁移函数由内容线提供，存档引擎只做通用机制。
 *
 * 存档信封（引擎的私有格式）：
 *   { "saveVersion": 3, "state": { ... } }
 * 版本号放在信封里，不依赖状态内部有没有版本字段；状态内部若带版本号，由迁移函数负责同步。
 */

export interface SaveSchema<S> {
    /** 当前存档版本号。读到比它大的版本说明存档来自更新的版本，不能降级读 */
    saveVersion: number;
    /** 校验原始解析结果是否是合法状态。不合法时存档不可用 */
    validate(raw: unknown): raw is S;
    /**
     * 逐版本迁移表。键是「从哪个版本迁出」，函数把该版本的状态迁到下一版。
     * 引擎按 1→2→3 的顺序逐版执行，缺任何一版就直接失败，不跳版。
     */
    migrate: Readonly<Record<number, (raw: unknown) => unknown>>;
}

/** 存档信封。版本号在信封上，状态在信封里。 */
export interface SaveEnvelope<S> {
    saveVersion: number;
    state: S;
}

export function isEnvelope(raw: unknown): raw is SaveEnvelope<unknown> {
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        return false;
    }
    const obj = raw as Record<string, unknown>;
    return typeof obj.saveVersion === 'number' && Number.isInteger(obj.saveVersion) && 'state' in obj;
}
