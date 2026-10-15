package com.game.config;

/**
 * 章节（配置表 chapter.json 的一行）。一章 = 演义里的一个大事件（00 §3.4）。
 *
 * <p>MVP 先只有排序与名字；上阵人数解锁、章节宝箱、快速挂机按 04 §2.5 的预算
 * 都塞进这张表，届时加字段，不另开表。
 *
 * @param order 章节顺序，从 1 开始且不重复——推关顺序只认它，不认 id 大小
 */
public record ChapterDef(int id, int order, int nameTerm) {
}
