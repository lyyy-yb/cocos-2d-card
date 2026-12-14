/** 离线装包。依赖 sharp 0.35.6。传入含已审竖版原稿的目录，按清单匹配武将与裁切位置。 */
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const sharp = require('sharp');
const rows = require('./guoman-portraits.json');
const heroes = require('../../../shared-config/sgcity/hero.json');
const role = path.resolve(__dirname, '../../../app/assets/bundles/role');
const source = process.argv[2];
const template = fs.readFileSync(path.join(role, '10001/detail.jpg.meta'), 'utf8');

function save(dir, slot, bytes) {
    const target = path.join(role, dir, slot + '.jpg');
    if (!fs.existsSync(target + '.meta')) {
        const meta = template.replaceAll(JSON.parse(template).uuid, crypto.randomUUID());
        fs.writeFileSync(target + '.meta', meta);
    }
    fs.writeFileSync(target, bytes);
}

// 在整包预算内尽量保留发丝、眼睛与盔甲的高光。
async function encode(img, maxBytes) {
    for (let quality = 86; quality >= 58; quality -= 4) {
        const bytes = await img.clone().jpeg({ quality, mozjpeg: true }).toBuffer();
        if (bytes.length <= maxBytes) return bytes;
    }
    throw Error('请检查图片预算与原稿噪点');
}
async function pack() {
    const output = [];
    for (const {file, id, name, artId, face} of rows) {
        const hero = heroes.find(h => h.id === id);
        if (!hero || hero.name !== name || String(hero.artId) !== artId) throw Error(id);
        const img = sharp(path.join(source, file));
        const {width, height} = await img.metadata();
        if (width < 512 || width * 3 !== height * 2) throw Error(file);
        const [x, y, side, base] = face;
        const size = Math.round(side * width / base);
        const left = Math.round((x - side / 2) * width / base);
        const top = Math.round((y - side / 2) * width / base);
        const square = img.clone().extract({left, top, width: size, height: size});
        const icon = await encode(square.resize(192, 192), 14500);
        const detail = await encode(img.resize(512, 768), 70000);
        const slot = fs.existsSync(path.join(role, id, 'portrait.jpg')) ? 'portrait' : 'icon';
        const dir = slot === 'portrait' ? id : artId;
        if (!fs.existsSync(path.join(role, dir, slot + '.jpg.meta'))) throw Error(name + ' 头像路径未登记');
        output.push({ dir, slot, icon, detail });
    }
    for (const { dir, slot, icon, detail } of output) {
        save(dir, slot, icon);
        save(dir, 'detail', detail);
    }
    console.log('装包武将', output.length, '总字节', output.reduce((s, x) => s+x.icon.length+x.detail.length, 0));
}
pack().catch(e => { console.error(e); process.exitCode = 1; });
