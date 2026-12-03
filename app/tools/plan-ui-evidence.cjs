// 打印真机/浏览器证据采集清单（不截图，只生成待办清单）。
//
// 用法：cd app && npm run check:evidence:plan > ../docs/evidence/testable-v1/L1-browser/plan.txt
// 实际截图仍要靠人按清单拍；这个脚本保证每页每状态不漏项。
const path = require('path');

const base = path.resolve(__dirname, '../../docs/evidence/testable-v1');
const pages = [
    ['UI-01', '城池主页'], ['UI-02', '酒馆'], ['UI-03', '编队'], ['UI-04', '武将详情'],
    ['UI-05', '工坊（含彩色专属）'], ['UI-06', '仓库与装备详情'], ['UI-07', '战斗'],
    ['UI-08', '战术'], ['UI-09', '探索'], ['UI-10', '试炼塔'], ['UI-11', '庄园与恢复'],
    ['UI-12', '任务与图鉴'], ['UI-13', '设置与存档'], ['UI-14', '通用反馈'], ['UI-15', '启动页'],
];
const states = ['正常', '空态', '末项', '条件不足', '成功', '失败', '弹层/安全区'];
const flows = ['W1', 'W2', 'W3', 'W4', 'W5', 'W6', 'W7'];

console.log('可测试版本证据采集清单');
console.log(`目录：${base}`);
console.log('\nL1-browser / L2-android / L2-ios 每页每状态各一张：');
for (const [id, name] of pages) {
    for (const state of states) console.log(`  ${id} ${name} ${state}`);
}
console.log('\n端到端流程（录屏或逐步记录）：');
for (const flow of flows) console.log(`  ${flow} 成功路径 + 失败路径`);
console.log('\nU-21 性能：战斗帧率采样 / 场景切换与首屏等待 / 连续战斗 10 分钟内存走势');
console.log('\n命名规则：日期_提交号_页面或流程编号_设备或环境.扩展名');
