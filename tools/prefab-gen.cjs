#!/usr/bin/env node
/**
 * Prefab 生成器（3.8 序列化格式）——CLI 环境无编辑器，prefab 由声明式 spec 生成。
 *
 * spec 节点字段：
 *   name 必填；x/y 位置；w/h 尺寸（无则 0）；anchor? [ax,ay]；active? false
 *   children? 子节点数组
 *   label?   {text, size=24, color=[r,g,b], align?}  → cc.Label（系统字体）
 *   button?  true → cc.Button 组件（行为仍由代码按命名约定绑定）
 *
 * 用法：node tools/prefab-gen.cjs <spec.cjs 输出路径>
 *   spec.cjs = module.exports = { out: 'app/assets/bundles/ui/prefabs/xxx', name: 'xxx', root: {...} }
 * 产物：<out>.prefab + <out>.prefab.meta（uuid 固定派生自路径，重复运行不变）
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const LAYER_UI2D = 33554432; // 1<<25

function uuidFrom(seed) {
  return crypto.createHash('sha1').update(seed).digest('hex').slice(0, 32).replace(
    /(.{8})(.{4})(.{4})(.{4})(.{12})/, '$1-$2-$3-$4-$5');
}

/** 压缩 uuid（3.x 脚本组件引用格式，纯引擎组件不需要，保留给未来） */
function compressUuid(u) { return u.replace(/-/g, ''); }

class Builder {
  constructor(prefabUuid) { this.prefabUuid = prefabUuid; this.arr = null; }

  vec3(x, y, z = 0) { return { __type__: 'cc.Vec3', x, y, z }; }
  quat() { return { __type__: 'cc.Quat', x: 0, y: 0, z: 0, w: 1 }; }
  color(r, g, b, a = 255) { return { __type__: 'cc.Color', r, g, b, a }; }

  /** 把节点树铺进数组，返回根 __id__ */
  addTree(spec, parentRef) {
    const node = {
      __type__: 'cc.Node', _name: spec.name, _objFlags: 0,
      _parent: parentRef, _children: [], _active: spec.active !== false,
      _components: [], _prefab: null,
      _lpos: this.vec3(spec.x || 0, spec.y || 0),
      _lrot: this.quat(), _lscale: this.vec3(1, 1, 1),
      _layer: LAYER_UI2D, _euler: this.vec3(0, 0, 0), _id: '',
    };
    const nodeId = this.push(node);
    node._prefab = { __id__: this.pushPrefabInfo(nodeId) };

    const [ax, ay] = spec.anchor || [0.5, 0.5];
    const ut = {
      __type__: 'cc.UITransform', _name: '', _objFlags: 0, node: { __id__: nodeId },
      _enabled: true, __prefab: null, _priority: 0,
      _contentSize: { __type__: 'cc.Size', width: spec.w || 0, height: spec.h || 0 },
      _anchorPoint: { __type__: 'cc.Vec2', x: ax, y: ay }, _id: '',
    };
    node._components.push({ __id__: this.pushComp(ut, nodeId) });

    if (spec.label) {
      const [r, g, b] = spec.label.color || [236, 236, 236];
      const lb = {
        __type__: 'cc.Label', _name: '', _objFlags: 0, node: { __id__: nodeId },
        _enabled: true, __prefab: null,
        _color: this.color(r, g, b), _content: '', _isStringLazy: false,
        _string: String(spec.label.text ?? ''),
        _horizontalAlign: spec.label.align === 'left' ? 0 : (spec.label.align === 'right' ? 2 : 1),
        _verticalAlign: 1, _actualFontSize: 0, _fontSize: spec.label.size || 24,
        _fontFamily: 'Arial', _lineHeight: (spec.label.size || 24) * 1.35,
        _overflow: spec.label.overflow || 0, _enableWrapText: true,
        _fontAsset: null, _isSystemFontUsed: true, _isItalic: false, _isBold: false,
        _isUnderline: false, _underlineHeight: 2, _cacheMode: 0,
        _id: '',
      };
      node._components.push({ __id__: this.pushComp(lb, nodeId) });
    }
    if (spec.button) {
      const bt = {
        __type__: 'cc.Button', _name: '', _objFlags: 0, node: { __id__: nodeId },
        _enabled: true, __prefab: null, interactable: true, transition: 0,
        _N$target: null, _N$normalColor: this.color(214, 214, 214),
        hoverColor: this.color(255, 255, 255), pressedColor: this.color(211, 211, 211),
        disabledColor: this.color(124, 124, 124), colorSprite: null,
        _N$pressedSprite: null, _N$hoverSprite: null, _N$disabledSprite: null,
        _N$target: null, _N$duration: 0.1, zoomScale: 1.1, clickEvents: [],
        _id: '',
      };
      node._components.push({ __id__: this.pushComp(bt, nodeId) });
    }

    for (const c of spec.children || []) {
      node._children.push({ __id__: this.addTree(c, { __id__: nodeId }) });
    }
    return nodeId;
  }

  /** 组件推入并补 __prefab → cc.CompPrefabInfo */
  pushComp(comp, nodeId) {
    const id = this.push(comp);
    const cpi = { __type__: 'cc.CompPrefabInfo', fileId: this.randFileId() };
    comp.__prefab = { __id__: this.push(cpi) };
    void nodeId;
    return id;
  }

  pushPrefabInfo(rootId) {
    return this.push({
      __type__: 'cc.PrefabInfo', root: { __id__: rootId },
      asset: { __uuid__: this.prefabUuid }, fileId: this.randFileId(),
    });
  }

  randFileId() {
    return crypto.randomBytes(15).toString('base64').replace(/\+/g, 'A').replace(/\//g, 'B');
  }

  push(obj) { this.arr.push(obj); return this.arr.length - 1; }

  build(spec) {
    this.arr = [];
    const prefabUuid = uuidFrom(spec.out);
    this.prefabUuid = prefabUuid;
    this.arr.push({
      __type__: 'cc.Prefab', _name: spec.name, _objFlags: 0, _native: '',
      data: null, optimizationPolicy: 0, asyncLoadAssets: false, persistent: false,
    });
    const rootId = this.addTree(spec.root, null);
    this.arr[0].data = { __id__: rootId };
    return { json: this.arr, uuid: prefabUuid };
  }
}

function main() {
  const specPath = process.argv[2];
  if (!specPath) { console.error('用法: node tools/prefab-gen.cjs <spec.cjs>'); process.exit(2); }
  const spec = require(path.resolve(specPath));
  const root = path.resolve(__dirname, '..');
  const outPath = path.join(root, spec.out + '.prefab');
  const metaPath = outPath + '.meta';
  const b = new Builder();
  const { json, uuid } = b.build(spec);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, JSON.stringify(json, null, 2).replace(/\n/g, '\r\n'));
  const meta = {
    ver: '1.1.0', importer: 'prefab', imported: true, uuid,
    files: ['.json'], subMetas: {}, userData: {},
  };
  fs.writeFileSync(metaPath, JSON.stringify(meta, null, 2).replace(/\n/g, '\r\n'));
  console.log(`prefab-gen: ${spec.out}.prefab (${json.length} 对象, uuid=${uuid})`);
}
main();
