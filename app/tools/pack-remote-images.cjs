// 在 Creator 完成微信适配之后改写原生图片 URL。业务配置和脚本始终来自本地包。
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

function installImages(cc, base) {
    cc.assetManager.transformPipeline.append(function (task) {
        task.output = task.input;
        for (const item of task.input) {
            const key = (item.url || '').replace(/^\.?\//, '');
            if (/^subpackages\/[\w-]+\/native\/[\w./@-]+\.(png|jpe?g|webp)$/i.test(key) && !key.includes('..')) {
                item.url = base + key;
                item.options.cacheEnabled = true;
            }
        }
    });
}

function pack() {
    const root = path.resolve(__dirname, '../build');
    const src = path.join(root, 'wechatgame');
    const out = path.join(root, 'wechatgame-remote');
    const images = fs.readdirSync(src, { recursive: true })
        .map(key => key.split(path.sep).join('/'))
        .filter(key => key.startsWith('subpackages/') && /\.(png|jpe?g|webp)$/i.test(key)).sort();
    assert(images.some(key => key.startsWith('subpackages/role/')), '缺少武将图片，请先完整构建微信包');
    const hash = data => crypto.createHash('sha256').update(data).digest('hex');
    const manifest = images.map(key => hash(fs.readFileSync(path.join(src, key))) + '  ' + key + '\n').join('');
    const version = hash(manifest).slice(0, 16);
    const base = 'https://yebinceshi.top/sgcity/' + version + '/';
    const folder = path.join(root, 'sgcity', version);
    const marker = "require('./engine-adapter');";
    const game = fs.readFileSync(path.join(src, 'game.js'), 'utf8');
    assert.equal(game.split(marker).length, 2, 'Creator 启动入口变更，停止拆包');
    let transform;
    installImages({ assetManager: { transformPipeline: { append: fn => { transform = fn; } } } }, base);
    const task = { input: [...images, 'logo.png', 'subpackages/config/native/a/data.json', base + images[0]]
        .map(url => ({ url, options: {} })) };
    transform(task);
    assert.deepEqual(task.output.map(item => item.url), [...images.map(key => base + key),
        'logo.png', 'subpackages/config/native/a/data.json', base + images[0]]);
    const excluded = new Set(images);
    // 只替换本工具生成的派生目录，保留原包和每一版服务端图片。
    if (fs.existsSync(out)) {
        assert.equal(fs.realpathSync(out), path.join(fs.realpathSync(root), 'wechatgame-remote'));
        assert(fs.readFileSync(path.join(out, 'game.js'), 'utf8').includes('/* sgcity remote images */'));
        fs.rmSync(out, { recursive: true });
    }
    fs.cpSync(src, out, { recursive: true, filter: file => !excluded.has(path.relative(src, file).split(path.sep).join('/')) });
    for (const key of images) {
        fs.mkdirSync(path.dirname(path.join(folder, key)), { recursive: true });
        fs.copyFileSync(path.join(src, key), path.join(folder, key));
    }
    fs.writeFileSync(path.join(folder, 'SHA256SUMS'), manifest);
    fs.writeFileSync(path.join(out, 'game.js'), game.replace(marker, () =>
        marker + '\n        /* sgcity remote images */ (' + installImages.toString() + ")(cc, '" + base + "');"));
    console.log(images.length, '张图片', folder, '→', base, '\n微信工程', out);
}
if (require.main === module) pack();
module.exports = { installImages };
