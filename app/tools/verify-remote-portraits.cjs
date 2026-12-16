// 按包内清单逐文件核对远程高清立绘：地址能取到、字节数与 SHA-256 都对得上。
//
// 为什么不能只测首页：远程图错版或缺文件时，游戏里是「某人没图」而不是「报错」，
// 必须逐文件比对哈希才算验收。
//
// 导出 verifyRemotePortraits(options) 供统一检查与临时副本模拟共用：
//   manifestPath 客户端清单路径（默认 app/assets/bundles/config/remote-portraits.json）
//   fetcher      async (url) => {status, bytes}，默认真实 HTTPS
//   logger/errorLogger 进度与失败输出
//
// 用法：node tools/verify-remote-portraits.cjs
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const APP = path.resolve(__dirname, '..');
const MANIFEST = path.join(APP, 'assets', 'bundles', 'config', 'remote-portraits.json');

async function networkFetch(url) {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
    return { status: res.status, bytes: Buffer.from(await res.arrayBuffer()) };
}

async function verifyRemotePortraits(options = {}) {
    const manifestPath = options.manifestPath || MANIFEST;
    const fetcher = options.fetcher || networkFetch;
    const log = options.logger || console.log;
    const errorLog = options.errorLogger || console.error;
    if (!fs.existsSync(manifestPath)) throw Error('包内没有远程高清清单，先跑 npm run pack:remote-portraits');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    const ids = Object.keys(manifest.entries || {});
    if (!ids.length) throw Error('清单里没有登记任何高清立绘');
    let bytes = 0;
    const failed = [];
    for (const heroId of ids) {
        const entry = manifest.entries[heroId];
        const url = manifest.base + manifest.version + '/' + entry.path;
        try {
            const res = await fetcher(url);
            if (!res || res.status !== 200) throw Error('HTTP ' + (res ? res.status : '无响应'));
            const data = res.bytes;
            const hash = crypto.createHash('sha256').update(data).digest('hex');
            if (hash !== entry.sha256) throw Error('哈希不一致');
            if (data.length !== entry.bytes) throw Error('字节数不一致');
            bytes += data.length;
        } catch (err) {
            failed.push(heroId + ' ' + entry.path + '（' + err.message + '）');
            errorLog('FAIL ' + heroId + ' ' + url + ' ' + err.message);
        }
    }
    // 失败信息必须带到最终异常里：只打印日志的话，统一检查的上层只看到「N 个文件没通过」。
    if (failed.length) throw Error(failed.length + ' 个文件没通过：' + failed.join('；'));
    log(manifest.version + ' ' + ids.length + ' 张远程高清立绘校验通过，共 ' + bytes + ' 字节');
    return { version: manifest.version, count: ids.length, bytes };
}

if (require.main === module) {
    verifyRemotePortraits({}).then(
        () => process.exit(0),
        err => { console.error(err.message || err); process.exit(1); },
    );
}
module.exports = { verifyRemotePortraits, networkFetch };
