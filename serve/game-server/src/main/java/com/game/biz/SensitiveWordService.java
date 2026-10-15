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
 * <p>用 <b>DFA</b>（双数组 Trie）而不是简单 {@code contains}：词库上千条时
 * 每个词扫一遍是 O(词数 × 名字长度)，起名这种高频接口会明显拖慢；
 * DFA 是一次遍历，且共享前缀（"中国"、"中共"）不会重复比较。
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
     */
    public boolean contains(String text) {
        if (text == null || text.isEmpty()) {
            return false;
        }
        String compact = text.replaceAll("\\s+", "");
        Node cur = root;
        for (int i = 0; i < compact.length(); i++) {
            Node next = cur.next.get(compact.charAt(i));
            if (next == null) {
                cur = root;
                continue;
            }
            cur = next;
            if (cur.end) {
                return true;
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
