#!/usr/bin/env node
/**
 * wx-console.js — 经 CDP 直连微信开发者工具的"小游戏运行时"（本项目的小游戏自动化方案）
 *
 * 背景（2026-12-16 实测）:
 *   - miniprogram-automator 的 App/Page API 只支持小程序；小游戏连上后所有指令
 *     "timeout waiting for automator response"。此路不通。
 *   - 开发者工具是 Electron 应用，用 --remote-debugging-port 起 CDP 后，
 *     模拟器里的游戏本体是一个独立的 webview target（title「小游戏运行时」，
 *     url .../gamePage.html）——attach 它的会话即可拿到游戏 console、异常、
 *     截图（只截模拟器画面）和任意表达式求值。
 *
 * 用法（两步，从仓库根 game-sg 运行）:
 *   ① 带 CDP 端口启动 IDE（若 IDE 已在跑，先 "$CLI" quit）:
 *      "/c/Program Files (x86)/Tencent/微信web开发者工具/微信开发者工具.exe" \
 *        --remote-debugging-port=9222 --project "E:\youxiworkspace\game-sg\app\build\wechatgame" &
 *   ② node .claude/skills/wechat-devtools/scripts/wx-console.js \
 *        [--cdp http://127.0.0.1:9222] [--out "E:\youxiworkspace\_tmp\wx-<名字>"] \
 *        [--duration 12000] [--evaluate "<js 表达式>"]
 *
 * 行为: attach 游戏运行时，采集 duration 秒 console/异常，然后截图（只截模拟器画面）
 *       并在游戏上下文求值。要抓**完整启动 console**：先 "$CLI" quit 再带 CDP 端口重启
 *       IDE，本脚本会自动等到运行时出现并从启动第一时间开始抓（最多等 120s）。
 *       注意别对运行时做 Page.reload——实测会直接把运行时拆掉（见 SKILL.md）。
 *
 * 输出（--out 目录，默认 <cwd>/_tmp/wx-capture-<时间戳>）:
 *   console.log     每行 [+秒][类型] 内容 —— 全部来自游戏运行时
 *   exceptions.log  未捕获异常 + error 级日志条目（无则不生成）
 *   screenshot.png  模拟器游戏画面截图
 *   summary.json    连接信息/console 条数/异常数/截图/evaluate 结果/systemInfo
 *
 * 退出码: 0=完成; 2=CDP 连不上或找不到游戏运行时; 3=连上但部分采集项失败
 *
 * 依赖: ws（npm install --no-save ws，仓库根 node_modules，见 SKILL.md Setup）
 */

'use strict';
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');

function parseArgs(argv) {
  const a = {};
  for (let i = 2; i < argv.length; i++) {
    const k = argv[i];
    if (k === '--cdp' || k === '--out' || k === '--evaluate' || k === '--duration') {
      a[k.slice(2)] = argv[++i];
    } else if (k === '-h' || k === '--help') {
      a.help = true;
    }
  }
  return a;
}

function httpGetJson(url, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const req = http.get(url, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => { try { resolve(JSON.parse(body)); } catch (e) { reject(e); } });
    });
    req.on('error', reject);
    req.setTimeout(timeoutMs, () => { req.destroy(new Error(`HTTP 超时 ${timeoutMs}ms`)); });
  });
}

function fmtArg(a) {
  if (!a) return '';
  if (typeof a.value === 'string') return a.value;
  if (a.value !== undefined) { try { return JSON.stringify(a.value); } catch { /* fallthrough */ } }
  return a.description || a.type || '';
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.help) {
    console.log('用法: node wx-console.js [--cdp http://127.0.0.1:9222] [--out <目录>] [--duration ms] [--evaluate "<js>"] [--no-reload]');
    process.exit(0);
  }
  const cdpBase = args.cdp || 'http://127.0.0.1:9222';
  const outDir = path.resolve(args.out || path.join(process.cwd(), '_tmp', `wx-capture-${Date.now()}`));
  fs.mkdirSync(outDir, { recursive: true });

  let WebSocket;
  try { WebSocket = require('ws'); } catch {
    console.error('[FAIL] 找不到 ws。在仓库根执行一次: npm install --no-save ws（详见 SKILL.md Setup）');
    process.exit(2);
  }

  // 浏览器级 WebSocket（可重连：IDE 正在重启/编译时会断开，轮询里自动接回）
  let ver = null;
  let ws = null;
  const pending = new Map();
  const sessionEventHandlers = []; // 重连后重挂
  let msgId = 0;

  async function connectWs() {
    ver = await httpGetJson(`${cdpBase}/json/version`);
    ws = new WebSocket(ver.webSocketDebuggerUrl, { maxPayload: 256 * 1024 * 1024 });
    ws.on('message', (data) => {
      let m; try { m = JSON.parse(data.toString()); } catch { return; }
      if (m.id && pending.has(m.id)) {
        const p = pending.get(m.id);
        pending.delete(m.id);
        clearTimeout(p.timer);
        if (m.error) p.reject(new Error(m.error.message || JSON.stringify(m.error)));
        else p.resolve(m.result);
      }
      for (const h of sessionEventHandlers) h(m);
    });
    await new Promise((resolve, reject) => {
      ws.once('open', resolve);
      ws.once('error', reject);
      setTimeout(() => reject(new Error('WebSocket 连接超时')), 15000);
    });
  }

  const send = (method, params = {}, timeoutMs = 15000, sid = null) => new Promise((resolve, reject) => {
    const id = ++msgId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP ${method} 超时 ${timeoutMs}ms`)); }, timeoutMs);
    pending.set(id, { resolve, reject, timer });
    const msg = { id, method, params };
    if (sid) msg.sessionId = sid;
    ws.send(JSON.stringify(msg));
  });

  // 2. 发现并 attach"小游戏运行时" webview；找不到时抛错（不退出），交给调用方决定重试或退出
  async function attachGame() {
    if (!ws || ws.readyState !== 1) await connectWs(); // 掉线自动重连
    await send('Target.setDiscoverTargets', { discover: true });
    const found = await send('Target.getTargets');
    const list = (found && found.targetInfos) || [];
    const g = list.find((t) => t.type === 'webview' && (t.url.includes('gamePage.html') || t.title === '小游戏运行时'));
    if (!g) throw new Error('no-runtime');
    const att = await send('Target.attachToTarget', { targetId: g.targetId, flatten: true });
    for (const dom of ['Runtime.enable', 'Log.enable', 'Page.enable']) {
      await send(dom, {}, 10000, att.sessionId);
    }
    return { sessionId: att.sessionId, url: g.url, targetId: g.targetId };
  }

  async function attachGameWithRetry(maxMs, label) {
    const deadline = Date.now() + maxMs;
    let lastErr = null;
    while (Date.now() < deadline) {
      try {
        return await attachGame();
      } catch (e) {
        lastErr = e;
        // no-runtime（编译中）与 ws 掉线（IDE 重启中）都属预期，等 2.5s 重试
        await new Promise((r) => setTimeout(r, 2500));
      }
    }
    throw new Error(`${label}: ${lastErr && lastErr.message || lastErr}（等了 ${maxMs / 1000}s）`);
  }

  let currentSessionId = null;
  let gameUrl = null;
  console.log('[*] 等待小游戏运行时 webview 出现（IDE 编译中会自动等到它出现）……');
  try {
    const a = await attachGameWithRetry(120000, '初次连接');
    currentSessionId = a.sessionId;
    gameUrl = a.url;
  } catch (e) {
    console.error(`[FAIL] attach 游戏运行时失败: ${e.message}`);
    console.error('恢复顺序: ① 确认 IDE 项目窗口开着且模拟器编译完成（窗口里能看到游戏画面）');
    console.error('          ② "$CLI" open --project <包路径>；③ 都不行就 quit 后带 --remote-debugging-port 重起 IDE');
    process.exit(2);
  }
  console.log(`[*] 已 attach 小游戏运行时（${gameUrl.slice(0, 60)}…）`);

  const summary = { cdp: cdpBase, gameUrl, outDir, startedAt: new Date().toISOString() };
  const consoleLines = [];
  const exceptionLines = [];
  const t0 = Date.now();

  // 会话级事件（跟随 currentSessionId；经 sessionEventHandlers 挂到每一条消息上，重连不丢）
  sessionEventHandlers.push((m) => {
    if (!m.method || !m.sessionId || m.sessionId !== currentSessionId) return;
    const p = m.params || {};
    if (m.method === 'Runtime.consoleAPICalled') {
      consoleLines.push(`[+${((Date.now() - t0) / 1000).toFixed(1)}s][${p.type}] ${(p.args || []).map(fmtArg).join(' ')}`);
    } else if (m.method === 'Runtime.exceptionThrown') {
      const d = p.exceptionDetails || {};
      exceptionLines.push(`[exception] ${d.text} ${d.exception && d.exception.description || ''}`);
    } else if (m.method === 'Log.entryAdded') {
      const e = p.entry || {};
      if (e.level === 'error') exceptionLines.push(`[log:${e.source}] ${e.text} (${e.url || ''})`);
    }
  });

  // 注意：不要对游戏 webview 做 Page.reload —— 实测（2026-12-16）会把运行时直接拆掉，
  // 而且拆掉后不一定自己回来（要 "$CLI" open 恢复），它并不等同 IDE 的"重新编译"。
  // 要抓完整启动 console 的正确姿势：先 "$CLI" quit，再带 --remote-debugging-port 重启 IDE，
  // 本脚本会自动等到运行时出现并从启动第一时间开始抓。

  const duration = Number(args.duration || 12000);
  console.log(`[*] 采集 console ${duration / 1000}s ……`);
  await new Promise((r) => setTimeout(r, duration));

  // 3. 截图前再 attach 一次最新运行时（采集窗口里它可能又被重建）
  try {
    const a3 = await attachGameWithRetry(20000, '截图前');
    currentSessionId = a3.sessionId;
  } catch (e) {
    console.log(`[!] 截图前重 attach 失败: ${e.message}`);
  }

  // 4. 截图（只截游戏画面）
  try {
    const shot = await send('Page.captureScreenshot', { format: 'png' }, 20000, currentSessionId);
    const file = path.join(outDir, 'screenshot.png');
    fs.writeFileSync(file, Buffer.from(shot.data, 'base64'));
    summary.screenshot = file;
  } catch (e) {
    summary.screenshot = { error: String(e.message || e) };
  }

  // 5. evaluate / systemInfo（都在游戏上下文里）
  if (args.evaluate) {
    try {
      const r = await send('Runtime.evaluate', { expression: args.evaluate, returnByValue: true }, 10000, currentSessionId);
      summary.evaluate = r.result && 'value' in r.result ? r.result.value : r.result;
      if (r.exceptionDetails) summary.evaluate = { error: r.exceptionDetails.text, detail: r.exceptionDetails.exception && r.exceptionDetails.exception.description };
    } catch (e) {
      summary.evaluate = { error: String(e.message || e) };
    }
  }
  try {
    const r = await send('Runtime.evaluate', { expression: 'typeof wx === "object" && wx.getSystemInfoSync ? wx.getSystemInfoSync() : "no-wx"', returnByValue: true }, 10000, currentSessionId);
    summary.systemInfo = r.result && 'value' in r.result ? r.result.value : r.result;
  } catch (e) {
    summary.systemInfo = { error: String(e.message || e) };
  }

  summary.consoleLines = consoleLines.length;
  summary.exceptions = exceptionLines.length;
  summary.finishedAt = new Date().toISOString();

  if (consoleLines.length) fs.writeFileSync(path.join(outDir, 'console.log'), consoleLines.join('\n') + '\n');
  if (exceptionLines.length) fs.writeFileSync(path.join(outDir, 'exceptions.log'), exceptionLines.join('\n\n') + '\n');
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2));

  try { await send('Target.detachFromTarget', { sessionId: currentSessionId }); } catch { /* 无所谓 */ }
  try { ws.close(); } catch { /* 无所谓 */ }

  console.log(`[OK] console ${summary.consoleLines} 条 / 异常 ${summary.exceptions} 条`);
  console.log(`     截图: ${typeof summary.screenshot === 'string' ? summary.screenshot : '失败 → summary.json'}`);
  console.log(`     汇总: ${path.join(outDir, 'summary.json')}`);
  process.exit(typeof summary.screenshot !== 'string' || (summary.evaluate && summary.evaluate.error) ? 3 : 0);
}

main();
