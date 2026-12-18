import { PageParams, SgPage, PAGE_TOP } from './page';
import { button, FontSize, label, labelLeft, Palette, rect } from '../../ui/Ui';
import { getThemeMode, setThemeMode, themeModeLabel, type ThemeMode } from '../../ui/framework/Theme';
import { Ink, inkPanel, inkTab } from './inkstyle';
import { textField, type TextFieldHandle } from './components';
import type { SavePreview } from '../domain';
import type { Result } from '../domain';
import { copyExportText, exportFileName, writeExportFile } from '../platform/export';

type Section = 'general' | 'assist' | 'save';

/**
 * 设置页（M3）：合并为 3 个清晰暖墨分区（常规 / 辅助与引导 / 存档与关于），
 * 所有改动立即落档；存档导出只读，诊断与玩家功能分离。
 */
export class SettingsView extends SgPage {
    private section: Section = 'general';
    private exportNotice = '';
    private showDiagnostics = false;
    /** 导入文本不进存档，只在当前会话内暂存；取消 / 重画都不能改动主档。 */
    private importText = '';
    private importPreview: Result<SavePreview> | null = null;
    private importField: TextFieldHandle | null = null;
    private importArmed = false;
    private dangerArmed: 'restore' | 'restart' | null = null;

    protected renderContent(): void {
        const content = this.beginInkRender('设置', 'bg-city-round4');
        const sections: Array<[Section, string]> = [
            ['general', '常规设置'], ['assist', '辅助与引导'], ['save', '存档与关于'],
        ];
        sections.forEach(([key, text], i) => {
            inkTab(content, text, this.section === key, 218, 54, (i - 1) * 234, PAGE_TOP + 36, () => {
                this.section = key;
                this.scrollToTop();
                this.render();
            }, 22);
        });
        let y = PAGE_TOP - 44;
        if (this.params.session.state.settings.largeFont) {
            label(content, '大字体已开启：界面按放大字号重排', FontSize.S, Palette.heal, 0, PAGE_TOP - 16);
            y -= 28;
        }
        if (this.section === 'general') {
            labelLeft(content, '外观与主题', 640, 22, Ink.gold, -320, y);
            y = this.renderTheme(content, y - 50);
            labelLeft(content, '音频', 640, 22, Ink.gold, -320, y);
            y = this.renderAudio(content, y - 50);
            labelLeft(content, '操作', 640, 22, Ink.gold, -320, y);
            y = this.renderControl(content, y - 50);
            labelLeft(content, '表现', 640, 22, Ink.gold, -320, y);
            y = this.renderDisplay(content, y - 50);
        } else if (this.section === 'assist') {
            labelLeft(content, '辅助显示', 640, 22, Ink.gold, -320, y);
            y = this.renderAccess(content, y - 50);
            labelLeft(content, '新手指引', 640, 22, Ink.gold, -320, y);
            y = this.renderGuide(content, y - 50);
        } else {
            y = this.renderSave(content, y - 10);
            y = this.renderAbout(content, y - 40);
        }
        void inkPanel;
    }

    private renderTheme(parent: import('./page').Node, y0: number): number {
        const mode = getThemeMode();
        const order: ThemeMode[] = ['auto', 'light', 'dark'];
        const card = rect(parent, 690, 74, Palette.panel, 0, y0);
        this.skinNode(card, 'panel-main');
        labelLeft(parent, '界面主题', 200, 24, Palette.text, -320, y0);
        const btn = button(parent, themeModeLabel(mode), 280, 48, 180, y0, () => {
            const next = order[(order.indexOf(mode) + 1) % order.length];
            setThemeMode(next);
            this.render();
        }, Palette.panelLight, 20);
        this.skinNode(btn, 'btn-normal');
        labelLeft(parent, '默认跟随微信系统明暗自动切换，也可在此手动锁定浅色或深色。',
            640, 19, Palette.dim, -320, y0 - 54);
        return y0 - 102;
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
        this.numRow(parent, y, `地图移动速度 ×${s.mapSpeed}（长按寻路触发）`, s.mapSpeed, () => {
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
        this.toggle(parent, y, '减少动态效果', s.reduceMotion, () => {
            const r = this.params.session.setSetting('reduceMotion', !s.reduceMotion);
            if (!r.ok) this.failToast(r, '设置');
            this.render();
        });
        y -= 100;
        label(parent, '减少动态效果会关闭飘字位移与城池环境动效。',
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
        labelLeft(parent, `引导进度 ${progress.done}/${progress.total} 步`, 640, 24, Palette.gold, -320, y + 18);
        labelLeft(parent, progress.pending.length > 0
            ? `还有 ${progress.pending.length} 步待触发`
            : '全部步骤都已触发。', 640, 20, Palette.dim, -320, y - 18);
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
                : info.migratedFrom !== undefined ? `主档（v${info.migratedFrom} → v${session.state.saveVersion}）` : '主档';
        rect(parent, 690, 122, Palette.panel, 0, y);
        labelLeft(parent, `存档版本 v${session.state.saveVersion} · ${source}`, 640, FontSize.H3, Palette.text, -320, y + 36);
        labelLeft(parent, `存档 ID ${session.state.saveId} · 武将 ${Object.keys(session.state.heroes).length} 名`, 640, FontSize.S, Palette.dim, -320, y);
        labelLeft(parent, `最近保存 ${new Date(session.state.updatedAt).toLocaleString()}`, 640, FontSize.S, Palette.dim, -320, y - 36);
        y -= 152;

        const saveBtn = button(parent, '手动保存', 200, 50, -220, y, () => {
            const ok = session.flush();
            this.exportNotice = ok ? '已保存到本地。' : '保存失败：请检查设备存储空间！';
            this.render();
        }, Palette.panelLight, FontSize.H3);
        this.skinNode(saveBtn, 'btn-normal');
        const exportBtn = button(parent, '导出存档', 200, 50, 0, y, () => {
            const text = session.exportSaveText();
            void copyExportText(text, 'save').then((r) => { this.exportNotice = r.message; this.render(); });
        }, Palette.accent, FontSize.H3);
        this.skinNode(exportBtn, 'btn-primary');
        const fileBtn = button(parent, '写入存档文件', 200, 50, 220, y, () => {
            const text = session.exportSaveText();
            void writeExportFile(text, exportFileName('save')).then((r) => { this.exportNotice = r.message; this.render(); });
        }, Palette.panelLight, FontSize.H3);
        this.skinNode(fileBtn, 'btn-normal');
        y -= 76;

        // F-08/F-09/F-14：粘贴 → 校验 → 摘要 → 二次确认 → 自动备份 → 覆盖。
        labelLeft(parent, '导入存档（粘贴文本，不覆盖当前档直到确认）', 690, FontSize.H3,
            Palette.gold, -345, y);
        y -= 46;
        this.importField = textField(parent, {
            name: 'save-import', y, width: 690, height: 200, multiline: true,
            placeholder: '在这里粘贴导出的存档文本（支持换行与长文本）',
            value: this.importText,
            maxLength: 200000,
            onChange: (value) => {
                this.importText = value;
                this.importPreview = null;
                this.importArmed = false;
            },
        });
        y -= 126;
        const checkBtn = button(parent, '检查存档', 200, 48, -220, y, () => {
            const text = this.importField?.value() ?? this.importText;
            this.importText = text;
            this.importPreview = session.previewImportSave(text);
            this.importArmed = false;
            this.render();
        }, Palette.panelLight, FontSize.H3);
        this.skinNode(checkBtn, 'btn-normal');
        const cancelBtn = button(parent, '清空取消', 200, 48, 0, y, () => {
            this.importText = '';
            this.importPreview = null;
            this.importArmed = false;
            this.exportNotice = '已取消导入：当前存档未改动。';
            this.render();
        }, Palette.panelLight, FontSize.H3);
        this.skinNode(cancelBtn, 'btn-normal');
        const confirmImport = button(parent, this.importArmed ? '再次点击确认覆盖' : '确认覆盖导入', 200, 48, 220, y, () => {
            const preview = this.importPreview;
            if (!preview || !preview.ok) {
                this.exportNotice = '请先检查存档，确认摘要无误后再导入。';
                this.render();
                return;
            }
            if (!this.importArmed) {
                this.importArmed = true;
                this.exportNotice = '导入会先自动备份当前档；再次点击才真正覆盖。';
                this.render();
                return;
            }
            const r = session.importSave(this.importText);
            if (!r.ok) {
                this.exportNotice = `导入失败：${r.message}；当前存档未覆盖。`;
                this.importArmed = false;
            } else {
                this.exportNotice = '导入完成：当前档已覆盖，导入前进度已存入备份。';
                this.importText = '';
                this.importPreview = null;
                this.importArmed = false;
            }
            this.render();
        }, Palette.vermilion, FontSize.H3);
        this.skinNode(confirmImport, this.importPreview?.ok ? 'btn-primary' : 'btn-disabled');
        y -= 70;
        if (this.importPreview) {
            if (!this.importPreview.ok) {
                labelLeft(parent, `校验失败：${this.importPreview.message}`, 690, FontSize.S,
                    Palette.hpEnemy, -345, y);
            } else {
                const p = this.importPreview.value;
                const migration = p.migratedFrom !== undefined
                    ? `；将从 v${p.migratedFrom} 迁移到 v${p.saveVersion}` : '';
                labelLeft(parent, `摘要：v${p.saveVersion}${migration} · 武将 ${p.heroCount} · 装备 ${p.itemCount}`,
                    690, FontSize.S, Palette.text, -345, y);
                y -= 30;
                labelLeft(parent, `地图首通 ${p.mapClearedCount} · 塔 ${p.towerMaxCleared} 层 · 存档 ID ${p.saveId}`,
                    690, FontSize.S, Palette.dim, -345, y);
            }
            y -= 50;
        }

        const backup = session.getBackupPreview();
        labelLeft(parent, backup
            ? `备份：${backup.saveId} · 武将 ${backup.heroCount} · ${new Date(backup.updatedAt).toLocaleString()}`
            : '备份：暂无可用备份', 690, FontSize.S, Palette.dim, -345, y);
        y -= 56;
        const restoreBtn = button(parent, this.dangerArmed === 'restore' ? '再次确认恢复' : '从备份恢复', 200, 50, -220, y, () => {
            if (this.dangerArmed !== 'restore') {
                this.dangerArmed = 'restore';
                this.exportNotice = '恢复会用备份覆盖当前进度；再次点击确认。';
                this.render();
                return;
            }
            this.dangerArmed = null;
            const r = session.restoreBackup();
            this.exportNotice = r.ok ? '已从备份恢复。' : `恢复失败：${r.message}`;
            this.render();
        }, Palette.panelLight, FontSize.H3);
        const restartBtn = button(parent, this.dangerArmed === 'restart' ? '再次确认重开' : '安全重开', 200, 50, 220, y, () => {
            if (this.dangerArmed !== 'restart') {
                this.dangerArmed = 'restart';
                this.exportNotice = '重开会重置进度并保留备份；再次点击确认。';
                this.render();
                return;
            }
            this.dangerArmed = null;
            const r = session.restartGame();
            this.exportNotice = r.ok ? '已保存备份并重新开始。' : `重开失败：${r.message}`;
            this.render();
        }, Palette.panelLight, FontSize.H3);
        this.skinNode(restoreBtn, 'btn-normal');
        this.skinNode(restartBtn, 'btn-normal');
        y -= 76;
        labelLeft(parent, '导入存档与恢复备份会先显示摘要并由你确认；失败时当前存档保持不变。',
            690, FontSize.S, Palette.dim, -345, y);
        y -= 34;
        labelLeft(parent, '⚠ 清除微信缓存会同时清除本地存档。导出存档不能替代自动备份。',
            690, FontSize.S, Palette.accent, -345, y);
        y -= 46;
        if (this.exportNotice) {
            labelLeft(parent, this.exportNotice, 690, FontSize.S, Palette.heal, -345, y);
            y -= 42;
        }

        const diagBtn = button(parent, this.showDiagnostics ? '收起诊断记录' : '诊断记录', 320, 46, 0, y, () => {
            this.showDiagnostics = !this.showDiagnostics;
            this.render();
        }, Palette.panelLight, FontSize.S);
        this.skinNode(diagBtn, 'btn-normal');
        y -= 56;
        if (this.showDiagnostics) {
            const diagCopy = button(parent, '复制诊断记录', 300, 46, -160, y, () => {
                void copyExportText(session.serializeGridLogReport(), 'diagnostic').then((r) => {
                    this.exportNotice = r.message; this.render();
                });
            }, Palette.panelLight, FontSize.S);
            const diagFile = button(parent, '写入诊断文件', 300, 46, 160, y, () => {
                void writeExportFile(session.serializeGridLogReport(), exportFileName('diagnostic')).then((r) => {
                    this.exportNotice = r.message; this.render();
                });
            }, Palette.panelLight, FontSize.S);
            this.skinNode(diagCopy, 'btn-normal');
            this.skinNode(diagFile, 'btn-normal');
            y -= 60;
        }
        return y;
    }

    private renderAbout(parent: import('./page').Node, y0: number): number {
        let y = y0;
        for (const line of [
            '三国模拟城池 · 微信单机版',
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
        labelLeft(parent, name, 470, 26, Palette.text, -320, y);
        const btn = button(parent, on ? '已开启' : '已关闭', 150, 46, 240, y, onTap, on ? Palette.heal : Palette.panelLight, 22);
        this.skinNode(btn, 'btn-normal');
    }

    private numRow(parent: import('./page').Node, y: number, text: string, _value: number, onTap: () => void): void {
        rect(parent, 690, 74, Palette.panel, 0, y);
        labelLeft(parent, text, 470, 25, Palette.text, -320, y);
        const btn = button(parent, '调整', 150, 46, 240, y, onTap, Palette.panelLight, 22);
        this.skinNode(btn, 'btn-normal');
    }
}

export type { PageParams };
