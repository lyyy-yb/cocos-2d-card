#!/usr/bin/env node
/**
 * 资产管线一键入口。
 *
 * 用法：
 *   node tools/asset-pipeline/run-all.cjs [--force]
 *
 * <p>按顺序跑完：契约 → 占位图 → manifest → 体积报告 → 校验。
 *
 * <p><b>为什么要有它</b>：五步分开跑，评审时容易只跑其中几步，
 * 产出一份「图是新的、manifest 是旧的、体积报告是更旧的」的状态。
 * 一键跑完保证它们互相自洽——校验脚本检查的正是这种自洽。
 *
 * <p>失败即停：任何一步非 0 退出，后面几步就没意义了
 * （拿旧 manifest 去校验新图，只会报一堆假问题）。
 */

'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const here = __dirname;
const force = process.argv.includes('--force');

const STEPS = [
    // 名字表要先出：提示词里要写中文武将名，渲染器要靠它排名字。
    ['build-art-names.cjs', []],
    ['build-contract.cjs', []],
    // 出图走 Python 渲染器（art-render.py）。
    // 以前这里跑的是纯 Node 的 gen-placeholders.cjs，那套已经被 PIL 版取代，
    // 留着它反而危险：跑一次就把精细的灰模覆盖成纯色块。
    ['__py__', ['--mode', 'procedural']],
    ['build-manifest.cjs', []],
    ['size-report.cjs', []],
    ['validate-assets.cjs', []],
    // UI 框架层素材（ART-STYLE §7）：PIL 程序化渲染，可复现，零 AI。
    ['__ui_py__', ['--out', 'app/assets/bundles/ui/atlas']],
    ['validate-ui.cjs', []],
];

for (const [script, args] of STEPS) {
    console.log(`\n===== ${script} =====`);
    const isPy = script === '__py__';
    const isUiPy = script === '__ui_py__';
    // Windows 的 `python` 可能没装 PIL；WorkBuddy 的 Node 环境还会前置一个不带 PIL 的 Python。
    // 探测顺序：PY 环境变量 > py -c 的 sys.executable（真实解释器绝对路径）> py > python。
    // 用 sys.executable 而不是 `py` 本身：前者锁定到装了 PIL 的那一个，后者在 spawn 时
    // 可能按 PATH 解析到另一个解释器，出现「探测通过、执行失败」的假阳性。
    let pyCmd = process.env.PY;
    if (!pyCmd) {
        const probe = spawnSync('py', ['-c', 'import sys, PIL; print(sys.executable)'], { encoding: 'utf8' });
        if (probe.status === 0 && probe.stdout && probe.stdout.trim()) {
            pyCmd = probe.stdout.trim();
        } else {
            pyCmd = spawnSync('py', ['-c', 'import PIL'], { stdio: 'ignore' }).status === 0 ? 'py' : 'python';
        }
    }
    const res = isPy
        ? spawnSync(pyCmd, [path.join(here, 'art-render.py'), ...args], { stdio: 'inherit' })
        : isUiPy
        ? spawnSync(pyCmd, [path.join(here, 'ui-render.py'), ...args], { stdio: 'inherit' })
        : spawnSync(process.execPath, [path.join(here, script), ...args], { stdio: 'inherit' });
    if (res.status !== 0) {
        console.error(`\n[管线][FAIL] ${script} 退出码 ${res.status}，后续步骤不再执行。`);
        process.exit(res.status === null ? 1 : res.status);
    }
}

console.log('\n[管线][OK] 七步全部完成（含 UI 框架层素材）。');
