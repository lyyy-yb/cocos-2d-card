/**
 * 本地验收记录的纯函数（sg4c-7）。
 *
 * 只存本地、不接任何外部统计服务；条数封顶，防止存档明显变大。
 * 序列化是纯函数，界面（客户端轨 sg4b-5）复制结果到剪贴板即可。
 */
import type { GridLogEntry } from './types';

/** 追加一条记录并封顶；seq 单调递增，超出上限时丢最旧的。 */
export function appendLog(entries: GridLogEntry[] | undefined, kind: GridLogEntry['kind'], text: string, max: number, detail?: GridLogEntry['detail']): GridLogEntry[] {
    const list = entries ? entries.slice() : [];
    const seq = list.length > 0 ? list[list.length - 1].seq + 1 : 1;
    const entry: GridLogEntry = { seq, kind, text, ...(detail ? { detail } : {}) };
    list.push(entry);
    if (list.length > max) return list.slice(list.length - max);
    return list;
}

/** 导出为逐行文本；每行格式「序号. [类型] 文本（明细）」。 */
export function serializeGridLog(entries: readonly GridLogEntry[] | undefined): string {
    if (!entries || entries.length === 0) return '（暂无验收记录）';
    const lines = entries.map((entry) => {
        const detail = entry.detail ? `（${Object.entries(entry.detail).map(([k, v]) => `${k}=${v}`).join('，')}）` : '';
        return `${entry.seq}. [${entry.kind}] ${entry.text}${detail}`;
    });
    return lines.join('\n');
}

/** 统计记录里的「抉择」次数：路径、续航或配置变化都算。用于验收「至少 3 次抉择」。 */
export function countDecisions(entries: readonly GridLogEntry[] | undefined): number {
    if (!entries) return 0;
    return entries.filter((e) => e.kind === 'move' || e.kind === 'resource' || e.kind === 'config').length;
}

/**
 * 导出为验收报告：逐行记录 + 抉择计数，便于真机核对 §4.0 的「至少 3 次抉择」。
 * 纯文本、不上传；与逐行导出并存，不破坏已有测试与调用方。
 */
export function serializeGridLogReport(entries: readonly GridLogEntry[] | undefined): string {
    const header = `=== 模拟城池大冒险 · 本地验收记录 ===\n记录条数：${entries?.length ?? 0}\n抉择次数：${countDecisions(entries)}（路径/续航/配置）`;
    return `${header}\n\n${serializeGridLog(entries)}`;
}
