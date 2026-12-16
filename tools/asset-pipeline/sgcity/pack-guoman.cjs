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

// 这几张是人工审过的肖像，两段式重画也不能覆盖（见 pack-hero-portrait.cjs）。
const corrected = new Set(['H070', 'H071', 'H136', 'H177']);

function flag(name) {
    const hit = process.argv.find(a => a.startsWith('--' + name + '='));
    return hit ? hit.slice(name.length + 3) : '';
}

// --only=H003,H009 只处理这些人；--detail-target=remote 把高清大图写去远程目录，不进包。
const only = flag('only').split(',').filter(Boolean);
// --replace-faces=H070,H071 让位给新高清脸：已审肖像默认不覆盖，这里点名的人基础画像一并换成新脸。
const replaceFaces = new Set(flag('replace-faces').split(',').filter(Boolean));
const detailTarget = flag('detail-target') || 'bundle';
const remoteDir = path.resolve(flag('remote-dir') || path.join(__dirname, '../../../app/build/hd-src'));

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
    const skipped = [];
    for (const {file, id, name, artId, face, retouched} of rows) {
        if (only.length && !only.includes(id)) continue;
        const hero = heroes.find(h => h.id === id);
        if (!hero || hero.name !== name || String(hero.artId) !== artId) throw Error(id);
        const img = sharp(path.join(source, retouched?.output || file));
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
        if (corrected.has(id) && !replaceFaces.has(id)) skipped.push(name + '（已审肖像，不覆盖基础画像）');
        output.push({ dir, slot, icon, detail, id, keepPortrait: corrected.has(id) && !replaceFaces.has(id) });
    }
    for (const { dir, slot, icon, detail, id, keepPortrait } of output) {
        if (!keepPortrait) save(dir, slot, icon);
        // 让位的人还要换掉小头像，否则列表页会继续挂着旧脸。
        if (replaceFaces.has(id) && slot === 'portrait' && fs.existsSync(path.join(role, id, 'icon.jpg.meta'))) {
            save(id, 'icon', icon);
        }
        if (detailTarget === 'remote') {
            const target = path.join(remoteDir, 'role', id, 'detail.jpg');
            fs.mkdirSync(path.dirname(target), { recursive: true });
            fs.writeFileSync(target, detail);
        } else {
            save(dir, 'detail', detail);
        }
    }
    for (const note of skipped) console.log('保留已审肖像', note);
    console.log('装包武将', output.length, '总字节', output.reduce((s, x) => s + x.icon.length + x.detail.length, 0));
    if (detailTarget === 'remote') console.log('高清已写远程目录', remoteDir);
}
pack().catch(e => { console.error(e); process.exitCode = 1; });
