import { BlockInputEvents, Color, EventTouch, Graphics, Node } from 'cc';
import { SgPage, PAGE_TOP } from './page';
import { pageInsets, pageSize } from './kit';
import { button, FontSize, label, labelLeft, make, Palette, rect } from '../../ui/Ui';
import type { ExpeditionObjective, GridCellView, PathPreview } from '../domain/types';
import { buildGrid, cellKey, parseCellKey } from '../domain/grid';
import type { GameSession } from '../domain/types';

/**
 * 网格交互保持固定步进，根据可见高度和地图大小计算视窗。
 */
const CELL = 68;
const STEP = 72;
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

    destroy(): void {
        if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
        this.longPressTimer = null;
        super.destroy();
    }

    protected renderContent(): void {
        this.mapLayer?.destroy();
        this.mapLayer = null;
        const content = this.beginRender('探索', 'bg-citygate');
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
        this.objectiveOpen = false;
        this.battleConfirm = null;
        this.retreatConfirm = false;
        label(content, '选择地图', 28, Palette.dim, 0, PAGE_TOP);
        const tactics = button(content, '战前战术', 170, 52, 250, PAGE_TOP, () => {
            this.params.audio.sfx('click');
            this.params.nav.openTactics();
        }, Palette.panelLight, 24);
        this.skinNode(tactics, 'btn-normal');
        let y = PAGE_TOP - 60;
        for (const map of this.params.config.maps.slice().sort((a, b) => a.order - b.order)) {
            const mapState = state.maps[map.id];
            const card = make(`map:${map.id}`, content, 690, 150, 0, y);
            rect(card, 690, 150, mapState.unlocked ? Palette.panel : Palette.bg);
            if (mapState.unlocked) this.skinNode(card, 'panel-main');
            const bossRow = this.params.config.enemies.find((e) => e.id === map.bossEnemyId);
            label(card, map.name, 30, mapState.unlocked ? Palette.gold : Palette.dim, -80, 40);
            label(card, mapState.unlocked
                ? `推荐战力 ${map.recommendedPower} · 食物 ${map.foodCost}`
                : lockText(map.unlock), 22, Palette.dim, -80, 2);
            label(card, mapState.firstCleared
                ? `已首通 · ${bossRow?.name ?? ''} 最高分 ${mapState.bestScore}`
                : `Boss：${bossRow?.name ?? ''}`, 22, mapState.firstCleared ? Palette.heal : Palette.text, -80, -36);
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
        label(content, `出征把食物换成粮草；撤退保留已入仓奖励，未完成的战斗不结算。${risk}`,
            21, deployed < 4 ? Palette.accent : Palette.dim, 0, y - 10);
    }

    /** M4 网格远征整页：紧凑 HUD + 目标 + 大格子视窗 + 底部动作。 */
    private renderGrid(content: Node): void {
        const { session, config } = this.params;
        const view = session.gridView();
        if (!view) {
            this.renderLinearRun(content, session.state.expedition!.mapId);
            return;
        }
        const expedition = session.state.expedition!;
        const map = config.maps.find((m) => m.id === expedition.mapId)!;
        const pendingBattle = !!expedition.pendingSettlementKey;
        const pendingEvent = !!expedition.pendingEventId;
        const canAct = !pendingBattle && !pendingEvent;
        if (!this.freeCamera || !this.cameraPos) this.cameraPos = { ...view.pos };
        const centerX = Math.max(0, Math.min(map.grid!.width - 1, this.cameraPos.x));
        const centerY = Math.max(0, Math.min(map.grid!.height - 1, this.cameraPos.y));

        const { w, h } = pageSize(this.root);
        const insets = pageInsets();
        const top = h / 2 - Math.max(122, insets.top + 62);
        const viewport = rect(content, w, h, new Color(12, 20, 20, 255), 0, 0, 'map-viewport');
        const cells = new Map(view.cellStates.map((c) => [cellKey(c.x, c.y), c]));
        const openable = new Set(view.openable);
        const { width, height } = map.grid!;
        const cols = Math.min(width, Math.floor(w / STEP));
        const rows = Math.min(height, Math.max(1, Math.floor((h - 290 - insets.bottom) / STEP)));
        const startX = Math.max(0, Math.min(width - cols, centerX - Math.floor(cols / 2)));
        const startY = Math.min(height - 1, Math.max(rows - 1, centerY + Math.floor(rows / 2)));

        for (let row = 0; row < rows; row += 1) {
            for (let col = 0; col < cols; col += 1) {
                const x = startX + col;
                const y = startY - row;
                if (x < 0 || y < 0 || x >= map.grid!.width || y >= map.grid!.height) continue;
                const key = cellKey(x, y);
                const cell = cells.get(key);
                const cx = (col - (cols - 1) / 2) * STEP;
                const cy = ((rows - 1) / 2 - row) * STEP - 42;
                const state = cell?.state ?? 'unknown';
                // 可翻开格先铺金色外框，再叠色块，玩家不必读说明就知道下一步点哪。
                if (state === 'openable') rect(viewport, CELL + 6, CELL + 6, Palette.gold, cx, cy, `frame:${key}`);
                const node = rect(viewport, CELL, CELL, cellColor(cell, state), cx, cy, `cell:${key}`);
                if (state === 'current') {
                    const fire = make('party-torch', node, 48, 52);
                    drawPartyToken(fire, 0, 0);
                    this.skinGridIcon(fire, 'sgcity-item-torch');
                    if (canAct) node.on(Node.EventType.TOUCH_END, (e: EventTouch) => {
                        if (this.dragged) return;
                        e.propagationStopped = true;
                        this.openCamp();
                    });
                    continue;
                }
                if (state === 'memory') rect(node, CELL, CELL, new Color(4, 6, 10, 80));

                if (cell && state !== 'unknown') {
                    const icon = gridIconOf(cell.type, cell.taken, cell.cleared);
                    const art = make('icon', node, 26, 26, 0, 6);
                    this.skinGridIcon(art, icon);
                    label(node, cellGlyph(cell), 19, state === 'memory' ? Palette.dim : Palette.text, 0, -10);
                    if (cell.gate && cell.gate.current < cell.gate.required) {
                        label(node, `缺${cell.gate.required - cell.gate.current}`, FontSize.XS, Palette.hpEnemy, 0, -28);
                    }
                }
                if (!canAct || state === 'unknown') continue;
                this.bindCell(node, x, y, openable.has(key));
            }
        }

        const rationText = `粮草 ${view.rations}${view.stepsAfterEmpty ? `（断粮 ${view.stepsAfterEmpty}/${config.balance.rationGraceSteps}）` : ''}`;
        const hudY = top - 28;
        labelLeft(content, clip(`${this.freeCamera ? '自由查看 · ' : ''}${map.name}（${view.pos.x},${view.pos.y}）`, 22),
            420, 22, Palette.gold, -342, hudY + 26);
        labelLeft(content, `负重 ${view.load}/${view.capacity} · ${rationText}`,
            420, 19, view.rations === 0 ? Palette.hpEnemy : Palette.text, -342, hudY - 2);
        const obj = view.objective;
        if (obj) {
            labelLeft(content, clip(`目标：${obj.main.done ? '主目标达成' : obj.main.text}`, 26),
                420, 19, obj.main.done ? Palette.heal : Palette.dim, -342, hudY - 30);
        }
        if (this.notice) labelLeft(content, clip(this.notice, 22), 420, 19, Palette.hpEnemy, -342, hudY - 58);

        // ---- 右上角悬浮操作：扎营 / 回卷 / 撤退 / 信息 / 目标，竖向排列 ----
        this.renderSideActions(content, canAct, top);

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
            if (Math.abs(dx) + Math.abs(dy) < 24) return;
            this.dragged = true;
            if (this.longPressTimer !== null) clearTimeout(this.longPressTimer);
            this.longPressTimer = null;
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
            if (this.dragged) this.render();
        });
        viewport.on(Node.EventType.TOUCH_CANCEL, () => {
            if (this.dragged) this.render();
        });
        const pending = pendingBattle || pendingEvent;
        if (this.overviewOpen || this.infoOpen || this.objectiveOpen || this.battleConfirm
            || this.retreatConfirm || this.campOpen || this.previewResult || pending) {
            const mask = rect(content, w, h, new Color(0, 0, 0, 160), 0, 0, 'explore-mask');
            mask.addComponent(BlockInputEvents);
        }
        if (this.overviewOpen) {
            const step = Math.floor(Math.min(620 / width, (h - 300) / height));
            const sheet = rect(content, 680, height * step + 130, Palette.panel);
            label(sheet, '已探索地图', 26, Palette.gold, 0, height * step / 2 + 34);
            for (const cell of view.cellStates) {
                if (cell.state === 'unknown') continue;
                const x = (cell.x - (width - 1) / 2) * step;
                const y = (cell.y - (height - 1) / 2) * step;
                const tile = rect(sheet, step - 3, step - 3, cellColor(cell, cell.state), x, y);
                label(tile, cell.state === 'current' ? '队' : cellGlyph(cell), 17, Palette.text);
            }
            button(sheet, '返回探索', 166, 48, 0, -height * step / 2 - 34, () => {
                this.overviewOpen = false;
                this.render();
            });
        } else if (this.infoOpen) {
            const sheet = rect(content, 640, 210, Palette.panelLight);
            labelLeft(sheet, `携带 ${bagText(view.carried)}`, 592, 22, Palette.gold, -296, 55);
            labelLeft(sheet, `已入仓 ${bagText(view.secured)}`, 592, 22, Palette.heal, -296, 12);
            button(sheet, '关闭', 140, 48, 0, -55, () => { this.infoOpen = false; this.render(); });
        } else if (this.objectiveOpen && obj) this.renderObjective(content, obj);
        else if (this.battleConfirm && canAct) this.renderBattleConfirm(content);
        else if (this.retreatConfirm && canAct) this.renderRetreatConfirm(content, view);
        else this.renderBottom(content, canAct, view, pendingBattle, pendingEvent);
    }

    private openCamp(): void {
        this.campOpen = true;
        this.previewTarget = null;
        this.previewResult = null;
        this.render();
    }

    private renderSideActions(content: Node, canAct: boolean, top: number): void {
        const actions: Array<[string, () => void]> = [
            ['全图', () => { this.overviewOpen = true; this.render(); }],
            ['行囊', () => { this.infoOpen = true; this.render(); }],
            ['目标', () => {
                if (!this.params.session.gridView()?.objective) return;
                this.objectiveOpen = true;
                this.render();
            }],
        ];
        if (canAct) actions.push(
            ['扎营', () => this.openCamp()],
            ['回城卷轴', () => {
                const r = this.params.session.useScroll();
                this.notice = r.ok ? '已使用回城卷轴' : r.message;
                this.render();
            }],
            ['撤退回城', () => { this.retreatConfirm = true; this.render(); }],
        );
        if (this.freeCamera) actions.push(['回到队伍', () => {
            this.freeCamera = false;
            this.cameraPos = null;
            this.render();
        }]);
        actions.forEach(([text, run], i) => {
            const control = button(content, text, 120, 48, 295, top - i * 56, run, Palette.panelLight, 19);
            this.skinNode(control, 'btn-normal');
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
        this.skinNode(button(sheet, '关闭', 140, 44, 0, -84, () => {
            this.objectiveOpen = false;
            this.render();
        }, Palette.panelLight, 20), 'btn-normal');
    }

    /** 精英/Boss 先确认，不因误触高难战斗而把玩家丢进战场。 */
    private renderBattleConfirm(content: Node): void {
        const target = this.battleConfirm!;
        const sheet = rect(content, 620, 230, Palette.panelLight, 0, WINDOW_Y, 'battle-confirm');
        this.skinNode(sheet, 'panel-dialog');
        const title = target.kind === 'boss' ? '强敌守关' : '精英伏兵';
        label(sheet, `${title} · ${target.x},${target.y}`, 26, Palette.hpEnemy, 0, 76);
        label(sheet, '进入后将锁定当前格，打赢才能继续前进；可先取消并整备。', FontSize.S, Palette.text, 0, 34);
        this.skinNode(button(sheet, '进入战斗', 220, 54, -130, -40, () => {
            const r = this.params.session.moveTo(target.x, target.y);
            this.battleConfirm = null;
            this.previewTarget = null;
            this.previewResult = null;
            if (!r.ok) this.notice = r.message;
            else if (r.ok && r.value.settlementKey) {
                this.params.nav.openBattle({
                    settlementKey: r.value.settlementKey,
                    nodeLabel: `远征 ${target.x},${target.y}`,
                    kind: battleKindFromPending(this.params.session),
                });
                return;
            }
            this.render();
        }, Palette.accent, 22), 'btn-primary');
        this.skinNode(button(sheet, '先不挑战', 220, 54, 130, -40, () => {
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
                if (this.confirmKnownThreat(preview, x, y)) return;
                this.params.audio.sfx('click');
                this.notice = `快捷寻路 ${preview.steps} 步，约耗粮草 ${preview.rationCost}`;
                const r = this.params.session.moveTo(x, y);
                if (!r.ok) this.notice = r.message;
                else if (r.ok && r.value.settlementKey) {
                    this.params.nav.openBattle({ settlementKey: r.value.settlementKey, nodeLabel: `远征 ${x},${y}`, kind: battleKindFromPending(this.params.session) });
                    return;
                }
                this.render();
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
            const r = session.moveTo(x, y);
            this.params.audio.sfx(r.ok ? 'click' : 'click');
            if (!r.ok) this.notice = r.message;
            else {
                this.notice = '';
                // 新手引导：真的走了一格，才算学会「点可翻开格」。
                session.ackGuide('explore');
                if (r.ok && r.value.settlementKey) {
                    this.params.nav.openBattle({ settlementKey: r.value.settlementKey, nodeLabel: `远征 ${x},${y}`, kind });
                    return;
                }
            }
            this.render();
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

    /**
     * 预览、待战、事件和扎营面板在需要时浮在地图下缘。
     */
    private renderBottom(content: Node, canAct: boolean, view: NonNullable<ReturnType<GameSession['gridView']>>,
                         pendingBattle: boolean, pendingEvent: boolean): void {
        const { session, config } = this.params;
        const expedition = session.state.expedition!;
        // 悬浮面板：盖在地图下方约两行，离开后地图照常显示。
        const sheetY = -pageSize(this.root).h / 2 + pageInsets().bottom + 143;
        const hasSheet = (this.previewTarget && this.previewResult && canAct) || (this.campOpen && canAct)
            || pendingBattle || pendingEvent;
        const eventOptionRows = pendingEvent
            ? Math.ceil((config.events.find((e) => e.id === expedition.pendingEventId)?.options.length ?? 0) / 2)
            : 0;
        const sheetH = Math.max(210, 160 + eventOptionRows * 64);
        if (hasSheet) {
            const panel = rect(content, 690, sheetH, new Color(10, 12, 18, 238), 0, sheetY + (sheetH - 210) / 2, 'bottom-sheet');
            this.skinNode(panel, 'panel-dialog');

            if (this.previewTarget && this.previewResult && canAct) {
                const p = this.previewResult;
                label(panel, `前往 ${this.previewTarget.x},${this.previewTarget.y} · ${p.steps} 步 · 粮草 ${p.rationCost}`, 24, Palette.gold, 0, 66);
                label(panel, p.risks.length ? `途中风险：${p.risks.join(' / ')}` : '途中无已知遭遇', 19,
                    p.risks.length ? Palette.hpEnemy : Palette.dim, 0, 30);
                label(panel, `预计负重 ${p.projectedLoad}/${view.capacity}`, FontSize.XS,
                    p.projectedLoad >= view.capacity ? Palette.hpEnemy : Palette.dim, 0, 10);
                if (p.stopReason) label(panel, p.stopReason, FontSize.S, Palette.dim, 0, -8);
                this.skinNode(button(panel, '开始移动', 180, 52, -150, -54, () => {
                    const target = this.previewTarget!;
                    if (this.confirmKnownThreat(p, target.x, target.y)) return;
                    const r = session.moveTo(target.x, target.y);
                    this.previewTarget = null;
                    this.previewResult = null;
                    if (!r.ok) this.notice = r.message;
                    else if (r.ok && r.value.settlementKey) {
                        this.params.nav.openBattle({ settlementKey: r.value.settlementKey, nodeLabel: '远征路径', kind: battleKindFromPending(session) });
                        return;
                    }
                    this.render();
                }, Palette.accent, 24), 'btn-primary');
                this.skinNode(button(panel, '取消', 180, 52, 150, -54, () => {
                    this.previewTarget = null;
                    this.previewResult = null;
                    this.render();
                }, Palette.panelLight, 24), 'btn-normal');
            } else if (this.campOpen && canAct) {
                label(panel, '扎营 · 四动作（帐篷次数有限）', 24, Palette.gold, 0, 66);
                const actions: Array<[string, () => void]> = [
                    ['烹饪', () => this.doCamp('cook')],
                    ['休整', () => this.doCamp('rest')],
                    ['整备', () => this.doCamp('prepare')],
                    ['侦察', () => this.doCamp('scout')],
                ];
                actions.forEach(([text, act], i) => {
                    this.skinNode(button(panel, text, 148, 52, -255 + i * 170, 6, act, Palette.panelLight, 23), 'btn-normal');
                });
                this.skinNode(button(panel, '关闭', 120, 44, 0, -60, () => { this.campOpen = false; this.render(); }, Palette.dim, 20), 'btn-normal');
            } else if (pendingBattle) {
                const cellKeyNow = expedition.pendingGridCell;
                label(panel, '遭遇战斗', 26, Palette.gold, 0, 66);
                label(panel, cellKeyNow ? `${cellKeyNow} · 打赢才能继续前进` : '打赢才能继续前进', 21, Palette.dim, 0, 26);
                this.skinNode(button(panel, '进入战斗', 280, 56, 0, -38, () => {
                    this.params.nav.openBattle({ settlementKey: expedition.pendingSettlementKey!, nodeLabel: '远征遭遇', kind: battleKindFromPending(this.params.session) });
                }, Palette.accent, 26), 'btn-primary');
            } else if (pendingEvent) {
                const event = config.events.find((e) => e.id === expedition.pendingEventId)!;
                label(panel, event.title, 24, Palette.gold, 0, 70);
                label(panel, clip(event.text, 40), FontSize.XS, Palette.text, 0, 36);
                // 事件选项全量展示：至少两行，超过两个自动换行，末项不被 slice 截断。
                event.options.forEach((option, index) => {
                    const cost = bagText(option.cost as Record<string, number>);
                    const reward = bagText(option.reward as Record<string, number>);
                    const col = index % 2;
                    const row = Math.floor(index / 2);
                    const x = -170 + col * 340;
                    const yy = -18 - row * 64;
                    this.skinNode(button(panel, `${option.label}${cost ? ` (${cost})` : ''}${reward ? `→${reward}` : ''}`,
                        320, 54, x, yy, () => {
                            const r = session.chooseEventOption(option.id);
                            this.params.audio.sfx(r.ok ? 'material' : 'click');
                            if (!r.ok) this.notice = r.message;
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

/**
 * 队伍小人：底座 + 头 + 身，一眼看出"我在这一格"。
 * 纯 Graphics 绘制，不依赖图片资源；相对格子中心摆放在上半部，不挡格子字符。
 */
function drawPartyToken(parent: Node, cx: number, cy: number): void {
    const n = make('party-token', parent, 44, 52, cx, cy + 8);
    const g = n.addComponent(Graphics);
    // 脚下椭圆底座
    g.fillColor = new Color(20, 22, 28, 190);
    g.ellipse(-15, -22, 30, 10);
    g.fill();
    // 身体：深红披风
    g.fillColor = new Color(214, 86, 74, 255);
    g.moveTo(0, 12);
    g.lineTo(-13, -18);
    g.lineTo(13, -18);
    g.close();
    g.fill();
    // 头：金色
    g.fillColor = new Color(238, 190, 88, 255);
    g.circle(0, 20, 9);
    g.fill();
}

/** 六态格子配色：未知/可翻开/可见/记忆/当前/受阻。 */
function cellColor(cell: GridCellView | undefined, state: GridCellView['state']): Color {
    if (!cell || state === 'unknown') return Palette.bg;
    if (state === 'current') return Palette.gold;
    if (cell.type === 'gate' && cell.gate && cell.gate.current < cell.gate.required) return Palette.accent;
    if (state === 'openable') return Palette.panelLight;
    if (state === 'memory') return Palette.dead;
    return Palette.panel;
}

/** 某个格子适合的图标名（缺失时 Skin 保留色块与字符）。 */
function gridIconOf(type: string, taken: boolean, cleared: boolean): string {
    if (taken && ['chest', 'mine', 'herb', 'forage', 'hidden'].indexOf(type) >= 0) return 'sgcity-grid-chest';
    if (cleared && ['battle', 'elite', 'boss'].indexOf(type) >= 0) return 'sgcity-grid-entry';
    const names: Record<string, string> = {
        battle: 'sgcity-grid-battle', elite: 'sgcity-grid-elite', boss: 'sgcity-grid-boss',
        event: 'sgcity-grid-event', chest: 'sgcity-grid-chest', mine: 'sgcity-grid-mine',
        herb: 'sgcity-grid-herb', forage: 'sgcity-grid-forage', hidden: 'sgcity-grid-chest',
        entry: 'sgcity-grid-entry', gate: 'sgcity-grid-entry', quest: 'sgcity-grid-event',
    };
    return names[type] ?? 'sgcity-fog';
}

/** 格子中心标记：图标加载失败也能读出这是什么格。 */
function cellGlyph(cell: GridCellView): string {
    const glyphs: Record<string, string> = {
        battle: '战', elite: '精', boss: '王', event: '?', chest: '宝', mine: '矿',
        herb: '药', forage: '食', quest: '任', entry: '入',
    };
    if (cell.label && cell.label.indexOf('已取') >= 0) return '✓';
    if (cell.label && cell.label.indexOf('已清') >= 0) return '✓';
    return glyphs[cell.type] ?? (cell.type === 'gate' ? '关' : '·');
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
