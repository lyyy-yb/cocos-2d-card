import { Label, Node } from 'cc';
import { PageParams, SgPage, renderResources } from './page';
import { pageSize } from './kit';
import { button, clear, label, make, Palette, rect } from '../../ui/Ui';

/**
 * 城池主页（main 层）：全景背景、资源栏、四建筑（等级、效果、升级）、领取产出、功能入口。
 *
 * <p>结构分“骨架”和“内容”两层：背景、标题、资源栏、入口只建一次；建筑区与产出提示放在
 * 内容容器里，每次刷新只重画内容。换肤素材是异步到位的，骨架只建一次才不会叠多层背景。
 */
export class CityView extends SgPage {
    private result: Label | null = null;
    /** 城池页自己搭骨架（main 层没有标题栏/返回），与基类的 full 层骨架是两套，所以标志位分开命名。 */
    private cityChrome = false;

    protected render(): void {
        const { w, h } = pageSize(this.root);
        if (!this.cityChrome) {
            this.buildChrome(w, h);
            this.cityChrome = true;
        }
        if (!this.content) {
            this.content = make('content', this.root, w, h);
        } else {
            clear(this.content);
        }
        this.result = label(this.content, '', 24, Palette.heal, 0, 455);
        this.renderBuildings(this.content);
        this.renderResources();
    }

    /** 骨架：底色、背景图、标题、功能区入口。只建一次。 */
    private buildChrome(w: number, h: number): void {
        // main 层没有 UIManager 托管的垫底（那是 full 层的），自己铺底；背景图叠在底色上
        const bg = rect(this.root, w, h, Palette.bg, 0, 0, 'bg');
        this.applySafeArea(96, 16);
        // 求存期用暗色的野地/关隘底，城池主界面用城池全景
        this.skin.onto(bg, 'bg-city');

        const title = make('title', this.root, 690, 64, 0, 605);
        rect(title, 690, 64, Palette.panel);
        this.skin.onto(title, 'title-bar');
        label(title, '模拟城池大冒险', 38, Palette.gold, 0, 0);

        const nav = this.params.nav;
        const entries: Array<[string, string, () => void]> = [
            ['探索', '出兵征战', () => nav.openExpedition()],
            ['试炼塔', '翻格挑战', () => nav.openTower()],
            ['仓库', '资源与蓝图', () => nav.openWarehouse()],
            ['庄园', '生产线与工人', () => nav.openManor()],
            ['酒馆', '招募武将', () => nav.openTavern()],
            ['编队', '上阵与装备', () => nav.openFormation()],
            ['工坊', '锻造强化', () => nav.openWorkshop()],
            ['任务', '目标与图鉴', () => nav.openQuests()],
            ['恢复', '伤兵与草药', () => nav.openRecover()],
            ['设置', '音频与存档', () => nav.openSettings()],
        ];
        entries.forEach(([name, tip, open], i) => {
            const row = Math.floor(i / 3);
            const x = -230 + (i % 3) * 230;
            const y = 385 - row * 85;
            const cell = rect(this.root, 210, 80, Palette.panel, x, y, `nav:${name}`);
            this.skin.onto(cell, 'panel-main');
            label(cell, name, 28, Palette.text, 0, 14);
            label(cell, tip, 18, Palette.dim, 0, -16);
            if (name === '恢复' && this.woundedCount() > 0) {
                // 有重伤就点一个红点：不点的话玩家想不到要进这一页
                const dot = rect(cell, 22, 22, Palette.accent, 88, 26, 'red-dot');
                this.skin.onto(dot, 'red-dot');
            }
            cell.on(Node.EventType.TOUCH_END, (e) => {
                e.propagationStopped = true;
                this.params.audio.sfx('click');
                open();
            });
        });
    }

    /** 资源栏：五种资源横排。 */
    private renderResources(): void {
        let bar = this.root.getChildByName('res-bar');
        if (!bar) {
            bar = make('res-bar', this.root, 690, 56, 0, 540);
            rect(bar, 690, 56, Palette.panel);
            this.skin.onto(bar, 'hud-bar');
        }
        clear(bar);
        // 这里原来还有一个「食物」小标签压在第一项「银两」上：资源行本身已经写了名称，去掉
        renderResources(bar, -6, this.params.session, 22, 112, -290);
    }

    /** 建筑区 + 领取产出。 */
    private renderBuildings(parent: Node): void {
        const { session, config } = this.params;
        const heroes = Object.values(session.state.heroes);
        const firstMap = config.maps.slice().sort((a, b) => a.order - b.order)[0];
        const step = !session.state.maps[firstMap?.id ?? '']?.firstCleared
            ? '下一步：编队后出征，击败涿郡近郊·张角'
            : !session.getTowerView().unlocked
                ? '主线已通，前往任务页领取目标奖励'
                : session.state.tower.maxCleared === 0
                    ? '下一步：进入试炼塔，挑战第 1 层'
                    : heroes.some((hero) => (hero.injured ?? 0) > 0)
                        ? '有伤兵：先到恢复页用草药治疗'
                        : '继续推图或扫荡试炼塔，打造更强阵容';
        label(parent, step, 24, Palette.heal, 0, 245);
        const names: Record<string, string> = { manor: '庄园', tavern: '酒馆', workshop: '工坊', warehouse: '仓库' };
        let y = 195;
        for (const b of config.buildings) {
            const level = session.state.buildings[b.id];
            const rowNode = make(`b:${b.id}`, parent, 690, 104, 0, y);
            rect(rowNode, 690, 104, Palette.panel);
            this.skin.onto(rowNode, 'panel-main');
            label(rowNode, `${names[b.id] ?? b.id}`, 28, Palette.gold, -250, 26);
            label(rowNode, `Lv ${level}`, 26, Palette.text, -250, -10);
            const next = b.levels[level]; // levels[level] = 下一级（level 从 1 起，levels[0] 是 1 级的数值）
            if (next) {
                const cost = Object.entries(next.cost).map(([k, v]) => `${kName(k)} ${v}`).join('  ') || '免费';
                label(rowNode, `升级：${cost}`, 22, Palette.dim, 30, 26);
                const prod = Object.entries(next.productionPerHour).map(([k, v]) => `${kName(k)} +${v}/时`).join(' ');
                const capEntries = Object.entries(next.capacity);
                const cap = capEntries.length > 1
                    ? `${kName(capEntries[0][0])} ${capEntries[0][1]} 等 ${capEntries.length} 项`
                    : capEntries.map(([k, v]) => `${kName(k)} ${v}`).join(' ');
                const effect = next.productionPerHour && Object.keys(next.productionPerHour).length > 0 ? prod
                    : (Object.keys(next.capacity).length > 0 ? `容量 ${cap}` : `品质 ${next.forgeQuality} · 位 ${next.recruitSlots}`);
                label(rowNode, effect, 22, Palette.dim, 30, -10);
                const up = button(rowNode, '升级', 120, 48, 245, -24, () => {
                    const r = this.params.session.upgradeBuilding(b.id);
                    this.params.audio.sfx(r.ok ? 'material' : 'click');
                    if (!r.ok) {
                        this.failToast(r, '升级');
                    }
                    this.render();
                }, Palette.accent, 26);
                this.skin.onto(up, 'btn-primary');
            } else {
                label(rowNode, '已满级', 24, Palette.heal, 200, -10);
            }
            y -= 118;
        }

        const collect = button(parent, '领取城池产出', 640, 64, 0, y - 40, () => {
            const r = this.params.session.collectProduction();
            this.params.audio.sfx(r.ok ? 'material' : 'click');
            if (r.ok) {
                if (this.result) {
                    this.result.string = r.value.elapsedSeconds > 0
                        ? `领取了 ${r.value.elapsedSeconds} 秒的产出`
                        : '暂无新产出，稍后再来';
                }
            } else {
                this.failToast(r, '领取');
            }
            this.render();
        }, Palette.accent);
        this.skin.onto(collect, 'btn-primary');
    }

    /** 重伤人数：城池入口红点用。 */
    private woundedCount(): number {
        return Object.values(this.params.session.state.heroes).filter((h) => (h.injured || 0) > 0).length;
    }
}

/** 资源 id 的中文名。 */
function kName(id: string): string {
    return ({ silver: '银两', food: '食物', wood: '木材', iron: '精铁', blueprint: '蓝图' } as Record<string, string>)[id] ?? id;
}
