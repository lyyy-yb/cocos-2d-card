#!/usr/bin/env node
/* 波 4 Spine 量产：整图（全身 A-pose + 武器商品图）出图入口。
 *
 * 用法：
 *   node gen-spine-wholes.cjs <roleId>...            # 用显式视觉签名（样品角色）
 *   node gen-spine-wholes.cjs --from-prompts <ids>   # 从 art-prompts/roles 派生提示词（30 将量产）
 *   --concurrency N（默认 2）控制 H3 并发；已有文件默认跳过，--force 重出。
 *
 * 输入：本地 H3-Image（默认 http://127.0.0.1:8633）
 * 输出：doc/assets/spine/wholes/<roleId>-full.png / <roleId>-weapon.png
 *
 * 为什么不用按件出图：H3 无法理解「只画部件」的指令（样品阶段 27 件全废）。
 * 整图白底 A-pose + cut-pieces.py 横切是当前唯一稳定路线，见 2c-spine-1 §4/§5。
 */
'use strict';
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const OUT_DIR = path.join(ROOT, 'doc', 'assets', 'spine', 'wholes');
const PROMPT_DIR = path.join(ROOT, 'doc', 'assets', 'art-prompts', 'roles');
const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STEPS = Number(process.env.H3_STEPS || 3);
const RETRIES = Number(process.env.H3_RETRIES || 2);
const POLL_MS = Number(process.env.H3_POLL_MS || 1000);
const JOB_TIMEOUT_MS = Number(process.env.H3_JOB_TIMEOUT_MS || 600000);
const argv = process.argv.slice(2);
const fromPrompts = argv.includes('--from-prompts');
const force = argv.includes('--force');
const concurrency = Math.max(1, Number(argv[argv.indexOf('--concurrency') + 1]) || 2);

/** 体型与角色视觉签名：与 ART-STYLE §5.2/§5.3、art-prompts/roles 同源（样品角色）。 */
const ROLES = {
  10001: { name: '关羽', look: '面如重枣、丹凤眼、二尺长髯；墨绿战袍金龙护心甲。', weapon: '青龙偃月刀，长柄大刀，刀身银亮' },
  10002: { name: '张飞', look: '黝黑面庞、豹头环眼、钢针络腮胡；黑铁兽面甲、黑盔红缨。', weapon: '丈八蛇矛，长柄蛇形枪矛，枪尖银亮' },
  10004: { name: '诸葛亮', look: '面如冠玉、三缕清须；纶巾、鹤氅飘逸，主色月白青碧。', weapon: '白羽扇，短柄羽扇，白色羽毛' },
  10007: { name: '司马懿', look: '高颧骨鹰钩鼻、灰白稀须；深紫官袍、黑色高冠。', weapon: '暗紫纹羽扇，短柄羽扇，紫黑羽毛' },
};

const STYLE = '中国三国题材国漫动画电影级角色立绘，精致国漫长篇动画质感，细腻清晰的描线，平涂上色配柔和渐变阴影，不要照片级写实、不要年画感、不要粗描边漫画感。';
const A_POSE = '单人全身站姿正面立绘，A-pose：双臂自然下垂并略向外展约 30 度，双腿分开与肩同宽，十指自然张开，头脚完整入画，脚底贴近画面下边缘。纯白色背景，无地面、无投影、无道具、无文字、无水印、无边框、无 UI。';
const WEAPON_BASE = '单个武器商品图，纯白背景，武器垂直居中、完整入画、无遮挡、无人物、无手、无文字、无水印、无边框。';

/** 从波 3b 角色提示词里抽出视觉签名与标志性兵器，避免量产阶段手写 30 份文案。 */
function derive(roleId) {
  for (const name of fs.readdirSync(PROMPT_DIR).filter((f) => f.endsWith('.json')).sort()) {
    const batch = JSON.parse(fs.readFileSync(path.join(PROMPT_DIR, name), 'utf8'));
    const req = batch.requests.find((r) => r.output_file === `role-${roleId}.png`);
    if (!req) continue;
    let p = req.prompt;
    const nameMatch = /人物「([^」]+)」/.exec(p);
    const roleName = nameMatch ? nameMatch[1] : String(roleId);
    // 上半身构图改成全身 A-pose、深色渐变背景改成纯白。
    p = p.replace('单人主体居中构图，上半身取景，视线朝向观者。', '')
      .replace('背景为深色纯净渐变，', '')
      .replace('不要出现任何汉字、字母或数字。', '');
    const weaponMatch = /([\u4e00-\u9fa5]{0,6}(?:双股剑|长枪|银枪|大刀|长刀|羽扇|宝剑|佩剑|长剑|画戟|方天戟|弓|杖|铁鞭|铜鞭|斧|钺|锤|连环计图|兵书|卷轴))/.exec(p);
    const weapon = weaponMatch ? weaponMatch[1] : '该角色标志性兵器';
    return { name: roleName, look: p, weapon };
  }
  throw new Error(`art-prompts 里找不到 role-${roleId}.png 的提示词`);
}

function fullPrompt(role) {
  return `${STYLE}${A_POSE}${role.look.startsWith('中国三国') ? role.look : `画的是《三国演义》人物「${role.name}」。${role.look}`}国漫角色设计，七头身比例，服装皱褶清晰，轮廓剪影干净。`;
}
function weaponPrompt(role) {
  return `${STYLE}${WEAPON_BASE}武器：${role.weapon}，白底商品图，完整入画。`;
}
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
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
        body: JSON.stringify({ mode: 't2i', prompt, width: 1024, height: 1024,
          seed, steps: STEPS, generation_area: 'requested' }),
      });
      if (!j.id) throw new Error('no job id: ' + JSON.stringify(j));
      const t0 = Date.now();
      let job;
      for (;;) {
        job = await httpJson(`${BASE}/api/jobs/${j.id}`);
        if (job.status === 'completed') break;
        if (job.status === 'failed' || job.status === 'interrupted') throw new Error(`job ${job.status}: ${job.error || ''}`);
        if (Date.now() - t0 > JOB_TIMEOUT_MS) throw new Error('job timeout');
        await sleep(POLL_MS);
      }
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
  const skipIndex = argv.indexOf('--concurrency') >= 0 ? argv.indexOf('--concurrency') + 1 : -1;
  const ids = argv.filter((a, i) => i !== skipIndex && /^\d+$/.test(a)).map(Number);
  if (!ids.length) { console.error('用法：node gen-spine-wholes.cjs [--from-prompts] [--concurrency N] <roleId>...'); process.exit(2); }
  const h = await httpJson(`${BASE}/api/health`);
  if (h.status !== 'ok' || !h.loaded) throw new Error('H3 未就绪');
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const jobs = [];
  for (const id of ids) {
    const role = fromPrompts ? derive(id) : ROLES[id];
    if (!role) throw new Error(`未登记角色 ${id}（用 --from-prompts 或补 ROLES）`);
    for (const [kind, prompt] of [['full', fullPrompt(role)], ['weapon', weaponPrompt(role)]]) {
      const dest = path.join(OUT_DIR, `${id}-${kind}.png`);
      if (fs.existsSync(dest) && fs.statSync(dest).size > 0 && !force) continue;
      jobs.push({ id, kind, prompt, dest, seed: id * 10 + (kind === 'full' ? 1 : 2) });
    }
  }
  console.log(`[H3] 待生成 ${jobs.length} 张（${ids.length} 将），并发 ${concurrency}`);
  const t0 = Date.now();
  let done = 0; let failed = 0;
  let cursor = 0;
  async function worker(n) {
    while (cursor < jobs.length) {
      const j = jobs[cursor++];
      try {
        const secs = await generate(j.prompt, j.seed, j.dest);
        console.log(`  [w${n}][ok] ${j.id}-${j.kind} ${(fs.statSync(j.dest).size / 1024).toFixed(0)}KB ${secs}s`);
        done++;
      } catch (e) {
        console.error(`  [w${n}][FAIL] ${j.id}-${j.kind}: ${e.message}`);
        failed++;
      }
    }
  }
  await Promise.all(Array.from({ length: concurrency }, (_, i) => worker(i + 1)));
  console.log(`[H3] 完成 ${done} 张，失败 ${failed} 张，耗时 ${((Date.now() - t0) / 60000).toFixed(1)} 分钟`);
  if (failed) process.exit(1);
}
main().catch((e) => { console.error('[FAIL] ' + e.message); process.exit(1); });
