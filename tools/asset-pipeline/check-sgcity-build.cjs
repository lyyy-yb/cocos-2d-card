#!/usr/bin/env node
// 构建产物完整性检查：启动链路上缺一不可的东西都在包里。
//
// 用法：node tools/asset-pipeline/check-sgcity-build.cjs <构建产物目录>
//
// 为什么单独有一道：Creator 构建成功不代表产物完整。
// 2026-12-01 实测：构建参数里带了 bundleConfigs 之后，没列出的 Bundle（resources 里的 11 张配置表）
// 被整包丢掉，构建照样以 36 成功退出；这种包要到启动读配置那一刻才会黑屏。
// 这里逐项核对，缺任何一项立刻失败：
//   1. 配置表：逐表核对在 resources 或 config 分包中的路径，避免漏表和重复打包；
//   2. 每张配置表的导入文件真实存在，不只是登记在 config.json 里；
//   3. main Bundle 在，启动场景在 main 的资源清单里，导入文件也在；
//   4. 微信包：game.json 登记的每个分包目录都存在，subpackages/ 下每个目录都登记过；AppID 合法。
'use strict';

const fs = require('fs');
const path = require('path');

const target = process.argv[2];
if (!target || !fs.existsSync(target)) {
    console.error('用法：node tools/asset-pipeline/check-sgcity-build.cjs <构建产物目录>');
    process.exit(2);
}
const repoRoot = path.resolve(__dirname, '..', '..');
const isWechat = fs.existsSync(path.join(target, 'game.json')) && fs.existsSync(path.join(target, 'project.config.json'));
const LAUNCH_SCENE_PATH = 'db:/assets/scene/boot';

const problems = [];
const fail = (msg) => problems.push(msg);

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^﻿/, ''));
}

/** 一个 Bundle 的目录：分包布局在 subpackages/<name>，平铺布局在 assets/<name>。没有就返回 null。 */
function bundleDir(name) {
    for (const cand of [path.join(target, 'subpackages', name), path.join(target, 'assets', name)]) {
        if (fs.existsSync(path.join(cand, 'config.json'))) return cand;
    }
    return null;
}

/**
 * Cocos 把 uuid 压成 22 位存进 config.json：前 2 位原样是 uuid 的前两位十六进制，后 20 位 base64
 * 还原出其余 30 位十六进制。列表里与上一个 uuid 有公共前缀时还会再去掉一段，按同样规则补回。
 */
const BASE64_KEYS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function expandUuids(list) {
    const out = [];
    let prev = '';
    for (const raw of list) {
        let cur = raw;
        if (cur.length < 22) cur = prev.slice(0, 22 - cur.length) + cur;
        prev = cur;
        if (cur.length !== 22) {
            out.push(cur);
            continue;
        }
        let hex = cur.slice(0, 2);
        for (let i = 2; i < 22; i += 2) {
            const lhs = BASE64_KEYS.indexOf(cur[i]);
            const rhs = BASE64_KEYS.indexOf(cur[i + 1]);
            hex += (lhs >> 2).toString(16) + (((lhs & 3) << 2) | (rhs >> 4)).toString(16) + (rhs & 0xF).toString(16);
        }
        out.push(`${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`);
    }
    return out;
}

/**
 * 读一个 Bundle 的 config.json，返回 { 路径: 完整 uuid }。
 * paths 的形状是 { "<uuid 序号>": [路径, 类型序号, 是否是子资源, ...] }。
 */
function readBundlePaths(dir) {
    const config = readJson(path.join(dir, 'config.json'));
    const uuids = expandUuids(config.uuids || []);
    const pathToUuid = {};
    for (const [index, entry] of Object.entries(config.paths || {})) {
        if (Array.isArray(entry) && typeof entry[0] === 'string') pathToUuid[entry[0]] = uuids[Number(index)];
    }
    return pathToUuid;
}

function importFileOf(dir, uuid) {
    return path.join(dir, 'import', uuid.slice(0, 2), `${uuid}.json`);
}

// 1 + 2. 配置表
const tableDir = path.join(repoRoot, 'shared-config', 'sgcity');
const tables = fs.existsSync(tableDir) ? fs.readdirSync(tableDir).filter((f) => f.endsWith('.json')).sort() : [];
const resourcesDir = bundleDir('resources');
if (!resourcesDir) {
    fail('包里没有 resources Bundle（配置表放在这里，启动时要读）');
} else if (tables.length === 0) {
    fail('仓库里没有 shared-config/sgcity 配置表，无从核对');
} else {
    const pathToUuid = readBundlePaths(resourcesDir);
    const configDir = bundleDir('config');
    const configPathToUuid = configDir ? readBundlePaths(configDir) : {};
    for (const table of tables) {
        const name = table.replace(/\.json$/, '');
        const rel = `config/sgcity/${name}`;
        const inConfig = ['towerFloor.json', 'equipment.json', 'skill.json', 'hero.json', 'map.json'].includes(table);
        if (inConfig && pathToUuid[rel]) fail(`配置表 ${table} 应仅放在 config 分包，resources 仍有副本`);
        const uuid = inConfig ? configPathToUuid[`sgcity/${name}`] : pathToUuid[rel];
        if (!uuid) {
            fail(`配置表 ${table} 不在包里（${inConfig ? 'config 分包' : 'resources'} 路径 ${rel}）`);
        } else if (inConfig) {
            if (!configDir || !fs.existsSync(importFileOf(configDir, uuid))) {
                fail(`配置表 ${table} 的导入文件不存在：${path.relative(target, importFileOf(configDir || resourcesDir, uuid))}`);
            }
        } else if (!fs.existsSync(importFileOf(resourcesDir, uuid))) {
            fail(`配置表 ${table} 的导入文件不存在：${path.relative(target, importFileOf(resourcesDir, uuid))}`);
        }
    }
}

// 3. main Bundle 与启动场景
const mainDir = bundleDir('main');
if (!mainDir) {
    fail('包里没有 main Bundle（启动场景与全部脚本在这里）');
} else {
    const sceneUuid = readBundlePaths(mainDir)[LAUNCH_SCENE_PATH];
    if (!sceneUuid) {
        fail('启动场景 boot.scene 不在 main Bundle 的资源清单里');
    } else if (!fs.existsSync(importFileOf(mainDir, sceneUuid))) {
        fail('启动场景 boot.scene 的导入文件不存在');
    }
}

// 4. 微信包的分包登记
if (isWechat) {
    const game = readJson(path.join(target, 'game.json'));
    const subs = Array.isArray(game.subpackages) ? game.subpackages : [];
    const roots = new Set(subs.map((s) => String(s.root || '').replace(/\/$/, '')));
    const subRoot = path.join(target, 'subpackages');
    const dirs = fs.existsSync(subRoot)
        ? fs.readdirSync(subRoot).filter((n) => fs.statSync(path.join(subRoot, n)).isDirectory())
        : [];
    for (const root of roots) {
        if (!fs.existsSync(path.join(target, root))) fail(`game.json 登记的分包目录不存在：${root}`);
    }
    for (const name of dirs) {
        if (!roots.has(`subpackages/${name}`)) fail(`subpackages/${name} 存在但没登记进 game.json，运行时按分包加载会失败`);
    }
    const project = readJson(path.join(target, 'project.config.json'));
    if (!/^wx[0-9a-f]{16}$/.test(String(project.appid || ''))) {
        fail(`project.config.json 的 AppID 不合法：${JSON.stringify(project.appid)}`);
    }
}

if (problems.length > 0) {
    console.error(`[产物][FAIL] ${path.basename(target)} 有 ${problems.length} 处缺失：`);
    for (const p of problems) console.error(`  - ${p}`);
    process.exit(1);
}
console.log(`[产物][OK] ${path.basename(target)}：${tables.length} 张配置表齐全且导入文件在、启动场景在 main`
    + (isWechat ? '、分包登记一致、AppID 合法' : ''));
