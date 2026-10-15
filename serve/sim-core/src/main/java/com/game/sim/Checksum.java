package com.game.sim;

import java.util.List;

/**
 * 战报校验和（FNV-1a 64）。
 *
 * <p>用途有三：
 * 1. 客户端播放完战报后重算一遍，与服务端返回值比对，一致才认为这场战斗可信；
 * 2. 服务端把结果落库时存 checksum，事后可复现「当时到底发生了什么」；
 * 3. 单元测试用它断言「同 seed 同结果」，比断言每个字段省事且更敏感。
 */
public final class Checksum {

    private static final long FNV_OFFSET = 0xCBF29CE484222325L;
    private static final long FNV_PRIME = 0x100000001B3L;

    private Checksum() {
    }

    public static long of(List<BattleEvent> events) {
        long h = FNV_OFFSET;
        for (BattleEvent e : events) {
            String s = e.canonical();
            for (int i = 0; i < s.length(); i++) {
                h ^= (s.charAt(i) & 0xFF);
                h *= FNV_PRIME;
            }
            // 分隔符，防止不同事件切分方式产生相同拼接。
            h ^= 0x0A;
            h *= FNV_PRIME;
        }
        return h;
    }

    public static String hex(long v) {
        return Long.toHexString(v);
    }
}