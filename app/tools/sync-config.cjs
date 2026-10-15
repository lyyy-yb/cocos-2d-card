// 把 shared-config 里客户端要用的表同步到 assets/resources/config/。
//
// 配置的唯一来源是仓库根的 shared-config（铁律 2）；客户端这份是构建产物，不进 git
// （见 .gitignore），每次构建前同步。手改 assets/resources/config 下的文件会被下次同步覆盖。
const fs = require('fs');
const path = require('path');

const TABLES = ['version', 'term', 'person', 'role', 'skill', 'chapter', 'stage'];
const src = path.resolve(__dirname, '../../shared-config');
const dst = path.resolve(__dirname, '../assets/resources/config');
fs.mkdirSync(dst, { recursive: true });
for (const t of TABLES) {
    fs.copyFileSync(path.join(src, `${t}.json`), path.join(dst, `${t}.json`));
}
const v = JSON.parse(fs.readFileSync(path.join(src, 'version.json'), 'utf8'));
console.log(`已同步 ${TABLES.length} 张表到 ${dst}（configVersion=${v.configVersion}）`);
