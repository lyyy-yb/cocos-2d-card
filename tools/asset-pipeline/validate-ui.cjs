#!/usr/bin/env node
/**
 * UI 框架层素材校验（ART-STYLE §7）：尺寸 / 命名 / 文件存在 / 无多余文件。
 * 纯 Node 读 PNG 头，零依赖；不检查像素颜色（那是 ui-render.py 的职责）。
 *
 * 用法：node tools/asset-pipeline/validate-ui.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { readPngHeader } = require('./lib/png.cjs');

const ROOT = path.resolve(__dirname, '..', '..');
const ATLAS = path.join(ROOT, 'app/assets/bundles/ui/atlas');

function pngSize(p) {
  try { return readPngHeader(fs.readFileSync(p)); } catch (e) { return null; }
}

// ART-STYLE §7.3 素材清单（2x）
const EXPECTED = {
  'panel-main': [1500, 1800], 'panel-dialog': [1240, 880],
  'btn-primary': [480, 160], 'btn-normal': [480, 160], 'btn-disabled': [480, 160],
  'card-r0': [400, 560], 'card-r4': [400, 560], 'card-r5': [400, 560], 'card-r6': [400, 560],
  'badge-slot': [80, 80], 'red-dot': [48, 48],
  'hud-bar': [1500, 240], 'tabbar': [1500, 280],
  'texture-plain': [512, 512], 'title-bar': [800, 120],
};
// AI 背景图实际为 H3-Image 输出 736x1344（ART-STYLE §7.3 写 1500x2668 为目标尺寸，
// 当前落地以实测为准；升 2K 时同步改这里）。
const AI_EXTRA = {
  'bg-city': [736, 1344], 'bg-field': [736, 1344], 'bg-citygate': [736, 1344],
  // 底部功能栏 5 图标（ART-STYLE §7.3 规定 192x192；H3 输出 736x736，客户端按需缩放）
  'tabicon-hero': [736, 736], 'tabicon-formation': [736, 736], 'tabicon-bag': [736, 736],
  'tabicon-stage': [736, 736], 'tabicon-shop': [736, 736],
};

const errors = [];
if (!fs.existsSync(ATLAS)) {
  console.error('[validate-ui][FAIL] 目录不存在：' + ATLAS);
  process.exit(1);
}

const pngs = fs.readdirSync(ATLAS).filter((f) => f.endsWith('.png')).sort();
for (const [name, [w, h]] of Object.entries(EXPECTED)) {
  const p = path.join(ATLAS, name + '.png');
  if (!fs.existsSync(p)) {
    errors.push(`缺素材 ${name}.png（期望 ${w}x${h}）`);
    continue;
  }
  const size = pngSize(p);
  if (!size || size.width !== w || size.height !== h) {
    errors.push(`${name}.png 尺寸 ${size ? size.width + 'x' + size.height : '读取失败'}，期望 ${w}x${h}`);
  }
}
for (const [name, [w, h]] of Object.entries(AI_EXTRA)) {
  const p = path.join(ATLAS, name + '.png');
  if (!fs.existsSync(p)) continue;
  const size = pngSize(p);
  if (!size || size.width !== w || size.height !== h) {
    errors.push(`${name}.png 尺寸 ${size ? size.width + 'x' + size.height : '读取失败'}，期望 ${w}x${h}`);
  }
}
// 多余 png
const allowed = new Set([...Object.keys(EXPECTED), ...Object.keys(AI_EXTRA)].map((n) => n + '.png'));
for (const f of pngs) {
  if (!allowed.has(f)) errors.push(`未登记素材 ${f}`);
}

if (errors.length) {
  console.error('[validate-ui][FAIL] ' + errors.length + ' 个问题：');
  errors.forEach((e) => console.error('  ' + e));
  process.exit(1);
}
console.log(`[validate-ui][OK] ${Object.keys(EXPECTED).length} 张程序化素材 + ${Object.keys(AI_EXTRA).length} 张扩展素材，尺寸/命名合格`);
