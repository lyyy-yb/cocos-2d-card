#!/usr/bin/env node
/* 波 5 Spine 四肢分层：把 12 槽切件编译成 Spine 3.8 skeleton.json + .atlas。
 *
 * 用法：node tools/asset-pipeline/spine/build-spine-limb.cjs <roleId>...
 * 输入：doc/assets/spine-limb/pieces/<roleId>/manifest.json + *.png
 *       tools/asset-pipeline/spine/template-<general|strategist>.json
 * 输出：doc/assets/spine-limb/<roleId>/skeleton.json / skeleton.atlas / build-meta.json
 *
 * 槽位：lower / torso / head + 8 个四肢件 + weapon = 12。
 * 动作：idle / attack / skill / hit / die / cast-win / enter = 7。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '../../..');
const PIECES_ROOT = path.join(ROOT, 'doc/assets/spine-limb/pieces');
const OUT_ROOT = path.join(ROOT, 'doc/assets/spine-limb');
const TPL_DIR = __dirname;
const SPINE_VERSION = '3.8.75';
const FIGURE_HEIGHT = 400;

const EASE_IN = [0.7, 0, 0.84, 0];
const EASE_OUT = [0.16, 0, 0.3, 1];
const EASE_BOTH = [0.42, 0, 0.58, 1];

function pngSize(file) {
  const buf = fs.readFileSync(file);
  if (buf.length < 24 || buf.readUInt32BE(12) !== 0x49484452) {
    throw new Error('不是合法 PNG（缺 IHDR）: ' + file);
  }
  return { width: buf.readUInt32BE(16), height: buf.readUInt32BE(20) };
}

function templateFor(roleId) {
  const roles = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/role.json'), 'utf8'));
  const role = roles.rows.find((r) => Number(r.id) === Number(roleId));
  if (!role) throw new Error('role.json 里找不到 ' + roleId);
  return ['WARRIOR', 'GUARD'].includes(role.profession) ? 'general' : 'strategist';
}

function k(time, value, curve) {
  return { time, ...(typeof value === 'object' ? value : { angle: value }), ...(curve ? { curve } : {}) };
}

function buildAnimations(tpl) {
  const A = tpl.anim;
  const has = (name) => tpl.bones.some((b) => b.name === name);
  const animations = {};

  animations.idle = {
    bones: {
      torso: {
        rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.torsoRot, EASE_BOTH), k(A.idle.duration, 0)],
        translate: [k(0, { x: 0, y: 0 }), k(A.idle.duration / 2, { x: 0, y: A.idle.torsoLift }, EASE_BOTH), k(A.idle.duration, { x: 0, y: 0 })],
      },
      head: { rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.headRot, EASE_BOTH), k(A.idle.duration, 0)] },
      upper_arm_l: { rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.armRot, EASE_BOTH), k(A.idle.duration, 0)] },
      upper_arm_r: { rotate: [k(0, 0), k(A.idle.duration / 2, -A.idle.armRot, EASE_BOTH), k(A.idle.duration, 0)] },
      forearm_l: { rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.armRot * 0.5, EASE_BOTH), k(A.idle.duration, 0)] },
      forearm_r: { rotate: [k(0, 0), k(A.idle.duration / 2, -A.idle.armRot * 0.5, EASE_BOTH), k(A.idle.duration, 0)] },
    },
  };

  const a = A.attack;
  animations.attack = {
    bones: {
      upper_arm_r: { rotate: [k(0, 0), k(0.2, a.wind, EASE_IN), k(0.35, a.thrust, EASE_OUT), k(a.duration, 0)] },
      forearm_r: { rotate: [k(0, 0), k(0.2, a.forearmKick * 0.6, EASE_IN), k(0.35, -a.forearmKick, EASE_OUT), k(a.duration, 0)] },
      upper_arm_l: { rotate: [k(0, 0), k(0.2, -12, EASE_IN), k(a.duration, 0)] },
      torso: { rotate: [k(0, 0), k(0.2, a.torsoRot, EASE_IN), k(0.35, a.torsoRot * 0.6, EASE_OUT), k(a.duration, 0)] },
      hip: { translate: [k(0, { x: 0, y: 0 }), k(0.35, { x: 8, y: 0 }, EASE_OUT), k(a.duration, { x: 0, y: 0 })] },
      thigh_l: { rotate: [k(0, 0), k(0.2, 6, EASE_IN), k(a.duration, 0)] },
      thigh_r: { rotate: [k(0, 0), k(0.2, -6, EASE_IN), k(a.duration, 0)] },
    },
  };

  const s = A.skill;
  animations.skill = {
    bones: {
      upper_arm_r: { rotate: [k(0, 0), k(0.3, s.raise, EASE_BOTH), k(0.42, s.raise + s.shake), k(0.52, s.raise - s.shake), k(0.62, s.raise + s.shake * 0.6), k(s.duration, 0)] },
      forearm_r: { rotate: [k(0, 0), k(0.3, -18, EASE_BOTH), k(s.duration, 0)] },
      upper_arm_l: { rotate: [k(0, 0), k(0.3, -14, EASE_BOTH), k(s.duration, 0)] },
      forearm_l: { rotate: [k(0, 0), k(0.3, -10, EASE_BOTH), k(s.duration, 0)] },
      torso: { rotate: [k(0, 0), k(0.3, s.torsoRot, EASE_BOTH), k(s.duration, 0)] },
      head: { rotate: [k(0, 0), k(0.3, s.headRot, EASE_BOTH), k(s.duration, 0)] },
      thigh_l: { rotate: [k(0, 0), k(0.3, 8, EASE_BOTH), k(s.duration, 0)] },
      thigh_r: { rotate: [k(0, 0), k(0.3, -8, EASE_BOTH), k(s.duration, 0)] },
    },
  };

  const h = A.hit;
  animations.hit = {
    bones: {
      torso: { rotate: [k(0, 0), k(0.15, h.torsoRot, EASE_OUT), k(h.duration, 0)] },
      head: { rotate: [k(0, 0), k(0.15, h.headRot, EASE_OUT), k(h.duration, 0)] },
      hip: { translate: [k(0, { x: 0, y: 0 }), k(0.15, { x: h.hipShift, y: 0 }, EASE_OUT), k(h.duration, { x: 0, y: 0 })] },
      upper_arm_l: { rotate: [k(0, 0), k(0.15, 12, EASE_OUT), k(h.duration, 0)] },
      upper_arm_r: { rotate: [k(0, 0), k(0.15, -12, EASE_OUT), k(h.duration, 0)] },
      forearm_l: { rotate: [k(0, 0), k(0.15, 8, EASE_OUT), k(h.duration, 0)] },
      forearm_r: { rotate: [k(0, 0), k(0.15, -8, EASE_OUT), k(h.duration, 0)] },
    },
  };

  animations.die = {
    bones: {
      hip: { translate: [k(0, { x: 0, y: 0 }), k(0.6, { x: 0, y: -46 }, EASE_IN), k(1.0, { x: 0, y: -52 })] },
      torso: { rotate: [k(0, 0), k(0.6, -68, EASE_IN), k(1.0, -76)] },
      head: { rotate: [k(0, 0), k(0.6, -18, EASE_IN), k(1.0, -22)] },
      upper_arm_l: { rotate: [k(0, 0), k(0.45, -55, EASE_OUT), k(1.0, -58)] },
      upper_arm_r: { rotate: [k(0, 0), k(0.45, 55, EASE_OUT), k(1.0, 58)] },
      forearm_l: { rotate: [k(0, 0), k(0.45, -25, EASE_OUT), k(1.0, -28)] },
      forearm_r: { rotate: [k(0, 0), k(0.45, 25, EASE_OUT), k(1.0, 28)] },
      thigh_l: { rotate: [k(0, 0), k(0.5, 35, EASE_BOTH), k(1.0, 38)] },
      thigh_r: { rotate: [k(0, 0), k(0.5, -35, EASE_BOTH), k(1.0, -38)] },
      shin_l: { rotate: [k(0, 0), k(0.5, -45, EASE_BOTH), k(1.0, -48)] },
      shin_r: { rotate: [k(0, 0), k(0.5, 45, EASE_BOTH), k(1.0, 48)] },
    },
  };

  animations['cast-win'] = {
    bones: {
      torso: { rotate: [k(0, 0), k(0.35, -6, EASE_BOTH), k(0.8, -4), k(1.2, 0)] },
      head: { rotate: [k(0, 0), k(0.35, 7, EASE_BOTH), k(1.2, 0)] },
      upper_arm_l: { rotate: [k(0, 0), k(0.35, -120, EASE_BOTH), k(0.8, -112), k(1.2, -100)] },
      upper_arm_r: { rotate: [k(0, 0), k(0.35, -105, EASE_BOTH), k(0.8, -98), k(1.2, -92)] },
      forearm_l: { rotate: [k(0, 0), k(0.35, -20, EASE_BOTH), k(1.2, -12)] },
      forearm_r: { rotate: [k(0, 0), k(0.35, -20, EASE_BOTH), k(1.2, -12)] },
      thigh_l: { rotate: [k(0, 0), k(0.35, 8, EASE_BOTH), k(1.2, 0)] },
      thigh_r: { rotate: [k(0, 0), k(0.35, -8, EASE_BOTH), k(1.2, 0)] },
    },
  };

  animations.enter = {
    bones: {
      hip: { translate: [k(0, { x: -130, y: 0 }), k(0.7, { x: 0, y: 0 }, EASE_OUT), k(0.9, { x: 0, y: 0 })] },
      torso: { rotate: [k(0, 0), k(0.35, -5, EASE_OUT), k(0.9, 0)] },
      upper_arm_l: { rotate: [k(0, 0), k(0.35, -35, EASE_OUT), k(0.9, 0)] },
      upper_arm_r: { rotate: [k(0, 0), k(0.35, -35, EASE_OUT), k(0.9, 0)] },
      forearm_l: { rotate: [k(0, 0), k(0.35, -15, EASE_OUT), k(0.9, 0)] },
      forearm_r: { rotate: [k(0, 0), k(0.35, -15, EASE_OUT), k(0.9, 0)] },
      thigh_l: { rotate: [k(0, 0), k(0.25, -18, EASE_OUT), k(0.55, 12, EASE_BOTH), k(0.9, 0)] },
      thigh_r: { rotate: [k(0, 0), k(0.25, 18, EASE_OUT), k(0.55, -12, EASE_BOTH), k(0.9, 0)] },
      shin_l: { rotate: [k(0, 0), k(0.25, 12, EASE_OUT), k(0.55, -8, EASE_BOTH), k(0.9, 0)] },
      shin_r: { rotate: [k(0, 0), k(0.25, -12, EASE_OUT), k(0.55, 8, EASE_BOTH), k(0.9, 0)] },
    },
  };

  if (has('robe')) animations.idle.bones.robe = { rotate: [k(0, 0), k(A.idle.duration / 2, A.idle.robeRot, EASE_BOTH), k(A.idle.duration, 0)] };
  return animations;
}

function buildRole(roleId) {
  const templateName = templateFor(roleId);
  const tpl = JSON.parse(fs.readFileSync(path.join(TPL_DIR, `template-${templateName}.json`), 'utf8'));
  const piecesDir = path.join(PIECES_ROOT, String(roleId));
  const manifest = JSON.parse(fs.readFileSync(path.join(piecesDir, 'manifest.json'), 'utf8'));
  const outDir = path.join(OUT_ROOT, String(roleId));
  fs.mkdirSync(outDir, { recursive: true });

  const boneByName = Object.fromEntries(tpl.bones.map((b) => [b.name, b]));
  const world = {};
  const worldOf = (name) => {
    if (world[name]) return world[name];
    const b = boneByName[name];
    if (!b) throw new Error('模板缺骨骼 ' + name);
    const p = b.parent ? worldOf(b.parent) : { x: 0, y: 0 };
    world[name] = { x: p.x + (b.x || 0), y: p.y + (b.y || 0) };
    return world[name];
  };
  tpl.bones.forEach((b) => worldOf(b.name));

  const [bx0, by0, bx1, by1] = manifest.bboxPx;
  const unitPerPx = FIGURE_HEIGHT / (by1 - by0);
  const boneFor = {
    lower: 'hip', torso: 'torso', head: 'head',
    upper_arm_l: 'upper_arm_l', forearm_l: 'forearm_l',
    upper_arm_r: 'upper_arm_r', forearm_r: 'forearm_r',
    thigh_l: 'thigh_l', shin_l: 'shin_l',
    thigh_r: 'thigh_r', shin_r: 'shin_r',
    weapon: 'weapon',
  };
  const order = ['lower', 'torso', 'head', 'upper_arm_l', 'forearm_l', 'upper_arm_r', 'forearm_r',
    'thigh_l', 'shin_l', 'thigh_r', 'shin_r', 'weapon'];
  const attachments = {};
  const slots = [];
  const slotDefs = [];

  for (const name of order) {
    const meta = manifest.pieces[name];
    if (!meta) throw new Error(`manifest 缺件 ${name}`);
    const bone = boneFor[name];
    let x; let y; let w; let h;
    if (name === 'weapon') {
      h = meta.targetHeightUnits;
      w = h * meta.aspect;
      x = 0;
      y = h / 2 - h * 0.3;
    } else {
      const [x0, y0, x1, y1] = meta.box;
      const cx = ((x0 + x1) / 2 - (bx0 + bx1) / 2) * unitPerPx;
      const cyFromBottom = (by1 - (y0 + y1) / 2) * unitPerPx;
      x = cx - world[bone].x;
      y = cyFromBottom - world[bone].y;
      w = (x1 - x0) * unitPerPx;
      h = (y1 - y0) * unitPerPx;
    }
    attachments[name] = {
      [name]: {
        type: 'region', path: name,
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        width: Math.round(w), height: Math.round(h),
      },
    };
    slots.push({ name, bone, attachment: name });
    slotDefs.push({ name, bone, piece: name, w: Math.round(w), h: Math.round(h), x: Math.round(x * 100) / 100, y: Math.round(y * 100) / 100 });
  }

  const skeleton = {
    skeleton: {
      hash: '', spine: SPINE_VERSION,
      x: -tpl.canvas.width / 2, y: -40,
      width: tpl.canvas.width, height: tpl.canvas.height,
    },
    bones: tpl.bones.map((b) => ({
      name: b.name,
      ...(b.parent ? { parent: b.parent } : {}),
      x: b.x || 0, y: b.y || 0, rotation: b.rotation || 0,
    })),
    slots,
    skins: [{ name: 'default', attachments }],
    animations: buildAnimations(tpl),
  };

  fs.writeFileSync(path.join(outDir, 'skeleton.json'), JSON.stringify(skeleton, null, 1) + '\n', 'utf8');

  const pages = order.map((name) => {
    const png = path.join(piecesDir, name + '.png');
    const { width, height } = pngSize(png);
    return [
      name + '.png',
      'size: ' + width + ', ' + height,
      'format: RGBA8888',
      'filter: Linear, Linear',
      'repeat: none',
      name,
      '  rotate: false',
      '  xy: 0, 0',
      '  size: ' + width + ', ' + height,
      '  orig: ' + width + ', ' + height,
      '  offset: 0, 0',
      '  index: -1',
    ].join('\n');
  });
  fs.writeFileSync(path.join(outDir, 'skeleton.atlas'), pages.join('\n\n') + '\n', 'utf8');

  const meta = {
    roleId: Number(roleId),
    template: templateName,
    templateLabel: tpl.label,
    bones: skeleton.bones.length,
    slots: slotDefs,
    animations: Object.keys(skeleton.animations),
    quality: manifest.quality,
    builtAt: new Date().toISOString(),
  };
  fs.writeFileSync(path.join(outDir, 'build-meta.json'), JSON.stringify(meta, null, 2) + '\n', 'utf8');
  console.log(`[build-limb] ${roleId}: 骨骼 ${meta.bones} / 槽位 ${slotDefs.length} / 动作 ${meta.animations.join(',')}`);
  return meta;
}

function main() {
  const ids = process.argv.slice(2).filter((a) => /^\d+$/.test(a));
  if (!ids.length) {
    console.error('用法: node build-spine-limb.cjs <roleId>...');
    process.exit(2);
  }
  ids.forEach(buildRole);
}
main();
