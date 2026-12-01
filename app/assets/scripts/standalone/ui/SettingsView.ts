import { PageParams, SgPage, PAGE_TOP } from './page';
import { button, label, Palette, rect } from '../../ui/Ui';

/**
 * 设置页（full 层）：BGM 与音效开关（写入存档）、存档信息与清缓存提示。
 */
export class SettingsView extends SgPage {
    protected render(): void {
        const content = this.beginRender('设置');
        const { session, audio } = this.params;
        const settings = session.state.settings;

        let y = PAGE_TOP;
        label(content, '音频', 28, Palette.dim, 0, y);
        y -= 70;
        this.toggle(content, y, '背景音乐', settings.bgm, () => {
            const r = session.setSetting('bgm', !settings.bgm);
            if (!r.ok) { this.failToast(r, '设置'); }
            this.render();
        });
        y -= 90;
        this.toggle(content, y, '战斗与界面音效', settings.sfx, () => {
            const r = session.setSetting('sfx', !settings.sfx);
            if (!r.ok) { this.failToast(r, '设置'); }
            this.render();
        });
        y -= 130;

        label(content, '存档', 28, Palette.dim, 0, y);
        y -= 70;
        const info = session.loadInfo;
        const source = info.source === 'new' ? '新开的档'
            : info.source === 'backup' ? '主档损坏，已从备份恢复'
                : info.migratedFrom !== undefined ? `主档（从 v${info.migratedFrom} 升级）` : '主档';
        label(content, `当前存档：${source}`, 24, info.source === 'backup' ? Palette.accent : Palette.text, 0, y);
        y -= 44;
        label(content, `最近保存：${new Date(session.state.updatedAt).toLocaleString()}`, 24, Palette.dim, 0, y);
        y -= 44;
        label(content, '注意：清除微信缓存会同时清除本地存档，进度会丢失。', 24, Palette.accent, 0, y);
        y -= 70;

        label(content, '关于', 28, Palette.dim, 0, y);
        y -= 70;
        label(content, '模拟城池大冒险 · 微信单机版', 24, Palette.text, 0, y);
        y -= 44;
        label(content, '全部数据保存在你的设备本地。', 24, Palette.dim, 0, y);
    }

    /** 开关行：左侧名称，右侧状态按钮。 */
    private toggle(parent: import('./page').Node, y: number, name: string, on: boolean, onTap: () => void): void {
        rect(parent, 690, 72, Palette.panel, 0, y);
        label(parent, name, 28, Palette.text, -280, y);
        button(parent, on ? '已开启' : '已关闭', 160, 48, 240, y, onTap, on ? Palette.heal : Palette.panelLight, 24);
    }
}
