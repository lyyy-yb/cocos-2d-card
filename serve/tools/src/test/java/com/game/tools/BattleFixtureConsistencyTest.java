package com.game.tools;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;
import static org.junit.jupiter.api.Assertions.fail;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.json.JsonMapper;
import com.game.config.ConfigLoader;
import com.game.config.SharedConfig;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

/**
 * fixtures 与当前配置的一致性检查（1a-server-battle M0）。
 *
 * <p><b>为什么要有这个测试</b>：{@code doc/fixtures/battle-report-v1.json} 是
 * 进仓库的公共资产——客户端照着它接播放器，契约实验室拿它做 checksum 对拍。
 * 它一旦和当前配置脱节，客户端就会拿着旧口径的样例开发，
 * 而且<b>双方都不会发现</b>：服务端自测用的是当前配置，客户端自测用的是这份旧文件，
 * 两边各自都绿，合起来就是错的。
 *
 * <p>所以这里做一次「重新生成 → 与仓库里的文件逐字段比对」：
 * 数值表一改，这个测试立刻红，红了就必须重跑生成器并提交新的 fixtures。
 *
 * <p>比对的不是文件字节而是<b>解析后的结构</b>：JSON 的缩进与换行变化
 * 不该让测试变红，字段与数值变了才该红。
 */
class BattleFixtureConsistencyTest {

    private static final ObjectMapper MAPPER = JsonMapper.builder().build();

    /** 从当前工作目录往上找仓库根（找得到 doc/fixtures 那一层）。 */
    private static Path repoRoot() {
        Path dir = Path.of(System.getProperty("user.dir")).toAbsolutePath();
        for (int i = 0; i < 6; i++) {
            if (Files.isRegularFile(dir.resolve("doc/fixtures/battle-report-v1.json"))
                    && Files.isDirectory(dir.resolve("shared-config"))) {
                return dir;
            }
            dir = dir.getParent();
            if (dir == null) {
                break;
            }
        }
        fail("找不到仓库根（user.dir=" + System.getProperty("user.dir")
                + "）：应当同时存在 doc/fixtures/battle-report-v1.json 与 shared-config/");
        return null;
    }

    @Test
    @DisplayName("仓库里的 fixtures 与当前配置重新生成的结果完全一致")
    void fixturesMatchCurrentConfig() throws Exception {
        Path root = repoRoot();
        Path committed = root.resolve("doc/fixtures/battle-report-v1.json");
        if (!Files.isRegularFile(committed)) {
            fail("fixtures 不存在: " + committed
                    + "。请运行：mvn -q -pl tools exec:java "
                    + "-Dexec.mainClass=com.game.tools.BattleFixtureMain "
                    + "-Dexec.args=\"<仓库根> <shared-config>\"");
        }

        SharedConfig cfg = new ConfigLoader().load(root.resolve("shared-config"));

        List<java.util.Map<String, Object>> reports = new ArrayList<>();
        for (BattleFixtureMain.Scenario s : BattleFixtureMain.scenarios(cfg)) {
            reports.add(render(s, cfg));
        }

        JsonNode actual = MAPPER.valueToTree(reports);
        JsonNode expected = MAPPER.readTree(committed.toFile()).get("reports");

        assertEquals(expected.size(), actual.size(),
                "fixtures 场数变了：重新生成后是 " + actual.size() + " 场，仓库里是 "
                        + expected.size() + " 场。改场景表后必须重跑生成器并提交新 fixtures。");
        for (int i = 0; i < expected.size(); i++) {
            JsonNode e = expected.get(i);
            JsonNode a = actual.get(i);
            assertEquals(e.get("battleId").asText(), a.get("battleId").asText(),
                    "第 " + i + " 场 battleId 对不上（顺序也必须一致）");
            assertEquals(e.get("checksum").asText(), a.get("checksum").asText(),
                    "第 " + i + " 场（" + e.get("battleId").asText() + "）checksum 对不上："
                            + "仓库里是 " + e.get("checksum").asText()
                            + "，重新生成是 " + a.get("checksum").asText()
                            + "。数值表或引擎改了，必须重跑生成器并提交新 fixtures。");
            assertEquals(e.get("result").asText(), a.get("result").asText(),
                    "第 " + i + " 场（" + e.get("battleId").asText() + "）胜负对不上");
            assertEquals(e.get("events").size(), a.get("eventCount").asInt(),
                    "第 " + i + " 场（" + e.get("battleId").asText() + "）事件条数对不上");
        }
    }

    @Test
    @DisplayName("fixtures 至少 10 场，且覆盖胜负两种结果")
    void fixturesCoverWinAndLose() throws Exception {
        Path committed = repoRoot().resolve("doc/fixtures/battle-report-v1.json");
        JsonNode reports = MAPPER.readTree(committed.toFile()).get("reports");
        assertTrue(reports.size() >= 10,
                "契约要求至少 10 个真实战报 fixtures，现在只有 " + reports.size() + " 个");

        boolean win = false;
        boolean lose = false;
        for (JsonNode r : reports) {
            String result = r.get("result").asText();
            if ("WIN".equals(result)) {
                win = true;
            }
            if ("LOSE".equals(result)) {
                lose = true;
            }
            assertTrue(r.get("checksum").asText().length() > 0,
                    "fixture " + r.get("battleId").asText() + " 缺 checksum");
            assertTrue(r.get("events").size() > 0,
                    "fixture " + r.get("battleId").asText() + " 没有事件");
        }
        assertTrue(win && lose, "fixtures 必须同时覆盖 WIN 与 LOSE");
    }

    /** 与生成器同一套渲染逻辑（这里只取判定需要的字段）。 */
    private static java.util.Map<String, Object> render(BattleFixtureMain.Scenario s, SharedConfig cfg) {
        com.game.sim.BattleResult result = com.game.sim.BattleEngine.simulate(
                s.input, new com.game.config.BattleSpecAssembler(cfg).battleTuning());
        java.util.Map<String, Object> row = new java.util.LinkedHashMap<>();
        row.put("battleId", result.battleId);
        row.put("result", result.outcome.name());
        row.put("rounds", result.rounds);
        row.put("checksum", com.game.sim.Checksum.hex(result.checksum));
        row.put("eventCount", result.events.size());
        return row;
    }
}
