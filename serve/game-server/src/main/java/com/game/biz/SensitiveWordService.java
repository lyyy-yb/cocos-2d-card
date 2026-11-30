package com.game.biz;

import com.game.common.BizException;
import com.game.common.ErrorCode;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.Deque;
import java.util.List;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.context.annotation.Profile;
import org.springframework.stereotype.Service;

/**
 * 敏感词过滤（起名、公会名、公会频道复用同一份）。
 *
 * <p>用 <b>Trie 多起点扫描</b>而不是简单 {@code contains}：词库上千条时
 * 每个词扫一遍是 O(词数 × 名字长度)，起名这种高频接口会明显拖慢；
 * Trie 共享前缀（"中国"、"中共"）不会重复比较。每个起点独立从根走一遍，
 * 失配只结束当前起点、绝不吃掉字符——聊天 60 字上限下 O(起点数 × 词长) 足够快，
 * 正确性优先于更聪明的自动机（AC 自动机的收益在这个文本长度上量不出来）。
 *
 * <p>失配处理是出过事故的地方（波 5b 集成）：旧写法失配时 {@code cur = root} 后
 * {@code continue}，把当前字符直接跳过了——只要敏感词前面挨着一个「恰好是别的词开头」
 * 的字，整段就漏判（真词库实测「它词首字 + 敏感词」漏判 95.8%、口语前缀漏判 32.4%）。
 * 「等价于朴素子串匹配」这条性质由测试类 SensitiveWordMatcherTest 钉死。
 *
 * <p>词库是 {@code shared-config/dict/*.txt}，**不计入配置表预算**
 * （04 §2.5：词库文件走版本号，但不是数值表）。一行一个词，
 * {@code #} 开头是注释，空行忽略。
 *
 * <p>不加载空词库时直接启动失败：敏感词服务"没加载成功"却照常放行，
 * 等于整个系统没有屏蔽功能，而这种缺失往往要到玩家投诉才发现。
 */
@Profile("!local")
@Service
public class SensitiveWordService {

    private static final Logger log = LoggerFactory.getLogger(SensitiveWordService.class);

    private final Node root = new Node();
    private final int wordCount;

    public SensitiveWordService(WordDictLocation location) {
        Path dictFile = location.resolve("sensitive-words.txt");
        this.wordCount = load(dictFile);
        log.info("敏感词库加载完成 file={} words={}", dictFile, wordCount);
    }

    /** 词库文件定位。用独立接口而不是写死路径，方便测试与部署时覆盖。 */
    public interface WordDictLocation {
        Path resolve(String fileName);
    }

    private int load(Path file) {
        if (!Files.exists(file)) {
            throw new IllegalStateException("敏感词库不存在: " + file
                    + "。没有词库等于没有屏蔽功能，宁可启动失败也不能静默放行");
        }
        List<String> words;
        try {
            words = Files.readAllLines(file, StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException("敏感词库读取失败: " + file, e);
        }

        int n = 0;
        for (String raw : words) {
            String w = raw.trim();
            if (w.isEmpty() || w.startsWith("#")) {
                continue;
            }
            insert(w);
            n++;
        }
        if (n == 0) {
            throw new IllegalStateException("敏感词库为空: " + file);
        }
        return n;
    }

    private void insert(String word) {
        Node cur = root;
        for (int i = 0; i < word.length(); i++) {
            char c = word.charAt(i);
            Node next = cur.next.get(c);
            if (next == null) {
                next = new Node();
                cur.next.put(c, next);
            }
            cur = next;
        }
        cur.end = true;
    }

    /**
     * 是否命中敏感词。
     *
     * <p>匹配时跳过字符之间的空白：玩家在名字里插空格（"违 禁 词"）是最常见的绕过手法。
     *
     * <p>每个起点独立从根走一遍，失配只结束当前起点——<b>绝不能把字符跳过去</b>：
     * 旧写法失配时 {@code cur = root; continue}，当前字符没被重新匹配，
     * 「敏感词前面挨着别的词的首字」就整段漏判（见类注释的事故记录）。
     */
    public boolean contains(String text) {
        if (text == null || text.isEmpty()) {
            return false;
        }
        String compact = text.replaceAll("\\s+", "");
        final int n = compact.length();
        for (int start = 0; start < n; start++) {
            Node cur = root;
            for (int i = start; i < n; i++) {
                Node next = cur.next.get(compact.charAt(i));
                if (next == null) {
                    break; // 这个起点到头了，换下一个起点——字符一个都没丢
                }
                if (next.end) {
                    return true;
                }
                cur = next;
            }
        }
        return false;
    }

    /** 校验玩家输入的名字，不合规直接抛 40001（错误信息要说清怎么改）。 */
    public void requireCleanName(String name) {
        if (name == null || name.isBlank()) {
            throw new BizException(ErrorCode.PARAM_INVALID, "名字不能为空");
        }
        if (contains(name)) {
            // 不回显命中了哪个词：回显等于教玩家怎么绕过
            throw new BizException(ErrorCode.PARAM_INVALID, "名字包含不合适的内容，请换一个");
        }
    }

    public int wordCount() {
        return wordCount;
    }

    /** 用普通 Map 代替定长数组：词库字符集含中文，定长 65536 太浪费。 */
    private static final class Node {
        final java.util.Map<Character, Node> next = new java.util.HashMap<>();
        boolean end;
    }
}
