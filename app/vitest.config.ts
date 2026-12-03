import { defineConfig } from 'vitest/config';

/**
 * 纯逻辑单测。测试只放 tests/（assets/ 下的 .ts 会被 Cocos 打进包里，测试文件不能混进去）。
 * 被测模块（BattleChecksum / EventBus / ApiEnvelope / ConfigService / HttpClient 的纯函数）都不 import cc。
 */
export default defineConfig({
    test: {
        include: ['tests/**/*.test.ts'],
        environment: 'node',
        // 无头机器人会真实打完三张图；52 个测试文件并发启动时默认 5s 偶发超时。
        // 单文件复跑稳定通过，这里只放宽上限，不跳过任何断言。
        testTimeout: 15000,
    },
});
