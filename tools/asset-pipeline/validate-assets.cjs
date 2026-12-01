#!/usr/bin/env node
/**
 * 资产校验（阶段 1 资产管线）。
 *
 * 用法：
 *   node tools/asset-pipeline/validate-assets.cjs
 *
 * <p>退出码 0 = 全过；非 0 = 有问题（会打印每一条）。
 *
 * <p><b>七项检查</b>：
 * <ol>
 *   <li><b>manifest 与 content-asset-contract 一致</b>——ID 集合、槽位路径必须逐条对得上。
 *       契约是内容线定���，manifest 是资产线给的，两边对不上就会出现「配置里有、图里没有」。</li>
 *   <li><b>每个 roleId / skillId 都有 fallback</b>——而且 fallback 文件本身必须存在。
 *       「有 fallback 字段」但「文件不存在」是最典型的纸面合规。</li>
 *   <li><b>尺寸 / 命名 / 格式正确</b>——读 PNG 头核对宽高；路径必须符合 role/{id}/xxx.png 的规范。</li>
 *   <li><b>无重名 / 重复 MD5</b>——两张内容完全相同的图，说明其中一张多半是复制错的。</li>
 *   <li><b>bundle 体积在预算内</b>——超了要么是图太大，要么是多余资源混进来了。</li>
 *   <li><b>无未登记文件</b>——目录里多出来的文件没人知道是给谁用的。</li>
 *   <li><b>无非法路径</b>——不能有 `..`、绝对路径、反斜杠、非 ASCII；
 *       也不能引用外部 URL（那既是安全问题，也是版权风险的入口）。</li>
 * </ol>
 */

'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const { readPngHeader } = require('./lib/png.cjs');
const { loadContract, ART_POLICY } = require('./lib/contract.cjs');

const repoRoot = path.resolve(__dirname, '..', '..');
const bundleRoot = path.join(repoRoot, 'app', 'assets', 'bundles');
const manifestFile = path.join(repoRoot, 'doc', 'assets', 'asset-manifest.json');
const registryFile = path.join(repoRoot, 'doc', 'assets', 'art-registry.json');

/** bundle 体积预算（字节）。占位图远低于这个数，超了说明混进了大图。 */
const BUDGET = {
    role: 8 * 1024 * 1024,
    skill: 8 * 1024 * 1024,
};

const errors = [];
const warnings = [];

const fail = (msg) => errors.push(msg);
const warn = (msg) => warnings.push(msg);

function readJson(file) {
    return JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
}

/** 路径是否合法：相对、无 ..、无反斜杠、无盘符、纯 ASCII。 */
function pathIsLegal(rel) {
    if (typeof rel !== 'string' || rel.length === 0) {
        return false;
    }
    if (rel.includes('\\')) {
        return false;
    }
    if (rel.startsWith('/') || /^[a-zA-Z]:/.test(rel)) {
        return false;
    }
    if (rel.split('/').includes('..')) {
        return false;
    }
    if (!/^[\x20-\x7e]+$/.test(rel)) {
        return false;
    }
    if (/^(https?:|data:|file:)/i.test(rel)) {
        return false;
    }
    return true;
}

function main() {
    const loaded = loadContract(repoRoot);
    if (!loaded) {
        fail('找不到内容-资产契约：先跑 build-contract.cjs（临时契约）或等内容线产出正式契约');
    }
    if (!fs.existsSync(manifestFile)) {
        fail(`缺少 ${path.relative(repoRoot, manifestFile)}：先跑 build-manifest.cjs`);
    }
    if (errors.length > 0) {
        report({ role: 0, skill: 0 }, { role: 0, skill: 0 });
        return 1;
    }

    const contract = loaded.contract;
    const manifest = readJson(manifestFile);
    // registry 要在第 4 项（重复内容）就用上，所以提前读。
    const registry = fs.existsSync(registryFile)
        ? JSON.parse(fs.readFileSync(registryFile, 'utf8').replace(/^\uFEFF/, ''))
        : null;
    console.log(`契约来源：${path.relative(repoRoot, loaded.file)}`
        + (contract.status === 'provisional' ? '（临时）' : '（正式）'));

    // ---------------------------------------------------------- 1. 契约一致性
    const contractRoleIds = new Set(contract.roles.map((r) => String(r.roleId)));
    const manifestRoleIds = new Set(Object.keys(manifest.roles || {}));
    for (const id of contractRoleIds) {
        if (!manifestRoleIds.has(id)) {
            fail(`契约里的武将 ${id} 在 manifest 里没有`);
        }
    }
    for (const id of manifestRoleIds) {
        if (!contractRoleIds.has(id)) {
            fail(`manifest 里的武将 ${id} 不在契约里（多出来的 ID）`);
        }
    }

    const contractSkillIds = new Set(contract.skills.filter((s) => s.stage1).map((s) => String(s.skillId)));
    const manifestSkillIds = new Set(Object.keys(manifest.skills || {}));
    for (const id of contractSkillIds) {
        if (!manifestSkillIds.has(id)) {
            fail(`契约里的阶段 1 技能 ${id} 在 manifest 里没有`);
        }
    }
    for (const id of manifestSkillIds) {
        if (!contractSkillIds.has(id)) {
            fail(`manifest 里的技能 ${id} 不在契约的阶段 1 清单里`);
        }
    }

    // 路径逐条比对：manifest 的路径必须与契约一致（不能被就地改过）
    const checkPaths = (contractList, manifestMap, kind) => {
        for (const item of contractList) {
            const key = kind === 'role' ? String(item.roleId) : String(item.skillId);
            const entry = manifestMap[key];
            if (!entry) {
                continue;
            }
            if (kind === 'role') {
                for (const slot of ['icon', 'card', 'battle']) {
                    if (entry[slot] !== item.assets[slot] && !entry[slot + 'Missing']) {
                        fail(`武将 ${key} 的 ${slot} 路径与契约不一致：manifest=${entry[slot]} 契约=${item.assets[slot]}`);
                    }
                }
            } else {
                for (const slot of ['icon', 'effect']) {
                    if (entry[slot] !== item.assets[slot] && !entry[slot + 'Missing']) {
                        fail(`技能 ${key} 的 ${slot} 路径与契约不一致：manifest=${entry[slot]} 契约=${item.assets[slot]}`);
                    }
                }
            }
        }
    };
    checkPaths(contract.roles, manifest.roles || {}, 'role');
    checkPaths(contract.skills.filter((s) => s.stage1), manifest.skills || {}, 'skill');

    // ---------------------------------------------------------- 2. fallback
    const fallback = manifest.fallback || contract.fallback || {};
    // 契约里的 fallback 键是 roleIcon/skillEffect 这类语义键，manifest 条目里是 icon/effect 这类槽位名。
    // 两边不映射会让「有 fallback 的缺图」被误报成没有兜底。
    const fallbackKey = (kind, slot) => (kind === 'role'
        ? { icon: 'roleIcon', card: 'roleCard', battle: 'roleBattle' }[slot]
        : { icon: 'skillIcon', effect: 'skillEffect' }[slot]);
    for (const [slot, rel] of Object.entries(fallback)) {
        if (!pathIsLegal(rel)) {
            fail(`fallback 路径非法：${slot} = ${rel}`);
            continue;
        }
        if (!fs.existsSync(path.join(bundleRoot, rel))) {
            fail(`fallback 文件不存在：${rel}（有 fallback 字段但文件没生成，等于没有 fallback）`);
        }
    }
    for (const [key, entry] of Object.entries(manifest.roles || {})) {
        for (const slot of ['icon', 'card', 'battle']) {
            if (entry[slot] && !fs.existsSync(path.join(bundleRoot, entry[slot]))
                && !fallback[fallbackKey('role', slot)]) {
                fail(`武将 ${key} 的 ${slot} 既没有文件也没有 fallback`);
            }
        }
    }
    for (const [key, entry] of Object.entries(manifest.skills || {})) {
        for (const slot of ['icon', 'effect']) {
            if (entry[slot] && !fs.existsSync(path.join(bundleRoot, entry[slot]))
                && !fallback[fallbackKey('skill', slot)]) {
                fail(`技能 ${key} 的 ${slot} 既没有文件也没有 fallback`);
            }
        }
    }

    // ---------------------------------------------------------- 3. 尺寸 / 命名 / 格式
    const spec = contract.spec || {};
    const slotSpec = {
        roleIcon: 'roleIcon', roleCard: 'roleCard', roleBattle: 'roleBattle',
        skillIcon: 'skillIcon', skillEffect: 'skillEffect',
    };
    const checkImage = (rel, want, label) => {
        if (!want || !want.width) {
            return;
        }
        const abs = path.join(bundleRoot, rel);
        if (!fs.existsSync(abs)) {
            return;   // 缺失由第 2 项负责报
        }
        const buf = fs.readFileSync(abs);
        let h;
        try {
            h = readPngHeader(buf);
        } catch (e) {
            fail(`${label} 不是合法 PNG：${rel}（${e.message}）`);
            return;
        }
        if (h.width !== want.width || h.height !== want.height) {
            fail(`${label} 尺寸不对：${rel} 期望 ${want.width}x${want.height}，实际 ${h.width}x${h.height}`);
        }
    };
    for (const role of contract.roles) {
        checkImage(role.assets.icon, spec[slotSpec.roleIcon], `武将 ${role.roleId} 图标`);
        checkImage(role.assets.card, spec[slotSpec.roleCard], `武将 ${role.roleId} 卡面`);
        checkImage(role.assets.battle, spec[slotSpec.roleBattle], `武将 ${role.roleId} 立绘`);
    }
    for (const skill of contract.skills.filter((s) => s.stage1)) {
        checkImage(skill.assets.icon, spec[slotSpec.skillIcon], `技能 ${skill.skillId} 图标`);
        checkImage(skill.assets.effect, spec[slotSpec.skillEffect], `技能 ${skill.skillId} 特效`);
    }

    // 命名规范：role/{id}/xxx.png 与 skill/{id}/xxx.png
    for (const role of contract.roles) {
        for (const slot of ['icon', 'card', 'battle']) {
            const rel = role.assets[slot];
            if (!new RegExp(`^role/${role.roleId}/[a-z]+\\.png$`).test(rel)) {
                fail(`武将资源命名不合规：${rel}（应形如 role/${role.roleId}/icon.png）`);
            }
        }
    }
    for (const skill of contract.skills.filter((s) => s.stage1)) {
        for (const slot of ['icon', 'effect']) {
            const rel = skill.assets[slot];
            if (!new RegExp(`^skill/${skill.skillId}/[a-z]+\\.png$`).test(rel)) {
                fail(`技能资源命名不合规：${rel}（应形如 skill/${skill.skillId}/icon.png）`);
            }
        }
    }

    // ---------------------------------------------------------- 4. 重复内容
    const byHash = new Map();
    const walk = (dir) => {
        for (const name of fs.readdirSync(dir)) {
            const abs = path.join(dir, name);
            const st = fs.statSync(abs);
            if (st.isDirectory()) {
                walk(abs);
            } else if (name.endsWith('.png')) {
                const rel = path.relative(bundleRoot, abs).replace(/\\/g, '/');
                const hash = crypto.createHash('md5').update(fs.readFileSync(abs)).digest('hex');
                if (!byHash.has(hash)) {
                    byHash.set(hash, []);
                }
                byHash.get(hash).push(rel);
            }
        }
    };
    if (fs.existsSync(bundleRoot)) {
        walk(bundleRoot);
    }
    // 重复内容检查要**按身份键**判断：同一把键下的图本来就该一样
    // （同阵营同职业的剪影、同效果类型的图标），那是设计，不是复制错误。
    // 真正要抓的是「不同身份键却是同一张图」——那才是复制错了。
    const registryKeys = registry ? (registry.keys || {}) : {};
    for (const [hash, files] of byHash) {
        const keys = new Set(files.map((f) => registryKeys[f] || ('?' + f)));
        if (keys.size > 1) {
            fail(`有 ${files.length} 张图内容完全相同但身份键不同（md5 ${hash.slice(0, 8)}），多半是复制错了：${files.join(', ')}`);
        }
    }

    // ---------------------------------------------------------- 5. bundle 体积
    const bundleSize = { role: 0, skill: 0 };
    const countByBundle = { role: 0, skill: 0 };
    if (fs.existsSync(bundleRoot)) {
        for (const bundle of Object.keys(bundleSize)) {
            const dir = path.join(bundleRoot, bundle);
            if (!fs.existsSync(dir)) {
                continue;
            }
            const walkSize = (d) => {
                for (const name of fs.readdirSync(d)) {
                    const abs = path.join(d, name);
                    const st = fs.statSync(abs);
                    if (st.isDirectory()) {
                        walkSize(abs);
                    } else if (name.endsWith('.meta') || name === 'README.md') {
                        // .meta 是编辑器元数据、README 是说明文档，都不进包，不计体积。
                    } else {
                        bundleSize[bundle] += st.size;
                        countByBundle[bundle]++;
                    }
                }
            };
            walkSize(dir);
        }
    }
    for (const [bundle, size] of Object.entries(bundleSize)) {
        if (size > BUDGET[bundle]) {
            fail(`bundle ${bundle} 体积 ${(size / 1048576).toFixed(2)}MB 超过预算 `
                + `${(BUDGET[bundle] / 1048576).toFixed(0)}MB`);
        }
    }

    // ---------------------------------------------------------- 6. 未登记文件
    const registered = new Set();
    for (const entry of Object.values(manifest.roles || {})) {
        for (const slot of ['icon', 'card', 'battle']) {
            if (entry[slot]) {
                registered.add(entry[slot]);
            }
        }
    }
    for (const entry of Object.values(manifest.skills || {})) {
        for (const slot of ['icon', 'effect']) {
            if (entry[slot]) {
                registered.add(entry[slot]);
            }
        }
    }
    // UI 框架层素材走 manifest.ui 段（ART-STYLE §7），不在 role/skill 契约里。
    for (const entry of Object.values(manifest.ui || {})) {
        if (entry.path) registered.add(entry.path);
    }
    for (const rel of Object.values(fallback)) {
        registered.add(rel);
    }
    if (fs.existsSync(bundleRoot)) {
        const walkUnregistered = (dir) => {
            for (const name of fs.readdirSync(dir)) {
                const abs = path.join(dir, name);
                const st = fs.statSync(abs);
                if (st.isDirectory()) {
                    walkUnregistered(abs);
                } else if (name.endsWith('.png')) {
                    const rel = path.relative(bundleRoot, abs).replace(/\\/g, '/');
                    // spine-demo 的切片件不走 role/skill manifest，由第 9 项 spine 专检覆盖。
                    if (rel.startsWith('spine-demo/')) {
                        continue;
                    }
                    if (!registered.has(rel)) {
                        fail(`bundle 里有未登记的文件：${rel}（manifest 里没有它，客户端不会去加载）`);
                    }
                }
            }
        };
        walkUnregistered(bundleRoot);
    }

    // ---------------------------------------------------------- 8. 美术来源合规 + 字节完整
    //
    // 为什么要查 sha256：registry 里记着每个正式美术文件的哈希。
    // 资源被手改过（或者被别的工具悄悄换掉），哈希对不上就说明
    // 「bundle 里跑的东西」与「清单里登记的东西」不是同一份——
    // 这正是「换了一张图没人知道」最常见的形态。
    if (!registry) {
        fail('缺少 doc/assets/art-registry.json：正式美术没有登记清单，无法校验来源与完整性');
    } else {
        if (!ART_POLICY.allowedSources.includes(registry.source)) {
            fail('美术来源 ' + registry.source + ' 不在策略允许列表内：'
                + ART_POLICY.allowedSources.join(', '));
        }
        for (const [rel, hash] of Object.entries(registry.files || {})) {
            const abs = path.join(bundleRoot, rel);
            if (!fs.existsSync(abs)) {
                fail('registry 登记的文件不存在：' + rel);
                continue;
            }
            const actual = crypto.createHash('sha256').update(fs.readFileSync(abs)).digest('hex');
            if (actual !== hash) {
                fail('资源被改过（sha256 不匹配）：' + rel
                    + ' 登记=' + hash.slice(0, 12) + ' 实际=' + actual.slice(0, 12));
            }
        }
        // manifest 标的来源必须与 registry 一致，否则客户端会以为占位图是正式美术。
        // 逐文件来源是真相：一次 ai 渲染里可能只有部分槽位有 AI 主体图。
        const fileSources = registry.fileSources || {};
        const renderSource = registry.source;
        const expectedFor = (entry, slots, hasAi) => {
            const formal = slots.every((s) => {
                const src = fileSources[entry[s]] || renderSource;
                return src === 'ai' || src === 'art';
            });
            if (formal) return 'ai';
            return hasAi ? 'mixed' : 'procedural';
        };
        for (const [key, entry] of Object.entries(manifest.roles || {})) {
            const expect = expectedFor(entry, ['icon', 'card', 'battle'],
                ['icon', 'card', 'battle'].some((s) => (fileSources[entry[s]] || '') === 'ai'));
            if (entry.source !== expect) {
                fail('武将 ' + key + ' 的 manifest 来源(' + entry.source + ')与逐文件登记(' + expect + ')不一致');
            }
        }
        for (const [key, entry] of Object.entries(manifest.skills || {})) {
            const expect = expectedFor(entry, ['icon', 'effect'], false);
            if (entry.source !== expect) {
                fail('技能 ' + key + ' 的 manifest 来源(' + entry.source + ')与逐文件登记(' + expect + ')不一致');
            }
        }
    }

    // ---------------------------------------------------------- 7. 非法路径 / 外部引用
    for (const [key, entry] of Object.entries(manifest.roles || {})) {
        for (const [slot, value] of Object.entries(entry)) {
            if (typeof value === 'string' && value.includes('/') && !pathIsLegal(value)) {
                fail(`武将 ${key} 的 ${slot} 路径非法或指向外部：${value}`);
            }
        }
    }
    for (const [key, entry] of Object.entries(manifest.skills || {})) {
        for (const [slot, value] of Object.entries(entry)) {
            if (typeof value === 'string' && value.includes('/') && !pathIsLegal(value)) {
                fail(`技能 ${key} 的 ${slot} 路径非法或指向外部：${value}`);
            }
        }
    }
    // 版权自查：占位图必须是本地生成的文件，不许引用任何外部来源。
    const entries = [
        ...Object.values(manifest.roles || {}),
        ...Object.values(manifest.skills || {}),
    ];
    const placeholders = entries.filter((e) => e.placeholder).length;
    if (placeholders === entries.length) {
        warn('当前出货的全是占位图（来源=' + (registry ? registry.source : '?')
            + '）：正式美术尚未接入');
    }

    // ---------------------------------------------------------- 9. spine 骨架资产（波 3c 样品）
    //
    // spine-demo bundle 里的 skeleton.json + atlas + 切片件是脚本产出物，
    // 坏一份就是「演示页白屏 / 皮肤不显示」——这里把计划要求的四条全查：
    //   1) skeleton.json 可解析且 spine 版本与 Creator 3.8.8 内置运行时（3.8）兼容；
    //   2) 必需骨骼齐全（四根关键骨 + 每个切片槽位挂点骨）；
    //   3) 四个动作（idle/attack/skill/hit）齐全且时间线包了 Spine 要求的 bones 层；
    //   4) atlas 与 png 一一对应且尺寸一致（atlas 页尺寸必须等于 PNG IHDR 实测值）。
    // 完整性由 art-registry.files 的 sha256 逐字节覆盖（第 8 项）。
    checkSpineAssets(bundleRoot, readPngHeader);

    report(bundleSize, countByBundle);
    return errors.length === 0 ? 0 : 1;
}

/** spine 骨架资产专检：skeleton.json / 必需骨骼 / 必需动作 / atlas 与 png 尺寸匹配。 */
function checkSpineAssets(bundleRoot, readPngHeader) {
    const spineRoot = path.join(bundleRoot, 'spine-demo');
    if (!fs.existsSync(spineRoot)) {
        warn('spine-demo bundle 不存在：跳过 spine 校验（Spine 骨架样品未接入）');
        return;
    }

    // Creator 3.8.8 内置 spine 运行时是 3.8（engine cocos/spine/lib/spine-version-3.8.ts）。
    const SPINE_MAJOR = '3.8';
    const REQUIRED_ANIMS = ['idle', 'attack', 'skill', 'hit'];
    // 怪物整图里已经画了兵器，切片只用三层；英雄仍保留 weapon 槽位。
    const requirementsFor = (roleId) => (/^sgc\d+$/.test(roleId)
        ? { bones: ['root', 'hip', 'torso', 'head'], slots: ['lower', 'torso', 'head'] }
        : { bones: ['root', 'hip', 'torso', 'head', 'weapon'], slots: ['lower', 'torso', 'head', 'weapon'] });

    const roleIds = fs.readdirSync(spineRoot).filter((n) => /^(?:\d+|sgc\d+)$/.test(n));
    if (roleIds.length === 0) {
        fail('spine-demo bundle 里没有任何角色或怪物目录（形如 spine-demo/10001/、spine-demo/sgc0101/）');
        return;
    }

    for (const roleId of roleIds) {
        const dir = path.join(spineRoot, roleId);
        const label = `spine ${roleId}`;
        const required = requirementsFor(roleId);

        // 1) skeleton.json 可解析 + 版本兼容
        const skelFile = path.join(dir, 'skeleton.json');
        if (!fs.existsSync(skelFile)) {
            fail(`${label} 缺少 skeleton.json`);
            continue;
        }
        let skel;
        try {
            skel = readJson(skelFile);
        } catch (e) {
            fail(`${label} skeleton.json 不可解析：${e.message}`);
            continue;
        }
        const spineVer = skel && skel.skeleton && skel.skeleton.spine;
        if (typeof spineVer !== 'string' || !spineVer.startsWith(SPINE_MAJOR)) {
            fail(`${label} spine 版本不兼容：skeleton.spine=${spineVer}，运行时要求 ${SPINE_MAJOR}.x`);
        }

        // 2) 必需骨骼 / 切片槽位
        const boneNames = new Set((skel.bones || []).map((b) => b.name));
        for (const bone of required.bones) {
            if (!boneNames.has(bone)) {
                fail(`${label} 缺少必需骨骼：${bone}`);
            }
        }
        const slotNames = new Set((skel.slots || []).map((s) => s.name));
        for (const slot of required.slots) {
            if (!slotNames.has(slot)) {
                fail(`${label} 缺少切片槽位：${slot}`);
            }
        }
        // 槽位必须挂在骨骼上，且皮肤里要有 attachment（否则槽位是空的不显示）。
        const slotBone = new Map((skel.slots || []).map((s) => [s.name, s.bone]));
        const attachments = new Set();
        for (const skin of (skel.skins || [])) {
            for (const [slotName, atts] of Object.entries(skin.attachments || {})) {
                for (const attName of Object.keys(atts)) {
                    attachments.add(attName);
                    if (!slotBone.has(slotName)) {
                        fail(`${label} 皮肤里的槽位 ${slotName} 没有对应的 slot 定义`);
                    }
                }
            }
        }
        for (const slot of required.slots) {
            const bone = slotBone.get(slot);
            if (bone && !boneNames.has(bone)) {
                fail(`${label} 槽位 ${slot} 挂在不存在的骨骼 ${bone} 上`);
            }
            if (!attachments.has(slot)) {
                fail(`${label} 皮肤里没有槽位 ${slot} 的 attachment（切片件不会显示）`);
            }
        }

        // 3) 四个动作齐全 + 时间线包 bones 层
        const anims = skel.animations || {};
        for (const anim of REQUIRED_ANIMS) {
            const tl = anims[anim];
            if (!tl || Object.keys(tl).length === 0) {
                fail(`${label} 缺少动作 ${anim}`);
                continue;
            }
            if (!tl.bones || Object.keys(tl.bones).length === 0) {
                fail(`${label} 动作 ${anim} 的时间线没有包 bones 层（Spine 格式要求，播放器会静默忽略）`);
                continue;
            }
            for (const bone of Object.keys(tl.bones)) {
                if (!boneNames.has(bone)) {
                    fail(`${label} 动作 ${anim} 引用了不存在的骨骼 ${bone}`);
                }
            }
        }

        // 4) atlas 页与 png 一一对应且尺寸一致
        const atlasFile = path.join(dir, 'skeleton.atlas');
        if (!fs.existsSync(atlasFile)) {
            fail(`${label} 缺少 skeleton.atlas`);
            continue;
        }
        const atlasText = fs.readFileSync(atlasFile, 'utf8');
        const pages = [];
        const re = /([^\r\n]+\.png)\s*\r?\nsize:\s*(\d+)\s*,\s*(\d+)/g;
        let m;
        while ((m = re.exec(atlasText)) !== null) {
            pages.push({ name: m[1], width: Number(m[2]), height: Number(m[3]) });
        }
        if (pages.length === 0) {
            fail(`${label} atlas 里没有解析出任何页（应为 一件一页 的多页 atlas）`);
        }
        for (const page of pages) {
            const pngAbs = path.join(dir, page.name);
            if (!fs.existsSync(pngAbs)) {
                fail(`${label} atlas 页 ${page.name} 对应的 png 不存在`);
                continue;
            }
            try {
                const h = readPngHeader(fs.readFileSync(pngAbs));
                if (h.width !== page.width || h.height !== page.height) {
                    fail(`${label} atlas 页 ${page.name} 尺寸与 PNG 不符：atlas=${page.width}x${page.height}`
                        + ` 实际=${h.width}x${h.height}`);
                }
            } catch (e) {
                fail(`${label} atlas 页 ${page.name} 不是合法 PNG：${e.message}`);
            }
        }
        console.log(`spine ${roleId}：spine=${spineVer} bones=${boneNames.size}`
            + ` slots=${slotNames.size} anims=${REQUIRED_ANIMS.join('/')} atlas 页=${pages.length}`);
    }
}

function report(bundleSize, countByBundle) {
    console.log('=== 资产校验 ===');
    console.log('bundle 体积：role ' + fmtSize(bundleSize.role) + '（' + countByBundle.role + ' 个文件）'
        + ' / skill ' + fmtSize(bundleSize.skill) + '（' + countByBundle.skill + ' 个文件）');
    if (errors.length > 0) {
        console.log(`\n[FAIL] ${errors.length} 项不通过：`);
        for (const e of errors) {
            console.log('  - ' + e);
        }
    }
    if (warnings.length > 0) {
        console.log(`\n[WARN] ${warnings.length} 项提醒：`);
        for (const w of warnings) {
            console.log('  - ' + w);
        }
    }
    if (errors.length === 0) {
        console.log('\n[OK] 七项检查全部通过。');
    }
}

/** 体积格式化。 */
function fmtSize(bytes) {
    if (bytes >= 1048576) {
        return (bytes / 1048576).toFixed(2) + 'MB';
    }
    if (bytes >= 1024) {
        return (bytes / 1024).toFixed(1) + 'KB';
    }
    return bytes + 'B';
}

process.exit(main());
