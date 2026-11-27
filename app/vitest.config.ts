import { defineConfig } from 'vitest/config';

/**
 * 纯逻辑单测。测试只放 tests/（assets/ 下的 .ts 会被 Cocos 打进包里，测试文件不能混进去）。
 * 被测模块（BattleChecksum / EventBus / ApiEnvelope / ConfigService / HttpClient 的纯函数）都不 import cc。
 */
export default defineConfig({
    test: {
        include: ['tests/**/*.test.ts'],
        environment: 'node',
    },
});
