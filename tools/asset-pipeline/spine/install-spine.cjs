#!/usr/bin/env node
/* 波 4 Spine 量产：把 doc/assets/spine/<roleId> 产物装入 Creator bundle，
 * 生成 3.8.8 导入器 meta，并刷新 art-registry 的 sha256 登记。
 *
 * 用法：node tools/asset-pipeline/spine/install-spine.cjs <roleId>...
 *
 * 注意：json + atlas 同名导入会产生两个 uuid（cc.Asset / sp.SkeletonData），
 * 带 type 的加载会静默挂死——运行时加载方式见 SpineDemo.ts，本脚本只负责资产落地。
 */
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const SRC_ROOT = path.join(ROOT, 'doc', 'assets', 'spine');
const BUNDLE = path.join(ROOT, 'app', 'assets', 'bundles', 'spine-demo');
const REGISTRY = path.join(ROOT, 'doc', 'assets', 'art-registry.json');

const PIECES = ['lower', 'torso', 'head', 'weapon'];

function uuidFor(roleId, file) {
  const hex = crypto.createHash('sha256')
    .update(`spine-v4:${roleId}:${file}`).digest('hex').slice(0, 32);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
function writeJson(file, obj) {
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}
function copyFile(src, dest) {
  fs.copyFileSync(src, dest);
}

function installRole(roleId) {
  const srcDir = path.join(SRC_ROOT, roleId);
  const piecesDir = path.join(SRC_ROOT, 'pieces', roleId);
  const destDir = path.join(BUNDLE, roleId);
  fs.mkdirSync(destDir, { recursive: true });

  const dirMeta = path.join(BUNDLE, `${roleId}.meta`);
  if (!fs.existsSync(dirMeta)) {
    writeJson(dirMeta, {
      ver: '1.2.0', importer: 'directory', imported: true,
      uuid: uuidFor(roleId, '.dir'), files: [], subMetas: {}, userData: {},
    });
  }

  for (const piece of PIECES) {
    const png = piece + '.png';
    copyFile(path.join(piecesDir, png), path.join(destDir, png));
    const metaFile = path.join(destDir, png + '.meta');
    if (!fs.existsSync(metaFile)) {
      const uuid = uuidFor(roleId, png);
      writeJson(metaFile, {
        ver: '1.0.27', importer: 'image', imported: true, uuid,
        files: ['.json', '.png'],
        subMetas: {
          '6c48a': {
            importer: 'texture', uuid: uuid + '@6c48a', displayName: piece,
            id: '6c48a', name: 'texture',
            userData: {
              wrapModeS: 'repeat', wrapModeT: 'repeat', minfilter: 'linear',
              magfilter: 'linear', mipfilter: 'none', anisotropy: 0, isUuid: true,
              imageUuidOrDatabaseUri: uuid, visible: false,
            },
            ver: '1.0.22', imported: true, files: ['.json'], subMetas: {},
          },
        },
        userData: { type: 'texture', fixAlphaTransparencyArtifacts: false,
          hasAlpha: true, redirect: uuid + '@6c48a' },
      });
    }
  }

  for (const ext of ['json', 'atlas']) {
    copyFile(path.join(srcDir, `skeleton.${ext}`), path.join(destDir, `skeleton.${ext}`));
  }
  const jsonUuid = uuidFor(roleId, 'skeleton.json.meta');
  const atlasUuid = uuidFor(roleId, 'skeleton.atlas.meta');
  const jsonMeta = path.join(destDir, 'skeleton.json.meta');
  if (!fs.existsSync(jsonMeta)) {
    writeJson(jsonMeta, {
      ver: '1.2.7', importer: 'spine-data', imported: true, uuid: jsonUuid,
      files: ['.json'], subMetas: {}, userData: { atlasUuid },
    });
  }
  // 已存在时也要保证 atlasUuid 指向本角色的 atlas（防止复用模板 meta 串号）
  const jm = JSON.parse(fs.readFileSync(jsonMeta, 'utf8'));
  if (jm.userData && jm.userData.atlasUuid !== atlasUuid) {
    jm.userData.atlasUuid = atlasUuid;
    writeJson(jsonMeta, jm);
  }
  const atlasMeta = path.join(destDir, 'skeleton.atlas.meta');
  if (!fs.existsSync(atlasMeta)) {
    writeJson(atlasMeta, {
      ver: '1.0.0', importer: '*', imported: true, uuid: atlasUuid,
      files: ['.atlas', '.json'], subMetas: {}, userData: {},
    });
  }
  console.log(`[install] spine-demo/${roleId} 6 资产 + 7 meta 就绪`);
}

function refreshRegistry() {
  const reg = JSON.parse(fs.readFileSync(REGISTRY, 'utf8'));
  const hash = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  let added = 0; let updated = 0;
  for (const roleId of fs.readdirSync(BUNDLE).filter((n) => /^\d+$/.test(n))) {
    for (const name of fs.readdirSync(path.join(BUNDLE, roleId))) {
      if (!/\.(png|json|atlas)$/.test(name) || name.endsWith('.meta')) continue;
      const rel = `spine-demo/${roleId}/${name}`;
      const sha = hash(path.join(BUNDLE, roleId, name));
      if (!reg.files[rel]) added++;
      else if (reg.files[rel] !== sha) updated++;
      reg.files[rel] = sha;
      reg.fileSources[rel] = 'ai';
    }
  }
  fs.writeFileSync(REGISTRY, JSON.stringify(reg, null, 2) + '\n', 'utf8');
  console.log(`[registry] spine-demo 新增 ${added} 项，刷新 ${updated} 项 sha256`);
}

function main() {
  const ids = process.argv.slice(2).map(Number).filter(Boolean);
  if (!ids.length) { console.error('用法：node install-spine.cjs <roleId>...'); process.exit(2); }
  for (const id of ids) installRole(String(id));
  refreshRegistry();
}
main();
