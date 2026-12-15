// 按批次把「出图 → 切基础画像进包 → 高清进远程目录 → 重出清单与上传载荷」连成一条流水线。
//
// 为什么要有这个：剩余高清立绘要按每批 8 人推进，人工一步步跑容易漏环节。
// 这里把四步串起来，每步都能单独重跑——原稿已存在就跳过，重复执行不会覆盖成品。
//
// 用法：node tools/asset-pipeline/sgcity/roll-guoman-batches.cjs <批次规格.json>
// 批次规格：[{"ids": ["H003", "H009"], "dir": "E:/.../guoman-b2-v1"}]
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const PIPE = __dirname;
const ROOT = path.resolve(PIPE, '../../..');
const APP = path.join(ROOT, 'app');

function run(cmd, args, cwd) {
    console.log('>', cmd, args.join(' '));
    const res = spawnSync(cmd, args, { cwd, stdio: 'inherit', shell: false });
    if (res.status !== 0) throw Error('步骤失败：' + cmd + ' ' + args.join(' '));
}

function roll() {
    const specPath = process.argv[2];
    if (!specPath) throw Error('用法：node roll-guoman-batches.cjs <批次规格.json>');
    const batches = JSON.parse(fs.readFileSync(specPath, 'utf8'));
    for (const batch of batches) {
        const ids = batch.ids;
        const dir = path.resolve(batch.dir);
        console.log('=== 批次 ' + ids.join(',') + ' ===');
        run(process.execPath, [path.join(PIPE, 'gen-guoman-local.cjs'), dir, ...ids], ROOT);
        run(process.execPath, [
            path.join(PIPE, 'pack-guoman.cjs'), dir,
            '--only=' + ids.join(','),
            '--detail-target=remote',
            '--remote-dir=' + path.join(APP, 'build', 'hd-src'),
        ], ROOT);
        run(process.execPath, [path.join(APP, 'tools', 'pack-remote-portraits.cjs'), path.join(APP, 'build', 'hd-src')], APP);
    }
}

try {
    roll();
} catch (e) {
    console.error(e.message);
    process.exitCode = 1;
}
