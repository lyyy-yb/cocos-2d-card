#!/usr/bin/env node
/* checksum runner：实验室 fixtures + 现有跨语言对拍链。 */
'use strict';
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('url');
const { ROOT, saveReport, execCapture } = require('../lib/runner-utils.cjs');

const BATTLE = path.join(ROOT, 'lab/fixtures/battle');

async function main() {
  const { checksumHex } = await import(pathToFileURL(path.join(ROOT, 'app/assets/scripts/battle/BattleChecksum.ts')).href);
  const names = fs.readdirSync(BATTLE).filter((f) => f.endsWith('.json') && !f.startsWith('tampered-') && f !== 'source-info.json').sort();
  const cases = [];
  for (const name of names) {
    const f = JSON.parse(fs.readFileSync(path.join(BATTLE, name), 'utf8'));
    const local = checksumHex(f.events);
    cases.push({ fixture: name, battleId: f.battleId, events: f.events.length, expected: f.checksum, actual: local, ok: local === f.checksum });
  }
  // E1-3：真实服务端录制战报也纳入校验（与 synthetic fixtures 分开标注）
  const realDir = path.join(ROOT, 'lab/fixtures/real/battle');
  if (fs.existsSync(realDir)) {
    for (const name of fs.readdirSync(realDir).filter((f) => f.endsWith('.json')).sort()) {
      const f = JSON.parse(fs.readFileSync(path.join(realDir, name), 'utf8'));
      const local = checksumHex(f.events);
      cases.push({
        fixture: `real/${name}`, battleId: f.battleId, events: f.events.length,
        expected: f.checksum, actual: local, ok: local === f.checksum, source: 'real-server',
      });
    }
  }
  // 用仓库内契约 fixtures，而不是要求先手工生成 serve/build/battle-report.json。
  const cross = execCapture(process.execPath, [
    'serve/tools/verify-checksum.mjs', 'doc/fixtures/battle-report-v1.json',
  ], ROOT);
  const result = {
    checkedAt: new Date().toISOString(),
    ok: cases.every((c) => c.ok) && cross.status === 0,
    cases,
    crossLanguage: {
      command: 'NODE_NO_WARNINGS=1 node serve/tools/verify-checksum.mjs serve/build/battle-report.json',
      status: cross.status,
      tail: cross.stdout.split('\n').slice(-2),
    },
    reproduce: 'node lab/runners/checksum/checksum-runner.cjs',
  };
  const file = saveReport('checksum', result);
  for (const c of cases) console.log(`[checksum] ${c.ok ? 'OK  ' : 'FAIL'} ${c.fixture} ${c.battleId}`);
  console.log(`[checksum] 跨语言对拍 status=${cross.status}`);
  console.log(`[checksum] 报告 ${file}`);
  if (!result.ok) process.exit(1);
}

main().catch((e) => { console.error('[checksum] FAIL', e); process.exit(1); });
