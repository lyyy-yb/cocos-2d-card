/**
 * 本地验收记录导出（sg4b-5 / 4.0e-1 客户端侧）。
 *
 * 只做两件事：把文本放进剪贴板，或写进平台沙盒里的固定文本文件。
 * 不接外部统计服务、不上传、不读取存档以外的内容。
 *
 * 微信小游戏没有 DOM，浏览器没有 wx；平台差异全部收在本文件里，
 * 业务页面只认导出的 Promise 结果。
 */

export type ExportResult = { ok: true; message: string } | { ok: false; message: string };

type WxLike = {
    canIUse?: (name: string) => boolean;
    setClipboardData?: (arg: { data: string; success?: () => void; fail?: (e: unknown) => void }) => void;
    getFileSystemManager?: () => {
        writeFile?: (arg: {
            filePath: string; data: string; encoding: string;
            success?: () => void; fail?: (e: unknown) => void;
        }) => void;
    };
    env?: { USER_DATA_PATH?: string };
};

function wxLike(): WxLike | null {
    const w = globalThis as Record<string, unknown>;
    return w.wx && typeof w.wx === 'object' ? w.wx as WxLike : null;
}

function firefoxSafeTextarea(text: string): boolean {
    if (typeof document === 'undefined') return false;
    try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.style.position = 'fixed';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand && document.execCommand('copy');
        document.body.removeChild(ta);
        return !!ok;
    } catch {
        return false;
    }
}

/** 导出用途：文案必须与玩家实际拿到的内容一致，不再统一写成「验收记录」。 */
export type ExportKind = 'save' | 'diagnostic';

function exportLabel(kind: ExportKind): string {
    return kind === 'save' ? '存档' : '诊断记录';
}

/** 约定文件名：存档与诊断分开，避免玩家拿到文件后分不清用途。 */
export function exportFileName(kind: ExportKind, now = Date.now()): string {
    const date = new Date(now).toISOString().slice(0, 10);
    return kind === 'save' ? `sgcity-save-${date}.txt` : `sgcity-diag-${date}.txt`;
}

/** 复制文本到剪贴板：微信优先，浏览器 HTTPS/localhost 次之，最后用 execCommand 兜底。 */
export async function copyExportText(text: string, kind: ExportKind = 'diagnostic'): Promise<ExportResult> {
    const label = exportLabel(kind);
    const wx = wxLike();
    if (wx && typeof wx.setClipboardData === 'function'
        && (!wx.canIUse || wx.canIUse('setClipboardData'))) {
        try {
            return await new Promise((resolve) => {
                wx.setClipboardData!({
                    data: text,
                    success: () => resolve({ ok: true, message: `${label}已复制，可粘贴到微信/备忘录` }),
                    fail: (e) => resolve({ ok: false, message: `复制失败：${errorText(e)}` }),
                });
            });
        } catch (e) {
            return { ok: false, message: `复制失败：${errorText(e)}` };
        }
    }
    const nav = typeof navigator === 'undefined' ? undefined : navigator;
    if (nav?.clipboard?.writeText) {
        try {
            await nav.clipboard.writeText(text);
            return { ok: true, message: `${label}已复制，可粘贴到微信/备忘录` };
        } catch {
            // 权限被拒或非安全上下文：继续走 textarea 兜底
        }
    }
    if (firefoxSafeTextarea(text)) {
        return { ok: true, message: `${label}已复制，可粘贴到微信/备忘录` };
    }
    return { ok: false, message: '当前环境不支持复制到剪贴板' };
}

/** 写平台沙盒文件：微信写到 USER_DATA_PATH，浏览器写不进去，明确报错。 */
export async function writeExportFile(text: string, filename = exportFileName('diagnostic')): Promise<ExportResult> {
    const wx = wxLike();
    if (!wx || !wx.env?.USER_DATA_PATH || typeof wx.getFileSystemManager !== 'function') {
        return { ok: false, message: '微信小游戏内才支持写本地文件' };
    }
    const fs = wx.getFileSystemManager();
    if (typeof fs?.writeFile !== 'function') {
        return { ok: false, message: '当前微信版本不支持写文件' };
    }
    const filePath = `${wx.env.USER_DATA_PATH}/${filename}`;
    return new Promise((resolve) => {
        try {
            fs.writeFile!({
                filePath, data: text, encoding: 'utf8',
                success: () => resolve({ ok: true, message: `已写入 ${filename}（本地沙盒）` }),
                fail: (e) => resolve({ ok: false, message: `写入失败：${errorText(e)}` }),
            });
        } catch (e) {
            resolve({ ok: false, message: `写入失败：${errorText(e)}` });
        }
    });
}

function errorText(e: unknown): string {
    if (e && typeof e === 'object') {
        const o = e as { errMsg?: string; message?: string };
        return o.errMsg || o.message || '未知错误';
    }
    return String(e);
}
