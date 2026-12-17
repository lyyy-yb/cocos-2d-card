import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, chip, labelLeft, Palette, rect, roundRect } from '../../ui/Ui';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { resourceName } from './components';
import { cardLines } from './layout';

/**
 * 资源结算清单：中文名 + 数量。
 *
 * <p>原来直接把 JSON 甩给玩家（silver:36 这种），看不懂也不知道收了什么。
 */
export function gainText(gained: Record<string, number | undefined>): string {
    const parts = Object.entries(gained)
        .filter(([, v]) => (v ?? 0) > 0)
        .map(([k, v]) => `${resourceName(k)} +${v}`);
    return parts.length > 0 ? parts.join(' · ') : '无产出';
}

/** 庄园页（P3-4）：生产线、工人分配与离线结算口径。 */
export class ManorView extends SgPage {
    private notice = '';

    protected renderContent(): void {
        const content = this.beginRender('庄园', 'bg-manor-interior');
        const { session } = this.params;
        const view = session.getManorView();
        let y = PAGE_TOP;
        // 升级入口进建筑页（§4.1.2：成本与产量不在主页面铺开）。
        buildingUpgradeRow(content, buildingUpgradeModel(this.params.config, session.state.buildings, 'manor'), {
            y,
            skin: (n, name) => this.skinNode(n, name),
            onUpgrade: () => {
                const r = session.upgradeBuilding('manor');
                if (!r.ok) this.failToast(r, '升级');
                this.render();
            },
        });
        y -= 120;
        const summary = rect(content, 690, 96, Palette.panelLight, 0, y);
        this.skinNode(summary, 'panel-main');
        const idle = Math.max(0, view.maxWorkers - view.totalWorkers);
        labelLeft(content, `庄园 Lv.${view.level} · 工人 ${view.totalWorkers}/${view.maxWorkers}`, 390, 28,
            Palette.gold, -316, y + 22);
        if (idle > 0) {
            chip(content, `空闲 ${idle} 人可分配`, 228, y + 22, {
                color: Palette.panel, textColor: Palette.heal, size: 18, width: 176,
            });
        }
        labelLeft(content, `离线收益上限 ${Math.round(view.offlineCapSeconds / 3600)} 小时 · 草药保障线不占工人`, 620, 19,
            Palette.dim, -316, y - 22);
        y -= 126;

        if (this.notice) {
            labelLeft(content, this.notice, 620, 21, Palette.heal, -320, y);
            y -= 48;
        }

        for (const line of view.lines) {
            const card = rect(content, 690, 114, Palette.panel, 0, y);
            this.skinNode(card, 'panel-main');
            const ratio = line.capacity > 0 ? Math.min(1, line.stock / line.capacity) : 0;
            const full = ratio >= 0.99;
            labelLeft(content, `${line.name} · ${line.workers} 人 · ${line.perHourQuarters / 4}/小时`, 420, 22,
                line.guarantee ? Palette.heal : Palette.text, -320, y + 32);
            labelLeft(content, `库存 ${line.stock}/${line.capacity}${line.hoursToCap !== null ? ` · 满仓约 ${line.hoursToCap} 小时` : ' · 已满仓或停产'}`,
                420, 18, full ? Palette.gold : Palette.dim, -320, y + 2);
            // 库存进度条：淡青底槽 + 竹翠进度（满仓转暖金提醒领取）。
            const trackW = 410;
            roundRect(content, trackW, 10, 5, Palette.ink, -320 + trackW / 2, y - 28, `stock-track:${line.key}`);
            if (ratio > 0) {
                const fillW = Math.max(12, Math.round(trackW * ratio));
                roundRect(content, fillW, 10, 5, full ? Palette.gold : Palette.heal,
                    -320 + fillW / 2, y - 28, `stock-fill:${line.key}`);
            }
            if (!line.guarantee) {
                const minus = button(content, '−', 88, 48, 174, y, () => {
                    const next = { ...session.state.manor.workers };
                    next[line.key] = Math.max(0, (next[line.key] ?? 0) - 1);
                    const r = session.assignManorWorkers(next);
                    this.notice = r.ok ? `已调整分配，结算所得 ${gainText(r.value.gained)}` : `调整失败：${r.message}`;
                    this.render();
                }, Palette.panelLight, 24);
                const plus = button(content, '+', 88, 48, 276, y, () => {
                    const next = { ...session.state.manor.workers };
                    next[line.key] = (next[line.key] ?? 0) + 1;
                    const r = session.assignManorWorkers(next);
                    this.notice = r.ok ? `已调整分配，结算所得 ${gainText(r.value.gained)}` : `调整失败：${r.message}`;
                    this.render();
                }, Palette.panelLight, 24);
                this.skinNode(minus, 'btn-normal');
                this.skinNode(plus, 'btn-normal');
            } else {
                chip(content, '固定保障', 225, y, {
                    color: Palette.ink, textColor: Palette.heal, size: 19, width: 120,
                });
            }
            y -= 126;
        }

        // 升级预览完整展示，不再 slice(0, 2) 截断尾部资源。
        const previewLines = cardLines(view.upgradePreview, 656, 19);
        previewLines.forEach((line, i) => {
            labelLeft(content, line, 656, 19, Palette.dim, -328, y - i * 26);
        });
        y -= Math.max(2, previewLines.length) * 26 + 34;
        const collect = button(content, '领取城池产出', 360, 54, 0, y, () => {
            const r = session.collectProduction();
            this.notice = r.ok ? `结算 ${r.value.elapsedSeconds} 秒，获得 ${gainText(r.value.gained)}` : `领取失败：${r.message}`;
            this.render();
        }, Palette.accent, 22);
        this.skinNode(collect, 'btn-primary');
    }
}
