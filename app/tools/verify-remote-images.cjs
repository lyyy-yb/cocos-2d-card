// 使用打包时的本地清单校验实际 HTTPS 响应，不能只测首页或 HEAD。
//
// 导出 verifyRemoteImages(options) 供统一检查与临时副本模拟共用：
//   buildDir     构建根目录（默认 app/build）
//   fetcher      async (url) => {status, contentType, bytes}，默认真实 HTTPS
//   logger       进度输出，默认 console.log
//   checkPayloads 是否同时核对 build/sgcity/<version> 的本地载荷（默认 true）。
//                本地载荷是回退时服务端要切回去的那一版，缺文件必须在上线前发现。
//   checkCurrentPayload 是否核对当前版本载荷（默认 true）；离线模拟公网取图时设 false。
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const assert = require('node:assert/strict');

const APP = path.resolve(__dirname, '..');
const DEFAULT_BUILD = path.join(APP, 'build');
const VERSION_RE = /https:\/\/yebinceshi\.top\/sgcity\/([a-f0-9]{16})\//;
const KEY_RE = /^subpackages\/[\w-]+\/native\/[\w./@-]+\.(png|jpe?g|webp)$/i;

function sha256(data) {
    return createHash('sha256').update(data).digest('hex');
}

function rel(root, file) {
    return path.relative(root, file).split(path.sep).join('/');
}

function mustRead(file, label) {
    try {
        return fs.readFileSync(file);
    } catch (err) {
        throw new Error('缺文件 ' + label + '：' + file);
    }
}

function assertKey(key) {
    if (!KEY_RE.test(key) || key.includes('..')) throw new Error('清单路径不合规 ' + key);
}

async function networkFetch(url) {
    const res = await fetch(url, { redirect: 'error', signal: AbortSignal.timeout(60000) });
    return {
        status: res.status,
        contentType: res.headers.get('content-type') || '',
        bytes: Buffer.from(await res.arrayBuffer()),
    };
}

function listPayloadVersions(buildDir) {
    const root = path.join(buildDir, 'sgcity');
    if (!fs.existsSync(root)) return [];
    return fs.readdirSync(root)
        .filter(name => /^[a-f0-9]{16}$/.test(name) && fs.existsSync(path.join(root, name, 'SHA256SUMS')))
        .sort();
}

/** 本地上传载荷自检：清单哈希、每个文件的存在与哈希。旧版本也要过，否则不能安全回退。 */
function verifyPayloadDir(buildDir, version) {
    const dir = path.join(buildDir, 'sgcity', version);
    const manifestPath = path.join(dir, 'SHA256SUMS');
    const manifest = mustRead(manifestPath, 'SHA256SUMS ' + version).toString('utf8');
    if (sha256(manifest).slice(0, 16) !== version) {
        throw new Error('版本记录不一致 ' + version + '：清单哈希对不上');
    }
    const rows = manifest.trim().split('\n');
    for (const line of rows) {
        const [expected, key] = line.split('  ');
        assertKey(key);
        const file = path.join(dir, key);
        if (!fs.existsSync(file)) throw new Error('缺图 ' + key + '：本地载荷 ' + rel(buildDir, file) + ' 不存在');
        if (sha256(fs.readFileSync(file)) !== expected) throw new Error('哈希不一致 ' + key + '：本地载荷 ' + rel(buildDir, file));
    }
    return { version, count: rows.length, dir };
}

function readRemoteVersion(buildDir) {
    const entry = mustRead(path.join(buildDir, 'wechatgame-remote', 'game.js'), '派生包 game.js').toString('utf8');
    const match = entry.match(VERSION_RE);
    if (!match) throw new Error('找不到微信包中的远程图片版本（派生包 game.js）');
    return { base: match[0], version: match[1], entry };
}

async function fetchImage(key, base, fetcher, log) {
    const url = base + key;
    for (let attempt = 1; attempt <= 3; attempt++) {
        try {
            const res = await fetcher(url);
            if (!res || res.status !== 200) {
                const err = new Error('缺图 ' + key + '：HTTP ' + (res ? res.status : '无响应') + ' ' + url);
                err.permanent = true;
                throw err;
            }
            if (res.contentType && !res.contentType.startsWith('image/')) {
                const err = new Error('非图片 ' + key + '：' + res.contentType + ' ' + url);
                err.permanent = true;
                throw err;
            }
            return res.bytes;
        } catch (err) {
            if (err.permanent || attempt === 3) throw err;
            log('重试', key, err.message);
        }
    }
}

/**
 * 校验完整包、派生包、本地载荷与公网图片四项一致。任何失败都带具体文件键。
 * 纯逻辑：网络请求由 fetcher 注入，临时副本模拟时传离线实现。
 */
async function verifyRemoteImages(options = {}) {
    const buildDir = options.buildDir || DEFAULT_BUILD;
    const fetcher = options.fetcher || networkFetch;
    const log = options.logger || console.log;
    const checkPayloads = options.checkPayloads !== false;
    const source = path.join(buildDir, 'wechatgame');
    const remote = path.join(buildDir, 'wechatgame-remote');
    const { base, version, entry } = readRemoteVersion(buildDir);

    if (checkPayloads) {
        const versions = listPayloadVersions(buildDir);
        for (const v of versions) verifyPayloadDir(buildDir, v);
        log('本地载荷 ' + versions.length + ' 版完整（含旧版，可回退）');
    }
    const manifestPath = path.join(buildDir, 'sgcity', version, 'SHA256SUMS');
    const manifest = mustRead(manifestPath, 'SHA256SUMS ' + version).toString('utf8');
    const payload = options.checkCurrentPayload === false
        ? { version, count: manifest.trim().split('\n').length, dir: path.dirname(manifestPath) }
        : verifyPayloadDir(buildDir, version);
    const rows = manifest.trim().split('\n').map(line => {
        const [expected, key] = line.split('  ');
        assertKey(key);
        return { expected, key };
    });

    const removed = new Set();
    for (const { expected, key } of rows) {
        assert.equal(sha256(mustRead(path.join(source, key), key)), expected, '分包图片已变化，请重新拆包 ' + key);
        if (fs.existsSync(path.join(remote, key))) throw new Error('派生包仍含远程图片 ' + key);
        removed.add(key);
    }
    for (const file of fs.readdirSync(source, { recursive: true, withFileTypes: true })) {
        if (!file.isFile()) continue;
        const local = path.join(file.parentPath, file.name);
        const key = rel(source, local);
        if (removed.has(key)) continue;
        const remoteFile = path.join(remote, key);
        if (!fs.existsSync(remoteFile)) throw new Error('派生包缺文件 ' + key);
        if (key === 'game.js') {
            const marker = "require('./engine-adapter');";
            const { installImages } = require('./pack-remote-images.cjs');
            const expected = fs.readFileSync(local, 'utf8').replace(marker, () =>
                marker + '\n        /* sgcity remote images */ (' + installImages.toString() + ")(cc, '" + base + "');");
            if (entry !== expected) throw new Error('启动脚本与当前构建不一致，请重新拆包 game.js');
        } else {
            assert.equal(sha256(mustRead(remoteFile, key)), sha256(mustRead(local, key)),
                '派生包与本次构建不一致 ' + key);
        }
    }
    log('完整包、派生包及图片清单一致');

    let size = 0;
    const queue = [...rows];
    async function worker() {
        while (queue.length) {
            const { expected, key } = queue.pop();
            const bytes = await fetchImage(key, base, fetcher, log);
            assert.equal(sha256(bytes), expected, '哈希不一致 ' + key);
            size += bytes.length;
            if (queue.length && queue.length % 100 === 0) log('待分配', queue.length);
        }
    }
    await Promise.all(Array.from({ length: 4 }, worker));
    log(version, rows.length, '张远程图片校验通过，共', size, '字节');
    return { version, count: rows.length, bytes: size, payload };
}

if (require.main === module) {
    verifyRemoteImages({}).then(
        () => process.exit(0),
        err => { console.error(err.message || err); process.exit(1); },
    );
}
module.exports = {
    verifyRemoteImages, verifyPayloadDir, listPayloadVersions, readRemoteVersion, networkFetch, sha256,
};
