import { Color, EventTouch, Graphics, Label, Node } from 'cc';
import { SgPage } from './page';
import { capsuleBottomInset, capsuleRightReserve, menuBottomInset, pageInsets, pageSize } from './kit';
import { button, clear, iconGlyph, label, labelLeft, make, Palette, rect, roundRect } from '../../ui/Ui';
import { assetRepo } from '../../core/AssetRepo';

/** 城池主页。建筑入口按底图上的位置摆放。 */
export class CityView extends SgPage {
    private result: Label | null = null;
    private cityChrome = false;
    private stage: Node | null = null;

    protected renderContent(): void {
        const { w, h } = pageSize(this.root);
        if (!this.cityChrome) {
            this.buildChrome(w, h);
            this.cityChrome = true;
        }
        const stage = this.stage!;
        clear(stage);
        const s = Math.min(w / 750, h / 1334);
        const fromTop = (v: number) => h / 2 - v * h / 1334;
        const fromBottom = (v: number) => -h / 2 + v * s;

        this.result = label(stage, '', 19 * s, Palette.heal, 0, fromBottom(206));
        const insets = pageInsets();
        // 顶栏要让开微信胶囊（右上角那块）：资源条压到胶囊底下、真机就点不到设置。
        // 42*s 只够躲开状态栏；胶囊比状态栏矮，得多留出半条资源条的高度。
        this.renderTopBar(stage, s, Math.min(fromTop(84), h / 2 - Math.max(insets.top, capsuleBottomInset()) - 78 * s));
        this.renderPlaces(stage, s, fromTop, w / 750);
        this.renderOrder(stage, s, fromTop(984), 0);
        this.renderCollect(stage, s, fromTop(1170), 0);
        this.renderBottomNav(stage, w, s, fromBottom(52) + insets.bottom);
    }

    /** 底图与内容层。只建一次，避免重渲染叠层。 */
    private buildChrome(w: number, h: number): void {
        const s = Math.min(w / 750, h / 1334);
        const bg = rect(this.root, w, h, Palette.bg, 0, 0, 'bg');
        this.skin.onto(bg, 'bg-city-round4');
        // 顶部与底部轻微压暗：让 HUD 与木牌在亮色画面上仍可读。
        rect(bg, w, 150 * s, new Color(10, 14, 18, 72), 0, h / 2 - 75 * s, 'bg-top-shade');
        rect(bg, w, 240 * s, new Color(10, 14, 18, 96), 0, -h / 2 + 120 * s, 'bg-bottom-shade');

        this.stage = make('city-stage', this.root, w, h);
        this.content = this.stage;
    }

    /** 顶部资源条：铜框、五种资源一行排开，右侧独立设置齿轮。 */
    private renderTopBar(stage: Node, s: number, y: number): void {
        const { session } = this.params;
        const w = 614 * s;
        const h = 72 * s;
        const bar = make('res-bar', stage, w, h, -36 * s, y);
        const g = bar.addComponent(Graphics);
        g.fillColor = new Color(32, 30, 25, 248);
        g.roundRect(-w / 2, -h / 2, w, h, 11 * s); g.fill();
        g.lineWidth = 2 * s; g.strokeColor = Palette.gold;
        g.roundRect(-w / 2 + 2 * s, -h / 2 + 2 * s, w - 4 * s, h - 4 * s, 10 * s); g.stroke();
        g.lineWidth = 1 * s; g.strokeColor = new Color(126, 100, 54, 255);
        g.roundRect(-w / 2 + 8 * s, -h / 2 + 8 * s, w - 16 * s, h - 16 * s, 7 * s); g.stroke();
        // 两端青铜角饰
        [-1, 1].forEach((dir) => {
            const cx = dir * (w / 2 - 9 * s);
            g.fillColor = new Color(122, 96, 52, 255);
            g.moveTo(cx, -12 * s); g.lineTo(cx + 7 * s, 0); g.lineTo(cx, 12 * s);
            g.lineTo(cx - 7 * s, 0); g.close(); g.fill();
        });
        const entries: Array<[string, string, number]> = [
            ['silver', '银两', session.state.resources.silver],
            ['food', '食物', session.state.resources.food],
            ['wood', '木材', session.state.resources.wood],
            ['iron', '精铁', session.state.resources.iron],
            ['blueprint', '蓝图', session.state.resources.blueprint],
        ];
        const cellW = (w - 36 * s) / entries.length;
        const left = -w / 2 + 18 * s;
        entries.forEach(([icon, name, value], i) => {
            const x = left + i * cellW;
            const badge = roundRect(bar, 30 * s, 30 * s, 15 * s,
                new Color(58, 50, 36, 255), x + 15 * s, 0, `res-icon:${icon}`);
            iconGlyph(badge, icon, 0, 0, 21 * s, Palette.gold);
            labelLeft(bar, name, cellW - 42 * s, 17 * s, Palette.dim, x + 37 * s, 12 * s);
            labelLeft(bar, String(value), cellW - 42 * s, 22 * s, Palette.gold, x + 37 * s, -13 * s);
        });
        // 设置键挪到胶囊左侧：胶囊右边那块是微信自己的按钮，压住就永远按不到设置。
        const frameW = pageSize(this.root).w;
        const gearX = Math.min(327 * s, frameW / 2 - capsuleRightReserve() - 40 * s);
        const gear = make('btn:settings', stage, 56 * s, 56 * s, gearX, y);
        const gg = gear.addComponent(Graphics);
        gg.fillColor = new Color(30, 28, 24, 250);
        gg.roundRect(-28 * s, -28 * s, 56 * s, 56 * s, 9 * s); gg.fill();
        gg.lineWidth = 2 * s; gg.strokeColor = Palette.gold;
        gg.roundRect(-27 * s, -27 * s, 54 * s, 54 * s, 8 * s); gg.stroke();
        gg.lineWidth = 1 * s; gg.strokeColor = new Color(126, 100, 54, 255);
        gg.roundRect(-22 * s, -22 * s, 44 * s, 44 * s, 6 * s); gg.stroke();
        iconGlyph(gear, 'settings', 0, 8 * s, 28 * s, Palette.gold);
        label(gear, '设置', 15 * s, Palette.gold, 0, -16 * s);
        gear.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.params.audio.sfx('click');
            this.params.nav.openSettings();
        });
    }

    /** 建筑木牌：竖排名称 + 小字状态 + 红点，挂在对应建筑上。 */
    private renderPlaces(stage: Node, s: number, fromTop: (v: number) => number, widthScale: number): void {
        const { session, nav } = this.params;
        const state = session.state;
        const tower = session.getTowerView();
        const wounded = this.woundedCount();
        const places: Array<{
            name: string; x: number; y: number; status?: string; dot?: boolean; open: () => void;
        }> = [
            { name: '试炼塔', x: 290, y: 249, status: tower.unlocked ? '可挑战' : '未开放',
                dot: tower.unlocked && tower.maxCleared < tower.maxUnlocked,
                open: () => nav.openTower() },
            { name: '酒馆', x: -141, y: 369, status: state.tavern.candidates.length > 0 ? '可招募' : undefined,
                dot: state.tavern.candidates.length > 0, open: () => nav.openTavern() },
            { name: '庄园', x: 266, y: 475, status: this.canUpgrade('manor') ? '可升级' : undefined,
                dot: this.canUpgrade('manor'), open: () => nav.openManor() },
            { name: '工坊', x: -77, y: 643, status: state.knownBlueprintIds.length > 0 ? '可锻造' : undefined,
                dot: state.knownBlueprintIds.length > 0, open: () => nav.openWorkshop() },
            { name: '医帐', x: 222, y: 681, status: wounded > 0 ? '有伤兵' : undefined,
                dot: wounded > 0, open: () => nav.openRecover() },
            { name: '仓库', x: 292, y: 796, status: this.overflowCount() > 0 ? '可收' : undefined,
                dot: this.overflowCount() > 0, open: () => nav.openWarehouse() },
        ];
        places.forEach((p) => this.plaque(stage, p, s, p.x * widthScale, fromTop(p.y)));
    }

    private plaque(stage: Node,
                   p: { name: string; status?: string; dot?: boolean; open: () => void },
                   s: number, x: number, y: number): void {
        const w = 58 * s;
        const h = 116 * s;
        roundRect(stage, w + 8 * s, h + 8 * s, 8 * s,
            new Color(0, 0, 0, 130), x + 3 * s, y - 5 * s, `place-shadow:${p.name}`);
        const board = make(`place:${p.name}`, stage, w, h, x, y);
        const g = board.addComponent(Graphics);
        const path = () => {
            g.moveTo(-w / 2 + 8 * s, -h / 2);
            g.lineTo(w / 2 - 8 * s, -h / 2);
            g.lineTo(w / 2, -h / 2 + 8 * s);
            g.lineTo(w / 2, h / 2 - 8 * s);
            g.lineTo(w / 2 - 8 * s, h / 2);
            g.lineTo(-w / 2 + 8 * s, h / 2);
            g.lineTo(-w / 2, h / 2 - 8 * s);
            g.lineTo(-w / 2, -h / 2 + 8 * s);
            g.close();
        };
        g.fillColor = new Color(26, 29, 27, 246); path(); g.fill();
        g.lineWidth = 2 * s; g.strokeColor = Palette.gold; path(); g.stroke();
        g.lineWidth = 1 * s; g.strokeColor = new Color(112, 90, 50, 255);
        g.roundRect(-w / 2 + 6 * s, -h / 2 + 6 * s, w - 12 * s, h - 12 * s, 5 * s); g.stroke();
        g.fillColor = new Color(128, 101, 54, 255);
        g.roundRect(-w / 2 + 4 * s, h / 2 - 10 * s, w - 8 * s, 7 * s, 2 * s); g.fill();
        g.roundRect(-w / 2 + 4 * s, -h / 2 + 3 * s, w - 8 * s, 6 * s, 2 * s); g.fill();
        const title = label(board, Array.from(p.name).join('\n'), 24 * s, Palette.gold, 0, 12 * s);
        title.lineHeight = 28 * s;
        if (p.status) {
            label(board, p.status, 15 * s, Palette.jade, 0, -h / 2 + 26 * s);
        }
        if (p.dot) {
            const dot = roundRect(board, 18 * s, 18 * s, 9 * s, Palette.vermilion,
                w / 2 - 2 * s, h / 2 - 16 * s, 'dot');
            const dg = dot.getComponent(Graphics)!;
            dg.lineWidth = 1 * s; dg.strokeColor = Palette.gold;
            dg.circle(0, 0, 8 * s); dg.stroke();
        }
        // 热区取 88x88 的方块而不是整块牌匾：牌匾之间在底图上只隔 70 像素，
        // 热区按整块牌高（116）铺会互相咬住——宽屏（480 逻辑宽）上医帐与仓库的热区
        // 直接重叠，点牌匾边会开出另一处建筑。88x88 刚好盖住名称与状态两行。
        const hit = make('building-hit', stage, 88 * s, 88 * s, x, y);
        hit.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.params.audio.sfx('click');
            p.open();
        });
    }

    /** 城门军令：唯一主行动。有伤兵先医、首图未通先出征，其余沿用原优先级。 */
    private renderOrder(stage: Node, s: number, y: number, x = 0): void {
        const { session } = this.params;
        const state = session.state;
        const firstMap = this.params.config.maps.slice().sort((a, b) => a.order - b.order)[0];
        const tower = session.getTowerView();
        const wounded = this.woundedCount();
        let text = `出征 · ${firstMap?.name ?? '涿郡近郊'}`;
        let action: () => void = () => this.params.nav.openExpedition();
        if (wounded > 0) {
            text = `医治 · ${wounded} 名伤兵`;
            action = () => this.params.nav.openRecover();
        } else if (!state.maps[firstMap?.id ?? '']?.firstCleared) {
            text = `出征 · ${firstMap?.name ?? '涿郡近郊'}`;
            action = () => this.params.nav.openExpedition();
        } else if (tower.unlocked && tower.maxCleared === 0) {
            text = '试炼 · 挑战第 1 层';
            action = () => this.params.nav.openTower();
        } else if (!tower.unlocked) {
            text = '任务 · 领取目标奖励';
            action = () => this.params.nav.openQuests();
        }
        const w = 432 * s;
        const h = 90 * s;
        const row = make('main-action', stage, w + 108 * s, h + 20 * s, x, y);
        const g = row.addComponent(Graphics);
        // 两端火焰飘带
        [-1, 1].forEach((dir) => {
            const base = dir * (w / 2 - 2 * s);
            const tip = dir * (w / 2 + 40 * s);
            g.fillColor = new Color(114, 34, 27, 238);
            g.moveTo(base, -h / 2 + 5 * s);
            g.lineTo(tip, -h / 2 + 16 * s);
            g.lineTo(tip - dir * 16 * s, 0);
            g.lineTo(tip + dir * 5 * s, h / 2 - 14 * s);
            g.lineTo(base, h / 2 - 5 * s);
            g.close(); g.fill();
            g.lineWidth = 2 * s; g.strokeColor = Palette.gold; g.stroke();
            g.fillColor = new Color(214, 178, 106, 160);
            g.moveTo(tip, -h / 2 + 16 * s);
            g.lineTo(tip + dir * 12 * s, -h / 2 + 24 * s);
            g.lineTo(tip - dir * 8 * s, -h / 2 + 30 * s);
            g.close(); g.fill();
        });
        g.fillColor = new Color(108, 32, 26, 246);
        g.roundRect(-w / 2, -h / 2, w, h, 9 * s); g.fill();
        g.lineWidth = 2 * s; g.strokeColor = Palette.gold;
        g.roundRect(-w / 2 + 3 * s, -h / 2 + 3 * s, w - 6 * s, h - 6 * s, 7 * s); g.stroke();
        g.lineWidth = 1 * s; g.strokeColor = new Color(226, 186, 108, 190);
        g.roundRect(-w / 2 + 9 * s, -h / 2 + 9 * s, w - 18 * s, h - 18 * s, 5 * s); g.stroke();
        const seal = roundRect(row, 56 * s, 56 * s, 8 * s, Palette.vermilion, -174 * s, 0, 'order-seal');
        const sg = seal.getComponent(Graphics)!;
        sg.lineWidth = 2 * s; sg.strokeColor = Palette.gold;
        sg.circle(0, 0, 26 * s); sg.stroke();
        label(seal, '令', 32 * s, Palette.text);
        labelLeft(row, text, 300 * s, 28 * s, Palette.gold, -132 * s, 4 * s);
        row.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.params.audio.sfx('click');
            action();
        });
    }

    /** 城池产出：保留原结算与提示，只换成参考图的深红描金按钮。 */
    private renderCollect(stage: Node, s: number, y: number, x = 0): void {
        const collect = button(stage, '', 356 * s, 74 * s, x, y, () => {
            const r = this.params.session.collectProduction();
            this.params.audio.sfx(r.ok ? 'material' : 'click');
            if (r.ok && this.result) {
                this.result.string = r.value.elapsedSeconds > 0
                    ? `领取了 ${r.value.elapsedSeconds} 秒的产出`
                    : '暂无新产出，稍后再来';
            } else if (!r.ok) {
                this.failToast(r, '领取');
            }
            this.render();
        }, new Color(104, 32, 27, 240), 25 * s);
        const g = collect.getComponent(Graphics)!;
        g.lineWidth = 2 * s; g.strokeColor = Palette.gold;
        g.roundRect(-178 * s, -37 * s, 356 * s, 74 * s, 9 * s); g.stroke();
        g.lineWidth = 1 * s; g.strokeColor = new Color(226, 186, 108, 190);
        g.roundRect(-171 * s, -30 * s, 342 * s, 60 * s, 6 * s); g.stroke();
        [-1, 1].forEach((dir) => {
            const cx = dir * 166 * s;
            g.fillColor = Palette.gold;
            g.moveTo(cx, -8 * s); g.lineTo(cx + 6 * s, 0); g.lineTo(cx, 8 * s);
            g.lineTo(cx - 6 * s, 0); g.close(); g.fill();
        });
        label(collect, '领取城池产出', 26 * s, Palette.gold);
    }

    /** 底部三枚菱形大图标：编队 / 任务 / 探索。 */
    private renderBottomNav(stage: Node, w: number, s: number, y: number): void {
        const bar = rect(stage, w, 108 * s, new Color(12, 15, 18, 242), 0, y, 'nav-bg');
        const bg = bar.getComponent(Graphics)!;
        bg.lineWidth = 2 * s; bg.strokeColor = new Color(122, 96, 52, 255);
        bg.moveTo(-w / 2, 54 * s); bg.lineTo(w / 2, 54 * s); bg.stroke();
        const items: Array<[string, string, () => void]> = [
            ['formation', '编队', () => this.params.nav.openFormation()],
            ['quest', '任务', () => this.params.nav.openQuests()],
            ['explore', '探索', () => this.params.nav.openExpedition()],
        ];
        items.forEach(([icon, name, open], i) => {
            const x = (i - 1) * 252 * s;
            if (i > 0) {
                const sep = rect(stage, 2 * s, 52 * s, new Color(84, 70, 44, 255),
                    x - 126 * s, y + 2 * s, 'nav-sep');
                sep.getComponent(Graphics)!;
            }
            const diamond = make(`nav:${name}`, stage, 74 * s, 74 * s, x, y + 10 * s);
            const g = diamond.addComponent(Graphics);
            const path = () => {
                g.moveTo(0, 37 * s); g.lineTo(37 * s, 0); g.lineTo(0, -37 * s); g.lineTo(-37 * s, 0);
                g.close();
            };
            g.fillColor = new Color(22, 27, 30, 250); path(); g.fill();
            g.lineWidth = 2 * s; g.strokeColor = Palette.gold; path(); g.stroke();
            g.lineWidth = 1 * s; g.strokeColor = new Color(126, 100, 54, 255);
            g.moveTo(0, 31 * s); g.lineTo(31 * s, 0); g.lineTo(0, -31 * s); g.lineTo(-31 * s, 0);
            g.close(); g.stroke();
            this.navIcon(diamond, icon, s);
            label(diamond, name, 21 * s, Palette.text, 0, -49 * s);
            diamond.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.params.audio.sfx('click');
                open();
            });
        });
    }

    /** 底部导航的实心图标：比线框 glyph 更接近参考图的制作感。 */
    private navIcon(parent: Node, kind: string, s: number): void {
        const n = make(`nav-icon:${kind}`, parent, 40 * s, 40 * s);
        const g = n.addComponent(Graphics);
        g.fillColor = Palette.gold;
        if (kind === 'formation') {
            [[-13, -7], [0, -12], [13, -7]].forEach(([x, y]) => {
                g.circle(x * s, y * s, 6 * s); g.fill();
            });
            g.roundRect(-20 * s, 3 * s, 12 * s, 12 * s, 5 * s); g.fill();
            g.roundRect(-6 * s, 1 * s, 12 * s, 14 * s, 5 * s); g.fill();
            g.roundRect(8 * s, 3 * s, 12 * s, 12 * s, 5 * s); g.fill();
        } else if (kind === 'quest') {
            g.roundRect(-14 * s, -18 * s, 28 * s, 36 * s, 4 * s); g.fill();
            g.fillColor = new Color(30, 34, 36, 255);
            g.roundRect(-10 * s, -14 * s, 20 * s, 28 * s, 2 * s); g.fill();
            g.fillColor = Palette.gold;
            g.moveTo(-7 * s, 2 * s); g.lineTo(-2 * s, 8 * s); g.lineTo(8 * s, -6 * s);
            g.lineTo(8 * s, -1 * s); g.lineTo(-2 * s, 13 * s); g.lineTo(-11 * s, 5 * s);
            g.close(); g.fill();
        } else {
            g.circle(0, 0, 16 * s); g.fill();
            g.fillColor = new Color(30, 34, 36, 255);
            g.circle(0, 0, 11 * s); g.fill();
            g.fillColor = Palette.gold;
            g.moveTo(0, -12 * s); g.lineTo(5 * s, 0); g.lineTo(0, 4 * s); g.lineTo(-5 * s, 0);
            g.close(); g.fill();
            g.moveTo(0, 12 * s); g.lineTo(5 * s, 0); g.lineTo(0, -4 * s); g.lineTo(-5 * s, 0);
            g.close(); g.fill();
        }
    }

    private woundedCount(): number {
        return Object.values(this.params.session.state.heroes).filter((h) => (h.injured || 0) > 0).length;
    }

    private canUpgrade(buildingId: string): boolean {
        const building = this.params.config.buildings.find((b) => b.id === buildingId);
        if (!building) return false;
        const level = this.params.session.state.buildings[buildingId] ?? 1;
        return !!building.levels[level];
    }

    private overflowCount(): number {
        return this.params.session.getWarehouseView().filter((r) => r.overflow > 0).length;
    }
}
