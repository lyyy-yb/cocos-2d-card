import { equipProblem, gearHint, weaponDisplay } from '../domain/weaponRules';
import { equipConflict } from '../domain/battle-adapter';
import { SgPage, PAGE_TOP } from './page';
import { label, labelLeft, outline, Radius, roundRect } from '../../ui/Ui';
import { Ink, inkButton, inkCenterText, inkPanel, inkStatStrip } from './inkstyle';
import { cardLines } from './layout';
import { effectDurationText, statName, slotName, equipmentIconName, equipmentQualityColor, equipmentQualityName } from './components';
import type { EquipmentDetailPageParams } from '../contract/routes';
import type { EquipmentSlot } from '../domain/config';
import { uiManager } from '../../ui/framework/UIManager';

/** 装备详情页（P3-2）：词条范围、套装 2/4、+20 进度、来源与占用一次看全。 */
export class EquipmentDetailView extends SgPage {
    private itemUid = '';
    private previewHeroUid = '';

    init(params: unknown): void {
        this.itemUid = (params as EquipmentDetailPageParams).itemUid ?? '';
        this.previewHeroUid = (params as EquipmentDetailPageParams).previewHeroUid ?? '';
        super.init(params);
    }

    protected renderContent(): void {
        const content = this.beginInkRender('装备详情', 'bg-workshop-interior');
        const { session, config, nav } = this.params;
        const view = session.getEquipmentDetail(this.itemUid);
        if (!view) {
            label(content, '未找到该装备', 28, Ink.dim, 0, PAGE_TOP);
            return;
        }
        let y = PAGE_TOP + 72;
        const card = (height: number) => {
            const panel = inkPanel(content, 690, height, 0, y - height / 2);
            y -= height + 16;
            return panel;
        };
        const stats = ['hp', 'atk', 'def', 'spd'] as const;
        const names = stats.map(k => statName(k));
        const head = card(276);
        const color = equipmentQualityColor(view.quality);
        const icon = roundRect(head, 110, 110, Radius.avatar, Ink.deep, -264, 58, 'equip-showcase');
        const state = session.state;
        const row = config.equipment.find(entry => entry.id === state.items[this.itemUid]?.blueprintId);
        const owner = view.wearerUid && config.heroes.find(h => h.id === state.heroes[view.wearerUid!]?.heroId);
        const name = owner && row ? weaponDisplay(owner, row, view.enhanceLevel) : view.name;
        this.skinNode(icon, equipmentIconName(view.slot, name));
        labelLeft(head, name, 370, 32, color, -184, 94);
        label(head, equipmentQualityName(view.quality) + (view.locked ? ' · 锁' : ''), 22, Ink.gold, 260, 94);
        labelLeft(head, slotName(view.slot) + '   ·   ' + (view.wearer ?? '未穿戴') + '   ·   ' + view.source, 502, 22, Ink.paper, -184, 55);
        const enhancement = view.quality === 0 ? '奇物不参与部位强化'
            : `部位强化 +${view.enhanceLevel} / ${view.maxEnhanceLevel}    基础属性 +${view.enhanceBonusPercent}%`;
        labelLeft(head, enhancement, 502, 21, Ink.dim, -184, 19);
        inkStatStrip(head, names, stats.map(k => String(view.baseStats[k])), -51, 640);
        labelLeft(head, row?.armorKind ? (gearHint(row, state.items[this.itemUid]) === '铁甲'
            ? '铁甲 · 刀将、枪将、戟将、护卫、力士、统帅' : '布衣 · 弓箭手、谋士、方士、术师、医师')
            : row?.weaponKind ? (name === view.name ? '适用范围' : '原型 · ' + view.name) + ' · ' + gearHint(row, state.items[this.itemUid]) : view.quality === 0 ? '唯一奇物' : '以上为基础值，部位强化保留在武将身上。', 636, 20, Ink.dim, -318, -112);
        if (view.quality === 0) {
            const lines = cardLines(effectDurationText(view.fixedEffect));
            const effect = card(32 * lines.length + 36);
            lines.forEach((line, i) => labelLeft(effect, line, 636, 22, Ink.gold, -318, 16 * (lines.length - 1) - i * 32));
        }

        if (view.slot === 'weapon' && view.wearerUid) {
            const jade = config.maps.find(m => m.id === state.heroes[view.wearerUid!].weaponJadeMapId)?.weaponJade;
            if (jade) labelLeft(card(68), '部位兵玉 · ' + jade.name + '    ' + statName(jade.stat) + ' +' + jade.value + '    换装保留', 630, 22, Ink.jade, -316, 0);
        }
        if (view.setId) {
            const effects = view.setEffects.map((effect, i) => ({
                active: view.setPieces >= (i + 1) * 2,
                lines: cardLines(effect, 532),
            }));
            const h = 68 + effects.reduce((n, effect) => n + 32 * effect.lines.length + 10, 0);
            const set = card(h);
            let sy = h / 2 - 32;
            labelLeft(set, view.setName + '套装', 470, 26, Ink.gold, -318, sy);
            label(set, view.setPieces + ' / 4 件', 24, Ink.paper, 245, sy);
            sy -= 42;
            for (const effect of effects) {
                labelLeft(set, effect.active ? '已激活' : '未激活', 90, 21, effect.active ? Ink.jade : Ink.dim, -318, sy);
                for (const line of effect.lines) {
                    labelLeft(set, line, 532, 22, effect.active ? Ink.paper : Ink.dim, -214, sy);
                    sy -= 32;
                }
                sy -= 10;
            }
        }
        if (view.affixes.length) {
            const h = 94 + 40 * Math.ceil(view.affixes.length / 2);
            const box = card(h);
            labelLeft(box, '随机词条', 156, 25, Ink.gold, -318, h / 2 - 30);
            labelLeft(box, '实际值  /  可取范围', 360, 21, Ink.dim, -160, h / 2 - 30);
            view.affixes.forEach((a, i) => {
                const range = a.range.replace(a.stat, '').trim();
                labelLeft(box, `${statName(a.stat)}  +${a.value}   /   ${range}`, 308, 23, Ink.paper,
                    i % 2 ? 12 : -318, h / 2 - 72 - 40 * Math.floor(i / 2));
            });
            labelLeft(box, view.affixRangeNote, 636, 21, Ink.dim, -318, -h / 2 + 28);
        }

        const heroUid = view.wearerUid;
        const wearer = heroUid && state.heroes[heroUid];
        const wearerName = view.wearer;
        const candidates = Object.values(state.heroes)
            .filter(hero => hero.uid !== heroUid && row && !equipProblem(config, hero.heroId, row, state.items[this.itemUid]));
        const chosen = candidates.find(hero => hero.uid === this.previewHeroUid)
            ?? candidates.find(hero => state.formation.includes(hero.uid)) ?? candidates[0];
        const preview = chosen && row && session.previewEquipDelta(this.itemUid, chosen.uid);
        if (preview && !preview.problem) {
            const people = preview.displaced ? [preview.target, preview.displaced] : [preview.target];
            const notes: Array<{text: string; color: typeof Ink.dim}> = [];
            const note = (msg: string, color = Ink.dim) => cardLines(msg).forEach(text => notes.push({ text, color }));
            if (preview.replacedItemName) note('替换   ' + preview.replacedItemName);
            if (preview.skillChange) note(`奇物技能   ${preview.skillChange.from ?? '无'} → ${preview.skillChange.to}`, Ink.gold);
            if (preview.displaced?.lostSkillName) note(preview.displaced.name + '失去技能 · ' + preview.displaced.lostSkillName, Ink.loss);
            for (const person of people) {
                for (const line of person.setChanges ?? []) note(person.name + ' · ' + line, Ink.gold);
            }
            if (wearer && heroUid) {
                const affected = state.squads.filter(s => s.slots.includes(heroUid)).map(s => s.name);
                if (affected.length) note((preview.displaced?.name ?? '原佩戴者') + '卸下 · ' + affected.join('、'), Ink.loss);
            }
            if (preview.target.squadUsage.length) note(preview.target.name + '编队 · ' + preview.target.squadUsage.join('、'));
            const h = 198 + people.length * 40 + notes.length * 32;
            const box = card(h);
            const top = h / 2;
            labelLeft(box, '试穿对比', 220, 26, Ink.gold, -318, top - 32);
            labelLeft(box, '确认后生效', 150, 21, Ink.dim, 192, top - 32);
            names.forEach((name, i) => label(box, name, 21, Ink.dim, -76 + 112 * i, top - 76));
            people.forEach((person, index) => {
                const cy = top - 116 - index * 40;
                labelLeft(box, person.name + (index ? ' 卸下' : ' 穿上'), 180, 22, Ink.paper, -318, cy);
                stats.forEach((key, i) => {
                    const v = person.delta[key];
                    inkCenterText(box, v > 0 ? '+' + v : String(v), 106, 23,
                        v > 0 ? Ink.jade : v < 0 ? Ink.loss : Ink.dim, -76 + 112 * i, cy);
                });
            });
            notes.forEach(({ text, color }, i) => labelLeft(box, text, 636, 22, color, -318, top - 116 - people.length * 40 - i * 32));
            const multi = candidates.length > 1;
            if (multi) inkButton(box, '换人试穿', 306, 58, -166, -top + 48, () => {
                this.previewHeroUid = candidates[(candidates.indexOf(chosen) + 1) % candidates.length].uid;
                this.render();
            });
            inkButton(box, wearer ? '确认换人' : '确认穿戴', 306, 58, multi ? 166 : 0, -top + 48, () => {
                const problem = equipConflict(state, session.state, chosen.uid, this.itemUid);
                if (problem) { uiManager.toast(problem); this.render(); return; }
                const result = wearer ? session.reassignItem(this.itemUid, chosen.uid) : session.equipItem(chosen.uid, this.itemUid);
                uiManager.toast(result.ok ? '已给' + preview.target.name + '穿戴' : result.message);
                this.previewHeroUid = '';
                this.render();
            }, 'primary', 24);
        }
        const info = [preview?.problem, view.squadUsage.length ? '方案需要 · ' + view.squadUsage.join('、') : '',
            view.protection ? '分解保护 · ' + view.protection : ''];
        for (const line of cardLines(info.filter(Boolean).join('\n'))) {
            labelLeft(content, line, 636, 22, Ink.dim, -318, y - 16);
            y -= 34;
        }
        const ops: Array<[string, () => void]> = [];
        if (wearer) {
            ops.push(['卸下', () => {
                const r = this.params.session.unequipItem(heroUid!, view.slot as EquipmentSlot);
                uiManager.toast(r.ok ? `已从 ${wearerName} 卸下` : `卸下失败：${r.message}`);
                this.render();
            }]);
        }
        ops.push([view.locked ? '取消锁定' : '锁定', () => {
            const r = this.params.session.setItemLocked(view.itemUid, !view.locked);
            uiManager.toast(r.ok ? (view.locked ? '已取消锁定' : '已锁定，不会被批量分解') : `锁定失败：${r.message}`);
            this.render();
        }]);
        // P1 城门目标追踪：追踪对象是蓝图 id，未获得也可从工坊详情追踪。
        const blueprintId = this.params.session.state.items[this.itemUid]?.blueprintId;
        const tracked = this.params.session.state.trackedGoal?.blueprintId === blueprintId;
        if (blueprintId) {
            ops.push([tracked ? '取消追踪' : '追踪目标', () => {
                const r = tracked ? this.params.session.clearTrackedGoal() : this.params.session.trackGoal(blueprintId);
                uiManager.toast(r.ok ? (tracked ? '已取消城门追踪目标' : '已挂到城门，回城可看还差什么') : `追踪失败：${r.message}`);
                this.render();
            }]);
        }
        ops.push(['返回', () => nav.back()]);
        const gap = 688 / ops.length;
        ops.forEach(([text, action], i) => {
            inkButton(content, text, gap - 14, 60, (i - (ops.length - 1) / 2) * gap, y - 46, action);
        });
    }
}
