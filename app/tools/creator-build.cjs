#!/usr/bin/env node
/**
 * Cocos Creator 命令行构建入口（单机线）。
 *
 * 用法：
 *   node tools/creator-build.cjs web-mobile            # 浏览器包：自检与截图用
 *   node tools/creator-build.cjs wechatgame            # 微信小游戏包：提审与体积实测用
 * 可选环境变量：
 *   COCOS_CREATOR    Creator 安装目录（与 check-ts*.cjs 同一个口径），默认 C:/ProgramData/cocos/editors/Creator/3.8.8
 *   SG_BUILD_DEBUG   =1 出 debug 包（默认 release）
 *   SG_WX_APPID      微信小游戏 AppID（wechatgame 用；不填则用占位 ID，只能进开发者工具看体积，不能真机预览）
 *   SG_BUILD_EXTRA   追加的构建参数，分号分隔，原样拼在 --build 串末尾（例：'packages={"web-mobile":{}}'）
 *
 * Android 包仍走 tools/build-android.cjs（它需要 SDK/NDK 环境变量）。
 */
'use strict';

const { spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const creatorDir = process.env.COCOS_CREATOR || 'C:/ProgramData/cocos/editors/Creator/3.8.8';
const creatorExe = path.join(creatorDir, 'CocosCreator.exe');
if (!fs.existsSync(creatorExe)) {
    console.error(`找不到 CocosCreator.exe：${creatorDir}（设置 COCOS_CREATOR 指向 Creator 安装目录）`);
    process.exit(2);
}

const platform = process.argv[2];
const debug = process.env.SG_BUILD_DEBUG === '1' ? 'debug=true' : 'debug=false';
const params = {
    'web-mobile': ['platform=web-mobile', debug, 'packages={"web-mobile":{"orientation":"portrait"}}'],
};
if (platform === 'wechatgame') {
    // 微信小游戏 AppID（个人主体，2026-12-01 注册）。计划 §7.1：AppID 属非敏感配置，允许入库；
    // 换号时用环境变量 SG_WX_APPID 覆盖，不必改这里。
    const appid = process.env.SG_WX_APPID || 'wxea588bc5fcf49e94';
    if (!appid) {
        console.error('wechatgame 构建需要 SG_WX_APPID（微信小游戏 AppID，在公众平台后台“开发管理”里）');
        process.exit(2);
    }
    params.wechatgame = ['platform=wechatgame', debug,
        `packages=${JSON.stringify({ wechatgame: { appid, orientation: 'portrait' } })}`];
}
if (!params[platform]) {
    console.error(`未知平台：${platform}（可选：${Object.keys(params).join(' | ')}）`);
    process.exit(2);
}
const buildParam = [...params[platform], process.env.SG_BUILD_EXTRA || ''].filter(Boolean).join(';');

// 路径一律正斜杠：Git Bash 下反斜杠会被吃掉，Creator 拿到坏路径后静默挂起。
const project = path.resolve(__dirname, '..').replace(/\\/g, '/');
console.log(`[build] Creator: ${creatorExe}`);
console.log(`[build] project: ${project}`);
console.log(`[build] params : ${buildParam}`);

const started = Date.now();
const result = spawnSync(creatorExe, ['--project', project, '--build', buildParam], {
    stdio: 'inherit',
    env: process.env,
});
if (result.error) {
    console.error('[build] 启动失败', result.error);
    process.exit(1);
}
// Creator 的成功退出码是 36（0 也按成功处理）。
if (result.status !== 0 && result.status !== 36) {
    console.error(`[build] 构建失败 exit=${result.status}`);
    process.exit(result.status ?? 1);
}
console.log(`[build] 构建完成 exit=${result.status}，用时 ${Math.round((Date.now() - started) / 1000)}s，产物在 app/build/${platform}`);
