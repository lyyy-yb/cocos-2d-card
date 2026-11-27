package com.game;

import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

/**
 * 服务端入口。
 *
 * <p>启动即加载并全量校验 shared-config。配置不干净就在这里失败，
 * 而不是带着脏数据对外提供战斗服务——后者会产出无法复现、无法解释的战报，
 * 是这类游戏最难查的一类线上事故。
 *
 * <p>{@link EnableScheduling}：幂等记录的过期清理要定时跑。
 * 没有它，idem_record 只增不减——客户端每次请求都新生成一个 rid，
 * 跑一天几十万行，唯一键索引跟着涨。
 */
@SpringBootApplication
@EnableScheduling
public class GameServerApplication {

    public static void main(String[] args) {
        SpringApplication.run(GameServerApplication.class, args);
    }
}