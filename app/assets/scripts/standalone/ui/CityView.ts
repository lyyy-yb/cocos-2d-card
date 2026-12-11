import { assetManager, Color, EffectAsset, EventTouch, Material, Node, Sprite } from 'cc';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { clear, label, labelLeft, make, Palette, rect, roundRect } from '../../ui/Ui';
import { pageInsets, pageSize } from './kit';
import { cityLayout } from './layout';
import { SgPage } from './page';

const INK = new Color(47, 43, 35, 249);
const PAPER = new Color(251, 228, 176, 255);

export class CityView extends SgPage {
    private stage: Node | null = null;
    private sceneSprite: Sprite | null = null;
    private atmosphere: Material | null = null;

    protected renderContent(): void {
        const { w, h } = pageSize(this.root);
        const safe = pageInsets();
        const { scale, headerY, footerY } = cityLayout(w, h, safe);
        if (!this.stage) {
            const background = rect(this.root, w, h, Palette.bg, 0, 0, 'bg');
            void this.mountScene(background, w, h);
            this.stage = make('city-stage', this.root, w, h);
            this.content = this.stage;
        }
        this.syncMotion();
        clear(this.stage);
        const hud = make('city-hud', this.stage, w / scale, h / scale);
        hud.setScale(scale, scale, 1);
        this.renderTopBar(hud, headerY / scale);
        this.renderPlaces(hud, w / scale, h / scale);
        this.renderFooter(hud, footerY / scale, w / scale, safe.bottom / scale);
    }

    /** 动效图的红、绿、蓝通道分别限定旗布、烟云和灯火，和底图共用 UV。 */
    private async mountScene(parent: Node, w: number, h: number): Promise<void> {
        const frame = await assetRepo.uiFrame('bg-city-round4');
        if (!frame || !parent.isValid || this.isDestroyed) return;
        frame.packable = false;
        this.sceneSprite = attachSprite(parent, frame, w, h, 'city-painting').getComponent(Sprite);
        const motion = await assetRepo.uiFrame('city-motion');
        const bundle = assetManager.getBundle('ui');
        if (!motion || !bundle || this.isDestroyed) return;
        bundle.load('city-atmosphere', EffectAsset, (error, effect) => {
            if (error || !effect || this.isDestroyed || !parent.isValid) return;
            const material = new Material();
            material.initialize({ effectAsset: effect });
            material.setProperty('motionMap', motion.texture);
            this.atmosphere = material;
            this.syncMotion();
            this.onCleanup(() => {
                if (this.sceneSprite?.isValid) this.sceneSprite.customMaterial = null;
                material.destroy();
            });
        });
    }

    private syncMotion(): void {
        if (this.sceneSprite?.isValid) {
            this.sceneSprite.customMaterial = this.params.session.state.settings.reduceMotion ? null : this.atmosphere;
        }
    }

    private onTap(node: Node, action: () => void): void {
        node.on(Node.EventType.TOUCH_END, (event: EventTouch) => {
            event.propagationStopped = true;
            this.params.audio.sfx('click');
            action();
        });
    }

    private renderTopBar(parent: Node, y: number): void {
        const { session, config, nav } = this.params;
        const { resources, heroes, maps } = session.state;
        const bar = roundRect(parent, 702, 75, 6, INK, 0, y, 'res-bar');
        this.skin.onto(bar, 'city-stores');
        const gear = make('btn:settings', bar, 85, 75, -308, 0);
        this.onTap(gear, () => nav.openSettings());
        const entries = [
            [resources.silver, -201], [resources.food, -82], [resources.wood, 30],
            [resources.iron, 144], [resources.blueprint, 258],
        ] as const;
        for (const [value, x] of entries) labelLeft(bar, String(value), 84, 26, PAPER, x, -15);
        const cleared = config.maps.filter(map => maps[map.id]?.firstCleared).length;
        const current = config.maps.find(map => map.id === session.state.expedition?.mapId)
            ?? config.maps.find(map => maps[map.id]?.unlocked && !maps[map.id]?.firstCleared);
        const wounded = session.state.formation.filter(uid => !!uid && (heroes[uid]?.injured ?? 0) > 0).length;
        const progress = roundRect(parent, 483, 41, 5, new Color(41, 39, 33, 198), -108, y - 65, 'campaign-progress');
        const location = current?.name ?? (cleared === config.maps.length ? '全境通关' : '待出征');
        labelLeft(progress, '行军进度：' + cleared + '/' + config.maps.length + '  ' + location + ' ｜ ' +
            (wounded ? '伤兵 ' + wounded + ' 人' : '全队健康'), 463, 23, PAPER, -231, 0);
    }

    private renderPlaces(parent: Node, w: number, h: number): void {
        const { nav, session, config } = this.params;
        const { tavern, heroes, resources, buildings, essence } = session.state;
        const recruit = tavern.candidates.some(c => c.silverCost <= resources.silver && c.essenceCost <= essence);
        const upgrade = config.buildings.find(b => b.id === 'manor')?.levels[buildings.manor ?? 1];
        const canUpgrade = !!upgrade && Object.entries(upgrade.cost ?? {}).every(([key, n]) =>
            (resources[key as keyof typeof resources] ?? 0) >= n);
        const wounded = Object.values(heroes).some(hero => (hero.injured ?? 0) > 0);
        // 锚点为原型图上各块匾的中心，使用同一幅 1530 × 2720 城图的坐标。
        const places = [
            ['试炼塔', 1305, 577, false, () => nav.openTower()],
            ['酒馆', 504, 842, recruit, () => nav.openTavern()],
            ['庄园', 1261, 1071, canUpgrade, () => nav.openManor()],
            ['工坊', 621, 1442, false, () => nav.openWorkshop()],
            ['医帐', 1177, 1522, wounded, () => nav.openRecover()],
            ['仓库', 1307, 1772, false, () => nav.openWarehouse()],
        ] as const;
        for (const [name, x, y, attention, open] of places) {
            const hit = make('place:' + name, parent, 134, 82, w * (x / 1530 - 0.5), h * (0.5 - y / 2720));
            const sign = roundRect(hit, 124, 44, 4, INK);
            this.skin.onto(sign, 'city-sign');
            label(sign, name, 27, PAPER);
            if (attention) {
                const rim = roundRect(sign, 18, 18, 9, PAPER, 55, 18);
                roundRect(rim, 14, 14, 7, Palette.vermilion);
            }
            this.onTap(hit, open);
        }
    }

    private renderFooter(parent: Node, y: number, w: number, inset: number): void {
        const { nav, session } = this.params;
        const dock = make('city-dock', parent, w, 126, 0, y);
        rect(dock, w, 126 + inset, INK, 0, -inset / 2, 'dock-bg');
        const skin = make('city-nav-art', dock, w, 126);
        this.skin.onto(skin, 'city-navigation');
        const items = [
            ['编队', () => nav.openFormation()],
            ['装备', () => nav.openWorkshop(undefined, 'equip')],
            ['任务', () => nav.openQuests()],
            ['探索', () => nav.openExpedition()],
            ['城务', () => nav.openManor()],
        ] as const;
        items.forEach(([name, open], i) => {
            const cell = make('nav:' + name, dock, w / items.length, 126, w * ((i + 0.5) / items.length - 0.5), 0);
            this.onTap(cell, open);
        });
        const goal = session.getTrackedGoalView();
        if (goal) {
            const strip = roundRect(dock, 700, 74, 6, INK, 0, 108, 'tracked-goal');
            labelLeft(strip, (goal.done ? '已完成 · ' : '追踪 · ') + goal.name, 672, 24, PAPER, -336, 16);
            labelLeft(strip, goal.missingText + ' ｜ ' + goal.whereText, 672, 20, PAPER, -336, -16);
        }
    }
}
