// 使用打包时的本地清单校验实际 HTTPS 响应，不能只测首页或 HEAD。
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

async function verify() {
    const build = path.resolve(__dirname, '../build');
    const entry = fs.readFileSync(path.join(build, 'wechatgame-remote/game.js'), 'utf8');
    const match = entry.match(/https:\/\/yebinceshi\.top\/sgcity\/([a-f0-9]{16})\//);
    assert(match, '找不到微信包中的远程图片版本');
    const [base, version] = match;
    const manifest = fs.readFileSync(path.join(build, 'sgcity', version, 'SHA256SUMS'), 'utf8');
    const hash = data => createHash('sha256').update(data).digest('hex');
    assert.equal(hash(manifest).slice(0, 16), version);
    const rows = manifest.trim().split('\n');
    let size = 0;
    async function worker() {
        while (rows.length) {
            const [expected, key] = rows.pop().split('  ');
            assert(key.startsWith('subpackages/') && !key.includes('..'));
            let bytes;
            for (let attempt = 1; attempt <= 3; attempt++) {
                try {
                    const res = await fetch(base + key, { redirect: 'error', signal: AbortSignal.timeout(60000) });
                    assert(res.status === 200 && res.headers.get('content-type')?.startsWith('image/'), key);
                    bytes = Buffer.from(await res.arrayBuffer());
                    break;
                } catch (err) {
                    if (attempt === 3 || err.code === 'ERR_ASSERTION') throw new Error(key, { cause: err });
                    console.warn('重试', key, err.message);
                }
            }
            assert.equal(hash(bytes), expected, key);
            size += bytes.length;
            if (rows.length && rows.length % 100 === 0) console.log('待分配', rows.length);
        }
    }
    const count = rows.length;
    await Promise.all(Array.from({ length: 4 }, worker));
    console.log(version, count, '张远程图片校验通过，共', size, '字节');
}
verify().then(() => process.exit(0), err => { console.error(err); process.exit(1); });
