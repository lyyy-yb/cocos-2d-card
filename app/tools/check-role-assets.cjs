#!/usr/bin/env node
/**
 * 武将素材映射清点（F06）的入口。
 *
 * 用法：cd app && npm run check:role-assets
 *
 * 为什么用 Vitest 跑而不是纯 Node 脚本：取材规则在 app/assets/scripts/core/RoleAssets.ts，
 * 是 TypeScript 且按 Cocos 的写法省略扩展名导入（'./AssetPaths'），
 * Node 的 ESM 解析器认不了这种写法。测试跑在 Vitest 里，导入解析与 Cocos 一致，
 * 清点用的就是运行时那份规则，不会各写一份。
 *
 * 真正的清点与断言在 tests/sg-role-assets.test.ts，顺带把清单写到
 * doc/assets/role-asset-inventory.md。
 */
'use strict';

const { spawnSync } = require('child_process');
const path = require('path');

const app = path.resolve(__dirname, '..');
const result = spawnSync(
    process.platform === 'win32' ? 'npx.cmd' : 'npx',
    ['vitest', 'run', 'tests/sg-role-assets.test.ts'],
    { cwd: app, stdio: 'inherit', shell: process.platform === 'win32' },
);
process.exit(result.status ?? 2);
