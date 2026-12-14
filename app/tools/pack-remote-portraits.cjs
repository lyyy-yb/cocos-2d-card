// 把高清立绘登记成远程清单，并产出可上传的服务器目录。
//
// 为什么：大图全进包会顶破 20MB 整包预算（实测 144 张就 +7.5MB），
// 所以高清只上服务器，包内留 192×192 基础画像；运行时先取远程，失败落回本地。
//
// 用法：node tools/pack-remote-portraits.cjs [高清目录]
// 高清目录结构：role/<武将 id>/detail.jpg
// 目录默认取环境变量 SGCITY_HD_DIR，其次 app/build/hd-src。
//
// 产出：
//   1) app/assets/bundles/config/remote-portraits.json  客户端清单（进包，很小）
//   2) app/build/sgcity-hd/<版本号>/... + SHA256SUMS    上传载荷
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const APP = path.resolve(__dirname, '..');
const OUT = path.join(APP, 'assets', 'bundles', 'config', 'remote-portraits.json');
const OUT_META = OUT + '.meta';
const PAYLOAD_ROOT = path.join(APP, 'build', 'sgcity-hd');
const BASE = 'https://yebinceshi.top/sgcity/';

function sha256(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function collect(srcDir) {
    const roleDir = path.join(srcDir, 'role');
    if (!fs.existsSync(roleDir)) throw Error('高清目录里没有 role/ 子目录：' + srcDir);
    const rows = [];
    for (const heroId of fs.readdirSync(roleDir).sort()) {
        const file = path.join(roleDir, heroId, 'detail.jpg');
        if (!fs.existsSync(file)) continue;
        rows.push({
            heroId,
            path: 'role/' + heroId + '/detail.jpg',
            sha256: sha256(file),
            bytes: fs.statSync(file).size,
            file,
        });
    }
    if (!rows.length) throw Error('高清目录里没有 detail.jpg：' + srcDir);
    return rows;
}

function pack() {
    const srcDir = path.resolve(process.argv[2] || process.env.SGCITY_HD_DIR || path.join(APP, 'build', 'hd-src'));
    const rows = collect(srcDir);
    const manifestText = rows.map(r => r.sha256 + '  ' + r.path + '\n').join('');
    const version = crypto.createHash('sha256').update(manifestText).digest('hex').slice(0, 16);

    const folder = path.join(PAYLOAD_ROOT, version);
    for (const row of rows) {
        const target = path.join(folder, row.path);
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.copyFileSync(row.file, target);
    }
    fs.writeFileSync(path.join(folder, 'SHA256SUMS'), manifestText);

    const manifest = {
        version,
        base: BASE,
        entries: Object.fromEntries(rows.map(r => [r.heroId, { path: r.path, sha256: r.sha256, bytes: r.bytes }])),
    };
    fs.writeFileSync(OUT, JSON.stringify(manifest, null, 2) + '\n');
    if (!fs.existsSync(OUT_META)) {
        const template = fs.readFileSync(path.join(APP, 'assets', 'bundles', 'config', 'asset-manifest.json.meta'), 'utf8');
        const meta = JSON.parse(template);
        meta.uuid = crypto.randomUUID();
        fs.writeFileSync(OUT_META, JSON.stringify(meta, null, 2) + '\n');
    }
    const bytes = rows.reduce((sum, r) => sum + r.bytes, 0);
    console.log('远程高清 ' + rows.length + ' 人 / ' + bytes + ' 字节');
    console.log('清单 ' + OUT);
    console.log('上传 ' + folder + ' → ' + BASE + version + '/');
}

if (require.main === module) {
    try {
        pack();
    } catch (e) {
        console.error(e.message);
        process.exitCode = 1;
    }
}
module.exports = { collect };
