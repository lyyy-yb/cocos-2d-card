// 把《三国模拟城池》的内容配置同步进包：shared-config/sgcity/*.json → assets/resources/config/sgcity/。
//
// 配置的唯一来源是仓库根的 shared-config/sgcity（改造计划 §5.1）；客户端这份是构建产物，不进 git
// （见 .gitignore），每次构建前同步。手改 assets/resources/config 下的文件会被下次同步覆盖。
// 联网线的旧表（shared-config 根目录）不再进包；本工具也不再写服务端地址——单机版没有服务端。
const fs = require('fs');
const path = require('path');

const src = path.resolve(__dirname, '../../shared-config/sgcity');
const dst = path.resolve(__dirname, '../assets/resources/config/sgcity');
if (!fs.existsSync(src)) {
    console.log(`尚无 sgcity 配置目录（${src}），跳过同步`);
    process.exit(0);
}
fs.mkdirSync(dst, { recursive: true });
const files = fs.readdirSync(src).filter((f) => f.endsWith('.json')).sort();
for (const f of files) {
    if (f === 'towerFloor.json') {
        // 1500 层塔数据较大，进 config 分包而不是主包 resources。
        continue;
    }
    fs.copyFileSync(path.join(src, f), path.join(dst, f));
}

const bundleDst = path.resolve(__dirname, '../assets/bundles/config/sgcity');
fs.mkdirSync(bundleDst, { recursive: true });
fs.copyFileSync(path.join(src, 'towerFloor.json'), path.join(bundleDst, 'towerFloor.json'));
console.log(`已同步 ${files.length - 1} 个小配置文件到 ${dst}，towerFloor.json 到 config 分包`);

// term.json 是 zh-CN 枚举显示映射，随其他小表一起进主包配置目录。
