import { uiManager } from '../../ui/framework/UIManager';
import { gainText } from './ManorView';
import { assetManager, Color, EffectAsset, EventTouch, Material, Node, Sprite } from 'cc';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { cardFrame, clear, iconGlyph, label, labelLeft, make, Palette, Radius, rect, roundRect } from '../../ui/Ui';
import { isDarkTheme, ThemeColors } from '../../ui/framework/Theme';
import { pageInsets, pageSize } from './kit';
import { cityLayout, citySceneShift } from './layout';
import { campaignAction } from '../domain/unlock';
import { SgPage, ROUTE } from './page';
import { openCampaignAction } from './actionHints';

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
            this.sceneSprite.color = isDarkTheme() ? new Color(110, 146, 158, 255) : new Color(246, 255, 253, 255);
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
        const bar = cardFrame(parent, 706, 74, 0, y, {
            fill: ThemeColors.hudSurface,
            accent: Palette.goldDim,
            topRibbon: true,
            radius: Radius.card,
            name: 'res-bar',
        });
        const gear = roundRect(bar, 68, 56, Radius.button, ThemeColors.insetBg, -308, 0, 'btn:settings');
        iconGlyph(gear, 'settings', 0, 0, 28, Palette.jade);
        this.onTap(gear, () => nav.openSettings());

        const resSpecs: Array<[string, number, string, number]> = [
            ['silver', resources.silver, '银两', -208],
            ['food', resources.food, '食物', -94],
            ['wood', resources.wood, '木材', 20],
            ['iron', resources.iron, '精铁', 134],
            ['blueprint', resources.blueprint, '蓝图', 248],
        ];
        for (const [key, value, name, x] of resSpecs) {
            const pill = roundRect(bar, 108, 56, Radius.avatar, ThemeColors.insetBg, x, 0, `city-res:${key}`);
            const glyph = iconGlyph(pill, key, -30, 11, 20, Palette.gold);
            const spSlot = make(`city-res-sp:${key}`, pill, 24, 24, -30, 11);
            void assetRepo.uiFrame(`res-${key}`).then((frame) => {
                if (!spSlot.isValid || !frame) return;
                attachSprite(spSlot, frame, 24, 24);
                if (glyph.isValid) glyph.active = false;
            });
            labelLeft(pill, name, 60, 17, Palette.dim, -12, 11);
            label(pill, String(value), 20, Palette.gold, 0, -13);
        }

        const cleared = config.maps.filter(map => maps[map.id]?.firstCleared).length;
        const current = config.maps.find(map => map.id === session.state.expedition?.mapId)
            ?? config.maps.find(map => maps[map.id]?.unlocked && !maps[map.id]?.firstCleared);
        const wounded = session.state.formation.filter(uid => !!uid && (heroes[uid]?.injured ?? 0) > 0).length;
        const progress = cardFrame(parent, 706, 44, 0, y - 64, {
            fill: ThemeColors.hudSurface,
            accent: wounded ? Palette.vermilion : Palette.jade,
            radius: Radius.button,
            name: 'campaign-progress',
        });
        roundRect(progress, 6, 22, 3, wounded ? Palette.vermilion : Palette.jade, -337, 0, 'progress-pill');
        const location = current?.name ?? (cleared === config.maps.length ? '全境通关' : '待出征');
        labelLeft(progress, '行军进度：' + cleared + '/' + config.maps.length + ' · ' + location + ' ｜ ' +
            (wounded ? '伤兵 ' + wounded + ' 人' : '全队健康'), 666, 20,
            wounded ? Palette.vermilion : Palette.text, -322, 0);
    }

    private renderPlaces(parent: Node, w: number, h: number): void {
        const { nav, session, config } = this.params;
        const { tavern, heroes, resources, buildings, essence } = session.state;
        const recruit = tavern.candidates.some(c => c.silverCost <= resources.silver && c.essenceCost <= essence);
        const upgrade = config.buildings.find(b => b.id === 'manor')?.levels[buildings.manor ?? 1];
        const canUpgrade = !!upgrade && Object.entries(upgrade.cost ?? {}).every(([key, n]) =>
            (resources[key as keyof typeof resources] ?? 0) >= n);
        const wounded = Object.values(heroes).some(hero => (hero.injured ?? 0) > 0);
        // 锚点为原图上六座建筑中心，保留同一 1530 × 2720 坐标对齐重绘新底图与动效掩码。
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
            const sign = cardFrame(hit, 128, 46, 0, 0, {
                fill: ThemeColors.hudSurface,
                accent: attention ? Palette.vermilion : Palette.jade,
                topRibbon: true,
                radius: Radius.button,
                name: 'sign:' + name,
            });
            label(sign, name, 24, Palette.text, 0, -1);
            if (attention) {
                const rim = roundRect(sign, 18, 18, 9, ThemeColors.white, 56, 19);
                roundRect(rim, 14, 14, 7, Palette.vermilion);
            }
            this.onTap(hit, open);
        }
    }

    private renderFooter(parent: Node, y: number, w: number, inset: number): void {
        const { nav, session } = this.params;
        const dock = make('city-dock', parent, w, 126, 0, y);
        rect(dock, w, 126 + inset, ThemeColors.hudSurface, 0, -inset / 2, 'dock-bg');
        rect(dock, w, 3, ThemeColors.tabActiveBg, 0, 62, 'dock-top-line');
        const items: Array<readonly [string, string, () => void, boolean?]> = [
            ['武将', 'formation', () => nav.openHeroRoster()],
            ['装备', 'workshop', () => nav.openWorkshop(undefined, 'equip')],
            ['任务', 'quest', () => nav.openQuests()],
            ['探索', 'explore', () => nav.openExpedition(), true],
            ['城务', 'manor', () => nav.openManor()],
        ];
        const cellW = w / items.length - 10;
        items.forEach(([name, iconKind, open, featured], i) => {
            const cell = make('nav:' + name, dock, cellW, 114, w * ((i + 0.5) / items.length - 0.5), 0);
            const pill = cardFrame(cell, cellW - 4, featured ? 104 : 96, 0, featured ? 2 : -2, {
                fill: featured ? ThemeColors.tabActiveBg : ThemeColors.insetBg,
                accent: featured ? Palette.gold : undefined,
                topRibbon: featured,
                radius: Radius.card,
                name: 'dock-pill:' + name,
            });
            iconGlyph(pill, iconKind, 0, 18, 36, featured ? ThemeColors.white : Palette.jade);
            label(pill, name, 22, featured ? ThemeColors.white : Palette.text, 0, -28);
            this.onTap(cell, open);
        });

        const goal = session.getTrackedGoalView();
        const state = session.state;
        const action = campaignAction(state, this.params.config);
        const order = cardFrame(dock, 520, 62, 0, goal ? 186 : 108, {
            fill: ThemeColors.hudSurface,
            accent: Palette.vermilion,
            topRibbon: true,
            radius: Radius.card,
            name: 'city-order',
        });
        const badge = roundRect(order, 78, 32, Radius.chip, Palette.vermilion, -206, 0, 'order-badge');
        label(badge, '军令', 19, ThemeColors.white);
        labelLeft(order, action.title + '  ›', 390, 23, Palette.text, -156, 0);
        this.onTap(order, () => openCampaignAction(nav, action, { route: ROUTE.city }));
        if (goal) {
            const strip = cardFrame(dock, 706, 76, 0, 108, {
                fill: ThemeColors.hudSurface,
                accent: goal.done ? Palette.heal : Palette.gold,
                topRibbon: true,
                radius: Radius.card,
                name: 'tracked-goal',
            });
            labelLeft(strip, (goal.done ? '已完成 · ' : '追踪 · ') + goal.name + '  ›', 666, 23,
                goal.done ? Palette.heal : Palette.gold, -330, 16);
            labelLeft(strip, goal.missingText + ' ｜ ' + goal.whereText, 666, 19, Palette.dim, -330, -16);
            this.onTap(strip, () => {
                const item = Object.values(state.items).find(it => it.blueprintId === goal.blueprintId);
                const recipe = this.params.config.equipment.find(row => row.id === goal.blueprintId);
                // P1-2 追踪来源：绑定专属（来源 hero:*）不再引去地图/探索——进绑定武将的详情与列传。
                const boundHeroUid = recipe?.sourceMapId?.startsWith('hero:')
                    ? 'hero:' + recipe.sourceMapId.slice(5) : undefined;
                if (item) nav.openEquipmentDetail({ itemUid: item.uid, from: 'workshop' });
                else if (goal.done) nav.openWorkshop(undefined, 'equip');
                else if (state.knownBlueprintIds.includes(goal.blueprintId)) nav.openWorkshop(goal.blueprintId);
                else if (recipe?.sourceMapId?.startsWith('tower-')) {
                    const floor = Number(recipe.sourceMapId.slice(6));
                    nav.openTower(floor <= state.tower.maxUnlocked ? floor : undefined);
                }
                else if (boundHeroUid && state.heroes[boundHeroUid]) nav.openHeroDetail({ heroUid: boundHeroUid });
                else if (boundHeroUid) nav.openTavern();
                else nav.openExpedition(recipe?.sourceMapId);
            });
        }
    }
}
