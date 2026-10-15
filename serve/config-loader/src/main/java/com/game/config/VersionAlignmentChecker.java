package com.game.config;

import java.util.List;
import java.util.Set;
import java.util.TreeSet;

/**
 * 构建期版本对齐校验（04 §2.2）。
 *
 * <p>要防的事故很具体：有人改了一张数值表、升了 {@code configVersion} 就出包，
 * 客户端资源包没跟着更，于是玩家拿着旧表进新战斗——两边都没 bug，只是表不一致，
 * 而且这种问题往往要等到玩家投诉、且只在特定关卡才复现。
 *
 * <p>四条规则：
 * <ol>
 *   <li>{@code configVersion} 变了，{@code sqlVersion} 与 {@code clientVersion} 至少要跟着变一个。</li>
 *   <li>配置表集合增删（{@code tables} 的 key 变了），必须 bump {@code clientVersion}——
 *       客户端要加载新表。</li>
 *   <li>版本号只能前进，不能回退（回退说明拿错了文件或分支合并搞反）。</li>
 *   <li>基线里的每一张表，现在必须还在；表被删掉时必须同时 bump 某个版本号。</li>
 * </ol>
 *
 * <p>基线（baseline）是一份提交进仓库的 {@code version-baseline.json}，记录上次
 * 发布时的三个版本号与表集合。项目不是 git 仓库，所以没法靠 diff 找基线，
 * 只能用这个文件；发布后由发布步骤更新它。
 */
public final class VersionAlignmentChecker {

    private VersionAlignmentChecker() {
    }

    /**
     * @param current 当前 version.json
     * @param baseline 上次发布的版本快照；为 null 表示首次建立基线（如项目第一次引入本机制）
     * @return 全部违规项，空列表代表对齐通过
     */
    public static List<String> check(ConfigVersion current, ConfigVersion baseline) {
        List<String> errors = new java.util.ArrayList<>();
        if (current == null) {
            errors.add("version.json: 读不到当前版本清单");
            return errors;
        }
        if (baseline == null) {
            // 首次建立基线：不判违规，但要求三个版本号齐备，避免"基线里就缺项"把问题拖到以后。
            if (isBlank(current.configVersion())) {
                errors.add("version.json: configVersion 不能为空");
            }
            if (current.clientVersion() == null || current.clientVersion().isBlank()) {
                errors.add("version.json: clientVersion 不能为空");
            }
            if (current.sqlVersion() < 0) {
                errors.add("version.json: sqlVersion 不能为负");
            }
            return errors;
        }

        boolean configChanged = !eq(current.configVersion(), baseline.configVersion());
        boolean sqlChanged = current.sqlVersion() != baseline.sqlVersion();
        boolean clientChanged = !eq(current.clientVersion(), baseline.clientVersion());

        if (configChanged && !sqlChanged && !clientChanged) {
            errors.add("版本对齐失败：configVersion 从 " + baseline.configVersion()
                    + " 升到 " + current.configVersion() + "，但 sqlVersion 与 clientVersion 都没变。"
                    + "改表要么动了数据库结构（升 sqlVersion），要么动了客户端资源（升 clientVersion），"
                    + "两者都没变说明这次改动会被玩家当成『表不一致』的玄学 bug");
        }

        Set<String> tableChanged = symmetricDifference(current.tableNames(), baseline.tableNames());
        if (!tableChanged.isEmpty() && !clientChanged) {
            errors.add("版本对齐失败：配置表集合变了（" + tableChanged
                    + "），但 clientVersion 没变。客户端要加载新表，必须升 clientVersion");
        }

        if (current.sqlVersion() < baseline.sqlVersion()) {
            errors.add("版本对齐失败：sqlVersion 从 " + baseline.sqlVersion()
                    + " 回退到 " + current.sqlVersion() + "，版本号只能前进");
        }
        if (lessThan(current.clientVersion(), baseline.clientVersion())) {
            errors.add("版本对齐失败：clientVersion 从 " + baseline.clientVersion()
                    + " 回退到 " + current.clientVersion() + "，版本号只能前进");
        }
        if (lessThan(current.configVersion(), baseline.configVersion())) {
            errors.add("版本对齐失败：configVersion 从 " + baseline.configVersion()
                    + " 回退到 " + current.configVersion() + "，版本号只能前进");
        }

        Set<String> removed = new TreeSet<>(baseline.tableNames());
        removed.removeAll(current.tableNames());
        if (!removed.isEmpty() && !sqlChanged && !clientChanged && !configChanged) {
            errors.add("版本对齐失败：配置表 " + removed + " 被删除了，但三个版本号全都没动");
        }
        return errors;
    }

    private static Set<String> symmetricDifference(Set<String> a, Set<String> b) {
        Set<String> out = new TreeSet<>();
        for (String s : a) {
            if (!b.contains(s)) {
                out.add("新增 " + s);
            }
        }
        for (String s : b) {
            if (!a.contains(s)) {
                out.add("删除 " + s);
            }
        }
        return out;
    }

    private static boolean eq(String a, String b) {
        return (a == null ? "" : a).equals(b == null ? "" : b);
    }

    private static boolean isBlank(String s) {
        return s == null || s.isBlank();
    }

    /** 版本号比较；无法解析时按"相等"处理，不在这里制造第二个报错来源。 */
    private static boolean lessThan(String a, String b) {
        if (isBlank(a) || isBlank(b)) {
            return false;
        }
        try {
            return ConfigValidator.compareVersions(a, b) < 0;
        } catch (RuntimeException e) {
            return false;
        }
    }
}
