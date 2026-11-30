#!/usr/bin/env node
/* 波 4b Spine 肢体分层 PoC：路线 A「提示词直出四肢件」（关羽 10001）。 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const OUT = path.join(ROOT, 'doc', 'assets', 'spine-poc', '10001', 'prompt-route');
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STEPS = Number(process.env.H3_STEPS || 3);
const RETRIES = Number(process.env.H3_RETRIES || 1);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const STYLE = '中国三国题材国漫动画电影级角色立绘，精致描线，平涂上色配柔和渐变阴影，与关羽全身立绘同一画风。';
const PARTS = [
  { name: 'arm-l', text: '画面左侧一条完整手臂（关羽本人的左臂）：从肩膀、上臂、护肘、前臂到手掌与手指，墨绿战袍袖与金色龙纹护臂，手腕以下露出皮肤与手指。' },
  { name: 'arm-r', text: '画面右侧一条完整手臂（关羽本人的右臂）：从肩膀、上臂、护肘、前臂到手掌与手指，墨绿战袍袖与金色龙纹护臂，手腕以下露出皮肤与手指。' },
  { name: 'leg-l', text: '画面左侧一条完整腿（关羽本人的左腿）：从大腿、黑色裤、绿色金边护膝到靴子，脚底完整。' },
  { name: 'leg-r', text: '画面右侧一条完整腿（关羽本人的右腿）：从大腿、黑色裤、绿色金边护膝到靴子，脚底完整。' },
];
const NEG = '只画这一个部件，不要躯干、不要头、不要脸、不要武器、不要另一条肢体、不要背景、不要地面、不要投影、不要文字、不要水印、不要边框。纯白色背景，部件垂直居中完整入画。';

async function httpJson(url, opts) {
  const r = await fetch(url, opts);
  const text = await r.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* 留给报错 */ }
  if (!r.ok) throw new Error(`HTTP ${r.status} ${json ? JSON.stringify(json) : text.slice(0, 200)}`);
  return json;
}

async function generate(prompt, seed, dest) {
  for (let attempt = 0; attempt <= RETRIES; attempt++) {
    try {
      const j = await httpJson(`${BASE}/api/jobs`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode: 't2i', prompt, width: 768, height: 768,
          seed, steps: STEPS, generation_area: 'requested' }),
      });
      if (!j.id) throw new Error('no job id');
      const t0 = Date.now();
      for (;;) {
        const job = await httpJson(`${BASE}/api/jobs/${j.id}`);
        if (job.status === 'completed') break;
        if (job.status === 'failed' || job.status === 'interrupted') throw new Error(`job ${job.status}`);
        if (Date.now() - t0 > 600000) throw new Error('job timeout');
        await sleep(1000);
      }
      const job = await httpJson(`${BASE}/api/jobs/${j.id}`);
      const r = await fetch(`${BASE}${job.image_url}`);
      if (!r.ok) throw new Error('download HTTP ' + r.status);
      fs.writeFileSync(dest, Buffer.from(await r.arrayBuffer()));
      return Number(job.generation_seconds || 0);
    } catch (e) {
      console.error(`  [WARN] ${path.basename(dest)} 第 ${attempt + 1} 次失败：${e.message}`);
      if (attempt === RETRIES) throw e;
      await sleep(2000);
    }
  }
}

async function main() {
  const h = await httpJson(`${BASE}/api/health`);
  if (h.status !== 'ok' || !h.loaded) throw new Error('H3 未就绪');
  fs.mkdirSync(OUT, { recursive: true });
  const t0 = Date.now();
  let done = 0;
  let cursor = 0;
  async function worker(n) {
    while (cursor < PARTS.length) {
      const part = PARTS[cursor++];
      const dest = path.join(OUT, `${part.name}.png`);
      const prompt = `${STYLE}${part.text}${NEG}`;
      const secs = await generate(prompt, 1000100 + cursor, dest);
      console.log(`[w${n}][ok] ${part.name} ${(fs.statSync(dest).size / 1024).toFixed(0)}KB ${secs}s`);
      done++;
    }
  }
  await Promise.all([worker(1), worker(2)]);
  console.log(`[prompt-route] 完成 ${done}/4，耗时 ${((Date.now() - t0) / 60000).toFixed(1)} 分钟`);
}
main().catch((e) => { console.error('[FAIL] ' + e.message); process.exit(1); });
