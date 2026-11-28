#!/usr/bin/env node
/** 把资产管线产出的 manifest 同步进 config bundle，供客户端运行时读取（1b-4）。 */
const fs = require('fs');
const path = require('path');
const root = path.resolve(__dirname, '..');
const src = path.join(root, 'doc/assets/asset-manifest.json');
const dst = path.join(root, 'app/assets/bundles/config/asset-manifest.json');
if (!fs.existsSync(src)) {
    console.error(`缺 ${src}；先在资产线跑 build-manifest`);
    process.exit(1);
}
fs.copyFileSync(src, dst);
const a = JSON.parse(fs.readFileSync(src, 'utf8'));
const b = JSON.parse(fs.readFileSync(dst, 'utf8'));
if (a.version !== b.version) {
    throw new Error('sync check failed');
}
console.log(`asset-manifest → app/assets/bundles/config (${a.version})`);
