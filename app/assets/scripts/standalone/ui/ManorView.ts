import { Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { button, label, labelLeft, Palette, rect } from '../../ui/Ui';
import { buildingUpgradeModel, buildingUpgradeRow } from './building';
import { resourceName } from './components';
import { wrapText } from './layout';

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
        y -= 126;
        const summary = rect(content, 690, 92, Palette.panelLight, 0, y);
        this.skinNode(summary, 'panel-main');
        labelLeft(content, `庄园 Lv.${view.level} · 工人 ${view.totalWorkers}/${view.maxWorkers}`, 420, 30,
            Palette.gold, -300, y + 22);
        labelLeft(content, `离线收益上限 ${Math.round(view.offlineCapSeconds / 3600)} 小时 · 草药保障线不占工人`, 560, 20,
            Palette.dim, -300, y - 22);
        y -= 126;

        if (this.notice) {
            labelLeft(content, this.notice, 620, 21, Palette.heal, -320, y);
            y -= 48;
        }

        for (const line of view.lines) {
            const card = rect(content, 690, 104, Palette.panel, 0, y);
            this.skinNode(card, 'panel-main');
            // 产线名左对齐并给固定宽度：原来居中标签，长名字从左侧被切掉。
            labelLeft(content, `${line.name} · ${line.workers} 人 · ${line.perHourQuarters / 4}/小时`, 460, 22,
                line.guarantee ? Palette.heal : Palette.text, -320, y + 26);
            labelLeft(content, `库存 ${line.stock}/${line.capacity}${line.hoursToCap !== null ? ` · 满仓约 ${line.hoursToCap} 小时` : ' · 已满仓或停产'}`,
                460, 19, Palette.dim, -320, y);
            if (!line.guarantee) {
                const minus = button(content, '−', 60, 48, 160, y - 32, () => {
                    const next = { ...session.state.manor.workers };
                    next[line.key] = Math.max(0, (next[line.key] ?? 0) - 1);
                    const r = session.assignManorWorkers(next);
                    this.notice = r.ok ? `已调整分配，结算所得 ${gainText(r.value.gained)}` : `调整失败：${r.message}`;
                    this.render();
                }, Palette.panelLight, 24);
                const plus = button(content, '+', 60, 48, 250, y - 32, () => {
                    const next = { ...session.state.manor.workers };
                    next[line.key] = (next[line.key] ?? 0) + 1;
                    const r = session.assignManorWorkers(next);
                    this.notice = r.ok ? `已调整分配，结算所得 ${gainText(r.value.gained)}` : `调整失败：${r.message}`;
                    this.render();
                }, Palette.panelLight, 24);
                this.skinNode(minus, 'btn-normal');
                this.skinNode(plus, 'btn-normal');
            } else {
                label(content, '固定保障', 20, Palette.heal, 210, y - 30);
            }
            y -= 116;
        }

        // 升级预览很长（产量 + 容量清单）：折两行，别被 SHRINK 压到 6 号字。
        wrapText(view.upgradePreview, 31).slice(0, 2).forEach((line, i) => {
            labelLeft(content, line, 620, 19, Palette.dim, -320, y - i * 26);
        });
        y -= 74;
        const collect = button(content, '领取城池产出', 300, 52, -160, y, () => {
            const r = session.collectProduction();
            this.notice = r.ok ? `结算 ${r.value.elapsedSeconds} 秒，获得 ${gainText(r.value.gained)}` : `领取失败：${r.message}`;
            this.render();
        }, Palette.accent, 22);
        this.skinNode(collect, 'btn-primary');
    }
}
