package com.game.config;

/** buff / debuff 定义（配置表 buff.json 的一行）。文案走 term.json，这里只留词条 id。 */
public record BuffDef(
        int id,
        int nameTerm,
        String type,
        String attr,
        long value,
        String target,
        int rounds,
        boolean stackable,
        boolean dispelable,
        int descTerm) {
}
