import { uiManager } from '../../ui/framework/UIManager';
import { gainText } from './ManorView';
import { assetManager, Color, EffectAsset, EventTouch, Material, Node, Sprite } from 'cc';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { clear, label, labelLeft, make, Palette, rect, roundRect } from '../../ui/Ui';
import { pageInsets, pageSize } from './kit';
import { cityLayout, citySceneShift } from './layout';
import { gapHeadline, nearestUnlockGap } from '../domain/unlock';
import { SgPage } from './page';

const INK = new Color(47, 43, 35, 249);
const PAPER = new Color(251, 228, 176, 255);

export class CityView extends SgPage {
    private stage: Node | null = null;
    private sceneSprite: Sprite | null = null;
    private atmosphere: Material | null = null;
    /** 场景与匾额的整体下移量（HUD 设计单位）；长屏为 0，布局与原版一致。 */
    private placeShift = 0;
    /** 当前 hud 的适配缩放：画与匾额同移时，画在设计空间的位移要乘上它才等屏距。 */
    private hudScale = 1;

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
        // 场景画与匾额同移，保留短屏进度条安全区。
        const hudH = h / scale;
        this.placeShift = citySceneShift(scale, headerY, hudH);
        this.hudScale = scale;
        this.renderTopBar(hud, headerY / scale);
        this.renderPlaces(hud, w / scale, h / scale);
        this.renderFooter(hud, footerY / scale, w / scale, safe.bottom / scale);
    }

    /** 动效图的红、绿、蓝、透明通道分别限定旗布、炊烟、灯火和云雾，和底图共用 UV。 */
    private async mountScene(parent: Node, w: number, h: number): Promise<void> {
        const frame = await assetRepo.uiFrame('bg-city-round4');
        if (!frame || !parent.isValid || this.isDestroyed) return;
        frame.packable = false;
        // 场景画与匾额同移（Q4）：两边的坐标同在设计空间，各下移 placeShift 后
        // 匾额仍贴在画面原位；画顶部露出底色带（正好垫在头部信息条下），底部等量裁切。
        this.sceneSprite = attachSprite(parent, frame, w, h, 'city-painting').getComponent(Sprite);
        if (this.sceneSprite?.isValid && this.placeShift > 0) {
            const spriteNode = this.sceneSprite.node;
            // 画在设计空间、匾额在 hud（乘 hudScale）里：同屏距下画要乘 hudScale。
            spriteNode.setPosition(spriteNode.position.x, spriteNode.position.y - this.placeShift * this.hudScale, spriteNode.position.z);
        }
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

    collectIncome(manual = false): void {
        const result = this.params.session.collectProduction();
        if (!result.ok) { this.failToast(result, '领取产出'); return; }
        const { gained, elapsedSeconds } = result.value;
        if (Object.keys(gained).length) {
            this.render();
            if (manual || elapsedSeconds >= 60) uiManager.toast('城池入仓 · ' + gainText(gained));
        } else if (manual) {
            uiManager.toast('暂无新增产出，可到庄园查看产量和仓储');
        }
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
        const progress = roundRect(parent, 702, 41, 5, new Color(41, 39, 33, 198), 0, y - 65, 'campaign-progress');
        const location = current?.name ?? (cleared === config.maps.length ? '全境通关' : '待出征');
        labelLeft(progress, '行军进度：' + cleared + '/' + config.maps.length + '  ' + location + ' ｜ ' +
            (wounded ? '伤兵 ' + wounded + ' 人' : '全队健康'), 674, 23, PAPER, -337, 0);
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
        // Q4：匾额容器随场景画整体下移（placeShift 由 renderContent 算好）。
        const container = make('city-places', parent, w, h, 0, -this.placeShift);
        for (const [name, x, y, attention, open] of places) {
            const hit = make('place:' + name, container, 134, 82, w * (x / 1530 - 0.5), h * (0.5 - y / 2720));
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
            ['武将', () => nav.openHeroRoster()],
            ['装备', () => nav.openWorkshop(undefined, 'equip')],
            ['任务', () => nav.openQuests()],
            ['探索', () => nav.openExpedition()],
            ['城务', () => nav.openManor()],
        ] as const;
        items.forEach(([name, open], i) => {
            const cell = make('nav:' + name, dock, w / items.length - 4, 126, w * ((i + 0.5) / items.length - 0.5), 0);
            // 用统一的底签覆盖旧图中的文字，让入口名始终取自路由按钮。
            rect(cell, w / items.length - 6, 44, new Color(32, 30, 26), 0, -40);
            label(cell, name, 25, PAPER, 0, -38);
            this.onTap(cell, open);
        });
        const goal = session.getTrackedGoalView();
        const state = session.state;
        // QX1-a：军令按「先恢复在途 → 再新图 → 再缺口 → 全通才塔」统一，与任务、选图共用 unlock.ts 的前置判断。
        let title: string;
        let action: () => void;
        const location = this.params.config.maps.find(m => m.id === state.expedition?.mapId)?.name;
        if (state.tower.pendingSettlementKey) {
            title = '继续守关战';
            action = () => nav.openTower();
        } else if (state.expedition?.pendingSettlementKey) {
            title = '继续遭遇战' + (location ? ' · ' + location : '');
            action = () => nav.openExpedition();
        } else if (state.expedition?.pendingEventId) {
            title = '处理遭遇' + (location ? ' · ' + location : '');
            action = () => nav.openExpedition();
        } else if (state.expedition) {
            // 已打完主目标待回城的，先结算带回，不让玩家以为还要继续走格。
            title = (state.expedition.objectiveDone ? '结算带回' : '继续探索') + (location ? ' · ' + location : '');
            action = () => nav.openExpedition();
        } else {
            const map = this.params.config.maps.find(m => state.maps[m.id]?.unlocked && !state.maps[m.id]?.firstCleared);
            const gap = nearestUnlockGap(state, this.params.config);
            if (map) {
                title = '出征 · ' + map.name;
                action = () => nav.openExpedition();
            } else if (gap) {
                // 无可打新图但尚有锁图：解释最近缺口。虎牢未通时首张可打图已覆盖；这里处理「已通且只差建筑」。
                title = gapHeadline(gap);
                action = gap.building ? () => nav.openWorkshop() : () => nav.openExpedition();
            } else {
                title = '挑战试炼塔';
                action = () => nav.openTower();
            }
        }
        const order = roundRect(dock, 480, 66, 8, INK, 0, goal ? 187 : 108, 'city-order');
        label(order, '军令   ' + title + '  ›', 25, PAPER);
        this.onTap(order, action);
        if (goal) {
            const strip = roundRect(dock, 700, 74, 6, INK, 0, 108, 'tracked-goal');
            labelLeft(strip, (goal.done ? '已完成 · ' : '追踪 · ') + goal.name + '  ›', 672, 24, PAPER, -336, 16);
            labelLeft(strip, goal.missingText + ' ｜ ' + goal.whereText, 672, 20, PAPER, -336, -16);
            this.onTap(strip, () => {
                const item = Object.values(state.items).find(it => it.blueprintId === goal.blueprintId);
                const recipe = this.params.config.equipment.find(row => row.id === goal.blueprintId);
                // P1-2 追踪来源：绑定专属（来源 hero:*）不再引去地图/探索——进绑定武将的详情与列传。
                const boundHeroUid = recipe?.sourceMapId?.startsWith('hero:')
                    ? 'hero:' + recipe.sourceMapId.slice(5) : undefined;
                if (item) nav.openEquipmentDetail({ itemUid: item.uid, from: 'workshop' });
                else if (goal.done) nav.openWorkshop(undefined, 'equip');
                else if (state.knownBlueprintIds.includes(goal.blueprintId)) nav.openWorkshop(goal.blueprintId);
                else if (recipe?.sourceMapId?.startsWith('tower-')) nav.openTower();
                else if (boundHeroUid && state.heroes[boundHeroUid]) nav.openHeroDetail({ heroUid: boundHeroUid });
                else if (boundHeroUid) nav.openTavern();
                else nav.openExpedition();
            });
        }
    }
}
