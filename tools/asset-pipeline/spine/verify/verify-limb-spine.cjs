#!/usr/bin/env node
/** 波 5 四肢分层骨架验证：官方 spine 3.8 解析器 + 12 槽 / 7 动作 / default 皮肤全命中。 */
'use strict';
const fs = require('fs');
const path = require('path');

const REQUIRED_BONES = ['root', 'hip', 'torso', 'head', 'weapon',
  'upper_arm_l', 'forearm_l', 'upper_arm_r', 'forearm_r',
  'thigh_l', 'shin_l', 'thigh_r', 'shin_r'];
const REQUIRED_SLOTS = ['lower', 'torso', 'head',
  'upper_arm_l', 'forearm_l', 'upper_arm_r', 'forearm_r',
  'thigh_l', 'shin_l', 'thigh_r', 'shin_r', 'weapon'];
const REQUIRED_ANIMS = ['idle', 'attack', 'skill', 'hit', 'die', 'cast-win', 'enter'];

function verify(dir) {
  const atlasText = fs.readFileSync(path.join(dir, 'skeleton.atlas'), 'utf8');
  const skeletonJson = JSON.parse(fs.readFileSync(path.join(dir, 'skeleton.json'), 'utf8'));
  const spine = require('@pixi-spine/runtime-3.8');
  const { TextureAtlas } = require('@pixi-spine/base');

  const fakeTextures = {};
  for (const m of atlasText.matchAll(/^(.+\.png)\s*$/gm)) {
    fakeTextures[m[1]] = {
      realWidth: 2048, realHeight: 2048, valid: true, alphaMode: 0,
      resolution: 1, scaleMode: 0,
      setSize() {},
      _uvs: { x0: 0, y0: 0, x1: 1, y1: 0, x2: 1, y2: 1, x3: 0, y3: 1 },
      frame: { x: 0, y: 0, width: 2048, height: 2048 },
    };
  }
  const problems = [];
  const atlas = new TextureAtlas(atlasText, (pageName, cb) => {
    const tex = fakeTextures[pageName];
    if (!tex) {
      problems.push('atlas page ' + pageName + ' 无对应纹理');
      cb(null);
      return;
    }
    cb(tex);
  });
  if (!atlas.pages.length) problems.push('atlas 无 page');
  if (!atlas.regions.length) problems.push('atlas 无 region');

  const data = new spine.SkeletonJson(new spine.AtlasAttachmentLoader(atlas)).readSkeletonData(skeletonJson);
  REQUIRED_BONES.forEach((b) => { if (!data.findBone(b)) problems.push('缺骨骼 ' + b); });
  REQUIRED_SLOTS.forEach((s) => { if (!data.findSlot(s)) problems.push('缺槽位 ' + s); });
  REQUIRED_ANIMS.forEach((a) => { if (!data.findAnimation(a)) problems.push('缺动作 ' + a); });

  const skin = data.defaultSkin;
  if (!skin) {
    problems.push('缺 default 皮肤');
  } else {
    const atts = skin.getAttachments();
    REQUIRED_SLOTS.forEach((s) => {
      const slot = data.findSlot(s);
      if (!slot) return;
      const entry = atts.find((e) => e.slotIndex === slot.index);
      if (!entry) problems.push('皮肤缺槽位 ' + s + ' 的 attachment');
      else if (!entry.attachment.region) problems.push('槽位 ' + s + ' 的 region 未命中 atlas');
    });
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
      console.log(`[verify-limb] ${path.basename(dir)}: pages=${r.pages.length} regions=${r.regions.length}`
        + ` bones=${r.bones} attachments=${r.attachments} anims=${r.animations.join('/')}`);
      if (r.problems.length) {
        failed = true;
        r.problems.forEach((p) => console.log('  [FAIL] ' + p));
      }
    } catch (e) {
      failed = true;
      console.log(`[verify-limb] ${dir}: [FAIL] ${e.message}`);
    }
  }
  if (failed) {
    console.log('[verify-limb] 未通过');
    return 1;
  }
  console.log('[verify-limb] 全部通过：12 槽 / 7 动作 / 官方 3.8 解析器全命中');
  return 0;
}
process.exit(main());
