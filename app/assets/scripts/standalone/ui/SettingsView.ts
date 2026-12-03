import { PageParams, SgPage, PAGE_TOP } from './page';
import { button, label, Palette, rect } from '../../ui/Ui';
import { copyExportText, writeExportFile } from '../platform/export';

type Section = 'audio' | 'control' | 'display' | 'access' | 'guide' | 'save' | 'about';

/**
 * 设置页（M3）：音频 / 操作 / 表现 / 辅助 / 引导 / 存档 / 关于分区，诊断默认折叠。
 * 所有改动立即落档；存档导出只读，诊断与玩家功能分离。
 */
export class SettingsView extends SgPage {
    private section: Section = 'audio';
    private exportNotice = '';
    private showDiagnostics = false;

    protected renderContent(): void {
        const content = this.beginRender('设置');
        const sections: Array<[Section, string]> = [
            ['audio', '音频'], ['control', '操作'], ['display', '表现'], ['access', '辅助'],
            ['guide', '引导'], ['save', '存档'], ['about', '关于'],
        ];
        let x = -318;
        for (const [key, text] of sections) {
            const btn = button(content, text, 98, 48, x, PAGE_TOP + 40, () => {
                this.section = key;
                this.render();
            }, this.section === key ? Palette.accent : Palette.panelLight, 19);
            this.skinNode(btn, this.section === key ? 'btn-primary' : 'btn-normal');
            x += 106;
        }
        let y = PAGE_TOP - 40;
        if (this.section === 'audio') y = this.renderAudio(content, y);
        else if (this.section === 'control') y = this.renderControl(content, y);
        else if (this.section === 'display') y = this.renderDisplay(content, y);
        else if (this.section === 'access') y = this.renderAccess(content, y);
        else if (this.section === 'guide') y = this.renderGuide(content, y);
        else if (this.section === 'save') y = this.renderSave(content, y);
        else y = this.renderAbout(content, y);
    }

    private renderAudio(parent: import('./page').Node, y0: number): number {
        const { session, audio } = this.params;
        const s = session.state.settings;
        let y = y0;
        this.toggle(parent, y, '背景音乐', s.bgm, () => {
            const r = session.setSetting('bgm', !s.bgm);
            if (!r.ok) this.failToast(r, '设置');
            audio.setEnabled(!s.bgm, s.sfx);
            this.render();
        });
        y -= 86;
        this.numRow(parent, y, `BGM 音量 ${s.bgmVolume}%`, s.bgmVolume, () => {
            const r = session.setNumericSetting('bgmVolume', (s.bgmVolume + 10) % 110);
            if (!r.ok) this.failToast(r, '设置');
            audio.setVolume(r.ok ? r.value : s.bgmVolume, s.sfxVolume);
            this.render();
        });
        y -= 86;
        this.toggle(parent, y, '界面与战斗音效', s.sfx, () => {
            const r = session.setSetting('sfx', !s.sfx);
            if (!r.ok) this.failToast(r, '设置');
            audio.setEnabled(s.bgm, !s.sfx);
            this.render();
        });
        y -= 86;
        this.numRow(parent, y, `音效音量 ${s.sfxVolume}%`, s.sfxVolume, () => {
            const r = session.setNumericSetting('sfxVolume', (s.sfxVolume + 10) % 110);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 100;
        label(parent, '切后台默认静音并暂停，回前台按原设置恢复；音频加载失败不影响操作。',
            20, Palette.dim, 0, y);
        return y - 60;
    }

    private renderControl(parent: import('./page').Node, y0: number): number {
        const s = this.params.session.state.settings;
        let y = y0;
        this.numRow(parent, y, `地图移动速度 ×${s.mapSpeed}`, s.mapSpeed, () => {
            const r = this.params.session.setNumericSetting('mapSpeed', s.mapSpeed >= 4 ? 1 : s.mapSpeed + 1);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 86;
        this.numRow(parent, y, `默认战斗倍速 ×${s.defaultBattleSpeed}`, s.defaultBattleSpeed, () => {
            const next = s.defaultBattleSpeed === 1 ? 2 : s.defaultBattleSpeed === 2 ? 4 : 1;
            const r = this.params.session.setNumericSetting('defaultBattleSpeed', next);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 86;
        this.toggle(parent, y, '技能目标选择时自动暂停', s.pauseOnTarget, () => {
            const r = this.params.session.setSetting('pauseOnTarget', !s.pauseOnTarget);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 86;
        this.toggle(parent, y, '普通强化确认', s.confirmNormalEnhance, () => {
            const r = this.params.session.setSetting('confirmNormalEnhance', !s.confirmNormalEnhance);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 100;
        label(parent, '红色/+1 以上分解、导入存档与重开始终确认，不受此偏好影响。',
            20, Palette.dim, 0, y);
        return y - 60;
    }

    private renderAccess(parent: import('./page').Node, y0: number): number {
        const s = this.params.session.state.settings;
        let y = y0;
        this.toggle(parent, y, '大字体', s.largeFont, () => {
            const r = this.params.session.setSetting('largeFont', !s.largeFont);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 86;
        this.toggle(parent, y, '颜色辅助（形状/文字标识）', s.colorAssist, () => {
            const r = this.params.session.setSetting('colorAssist', !s.colorAssist);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 100;
        label(parent, '资质与套装始终以文字显示，颜色不是唯一反馈。',
            20, Palette.dim, 0, y);
        return y - 60;
    }

    /** 表现分区（M3-5）：战斗与界面的显示偏好。 */
    private renderDisplay(parent: import('./page').Node, y0: number): number {
        const s = this.params.session.state.settings;
        let y = y0;
        this.toggle(parent, y, '伤害飘字', s.damageNumbers, () => {
            const r = this.params.session.setSetting('damageNumbers', !s.damageNumbers);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 86;
        this.toggle(parent, y, '受击震动', s.shake, () => {
            const r = this.params.session.setSetting('shake', !s.shake);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 86;
        this.toggle(parent, y, '减少动态效果', s.reduceMotion, () => {
            const r = this.params.session.setSetting('reduceMotion', !s.reduceMotion);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 100;
        label(parent, '设备不支持震动时该项置灰；减少动态效果会关掉飘字位移与镜头跟随动画。',
            20, Palette.dim, 0, y);
        return y - 60;
    }

    /** 引导分区（M3-5 + §6）：查看引导进度，可重新开始。 */
    private renderGuide(parent: import('./page').Node, y0: number): number {
        const { session } = this.params;
        const s = session.state.settings;
        let y = y0;
        this.toggle(parent, y, '允许重看新手引导', s.resettableGuide, () => {
            const r = session.setSetting('resettableGuide', !s.resettableGuide);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 86;
        const progress = session.getGuideProgress();
        rect(parent, 690, 84, Palette.panel, 0, y);
        label(parent, `引导进度 ${progress.done}/${progress.total} 步`, 24, Palette.gold, -320, y + 18);
        label(parent, progress.pending.length > 0
            ? `还没触发：${progress.pending.join('、')}`
            : '全部步骤都已触发。', 20, Palette.dim, -320, y - 18);
        y -= 110;
        const resetBtn = button(parent, '重新开始新手引导', 320, 52, 0, y, () => {
            if (!s.resettableGuide) {
                this.failToast({ ok: false, message: '「允许重看新手引导」已关闭' }, '重置引导');
                return;
            }
            const r = session.resetGuide();
            this.exportNotice = r.ok ? '已重置新手引导：下次进入对应页面会重新提示。' : `重置失败：${r.message}`;
            this.render();
        }, s.resettableGuide ? Palette.accent : Palette.dim, 22);
        this.skinNode(resetBtn, s.resettableGuide ? 'btn-primary' : 'btn-normal');
        y -= 76;
        label(parent, '重置只清引导进度，不影响武将、装备、地图与试炼进度。', 20, Palette.dim, 0, y);
        return y - 60;
    }

    private renderSave(parent: import('./page').Node, y0: number): number {
        const { session } = this.params;
        let y = y0;
        const info = session.loadInfo;
        const source = info.source === 'new' ? '新档'
            : info.source === 'backup' ? '主档损坏，已从备份恢复'
                : info.migratedFrom !== undefined ? `主档（v${info.migratedFrom} → v4）` : '主档';
        rect(parent, 690, 122, Palette.panel, 0, y);
        label(parent, `存档版本 v4 · ${source}`, 23, Palette.text, -320, y + 36);
        label(parent, `存档 ID ${session.state.saveId} · 武将 ${Object.keys(session.state.heroes).length} 名`,
            21, Palette.dim, -320, y);
        label(parent, `最近保存 ${new Date(session.state.updatedAt).toLocaleString()}`, 21, Palette.dim, -320, y - 36);
        y -= 152;

        const saveBtn = button(parent, '手动保存', 200, 50, -220, y, () => {
            const ok = session.flush();
            this.exportNotice = ok ? '已保存到本地。' : '保存失败：请检查设备存储空间！';
            this.render();
        }, Palette.panelLight, 22);
        this.skinNode(saveBtn, 'btn-normal');
        const exportBtn = button(parent, '导出存档', 200, 50, 0, y, () => {
            const text = session.exportSaveText();
            void copyExportText(text).then((r) => { this.exportNotice = r.message; this.render(); });
        }, Palette.accent, 22);
        this.skinNode(exportBtn, 'btn-primary');
        const fileBtn = button(parent, '写入文件', 200, 50, 220, y, () => {
            const text = session.exportSaveText();
            void writeExportFile(text).then((r) => { this.exportNotice = r.message; this.render(); });
        }, Palette.panelLight, 22);
        this.skinNode(fileBtn, 'btn-normal');
        y -= 76;
        const backup = session.getBackupPreview();
        label(parent, backup ? `备份：${backup.saveId} · 武将 ${backup.heroCount} · ${new Date(backup.updatedAt).toLocaleString()}` : '备份：暂无可用备份',
            20, Palette.dim, -320, y);
        y -= 46;
        const restoreBtn = button(parent, '从备份恢复', 200, 50, -220, y, () => {
            if (!window.confirm('确认用备份覆盖当前存档？当前档会先自动备份一次。')) return;
            const r = session.restoreBackup();
            this.exportNotice = r.ok ? '已从备份恢复。' : `恢复失败：${r.message}`;
            this.render();
        }, Palette.panelLight, 21);
        const importBtn = button(parent, '导入存档', 200, 50, 0, y, () => {
            void copyExportText(session.exportSaveText()).then((r) => {
                this.exportNotice = r.ok ? '请先复制存档文本，再粘贴到导入框确认覆盖。' : r.message;
                this.render();
            });
        }, Palette.panelLight, 21);
        const restartBtn = button(parent, '安全重开', 200, 50, 220, y, () => {
            if (!window.confirm('危险操作：武将、装备、地图与试炼进度将重置，音频设置可保留；重开前会保留一份备份。确认继续？')) return;
            if (!window.confirm('再次确认：真的要重新开始吗？')) return;
            const r = session.restartGame();
            this.exportNotice = r.ok ? '已保存备份并重新开始。' : `重开失败：${r.message}`;
            this.render();
        }, Palette.panelLight, 21);
        this.skinNode(restoreBtn, 'btn-normal');
        this.skinNode(importBtn, 'btn-normal');
        this.skinNode(restartBtn, 'btn-normal');
        y -= 76;
        label(parent, '导入存档与恢复备份会先显示摘要并由你确认；失败时当前存档保持不变。',
            20, Palette.dim, 0, y);
        y -= 40;
        label(parent, '⚠ 清除微信缓存会同时清除本地存档。导出存档不能替代自动备份。',
            20, Palette.accent, 0, y);
        y -= 56;
        if (this.exportNotice) { label(parent, this.exportNotice, 21, Palette.heal, 0, y); y -= 50; }

        const diagBtn = button(parent, this.showDiagnostics ? '收起验收记录' : '验收记录', 320, 46, 0, y, () => {
            this.showDiagnostics = !this.showDiagnostics;
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(diagBtn, 'btn-normal');
        y -= 56;
        if (this.showDiagnostics) {
            button(parent, '复制验收记录', 300, 46, -160, y, () => {
                void copyExportText(session.serializeGridLogReport()).then((r) => {
                    this.exportNotice = r.message; this.render();
                });
            }, Palette.panelLight, 20);
            button(parent, '写入验收文件', 300, 46, 160, y, () => {
                void writeExportFile(session.serializeGridLogReport()).then((r) => {
                    this.exportNotice = r.message; this.render();
                });
            }, Palette.panelLight, 20);
            y -= 60;
        }
        return y;
    }

    private renderAbout(parent: import('./page').Node, y0: number): number {
        let y = y0;
        for (const line of [
            '模拟城池大冒险 · 微信单机版',
            '全部数据本地保存，无账号、无广告、无隐藏上传。',
            '城主可在酒馆招募、编队、探索、打造，并挑战试炼塔。',
            '素材许可与版本说明见随包文档。',
        ]) {
            label(parent, line, 22, Palette.text, 0, y);
            y -= 50;
        }
        return y;
    }

    private toggle(parent: import('./page').Node, y: number, name: string, on: boolean, onTap: () => void): void {
        rect(parent, 690, 74, Palette.panel, 0, y);
        label(parent, name, 26, Palette.text, -280, y);
        const btn = button(parent, on ? '已开启' : '已关闭', 150, 46, 240, y, onTap, on ? Palette.heal : Palette.panelLight, 22);
        this.skinNode(btn, 'btn-normal');
    }

    private numRow(parent: import('./page').Node, y: number, text: string, _value: number, onTap: () => void): void {
        rect(parent, 690, 74, Palette.panel, 0, y);
        label(parent, text, 25, Palette.text, -280, y);
        const btn = button(parent, '调整', 150, 46, 240, y, onTap, Palette.panelLight, 22);
        this.skinNode(btn, 'btn-normal');
    }
}

export type { PageParams };
