/**
 * sg4b-5 平台导出适配：微信与小游戏环境没有 DOM，浏览器没有 wx；
 * 两条路径都要能单独测，失败要返回明确提示而不是抛异常。
 */
import { afterEach, describe, expect, it } from 'vitest';
import { copyExportText, exportFileName, writeExportFile } from '../assets/scripts/standalone/platform/export';

const g = globalThis as unknown as Record<string, unknown>;
const savedWx = g.wx;
const savedClipboard = g.navigator?.clipboard;
const savedDocument = g.document;
const noNavigator = { clipboard: undefined };

function setNavigator(value: { clipboard?: { writeText: (text: string) => Promise<void> } }): void {
    Object.defineProperty(g, 'navigator', { value, configurable: true, writable: true });
}

afterEach(() => {
    if (savedWx === undefined) delete g.wx;
    else g.wx = savedWx;
    setNavigator({ clipboard: savedClipboard as { writeText: (text: string) => Promise<void> } | undefined });
    if (savedDocument === undefined) delete g.document;
    else g.document = savedDocument;
});

describe('sg4b-5 · 本地验收记录导出', () => {
    it('微信环境走 wx.setClipboardData', async () => {
        const calls: string[] = [];
        g.wx = {
            canIUse: () => true,
            setClipboardData: (arg: { data: string; success: () => void }) => {
                calls.push(arg.data);
                arg.success();
            },
        };
        setNavigator(noNavigator);
        const r = await copyExportText('1. [move] 走到 1,11');
        expect(r.ok).toBe(true);
        expect(calls).toEqual(['1. [move] 走到 1,11']);
    });

    it('浏览器环境走 navigator.clipboard.writeText', async () => {
        const calls: string[] = [];
        delete g.wx;
        setNavigator({ clipboard: { writeText: async (text: string) => { calls.push(text); } } });
        const r = await copyExportText('报告');
        expect(r.ok).toBe(true);
        expect(calls).toEqual(['报告']);
    });

    it('没有 wx 且没有剪贴板时明确失败，不抛异常', async () => {
        delete g.wx;
        setNavigator(noNavigator);
        g.document = undefined;
        const r = await copyExportText('报告');
        expect(r.ok).toBe(false);
        expect(r.message).toContain('不支持复制');
    });

    it('微信环境写沙盒文件；浏览器环境拒绝并提示', async () => {
        const writes: string[] = [];
        g.wx = {
            env: { USER_DATA_PATH: '/data' },
            getFileSystemManager: () => ({
                writeFile: (arg: { filePath: string; data: string; encoding: string; success: () => void }) => {
                    writes.push(`${arg.filePath}:${arg.encoding}:${arg.data}`);
                    arg.success();
                },
            }),
        };
        const ok = await writeExportFile('报告');
        expect(ok.ok).toBe(true);
        expect(writes).toEqual(['/data/' + exportFileName('diagnostic') + ':utf8:报告']);

        delete g.wx;
        const fail = await writeExportFile('报告');
        expect(fail.ok).toBe(false);
        expect(fail.message).toContain('微信小游戏');
    });

    it('平台 API 抛异常也归一为失败结果', async () => {
        g.wx = {
            canIUse: () => true,
            setClipboardData: () => { throw new Error('boom'); },
        };
        const r = await copyExportText('报告');
        expect(r.ok).toBe(false);
        expect(r.message).toContain('复制失败');
    });
});
