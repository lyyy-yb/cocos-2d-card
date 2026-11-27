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
// 服务端/热更地址随包写入（不是数值配置，不进 shared-config）：
// web 预览默认本机；真机包要填电脑的局域网地址，例如 SG_SERVER_URL=http://192.168.1.47:8080
// 热更根地址可用 SG_HOTUPDATE_URL 覆盖；缺省本地 CDN，失败时 Boot 只降级继续。
const serverUrl = process.env.SG_SERVER_URL || 'http://127.0.0.1:8080';
const wsUrl = process.env.SG_WS_URL || 'ws://127.0.0.1:8080/ws';
const hotupdateUrl = process.env.SG_HOTUPDATE_URL || 'http://127.0.0.1:8090/';
fs.writeFileSync(path.join(dst, 'client.json'), JSON.stringify({ serverUrl, wsUrl, hotupdateUrl }, null, 2) + '\n');
const v = JSON.parse(fs.readFileSync(path.join(src, 'version.json'), 'utf8'));
console.log(`已同步 ${TABLES.length} 张表到 ${dst}（configVersion=${v.configVersion}，serverUrl=${serverUrl}，wsUrl=${wsUrl}，hotupdateUrl=${hotupdateUrl}）`);
