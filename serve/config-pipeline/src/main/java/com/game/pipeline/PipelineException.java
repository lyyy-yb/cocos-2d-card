package com.game.pipeline;

/**
 * 导表管线的失败。
 *
 * <p>所有可预期的失败（表缺列、类型不对、文案为空、校验不过）都走这个异常，
 * CLI 捕获后打印成可读的错误列表并以非 0 退出。
 *
 * <p>错误信息里必须带得上「哪张表、第几行、哪一列」——
 * 策划改完表还要自己去找是哪一格错了，那这个工具就是负担而不是帮手。
 */
public class PipelineException extends RuntimeException {

    public PipelineException(String message) {
        super(message);
    }
}
