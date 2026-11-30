#!/usr/bin/env node
/* 波 4 Spine 量产编排：整图齐备后一键完成切件→建骨→校验→预览→装包→资产门禁。
 *
 * 用法：node tools/asset-pipeline/spine/batch-spine.cjs <roleId>...
 *   （整图先由 gen-spine-wholes.cjs 产出；本脚本不重复调用 H3）
 *
 * 体型映射：WARRIOR/GUARD → template-general（15 骨）；STRATEGIST/SUPPORT → template-strategist（16 骨）。
 * 与样品一致：atlas 必须保持 Spine 3.8 位置式格式；bundle 里 json+atlas 双 uuid，
 * 运行期加载走 SpineDemo.ts 的无 type uuid 规避。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const TOOLS = __dirname;
const PYTHON = process.env.SPINE_PYTHON || 'C:/Python314/python.exe';
const node = process.execPath;
const ids = process.argv.slice(2).map(Number).filter(Boolean);
if (!ids.length) { console.error('用法：node batch-spine.cjs <roleId>...'); process.exit(2); }

function run(cmd, args, label) {
  const r = spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const out = (r.stdout || '') + (r.stderr || '');
  if (r.status !== 0) {
    console.error(`[FAIL] ${label} exit=${r.status}\n${out.slice(-3000)}`);
    process.exit(r.status || 1);
  }
  console.log(`[OK] ${label}`);
}

// 1) 整图存在性（防止缺图时 build-spine 产出半套资产）
for (const id of ids) {
  for (const kind of ['full', 'weapon']) {
    const file = path.join(ROOT, 'doc/assets/spine/wholes', `${id}-${kind}.png`);
    if (!fs.existsSync(file)) { console.error(`缺整图 ${file}`); process.exit(2); }
  }
}

// 2) 切件（一次跑完，Python 侧按 roleId 循环）
run(PYTHON, [path.join(TOOLS, 'cut-pieces.py'), ...ids.map(String)], '切件');

// 3) 按 role.json 职业选模板建骨 + 官方同源解析校验 + atlas 格式门禁
const roleRows = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config/role.json'), 'utf8')).rows;
for (const id of ids) {
  const role = roleRows.find((r) => r.id === id);
  const template = ['WARRIOR', 'GUARD'].includes(role?.profession) ? 'general' : 'strategist';
  run(node, [path.join(TOOLS, 'build-spine.cjs'), String(id), template], `建骨 ${id}/${template}`);
  run(node, [path.join(TOOLS, 'verify', 'verify-spine.cjs'), path.join('doc/assets/spine', String(id))], `同源校验 ${id}`);
  run(node, [path.join(TOOLS, 'verify', 'check-atlas-format.cjs'),
    path.join('doc/assets/spine', String(id), 'skeleton.atlas')], `atlas 格式 ${id}`);
  run(PYTHON, [path.join(TOOLS, 'preview-render.py'), String(id)], `脚本预览 ${id}`);
}

// 4) 装包 + 刷新 art-registry sha256 + 资产总门禁
run(node, [path.join(TOOLS, 'install-spine.cjs'), ...ids.map(String)], '装包与登记');
run(node, [path.join(ROOT, 'tools/asset-pipeline/validate-assets.cjs')], '资产门禁');
console.log(`[batch-spine] ${ids.length} 将全链路完成`);
