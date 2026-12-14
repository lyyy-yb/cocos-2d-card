// 按包内清单逐文件核对远程高清立绘：地址能取到、字节数与 SHA-256 都对得上。
//
// 为什么不能只测首页：远程图错版或缺文件时，游戏里是「某人没图」而不是「报错」，
// 必须逐文件比对哈希才算验收。
//
// 用法：node tools/verify-remote-portraits.cjs
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const APP = path.resolve(__dirname, '..');
const MANIFEST = path.join(APP, 'assets', 'bundles', 'config', 'remote-portraits.json');

async function verify() {
    if (!fs.existsSync(MANIFEST)) throw Error('包内没有远程高清清单，先跑 npm run pack:remote-portraits');
    const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    const ids = Object.keys(manifest.entries);
    if (!ids.length) throw Error('清单里没有登记任何高清立绘');
    let bytes = 0;
    let failed = 0;
    for (const heroId of ids) {
        const entry = manifest.entries[heroId];
        const url = manifest.base + manifest.version + '/' + entry.path;
        try {
            const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
            if (res.status !== 200) throw Error('HTTP ' + res.status);
            const data = Buffer.from(await res.arrayBuffer());
            const hash = crypto.createHash('sha256').update(data).digest('hex');
            if (hash !== entry.sha256) throw Error('哈希不一致');
            if (data.length !== entry.bytes) throw Error('字节数不一致');
            bytes += data.length;
        } catch (err) {
            failed += 1;
            console.error('FAIL ' + heroId + ' ' + url + ' ' + err.message);
        }
    }
    if (failed) throw Error(failed + ' 个文件没通过');
    console.log(manifest.version + ' ' + ids.length + ' 张远程高清立绘校验通过，共 ' + bytes + ' 字节');
}

verify().then(() => process.exit(0), err => { console.error(err.message); process.exit(1); });
