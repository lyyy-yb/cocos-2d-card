import { enemyTroop, styles, squadStyle, troopName } from '../domain/fieldTactics';
import { heroJobs } from '../contract/heroJobs';
import { guanduCamps, rescueEvent, springCount, trainingLimit } from '../domain';
import { CHIBI_PLAN_FLAG } from '../domain/personalStories';
import { beaconFog, earlyIntel, fireShips } from '../domain/battle-adapter';
import { marchWarning } from './actionHints';
import { offerRewardReturn, quickJumpBar } from './components';
import { formationHealth } from '../domain/session';
import { BlockInputEvents, Color, EventTouch, Graphics, Mask, Node } from 'cc';
import { SgPage, PAGE_TOP, ROUTE } from './page';
import { MAP_CARD_STEP, mapFocusOffset, bottomSheetCenterY, expeditionSupplySummary, gridCellIconOf, landscapeCover, revealedCells, wrapText } from './layout';
import { GUIDE_BANNER_HEIGHT } from './guide';
import { menuBottomInset, pageInsets, pageSize } from './kit';
import { bottomScrimBand, button, cardFrame, FontSize, iconGlyph, label, labelLeft, make, outline, Palette, panel as uiPanel, Radius, rect, roundRect } from '../../ui/Ui';
import { assetRepo, attachSprite } from '../../core/AssetRepo';
import { isDarkTheme, ThemeColors } from '../../ui/framework/Theme';
import { ExpeditionLandscape } from './expeditionLandscape';
import type { ExpeditionObjective, GridCellView, PathPreview } from '../domain/types';
import { buildGrid, cellKey, parseCellKey } from '../domain/grid';
import type { GameSession } from '../domain/types';
import { onAppHide, onAppShow } from '../platform/lifecycle';

/**
 * 网格交互保持固定步进，根据可见高度和地图大小计算视窗。
 */
// 以底图留白表示未探索区域。格子只在已知位置绘制，远山不会透露隐藏点位。
const CELL = 82;
const STEP = 84;
const WINDOW_Y = 0;
const LONG_PRESS_MS = 600;

/**
 * 探索页（full 层）：地图选择 + 网格远征。
 *
 * <p>M4 交互：局部大格子视窗（默认跟随队伍），单击相邻可翻开格走一步；
 * 单击远格先给路径预览，确认后才走；长按远格是带提示的快捷寻路。
 * 拖动查看进入自由镜头，提供「回到队伍」。所有移动仍走 session.moveTo，
 * 战斗/事件/扎营/回城的 pending 语义完全由领域层裁决。
 */
export class ExpeditionView extends SgPage {
    private notice = '';
    private mapLayer: Node | null = null;
    private readonly landscape = new ExpeditionLandscape();
    private overviewOpen = false;
    /** P6：true 时镜头不再抢回队伍位置，玩家拖动画面后进入自由查看。 */
    private freeCamera = false;
    /** P6：当前镜头中心格；每次渲染由队伍位置或自由查看状态决定。 */
    private cameraPos: { x: number; y: number } | null = null;
    /** 待确认的远格路径预览。 */
    private previewTarget: { x: number; y: number } | null = null;
    private previewResult: PathPreview | null = null;
    private campOpen = false;
    /** 悬浮信息窗：携带 / 入仓 / 位置 / 机制等次要状态，避免常驻挤占地图。 */
    private infoOpen = false;
    private dragged = false;
    private dragStartX = 0;
    private dragStartY = 0;
    private objectiveOpen = false;
    private battleConfirm: { x: number; y: number; kind: 'battle' | 'elite' | 'boss' } | null = null;
    private retreatConfirm = false;
    private longPressed = false;
    private longPressTimer: ReturnType<typeof setTimeout> | null = null;
    private crewOpen = false;
    private scrollConfirm = false;
    private marching: { x: number; y: number; runId: string; battleKey: string } | null = null;
    private pendingTransition = '';
    private westHintRun = '';

    private focusMap(): void {
        if (this.params.session.state.expedition) return;
        const ids = this.params.config.maps.slice().sort((a, b) => a.order - b.order).map(m => m.id);
        this.scrollToOffset(mapFocusOffset(ids, this.params.focusMapId));
    }

    init(params: unknown): void {
        super.init(params);
        this.focusMap();
        this.onCleanup(onAppHide(() => {
            this.marching = null;
            this.pendingTransition = '';
            if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
        }));
        this.onCleanup(onAppShow(() => {
            if (this.root.activeInHierarchy) this.render();
        }));
    }

    onShow(params?: unknown): void {
        // 从战斗或编队返回时先清理挂起的过场锁和旧拖拽状态，避免待战底栏被藏住或首次点击被吞。
        this.pendingTransition = '';
        this.dragged = false;
        const march = this.marching;
        if (!march) {
            // 从工坊返回只刷新解锁状态，保留玩家离开前的滚动位置。
            const newEntry = params && params !== this.params;
            super.onShow(params);
            if (newEntry) this.focusMap();
            return;
        }
        const { session } = this.params;
        const won = session.state.settlements[march.battleKey]?.outcome === 'win';
        if (!won || session.state.expedition?.id !== march.runId) {
            this.marching = null;
            super.onShow(params);
            return;
        }
        super.onShow(params);
        this.delay(1200, () => {
            if (this.marching !== march || !this.root.activeInHierarchy) return;
            this.marching = null;
            const run = session.state.expedition;
            if (run?.id !== march.runId || run.pendingSettlementKey || run.pendingEventId) {
                this.render();
                return;
            }
            const preview = session.previewPath(march.x, march.y);
            const warning = preview && marchWarning(preview.rationCost, run.rations ?? 0, preview.risks);
            if (warning && preview) {
                this.previewTarget = { x: march.x, y: march.y };
                this.previewResult = preview;
                this.notice = warning;
                this.render();
                return;
            }
            if (!preview?.steps || !preview.affordable
                || this.confirmKnownThreat(preview, march.x, march.y)) {
                this.notice = '已停止行军，请确认路线与粮草。';
                this.render();
                return;
            }
            this.moveOnMap(march.x, march.y, true);
        });
    }

    onHide(): void {
        if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
        this.marching = null;
        this.pendingTransition = '';
    }

    destroy(): void {
        if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
        this.landscape.dispose();
        super.destroy();
    }

    protected renderContent(): void {
        this.mapLayer?.removeFromParent();
        this.mapLayer?.destroy();
        this.mapLayer = null;
        const content = this.beginInkRender('探索', '');
        const { session } = this.params;
        const state = session.state;
        if (this.pageBackground) {
            const { w, h } = pageSize(this.root);
            // 地图列表也使用下一个开放章节的景色，不额外打包一张通用行军图。
            const next = this.params.config.maps.find(m => state.maps[m.id]?.unlocked && !state.maps[m.id].firstCleared);
            const scene = state.expedition?.mapId ?? next?.id ?? 'map-01';
            void this.landscape.mount(this.pageBackground, scene, w, h, isDarkTheme());
        }

        if (state.expedition) {
            if (state.expedition.mode === 'grid') {
                this.hideChrome();
                // 网格模式铺满全屏、自己管镜头：遮罩会裁掉越界的悬浮 HUD，所以关掉列表滚动。
                this.setScrollEnabled(false);
                const { w, h } = pageSize(this.root);
                this.mapLayer = make('expedition-fullscreen', this.root, w, h);
                this.renderGrid(this.mapLayer);
            } else {
                this.showChrome();
                this.setScrollEnabled(true);
                this.renderLinearRun(content, state.expedition.mapId);
            }
            return;
        }

        this.showChrome();
        this.setScrollEnabled(true);
        this.notice = '';
        this.freeCamera = false;
        this.cameraPos = null;
        this.previewTarget = null;
        this.campOpen = false;
        this.infoOpen = false;
        this.overviewOpen = false;
        this.crewOpen = false;
        this.scrollConfirm = false;
        this.objectiveOpen = false;
        this.battleConfirm = null;
        this.retreatConfirm = false;
        const { nav } = this.params;
        quickJumpBar(content, [
            { label: '出征', active: true, onTap: () => undefined },
            { label: '编队', onTap: () => nav.openFormation() },
            { label: '战术', onTap: () => nav.openTactics() },
            { label: '医帐', onTap: () => nav.openRecover() },
        ], { y: PAGE_TOP + 46 });
        const supply = expeditionSupplySummary(
            state.resources.food,
            this.params.config.balance.rationsPerFood ?? 1,
            this.params.config.balance.maxRations ?? 60,
            this.params.config.balance.carryCapacity ?? 60,
        );
        const deployedCount = state.formation.filter((uid): uid is string => uid !== null).length;
        const supplyBar = cardFrame(content, 694, 54, 0, PAGE_TOP - 12, {
            fill: ThemeColors.cardBg,
            accent: supply.rations === 0 || deployedCount < 4 ? Palette.hpEnemy : Palette.jade,
            radius: Radius.button,
            name: 'supply-summary',
        });
        label(supplyBar, `${supply.line} · 在阵 ${deployedCount}/6`, 18,
            supply.rations === 0 || deployedCount < 4 ? Palette.hpEnemy : Palette.text, 0, 0);

        const sortedMaps = this.params.config.maps.slice().sort((a, b) => a.order - b.order);
        const startY = PAGE_TOP - 188;
        const cardW = 338;
        const cardH = 266;
        const rowStep = 280;
        sortedMaps.forEach((map, idx) => {
            const mapState = state.maps[map.id];
            const cx = idx % 2 === 0 ? -174 : 174;
            const cy = startY - Math.floor(idx / 2) * rowStep;
            const accent = mapState.firstCleared ? Palette.heal : mapState.unlocked ? Palette.gold : undefined;
            const card = cardFrame(content, cardW, cardH, cx, cy, {
                fill: mapState.unlocked ? ThemeColors.cardBg : ThemeColors.insetBg,
                accent,
                topRibbon: mapState.unlocked,
                name: `map:${map.id}`,
            });
            // 上半部实景风物横幅（bg-landscape-map-01..08）
            const bannerW = cardW - 18;
            const bannerH = 114;
            const bannerBox = roundRect(card, bannerW, bannerH, Radius.avatar, ThemeColors.recessBg, 0, 62, `map-art:${map.id}`);
            bannerBox.addComponent(Mask).type = Mask.Type.GRAPHICS_RECT;
            void assetRepo.uiFrame('bg-landscape-' + map.id).then((frame) => {
                if (!bannerBox.isValid || !frame) return;
                const sz = landscapeCover(bannerW, bannerH, frame.originalSize.width, frame.originalSize.height);
                const sp = attachSprite(bannerBox, frame, sz.width, sz.height, `map-bg-${map.id}`);
                sp.setPosition(0, sz.y);
            });
            const statusText = mapState.firstCleared ? '已首通' : mapState.unlocked ? '可出征' : '未解锁';
            const statusBg = mapState.firstCleared ? Palette.heal : mapState.unlocked ? Palette.accent : Palette.dim;
            const statusTag = roundRect(card, 74, 26, Radius.chip, statusBg, bannerW / 2 - 42, 102, 'map-status');
            label(statusTag, statusText, 17, ThemeColors.white);
            bottomScrimBand(card, bannerW, 40, 0, 25, Radius.chip, 'map-title-scrim');
            label(card, map.name, 22, ThemeColors.white, 0, 25);

            const bossRow = this.params.config.enemies.find((e) => e.id === map.bossEnemyId);
            const guards = map.id === 'map-07' ? '孟获·祝融' : bossRow?.name ?? '';
            const limit = mapState.unlocked && !mapState.firstCleared ? trainingLimit(map.id) : 0;
            const line1 = mapState.unlocked
                ? `推荐战力 ${map.recommendedPower} · 守将 ${guards}`
                : lockText(state, map, this.params.config.maps);
            label(card, line1.length > 18 ? line1.slice(0, 18) + '…' : line1, 17, mapState.unlocked ? Palette.text : Palette.dim, 0, -16);
            const line2 = mapState.firstCleared
                ? `最高评分 ${mapState.bestScore}${map.weaponJade ? ' · 兵玉已获' : ''}`
                : (limit ? `首通4倍经验至${limit}级` : (map.weaponJade ? `首通赠 ${map.weaponJade.name}` : `带粮 ${supply.rations} 格`));
            label(card, line2, 17, mapState.firstCleared ? Palette.heal : Palette.gold, 0, -44);

            if (mapState.unlocked) {
                const estate = mapState.firstCleared && map.estate;
                if (estate) {
                    button(card, mapState.firstCleared ? '再战' : '出征', 152, 46, -78, -92, () => {
                        const r = session.startExpedition(map.id);
                        this.params.audio.sfx(r.ok ? 'victory' : 'click');
                        if (!r.ok) this.failToast(r, '出征');
                        this.render();
                    }, mapState.firstCleared ? Palette.panelLight : Palette.accent, 21);
                    button(card, '分城', 138, 46, 78, -92,
                        () => this.params.nav.openManor(map.id), Palette.panelLight, 20);
                } else {
                    button(card, mapState.firstCleared ? '再战此图' : '立即出征', 296, 46, 0, -92, () => {
                        const r = session.startExpedition(map.id);
                        this.params.audio.sfx(r.ok ? 'victory' : 'click');
                        if (!r.ok) this.failToast(r, '出征');
                        this.render();
                    }, mapState.firstCleared ? Palette.panelLight : Palette.accent, 21);
                }
            } else if ((!map.unlock.bossMapId || state.maps[map.unlock.bossMapId]?.firstCleared) && map.unlock.buildingId === 'workshop') {
                button(card, '去工坊升级', 296, 46, 0, -92, () =>
                    this.params.nav.openWorkshop(undefined, undefined, undefined, { route: ROUTE.expedition, objectId: map.id }),
                    Palette.panelLight, 20);
            } else {
                const lockBar = roundRect(card, 296, 44, Radius.chip, ThemeColors.recessBg, 0, -92);
                label(lockBar, '暂未解锁', 18, Palette.dim);
            }
        });

        const y = startY - Math.ceil(sortedMaps.length / 2) * rowStep + 22;
        const deployed = state.formation.filter((uid): uid is string => uid !== null).length;
        const risk = deployed < 4 ? ` · 当前 ${deployed}/6 人，缺 ${4 - deployed} 人建议先补员` : '';
        const note = `出征把食物换成粮草；撤退保留已入仓奖励，未完成的战斗不结算。${risk}`;
        wrapText(note, 32).forEach((line, i) => {
            labelLeft(content, line, 690, 19, deployed < 4 ? Palette.accent : Palette.dim, -345, y - 16 - i * 26);
        });
    }

    /** M4 网格远征整页：紧凑 HUD + 目标 + 大格子视窗 + 底部动作。 */
    private renderGrid(content: Node): void {
        const { session, config } = this.params;
        const view = session.gridView();
        if (!view) {
            this.renderLinearRun(content, session.state.expedition!.mapId);
            return;
        }
        // 镜头拖动结束后重置。
        this.dragged = false;
        // 长按中途可能重画预览，保留标记直到下一次 TOUCH_START，避免抬手再次移动。
        const expedition = session.state.expedition!;
        const map = config.maps.find((m) => m.id === expedition.mapId)!;
        const pendingBattle = !!expedition.pendingSettlementKey;
        const pendingEvent = !!expedition.pendingEventId;
        const canAct = !pendingBattle && !pendingEvent && !this.marching;
        if (!this.freeCamera || !this.cameraPos) this.cameraPos = { ...view.pos };
        const centerX = Math.max(0, Math.min(map.grid!.width - 1, this.cameraPos.x));
        const centerY = Math.max(0, Math.min(map.grid!.height - 1, this.cameraPos.y));

        const { w, h } = pageSize(this.root);
        const insets = pageInsets();
        // 顶栏高 124，留出半高和间距，让按钮完整避开微信胶囊、刘海与状态栏。
        const barY = h / 2 - Math.max(102, insets.top + 78, menuBottomInset() + 78);
        const hudBottomY = barY - 62;
        const hasDismissibleOverlay = this.overviewOpen || this.infoOpen || this.crewOpen || this.scrollConfirm
            || this.objectiveOpen || !!this.battleConfirm || this.retreatConfirm || this.campOpen || !!this.previewResult;
        const guide = !!session.getGuideStep(this.routeName);
        const mapBottom = -h/2 + insets.bottom + (guide ? GUIDE_BANNER_HEIGHT + 36 : 0);
        const miniX = w/2-80;
        const miniY = mapBottom + 148;
        const showMini = canAct && !hasDismissibleOverlay && h >= 1180;
        const canLeave = canAct && !hasDismissibleOverlay;

        const dark = isDarkTheme();
        const viewport = make('map-viewport', content, w, h);

        const known = revealedCells(view.cellStates);
        const cells = new Map(known.map((c) => [cellKey(c.x, c.y), c]));
        const openable = new Set(view.openable);
        const route = new Set(this.previewResult?.path ?? []);
        const { width, height } = map.grid!;
        const halfCols = Math.ceil(w / (2 * STEP)) + 1;
        const halfRows = Math.ceil(h / (2 * STEP)) + 1;

        // 只连通已经揭示的格子，给山水留出完整的轮廓。
        const roadNode = make('road-links', viewport, w, h, 0, 0);
        const roadG = roadNode.addComponent(Graphics);
        roadG.lineWidth = 10;
        const edge = (CELL - 4) / 2;
        roadG.strokeColor = dark ? new Color(154, 208, 199, 138) : new Color(64, 133, 122, 142);
        for (let dy = -halfRows; dy <= halfRows; dy += 1) {
            for (let dx = -halfCols; dx <= halfCols; dx += 1) {
                const x = centerX + dx;
                const y = centerY + dy;
                if (x < 0 || y < 0 || x >= width || y >= height) continue;
                if (!cells.has(cellKey(x, y))) continue;
                const cx = dx * STEP;
                const cy = dy * STEP - 18;
                if (cells.has(cellKey(x + 1, y))) {
                    roadG.moveTo(cx + edge, cy);
                    roadG.lineTo(cx + STEP - edge, cy);
                }
                if (cells.has(cellKey(x, y + 1))) {
                    roadG.moveTo(cx, cy + edge);
                    roadG.lineTo(cx, cy + STEP - edge);
                }
            }
        }
        roadG.stroke();

        for (let dy = -halfRows; dy <= halfRows; dy += 1) {
            for (let dx = -halfCols; dx <= halfCols; dx += 1) {
                const x = centerX + dx;
                const y = centerY + dy;
                const cx = dx * STEP;
                const cy = dy * STEP - 18;
                if (x < 0 || y < 0 || x >= width || y >= height) continue;
                const key = cellKey(x, y);
                const cell = cells.get(key);
                if (!cell) continue;
                const state = cell.state;
                const node = roundRect(viewport, edge * 2, edge * 2, 12, cellColor(cell, dark), cx, cy, `cell:${key}`);
                if (state === 'openable' || state === 'current') {
                    const g = make(`frame:${key}`, node, CELL, CELL).addComponent(Graphics);
                    g.lineWidth = 4;
                    g.strokeColor = state === 'current'
                        ? dark ? new Color(249, 199, 110) : new Color(181, 106, 28)
                        : dark ? new Color(112, 218, 195) : new Color(29, 125, 112);
                    g.roundRect(-edge, -edge, edge * 2, edge * 2, 12);
                    g.stroke();
                }

                // 火炬和其他格子共享安全区，拖动后可露出半格，但不能点到被挡住的格子。
                const canTap = canAct && !hasDismissibleOverlay
                    && cy + CELL / 2 <= hudBottomY && cy - CELL / 2 >= mapBottom && Math.abs(cx) + CELL / 2 <= w / 2
                    && !(showMini && Math.abs(cx - miniX) < 64 + CELL / 2 && Math.abs(cy - miniY) < 64 + CELL / 2)
                    && !(canLeave && Math.abs(cx - (-w / 2 + 96)) < 80 + CELL / 2 && Math.abs(cy - miniY + 38) < 41 + CELL / 2);
                if (state === 'current') {
                    // 光圈在火炬下方，避免遮住邻格标签。
                    const halo = make('torch-light', node, CELL, CELL).addComponent(Graphics);
                    halo.fillColor = new Color(255, 187, 74, dark ? 46 : 35);
                    halo.circle(0, 0, 46);
                    halo.fill();
                    halo.fillColor = new Color(255, 208, 112, dark ? 105 : 86);
                    halo.circle(0, 0, 30);
                    halo.fill();
                    const fire = make('party-torch', node, 64, 64);
                    this.skinGridIcon(fire, 'sgcity-item-torch');
                    if (canTap) node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                        if (this.dragged) return;
                        e.propagationStopped = true;
                        this.openCamp();
                    });
                    continue;
                }
                const icon = gridCellIconOf(cell);
                if (icon) {
                    const art = make('icon', node, 50, 50, 0, 8);
                    this.skinGridIcon(art, icon);
                }
                const mark = cell.gate?.requiresFlag === 'tiger-token' && !cell.gate.hasFlag ? '缺军令'
                    : cell.gate && cell.gate.current < cell.gate.required ? '未达标' : landmarkName(cell);
                if (mark) {
                    const isThreat = cell.danger || cell.type === 'boss' || cell.type === 'elite' || cell.type === 'battle';
                    const markColor = isThreat ? (dark ? new Color(255, 179, 157) : new Color(150, 53, 39))
                        : state === 'memory' ? Palette.dim : dark ? new Color(207, 240, 230) : new Color(20, 84, 78);
                    const pillW = Math.max(44, mark.length * 18 + 10);
                    const pillColor = isThreat ? (dark ? new Color(74, 36, 34) : new Color(255, 237, 228))
                        : dark ? new Color(16, 43, 50, 249) : new Color(246, 253, 248, 250);
                    const pill = roundRect(node, pillW, 24, Radius.chip, pillColor, 0, -24);
                    label(pill, mark, FontSize.XS, markColor, 0, 0);
                }
                if (route.has(key)) {
                    const target = x === this.previewTarget?.x && y === this.previewTarget?.y;
                    outline(node, CELL - 6, CELL - 6, target ? Palette.heal : Palette.gold, target ? 5 : 3);
                    roundRect(node, 12, 12, 6, Palette.gold, -CELL / 2 + 12, CELL / 2 - 12);
                }
                if (!canTap) continue;
                this.bindCell(node, x, y, openable.has(key));
            }
        }

        roundRect(content, w - 24, 124, Radius.card, ThemeColors.hudSurface, 0, barY, 'top-hud-shade');
        const rationText = `粮草 ${view.rations}${view.stepsAfterEmpty ? `（断粮 ${view.stepsAfterEmpty}/${config.balance.rationGraceSteps}）` : `（约${view.rations}格）`}`;
        const obj = view.objective;
        const hudBox = make('hud-left', content, 344, 100, -172, barY + 2);
        if (obj) {
            hudBox.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.closeOverlays();
                this.objectiveOpen = true;
                this.render();
            });
        }
        labelLeft(hudBox, clip(`${this.freeCamera ? '自由查看 · ' : ''}${map.name}（${view.pos.x},${view.pos.y}）`, 18),
            346, 24, Palette.text, -172, 32);
        labelLeft(hudBox, `负重 ${view.load}/${view.capacity} · ${rationText}`,
            346, 19, view.rations === 0 ? Palette.hpEnemy : Palette.text, -172, 2);
        if (obj) {
            labelLeft(hudBox, clip(`目标：${obj.main.done ? '主目标达成' : obj.main.text}`, 18),
                346, 18, obj.main.done ? Palette.heal : Palette.dim, -172, -26);
        }
        const west = known.find(c => c.type === 'quest' && c.label?.includes('西烽火'));
        if (map.id === 'map-01' && west && !west.taken && this.westHintRun !== expedition.id && canLeave) {
            this.westHintRun = expedition.id;
            this.notice = '点亮西烽火，看得更远，也能削弱张角的妖雾';
        }
        if (this.notice) {
            const noticePill = roundRect(content, 576, 42, Radius.chip, new Color(28, 69, 66, 246), 0, hudBottomY - 12, 'expedition-notice');
            label(noticePill, clip(this.notice, 28), 19, new Color(255, 248, 244, 255), 0, 0);
        }

        // 顶部操作区与地图使用同一套明暗主题。
        this.renderSideActions(content, canAct, barY + 6, w, !!obj?.main.done);

        // ---- 左下角「暂离回城」无边线明暗自适应色块胶囊 ----
        if (canLeave) {
            const leaveBtn = roundRect(content, 152, 82, Radius.card, ThemeColors.hudSurface, -w / 2 + 96, miniY - 38, 'btn:暂离回城');
            label(leaveBtn, '‹ 暂离回城', 22, ThemeColors.btnNormalText, 0, 16);
            label(leaveBtn, '保留进度与行囊', 17, Palette.dim, 0, -17);
            leaveBtn.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.params.audio.sfx('click');
                this.params.nav.back();
            });
        }

        // ---- 右下角实时缩略小地图（点击展开全图总览） ----
        if (showMini) {
            this.renderMiniMap(content, known, width, height, miniX, miniY);
        }

        // P6：拖动查看地图——只在拖动结束时进入自由镜头，不误触移动。
        viewport.on(Node.EventType.TOUCH_START, (e: EventTouch) => {
            this.dragged = false;
            const p = e.getUILocation();
            this.dragStartX = p.x;
            this.dragStartY = p.y;
        });
        viewport.on(Node.EventType.TOUCH_MOVE, (e: EventTouch) => {
            const p = e.getUILocation();
            const dx = p.x - this.dragStartX;
            const dy = p.y - this.dragStartY;
            if (Math.hypot(dx, dy) < 12) return;
            this.dragged = true;
            if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
            if (Math.max(Math.abs(dx), Math.abs(dy)) < 36) return;
            this.freeCamera = true;
            const stepX = Math.abs(dx) >= Math.abs(dy) ? (dx > 0 ? -1 : 1) : 0;
            const stepY = Math.abs(dy) > Math.abs(dx) ? (dy > 0 ? 1 : -1) : 0;
            this.dragStartX = p.x;
            this.dragStartY = p.y;
            this.cameraPos = {
                x: Math.max(0, Math.min(map.grid!.width - 1, (this.cameraPos?.x ?? centerX) + stepX)),
                y: Math.max(0, Math.min(map.grid!.height - 1, (this.cameraPos?.y ?? centerY) + stepY)),
            };
        });
        viewport.on(Node.EventType.TOUCH_END, () => {
            const wasDragged = this.dragged;
            this.dragged = false;
            if (wasDragged) this.render();
        });
        viewport.on(Node.EventType.TOUCH_CANCEL, () => {
            const wasDragged = this.dragged;
            this.dragged = false;
            if (wasDragged) this.render();
        });
        const pending = pendingBattle || pendingEvent;
        if (hasDismissibleOverlay || (pending && !this.pendingTransition)) {
            const mask = rect(content, w, Math.max(h, 2400), ThemeColors.modalMask, 0, 0, 'explore-mask');
            mask.addComponent(BlockInputEvents);
            if (hasDismissibleOverlay && !(pending && !this.pendingTransition)) {
                mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                    e.propagationStopped = true;
                    this.closeOverlays();
                    this.render();
                });
            }
        }
        const stopSheetTouch = (sheet: Node): Node => {
            sheet.addComponent(BlockInputEvents);
            sheet.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
            });
            return sheet;
        };
        if (this.overviewOpen) {
            const step = Math.floor(Math.min(600 / width, (h - 340) / height));
            const sheetH = height * step + 170;
            const sheet = stopSheetTouch(uiPanel(content, 680, sheetH, 0, 0, 'overview-sheet'));
            const pct = obj ? obj.full.percent : Math.round((known.length / Math.max(1, width * height)) * 100);
            label(sheet, `${map.name} · 已探 ${pct}%`, 26, Palette.gold, 0, height * step / 2 + 48);
            for (const cell of known) {
                const x = (cell.x - (width - 1) / 2) * step;
                const y = (cell.y - (height - 1) / 2) * step + 6;
                const tile = rect(sheet, step - 3, step - 3, cellColor(cell, dark), x, y);
                if (cell.state === 'current') outline(tile, step - 3, step - 3, Palette.gold, 2);
                label(tile, cell.state === 'current' ? '队' : cellGlyph(cell), 17,
                    cell.state === 'current' ? Palette.gold : Palette.text);
            }
            label(sheet, '队:当前 · 帅:首领 · 菁:精英 · 宝:宝箱 · 营:据点', FontSize.XS, Palette.dim, 0, -height * step / 2 - 14);
            button(sheet, '返回探索', 180, 48, 0, -height * step / 2 - 52, () => {
                this.overviewOpen = false;
                this.render();
            }, Palette.panelLight, 20);
        } else if (this.infoOpen) {
            const sheet = stopSheetTouch(uiPanel(content, 640, 210, 0, 0, 'expedition-info'));
            labelLeft(sheet, `携带 ${bagText(view.carried)}`, 592, 22, Palette.gold, -296, 55);
            labelLeft(sheet, `已入仓 ${bagText(view.secured)}`, 592, 22, Palette.heal, -296, 12);
            button(sheet, '关闭', 140, 48, 0, -55, () => { this.infoOpen = false; this.render(); });
        } else if (this.crewOpen) {
            const sheet = stopSheetTouch(uiPanel(content, 640, 442, 0, 0, 'expedition-crew'));
            label(sheet, '出征队伍', 28, Palette.gold, 0, 180);
            session.state.formation.filter((uid): uid is string => !!uid).forEach((uid, i) => {
                const hero = session.getHeroDetail(uid);
                if (!hero) return;
                const row = config.heroes.find(h => h.id === hero.heroId);
                const role = row ? heroJobs[row.jobId].job : '';
                labelLeft(sheet, `${hero.name} · ${role} · ${hero.injured ? `重伤 ${hero.injured} 层` : '健康'}`,
                    554, 22, hero.injured ? Palette.hpEnemy : Palette.text, -277, 122 - i * 46);
            });
            button(sheet, '返回地图', 150, 48, 0, -174, () => { this.crewOpen = false; this.render(); });
        } else if (this.scrollConfirm && canAct) {
            const sheet = stopSheetTouch(uiPanel(content, 640, 218, 0, 0, 'scroll-confirm'));
            label(sheet, '结束本次远征 · 消耗银两 1', 23, Palette.text, 0, 61);
            label(sheet, '保留已入仓物资，行囊按仓库容量带回', 20, Palette.dim, 0, 18);
            button(sheet, '确认回城', 180, 52, -112, -46, () => {
                this.scrollConfirm = false;
                const result = session.useScroll();
                if (result.ok) { this.params.nav.back(); return; }
                this.notice = result.message;
                this.render();
            }, Palette.accent, 22);
            button(sheet, '取消', 180, 52, 112, -46, () => { this.scrollConfirm = false; this.render(); });
        } else if (this.objectiveOpen && obj) this.renderObjective(content, obj);
        else if (this.battleConfirm && canAct) this.renderBattleConfirm(content);
        else if (this.retreatConfirm && canAct) this.renderRetreatConfirm(content, view);
        else this.renderBottom(content, canAct, view, pendingBattle, pendingEvent, guide ? mapBottom : null);
        if (this.marching && !pendingBattle) {
            button(content, '停止行军', 180, 56, 0, Math.max(-h / 2 + insets.bottom + 70, mapBottom + 40), () => {
                this.marching = null;
                this.render();
            });
        }
    }

    /** 关闭全部可互关的地图浮层，确保右侧悬浮栏与火炬扎营之间不会叠层。 */
    private closeOverlays(): void {
        this.overviewOpen = false;
        this.infoOpen = false;
        this.crewOpen = false;
        this.scrollConfirm = false;
        this.objectiveOpen = false;
        this.battleConfirm = null;
        this.retreatConfirm = false;
        this.campOpen = false;
        this.previewTarget = null;
        this.previewResult = null;
    }

    private openCamp(): void {
        this.closeOverlays();
        this.campOpen = true;
        this.render();
    }

    /** 右下角实时缩略雷达小地图：显示已探区域、队伍金点与 Boss/精英红点，点击展开全图。 */
    private renderMiniMap(
        content: Node,
        known: readonly GridCellView[],
        width: number,
        height: number,
        cx: number,
        cy: number,
    ): void {
        const boxW = 128;
        const boxH = 128;
        const mini = roundRect(content, boxW, boxH, Radius.card, ThemeColors.hudSurface, cx, cy, 'mini-map');
        const pad = 12;
        const dot = Math.max(5, Math.floor(Math.min((boxW - pad * 2) / width, (boxH - pad * 2 - 14) / height)));
        const g = make('mini-dots', mini, boxW, boxH, 0, 8).addComponent(Graphics);
        for (const cell of known) {
            const px = (cell.x - (width - 1) / 2) * dot;
            const py = (cell.y - (height - 1) / 2) * dot;
            if (cell.state === 'current') {
                g.fillColor = Palette.gold;
                g.rect(px - dot / 2, py - dot / 2, dot, dot);
            } else if ((cell.type === 'boss' || cell.type === 'elite') && !cell.cleared) {
                g.fillColor = Palette.hpEnemy;
                g.rect(px - dot / 2 + 0.5, py - dot / 2 + 0.5, dot - 1, dot - 1);
            } else if (cell.type === 'chest' && !cell.taken) {
                g.fillColor = new Color(230, 178, 72, 230);
                g.rect(px - dot / 2 + 0.5, py - dot / 2 + 0.5, dot - 1, dot - 1);
            } else {
                g.fillColor = cell.state === 'memory' ? Palette.dim : Palette.jade;
                g.rect(px - dot / 2 + 1, py - dot / 2 + 1, Math.max(2, dot - 2), Math.max(2, dot - 2));
            }
            g.fill();
        }
        label(mini, '缩略图', FontSize.XS, Palette.dim, 0, -boxH / 2 + 15);
        mini.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            e.propagationStopped = true;
            this.closeOverlays();
            this.overviewOpen = true;
            this.render();
        });
    }

    private renderSideActions(content: Node, canAct: boolean, barY: number, pageW: number, canReturn: boolean): void {
        const actions: Array<[string, string, () => void, boolean?]> = [
            ['全图', 'explore', () => { this.closeOverlays(); this.overviewOpen = true; this.render(); }],
            ['行囊', 'warehouse', () => { this.closeOverlays(); this.infoOpen = true; this.render(); }],
            ['队伍', 'formation', () => { this.closeOverlays(); this.crewOpen = true; this.render(); }],
        ];
        if (canAct) {
            if (canReturn) {
                actions.push(['回城', 'warehouse', () => {
                    offerRewardReturn(content, this.params.session, () => this.params.nav.back(), true);
                }]);
            } else {
                actions.push(['回卷', 'blueprint', () => { this.closeOverlays(); this.scrollConfirm = true; this.render(); }]);
            }
            actions.push(['撤退', 'back', () => { this.closeOverlays(); this.retreatConfirm = true; this.render(); }, true]);
        }
        if (this.freeCamera) {
            actions.push(['回队', 'explore', () => { this.freeCamera = false; this.cameraPos = null; this.render(); }]);
        }
        const dark = isDarkTheme();
        const stepX = actions.length > 5 ? 58 : 66;
        const rightEdge = pageW / 2 - 54;
        const startX = rightEdge - (actions.length - 1) * stepX;
        actions.forEach(([text, icon, run, danger], i) => {
            const x = startX + i * stepX;
            const holder = make(`hud-act:${text}`, content, 58, 76, x, barY);
            const g = holder.addComponent(Graphics);
            g.fillColor = danger ? (dark ? new Color(79, 44, 42) : new Color(253, 232, 225))
                : dark ? new Color(36, 66, 71) : new Color(221, 240, 235);
            g.circle(0, 10, 26);
            g.fill();
            const tint = danger ? (dark ? new Color(255, 165, 148) : new Color(171, 62, 44)) : Palette.jade;
            iconGlyph(holder, icon, 0, 10, 24, tint);
            label(holder, text, 18, danger ? tint : Palette.text, 0, -28);
            holder.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                run();
            });
        });
    }

    private renderObjective(content: Node, obj: ExpeditionObjective): void {
        const sheet = uiPanel(content, 660, 316, 0, WINDOW_Y, 'objective-sheet');
        sheet.addComponent(BlockInputEvents);
        sheet.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; });
        label(sheet, `主目标：${obj.main.text}`, 24, obj.main.done ? Palette.heal : Palette.gold, 0, 118);
        label(sheet, clip(obj.main.hint, 27), FontSize.S, Palette.text, 0, 77);
        label(sheet, `全探索：${obj.full.text} · ${obj.full.revealed}/${obj.full.total}（${obj.full.percent}%）`,
            19, Palette.text, 0, 39);
        label(sheet, obj.mechanic ? clip(`${obj.mechanic.name}：${obj.mechanic.text}`, 32) : '暂无额外机制提示',
            FontSize.XS, Palette.dim, 0, 4);
        const exp = this.params.session.state.expedition;
        if (exp?.mapId === 'map-03') {
            const ships = fireShips(exp.flags);
            label(sheet, earlyIntel(exp.mapId, exp.flags)[0] + ` · 已清 ${2 - ships.left}/2`, 20, Palette.gold, 0, -32);
            if (exp.flags?.includes(CHIBI_PLAN_FLAG)) label(sheet, '个人剧情 · 已读火攻图，带周瑜击败守将', 19, Palette.dim, 0, -68);
        } else if (exp?.mapId === 'map-01') {
            label(sheet, earlyIntel(exp.mapId, exp.flags)[0], 20, Palette.gold, 0, -45);
        } else if (exp?.mapId === 'map-02') {
            label(sheet, exp.flags?.includes('tiger-token') ? '正门可通行 · 佩戴军令符可手动开全队盾' : '正门需本次取令，也可寻找侧路绕行',
                19, Palette.gold, 0, -55);
        } else if (exp) {
            const map = this.params.config.maps.find((row) => row.id === exp.mapId);
            const markers = map?.grid?.cells.filter((cell) => cell.type === 'quest' && cell.flagOnTake) ?? [];
            if (markers.length > 0) {
                const flags = new Set(exp.flags || []);
                const count = markers.filter((cell) => flags.has(cell.flagOnTake!)).length;
                label(sheet, `机关已处理 ${count}/${markers.length}（只影响本次远征）`,
                    FontSize.XS, Palette.dim, 0, -55);
            }
        }
        button(sheet, '关闭', 156, 50, 0, -115, () => {
            this.objectiveOpen = false;
            this.render();
        }, Palette.panelLight, 20);
    }

    /** 精英/Boss 先确认，不因误触高难战斗而把玩家丢进战场。 */
    private renderBattleConfirm(content: Node): void {
        const target = this.battleConfirm!;
        const exp = this.params.session.state.expedition;
        const south = exp?.mapId === 'map-07' && target.kind === 'boss';
        const camps = exp?.mapId === 'map-05' && target.kind === 'boss' ? guanduCamps(exp.flags) : undefined;
        const intel = target.kind === 'boss' && exp ? earlyIntel(exp.mapId, exp.flags) : [];
        const expanded = south || !!camps || intel.length > 0;
        const sheet = uiPanel(content, 620, expanded ? 320 : 230, 0, WINDOW_Y, 'battle-confirm');
        sheet.addComponent(BlockInputEvents);
        sheet.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; });
        const map = this.params.config.maps.find(m => m.id === exp?.mapId);
        const title = intel.length ? this.params.config.enemies.find(e => e.id === map?.bossEnemyId)?.name ?? '首领' : camps ? '袁绍' : south ? '孟获、祝融' : target.kind === 'boss' ? '强敌守关' : '精英伏兵';
        const troop = target.kind === 'boss' && map && enemyTroop[map.bossEnemyId];
        const style = styles[squadStyle(this.params.session.state)].name;
        label(sheet, `${title}${troop ? ' · ' + troopName[troop] + '军' : ''}  ${target.x},${target.y}  /  我方${style}`, 26, Palette.hpEnemy, 0, expanded ? 121 : 76);
        if (intel.length) {
            label(sheet, intel[0], 24, Palette.gold, 0, 75);
            label(sheet, intel[1], 21, Palette.text, 0, 31);
        }
        if (camps) {
            label(sheet, `粮营已破 ${camps.count}/2 · 防御降低 ${camps.defLoss} · ${camps.shieldRemoved ? '护盾已断' : '仍能开盾'}`, 21, Palette.heal, 0, 74);
            label(sheet, camps.shieldRemoved ? '袁绍无法开盾，步军普攻克制骑军。' : '每破一营削减 9 点防御。攻破东西两营，袁绍无法开盾。', 18, Palette.gold, 0, 33);
        }
        if (south) {
            const wells = springCount(exp?.flags);
            label(sheet, `药泉 ${wells}/2 · 双将攻击各减 ${20 * wells} · 持续伤害威力减 ${30 * wells}%`, 21, Palette.heal, 0, 74);
            label(sheet, '一人倒下另一人攻 +25% · 建议先净东西药泉，祭酒群疗上盾集火一人。', 18, Palette.gold, 0, 33);
        }
        this.params.session.refreshInjuries();
        const health = formationHealth(this.params.session);
        const warning = `可出战 ${health.ready} 人 · 重伤 ${health.wounded} 人 · ${health.missing ? '还缺草药 ' + health.missing + ' 份' : '草药充足，可先疗伤'}`;
        label(sheet, health.wounded ? warning : '进入后将锁定当前格，打赢才能继续前进。',
            FontSize.S, health.wounded ? Palette.hpEnemy : Palette.text, 0, expanded ? -12 : 34);
        if (intel.length) {
            const path = this.params.session.previewPath(target.x, target.y);
            const cost = path ? `已探路线 ${path.steps} 步 · 粮草 ${path.rationCost}` : '尚无已探明的路线';
            const risk = path?.risks.length ? ' · ' + path.risks.map(r => r === 'Boss 战' ? '首领战' : r).join('、') : '';
            label(sheet, clip(cost + risk, 29), 19, Palette.dim, 0, -49);
        }
        const buttonY = intel.length ? -106 : expanded ? -90 : -40;
        const width = health.wounded ? 174 : 220;
        const gap = health.wounded ? 190 : 130;
        button(sheet, '进入战斗', width, 54, -gap, buttonY, () => {
            this.battleConfirm = null;
            this.moveOnMap(target.x, target.y);
        }, Palette.accent, 22);
        if (health.wounded) button(sheet, '先去医帐', width, 54, 0, buttonY, () => {
            this.battleConfirm = null;
            this.render();
            this.params.nav.openRecover();
        }, Palette.panelLight, 22);
        button(sheet, '先不挑战', width, 54, gap, buttonY, () => {
            this.battleConfirm = null;
            this.render();
        }, Palette.panelLight, 22);
    }

    /** 撤退前明确告知哪些携带会保留、哪些会丢失，不混同回城卷轴。 */
    private renderRetreatConfirm(content: Node, view: NonNullable<ReturnType<GameSession['gridView']>>): void {
        const sheet = uiPanel(content, 640, 230, 0, WINDOW_Y, 'retreat-confirm');
        sheet.addComponent(BlockInputEvents);
        sheet.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; });
        const atEntry = view.pos.x === this.params.session.state.expedition?.entry?.x
            && view.pos.y === this.params.session.state.expedition?.entry?.y;
        label(sheet, '确认撤退回城？', 26, Palette.gold, 0, 76);
        label(sheet, `已入仓：${bagText(view.secured)}`, FontSize.S, Palette.heal, 0, 36);
        label(sheet, atEntry ? '当前在入口：撤退保留全部携带。' : `未入仓：${bagText(view.carried)} · 非入口撤退将丢失。`,
            18, atEntry ? Palette.heal : Palette.hpEnemy, 0, 4);
        button(sheet, '确认撤退', 220, 54, -130, -48, () => {
            this.retreatConfirm = false;
            const r = this.params.session.retreat();
            if (r.ok) { this.params.nav.back(); return; }
            if (!r.ok) this.notice = r.message;
            this.render();
        }, Palette.accent, 22);
        button(sheet, '继续探索', 220, 54, 130, -48, () => {
            this.retreatConfirm = false;
            this.render();
        }, Palette.panelLight, 22);
    }

    /** 地图移动速度设置：×1/×2/×3/×4 对应 600/300/200/150ms 的长按触发门槛。 */
    private longPressDelay(): number {
        const speed = this.params.session.state.settings.mapSpeed;
        return Math.round(LONG_PRESS_MS / Math.max(1, Math.min(4, speed)));
    }

    /** 格子点击：相邻可翻开格直接走；远格先预览；长按远格带提示快捷寻路。 */
    private bindCell(node: Node, x: number, y: number, openable: boolean): void {
        node.on(Node.EventType.TOUCH_START, () => {
            this.longPressed = false;
            if (openable || this.longPressTimer !== null) return;
            this.longPressTimer = setTimeout(() => {
                this.longPressTimer = null;
                if (this.dragged) return;
                this.longPressed = true;
                const preview = this.params.session.previewPath(x, y);
                if (!preview) return;
                const warning = marchWarning(preview.rationCost, this.params.session.state.expedition?.rations ?? 0, preview.risks);
                if (warning) {
                    this.previewTarget = { x, y };
                    this.previewResult = preview;
                    this.notice = warning;
                    this.render();
                    return;
                }
                if (this.confirmKnownThreat(preview, x, y)) return;
                this.params.audio.sfx('click');
                this.notice = `快捷寻路 ${preview.steps} 步，约耗粮草 ${preview.rationCost}`;
                this.moveOnMap(x, y, true);
            }, this.longPressDelay());
        });
        node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
            if (this.longPressTimer !== null) {
                clearTimeout(this.longPressTimer);
                this.longPressTimer = null;
            }
            if (this.dragged || this.longPressed) {
                // 拖动交给视窗处理镜头，不在这一帧触发移动。
                return;
            }
            e.propagationStopped = true;
            this.onCellTap(x, y, openable);
        });
        node.on(Node.EventType.TOUCH_CANCEL, () => {
            if (this.longPressTimer !== null) {
                clearTimeout(this.longPressTimer);
                this.longPressTimer = null;
            }
        });
    }

    private onCellTap(x: number, y: number, openable: boolean): void {
        const { session } = this.params;
        const kind = battleKindAt(x, y, session);
        const cell = session.gridView()?.cellStates.find((row) => row.x === x && row.y === y);
        if (kind !== 'battle' && cell && cell.state !== 'unknown' && !cell.cleared) {
            this.battleConfirm = { x, y, kind };
            this.previewTarget = null;
            this.previewResult = null;
            this.notice = '';
            this.render();
            return;
        }
        if (cell?.gate?.requiresFlag === 'tiger-token' && !cell.gate.hasFlag) {
            this.notice = '正门需本次取得军令符，也可绕行侧路';
            this.render();
            return;
        }
        if (openable) {
            this.params.audio.sfx('click');
            this.moveOnMap(x, y);
            return;
        }
        const preview = session.previewPath(x, y);
        if (!preview) {
            this.notice = '需要先接近相邻区域，或该路径尚未探明';
            this.render();
            return;
        }
        this.previewTarget = { x, y };
        this.previewResult = preview;
        this.campOpen = false;
        // 新手引导「远格先看路径」：真的打开过预览才算学会。
        session.ackGuide('pathPreview');
        this.render();
    }

    /** 先画出已提交的落脚格，再打开战斗。剩余目的地只随普通战胜利续接。 */
    private moveOnMap(x: number, y: number, resume = false): void {
        const { session, nav } = this.params;
        const before = session.state.expedition;
        const previous = before?.flags ?? [];
        const owned = session.state.ownedUniqueEquipment.includes('uq-army-token');
        const result = session.moveTo(x, y);
        this.previewTarget = null;
        this.previewResult = null;
        if (!result.ok) {
            this.notice = result.message;
            this.render();
            return;
        }
        this.notice = '';
        this.freeCamera = false;
        this.cameraPos = null;
        session.ackGuide('explore');
        const { settlementKey, pos, forcedReturn, uncollected } = result.value;
        const run = session.state.expedition;
        const flags = run?.flags ?? [];
        const tookChest = run?.mapId === 'map-02' && run.takenCells?.length !== before?.takenCells?.length
            && this.params.config.maps.find(m => m.id === run.mapId)?.grid?.cells.some(c =>
                c.x === pos?.x && c.y === pos.y && c.flagOnTake === 'tiger-token');
        if (run && (tookChest || flags.some(flag => !previous.includes(flag)))) {
            if (run.mapId === 'map-01' && beaconFog(flags).count > beaconFog(previous).count) {
                this.notice = '视野扩大 · ' + earlyIntel(run.mapId, flags)[0];
            } else if (run.mapId === 'map-02' && flags.includes('tiger-token')) {
                const found = session.state.ownedUniqueEquipment.includes('uq-army-token');
                const silver = (run.carried?.silver ?? 0) - (before?.carried?.silver ?? 0);
                const pages = (run.carried?.blueprint ?? 0) - (before?.carried?.blueprint ?? 0);
                this.notice = '正门已通 · ' + (!tookChest ? '可回头取宝箱' : owned ? '已有饰品' : found ? '取得饰品' : '军令生效')
                    + (silver || pages ? ` · 携带银${silver} 残页${pages}` : '');
            } else if (run.mapId === 'map-03' && flags.some(f => !previous.includes(f) && (f.startsWith('wind-') || f.startsWith('fire-ship-')))) {
                const info = earlyIntel(run.mapId, flags);
                this.notice = fireShips(flags).left ? info[0] : info[1];
            }
            if (this.notice) this.params.audio.sfx('material');
        }
        if (uncollected) this.notice = (this.notice ? this.notice + ' · ' : '') + '超重未取 ' + bagText(uncollected);
        if (forcedReturn) { nav.back(); return; }
        if (settlementKey && pos) {
            const kind = battleKindFromPending(session);
            const run = session.state.expedition;
            if (resume && run && kind === 'battle' && (pos.x !== x || pos.y !== y)) {
                this.marching = { x, y, runId: run.id, battleKey: settlementKey };
            }
            this.pendingTransition = settlementKey;
            this.delay(260, () => {
                if (!this.root.activeInHierarchy || this.pendingTransition !== settlementKey
                    || session.state.expedition?.pendingSettlementKey !== settlementKey) return;
                this.pendingTransition = '';
                nav.openBattle({ settlementKey, nodeLabel: `远征 ${pos.x},${pos.y}`, kind });
            });
        }
        this.render();
    }

    /**
     * 预览、待战、事件和扎营面板在需要时浮在地图下缘。
     */
    private renderBottom(content: Node, canAct: boolean, view: NonNullable<ReturnType<GameSession['gridView']>>,
                         pendingBattle: boolean, pendingEvent: boolean, guideTopY: number | null): void {
        const { session, config } = this.params;
        const expedition = session.state.expedition!;
        // 悬浮面板：盖在地图下方约两行，离开后地图照常显示。
        const hasSheet = (this.previewTarget && this.previewResult && canAct) || (this.campOpen && canAct)
            || (pendingBattle && !this.pendingTransition) || pendingEvent;
        const eventOptionRows = pendingEvent
            ? Math.ceil((config.events.find((e) => e.id === expedition.pendingEventId)?.options.length ?? 0) / 2)
            : 0;
        const previewOpen = !!(this.previewTarget && this.previewResult && canAct);
        const mapCells = config.maps.find(m => m.id === expedition.mapId)?.grid?.cells;
        const previewHasSouthBoss = previewOpen && expedition.mapId === 'map-07'
            && [...(this.previewResult?.path ?? []), cellKey(this.previewTarget!.x, this.previewTarget!.y)].some(k => {
                const pos = parseCellKey(k);
                const c = pos && mapCells?.find(cell => cell.x === pos.x && cell.y === pos.y);
                return !!c?.enemyIds?.includes('e0790');
            });
        const pendingHasSouthBoss = !!(pendingBattle && expedition.pendingGridCell && (() => {
            const [cx, cy] = expedition.pendingGridCell.split(',').map(Number);
            const c = mapCells?.find(cell => cell.x === cx && cell.y === cy);
            return !!c?.enemyIds?.includes('e0790');
        })());
        const sheetH = this.campOpen && canAct ? 344
            : previewOpen ? (previewHasSouthBoss ? 290 : 256)
            : pendingHasSouthBoss ? 252
            : Math.max(210, 160 + eventOptionRows * 64);
        if (hasSheet) {
            // 引导条在时把弹层抬到它上沿之上：引导条挂在根节点、最后画，
            // 会压住「开始移动」这类按钮（引导条本体还吞触摸，按了没反应）。
            const sheetCenterY = bottomSheetCenterY({
                pageHeight: pageSize(this.root).h,
                bottomInset: pageInsets().bottom,
                sheetHeight: sheetH,
                guideTopY, // 全屏地图与根节点同坐标，首帧引导条在此之后才挂载。
            });
            const sheet = uiPanel(content, 690, sheetH, 0, sheetCenterY, 'bottom-sheet');
            sheet.addComponent(BlockInputEvents);
            sheet.on(Node.EventType.TOUCH_END, (e: EventTouch) => { e.propagationStopped = true; });
            const panel = sheet;

            if (this.previewTarget && this.previewResult && canAct) {
                const p = this.previewResult;
                const topOff = previewHasSouthBoss ? 17 : 0;
                // 信息分层：标题报去向，下面三行「路线 / 风险 / 负重」左对齐成清单，
                // 不再四行居中挤成一团；风险与超载用红字单独挑出。
                label(panel, `前往 ${this.previewTarget.x},${this.previewTarget.y}`, 26, Palette.gold, 0, 92 + topOff);
                labelLeft(panel, `${p.steps} 步 · 粮草 ${p.rationCost}`, 620, 20, Palette.text, -310, 52 + topOff);
                labelLeft(panel, p.risks.length ? `途中风险：${p.risks.join(' / ')}` : '途中无已知遭遇', 620, 19,
                    p.risks.length ? Palette.hpEnemy : Palette.dim, -310, 20 + topOff);
                labelLeft(panel, `预计负重 ${p.projectedLoad}/${view.capacity}`, 620, FontSize.XS,
                    p.projectedLoad >= view.capacity ? Palette.hpEnemy : Palette.dim, -310, -8 + topOff);
                const warning = marchWarning(p.rationCost, expedition.rations ?? 0, p.risks);
                if (warning || p.stopReason) labelLeft(panel, warning || p.stopReason!, 620, FontSize.XS, Palette.dim, -310, -28 + topOff);
                if (previewHasSouthBoss) {
                    const wells = springCount(expedition.flags);
                    labelLeft(panel, `双首领提示（药泉 ${wells}/2）：先净东西药泉削毒降攻，祭酒群疗上盾集火一人。`,
                        620, FontSize.XS, Palette.heal, -310, -34);
                }
                this.skinNode(button(panel, '开始移动', 180, 52, -150, -76 - topOff, () => {
                    const target = this.previewTarget!;
                    if (this.confirmKnownThreat(p, target.x, target.y)) return;
                    this.moveOnMap(target.x, target.y, true);
                }, Palette.accent, 24), 'btn-primary');
                this.skinNode(button(panel, '取消', 180, 52, 150, -76 - topOff, () => {
                    this.previewTarget = null;
                    this.previewResult = null;
                    this.notice = '';
                    this.render();
                }, Palette.panelLight, 24), 'btn-normal');
            } else if (this.campOpen && canAct) {
                const expedition = session.state.expedition!;
                const maxCamps = config.balance.maxCamps;
                const usedCamps = expedition.camps || 0;
                const remaining = Math.max(0, maxCamps - usedCamps);
                // 可休整人数只算上阵成员：有伤的上阵成员各恢复一层重伤。
                let restCount = 0;
                for (const uid of session.state.formation) {
                    if (!uid) continue;
                    const hero = session.state.heroes[uid];
                    if (hero && (hero.injured ?? 0) > 0) restCount += 1;
                }
                label(panel, '扎营休整', 26, Palette.gold, 0, 140);
                label(panel, '剩余扎营 ' + remaining + '/' + maxCamps + ' 次 · 可休整 ' + restCount + ' 人',
                    21, Palette.text, 0, 102);
                const effect = restCount > 0
                    ? '实际效果：' + restCount + ' 名有伤的上阵成员各恢复 1 层重伤，占用 1 次扎营'
                    : '实际效果：全队无需休整，不消耗扎营次数';
                label(panel, effect, 19, restCount > 0 ? Palette.dim : Palette.jade, 0, 70);
                // 无可休整成员时不再摆一个点了没反应的「确认休整」：改为只读的
                // 「无需休整」，主层级让给真正可用的烹饪/整备/侦察，避免误导。
                const restBtn = button(panel, restCount > 0 ? '确认休整' : '无需休整',
                    280, 56, -140, 12, () => {
                        if (restCount > 0) this.doCamp('rest');
                    }, restCount > 0 ? Palette.accent : Palette.panel, 24);
                this.skinNode(restBtn, restCount > 0 ? 'btn-primary' : 'btn-normal');
                const extras: Array<[string, () => void]> = [
                    ['烹饪', () => this.doCamp('cook')],
                    ['整备', () => this.doCamp('prepare')],
                    ['侦察', () => this.doCamp('scout')],
                ];
                extras.forEach((entry, i) => {
                    const text = entry[0];
                    const act = entry[1];
                    this.skinNode(button(panel, text, 140, 48, -230 + i * 230, -52, act, Palette.panelLight, 22), 'btn-normal');
                });
                this.skinNode(button(panel, '关闭', 160, 48, 170, 12, () => { this.campOpen = false; this.render(); }, Palette.panelLight, 22), 'btn-normal');
            } else if (pendingBattle) {
                const cellKeyNow = expedition.pendingGridCell;
                const yShift = pendingHasSouthBoss ? 18 : 0;
                label(panel, '遭遇战斗', 26, Palette.gold, 0, 66 + yShift);
                label(panel, cellKeyNow ? `${cellKeyNow} · 打赢才能继续前进` : '打赢才能继续前进', 21, Palette.dim, 0, 26 + yShift);
                if (pendingHasSouthBoss) {
                    const wells = springCount(expedition.flags);
                    label(panel, `双首领（药泉 ${wells}/2）：祭酒群疗上盾，设偏好「最低血」集火一人或净泉后再战。`,
                        18, Palette.heal, 0, -10);
                }
                this.skinNode(button(panel, '进入战斗', 280, 56, 0, pendingHasSouthBoss ? -64 : -38, () => {
                    this.params.nav.openBattle({ settlementKey: expedition.pendingSettlementKey!, nodeLabel: '远征遭遇', kind: battleKindFromPending(this.params.session) });
                }, Palette.accent, 26), 'btn-primary');
            } else if (pendingEvent) {
                const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
                const rescue = rescueEvent(session.state);
                label(panel, rescue ? '长坂救主 · 流民求粮' : event.title, 24, Palette.gold, 0, 70);
                label(panel, rescue ? '桥下传来啼哭。交付粮草，护送幼主穿过迷阵。' : clip(event.text, 40), FontSize.XS, Palette.text, 0, 36);
                // 事件选项全量展示：至少两行，超过两个自动换行，末项不被 slice 截断。
                event.options.forEach((option, index) => {
                    const cost = bagText(option.cost as Record<string, number>);
                    const reward = bagText(option.reward as Record<string, number>);
                    const col = index % 2;
                    const row = Math.floor(index / 2);
                    const x = -170 + col * 340;
                    const yy = -18 - row * 64;
                    const optText = clip(`${option.label}${cost ? ` (${cost})` : ''}${reward ? `→${reward}` : ''}`, 17);
                    this.skinNode(button(panel, optText,
                        320, 54, x, yy, () => {
                            const r = session.chooseEventOption(option.id);
                            this.params.audio.sfx(r.ok ? 'material' : 'click');
                            if (!r.ok) this.notice = r.message;
                            else if (rescue && option.id === 'aid') this.notice = '赵云已救下幼主 · 专属改为列传页过渡领取，剧情待按时期接入。';
                            this.render();
                        }, Palette.panelLight, 19), 'btn-normal');
                });
            }
        }

    }

    private confirmKnownThreat(path: PathPreview, x: number, y: number): boolean {
        const session = this.params.session;
        const known = new Map(session.gridView()?.cellStates.map((cell) => [cellKey(cell.x, cell.y), cell]));
        for (const key of [...path.path, cellKey(x, y)]) {
            const pos = parseCellKey(key);
            const cell = known.get(key);
            if (!pos || !cell || cell.state === 'unknown' || cell.cleared) continue;
            if (cell.type === 'battle' || cell.type === 'event') return false;
            const kind = battleKindAt(pos.x, pos.y, session);
            if (kind === 'battle') continue;
            this.battleConfirm = { ...pos, kind };
            this.previewTarget = null;
            this.previewResult = null;
            this.render();
            return true;
        }
        return false;
    }

    private doCamp(kind: 'cook' | 'rest' | 'prepare' | 'scout'): void {
        const r = this.params.session.campAction(kind);
        this.params.audio.sfx(r.ok ? 'material' : 'click');
        this.notice = r.ok ? r.value.message : r.message;
        if (kind === 'prepare' && r.ok) {
            // 整备是只读动作：打开编队页调整装备，返回后探索状态不变。
            this.params.nav.openFormation();
            return;
        }
        this.render();
    }

    /** 旧线性远征（旧档 / 测试夹具）保持可玩；新出征一律网格。 */
    private renderLinearRun(content: Node, mapId: string): void {
        const { session, config } = this.params;
        const expedition = session.state.expedition!;
        const map = config.maps.find((m) => m.id === mapId)!;
        let y = PAGE_TOP;
        label(content, `${map.name} · 旧式节点探索`, 30, Palette.gold, 0, y);
        y -= 60;

        if (expedition.pendingSettlementKey) {
            const node = map.nodes.find((n) => n.id === expedition.pendingNodeId)!;
            label(content, node ? nodeLabel(node.enemyIds, config) : '战斗', 26, Palette.text, 0, y);
            y -= 70;
            const enterBattle = button(content, '进入战斗', 640, 76, 0, y, () => {
                this.params.audio.sfx('click');
                this.params.nav.openBattle({ settlementKey: expedition.pendingSettlementKey!, nodeLabel: map.name, kind: battleKindFromPending(this.params.session) });
            }, Palette.accent, 32);
            this.skinNode(enterBattle, 'btn-primary');
        } else if (expedition.pendingEventId) {
            const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
            label(content, event.title, 30, Palette.gold, 0, y);
            y -= 60;
            label(content, event.text, 24, Palette.text, 0, y);
            y -= 80;
            for (const option of event.options) {
                const optionRow = rect(content, 690, 88, Palette.panel, 0, y);
                this.skinNode(optionRow, 'panel-main');
                label(content, option.label, 26, Palette.text, -280, y + 14);
                const pick = button(content, '选择', 120, 52, 250, y, () => {
                    const r = session.chooseEventOption(option.id);
                    this.failToast(r, '选项');
                    this.render();
                }, Palette.accent, 26);
                this.skinNode(pick, 'btn-primary');
                y -= 100;
            }
        } else {
            const next = map.nodes[expedition.nextNodeIndex];
            if (!next) {
                label(content, '本图已通关，返回城池或再战一次。', 26, Palette.text, 0, y);
            } else {
                label(content, `下一节点 ${expedition.nextNodeIndex + 1}/${map.nodes.length}`, 28, Palette.text, 0, y);
                const forward = button(content, '前进', 640, 76, 0, y - 100, () => {
                    const r = session.advanceNode();
                    this.params.audio.sfx('click');
                    if (r.ok && r.value.settlementKey) {
                        this.params.nav.openBattle({ settlementKey: r.value.settlementKey, nodeLabel: map.name, kind: battleKindFromPending(session) });
                        return;
                    }
                    this.failToast(r, '前进');
                    this.render();
                }, Palette.accent, 32);
                this.skinNode(forward, 'btn-primary');
            }
        }
        const retreat = button(content, '撤退回城', 640, 60, 0, -430, () => {
            const r = session.retreat();
            this.failToast(r, '撤退');
            this.render();
        }, Palette.panelLight, 26);
        this.skinNode(retreat, 'btn-normal');
    }
}

/** 浅色用青白玉，深色用墨青。火船、伏兵与阻塞关口配朱色，便于从山水上快速找路。 */
function cellColor(cell: GridCellView, dark: boolean): Color {
    if (cell.state === 'current') return dark ? new Color(104, 73, 37, 243) : new Color(255, 238, 192, 249);
    const locked = cell.gate && ((cell.gate.requiresFlag && !cell.gate.hasFlag) || cell.gate.current < cell.gate.required);
    if (locked || cell.danger || (cell.type === 'fireShip' && !cell.taken)) {
        return dark ? new Color(97, 48, 45, 239) : new Color(251, 216, 196, 242);
    }
    if (cell.type === 'wind') return dark ? new Color(36, 75, 96, 231) : new Color(195, 229, 241, 242);
    if (cell.state === 'openable') return dark ? new Color(36, 84, 82, 236) : new Color(208, 245, 229, 247);
    if (cell.state === 'memory') return dark ? new Color(19, 37, 44, 184) : new Color(185, 208, 202, 196);
    return dark ? new Color(22, 48, 57, 219) : new Color(242, 249, 238, 221);
}

/** 重要节点显示短地标，已领取的普通格留白。 */
function landmarkName(cell: GridCellView): string {
    if (cell.danger) return '伏兵';
    if (cell.type === 'fireShip' && cell.taken) return '已熄灭';
    if (cell.type === 'quest' && cell.label?.includes('烽火')) return cell.taken ? '已点亮' : cell.label.slice(0, 3);
    if (cell.type === 'quest' && cell.label?.includes('水渠')) return cell.taken ? '已通水' : cell.label.slice(0, 3);
    if (cell.type === 'quest' && cell.label?.includes('粮营')) return cell.taken ? '已焚毁' : cell.label.slice(0, 3);
    if ((cell.type === 'quest' || cell.type === 'hidden') && cell.label?.includes('阵眼')) return cell.taken ? '已激活' : cell.label.slice(0, 3);
    if (cell.type === 'quest' && cell.label?.includes('药泉')) return cell.taken ? '已净化' : cell.label.slice(0, 3);
    if (cell.type === 'quest' && cell.label?.includes('星台')) return cell.taken ? '已点亮' : cell.label.slice(0, 4);
    if (cell.type === 'wind') return cell.label?.includes('东') ? '东风台' : '西风台';
    if (cell.label && (cell.label.indexOf('已取') >= 0 || cell.label.indexOf('已清') >= 0)) return '';
    const names: Record<string, string> = {
        battle: '敌军', elite: '精英', boss: '首领', event: '奇遇', chest: '宝箱', mine: '铁矿',
        herb: '药草', forage: '粮袋', quest: '线索', entry: '营门', wind: '风台', fireShip: '火船', gate: '关隘',
    };
    return names[cell.type] ?? '';
}

/** 格子底部微标（全图缩略使用）。 */
function cellGlyph(cell: GridCellView): string {
    const glyphs: Record<string, string> = {
        battle: '战', elite: '精', boss: '王', event: '奇', chest: '宝', mine: '矿',
        herb: '药', forage: '粮', quest: '任', entry: '入', wind: '风', fireShip: '船',
    };
    if (cell.danger) return '伏';
    if (cell.type === 'fireShip' && cell.taken) return '熄';
    if (cell.label && (cell.label.indexOf('已取') >= 0 || cell.label.indexOf('已清') >= 0)) return '';
    return glyphs[cell.type] ?? (cell.type === 'gate' ? '关' : '');
}

/** QX1-a：锁卡按「当前、要求、差额」解释缺口，与主城军令共用 unlock.ts 的前置口径。 */
function lockText(
    state: import('../domain').GameState,
    map: import('../domain/config').DomainMap,
    maps: ReadonlyArray<import('../domain/config').DomainMap>,
): string {
    // 卡片一行放不下两个条件（实测缩到 16 号并溢出）：只报最近一个阻塞——前置未通先指前置，已通再报建筑差额。
    const bossOk = !map.unlock.bossMapId || !!state.maps[map.unlock.bossMapId]?.firstCleared;
    if (!bossOk) {
        const bossName = maps.find((m) => m.id === map.unlock.bossMapId)?.name ?? '前置图';
        return `未解锁：先通${bossName}`;
    }
    if (map.unlock.buildingId) {
        const name = ({ manor: '庄园', tavern: '酒馆', workshop: '工坊', warehouse: '仓库' } as Record<string, string>)[map.unlock.buildingId] ?? map.unlock.buildingId;
        const need = map.unlock.buildingLevel ?? 1;
        const current = state.buildings[map.unlock.buildingId] ?? 0;
        if (current >= need) return '未解锁：条件齐备，重新进入后开放';
        return `未解锁：${name} Lv${need}（现 ${current}，差 ${need - current} 级）`;
    }
    return '未解锁';
}

function nodeLabel(enemyIds: string[], config: import('../domain').DomainConfig): string {
    return enemyIds.map((id) => config.enemies.find((e) => e.id === id)?.name ?? id).join('、');
}

/** P4-5：把格子/节点类型交给战斗页，决定普通快速返回与 Boss 诊断。 */
function battleKindAt(x: number, y: number, session: GameSession): 'battle' | 'elite' | 'boss' {
    const exp = session.state.expedition;
    if (!exp) return 'battle';
    const map = session.config.maps.find((m) => m.id === exp.mapId);
    if (!map) return 'battle';
    const cell = buildGrid(map, exp.seed).get(cellKey(x, y));
    return battleKindOf(cell?.type, cell?.nodeId, map.id, session.config);
}

function battleKindFromPending(session: GameSession): 'battle' | 'elite' | 'boss' {
    const exp = session.state.expedition;
    if (!exp) return 'battle';
    const map = session.config.maps.find((m) => m.id === exp.mapId);
    if (!map) return 'battle';
    const node = map.nodes.find((n) => n.id === exp.pendingNodeId);
    if (node && node.kind === 'boss') return 'boss';
    if (node && node.kind === 'elite') return 'elite';
    const cell = exp.pendingGridCell ? buildGrid(map, exp.seed).get(exp.pendingGridCell) : undefined;
    return battleKindOf(cell?.type, cell?.nodeId, exp.mapId, session.config);
}

/** 手工格与扰动格都可能有 nodeId；以节点 kind 为最高权威。 */
function battleKindOf(cellType: string | undefined, nodeId: string | undefined, mapId: string,
                     config: import('../domain').DomainConfig): 'battle' | 'elite' | 'boss' {
    const node = config.maps.find((m) => m.id === mapId)?.nodes.find((n) => n.id === nodeId);
    if (node?.kind === 'boss' || node?.kind === 'elite') return node.kind;
    if (cellType === 'boss') return 'boss';
    return cellType === 'elite' ? 'elite' : 'battle';
}


/** 单行文本截断，避免长提示溢出视窗边界。 */
function clip(text: string, max: number): string {
    return text.length > max ? `${text.slice(0, max)}…` : text;
}

function bagText(bag: Record<string, number | undefined>): string {
    const parts = Object.keys(bag).filter((key) => (bag[key] || 0) > 0)
        .map((key) => `${kName(key)} ${bag[key]}`);
    return parts.length > 0 ? parts.join(' ') : '无';
}

function kName(id: string): string {
    return ({ silver: '银两', food: '食物', wood: '木材', iron: '精铁', blueprint: '蓝图',
        herb: '草药', ingredient: '食材' } as Record<string, string>)[id] ?? id;
}
