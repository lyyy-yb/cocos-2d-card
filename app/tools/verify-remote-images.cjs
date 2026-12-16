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
    // 同时核对本次 Creator 构建，避免拿旧派生包的全绿结果验收新代码和新图。
    const source = path.join(build, 'wechatgame');
    const remote = path.join(build, 'wechatgame-remote');
    const rows = manifest.trim().split('\n');
    const removed = new Set();
    for (const line of rows) {
        const [expected, key] = line.split('  ');
        assert(/^subpackages\/[\w-]+\/native\/[\w./@-]+\.(png|jpe?g|webp)$/i.test(key) && !key.includes('..'));
        assert.equal(hash(fs.readFileSync(path.join(source, key))), expected, '分包图片已变化，请重新拆包 ' + key);
        assert(!fs.existsSync(path.join(remote, key)), '派生包仍含远程图片 ' + key);
        removed.add(key);
    }
    for (const file of fs.readdirSync(source, { recursive: true, withFileTypes: true })) {
        if (!file.isFile()) continue;
        const local = path.join(file.parentPath, file.name);
        const key = path.relative(source, local).split(path.sep).join('/');
        if (removed.has(key)) continue;
        if (key === 'game.js') {
            const marker = "require('./engine-adapter');";
            const { installImages } = require('./pack-remote-images.cjs');
            const expected = fs.readFileSync(local, 'utf8').replace(marker, () =>
                marker + '\n        /* sgcity remote images */ (' + installImages.toString() + ")(cc, '" + base + "');");
            assert(entry === expected, '启动脚本与当前构建不一致，请重新拆包');
        } else {
            assert.equal(hash(fs.readFileSync(path.join(remote, key))), hash(fs.readFileSync(local)),
                '派生包与本次构建不一致 ' + key);
        }
    }
    console.log('完整包、派生包及图片清单一致');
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
