/**
 * 领域层会抛出的两类启动错误。命令层面的失败一律走 Result，不抛异常；
 * 只有“启动时拿不到可用存档”这一种情况无法返回会话，才用异常，并且必须是可识别的类型——
 * 页面据此给出不同的引导，而不是拿到一个字符串去猜。
 */

/** 主档与备份都不可用。页面必须明确提示，由玩家决定是否重开；不得静默开新档。 */
export class SaveUnrecoverableError extends Error {
    readonly code = 'SAVE_UNRECOVERABLE' as const;
    /** 存档引擎给出的原因，展示给玩家或写进日志 */
    readonly detail: string;

    constructor(detail: string) {
        super(`存档不可恢复：${detail}`);
        this.name = 'SaveUnrecoverableError';
        this.detail = detail;
    }
}

/** 新档第一次保存就失败：平台存储不可写（例如微信缓存已满）。页面提示“无法保存进度”。 */
export class SaveWriteError extends Error {
    readonly code = 'SAVE_WRITE_FAILED' as const;

    constructor() {
        super('新档首次保存失败');
        this.name = 'SaveWriteError';
    }
}
