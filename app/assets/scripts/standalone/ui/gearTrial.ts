import { equipProblem } from '../domain/weaponRules';
import { BlockInputEvents, Node } from 'cc';
import type { BattleInit, BattleRun, TimedCommand } from '../contract/battle';
import type { GameSession, GameState } from '../domain';
import { equipConflict, trialLoadout } from '../domain/battle-adapter';
import { battleReview, rehearse } from '../domain/battle';
import { button, clear, label, labelLeft, Palette, Radius, rect, roundRect } from '../../ui/Ui';
import { ThemeColors } from '../../ui/framework/Theme';
import { uiManager } from '../../ui/framework/UIManager';
import { pageSize } from './kit';

/** 没有结算接口。唯一出站动作是打开装备详情，由玩家再次确认。 */
export function showGearTrial(root: Node, game: GameSession, before: Readonly<GameState>,
    init: BattleInit, orders: readonly TimedCommand[], confirm: (itemUid: string, uid: string) => void): void {
    const { w, h } = pageSize(root);
    const mask = rect(root, w, h, ThemeColors.modalMask, 0, 0, 'trial-mask');
    mask.addComponent(BlockInputEvents);
    const panel = roundRect(mask, 692, 940, Radius.sheet, Palette.panel, 0, 0, 'gear-trial');
    const rows = new Map(game.config.equipment.map(row => [row.id, row]));
    const owners = new Map<string, string>();
    for (const hero of Object.values(before.heroes)) {
        for (const item of Object.values(hero.equipment)) if (item) owners.set(item, hero.uid);
    }
    const items = Object.values(before.items).filter(item => {
        const row = rows.get(item.blueprintId);
        return row && !row.unique && !row.ownerHeroId && !row.fixedSkillId;
    });
    const original = rehearse(init, orders);
    let index = 0, page = 0, selected = '';
    const summary = (run: BattleRun, name: string, x: number) => {
        const report = battleReview(init, run);
        const card = roundRect(panel, 316, 155, Radius.card, Palette.panelLight, x, -208);
        const result = run.summary.outcome === 'win' ? '胜' : run.summary.outcome === 'timeout' ? '超时' : '败';
        label(card, name + ' · ' + result + ' · 余血 ' + run.summary.allyHpPermille / 10 + '%', 22, Palette.text, 0, 51);
        label(card, '最先倒地  ' + (report.first || '无人'), 20, Palette.dim, 0, 16);
        label(card, `获盾 ${report.shields} 次 · 吸收 ${report.absorbed}`, 19, Palette.dim, 0, -17);
        const skipped = report.rejected + orders.filter(cmd => cmd.tick >= run.summary.ticks).length;
        label(card, `倒地 ${report.downs} 次 · 未执行指令 ${skipped} 条`, 18, skipped ? Palette.hpEnemy : Palette.dim, 0, -51);
    };
    const draw = () => {
        clear(panel);
        const unit = init.allies[index];
        const available = items.filter(item => owners.get(item.uid) !== unit.uid &&
            !equipProblem(game.config, before.heroes[unit.uid].heroId, rows.get(item.blueprintId)!, item));
        const pages = Math.max(1, Math.ceil(available.length / 4));
        label(panel, '试换一件装备', 32, Palette.text, 0, 422);
        label(panel, '沿用本战敌情与指令 · 不消耗粮药，不改变伤势', 20, Palette.dim, 0, 378);
        const step = (n: number) => {
            index = (index + n + init.allies.length) % init.allies.length;
            selected = ''; page = 0; draw();
        };
        button(panel, '上一位', 152, 52, -240, 320, () => step(-1), Palette.panelLight, 21);
        label(panel, unit.name + '  ·  ' + (index + 1) + '/' + init.allies.length, 25, Palette.jade, 0, 320);
        button(panel, '下一位', 152, 52, 240, 320, () => step(1), Palette.panelLight, 21);
        if (!available.length) label(panel, '暂无可试的普通装，可换人或改战术', 22, Palette.dim, 0, 212);
        available.slice(page * 4, page * 4 + 4).forEach((item, i) => {
            const owner = owners.get(item.uid);
            const name = owner ? game.getHeroDetail(owner)?.name : '仓库';
            button(panel, rows.get(item.blueprintId)!.name + ' · ' + name, 314, 58,
                i % 2 ? 165 : -165, 249 - Math.floor(i / 2) * 69,
                () => { selected = item.uid; draw(); }, selected === item.uid ? ThemeColors.tabActiveBg : Palette.panelLight, 20);
        });
        if (pages > 1) {
            const turn = (n: number) => { page = (page + n + pages) % pages; selected = ''; draw(); };
            button(panel, '上一页', 140, 48, -170, 113, () => turn(-1), Palette.panelLight, 20);
            button(panel, '下一页', 140, 48, 170, 113, () => turn(1), Palette.panelLight, 20);
            label(panel, (page + 1) + '/' + pages, 19, Palette.dim, 0, 113);
        }
        const conflict = selected && equipConflict(before, game.state, unit.uid, selected);
        const trial = selected && !conflict && trialLoadout(before, game.config, unit.uid, selected);
        const delta = trial && game.previewEquipDelta(selected, unit.uid);
        if (trial && delta && !delta.problem) {
            const people = delta.displaced ? [delta.target, delta.displaced] : [delta.target];
            people.forEach((person, i) => {
                const d = person.delta;
                const num = (v: number) => v > 0 ? '+' + v : String(v);
                const line = person.name + (i ? ' 卸下' : ' 穿上') + `   生命${num(d.hp)}   攻${num(d.atk)}   防${num(d.def)}   速${num(d.spd)}`;
                labelLeft(panel, line, 628, 21, Palette.text, -314, 50 - i * 81);
                const sets = (person.setChanges ?? []).map(x => x.split(' · ')[0]).join('、');
                const change = !i && delta.replacedItemName ? '换下' + delta.replacedItemName : '';
                labelLeft(panel, [change, sets].filter(Boolean).join(' · ') || '套装件数不变', 628, 19, Palette.dim, -314, 15 - i * 81);
            });
            summary(rehearse(trial, orders), '试穿', 164);
            label(panel, '套装件数为穿戴结果，获盾与吸收只计本场实际发生', 19, Palette.dim, 0, -324);
            button(panel, '去装备页确认', 226, 58, 207, -401, () => {
                const reason = equipConflict(before, game.state, unit.uid, selected);
                if (reason) return uiManager.toast(reason);
                mask.destroy();
                confirm(selected, unit.uid);
            }, Palette.accent, 22);
        } else {
            label(panel, conflict || '选择一件普通装备，比较换装前后战果', 21, Palette.dim, 0, -35);
            label(panel, '尚未试穿', 23, Palette.dim, 164, -208);
        }
        summary(original, '原装', -164);
        button(panel, '返回战报', 176, 58, -231, -401, () => mask.destroy(), Palette.panelLight, 21);
        button(panel, '恢复原装', 176, 58, -36, -401, () => { selected = ''; draw(); }, Palette.panelLight, 21);
    };
    draw();
}
