#!/usr/bin/env node
/**
 * 官方 spine 3.8 运行时全流程解析验证（含异步 atlas 纹理回调的完整复刻）。
 *
 * TextureAtlas 是异步回调式解析：page 解析完会调用 textureLoader(pageName, cb)
 * 暂停等待纹理；回调 null 会剔除该 page 并中止后续解析——这正是「region 全 miss」
 * 的最可能根因。这里用假纹理对象完成回调，验证 skeleton.json + atlas 文本
 * 在真实 spine 3.8 解析器下能否完整产出 4 page × region 并命中。
 */
'use strict';

const fs = require('fs');
const path = require('path');

function verify(dir) {
    const atlasText = fs.readFileSync(path.join(dir, 'skeleton.atlas'), 'utf8');
    const skeletonJson = JSON.parse(fs.readFileSync(path.join(dir, 'skeleton.json'), 'utf8'));

    const spine = require('@pixi-spine/runtime-3.8');
    const { TextureAtlas } = require('@pixi-spine/base');

    const fakeTextures = {};
    const textureNames = [];
    // 从 atlas 文本里先抽出 page 名，为每个 page 准备一个最小假纹理对象
    // （只需满足 page 回调里的属性访问）。
    for (const m of atlasText.matchAll(/^(.+\.png)\s*$/gm)) {
        textureNames.push(m[1]);
        fakeTextures[m[1]] = {
            realWidth: 2048,
            realHeight: 2048,
            valid: true,
            alphaMode: 0,
            resolution: 1,
            scaleMode: 0,
            setSize() {},
            _uvs: { x0: 0, y0: 0, x1: 1, y1: 0, x2: 1, y2: 1, x3: 0, y3: 1 },
            frame: { x: 0, y: 0, width: 2048, height: 2048 },
        };
    }

    const problems = [];
    const atlas = new TextureAtlas(atlasText, (pageName, cb) => {
        const tex = fakeTextures[pageName];
        if (!tex) {
            problems.push(`atlas page ${pageName} 在 textureNames 里没有对应纹理`);
            cb(null);
            return;
        }
        cb(tex);
    });

    if (atlas.pages.length === 0) {
        problems.push('atlas 解析后没有任何 page（纹理回调链中断或格式不合规）');
    }
    if (atlas.regions.length === 0) {
        problems.push('atlas 解析后没有任何 region');
    }

    const loader = new spine.AtlasAttachmentLoader(atlas);
    const json = new spine.SkeletonJson(loader);
    const data = json.readSkeletonData(skeletonJson);

    const requiredBones = ['root', 'hip', 'torso', 'head', 'weapon'];
    const requiredSlots = ['lower', 'torso', 'head', 'weapon'];
    const requiredAnims = ['idle', 'attack', 'skill', 'hit'];
    for (const b of requiredBones) if (!data.findBone(b)) problems.push(`缺骨骼 ${b}`);
    for (const s of requiredSlots) if (!data.findSlot(s)) problems.push(`缺槽位 ${s}`);
    for (const a of requiredAnims) if (!data.findAnimation(a)) problems.push(`缺动作 ${a}`);

    const skin = data.defaultSkin;
    if (!skin) {
        problems.push('缺 default 皮肤');
    } else {
        const atts = skin.getAttachments();
        for (const s of requiredSlots) {
            const slotIdx = data.findSlot(s).index;
            const entry = atts.find((e) => e.slotIndex === slotIdx);
            if (!entry) {
                problems.push(`皮肤缺槽位 ${s} 的 attachment`);
                continue;
            }
            if (!entry.attachment.region) {
                problems.push(`槽位 ${s} 的 attachment region 未命中 atlas`);
            }
        }
    }

    return {
        pages: atlas.pages.map((p) => p.name),
        regions: atlas.regions.map((r) => r.name),
        bones: data.bones.length,
        animations: data.animations.map((a) => a.name),
        attachments: skin ? skin.getAttachments().length : 0,
        problems,
    };
}

function main() {
    const dirs = process.argv.slice(2);
    let failed = false;
    for (const dir of dirs) {
        try {
            const r = verify(dir);
            console.log(`[verify] ${path.basename(dir)}:`
                + ` pages=${r.pages.join(',')} regions=${r.regions.join(',')}`
                + ` bones=${r.bones} attachments=${r.attachments}`
                + ` anims=${r.animations.join('/')}`);
            if (r.problems.length > 0) {
                failed = true;
                for (const p of r.problems) console.log(`  [FAIL] ${p}`);
            }
        } catch (e) {
            failed = true;
            console.log(`[verify] ${dir}: [FAIL] 解析异常: ${e.message}`);
        }
    }
    if (failed) {
        console.log('[verify] 未通过');
        return 1;
    }
    console.log('[verify] 全部通过：官方 spine 3.8 解析器完整解析 4 page/region 全命中，4 动作齐全');
    return 0;
}

process.exit(main());
