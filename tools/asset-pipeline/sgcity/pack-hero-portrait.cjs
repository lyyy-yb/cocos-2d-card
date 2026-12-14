const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const sharp = require('sharp');

// 从两段式出图的 A 段按业务 ID 打包。保留既有特写和已审肖像，重复运行不覆盖。
const root = path.resolve(__dirname, '../../..');
const role = path.join(root, 'app/assets/bundles/role');
const read = file => fs.readFileSync(path.join(role, file), 'utf8');
const heroes = require(path.join(root, 'shared-config/sgcity/hero.json'));
// 离线工具依赖 sharp 0.35.6。传入 stage5/portrait 目录，不依赖运行时网络。
const source = process.argv[2];
const corrected = new Set(['H070', 'H071', 'H136', 'H177']);
function meta(template, key) {
    const raw = read(template);
    const id = createHash('sha256').update('sg-portrait:' + key).digest('hex').slice(0, 32);
    const uuid = id.replace(/^(.{8})(.{4}).(.{3}).(.{3})(.{12})$/, '$1-$2-4$3-a$4-$5');
    return raw.replaceAll(JSON.parse(raw).uuid, uuid).replaceAll('"detail"', '"portrait"');
}
async function run() {
    let count = 0, total = 0;
    for (const {id, artId} of heroes) {
        const folder = path.join(role, id);
        const target = path.join(folder, 'portrait.jpg');
        if (fs.existsSync(target) || fs.existsSync(path.join(role, String(artId), 'detail.jpg'))) continue;
        if (corrected.has(id)) throw Error('原稿形象有误，请从版本库恢复已审肖像 ' + id);
        const input = sharp(path.join(source, id + '.png'));
        const { width, height } = await input.metadata();
        if (width !== height || width < 288) throw Error('非方形高清原稿 ' + id);
        const data = await input.resize(288, 288).jpeg({ quality: 74, mozjpeg: true }).toBuffer();
        fs.mkdirSync(folder, { recursive: true });
        if (!fs.existsSync(folder + '.meta')) fs.writeFileSync(folder + '.meta', meta('H004.meta', id));
        fs.writeFileSync(target + '.meta', meta('10001/detail.jpg.meta', id + '/portrait'));
        fs.writeFileSync(target, data);
        total += data.length;
        count++;
    }
    console.log({ count, total });
}
run().catch(e => { console.error(e); process.exitCode = 1; });
