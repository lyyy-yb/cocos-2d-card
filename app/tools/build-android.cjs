#!/usr/bin/env node
/**
 * Android 构建入口（0b-6）。
 *
 * 不把本机 SDK/NDK 路径提交进 android-build.json；CI/开发机通过环境变量提供：
 *   ANDROID_SDK_ROOT=C:\Android\sdk
 *   ANDROID_NDK_HOME=C:\Android\sdk\ndk\23.2.8568313   # 不传则取 SDK/ndk 下第一个目录
 *   COCOS_CREATOR=C:\ProgramData\cocos\editors\Creator\3.8.8\CocosCreator.exe
 *   ANDROID_API_LEVEL=36
 *
 * 用法：node tools/build-android.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const creator = process.env.COCOS_CREATOR
    || 'C:/ProgramData/cocos/editors/Creator/3.8.8/CocosCreator.exe';
const sdk = process.env.ANDROID_SDK_ROOT || process.env.ANDROID_HOME || '';
if (!sdk || !fs.existsSync(sdk)) {
    console.error('[android] 缺少 ANDROID_SDK_ROOT（或 ANDROID_HOME），不把 SDK 路径写进仓库。');
    process.exit(2);
}

let ndk = process.env.ANDROID_NDK_HOME || '';
if (!ndk) {
    const ndkRoot = path.join(sdk, 'ndk');
    const versions = fs.existsSync(ndkRoot)
        ? fs.readdirSync(ndkRoot).filter((n) => fs.existsSync(path.join(ndkRoot, n, 'source.properties'))).sort()
        : [];
    if (versions.length === 0) {
        console.error('[android] 未找到 NDK；请设置 ANDROID_NDK_HOME。');
        process.exit(2);
    }
    ndk = path.join(ndkRoot, versions[versions.length - 1]);
}

const apiLevel = Number(process.env.ANDROID_API_LEVEL || 36);
const packages = {
    android: {
        packageName: 'com.sg.sanguo',
        orientation: { portrait: true, upsideDown: false, landscapeLeft: false, landscapeRight: false },
        apiLevel,
        appABIs: ['arm64-v8a'],
        useDebugKeystore: true,
        sdkPath: sdk.replace(/\\/g, '/'),
        ndkPath: ndk.replace(/\\/g, '/'),
        renderBackEnd: { gles3: true, gles2: false, vulkan: false },
    },
};
// Cocos 3.8 的 Android 参数在 options.packages.android 下；顶层 packageName 会被平台插件校验为空。
const buildParam = [
    'platform=android',
    'debug=true',
    `packages=${JSON.stringify(packages)}`,
].join(';');

console.log('[android] Creator:', creator);
console.log('[android] SDK:', sdk);
console.log('[android] NDK:', ndk);
console.log('[android] build:', buildParam);

const result = spawnSync(creator, ['--project', path.resolve(__dirname, '..'), '--build', buildParam], {
    stdio: 'inherit',
    env: process.env,
});
if (result.error) {
    console.error('[android] 启动失败', result.error);
    process.exit(1);
}
if (result.status !== 0 && result.status !== 36) {
    console.error(`[android] 构建失败 exit=${result.status}`);
    process.exit(result.status ?? 1);
}
console.log(`[android] 构建完成 exit=${result.status}`);
