import { guanduCamps, rescueEvent, springCount, trainingLimit } from '../domain';
import { marchWarning } from './actionHints';
import { offerRewardReturn } from './components';
import { formationHealth } from '../domain/session';
import { BlockInputEvents, Color, EventTouch, Graphics, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { bottomSheetCenterY, wrapText } from './layout';
import { GUIDE_BANNER_HEIGHT } from './guide';
import { menuBottomInset, pageInsets, pageSize } from './kit';
import { button, FontSize, iconGlyph, label, labelLeft, make, outline, Palette, Radius, rect, roundRect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import type { ExpeditionObjective, GridCellView, PathPreview } from '../domain/types';
import { buildGrid, cellKey, parseCellKey } from '../domain/grid';
import type { GameSession } from '../domain/types';
import { onAppHide, onAppShow } from '../platform/lifecycle';

/**
 * 网格交互保持固定步进，根据可见高度和地图大小计算视窗。
 */
/** 未知区的深墨浓雾（对齐《地下城堡2》：未探区压进黑雾，火光才显得强烈）。 */
const FOG_COLOR = new Color(6, 9, 13, 242);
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

    init(params: unknown): void {
        super.init(params);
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
        if (!march) { super.onShow(params); return; }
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
        super.destroy();
    }

    protected renderContent(): void {
        this.mapLayer?.removeFromParent();
        this.mapLayer?.destroy();
        this.mapLayer = null;
        const content = this.beginRender('探索', 'bg-field-march');
        const { session } = this.params;
        const state = session.state;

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
        labelLeft(content, '选择战场', 380, 26, Palette.gold, -320, PAGE_TOP);
        const tactics = button(content, '战前战术', 170, 52, 250, PAGE_TOP, () => {
            this.params.audio.sfx('click');
            this.params.nav.openTactics();
        }, Palette.panelLight, 24);
        this.skinNode(tactics, 'btn-normal');
        let y = PAGE_TOP - 116;
        for (const map of this.params.config.maps.slice().sort((a, b) => a.order - b.order)) {
            const mapState = state.maps[map.id];
            const card = make(`map:${map.id}`, content, 690, 150, 0, y);
            const surface = rect(card, 690, 150, mapState.unlocked ? Palette.panelLight : Palette.panel);
            if (mapState.unlocked) this.skinNode(surface, 'panel-main');
            const bossRow = this.params.config.enemies.find((e) => e.id === map.bossEnemyId);
            const guards = map.id === 'map-07' ? '孟获、祝融' : bossRow?.name ?? '';
            const limit = mapState.unlocked && !mapState.firstCleared ? trainingLimit(map.id) : 0;
            labelLeft(card, map.name, 450, 30, mapState.unlocked ? Palette.gold : Palette.dim, -320, 40);
            labelLeft(card, mapState.unlocked
                ? `推荐战力 ${map.recommendedPower} · 食物 ${map.foodCost}`
                : lockText(map.unlock), 450, 21, Palette.dim, -320, 2);
            labelLeft(card, mapState.firstCleared
                ? `已首通 · ${guards} 最高分 ${mapState.bestScore}`
                : `守将 ${guards}` + (limit ? ` · 普通与精英战4倍经验至${limit}级` : ''), 480, limit ? 18 : 21,
                mapState.firstCleared ? Palette.heal : Palette.text, -320, -36);
            if (mapState.unlocked) {
                const go = button(card, mapState.firstCleared ? '再战' : '出征', 150, 60, 250, 0, () => {
                    const r = session.startExpedition(map.id);
                    this.params.audio.sfx(r.ok ? 'victory' : 'click');
                    if (!r.ok) this.failToast(r, '出征');
                    this.render();
                }, Palette.accent, 28);
                this.skinNode(go, mapState.firstCleared ? 'btn-normal' : 'btn-primary');
            }
            y -= 170;
        }
        const deployed = state.formation.filter((uid): uid is string => uid !== null).length;
        const risk = deployed < 4 ? ` · 当前 ${deployed}/6 人，缺 ${4 - deployed} 人建议先补员` : '';
        // 脚注是一整段说明，单行排不下（会顶出内容框），左对齐并折行。
        const note = `出征把食物换成粮草；撤退保留已入仓奖励，未完成的战斗不结算。${risk}`;
        wrapText(note, 30).forEach((line, i) => {
            labelLeft(content, line, 690, 21, deployed < 4 ? Palette.accent : Palette.dim, -345, y - 10 - i * 28);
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
        const top = h / 2 - Math.max(122, insets.top + 62);
        // 顶部紧凑 HUD 与圆形铜徽操作栏共占屏幕最上方，中下整屏 100% 让给居中探索世界。
        const barY = Math.min(top - 34, h / 2 - menuBottomInset() - 48);
        const hudBottomY = barY - 62;
        const hasDismissibleOverlay = this.overviewOpen || this.infoOpen || this.crewOpen || this.scrollConfirm
            || this.objectiveOpen || !!this.battleConfirm || this.retreatConfirm || this.campOpen || !!this.previewResult;
        const guide = !!session.getGuideStep(this.routeName);
        const mapBottom = -h/2 + insets.bottom + (guide ? GUIDE_BANNER_HEIGHT + 36 : 0);
        const miniX = w/2-80;
        const miniY = mapBottom + 148;
        const showMini = canAct && !hasDismissibleOverlay;

        // 全屏深墨底 + 随镜头滚动的俯视暗土石地貌平铺层（火炬永远居中，世界跟着人物走）。
        const viewport = rect(content, w, h, new Color(5, 7, 10, 255), 0, 0, 'map-viewport');
        const tileSize = 512;
        const groundLayer = make('ground-tiles', viewport, w, h, 0, 0);
        const offX = -(((centerX * STEP) % tileSize) + tileSize) % tileSize;
        const offY = -(((centerY * STEP) % tileSize) + tileSize) % tileSize;
        const groundName = groundThemeForMap(map.id);
        for (let gx = -1; gx <= 2; gx += 1) {
            for (let gy = -2; gy <= 2; gy += 1) {
                const tile = make(`ground:${gx}:${gy}`, groundLayer, tileSize, tileSize,
                    offX + gx * tileSize, offY + gy * tileSize);
                this.skinNode(tile, groundName);
            }
        }

        const cells = new Map(view.cellStates.map((c) => [cellKey(c.x, c.y), c]));
        const openable = new Set(view.openable);
        const route = new Set(this.previewResult?.path ?? []);
        const { width, height } = map.grid!;
        const halfCols = Math.ceil(w / (2 * STEP)) + 1;
        const halfRows = Math.ceil(h / (2 * STEP)) + 1;

        // 已探相邻格子间绘制暗石径连线，强化《地下城堡2》行军路径感。
        const roadNode = make('road-links', viewport, w, h, 0, 0);
        const roadG = roadNode.addComponent(Graphics);
        roadG.lineWidth = 10;
        roadG.strokeColor = new Color(172, 146, 96, 42);
        for (let dy = -halfRows; dy <= halfRows; dy += 1) {
            for (let dx = -halfCols; dx <= halfCols; dx += 1) {
                const x = centerX + dx;
                const y = centerY + dy;
                if (x < 0 || y < 0 || x >= width || y >= height) continue;
                const cur = cells.get(cellKey(x, y));
                if (!cur || cur.state === 'unknown') continue;
                const cx = dx * STEP;
                const cy = dy * STEP - 18;
                const right = cells.get(cellKey(x + 1, y));
                if (right && right.state !== 'unknown') {
                    roadG.moveTo(cx, cy);
                    roadG.lineTo(cx + STEP, cy);
                }
                const up = cells.get(cellKey(x, y + 1));
                if (up && up.state !== 'unknown') {
                    roadG.moveTo(cx, cy);
                    roadG.lineTo(cx, cy + STEP);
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
                // 越出地图边界的区域铺纯黑渊雾，无缝融入屏幕边缘（彻底告别贴纸大方块）。
                if (x < 0 || y < 0 || x >= width || y >= height) {
                    rect(viewport, STEP + 2, STEP + 2, new Color(5, 7, 10, 246), cx, cy, 'oob');
                    continue;
                }
                const key = cellKey(x, y);
                const cell = cells.get(key);
                const state = cell?.state ?? 'unknown';
                const fog = state === 'unknown';
                const node = rect(viewport, fog ? STEP : CELL, fog ? STEP : CELL,
                    cellColor(cell, state), cx, cy, `cell:${key}`);
                if (state === 'openable') {
                    const edge = make(`frame:${key}`, node, CELL + 2, CELL + 2, 0, 0);
                    const g = edge.addComponent(Graphics);
                    g.lineWidth = 2;
                    g.strokeColor = new Color(230, 184, 98, 215);
                    g.rect(-CELL / 2 - 1, -CELL / 2 - 1, CELL + 2, CELL + 2);
                    g.stroke();
                } else if (!fog) {
                    const gridLine = make(`grid:${key}`, node, CELL, CELL, 0, 0);
                    const g = gridLine.addComponent(Graphics);
                    g.lineWidth = 1;
                    g.strokeColor = new Color(156, 134, 88, 38);
                    g.rect(-CELL / 2, -CELL / 2, CELL, CELL);
                    g.stroke();
                }

                const distance = Math.hypot(x - view.pos.x, y - view.pos.y);
                if (!fog && distance < 2.6) {
                    const light = make('torch-light', node, CELL, CELL);
                    const glow = light.addComponent(Graphics);
                    glow.fillColor = new Color(242, 168, 62, Math.round(36 * (2.6 - distance)));
                    glow.rect(-CELL / 2, -CELL / 2, CELL, CELL);
                    glow.fill();
                }
                if (state === 'current') {
                    // 居中火炬多层径向暖光晕（还原地堡2举火探黑雾的视觉锚点）。
                    const fire = make('party-torch', node, 58, 64);
                    const halo = fire.addComponent(Graphics);
                    halo.fillColor = new Color(238, 152, 46, 26);
                    halo.circle(0, 2, 136);
                    halo.fill();
                    halo.fillColor = new Color(246, 176, 64, 48);
                    halo.circle(0, 2, 74);
                    halo.fill();
                    halo.fillColor = new Color(255, 212, 118, 78);
                    halo.circle(0, 4, 30);
                    halo.fill();
                    this.skinGridIcon(fire, 'sgcity-item-torch');
                    if (canAct && !hasDismissibleOverlay) node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                        if (this.dragged) return;
                        e.propagationStopped = true;
                        this.openCamp();
                    });
                    continue;
                }
                if (state === 'memory') rect(node, CELL, CELL, new Color(5, 8, 12, 136));

                if (cell && !fog) {
                    const icon = gridIconOf(cell.type, cell.taken, cell.cleared);
                    if (icon) {
                        const art = make('icon', node, 50, 50, 0, 8);
                        this.skinGridIcon(art, icon);
                    }
                    const mark = landmarkName(cell);
                    if (mark) {
                        const isThreat = cell.danger || cell.type === 'boss' || cell.type === 'elite' || cell.type === 'battle';
                        const markColor = state === 'memory'
                            ? new Color(172, 192, 188, 255)
                            : isThreat ? new Color(255, 134, 114, 255) : new Color(246, 216, 136, 255);
                        const pillW = Math.max(42, mark.length * 17 + 12);
                        const pill = roundRect(node, pillW, 22, Radius.chip, new Color(12, 20, 22, 216), 0, -27);
                        label(pill, mark, FontSize.XS, markColor, 0, 0);
                    }
                    const gateBlocked = cell.gate
                        && ((cell.gate.requiresFlag && !cell.gate.hasFlag) || cell.gate.current < cell.gate.required);
                    if (cell.gate && gateBlocked) {
                        const reason = cell.gate.requiresFlag && !cell.gate.hasFlag
                            ? '缺军令符' : `缺${cell.gate.required - cell.gate.current}`;
                        label(node, reason, FontSize.XS, Palette.hpEnemy, 0, -28);
                    }
                }
                if (!fog && route.has(key)) {
                    const target = x === this.previewTarget?.x && y === this.previewTarget?.y;
                    outline(node, CELL - 6, CELL - 6, target ? Palette.heal : Palette.gold, target ? 5 : 3);
                    roundRect(node, 12, 12, 6, Palette.gold, -CELL / 2 + 12, CELL / 2 - 12);
                }
                // 移动镜头时保留边缘画面，但遮罩、缩略图、左下角回城钮和屏幕外不接受底层格子点击。
                if (!canAct || fog || hasDismissibleOverlay || cy + CELL/2 > hudBottomY
                    || cy - CELL/2 < mapBottom || Math.abs(cx)+CELL/2 > w/2) continue;
                if (showMini && Math.abs(cx-miniX)<64+CELL/2 && Math.abs(cy-miniY)<64+CELL/2) continue;
                if (showMini && Math.abs(cx - (-w / 2 + 96)) < 80 + CELL / 2 && Math.abs(cy - miniY) < 34 + CELL / 2) continue;
                this.bindCell(node, x, y, openable.has(key));
            }
        }

        // 顶部暗渐变承托条（探索深色迷雾上固定用月白/暖金亮色字，保证高对比可读）。
        rect(content, w, 178, new Color(14, 22, 24, 224), 0, top - 16, 'top-hud-shade');
        const rationText = `粮草 ${view.rations}${view.stepsAfterEmpty ? `（断粮 ${view.stepsAfterEmpty}/${config.balance.rationGraceSteps}）` : ''}`;
        const obj = view.objective;
        const hudBox = make('hud-left', content, 360, 100, -175, barY + 2);
        if (obj) {
            hudBox.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.closeOverlays();
                this.objectiveOpen = true;
                this.render();
            });
        }
        labelLeft(hudBox, clip(`${this.freeCamera ? '自由查看 · ' : ''}${map.name}（${view.pos.x},${view.pos.y}）`, 18),
            346, 22, new Color(244, 214, 134, 255), -172, 32);
        labelLeft(hudBox, `负重 ${view.load}/${view.capacity} · ${rationText}`,
            346, 19, view.rations === 0 ? new Color(255, 134, 114, 255) : new Color(242, 248, 246, 255), -172, 2);
        if (obj) {
            labelLeft(hudBox, clip(`目标：${obj.main.done ? '主目标达成' : obj.main.text}`, 18),
                346, 18, obj.main.done ? new Color(118, 224, 176, 255) : new Color(178, 200, 196, 255), -172, -26);
        }
        if (this.notice) {
            const noticePill = roundRect(content, 440, 34, Radius.chip, new Color(168, 48, 42, 236), 0, hudBottomY - 12, 'expedition-notice');
            label(noticePill, clip(this.notice, 24), 19, new Color(255, 248, 244, 255), 0, 0);
        }

        // ---- 顶部右侧紧凑一排圆形青瓷徽标操作栏 ----
        this.renderSideActions(content, canAct, barY + 6, w, !!obj?.main.done);

        // ---- 左下角「暂离回城」无边线明暗自适应色块胶囊 ----
        if (showMini) {
            const leaveBtn = roundRect(content, 152, 54, Radius.button, ThemeColors.hudSurface, -w / 2 + 96, miniY - 26, 'btn:暂离回城');
            label(leaveBtn, '‹ 暂离回城', 21, ThemeColors.btnNormalText, 0, 0);
            leaveBtn.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                this.params.audio.sfx('click');
                this.params.nav.back();
            });
        }

        // ---- 右下角实时缩略小地图（点击展开全图总览） ----
        if (showMini) {
            this.renderMiniMap(content, view, width, height, miniX, miniY);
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
            const mask = rect(content, w, Math.max(h, 2400), new Color(0, 0, 0, 175), 0, 0, 'explore-mask');
            mask.addComponent(BlockInputEvents);
            if (hasDismissibleOverlay && !(pending && !this.pendingTransition)) {
                mask.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                    e.propagationStopped = true;
                    this.closeOverlays();
                    this.render();
                });
            }
        }
        if (this.overviewOpen) {
            const step = Math.floor(Math.min(600 / width, (h - 340) / height));
            const sheetH = height * step + 170;
            const sheet = rect(content, 680, sheetH, Palette.panel, 0, 0, 'overview-sheet');
            this.skinNode(sheet, 'panel-dialog');
            const pct = obj ? obj.full.percent : Math.round((view.cellStates.filter((c) => c.state !== 'unknown').length / Math.max(1, width * height)) * 100);
            label(sheet, `${map.name} · 已探 ${pct}%`, 26, Palette.gold, 0, height * step / 2 + 48);
            for (const cell of view.cellStates) {
                if (cell.state === 'unknown') continue;
                const x = (cell.x - (width - 1) / 2) * step;
                const y = (cell.y - (height - 1) / 2) * step + 6;
                const tile = rect(sheet, step - 3, step - 3, cellColor(cell, cell.state), x, y);
                if (cell.state === 'current') outline(tile, step - 3, step - 3, Palette.gold, 2);
                label(tile, cell.state === 'current' ? '队' : cellGlyph(cell), 17,
                    cell.state === 'current' ? Palette.gold : Palette.text);
            }
            label(sheet, '队:当前 · 帅:首领 · 菁:精英 · 宝:宝箱 · 营:据点', FontSize.XS, Palette.dim, 0, -height * step / 2 - 14);
            this.skinNode(button(sheet, '返回探索', 180, 48, 0, -height * step / 2 - 52, () => {
                this.overviewOpen = false;
                this.render();
            }, Palette.panelLight, 20), 'btn-normal');
        } else if (this.infoOpen) {
            const sheet = rect(content, 640, 210, Palette.panelLight);
            labelLeft(sheet, `携带 ${bagText(view.carried)}`, 592, 22, Palette.gold, -296, 55);
            labelLeft(sheet, `已入仓 ${bagText(view.secured)}`, 592, 22, Palette.heal, -296, 12);
            button(sheet, '关闭', 140, 48, 0, -55, () => { this.infoOpen = false; this.render(); });
        } else if (this.crewOpen) {
            const sheet = rect(content, 640, 442, Palette.panelLight, 0, 0, 'expedition-crew');
            this.skinNode(sheet, 'panel-dialog');
            label(sheet, '出征队伍', 28, Palette.gold, 0, 180);
            session.state.formation.filter((uid): uid is string => !!uid).forEach((uid, i) => {
                const hero = session.getHeroDetail(uid);
                if (!hero) return;
                const role = config.classes.find((row) => row.id === hero.classId)?.name ?? '';
                labelLeft(sheet, `${hero.name} · ${role} · ${hero.injured ? `重伤 ${hero.injured} 层` : '健康'}`,
                    554, 22, hero.injured ? Palette.hpEnemy : Palette.text, -277, 122 - i * 46);
            });
            button(sheet, '返回地图', 150, 48, 0, -174, () => { this.crewOpen = false; this.render(); });
        } else if (this.scrollConfirm && canAct) {
            const sheet = rect(content, 640, 218, Palette.panelLight, 0, 0, 'scroll-confirm');
            this.skinNode(sheet, 'panel-dialog');
            label(sheet, '消耗银两 1，保留携带和已入仓物资', 22, Palette.text, 0, 52);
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
        else this.renderBottom(content, canAct, view, pendingBattle, pendingEvent);
        if (this.marching && !pendingBattle) {
            button(content, '停止行军', 180, 56, 0, Math.max(-h / 2 + insets.bottom + 70, (this.guideTopY() ?? -h / 2) + 40), () => {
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
        view: NonNullable<ReturnType<GameSession['gridView']>>,
        width: number,
        height: number,
        cx: number,
        cy: number,
    ): void {
        const boxW = 128;
        const boxH = 128;
        const mini = roundRect(content, boxW, boxH, Radius.card, new Color(10, 13, 18, 218), cx, cy, 'mini-map');
        outline(mini, boxW, boxH, Palette.goldDim, 1.5);
        const pad = 12;
        const dot = Math.max(5, Math.floor(Math.min((boxW - pad * 2) / width, (boxH - pad * 2 - 14) / height)));
        const g = make('mini-dots', mini, boxW, boxH, 0, 8).addComponent(Graphics);
        for (const cell of view.cellStates) {
            if (cell.state === 'unknown') continue;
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
                g.fillColor = cell.state === 'memory' ? new Color(74, 82, 92, 165) : new Color(138, 128, 106, 210);
                g.rect(px - dot / 2 + 1, py - dot / 2 + 1, Math.max(2, dot - 2), Math.max(2, dot - 2));
            }
            g.fill();
        }
        label(mini, '缩略图', FontSize.XS, new Color(188, 210, 206, 255), 0, -boxH / 2 + 11);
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
        // 顶部右侧单排圆形旧铜徽（对齐《地下城堡2》顶栏，彻底释放地图视野）。
        const stepX = 66;
        const rightEdge = pageW / 2 - 42;
        const startX = rightEdge - (actions.length - 1) * stepX;
        actions.forEach(([text, icon, run, danger], i) => {
            const x = startX + i * stepX;
            const holder = make(`hud-act:${text}`, content, 58, 76, x, barY);
            const g = holder.addComponent(Graphics);
            g.fillColor = danger ? new Color(64, 22, 20, 236) : new Color(20, 36, 38, 236);
            g.circle(0, 10, 26);
            g.fill();
            g.lineWidth = 2;
            g.strokeColor = danger ? new Color(242, 114, 102, 235) : new Color(118, 204, 194, 235);
            g.circle(0, 10, 26);
            g.stroke();
            const tint = danger ? new Color(255, 146, 134, 255) : new Color(148, 224, 214, 255);
            iconGlyph(holder, icon, 0, 10, 24, tint);
            label(holder, text, FontSize.XS, danger ? tint : new Color(240, 248, 246, 255), 0, -28);
            holder.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                e.propagationStopped = true;
                run();
            });
        });
    }

    private renderObjective(content: Node, obj: ExpeditionObjective): void {
        const sheet = rect(content, 640, 250, Palette.panelLight, 0, WINDOW_Y, 'objective-sheet');
        this.skinNode(sheet, 'panel-dialog');
        label(sheet, `主目标：${obj.main.text}`, 24, obj.main.done ? Palette.heal : Palette.gold, 0, 90);
        label(sheet, clip(obj.main.hint, 32), FontSize.S, Palette.text, 0, 50);
        label(sheet, `全探索：${obj.full.text} · ${obj.full.revealed}/${obj.full.total}（${obj.full.percent}%）`,
            19, Palette.text, 0, 12);
        label(sheet, obj.mechanic ? clip(`${obj.mechanic.name}：${obj.mechanic.text}`, 32) : '暂无额外机制提示',
            FontSize.XS, Palette.dim, 0, -26);
        const exp = this.params.session.state.expedition;
        if (exp?.mapId === 'map-03') {
            const flags = new Set(exp.flags || []);
            const cleared = ['fire-ship-1', 'fire-ship-2'].filter((id) => flags.has(id)).length;
            const wind = flags.has('wind-east') ? '东风' : flags.has('wind-west') ? '西风' : '无风';
            label(sheet, `当前准备：${wind} · 火船已清 ${cleared}/2（只影响本次远征）`,
                FontSize.XS, Palette.dim, 0, -55);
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
        this.skinNode(button(sheet, '关闭', 140, 44, 0, -84, () => {
            this.objectiveOpen = false;
            this.render();
        }, Palette.panelLight, 20), 'btn-normal');
    }

    /** 精英/Boss 先确认，不因误触高难战斗而把玩家丢进战场。 */
    private renderBattleConfirm(content: Node): void {
        const target = this.battleConfirm!;
        const exp = this.params.session.state.expedition;
        const south = exp?.mapId === 'map-07' && target.kind === 'boss';
        const camps = exp?.mapId === 'map-05' && target.kind === 'boss' ? guanduCamps(exp.flags) : undefined;
        const expanded = south || !!camps;
        const sheet = rect(content, 620, expanded ? 320 : 230, Palette.panelLight, 0, WINDOW_Y, 'battle-confirm');
        this.skinNode(sheet, 'panel-dialog');
        const title = camps ? '袁绍' : south ? '孟获、祝融' : target.kind === 'boss' ? '强敌守关' : '精英伏兵';
        label(sheet, `${title} · ${target.x},${target.y}`, 26, Palette.hpEnemy, 0, expanded ? 121 : 76);
        if (camps) {
            label(sheet, `粮营已破 ${camps.count}/2 · 防御降低 ${camps.defLoss} · ${camps.shieldRemoved ? '护盾已断' : '仍能开盾'}`, 21, Palette.heal, 0, 74);
            label(sheet, camps.shieldRemoved ? '袁绍仍会蓄力和变阵，留能量打断。' : '每破一营削减 9 点防御。攻破东西两营，袁绍无法开盾。', 18, Palette.gold, 0, 33);
        }
        if (south) {
            const wells = springCount(exp?.flags);
            label(sheet, `药泉 ${wells}/2 · 双将攻击各减 ${20 * wells} · 持续伤害威力减 ${30 * wells}%`, 21, Palette.heal, 0, 74);
            label(sheet, '一人倒下，另一人攻击提高 25%。祝融会连击并持续伤害全队。', 18, Palette.gold, 0, 33);
        }
        this.params.session.refreshInjuries();
        const health = formationHealth(this.params.session);
        const warning = `可出战 ${health.ready} 人 · 重伤 ${health.wounded} 人 · ${health.missing ? '还缺草药 ' + health.missing + ' 份' : '草药充足，可先疗伤'}`;
        label(sheet, health.wounded ? warning : '进入后将锁定当前格，打赢才能继续前进。',
            FontSize.S, health.wounded ? Palette.hpEnemy : Palette.text, 0, expanded ? -12 : 34);
        const buttonY = expanded ? -90 : -40;
        const width = health.wounded ? 174 : 220;
        const gap = health.wounded ? 190 : 130;
        this.skinNode(button(sheet, '进入战斗', width, 54, -gap, buttonY, () => {
            this.battleConfirm = null;
            this.moveOnMap(target.x, target.y);
        }, Palette.accent, 22), 'btn-primary');
        if (health.wounded) this.skinNode(button(sheet, '先去医帐', width, 54, 0, buttonY, () => {
            this.battleConfirm = null;
            this.render();
            this.params.nav.openRecover();
        }, Palette.panelLight, 22), 'btn-normal');
        this.skinNode(button(sheet, '先不挑战', width, 54, gap, buttonY, () => {
            this.battleConfirm = null;
            this.render();
        }, Palette.panelLight, 22), 'btn-normal');
    }

    /** 撤退前明确告知哪些携带会保留、哪些会丢失，不混同回城卷轴。 */
    private renderRetreatConfirm(content: Node, view: NonNullable<ReturnType<GameSession['gridView']>>): void {
        const sheet = rect(content, 640, 230, Palette.panelLight, 0, WINDOW_Y, 'retreat-confirm');
        this.skinNode(sheet, 'panel-dialog');
        const atEntry = view.pos.x === this.params.session.state.expedition?.entry?.x
            && view.pos.y === this.params.session.state.expedition?.entry?.y;
        label(sheet, '确认撤退回城？', 26, Palette.gold, 0, 76);
        label(sheet, `已入仓：${bagText(view.secured)}`, FontSize.S, Palette.heal, 0, 36);
        label(sheet, atEntry ? '当前在入口：撤退保留全部携带。' : `未入仓：${bagText(view.carried)} · 非入口撤退将丢失。`,
            18, atEntry ? Palette.heal : Palette.hpEnemy, 0, 4);
        this.skinNode(button(sheet, '确认撤退', 220, 54, -130, -48, () => {
            this.retreatConfirm = false;
            const r = this.params.session.retreat();
            if (r.ok) { this.params.nav.back(); return; }
            if (!r.ok) this.notice = r.message;
            this.render();
        }, Palette.accent, 22), 'btn-primary');
        this.skinNode(button(sheet, '继续探索', 220, 54, 130, -48, () => {
            this.retreatConfirm = false;
            this.render();
        }, Palette.panelLight, 22), 'btn-normal');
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
            this.notice = '高难战斗需先确认';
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
        if (uncollected) this.notice = '负重不足，未取得 ' + bagText(uncollected);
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
                         pendingBattle: boolean, pendingEvent: boolean): void {
        const { session, config } = this.params;
        const expedition = session.state.expedition!;
        // 悬浮面板：盖在地图下方约两行，离开后地图照常显示。
        const hasSheet = (this.previewTarget && this.previewResult && canAct) || (this.campOpen && canAct)
            || (pendingBattle && !this.pendingTransition) || pendingEvent;
        const eventOptionRows = pendingEvent
            ? Math.ceil((config.events.find((e) => e.id === expedition.pendingEventId)?.options.length ?? 0) / 2)
            : 0;
        const previewOpen = !!(this.previewTarget && this.previewResult && canAct);
        const sheetH = this.campOpen && canAct ? 344
            : previewOpen ? 256 : Math.max(210, 160 + eventOptionRows * 64);
        if (hasSheet) {
            // 引导条在时把弹层抬到它上沿之上：引导条挂在根节点、最后画，
            // 会压住「开始移动」这类按钮（引导条本体还吞触摸，按了没反应）。
            const sheetCenterY = bottomSheetCenterY({
                pageHeight: pageSize(this.root).h,
                bottomInset: pageInsets().bottom,
                sheetHeight: sheetH,
                guideTopY: this.guideTopY(),
            });
            const panel = rect(content, 690, sheetH, new Color(10, 12, 18, 238), 0, sheetCenterY, 'bottom-sheet');
            this.skinNode(panel, 'panel-dialog');

            if (this.previewTarget && this.previewResult && canAct) {
                const p = this.previewResult;
                // 信息分层：标题报去向，下面三行「路线 / 风险 / 负重」左对齐成清单，
                // 不再四行居中挤成一团；风险与超载用红字单独挑出。
                label(panel, `前往 ${this.previewTarget.x},${this.previewTarget.y}`, 26, Palette.gold, 0, 92);
                labelLeft(panel, `${p.steps} 步 · 粮草 ${p.rationCost}`, 620, 20, Palette.text, -310, 52);
                labelLeft(panel, p.risks.length ? `途中风险：${p.risks.join(' / ')}` : '途中无已知遭遇', 620, 19,
                    p.risks.length ? Palette.hpEnemy : Palette.dim, -310, 20);
                labelLeft(panel, `预计负重 ${p.projectedLoad}/${view.capacity}`, 620, FontSize.XS,
                    p.projectedLoad >= view.capacity ? Palette.hpEnemy : Palette.dim, -310, -8);
                const warning = marchWarning(p.rationCost, expedition.rations ?? 0, p.risks);
                if (warning || p.stopReason) labelLeft(panel, warning || p.stopReason!, 620, FontSize.XS, Palette.dim, -310, -28);
                this.skinNode(button(panel, '开始移动', 180, 52, -150, -76, () => {
                    const target = this.previewTarget!;
                    if (this.confirmKnownThreat(p, target.x, target.y)) return;
                    this.moveOnMap(target.x, target.y, true);
                }, Palette.accent, 24), 'btn-primary');
                this.skinNode(button(panel, '取消', 180, 52, 150, -76, () => {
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
                label(panel, '遭遇战斗', 26, Palette.gold, 0, 66);
                label(panel, cellKeyNow ? `${cellKeyNow} · 打赢才能继续前进` : '打赢才能继续前进', 21, Palette.dim, 0, 26);
                this.skinNode(button(panel, '进入战斗', 280, 56, 0, -38, () => {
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

/** 六态格子配色：空白已探路格极淡透出荒道底图，特殊格/危险格给语义底色。 */
function cellColor(cell: GridCellView | undefined, state: GridCellView['state']): Color {
    if (!cell || state === 'unknown') return FOG_COLOR;
    if (state === 'current') return new Color(138, 88, 36, 78);
    if (cell.type === 'gate' && cell.gate
        && ((cell.gate.requiresFlag && !cell.gate.hasFlag) || cell.gate.current < cell.gate.required)) return Palette.accent;
    // 赤壁样板：风向台偏冷、未清火船偏暖，关掉粒子也能在地图上认出来。
    if (cell.type === 'wind') return new Color(38, 72, 88, 96);
    if (cell.type === 'fireShip' && !cell.taken) return new Color(96, 48, 32, 96);
    // 伏兵预警（契约 §19）：偏暗红与火船同族，字形「伏」兜底，色弱也能靠字形区分。
    if (cell.danger) return new Color(96, 36, 32, 110);
    if (state === 'openable') return new Color(118, 94, 56, 48);
    if (state === 'memory') return new Color(10, 16, 20, 82);
    return new Color(16, 22, 26, 26);
}

/** 特殊格才返回手绘图标名；普通空地与已清/已取格返回 null，把荒道风景完整留出来。 */
function gridIconOf(type: string, taken: boolean, cleared: boolean): string | null {
    if (taken && ['chest', 'mine', 'herb', 'forage', 'hidden', 'fireShip'].indexOf(type) >= 0) return null;
    if (cleared && ['battle', 'elite', 'boss'].indexOf(type) >= 0) return null;
    const names: Record<string, string> = {
        battle: 'sgcity-grid-battle', elite: 'sgcity-grid-elite', boss: 'sgcity-grid-boss',
        event: 'sgcity-grid-event', chest: 'sgcity-grid-chest', mine: 'sgcity-grid-mine',
        herb: 'sgcity-grid-herb', forage: 'sgcity-grid-forage', hidden: 'sgcity-grid-chest',
        entry: 'sgcity-grid-entry', gate: 'sgcity-grid-entry', quest: 'sgcity-grid-event',
        wind: 'sgcity-grid-event', fireShip: 'sgcity-grid-battle',
    };
    return names[type] ?? null;
}

/** 格子地标名（对齐《地下城堡2》：重要节点直接亮出短地标，普通已清格留白）。 */
function landmarkName(cell: GridCellView): string {
    if (cell.danger) return '伏兵';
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
    if (cell.label && (cell.label.indexOf('已取') >= 0 || cell.label.indexOf('已清') >= 0)) return '';
    return glyphs[cell.type] ?? (cell.type === 'gate' ? '关' : '');
}

function lockText(unlock: { bossMapId?: string; buildingId?: string; buildingLevel?: number }): string {
    const parts: string[] = [];
    if (unlock.bossMapId) parts.push('前置通关');
    if (unlock.buildingId) parts.push(`${({ manor: '庄园', tavern: '酒馆', workshop: '工坊', warehouse: '仓库' } as Record<string, string>)[unlock.buildingId] ?? unlock.buildingId} Lv${unlock.buildingLevel ?? 1}`);
    return `未解锁：${parts.join(' + ')}`;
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

/** 按章节地貌切换四套探索俯视地表：泥石(1-2)/水寨湿地(3,6)/焦土火城(4-5)/南中苔石(7-8)。 */
function groundThemeForMap(mapId: string): string {
    if (mapId === 'map-03' || mapId === 'map-06') return 'bg-grid-ground-water';
    if (mapId === 'map-04' || mapId === 'map-05') return 'bg-grid-ground-fire';
    if (mapId === 'map-07' || mapId === 'map-08') return 'bg-grid-ground-jungle';
    return 'bg-grid-ground';
}
