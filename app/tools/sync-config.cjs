// 把《三国模拟城池》的内容配置同步进包：shared-config/sgcity/*.json → resources/config/sgcity 与 bundles/config/sgcity。
//
// 配置的唯一来源是仓库根的 shared-config/sgcity（改造计划 §5.1）；客户端这份是构建产物，不进 git
// （见 .gitignore），每次构建前同步。手改 assets/resources/config 下的文件会被下次同步覆盖。
// 联网线的旧表（shared-config 根目录）不再进包；本工具也不再写服务端地址——单机版没有服务端。
const fs = require('fs');
const path = require('path');
const { packTowerTable } = require('./pack-tower-table.cjs');

const src = path.resolve(__dirname, '../../shared-config/sgcity');
const dst = path.resolve(__dirname, '../assets/resources/config/sgcity');
if (!fs.existsSync(src)) {
    console.log(`尚无 sgcity 配置目录（${src}），跳过同步`);
    process.exit(0);
}
fs.mkdirSync(dst, { recursive: true });
const files = fs.readdirSync(src).filter((f) => f.endsWith('.json')).sort();
const bundleDst = path.resolve(__dirname, '../assets/bundles/config/sgcity');
fs.mkdirSync(bundleDst, { recursive: true });
const bundled = ['towerFloor.json', 'equipment.json', 'skill.json', 'hero.json', 'map.json'];
for (const f of files) {
    const inBundle = bundled.includes(f);
    const output = path.join(inBundle ? bundleDst : dst, f);
    if (f === 'towerFloor.json') {
        const floors = JSON.parse(fs.readFileSync(path.join(src, f), 'utf8'));
        const packed = JSON.stringify(packTowerTable(floors));
        if (!fs.existsSync(output) || fs.readFileSync(output, 'utf8') !== packed) fs.writeFileSync(output, packed);
        console.log('试炼塔分包 ' + floors.length + ' 层，' + Buffer.byteLength(packed) + ' 字节');
    } else {
        fs.copyFileSync(path.join(src, f), output);
    }
    // 仅处理已迁移的派生表，避免旧工作树将同一张表打包两次。
    if (inBundle) {
        const old = path.join(dst, f);
        if (fs.existsSync(old + '.meta') && !fs.existsSync(output + '.meta')) {
            fs.renameSync(old + '.meta', output + '.meta');
        }
        fs.rmSync(old, { force: true });
    }
}
console.log(`同步配置 ${files.length} 张，config 分包包含 ${bundled.join('、')}`);
