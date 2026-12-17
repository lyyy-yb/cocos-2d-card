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
 *   SG_WX_APPID      微信小游戏 AppID（wechatgame 用），覆盖脚本里的默认 AppID
 *   SG_BUILD_EXTRA   web-mobile 用：追加的构建参数，分号分隔，原样拼在 --build 串末尾
 *
 * 本脚本会自动清掉 ELECTRON_RUN_AS_NODE / NODE_OPTIONS / NODE_EXTRA_CA_CERTS 再拉起 Creator：
 * 这些变量会让 Electron 主程序以纯 Node 模式启动，报 "bad option: --project"（sg-2c 实测）。
 *
 * 每次构建自动做两件事：构建前同步配置表（sync-config.cjs）；构建后核对产物完整性
 * （check-sgcity-build.cjs），不通过就按失败退出——退出码 36 只说明构建流程走完，不说明包能启动。
 *
 * 哪些 Bundle 做成小游戏分包，不在这里配：在项目设置 settings/v2/packages/builder.json 的
 * bundleConfig.custom 里（= Creator 界面“项目设置 → Bundle 配置”）。default 方案把小游戏平台的
 * Bundle 压缩类型设为“小游戏分包”；assets/resources 用 in-main 方案留在主包（配置表启动就要读）。
 *
 * 不要在构建参数里带 bundleConfigs：它不是“覆盖配置”，而是“只构建列出的这些 Bundle”——
 * 没列的（resources、config 等）会被整包丢掉，而构建照样报成功（2026-12-01 实测：微信包里
 * 11 张配置表无声消失）。构建完务必跑 check-sgcity-build.cjs 核对启动必需的资源都在。
 *
 * 微信包为什么走 configPath（参数文件）而不是命令行拼参：
 * 命令行的 --build 串里每一段都是文本，数组型参数（例如 bundleConfigs）传进去会变成字符串，
 * 构建器直接报 “e.bundleConfigs.forEach is not a function”。官方做法是把完整参数写成 JSON，
 * 用 configPath 指过去（手册《命令行发布项目》）。分包配置正好是数组，只能走这条路。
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
const debug = process.env.SG_BUILD_DEBUG === '1';
const project = path.resolve(__dirname, '..').replace(/\\/g, '/');
const buildDir = path.join(project, 'build');

function buildParamFor(name) {
    if (name === 'web-mobile') {
        return ['platform=web-mobile', `debug=${debug}`, 'packages={"web-mobile":{"orientation":"portrait"}}',
            process.env.SG_BUILD_EXTRA || ''].filter(Boolean).join(';');
    }
    if (name !== 'wechatgame') {
        return null;
    }
    // 微信小游戏 AppID（个人主体，2026-12-01 注册）。计划 §7.1：AppID 属非敏感配置，允许入库；
    // 换号时用环境变量 SG_WX_APPID 覆盖，不必改这里。
    const appid = process.env.SG_WX_APPID || 'wxea588bc5fcf49e94';
    const config = {
        name: 'sanguo',
        platform: 'wechatgame',
        debug,
        // 内置的 main / internal 两个 Bundle 按小游戏分包输出（手册《小游戏分包》：主包压缩类型选小游戏分包）
        mainBundleCompressionType: 'subpackage',
        packages: { wechatgame: { appid, orientation: 'portrait' } },
    };
    const configPath = path.join(buildDir, 'wechatgame.build-config.json').replace(/\\/g, '/');
    fs.mkdirSync(buildDir, { recursive: true });
    fs.writeFileSync(configPath, JSON.stringify(config, null, 2) + '\n', 'utf8');
    return `configPath=${configPath}`;
}

const buildParam = buildParamFor(platform);
if (buildParam === null) {
    console.error(`未知平台：${platform}（可选：web-mobile | wechatgame）`);
    process.exit(2);
}

console.log(`[build] Creator: ${creatorExe}`);
console.log(`[build] project: ${project}`);
console.log(`[build] params : ${buildParam}`);

// 构建前同步配置表。assets/resources/config 不入库：换工作树或改了表之后忘记同步，
// 打出来的包里就没有配置表，而构建照样成功。
const sync = spawnSync(process.execPath, [path.join(__dirname, 'sync-config.cjs')], { stdio: 'inherit' });
if (sync.status !== 0) {
    console.error('[build] 配置表同步失败');
    process.exit(1);
}

// 清掉会被 CocosCreator.exe 误读的环境变量：ELECTRON_RUN_AS_NODE=1 会让 Electron 主程序
// 以纯 Node 模式启动，把 --project 当 Node 参数报 "bad option: --project"（sg-2c 实测）。
// NODE_OPTIONS / NODE_EXTRA_CA_CERTS 同理可能注入 Node 侧行为，一并清掉。
const spawnEnv = { ...process.env };
delete spawnEnv.ELECTRON_RUN_AS_NODE;
delete spawnEnv.NODE_OPTIONS;
delete spawnEnv.NODE_EXTRA_CA_CERTS;

const started = Date.now();
const result = spawnSync(creatorExe, ['--project', project, '--build', buildParam], {
    stdio: 'inherit',
    env: spawnEnv,
});
if (result.error) {
    console.error('[build] 启动失败', result.error);
    process.exit(1);
}
// Creator 的退出码：36 成功；32 参数不合法；34 构建出错。
if (result.status !== 0 && result.status !== 36) {
    console.error(`[build] 构建失败 exit=${result.status}`);
    process.exit(result.status ?? 1);
}
console.log(`[build] 构建完成 exit=${result.status}，用时 ${Math.round((Date.now() - started) / 1000)}s，产物在 app/build/${platform}`);

// 微信小游戏开启 darkmode: true，让 wx.getAppBaseInfo().theme 与 wx.onThemeChange 随微信明暗主题实时切换。
if (platform === 'wechatgame') {
    const gameJsonPath = path.join(buildDir, 'wechatgame', 'game.json');
    if (fs.existsSync(gameJsonPath)) {
        const gameJson = JSON.parse(fs.readFileSync(gameJsonPath, 'utf8'));
        if (gameJson.darkmode !== true) {
            gameJson.darkmode = true;
            fs.writeFileSync(gameJsonPath, JSON.stringify(gameJson, null, 4) + '\n', 'utf8');
            console.log('[build] 已写入 wechatgame/game.json darkmode: true');
        }
    }
}

// 构建后核对产物完整性：Creator 退出码 36 只说明构建流程走完，不说明包能启动。
const verify = spawnSync(process.execPath,
    [path.join(__dirname, '..', '..', 'tools', 'asset-pipeline', 'check-sgcity-build.cjs'), path.join(buildDir, platform)],
    { stdio: 'inherit' });
if (verify.status !== 0) {
    console.error('[build] 产物完整性检查未通过，这个包不能用');
    process.exit(1);
}
