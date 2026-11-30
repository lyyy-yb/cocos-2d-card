package com.game.biz;

import org.junit.jupiter.api.DisplayName;
import org.junit.jupiter.api.Test;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.List;
import java.util.Random;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertTrue;

/**
 * 敏感词匹配器的性质测试（不起 Spring、不连库——只测匹配逻辑本身）。
 *
 * <p>背景（波 5b 集成）：旧实现失配时把当前字符跳过去，「别的词的首字 + 敏感词」整段漏判
 * （真词库实测漏判 95.8%、口语前缀漏判 32.4%），而「词单独出现 / 词内插空格」两条老用例
 * 恰好绕开缺陷——所以这里钉两条性质，不再只写个别样本：
 *
 * <p>① {@code contains} 必须等价于「去空白后的朴素子串匹配」：随机拼接串对拍
 * （词库词 + 半截词 + 填充符），种子固定、失败可复现。朴素实现对拍很慢但只在测试里跑。
 *
 * <p>② 已知漏判形态的回归用例（它词首字前缀 / 口语前缀 / 单词 / 词内插空格），
 * 词全部从词库现取——换词库后本测试不需要改（规矩：测试不写死「真实词」）。
 */
class SensitiveWordMatcherTest {

    /** surefire 工作目录是 serve/game-server，向上回退到仓库根找词库（与 SettleServiceIntegrationTest 同一套候选）。 */
    private static Path dictFile() throws Exception {
        for (Path candidate : new Path[]{
                Path.of("..", "..", "shared-config", "dict", "sensitive-words.txt"),
                Path.of("..", "shared-config", "dict", "sensitive-words.txt"),
                Path.of("shared-config", "dict", "sensitive-words.txt")}) {
            if (Files.exists(candidate)) {
                return candidate;
            }
        }
        throw new IllegalStateException("找不到敏感词库 shared-config/dict/sensitive-words.txt");
    }

    /** 参照答案：去掉全部空白后，词库是否有词是子串。慢但直观，只在测试里跑。 */
    private static boolean naiveContains(List<String> words, String text) {
        StringBuilder compact = new StringBuilder();
        for (int i = 0; i < text.length(); i++) {
            char c = text.charAt(i);
            if (!Character.isWhitespace(c)) {
                compact.append(c);
            }
        }
        String s = compact.toString();
        for (String w : words) {
            if (s.contains(w)) {
                return true;
            }
        }
        return false;
    }

    @Test
    @DisplayName("性质：contains == 朴素子串匹配（随机拼接串对拍，种子固定）")
    void equivalenceWithNaiveSubstring() throws Exception {
        List<String> words = words();
        SensitiveWordService svc = service();

        // 半截词制造「部分匹配后失配」——正是旧实现漏判的形态
        List<String> halves = new ArrayList<>();
        for (String w : words) {
            if (w.length() >= 2) {
                halves.add(w.substring(0, 1));
                halves.add(w.substring(0, w.length() / 2));
            }
        }
        String[] fillers = {"", "，", "！", "哈", "的", "了", "我", "去", "a", "1", "-", "。"};
        Random rnd = new Random(20261130L); // 种子固定：失败可复现
        int refHits = 0;
        for (int iter = 0; iter < 20_000; iter++) {
            StringBuilder sb = new StringBuilder();
            int parts = 1 + rnd.nextInt(5);
            for (int p = 0; p < parts; p++) {
                if (rnd.nextInt(3) > 0) {
                    sb.append(words.get(rnd.nextInt(words.size())));
                } else {
                    sb.append(halves.get(rnd.nextInt(halves.size())));
                }
                sb.append(fillers[rnd.nextInt(fillers.length)]);
            }
            String s = sb.toString();
            boolean expected = naiveContains(words, s);
            if (expected) {
                refHits++;
            }
            assertEquals(expected, svc.contains(s),
                    "第 " + iter + " 条随机串对拍不等价（种子 20261130L 可复现）：\"" + s + "\"");
        }
        assertTrue(refHits > 1_000, "对拍语料里参照命中太少（" + refHits + "），说明语料生成坏了，对拍在空转");
    }

    @Test
    @DisplayName("回归：它词首字前缀 + 敏感词必须命中（旧实现整段漏判的形态）")
    void precededByAnotherWordsFirstChar() throws Exception {
        List<String> words = words();
        SensitiveWordService svc = service();
        int checked = 0;
        for (String w2 : words) {
            // 找一个首字不同的词，拿它的首字当前缀——正是「失配跳字」吃掉的形态
            String prefix = null;
            for (String w1 : words) {
                if (w1.charAt(0) != w2.charAt(0)) {
                    prefix = w1.substring(0, 1);
                    break;
                }
            }
            if (prefix == null) {
                continue; // 词库全是同首字时无从构造（不可能，防一手）
            }
            String s = prefix + w2;
            assertTrue(svc.contains(s), "前缀 + 敏感词必须命中：\"" + s + "\"");
            checked++;
        }
        assertTrue(checked >= words.size() / 2, "回归用例覆盖不足（" + checked + "/" + words.size() + "）");
    }

    @Test
    @DisplayName("回归：口语前缀 + 敏感词必须命中（自然文本里的误放形态）")
    void precededByColloquialPrefix() throws Exception {
        List<String> words = words();
        SensitiveWordService svc = service();
        String[] prefixes = {"我去", "不要", "可以", "晚上", "一起", "有没有人", "谁想", "带我一个", "教你"};
        int checked = 0;
        for (String p : prefixes) {
            for (String w : words) {
                String s = p + w;
                assertTrue(naiveContains(words, s) && svc.contains(s),
                        "口语前缀 + 敏感词必须命中：\"" + s + "\"");
                checked++;
            }
        }
        assertTrue(checked > 0);
    }

    @Test
    @DisplayName("回归：每个词单独出现必须命中；词内插空格也必须命中")
    void aloneAndSpaced() throws Exception {
        List<String> words = words();
        SensitiveWordService svc = service();
        for (String w : words) {
            assertTrue(svc.contains(w), "词单独出现必须命中（码点 " + codePoints(w) + "）");
            if (w.codePointCount(0, w.length()) >= 2) {
                int[] cps = w.codePoints().toArray();
                String spaced = new String(cps, 0, 1) + " " + new String(cps, 1, cps.length - 1);
                assertTrue(svc.contains(spaced), "插空格绕过必须被拦（码点 " + codePoints(w) + "）");
            }
        }
        assertEquals(words.size(), svc.wordCount(), "服务端加载的词数应与词库条数一致");
    }

    private List<String> words() throws Exception {
        List<String> words = new ArrayList<>();
        for (String raw : Files.readAllLines(dictFile(), StandardCharsets.UTF_8)) {
            String w = raw.trim();
            if (!w.isEmpty() && !w.startsWith("#")) {
                words.add(w);
            }
        }
        if (words.isEmpty()) {
            throw new IllegalStateException("词库无真词——空词库等于没有屏蔽功能");
        }
        return words;
    }

    private SensitiveWordService service() throws Exception {
        Path dict = dictFile();
        return new SensitiveWordService(fileName -> dict.getParent().resolve(fileName));
    }

    /** 失败信息只给码点不回显词：回显等于教人怎么绕过（与 requireCleanName 同一口径）。 */
    private static String codePoints(String w) {
        StringBuilder sb = new StringBuilder();
        w.codePoints().forEach(c -> sb.append(String.format("U+%04X ", c)));
        return sb.toString().trim();
    }
}
